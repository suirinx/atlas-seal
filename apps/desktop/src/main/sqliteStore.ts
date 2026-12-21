import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import * as nodeSqlite from 'node:sqlite'
import type { DatabaseSync } from 'node:sqlite'
import {
  CURRENT_SNAPSHOT_SCHEMA_VERSION,
  createEmptySnapshot,
  isValidAtlasSealSnapshot,
  type AtlasSealSnapshot
} from '@atlas-seal/core/schema'
import type {
  DataStoreLoadResult,
  DataStoreSaveOptions,
  DataStoreSaveResult,
  MediaBlobRecord,
  RollbackBackupRecord,
  StorageHealth
} from '@atlas-seal/storage'

/**
 * Windows Electron main-process persistence for AtlasSeal.
 *
 * - Snapshot: `node:sqlite` (WAL) at `<userData>/data/atlas-seal.db`, single-row atomic upsert
 *   inside `BEGIN IMMEDIATE` with a fail-closed revision check.
 * - Media blobs: `<userData>/media/<id>.<ext>` + `<id>.meta.json`, written via temp-file + rename.
 * - Pre-import rollback: `<userData>/backups/pre-import/<backupId>/` (record.json + media/).
 * - Corruption: any abnormal state locks the store read-only and copies the raw files to
 *   `<userData>/backups/corrupted/`. Original corrupted bytes are NEVER overwritten in place.
 */

const SQLITE_HEADER_MAGIC = Buffer.from('SQLite format 3\0', 'ascii')
const SIDECARS = ['-wal', '-shm', '-journal'] as const
export const CURRENT_SCHEMA_VERSION = 1
export const DB_FILE_NAME = 'atlas-seal.db'
export const MAX_MEDIA_BYTES = 40 * 1024 * 1024
const MAX_ROLLBACK_SLOTS = 3
const MEDIA_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/
const BACKUP_DIR_RE = /^rb-\d{13}-[a-f0-9]{8}$/

const MIME_EXT: Record<string, string> = {
  'image/webp': '.webp',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'application/octet-stream': '.bin'
}

type FileLevelHealth = Exclude<StorageHealth, 'healthy' | 'not_found_clean'>

export class MediaIdError extends Error {
  constructor(id: unknown) {
    super(`INVALID_MEDIA_ID: ${typeof id === 'string' ? JSON.stringify(id.slice(0, 40)) : typeof id}`)
    this.name = 'MediaIdError'
  }
}

/** Strict allow-list sanitizer: rejects separators, dots, drive letters, NUL, and overlong ids. */
export function assertSafeMediaId(id: unknown): string {
  if (typeof id !== 'string' || !MEDIA_ID_RE.test(id)) throw new MediaIdError(id)
  return id
}

function extForMime(mimeType: string): string {
  return MIME_EXT[mimeType.toLowerCase()] ?? '.bin'
}

function isInside(root: string, target: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(target))
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

function writeFileAtomic(target: string, data: Uint8Array | string): void {
  const tmp = `${target}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  try {
    fs.writeFileSync(tmp, data)
    fs.renameSync(tmp, target)
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }) } catch { /* ignore */ }
    throw err
  }
}

function sha256Hex(bytes: Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex')
}

/** Maps low-level fs / SQLite errors to the shared StorageHealth state machine. */
export function classifyStorageError(err: unknown): FileLevelHealth {
  const code = typeof err === 'object' && err !== null ? String((err as { code?: unknown }).code ?? '') : ''
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase()
  if (code === 'EBUSY' || code === 'ELOCKED' || msg.includes('database is locked') || msg.includes('sqlite_busy') || msg.includes('resource busy')) {
    return 'file_locked'
  }
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS' || msg.includes('readonly database') || msg.includes('permission denied') || msg.includes('access is denied')) {
    return 'permission_denied'
  }
  if (code === 'ENOSPC' || code === 'EDQUOT' || msg.includes('database or disk is full') || msg.includes('sqlite_full') || msg.includes('no space left')) {
    return 'disk_full'
  }
  return 'corrupted_readonly'
}

function healthReason(health: FileLevelHealth, detail: string): string {
  switch (health) {
    case 'file_locked':
      return `Database file is locked by another process; read-only until it is released. (${detail})`
    case 'permission_denied':
      return `Insufficient permission to write the database; read-only. (${detail})`
    case 'disk_full':
      return `Disk is full; writes are blocked to protect existing data. (${detail})`
    default:
      return detail
  }
}

function pragmaValue(db: DatabaseSync, pragma: string): unknown {
  const row = db.prepare(`PRAGMA ${pragma};`).get() as Record<string, unknown> | undefined
  return row ? Object.values(row)[0] : undefined
}

export interface SqliteAtlasStoreOptions {
  /** Inject a clock for deterministic tests. */
  now?: () => Date
}

export class SqliteAtlasStore {
  public readonly backend = 'sqlite' as const
  public readonly rootDir: string
  public readonly dbPath: string
  public readonly mediaDir: string
  public readonly rollbackDir: string
  public readonly quarantineDir: string
  private readonly now: () => Date
  private db: DatabaseSync | null = null
  private health: StorageHealth = 'not_found_clean'
  private reason: string | null = null
  private quarantinePath: string | null = null

  constructor(userDataDir: string, options: SqliteAtlasStoreOptions = {}) {
    this.now = options.now ?? (() => new Date())
    this.rootDir = path.resolve(userDataDir)
    const dataDir = path.join(this.rootDir, 'data')
    this.mediaDir = path.join(this.rootDir, 'media')
    this.rollbackDir = path.join(this.rootDir, 'backups', 'pre-import')
    this.quarantineDir = path.join(this.rootDir, 'backups', 'corrupted')
    for (const dir of [dataDir, this.mediaDir, this.rollbackDir, this.quarantineDir]) {
      fs.mkdirSync(dir, { recursive: true })
    }
    this.dbPath = path.join(dataDir, DB_FILE_NAME)
    this.open()
  }

  // ---------------------------------------------------------------------------
  // Health & quarantine
  // ---------------------------------------------------------------------------

  public getHealth(): { health: StorageHealth; reason: string | null; quarantinePath: string | null } {
    return { health: this.health, reason: this.reason, quarantinePath: this.quarantinePath }
  }

  public isReadOnly(): boolean {
    return this.db === null
  }

  private stamp(): string {
    return this.now().toISOString().replace(/[:.]/g, '-')
  }

  /** Copies (never moves, never overwrites) the main DB + sidecars into backups/corrupted/. */
  private quarantineCopy(label: string): string | null {
    const target = path.join(this.quarantineDir, `atlas-seal.${label}.${this.stamp()}.db`)
    let copied = false
    try {
      if (fs.existsSync(this.dbPath)) {
        fs.copyFileSync(this.dbPath, target, fs.constants.COPYFILE_EXCL)
        copied = true
      }
      for (const s of SIDECARS) {
        if (fs.existsSync(`${this.dbPath}${s}`)) {
          fs.copyFileSync(`${this.dbPath}${s}`, `${target}${s}`, fs.constants.COPYFILE_EXCL)
          copied = true
        }
      }
    } catch {
      // Copy can fail when the file is locked; the original remains untouched either way.
    }
    return copied ? target : null
  }

  private lock(health: FileLevelHealth, reason: string, quarantineLabel?: string): void {
    this.health = health
    this.reason = reason
    this.quarantinePath = quarantineLabel ? this.quarantineCopy(quarantineLabel) : null
  }

  private open(): void {
    this.db = null
    this.quarantinePath = null
    this.reason = null
    let exists: boolean
    let hasSidecars: boolean
    try {
      exists = fs.existsSync(this.dbPath)
      hasSidecars = SIDECARS.some((s) => fs.existsSync(`${this.dbPath}${s}`))
    } catch (err) {
      const h = classifyStorageError(err)
      this.lock(h, healthReason(h, String(err)))
      return
    }

    if (!exists && hasSidecars) {
      this.lock(
        'orphaned_wal_shm',
        'Main SQLite file is missing while WAL/SHM sidecars exist; locked read-only.',
        'orphaned-sidecars'
      )
      return
    }

    if (exists) {
      try {
        const stat = fs.statSync(this.dbPath)
        if (stat.size === 0) {
          this.lock('truncated_zero_bytes', 'Existing SQLite database is 0 bytes (truncated); locked read-only.', 'truncated-0b')
          return
        }
        const fd = fs.openSync(this.dbPath, 'r')
        let validHeader = false
        try {
          const hdr = Buffer.alloc(SQLITE_HEADER_MAGIC.length)
          validHeader = fs.readSync(fd, hdr, 0, hdr.length, 0) === hdr.length && hdr.equals(SQLITE_HEADER_MAGIC)
        } finally {
          fs.closeSync(fd)
        }
        if (!validHeader) {
          this.lock('corrupted_readonly', 'Invalid SQLite header; original file preserved and quarantined.', 'corrupt-header')
          return
        }
      } catch (err) {
        const h = classifyStorageError(err)
        this.lock(h, healthReason(h, err instanceof Error ? err.message : String(err)))
        return
      }
    }

    let db: DatabaseSync | null = null
    try {
      db = new nodeSqlite.DatabaseSync(this.dbPath)
      db.exec('PRAGMA busy_timeout = 2000;')
      if (exists) {
        const uv = Number(pragmaValue(db, 'user_version') ?? 0)
        if (uv > CURRENT_SCHEMA_VERSION) {
          db.close()
          this.lock('schema_too_new', `Database schema v${uv} is newer than supported v${CURRENT_SCHEMA_VERSION}; read-only.`)
          return
        }
        const ic = String(pragmaValue(db, 'integrity_check') ?? '').toLowerCase()
        if (ic !== 'ok') {
          db.close()
          this.lock('corrupted_readonly', 'PRAGMA integrity_check failed; original file preserved and quarantined.', 'corrupt-integrity')
          return
        }
      }
      db.exec('PRAGMA journal_mode = WAL;')
      db.exec('PRAGMA synchronous = FULL;')
      db.exec('PRAGMA foreign_keys = ON;')
      db.exec('PRAGMA cache_size = -4000;')
      db.exec('PRAGMA temp_store = MEMORY;')
      db.exec('PRAGMA wal_autocheckpoint = 200;')
      db.exec(`
        CREATE TABLE IF NOT EXISTS atlas_state (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          revision INTEGER NOT NULL,
          schema_version INTEGER NOT NULL,
          payload_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `)
      if (Number(pragmaValue(db, 'user_version') ?? 0) === 0) {
        db.exec(`PRAGMA user_version = ${CURRENT_SCHEMA_VERSION};`)
      }
      this.db = db
      this.health = exists ? 'healthy' : 'not_found_clean'
    } catch (err) {
      try { db?.close() } catch { /* ignore */ }
      const h = classifyStorageError(err)
      const detail = err instanceof Error ? err.message : String(err)
      this.lock(h, healthReason(h, detail), h === 'corrupted_readonly' ? 'corrupt-open' : undefined)
    }
  }

  // ---------------------------------------------------------------------------
  // Snapshot load / save
  // ---------------------------------------------------------------------------

  private result(partial: Partial<DataStoreLoadResult> & Pick<DataStoreLoadResult, 'health'>): DataStoreLoadResult {
    return {
      snapshot: createEmptySnapshot(),
      revision: 0,
      reason: null,
      corruptedRaw: null,
      quarantinePath: null,
      backend: 'sqlite',
      ...partial
    }
  }

  public load(): DataStoreLoadResult {
    if (!this.db) {
      return this.result({ health: this.health, reason: this.reason, quarantinePath: this.quarantinePath })
    }
    let row: { revision?: number; payload_json?: string } | undefined
    try {
      row = this.db.prepare('SELECT revision, payload_json FROM atlas_state WHERE id = 1').get() as typeof row
    } catch (err) {
      const h = classifyStorageError(err)
      return this.result({ health: h, reason: healthReason(h, err instanceof Error ? err.message : String(err)) })
    }
    if (!row || typeof row.payload_json !== 'string') {
      return this.result({ health: this.health === 'not_found_clean' ? 'not_found_clean' : 'healthy' })
    }
    try {
      const parsed: unknown = JSON.parse(row.payload_json)
      if (isValidAtlasSealSnapshot(parsed)) {
        return this.result({ snapshot: parsed, revision: Number(row.revision ?? 0), health: 'healthy' })
      }
      const sv = (parsed as { schemaVersion?: unknown } | null)?.schemaVersion
      if (typeof sv === 'number' && sv > CURRENT_SNAPSHOT_SCHEMA_VERSION) {
        return this.result({
          health: 'schema_too_new',
          revision: Number(row.revision ?? 0),
          reason: `Stored snapshot schema v${sv} is newer than supported v${CURRENT_SNAPSHOT_SCHEMA_VERSION}.`,
          corruptedRaw: row.payload_json
        })
      }
    } catch {
      // fall through to corrupted payload
    }
    return this.result({
      health: 'corrupted_readonly',
      revision: Number(row.revision ?? 0),
      reason: 'Stored snapshot payload is malformed; mutations blocked until explicitly confirmed.',
      corruptedRaw: row.payload_json
    })
  }

  /**
   * Explicit recovery for file-level corruption: the corrupted original and sidecars are MOVED
   * (renamed, never overwritten) into backups/corrupted/ and a fresh database is created.
   */
  private recoverFileLevelCorruption(): boolean {
    if (!['truncated_zero_bytes', 'orphaned_wal_shm', 'corrupted_readonly'].includes(this.health)) return false
    const target = path.join(this.quarantineDir, `atlas-seal.original.${this.stamp()}.db`)
    try {
      if (fs.existsSync(this.dbPath)) fs.renameSync(this.dbPath, target)
      for (const s of SIDECARS) {
        if (fs.existsSync(`${this.dbPath}${s}`)) fs.renameSync(`${this.dbPath}${s}`, `${target}${s}`)
      }
    } catch {
      return false
    }
    this.open()
    if (this.db) this.quarantinePath = target
    return this.db !== null
  }

  public save(next: AtlasSealSnapshot, options: DataStoreSaveOptions = {}): DataStoreSaveResult {
    if (!isValidAtlasSealSnapshot(next)) {
      return { ok: false, health: this.health, error: 'INVALID_SNAPSHOT' }
    }
    if (!this.db) {
      const confirmed =
        options.allowOverwriteCorrupted === true && (options.confirmedCorruptedRaw ?? null) === null
      if (!confirmed || !this.recoverFileLevelCorruption()) {
        return { ok: false, health: this.health, error: `Database is in read-only mode (${this.health}).` }
      }
    }
    const db = this.db!
    const current = this.load()
    if (current.health === 'schema_too_new' || current.health === 'file_locked' || current.health === 'permission_denied' || current.health === 'disk_full') {
      return { ok: false, health: current.health, error: current.reason ?? 'Storage is read-only.' }
    }
    if (current.health === 'corrupted_readonly') {
      const confirmed =
        options.allowOverwriteCorrupted === true &&
        typeof options.confirmedCorruptedRaw === 'string' &&
        options.confirmedCorruptedRaw === current.corruptedRaw
      if (!confirmed) {
        return {
          ok: false,
          health: current.health,
          corruptedRaw: current.corruptedRaw,
          error: 'Stored payload is corrupted; mutations blocked until explicitly confirmed.'
        }
      }
      // Preserve the malformed payload byte-for-byte before it is replaced.
      try {
        writeFileAtomic(
          path.join(this.quarantineDir, `atlas-seal.payload.${this.stamp()}.json.txt`),
          current.corruptedRaw ?? ''
        )
      } catch (err) {
        const h = classifyStorageError(err)
        return { ok: false, health: h, error: `Unable to preserve corrupted payload: ${String(err)}` }
      }
    } else if (options.expectedRevision !== undefined && current.revision !== options.expectedRevision) {
      return {
        ok: false,
        snapshot: current.snapshot,
        revision: current.revision,
        health: current.health,
        recoveredExternally: true,
        error: 'Revision mismatch; synchronized latest snapshot.'
      }
    }

    const nextRev = current.revision + 1
    try {
      db.exec('BEGIN IMMEDIATE;')
      try {
        db.prepare(
          `INSERT INTO atlas_state (id, revision, schema_version, payload_json, updated_at)
           VALUES (1, ?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, schema_version = excluded.schema_version,
             payload_json = excluded.payload_json, updated_at = excluded.updated_at`
        ).run(nextRev, CURRENT_SNAPSHOT_SCHEMA_VERSION, JSON.stringify(next), this.now().toISOString())
        db.exec('COMMIT;')
      } catch (err) {
        try { db.exec('ROLLBACK;') } catch { /* ignore */ }
        throw err
      }
    } catch (err) {
      const h = classifyStorageError(err)
      return { ok: false, health: h, error: healthReason(h, err instanceof Error ? err.message : String(err)) }
    }
    this.health = 'healthy'
    this.reason = null
    return { ok: true, revision: nextRev, health: 'healthy' }
  }

  // ---------------------------------------------------------------------------
  // Media blobs (<userData>/media)
  // ---------------------------------------------------------------------------

  private mediaMetaPath(id: string): string {
    const p = path.join(this.mediaDir, `${assertSafeMediaId(id)}.meta.json`)
    if (!isInside(this.mediaDir, p)) throw new MediaIdError(id)
    return p
  }

  private mediaBytesPath(id: string, mimeType: string): string {
    const p = path.join(this.mediaDir, `${assertSafeMediaId(id)}${extForMime(mimeType)}`)
    if (!isInside(this.mediaDir, p)) throw new MediaIdError(id)
    return p
  }

  private assertWritable(): void {
    if (this.db === null) throw new Error(`STORAGE_READ_ONLY: ${this.health}`)
  }

  public putMedia(id: string, blob: MediaBlobRecord): void {
    this.assertWritable()
    assertSafeMediaId(id)
    if (!(blob.bytes instanceof Uint8Array) || blob.bytes.byteLength > MAX_MEDIA_BYTES) {
      throw new Error('INVALID_MEDIA_BYTES')
    }
    const mimeType = typeof blob.mimeType === 'string' && /^[a-z]+\/[a-z0-9.+-]+$/i.test(blob.mimeType)
      ? blob.mimeType.toLowerCase()
      : 'application/octet-stream'
    const previous = this.readMediaMeta(id)
    const bytesPath = this.mediaBytesPath(id, mimeType)
    writeFileAtomic(bytesPath, blob.bytes)
    const meta = {
      id,
      mimeType,
      file: path.basename(bytesPath),
      byteLength: blob.bytes.byteLength,
      sha256: sha256Hex(blob.bytes),
      updatedAt: blob.updatedAt ?? this.now().toISOString()
    }
    writeFileAtomic(this.mediaMetaPath(id), JSON.stringify(meta))
    if (previous && previous.file !== meta.file) {
      try { fs.rmSync(path.join(this.mediaDir, previous.file), { force: true }) } catch { /* ignore */ }
    }
  }

  private readMediaMeta(id: string): { mimeType: string; file: string; sha256?: string; updatedAt?: string } | null {
    const metaPath = this.mediaMetaPath(id)
    if (!fs.existsSync(metaPath)) return null
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Record<string, unknown>
      const file = typeof meta.file === 'string' ? meta.file : ''
      if (!file.startsWith(`${id}.`) || !isInside(this.mediaDir, path.join(this.mediaDir, file))) return null
      return {
        mimeType: typeof meta.mimeType === 'string' ? meta.mimeType : 'application/octet-stream',
        file,
        sha256: typeof meta.sha256 === 'string' ? meta.sha256 : undefined,
        updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : undefined
      }
    } catch {
      return null
    }
  }

  public getMedia(id: string): MediaBlobRecord | null {
    const meta = this.readMediaMeta(id)
    if (!meta) return null
    const bytesPath = path.join(this.mediaDir, meta.file)
    if (!fs.existsSync(bytesPath)) return null
    const buf = fs.readFileSync(bytesPath)
    return {
      mimeType: meta.mimeType,
      bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
      ...(meta.sha256 ? { sha256: meta.sha256 } : {}),
      ...(meta.updatedAt ? { updatedAt: meta.updatedAt } : {})
    }
  }

  public deleteMedia(id: string): void {
    this.assertWritable()
    const meta = this.readMediaMeta(id)
    if (meta) fs.rmSync(path.join(this.mediaDir, meta.file), { force: true })
    fs.rmSync(this.mediaMetaPath(id), { force: true })
  }

  public listMediaIds(): string[] {
    if (!fs.existsSync(this.mediaDir)) return []
    return fs
      .readdirSync(this.mediaDir)
      .filter((name) => name.endsWith('.meta.json'))
      .map((name) => name.slice(0, -'.meta.json'.length))
      .filter((id) => MEDIA_ID_RE.test(id))
      .sort()
  }

  public clearAllMedia(): void {
    this.assertWritable()
    for (const id of this.listMediaIds()) this.deleteMedia(id)
  }

  // ---------------------------------------------------------------------------
  // Pre-import rollback backups (<userData>/backups/pre-import)
  // ---------------------------------------------------------------------------

  private listBackupDirs(): string[] {
    if (!fs.existsSync(this.rollbackDir)) return []
    return fs
      .readdirSync(this.rollbackDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && BACKUP_DIR_RE.test(e.name))
      .map((e) => e.name)
      .sort()
  }

  public saveRollbackBackup(backup: RollbackBackupRecord): void {
    if (!backup || typeof backup.id !== 'string' || !isValidAtlasSealSnapshot(backup.snapshot)) {
      throw new Error('INVALID_ROLLBACK_BACKUP')
    }
    const dirName = `rb-${this.now().getTime().toString().padStart(13, '0')}-${crypto.randomBytes(4).toString('hex')}`
    const finalDir = path.join(this.rollbackDir, dirName)
    const tmpDir = path.join(this.rollbackDir, `.tmp-${dirName}`)
    fs.mkdirSync(path.join(tmpDir, 'media'), { recursive: true })
    try {
      const mediaIndex: Record<string, { mimeType: string; file: string; sha256?: string; updatedAt?: string }> = {}
      for (const [mediaId, blob] of Object.entries(backup.media ?? {})) {
        assertSafeMediaId(mediaId)
        if (!(blob?.bytes instanceof Uint8Array)) throw new Error('INVALID_ROLLBACK_MEDIA')
        const file = `${mediaId}.bin`
        fs.writeFileSync(path.join(tmpDir, 'media', file), blob.bytes)
        mediaIndex[mediaId] = {
          mimeType: typeof blob.mimeType === 'string' ? blob.mimeType : 'application/octet-stream',
          file,
          sha256: blob.sha256 ?? sha256Hex(blob.bytes),
          ...(blob.updatedAt ? { updatedAt: blob.updatedAt } : {})
        }
      }
      const record = {
        id: backup.id,
        createdAt: backup.createdAt,
        reason: backup.reason,
        ...(backup.sourceLabel ? { sourceLabel: backup.sourceLabel } : {}),
        snapshot: backup.snapshot,
        mediaIndex
      }
      fs.writeFileSync(path.join(tmpDir, 'record.json'), JSON.stringify(record))
      fs.renameSync(tmpDir, finalDir)
    } catch (err) {
      try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch { /* ignore */ }
      throw err
    }
    const dirs = this.listBackupDirs()
    for (const old of dirs.slice(0, Math.max(0, dirs.length - MAX_ROLLBACK_SLOTS))) {
      try { fs.rmSync(path.join(this.rollbackDir, old), { recursive: true, force: true }) } catch { /* ignore */ }
    }
  }

  public getLatestRollbackBackup(): RollbackBackupRecord | null {
    const dirs = this.listBackupDirs()
    for (let i = dirs.length - 1; i >= 0; i -= 1) {
      const dir = path.join(this.rollbackDir, dirs[i]!)
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, 'record.json'), 'utf8')) as Record<string, unknown>
        if (!isValidAtlasSealSnapshot(raw.snapshot) || typeof raw.id !== 'string') continue
        const media: Record<string, MediaBlobRecord> = {}
        const index = (raw.mediaIndex ?? {}) as Record<string, { mimeType?: string; file?: string; sha256?: string; updatedAt?: string }>
        for (const [mediaId, entry] of Object.entries(index)) {
          if (!MEDIA_ID_RE.test(mediaId) || entry.file !== `${mediaId}.bin`) continue
          const buf = fs.readFileSync(path.join(dir, 'media', entry.file))
          media[mediaId] = {
            mimeType: entry.mimeType ?? 'application/octet-stream',
            bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength),
            ...(entry.sha256 ? { sha256: entry.sha256 } : {}),
            ...(entry.updatedAt ? { updatedAt: entry.updatedAt } : {})
          }
        }
        return {
          id: raw.id,
          createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
          reason: typeof raw.reason === 'string' ? raw.reason : 'pre-import',
          ...(typeof raw.sourceLabel === 'string' ? { sourceLabel: raw.sourceLabel } : {}),
          snapshot: raw.snapshot,
          media
        }
      } catch {
        continue
      }
    }
    return null
  }

  public clearRollbackBackup(): void {
    for (const dir of this.listBackupDirs()) {
      fs.rmSync(path.join(this.rollbackDir, dir), { recursive: true, force: true })
    }
  }

  /** Restores the latest rollback slot: snapshot (ignoring revision) + full media set. */
  public restoreRollbackBackup(): DataStoreSaveResult {
    const backup = this.getLatestRollbackBackup()
    if (!backup) return { ok: false, health: this.health, error: 'NO_ROLLBACK_BACKUP' }
    const res = this.save(backup.snapshot)
    if (!res.ok) return res
    try {
      this.clearAllMedia()
      for (const [mediaId, blob] of Object.entries(backup.media ?? {})) this.putMedia(mediaId, blob)
    } catch (err) {
      return { ok: false, health: this.health, error: `Snapshot restored but media restore failed: ${String(err)}` }
    }
    this.clearRollbackBackup()
    return { ...res, snapshot: backup.snapshot }
  }

  public close(): void {
    try { this.db?.close() } catch { /* ignore */ }
    this.db = null
  }
}

export function runStep0DatabaseProbe(probeRootDir: string) {
  const nodeSqliteAvailable = typeof nodeSqlite.DatabaseSync === 'function'
  if (!nodeSqliteAvailable) {
    return { ok: false, nodeSqliteAvailable: false, walOk: false, vacuumIntoOk: false, integrityOk: false, storeOk: false }
  }
  fs.mkdirSync(probeRootDir, { recursive: true })
  const workDir = fs.mkdtempSync(path.join(probeRootDir, 'step0-'))
  const dbPath = path.join(workDir, 'probe.db')
  const backupPath = path.join(workDir, 'probe-backup.db')
  let mainDb: DatabaseSync | null = null
  let backupDb: DatabaseSync | null = null
  let store: SqliteAtlasStore | null = null
  try {
    mainDb = new nodeSqlite.DatabaseSync(dbPath)
    const walOk = String(pragmaValue(mainDb, 'journal_mode = WAL') ?? '').toLowerCase() === 'wal'
    mainDb.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT NOT NULL);')
    mainDb.prepare('INSERT INTO t (id, v) VALUES (?, ?)').run(1, 'ok')
    mainDb.exec(`VACUUM INTO '${backupPath.replace(/'/g, "''")}';`)
    backupDb = new nodeSqlite.DatabaseSync(backupPath, { readOnly: true })
    const row = backupDb.prepare('SELECT v FROM t WHERE id = 1').get() as { v?: string } | undefined
    const integrityOk = String(pragmaValue(backupDb, 'integrity_check') ?? '').toLowerCase() === 'ok'
    const vacuumIntoOk = row?.v === 'ok'

    // End-to-end AtlasSeal store roundtrip (snapshot + media + rollback slot).
    store = new SqliteAtlasStore(path.join(workDir, 'store'))
    const snap = createEmptySnapshot()
    const saved = store.save(snap, { expectedRevision: 0 })
    store.putMedia('probe-media', { mimeType: 'image/png', bytes: new Uint8Array([137, 80, 78, 71]) })
    store.saveRollbackBackup({ id: 'probe', createdAt: new Date().toISOString(), reason: 'step0', snapshot: snap })
    const loaded = store.load()
    const storeOk =
      saved.ok === true &&
      loaded.health === 'healthy' &&
      loaded.revision === 1 &&
      store.getMedia('probe-media')?.bytes.byteLength === 4 &&
      store.getLatestRollbackBackup()?.id === 'probe'
    return { ok: walOk && vacuumIntoOk && integrityOk && storeOk, nodeSqliteAvailable, walOk, vacuumIntoOk, integrityOk, storeOk }
  } catch (err) {
    return {
      ok: false,
      nodeSqliteAvailable,
      walOk: false,
      vacuumIntoOk: false,
      integrityOk: false,
      storeOk: false,
      error: err instanceof Error ? err.message : String(err)
    }
  } finally {
    try { store?.close() } catch { /* ignore */ }
    try { backupDb?.close() } catch { /* ignore */ }
    try { mainDb?.close() } catch { /* ignore */ }
    try { fs.rmSync(workDir, { recursive: true, force: true }) } catch { /* ignore */ }
  }
}
