import {
  CURRENT_SNAPSHOT_SCHEMA_VERSION,
  createEmptySnapshot,
  isValidAtlasSealSnapshot,
  type AtlasSealSnapshot
} from '@atlas-seal/core'
import {
  cloneMediaBlob,
  cloneRollbackBackup,
  normalizeMediaBlob,
  normalizeRollbackBackup,
  parseStoredSnapshot
} from './snapshotParser'
import type {
  AtlasSealDataStore,
  DataStoreLoadResult,
  DataStoreSaveOptions,
  DataStoreSaveResult,
  MediaBlobRecord,
  RollbackBackupRecord,
  StorageEnvelope,
  StorageHealth
} from './types'

export const ATLAS_SEAL_IDB_NAME = 'atlas_seal_db'
export const ATLAS_SEAL_IDB_VERSION = 1

const SNAPSHOTS_STORE = 'snapshots'
const MEDIA_BLOBS_STORE = 'media_blobs'
const ROLLBACK_SNAPSHOTS_STORE = 'rollback_snapshots'

const STATE_KEY = 'state'
const CORRUPTED_BACKUP_KEY = 'corrupted_backup'
const LATEST_ROLLBACK_KEY = 'latest'

function classifyIdbErrorHealth(err: unknown): StorageHealth {
  const name = err instanceof Error ? err.name : ''
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase()
  if (name === 'QuotaExceededError' || msg.includes('quota')) {
    return 'disk_full'
  }
  if (name === 'SecurityError' || msg.includes('permission') || msg.includes('denied')) {
    return 'permission_denied'
  }
  return 'permission_denied'
}

/**
 * Browser & Capacitor WebView single-transaction atomic IndexedDB DataStore.
 * Database `atlas_seal_db` holds three object stores:
 * - `snapshots`: main revisioned `StorageEnvelope` (`state`) + preserved `corrupted_backup`
 * - `media_blobs`: compressed personal photo binaries keyed by media ID
 * - `rollback_snapshots`: automatic `pre-import` rollback backup (`latest`)
 */
export class IndexedDbAtlasStore implements AtlasSealDataStore {
  public readonly backend = 'indexeddb' as const
  private readonly dbName: string
  private readonly channelName: string

  constructor(dbName = ATLAS_SEAL_IDB_NAME, channelName = 'atlas_seal_sync_v1') {
    this.dbName = dbName
    this.channelName = channelName
  }

  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined' || typeof indexedDB.open !== 'function') {
        reject(new Error('IndexedDB is unavailable in this environment'))
        return
      }
      const req = indexedDB.open(this.dbName, ATLAS_SEAL_IDB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(SNAPSHOTS_STORE)) {
          db.createObjectStore(SNAPSHOTS_STORE)
        }
        if (!db.objectStoreNames.contains(MEDIA_BLOBS_STORE)) {
          db.createObjectStore(MEDIA_BLOBS_STORE)
        }
        if (!db.objectStoreNames.contains(ROLLBACK_SNAPSHOTS_STORE)) {
          db.createObjectStore(ROLLBACK_SNAPSHOTS_STORE)
        }
      }
      req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'))
      req.onsuccess = () => resolve(req.result)
    })
  }

  private getKey<T>(store: IDBObjectStore, key: IDBValidKey): Promise<T | undefined> {
    return new Promise((resolve, reject) => {
      const req = store.get(key)
      req.onerror = () => reject(req.error ?? new Error('IndexedDB get failed'))
      req.onsuccess = () => resolve(req.result as T | undefined)
    })
  }

  private notifyPeers(): void {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(this.channelName)
        ch.postMessage({ type: 'updated', at: Date.now() })
        ch.close()
      }
    } catch {
      // Non-fatal in environments without BroadcastChannel
    }
  }

  public async load(): Promise<DataStoreLoadResult> {
    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      const tx = db.transaction(SNAPSHOTS_STORE, 'readonly')
      const store = tx.objectStore(SNAPSHOTS_STORE)
      const [rawState, backup] = await Promise.all([
        this.getKey<unknown>(store, STATE_KEY),
        this.getKey<string>(store, CORRUPTED_BACKUP_KEY)
      ])

      if (rawState === undefined) {
        return {
          snapshot: createEmptySnapshot(),
          revision: 0,
          health: 'not_found_clean',
          reason: null,
          corruptedRaw: backup ?? null,
          quarantinePath: null,
          backend: this.backend
        }
      }

      const parsed = parseStoredSnapshot(rawState)
      if (parsed.kind === 'empty_zero_bytes') {
        return {
          snapshot: createEmptySnapshot(),
          revision: 0,
          health: 'truncated_zero_bytes',
          reason: 'IndexedDB state record is empty; read-only recovery engaged.',
          corruptedRaw: '',
          quarantinePath: null,
          backend: this.backend
        }
      }
      if (parsed.kind === 'schema_too_new') {
        return {
          snapshot: createEmptySnapshot(),
          revision: 0,
          health: 'schema_too_new',
          reason: `IndexedDB schema v${parsed.foundVersion} is newer than supported v${CURRENT_SNAPSHOT_SCHEMA_VERSION}.`,
          corruptedRaw: parsed.rawText,
          quarantinePath: null,
          backend: this.backend
        }
      }
      if (parsed.kind === 'corrupted') {
        return {
          snapshot: createEmptySnapshot(),
          revision: 0,
          health: 'corrupted_readonly',
          reason: 'IndexedDB state record is corrupted; read-only recovery engaged.',
          corruptedRaw: parsed.rawText,
          quarantinePath: null,
          backend: this.backend
        }
      }

      return {
        snapshot: parsed.snapshot,
        revision: parsed.revision,
        health: 'healthy',
        reason: null,
        corruptedRaw: backup ?? null,
        quarantinePath: null,
        backend: this.backend
      }
    } catch (err) {
      return {
        snapshot: createEmptySnapshot(),
        revision: 0,
        health: classifyIdbErrorHealth(err),
        reason: err instanceof Error ? err.message : 'IndexedDB access denied',
        corruptedRaw: null,
        quarantinePath: null,
        backend: this.backend
      }
    } finally {
      db?.close()
    }
  }

  public async save(
    next: AtlasSealSnapshot,
    options: DataStoreSaveOptions = {}
  ): Promise<DataStoreSaveResult> {
    if (!isValidAtlasSealSnapshot(next)) {
      return {
        ok: false,
        error: 'Refused to save invalid AtlasSealSnapshot payload.'
      }
    }

    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      const outcome = await new Promise<DataStoreSaveResult>((resolve, reject) => {
        const tx = db!.transaction(SNAPSHOTS_STORE, 'readwrite')
        const store = tx.objectStore(SNAPSHOTS_STORE)
        let res: DataStoreSaveResult = { ok: false, error: 'Transaction incomplete' }

        tx.onabort = () =>
          resolve({
            ok: false,
            health: tx.error ? classifyIdbErrorHealth(tx.error) : undefined,
            error: tx.error?.message ?? 'IndexedDB transaction aborted'
          })
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
        tx.oncomplete = () => resolve(res)

        const req = store.get(STATE_KEY)
        req.onsuccess = () => {
          const rawNow = req.result
          const parsed =
            rawNow === undefined
              ? ({ kind: 'ok', snapshot: createEmptySnapshot(), revision: 0 } as const)
              : parseStoredSnapshot(rawNow)

          if (options.allowOverwriteCorrupted) {
            if (rawNow === undefined) {
              res = { ok: false, error: 'Corrupted payload missing; reset aborted.' }
              return
            }
            if (parsed.kind === 'schema_too_new') {
              res = {
                ok: false,
                health: 'schema_too_new',
                corruptedRaw: parsed.rawText,
                error: 'Cannot overwrite a newer schema version.'
              }
              return
            }
            if (parsed.kind === 'ok') {
              res = {
                ok: false,
                recoveredExternally: true,
                snapshot: parsed.snapshot,
                revision: parsed.revision,
                health: 'healthy',
                error: 'Another tab already recovered valid data.'
              }
              return
            }
            if (parsed.rawText !== options.confirmedCorruptedRaw) {
              res = {
                ok: false,
                health:
                  parsed.kind === 'empty_zero_bytes'
                    ? 'truncated_zero_bytes'
                    : 'corrupted_readonly',
                corruptedRaw: parsed.rawText,
                error: 'Corrupted payload changed; re-export before resetting.'
              }
              return
            }
            store.put(parsed.rawText, CORRUPTED_BACKUP_KEY)
            const envelope: StorageEnvelope = {
              schemaVersion: CURRENT_SNAPSHOT_SCHEMA_VERSION,
              revision: 1,
              updatedAt: new Date().toISOString(),
              snapshot: next
            }
            store.put(envelope, STATE_KEY)
            res = { ok: true, revision: 1, health: 'healthy' }
            return
          }

          if (parsed.kind !== 'ok') {
            const health: StorageHealth =
              parsed.kind === 'empty_zero_bytes'
                ? 'truncated_zero_bytes'
                : parsed.kind === 'schema_too_new'
                  ? 'schema_too_new'
                  : 'corrupted_readonly'
            res = {
              ok: false,
              health,
              corruptedRaw: parsed.rawText,
              error: `IndexedDB record is in read-only state (${health}); writes blocked.`
            }
            return
          }

          if (
            options.expectedRevision !== undefined &&
            parsed.revision !== options.expectedRevision
          ) {
            res = {
              ok: false,
              snapshot: parsed.snapshot,
              revision: parsed.revision,
              health: 'healthy',
              error: 'Another tab updated the archive; synchronized latest revision.'
            }
            return
          }

          const nextRev = parsed.revision + 1
          const envelope: StorageEnvelope = {
            schemaVersion: CURRENT_SNAPSHOT_SCHEMA_VERSION,
            revision: nextRev,
            updatedAt: new Date().toISOString(),
            snapshot: next
          }
          store.put(envelope, STATE_KEY)
          res = { ok: true, revision: nextRev, health: 'healthy' }
        }
      })

      if (outcome.ok) this.notifyPeers()
      return outcome
    } catch (err) {
      return {
        ok: false,
        health: classifyIdbErrorHealth(err),
        error: err instanceof Error ? err.message : 'IndexedDB write failed'
      }
    } finally {
      db?.close()
    }
  }

  public async putMedia(id: string, blob: MediaBlobRecord): Promise<void> {
    if (!id || typeof id !== 'string') {
      throw new Error('Media ID must be a non-empty string.')
    }
    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      const record: MediaBlobRecord = {
        ...cloneMediaBlob(blob),
        updatedAt: blob.updatedAt ?? new Date().toISOString()
      }
      await new Promise<void>((resolve, reject) => {
        const tx = db!.transaction(MEDIA_BLOBS_STORE, 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB putMedia aborted'))
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB putMedia failed'))
        tx.objectStore(MEDIA_BLOBS_STORE).put(record, id)
      })
    } finally {
      db?.close()
    }
  }

  public async getMedia(id: string): Promise<MediaBlobRecord | null> {
    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      const tx = db.transaction(MEDIA_BLOBS_STORE, 'readonly')
      const raw = await this.getKey<unknown>(tx.objectStore(MEDIA_BLOBS_STORE), id)
      return normalizeMediaBlob(raw)
    } finally {
      db?.close()
    }
  }

  public async deleteMedia(id: string): Promise<void> {
    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      await new Promise<void>((resolve, reject) => {
        const tx = db!.transaction(MEDIA_BLOBS_STORE, 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB deleteMedia aborted'))
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB deleteMedia failed'))
        tx.objectStore(MEDIA_BLOBS_STORE).delete(id)
      })
    } finally {
      db?.close()
    }
  }

  public async listMediaIds(): Promise<string[]> {
    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
        const tx = db!.transaction(MEDIA_BLOBS_STORE, 'readonly')
        const req = tx.objectStore(MEDIA_BLOBS_STORE).getAllKeys()
        req.onerror = () => reject(req.error ?? new Error('IndexedDB listMediaIds failed'))
        req.onsuccess = () => resolve(req.result)
      })
      return keys.map((k) => String(k)).sort()
    } finally {
      db?.close()
    }
  }

  public async clearAllMedia(): Promise<void> {
    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      await new Promise<void>((resolve, reject) => {
        const tx = db!.transaction(MEDIA_BLOBS_STORE, 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB clearAllMedia aborted'))
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB clearAllMedia failed'))
        tx.objectStore(MEDIA_BLOBS_STORE).clear()
      })
    } finally {
      db?.close()
    }
  }

  public async saveRollbackBackup(backup: RollbackBackupRecord): Promise<void> {
    if (!isValidAtlasSealSnapshot(backup.snapshot)) {
      throw new Error('Cannot save rollback backup with invalid snapshot.')
    }
    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      const cloned = cloneRollbackBackup(backup)
      await new Promise<void>((resolve, reject) => {
        const tx = db!.transaction(ROLLBACK_SNAPSHOTS_STORE, 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB saveRollbackBackup aborted'))
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB saveRollbackBackup failed'))
        tx.objectStore(ROLLBACK_SNAPSHOTS_STORE).put(cloned, LATEST_ROLLBACK_KEY)
      })
    } finally {
      db?.close()
    }
  }

  public async getLatestRollbackBackup(): Promise<RollbackBackupRecord | null> {
    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      const tx = db.transaction(ROLLBACK_SNAPSHOTS_STORE, 'readonly')
      const raw = await this.getKey<unknown>(
        tx.objectStore(ROLLBACK_SNAPSHOTS_STORE),
        LATEST_ROLLBACK_KEY
      )
      return normalizeRollbackBackup(raw)
    } finally {
      db?.close()
    }
  }

  public async clearRollbackBackup(): Promise<void> {
    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      await new Promise<void>((resolve, reject) => {
        const tx = db!.transaction(ROLLBACK_SNAPSHOTS_STORE, 'readwrite')
        tx.oncomplete = () => resolve()
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB clearRollbackBackup aborted'))
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB clearRollbackBackup failed'))
        tx.objectStore(ROLLBACK_SNAPSHOTS_STORE).delete(LATEST_ROLLBACK_KEY)
      })
    } finally {
      db?.close()
    }
  }

  public async restoreRollbackBackup(): Promise<DataStoreSaveResult> {
    let db: IDBDatabase | null = null
    try {
      db = await this.openDb()
      const outcome = await new Promise<DataStoreSaveResult>((resolve, reject) => {
        const tx = db!.transaction(
          [SNAPSHOTS_STORE, MEDIA_BLOBS_STORE, ROLLBACK_SNAPSHOTS_STORE],
          'readwrite'
        )
        const snapStore = tx.objectStore(SNAPSHOTS_STORE)
        const mediaStore = tx.objectStore(MEDIA_BLOBS_STORE)
        const rollbackStore = tx.objectStore(ROLLBACK_SNAPSHOTS_STORE)
        let res: DataStoreSaveResult = { ok: false, error: 'Rollback transaction incomplete' }

        tx.onabort = () =>
          resolve({
            ok: false,
            health: tx.error ? classifyIdbErrorHealth(tx.error) : undefined,
            error: tx.error?.message ?? 'IndexedDB rollback transaction aborted'
          })
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB rollback failed'))
        tx.oncomplete = () => resolve(res)

        const rbReq = rollbackStore.get(LATEST_ROLLBACK_KEY)
        rbReq.onsuccess = () => {
          const backup = normalizeRollbackBackup(rbReq.result)
          if (!backup) {
            res = { ok: false, error: 'No valid rollback backup available to restore.' }
            return
          }

          const stateReq = snapStore.get(STATE_KEY)
          stateReq.onsuccess = () => {
            const rawNow = stateReq.result
            const parsed = rawNow === undefined ? null : parseStoredSnapshot(rawNow)
            if (parsed?.kind === 'schema_too_new') {
              res = {
                ok: false,
                health: 'schema_too_new',
                corruptedRaw: parsed.rawText,
                error: 'Cannot restore rollback over a newer schema version.'
              }
              return
            }

            const nextRev = parsed?.kind === 'ok' ? parsed.revision + 1 : 1
            const envelope: StorageEnvelope = {
              schemaVersion: CURRENT_SNAPSHOT_SCHEMA_VERSION,
              revision: nextRev,
              updatedAt: new Date().toISOString(),
              snapshot: backup.snapshot
            }
            snapStore.put(envelope, STATE_KEY)

            if (backup.media) {
              mediaStore.clear()
              for (const [id, blob] of Object.entries(backup.media)) {
                mediaStore.put(cloneMediaBlob(blob), id)
              }
            }

            res = {
              ok: true,
              revision: nextRev,
              health: 'healthy',
              snapshot: backup.snapshot
            }
          }
        }
      })

      if (outcome.ok) this.notifyPeers()
      return outcome
    } catch (err) {
      return {
        ok: false,
        health: classifyIdbErrorHealth(err),
        error: err instanceof Error ? err.message : 'IndexedDB rollback restore failed'
      }
    } finally {
      db?.close()
    }
  }

  public subscribe(onChange: () => void): () => void {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const ch = new BroadcastChannel(this.channelName)
        ch.onmessage = () => onChange()
        return () => ch.close()
      }
    } catch {
      // Non-fatal
    }
    return () => undefined
  }
}
