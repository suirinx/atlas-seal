import {
  CURRENT_SNAPSHOT_SCHEMA_VERSION,
  createEmptySnapshot,
  isValidAtlasSealSnapshot,
  type AtlasSealSnapshot
} from '@atlas-seal/core'
import {
  cloneMediaBlob,
  cloneRollbackBackup,
  parseStoredSnapshot
} from './snapshotParser'
import {
  isReadOnlyStorageHealth,
  type AtlasSealDataStore,
  type DataStoreLoadResult,
  type DataStoreSaveOptions,
  type DataStoreSaveResult,
  type MediaBlobRecord,
  type RollbackBackupRecord,
  type StorageEnvelope,
  type StorageHealth
} from './types'

/**
 * Full deterministic in-memory implementation of `AtlasSealDataStore` for unit tests,
 * SSR, and recovery state-machine verification (including media blobs, pre-import rollback,
 * and simulated corruption/fault modes).
 */
export class MemoryAtlasStore implements AtlasSealDataStore {
  public readonly backend = 'memory' as const
  private rawState: unknown = undefined
  private corruptedBackup: string | null = null
  private simulatedFault: { health: StorageHealth; reason: string } | null = null
  private readonly mediaStore = new Map<string, MediaBlobRecord>()
  private rollbackBackup: RollbackBackupRecord | null = null
  private readonly listeners = new Set<() => void>()

  constructor(initialRaw?: unknown) {
    this.rawState = initialRaw
  }

  public injectCorruptedRaw(raw: string): void {
    this.simulatedFault = null
    this.rawState = raw
    this.emit()
  }

  public injectSchemaTooNew(schemaVersion = CURRENT_SNAPSHOT_SCHEMA_VERSION + 1): void {
    this.simulatedFault = null
    this.rawState = JSON.stringify({
      schemaVersion,
      revision: 1,
      updatedAt: new Date().toISOString(),
      snapshot: { ...createEmptySnapshot(), schemaVersion }
    })
    this.emit()
  }

  public simulateFaultHealth(health: StorageHealth, reason?: string): void {
    this.simulatedFault = {
      health,
      reason: reason ?? `Simulated storage fault: ${health}`
    }
    this.emit()
  }

  public clearSimulatedFault(): void {
    this.simulatedFault = null
    this.emit()
  }

  public getCorruptedBackup(): string | null {
    return this.corruptedBackup
  }

  public async load(): Promise<DataStoreLoadResult> {
    if (this.simulatedFault) {
      return {
        snapshot: createEmptySnapshot(),
        revision: 0,
        health: this.simulatedFault.health,
        reason: this.simulatedFault.reason,
        corruptedRaw: typeof this.rawState === 'string' ? this.rawState : null,
        quarantinePath: null,
        backend: this.backend
      }
    }

    if (this.rawState === undefined) {
      return {
        snapshot: createEmptySnapshot(),
        revision: 0,
        health: 'not_found_clean',
        reason: null,
        corruptedRaw: this.corruptedBackup,
        quarantinePath: null,
        backend: this.backend
      }
    }

    const parsed = parseStoredSnapshot(this.rawState)
    if (parsed.kind === 'empty_zero_bytes') {
      return {
        snapshot: createEmptySnapshot(),
        revision: 0,
        health: 'truncated_zero_bytes',
        reason: 'Stored payload is empty (0 bytes); read-only recovery engaged.',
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
        reason: `Stored schema v${parsed.foundVersion} is newer than supported v${CURRENT_SNAPSHOT_SCHEMA_VERSION}.`,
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
        reason: 'Stored payload failed schema validation; mutations locked read-only.',
        corruptedRaw: parsed.rawText,
        quarantinePath: null,
        backend: this.backend
      }
    }

    return {
      snapshot: structuredClone(parsed.snapshot),
      revision: parsed.revision,
      health: 'healthy',
      reason: null,
      corruptedRaw: this.corruptedBackup,
      quarantinePath: null,
      backend: this.backend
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

    const current = await this.load()
    if (this.simulatedFault && isReadOnlyStorageHealth(this.simulatedFault.health)) {
      return {
        ok: false,
        health: this.simulatedFault.health,
        corruptedRaw: current.corruptedRaw,
        error: this.simulatedFault.reason
      }
    }

    const isRecoverableCorrupt =
      current.health === 'corrupted_readonly' || current.health === 'truncated_zero_bytes'

    if (options.allowOverwriteCorrupted) {
      if (current.health === 'schema_too_new') {
        return {
          ok: false,
          health: 'schema_too_new',
          corruptedRaw: current.corruptedRaw,
          error: 'Cannot overwrite a newer schema version.'
        }
      }
      if (!isRecoverableCorrupt) {
        return {
          ok: false,
          recoveredExternally: true,
          snapshot: current.snapshot,
          revision: current.revision,
          health: current.health,
          error: 'Data was already recovered externally; aborted reset.'
        }
      }
      if (current.corruptedRaw !== options.confirmedCorruptedRaw) {
        return {
          ok: false,
          health: current.health,
          corruptedRaw: current.corruptedRaw,
          error: 'Corrupted payload changed before reset; export latest payload first.'
        }
      }
      this.corruptedBackup = current.corruptedRaw
      const envelope: StorageEnvelope = {
        schemaVersion: CURRENT_SNAPSHOT_SCHEMA_VERSION,
        revision: 1,
        updatedAt: new Date().toISOString(),
        snapshot: structuredClone(next)
      }
      this.rawState = JSON.stringify(envelope)
      this.emit()
      return { ok: true, revision: 1, health: 'healthy' }
    }

    if (isReadOnlyStorageHealth(current.health)) {
      return {
        ok: false,
        health: current.health,
        corruptedRaw: current.corruptedRaw,
        error: `Storage is in read-only mode (${current.health}); ordinary writes are blocked.`
      }
    }

    if (
      options.expectedRevision !== undefined &&
      current.revision !== options.expectedRevision
    ) {
      return {
        ok: false,
        snapshot: current.snapshot,
        revision: current.revision,
        health: current.health,
        error: 'Concurrent revision mismatch; reloaded latest snapshot.'
      }
    }

    const nextRev = current.revision + 1
    const envelope: StorageEnvelope = {
      schemaVersion: CURRENT_SNAPSHOT_SCHEMA_VERSION,
      revision: nextRev,
      updatedAt: new Date().toISOString(),
      snapshot: structuredClone(next)
    }
    this.rawState = JSON.stringify(envelope)
    this.emit()
    return { ok: true, revision: nextRev, health: 'healthy' }
  }

  public async putMedia(id: string, blob: MediaBlobRecord): Promise<void> {
    if (!id || typeof id !== 'string') {
      throw new Error('Media ID must be a non-empty string.')
    }
    this.mediaStore.set(id, {
      ...cloneMediaBlob(blob),
      updatedAt: blob.updatedAt ?? new Date().toISOString()
    })
  }

  public async getMedia(id: string): Promise<MediaBlobRecord | null> {
    const record = this.mediaStore.get(id)
    return record ? cloneMediaBlob(record) : null
  }

  public async deleteMedia(id: string): Promise<void> {
    this.mediaStore.delete(id)
  }

  public async listMediaIds(): Promise<string[]> {
    return Array.from(this.mediaStore.keys()).sort()
  }

  public async clearAllMedia(): Promise<void> {
    this.mediaStore.clear()
  }

  public async saveRollbackBackup(backup: RollbackBackupRecord): Promise<void> {
    if (!isValidAtlasSealSnapshot(backup.snapshot)) {
      throw new Error('Cannot save rollback backup with invalid snapshot.')
    }
    this.rollbackBackup = cloneRollbackBackup(backup)
  }

  public async getLatestRollbackBackup(): Promise<RollbackBackupRecord | null> {
    return this.rollbackBackup ? cloneRollbackBackup(this.rollbackBackup) : null
  }

  public async clearRollbackBackup(): Promise<void> {
    this.rollbackBackup = null
  }

  public async restoreRollbackBackup(): Promise<DataStoreSaveResult> {
    if (!this.rollbackBackup) {
      return { ok: false, error: 'No rollback backup available to restore.' }
    }
    if (this.simulatedFault && isReadOnlyStorageHealth(this.simulatedFault.health)) {
      return {
        ok: false,
        health: this.simulatedFault.health,
        error: this.simulatedFault.reason
      }
    }
    const current = await this.load()
    if (current.health === 'schema_too_new') {
      return {
        ok: false,
        health: 'schema_too_new',
        corruptedRaw: current.corruptedRaw,
        error: 'Cannot restore rollback over a newer schema version.'
      }
    }

    const nextRev = current.health === 'healthy' ? current.revision + 1 : 1
    const restoredSnapshot = structuredClone(this.rollbackBackup.snapshot)
    const envelope: StorageEnvelope = {
      schemaVersion: CURRENT_SNAPSHOT_SCHEMA_VERSION,
      revision: nextRev,
      updatedAt: new Date().toISOString(),
      snapshot: restoredSnapshot
    }
    this.rawState = JSON.stringify(envelope)

    if (this.rollbackBackup.media) {
      this.mediaStore.clear()
      for (const [id, blob] of Object.entries(this.rollbackBackup.media)) {
        this.mediaStore.set(id, cloneMediaBlob(blob))
      }
    }

    this.emit()
    return {
      ok: true,
      revision: nextRev,
      health: 'healthy',
      snapshot: structuredClone(restoredSnapshot)
    }
  }

  public subscribe(onChange: () => void): () => void {
    this.listeners.add(onChange)
    return () => this.listeners.delete(onChange)
  }

  private emit(): void {
    for (const fn of this.listeners) fn()
  }
}
