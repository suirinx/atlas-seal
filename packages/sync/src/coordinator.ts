import { decryptOperationBatch, encryptOperationBatch, sha256Hex } from './crypto'
import type {
  SyncOperation,
  SyncRunSummary,
  SyncStateStore,
  SyncTransport,
  SyncWriteMode
} from './types'

export class InMemorySyncStateStore implements SyncStateStore {
  private readonly opsById = new Map<string, SyncOperation>()
  private readonly deliveredByScope = new Map<string, Set<string>>()
  private readonly cursorByScope = new Map<string, string>()
  private readonly seenByScope = new Map<string, Set<string>>()

  public listLocalOperations(ledgerId: string): SyncOperation[] {
    return [...this.opsById.values()]
      .filter((op) => op.ledgerId === ledgerId)
      .sort((a, b) => a.seq - b.seq || a.operationId.localeCompare(b.operationId))
  }

  public appendLocalOperation(op: SyncOperation): void {
    this.opsById.set(op.operationId, op)
  }

  public mergeRemoteOperations(ops: readonly SyncOperation[]): number {
    let inserted = 0
    for (const op of ops) {
      if (!this.opsById.has(op.operationId)) {
        this.opsById.set(op.operationId, op)
        inserted += 1
      }
    }
    return inserted
  }

  public getDeliveredOpIds(deliveryScopeKey: string): ReadonlySet<string> {
    return this.deliveredByScope.get(deliveryScopeKey) ?? new Set<string>()
  }

  public markDeliveredOpIds(deliveryScopeKey: string, opIds: readonly string[]): void {
    let set = this.deliveredByScope.get(deliveryScopeKey)
    if (!set) {
      set = new Set<string>()
      this.deliveredByScope.set(deliveryScopeKey, set)
    }
    for (const id of opIds) set.add(id)
  }

  public getRemoteCursor(deliveryScopeKey: string): string | null {
    return this.cursorByScope.get(deliveryScopeKey) ?? null
  }

  public setRemoteCursor(deliveryScopeKey: string, cursor: string): void {
    this.cursorByScope.set(deliveryScopeKey, cursor)
  }

  public getSeenObjectNames(deliveryScopeKey: string): ReadonlySet<string> {
    return this.seenByScope.get(deliveryScopeKey) ?? new Set<string>()
  }

  public markSeenObjectNames(deliveryScopeKey: string, names: readonly string[]): void {
    let set = this.seenByScope.get(deliveryScopeKey)
    if (!set) {
      set = new Set<string>()
      this.seenByScope.set(deliveryScopeKey, set)
    }
    for (const n of names) set.add(n)
  }
}

export interface SyncCoordinatorOptions {
  ledgerId: string
  key: CryptoKey
  keyEpoch?: number
  writeMode: SyncWriteMode
  store: SyncStateStore
  isReadOnlyLocked?: () => boolean
}

/**
 * Single-Mutex E2EE SyncCoordinator embodying strict recovery invariants:
 * 1. Delivery scope is keyed by SHA-256([ledgerId, transport.id, transport.deliveryScope]).
 * 2. Remote cursor & seen object sets advance ONLY AFTER full download, decryption, and merge succeed.
 * 3. Outbox delivery marks advance ONLY AFTER upload receipt confirms exact objectName + packetSha256.
 * 4. Write mode (`companion` read-only vs `peer` read-write) is decoupled from transport implementation.
 */
export class SyncCoordinator {
  private readonly ledgerId: string
  private readonly key: CryptoKey
  private readonly keyEpoch: number
  private readonly writeMode: SyncWriteMode
  private readonly store: SyncStateStore
  private readonly isReadOnlyLocked: () => boolean
  private readonly transports = new Map<string, SyncTransport>()
  private mutex: Promise<void> = Promise.resolve()

  constructor(options: SyncCoordinatorOptions) {
    this.ledgerId = options.ledgerId
    this.key = options.key
    this.keyEpoch = options.keyEpoch ?? 1
    this.writeMode = options.writeMode
    this.store = options.store
    this.isReadOnlyLocked = options.isReadOnlyLocked ?? (() => false)
  }

  public registerTransport(transport: SyncTransport): void {
    this.transports.set(transport.id, transport)
  }

  public unregisterTransport(transportId: string): void {
    this.transports.delete(transportId)
  }

  public async computeDeliveryScopeKey(transport: SyncTransport): Promise<string> {
    const hash = await sha256Hex(
      JSON.stringify([this.ledgerId, transport.id, transport.deliveryScope])
    )
    return `sync.delivery.${hash}`
  }

  public async syncNow(transportId?: string): Promise<SyncRunSummary[]> {
    const run = async (): Promise<SyncRunSummary[]> => {
      if (this.isReadOnlyLocked()) {
        throw new Error('SYNC_HALTED_READONLY: sync is blocked while local storage is in read-only recovery mode')
      }
      const targets = transportId
        ? [this.transports.get(transportId)].filter((t): t is SyncTransport => Boolean(t))
        : [...this.transports.values()]

      if (transportId && targets.length === 0) {
        throw new Error(`SYNC_TRANSPORT_NOT_FOUND: ${transportId}`)
      }

      const summaries: SyncRunSummary[] = []
      for (const transport of targets) {
        summaries.push(await this.syncSingleTransport(transport))
      }
      return summaries
    }

    let release!: () => void
    const prev = this.mutex
    this.mutex = new Promise<void>((resolve) => {
      release = resolve
    })
    await prev
    try {
      return await run()
    } finally {
      release()
    }
  }

  private async syncSingleTransport(transport: SyncTransport): Promise<SyncRunSummary> {
    const scopeKey = await this.computeDeliveryScopeKey(transport)
    const currentCursor = this.store.getRemoteCursor(scopeKey)
    const seen = this.store.getSeenObjectNames(scopeKey)

    // --- 1. Pull phase (strict post-merge cursor & seen advancement) ---
    const listing = await transport.listObjects(currentCursor)
    const pendingNames = listing.objects
      .map((o) => o.objectName)
      .filter((name) => !seen.has(name))

    let mergedOps = 0
    if (pendingNames.length > 0) {
      const packets = await transport.downloadObjects(pendingNames)
      const byName = new Map(packets.map((p) => [p.objectName, p]))
      for (const expectedName of pendingNames) {
        if (!byName.has(expectedName)) {
          throw new Error(`INCOMPLETE_SYNC_DOWNLOAD: missing packet ${expectedName}`)
        }
      }

      const decodedOps: SyncOperation[] = []
      for (const expectedName of pendingNames) {
        const packet = byName.get(expectedName)!
        const batch = await decryptOperationBatch(this.key, this.ledgerId, packet)
        decodedOps.push(...batch)
      }

      // Merge MUST succeed completely BEFORE advancing seen set or remote cursor!
      mergedOps = await this.store.mergeRemoteOperations(decodedOps)
      this.store.markSeenObjectNames(scopeKey, pendingNames)
    }

    if (listing.nextCursor !== null) {
      this.store.setRemoteCursor(scopeKey, listing.nextCursor)
    }

    // --- 2. Push phase (skipped in companion mode; strict receipt check in peer mode) ---
    let uploadedOps = 0
    if (this.writeMode === 'peer') {
      const delivered = this.store.getDeliveredOpIds(scopeKey)
      const undelivered = this.store
        .listLocalOperations(this.ledgerId)
        .filter((op) => !delivered.has(op.operationId))

      if (undelivered.length > 0) {
        const packet = await encryptOperationBatch(this.key, this.ledgerId, this.keyEpoch, undelivered)
        const receipts = await transport.uploadObjects([packet])
        const receipt = receipts.find((r) => r.objectName === packet.objectName)
        if (!receipt) {
          throw new Error(`MISSING_UPLOAD_RECEIPT: no receipt for ${packet.objectName}`)
        }
        if (receipt.packetSha256 !== packet.packetSha256) {
          throw new Error(
            `INVALID_UPLOAD_RECEIPT: digest mismatch for ${packet.objectName} (expected ${packet.packetSha256}, got ${receipt.packetSha256})`
          )
        }
        this.store.markDeliveredOpIds(
          scopeKey,
          undelivered.map((o) => o.operationId)
        )
        this.store.markSeenObjectNames(scopeKey, [packet.objectName])
        uploadedOps = undelivered.length
      }
    }

    return {
      transportId: transport.id,
      deliveryScopeKey: scopeKey,
      writeMode: this.writeMode,
      downloadedObjects: pendingNames.length,
      mergedOps,
      uploadedOps,
      remoteCursor: this.store.getRemoteCursor(scopeKey)
    }
  }
}
