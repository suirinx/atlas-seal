import fs from 'node:fs'
import path from 'node:path'
import type {
  EncryptedSyncPacket,
  RemoteObjectDescriptor,
  SyncTransport,
  UploadReceipt
} from '../types'

/**
 * Concrete Zero-Server E2EE Folder SyncTransport (Desktop / synced folder / SAF mirror).
 * Writes encrypted JSON packets atomically via sibling temp files + rename so readers never
 * observe half-written ciphertext.
 */
export class FolderSyncTransport implements SyncTransport {
  public readonly id: string
  public readonly kind = 'folder' as const
  public readonly deliveryScope: string
  public readonly vaultDir: string
  private readonly opsDir: string

  constructor(options: { rootDir: string; ledgerId: string; id?: string }) {
    this.id = options.id ?? 'folder'
    const resolvedRoot = path.resolve(options.rootDir)
    this.vaultDir = path.join(resolvedRoot, `vault-${options.ledgerId}`)
    this.opsDir = path.join(this.vaultDir, 'operations')
    this.deliveryScope = this.vaultDir.toLowerCase()
  }

  private ensureDirs(): void {
    fs.mkdirSync(this.opsDir, { recursive: true })
  }

  public async listObjects(afterCursor: string | null): Promise<{
    objects: RemoteObjectDescriptor[]
    nextCursor: string | null
  }> {
    this.ensureDirs()
    const files = fs
      .readdirSync(this.opsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.enc.json'))
      .map((e) => e.name)
      .sort()

    const filtered = afterCursor ? files.filter((name) => name > afterCursor) : files
    const objects: RemoteObjectDescriptor[] = filtered.map((name) => ({
      objectName: name,
      cursorToken: name
    }))
    const nextCursor = filtered.length > 0 ? filtered[filtered.length - 1] : afterCursor
    return { objects, nextCursor }
  }

  private resolveSafeObjectPath(name: string): string {
    if (
      typeof name !== 'string' ||
      name.length === 0 ||
      name === '.' ||
      name === '..' ||
      name.includes('/') ||
      name.includes('\\') ||
      name.includes('..') ||
      name.includes('\0') ||
      /[\x00-\x1f\x7f]/.test(name) ||
      path.basename(name) !== name
    ) {
      throw new Error(`INVALID_OBJECT_NAME: ${String(name)}`)
    }
    const targetPath = path.resolve(this.opsDir, name)
    const rel = path.relative(this.opsDir, targetPath)
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error(`INVALID_OBJECT_NAME: ${name}`)
    }
    return targetPath
  }

  public async downloadObjects(objectNames: readonly string[]): Promise<EncryptedSyncPacket[]> {
    this.ensureDirs()
    const packets: EncryptedSyncPacket[] = []
    for (const name of objectNames) {
      const fullPath = this.resolveSafeObjectPath(name)
      if (!fs.existsSync(fullPath)) continue
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as EncryptedSyncPacket
      packets.push(parsed)
    }
    return packets
  }

  public async uploadObjects(packets: readonly EncryptedSyncPacket[]): Promise<UploadReceipt[]> {
    this.ensureDirs()
    const receipts: UploadReceipt[] = []
    for (const pkt of packets) {
      const targetPath = this.resolveSafeObjectPath(pkt.objectName)
      const alreadyExisted = fs.existsSync(targetPath)
      if (!alreadyExisted) {
        const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`
        fs.writeFileSync(tmpPath, `${JSON.stringify(pkt, null, 2)}\n`, 'utf8')
        fs.renameSync(tmpPath, targetPath)
      }
      const stored = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as EncryptedSyncPacket
      receipts.push({
        objectName: stored.objectName,
        packetSha256: stored.packetSha256,
        alreadyExisted
      })
    }
    return receipts
  }
}
