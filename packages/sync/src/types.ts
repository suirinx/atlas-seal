export type SyncWriteMode = 'companion' | 'peer'

export type SyncTransportKind = 'memory' | 'folder' | 'webdav' | 'lan' | 'drive' | 'cloud'

export interface SyncOperation {
  operationId: string
  ledgerId: string
  actorId: string
  seq: number
  createdAt: string
  opType: string
  entityId: string
  payload: Record<string, unknown>
}

export interface EncryptedSyncPacket {
  schemaVersion: 1
  keyEpoch: number
  objectName: string
  packetSha256: string
  /** Base64-encoded 12-byte AES-GCM IV */
  ivBase64: string
  /** Base64-encoded AES-256-GCM ciphertext + auth tag */
  ciphertextBase64: string
}

export interface RemoteObjectDescriptor {
  objectName: string
  cursorToken: string
  packetSha256?: string
}

export interface UploadReceipt {
  objectName: string
  packetSha256: string
  alreadyExisted: boolean
}

/**
 * Pluggable transport interface decoupled from write mode (`companion | peer`).
 * Implementations can back onto local folders/SAF, WebDAV, LAN HTTP, Google Drive,
 * or encrypted cloud buckets (Supabase Storage / S3) without changing SyncCoordinator.
 */
export interface SyncTransport {
  readonly id: string
  readonly kind: SyncTransportKind
  /** Distinct target identifier (e.g. canonical folder path or bucket URL) for per-target delivery tracking. */
  readonly deliveryScope: string
  listObjects(afterCursor: string | null): Promise<{
    objects: RemoteObjectDescriptor[]
    nextCursor: string | null
  }>
  downloadObjects(objectNames: readonly string[]): Promise<EncryptedSyncPacket[]>
  uploadObjects(packets: readonly EncryptedSyncPacket[]): Promise<UploadReceipt[]>
}

/**
 * Optional Cloud Sync Track contract (e.g. Supabase ciphertext rows, PowerSync, ElectricSQL).
 * Cloud adapters MUST treat sensitive payloads as client-side E2EE ciphertext blobs.
 */
export interface CloudSyncAdapter extends SyncTransport {
  readonly kind: 'cloud'
  readonly provider: 'supabase' | 'powersync' | 'electricsql' | 'custom'
  getAuthStatus(): Promise<{ authenticated: boolean; subjectId: string | null }>
}

export interface SyncStateStore {
  listLocalOperations(ledgerId: string): SyncOperation[]
  appendLocalOperation(op: SyncOperation): void
  mergeRemoteOperations(ops: readonly SyncOperation[]): Promise<number> | number
  getDeliveredOpIds(deliveryScopeKey: string): ReadonlySet<string>
  markDeliveredOpIds(deliveryScopeKey: string, opIds: readonly string[]): void
  getRemoteCursor(deliveryScopeKey: string): string | null
  setRemoteCursor(deliveryScopeKey: string, cursor: string): void
  getSeenObjectNames(deliveryScopeKey: string): ReadonlySet<string>
  markSeenObjectNames(deliveryScopeKey: string, names: readonly string[]): void
}

export interface SyncRunSummary {
  transportId: string
  deliveryScopeKey: string
  writeMode: SyncWriteMode
  downloadedObjects: number
  mergedOps: number
  uploadedOps: number
  remoteCursor: string | null
}
