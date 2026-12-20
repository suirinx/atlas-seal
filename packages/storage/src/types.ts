import type { AtlasSealSnapshot, CURRENT_SNAPSHOT_SCHEMA_VERSION } from '@atlas-seal/core'

export type StorageHealth =
  | 'not_found_clean'
  | 'healthy'
  | 'truncated_zero_bytes'
  | 'orphaned_wal_shm'
  | 'corrupted_readonly'
  | 'file_locked'
  | 'permission_denied'
  | 'disk_full'
  | 'schema_too_new'

export function isReadOnlyStorageHealth(health: StorageHealth): boolean {
  return health !== 'healthy' && health !== 'not_found_clean'
}

export interface StorageEnvelope {
  schemaVersion: typeof CURRENT_SNAPSHOT_SCHEMA_VERSION
  revision: number
  updatedAt: string
  snapshot: AtlasSealSnapshot
}

export interface MediaBlobRecord {
  mimeType: string
  bytes: Uint8Array
  sha256?: string
  updatedAt?: string
}

export interface RollbackBackupRecord {
  id: string
  createdAt: string
  reason: string
  sourceLabel?: string
  snapshot: AtlasSealSnapshot
  media?: Record<string, MediaBlobRecord>
}

export interface DataStoreLoadResult {
  snapshot: AtlasSealSnapshot
  revision: number
  health: StorageHealth
  reason: string | null
  corruptedRaw: string | null
  quarantinePath: string | null
  backend: 'indexeddb' | 'sqlite' | 'capacitor-sqlite' | 'memory'
}

export interface DataStoreSaveOptions {
  expectedRevision?: number
  allowOverwriteCorrupted?: boolean
  confirmedCorruptedRaw?: string | null
}

export interface DataStoreSaveResult {
  ok: boolean
  revision?: number
  health?: StorageHealth
  error?: string
  snapshot?: AtlasSealSnapshot
  recoveredExternally?: boolean
  corruptedRaw?: string | null
}

/**
 * Unified platform-agnostic atomic DataStore contract shared across Web/Android IndexedDB,
 * Windows Electron (`node:sqlite` + media folder + pre-import rollback), and in-memory tests.
 */
export interface AtlasSealDataStore {
  readonly backend: DataStoreLoadResult['backend']

  load(): Promise<DataStoreLoadResult>
  save(next: AtlasSealSnapshot, options?: DataStoreSaveOptions): Promise<DataStoreSaveResult>

  putMedia(id: string, blob: MediaBlobRecord): Promise<void>
  getMedia(id: string): Promise<MediaBlobRecord | null>
  deleteMedia(id: string): Promise<void>
  listMediaIds(): Promise<string[]>
  clearAllMedia(): Promise<void>

  saveRollbackBackup(backup: RollbackBackupRecord): Promise<void>
  getLatestRollbackBackup(): Promise<RollbackBackupRecord | null>
  clearRollbackBackup(): Promise<void>
  restoreRollbackBackup?(): Promise<DataStoreSaveResult>

  subscribe?(onChange: () => void): () => void
}
