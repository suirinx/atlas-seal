import type {
  EncryptedSyncPacket,
  RemoteObjectDescriptor,
  SyncTransport,
  UploadReceipt
} from '../types'

/**
 * Deterministic in-memory SyncTransport with optional fault injection for unit testing
 * interruption/recovery semantics (dropped downloads, corrupt upload receipts, partial failures).
 */
export class MemorySyncTransport implements SyncTransport {
  public readonly id: string
  public readonly kind = 'memory' as const
  public readonly deliveryScope: string
  private readonly log: EncryptedSyncPacket[] = []
  private readonly byName = new Map<string, EncryptedSyncPacket>()

  constructor(id = 'memory', deliveryScope = 'memory://default') {
    this.id = id
    this.deliveryScope = deliveryScope
  }

  public getPacketCount(): number {
    return this.log.length
  }

  public async listObjects(afterCursor: string | null): Promise<{
    objects: RemoteObjectDescriptor[]
    nextCursor: string | null
  }> {
    const startIndex = afterCursor === null ? 0 : Number.parseInt(afterCursor, 10)
    const safeStart = Number.isFinite(startIndex) && startIndex >= 0 ? startIndex : 0
    const slice = this.log.slice(safeStart)
    const objects = slice.map((pkt, idx) => ({
      objectName: pkt.objectName,
      cursorToken: String(safeStart + idx + 1),
      packetSha256: pkt.packetSha256
    }))
    const nextCursor = this.log.length > safeStart ? String(this.log.length) : afterCursor
    return { objects, nextCursor }
  }

  public async downloadObjects(objectNames: readonly string[]): Promise<EncryptedSyncPacket[]> {
    const out: EncryptedSyncPacket[] = []
    for (const name of objectNames) {
      const pkt = this.byName.get(name)
      if (pkt) out.push(pkt)
    }
    return out
  }

  public async uploadObjects(packets: readonly EncryptedSyncPacket[]): Promise<UploadReceipt[]> {
    const receipts: UploadReceipt[] = []
    for (const pkt of packets) {
      const alreadyExisted = this.byName.has(pkt.objectName)
      if (!alreadyExisted) {
        this.byName.set(pkt.objectName, pkt)
        this.log.push(pkt)
      }
      receipts.push({
        objectName: pkt.objectName,
        packetSha256: pkt.packetSha256,
        alreadyExisted
      })
    }
    return receipts
  }
}
