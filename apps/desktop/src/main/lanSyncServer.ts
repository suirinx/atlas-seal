import crypto from 'node:crypto'
import http from 'node:http'
import os from 'node:os'
import {
  LAN_SYNC_ENDPOINTS,
  LAN_SYNC_HEADER_TOKEN,
  LAN_SYNC_MAX_IDLE_MS,
  createLanSyncSessionInfo,
  generateLanSyncToken,
  isPrivateLanHost,
  parseLanSyncQrUri,
  type LanSyncDirection,
  type LanSyncSessionInfo
} from '@atlas-seal/sync'

/**
 * Ephemeral Same-Wi-Fi LAN transfer server (Electron main process only).
 *
 * Lifecycle: started ONLY on explicit renderer request, stopped on explicit stop, after the first
 * successful transfer (single-use token), on window close, or after LAN_SYNC_MAX_IDLE_MS idle.
 * The renderer keeps `connect-src 'none'`; outbound pull/push to a scanned QR URI is performed
 * here in the main process after strict RFC1918 validation.
 */

export const LAN_SYNC_MAX_PACKAGE_BYTES = 150 * 1024 * 1024
const LEGACY_PATHS = { HEALTH: '/health', PACKAGE: '/package' } as const
const BASE64_ENCODING_HEADER = 'x-atlasseal-encoding'

export interface LanSyncServerStartOptions {
  direction: LanSyncDirection
  payloadBytes?: Uint8Array
  deviceName: string
}

export interface LanSyncServerEvents {
  onIncomingPush: (bytes: Uint8Array) => void
  onStopped?: (reason: LanSyncStopReason) => void
}

export type LanSyncStopReason = 'explicit' | 'transfer_complete' | 'idle_timeout' | 'window_closed' | 'restart'

interface NetworkInterfaceLike {
  address: string
  family: string | number
  internal: boolean
}

/** Picks the best non-internal RFC1918 IPv4 address (prefers 192.168 > 10 > 172.16/12). */
export function pickLanIPv4(
  interfaces: NodeJS.Dict<NetworkInterfaceLike[]> = os.networkInterfaces()
): string | null {
  const candidates: Array<{ address: string; score: number }> = []
  for (const [name, list] of Object.entries(interfaces)) {
    for (const info of list ?? []) {
      const isV4 = info.family === 'IPv4' || info.family === 4
      if (!isV4 || info.internal || !isPrivateLanHost(info.address) || info.address.startsWith('127.')) continue
      let score = info.address.startsWith('192.168.') ? 30 : info.address.startsWith('10.') ? 20 : 10
      const lname = name.toLowerCase()
      if (/(wi-?fi|wlan|wireless|ethernet|以太网|无线)/.test(lname)) score += 5
      if (/(vethernet|virtual|vmware|vbox|hyper-v|docker|wsl|loopback|tailscale|zerotier|vpn)/.test(lname)) score -= 15
      candidates.push({ address: info.address, score })
    }
  }
  candidates.sort((a, b) => b.score - a.score)
  return candidates[0]?.address ?? null
}

export function constantTimeTokenEquals(expected: string, provided: unknown): boolean {
  if (typeof provided !== 'string') return false
  const a = crypto.createHash('sha256').update(expected, 'utf8').digest()
  const b = crypto.createHash('sha256').update(provided, 'utf8').digest()
  return crypto.timingSafeEqual(a, b) && provided.length === expected.length
}

function extractToken(req: http.IncomingMessage): string | null {
  const header = req.headers[LAN_SYNC_HEADER_TOKEN]
  if (typeof header === 'string' && header.length > 0) return header
  return null
}

function setSecurityHeaders(res: http.ServerResponse): void {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
}

function sendJson(res: http.ServerResponse, status: number, body: Record<string, unknown>): void {
  const payload = Buffer.from(JSON.stringify(body), 'utf8')
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': payload.byteLength })
  res.end(payload)
}

export class LanSyncServer {
  private server: http.Server | null = null
  private session: LanSyncSessionInfo | null = null
  private payload: Uint8Array | null = null
  private idleTimer: NodeJS.Timeout | null = null
  private consumed = false

  constructor(
    private readonly events: LanSyncServerEvents,
    private readonly options: { idleMs?: number; hostOverride?: string } = {}
  ) {}

  public get isRunning(): boolean {
    return this.server !== null
  }

  public get currentSession(): LanSyncSessionInfo | null {
    return this.session
  }

  public async start(opts: LanSyncServerStartOptions): Promise<{ session: LanSyncSessionInfo; qrUri: string }> {
    await this.stop('restart')
    if (opts.direction === 'pull' && (!opts.payloadBytes || opts.payloadBytes.byteLength === 0)) {
      throw new Error('LAN_PULL_REQUIRES_PAYLOAD')
    }
    if (opts.payloadBytes && opts.payloadBytes.byteLength > LAN_SYNC_MAX_PACKAGE_BYTES) {
      throw new Error('LAN_PAYLOAD_TOO_LARGE')
    }
    const host = this.options.hostOverride ?? pickLanIPv4()
    if (!host) throw new Error('LAN_NO_PRIVATE_IPV4')

    const token = generateLanSyncToken()
    this.payload = opts.direction === 'pull' ? Buffer.from(opts.payloadBytes!) : null
    this.consumed = false

    const server = http.createServer((req, res) => {
      void this.handle(req, res, token, opts.direction)
    })
    server.requestTimeout = 120_000
    server.headersTimeout = 15_000
    server.maxHeadersCount = 40

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen({ port: 0, host: '0.0.0.0', exclusive: true }, () => {
        server.off('error', reject)
        resolve()
      })
    })
    const address = server.address()
    if (!address || typeof address === 'string') {
      server.close()
      throw new Error('LAN_LISTEN_FAILED')
    }
    this.server = server
    const idleMs = this.options.idleMs ?? LAN_SYNC_MAX_IDLE_MS
    this.session = createLanSyncSessionInfo({
      host,
      port: address.port,
      direction: opts.direction,
      deviceName: opts.deviceName,
      token,
      expiresAt: new Date(Date.now() + idleMs).toISOString()
    })
    this.touch()
    return { session: this.session, qrUri: this.session.qrUri }
  }

  private touch(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    const idleMs = this.options.idleMs ?? LAN_SYNC_MAX_IDLE_MS
    this.idleTimer = setTimeout(() => {
      void this.stop('idle_timeout')
    }, idleMs)
    this.idleTimer.unref?.()
  }

  private async handle(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    token: string,
    direction: LanSyncDirection
  ): Promise<void> {
    setSecurityHeaders(res)
    const remote = req.socket.remoteAddress?.replace(/^::ffff:/, '') ?? ''
    if (remote !== '::1' && !isPrivateLanHost(remote)) {
      sendJson(res, 403, { ok: false, error: 'LAN_REMOTE_REJECTED' })
      return
    }
    let url: URL
    try {
      url = new URL(req.url ?? '/', 'http://lan.invalid')
    } catch {
      sendJson(res, 400, { ok: false, error: 'BAD_REQUEST' })
      return
    }
    const method = (req.method ?? 'GET').toUpperCase()
    const pathname = url.pathname.replace(/\/+$/, '') || '/'

    // Require header-only x-atlasseal-token auth BEFORE extending TTL or handling any endpoint
    if (this.consumed || !constantTimeTokenEquals(token, extractToken(req))) {
      sendJson(res, 401, { ok: false, error: 'LAN_TOKEN_REJECTED' })
      return
    }
    this.touch()

    if (pathname === LAN_SYNC_ENDPOINTS.HEALTH || pathname === LEGACY_PATHS.HEALTH) {
      if (method !== 'GET') {
        sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' })
        return
      }
      sendJson(res, 200, { ok: true, app: 'atlas-seal', direction, deviceName: this.session?.deviceName ?? '' })
      return
    }

    if (pathname !== LAN_SYNC_ENDPOINTS.SEALPACK && pathname !== LEGACY_PATHS.PACKAGE) {
      sendJson(res, 404, { ok: false, error: 'NOT_FOUND' })
      return
    }

    if (method === 'GET') {
      if (direction !== 'pull' || !this.payload) {
        sendJson(res, 405, { ok: false, error: 'DIRECTION_MISMATCH' })
        return
      }
      this.consumed = true
      const bytes = this.payload
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': bytes.byteLength,
        'Content-Disposition': 'attachment; filename="atlas-seal.sealpack"'
      })
      res.end(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), () => {
        void this.stop('transfer_complete')
      })
      return
    }

    if (method === 'POST' || method === 'PUT') {
      if (direction !== 'push') {
        sendJson(res, 405, { ok: false, error: 'DIRECTION_MISMATCH' })
        return
      }
      const declared = Number(req.headers['content-length'] ?? '0')
      const isBase64 = String(req.headers[BASE64_ENCODING_HEADER] ?? '').toLowerCase() === 'base64'
      const limit = isBase64 ? Math.ceil((LAN_SYNC_MAX_PACKAGE_BYTES * 4) / 3) + 8 : LAN_SYNC_MAX_PACKAGE_BYTES
      if (Number.isFinite(declared) && declared > limit) {
        sendJson(res, 413, { ok: false, error: 'LAN_PAYLOAD_TOO_LARGE' })
        req.destroy()
        return
      }
      this.consumed = true
      const chunks: Buffer[] = []
      let total = 0
      let settled = false
      const rollbackOnAbort = (): void => {
        if (settled) return
        settled = true
        if (this.server !== null) {
          this.consumed = false
        }
      }
      req.on('data', (chunk: Buffer) => {
        if (settled) return
        total += chunk.byteLength
        if (total > limit) {
          settled = true
          if (this.server !== null) this.consumed = false
          sendJson(res, 413, { ok: false, error: 'LAN_PAYLOAD_TOO_LARGE' })
          req.destroy()
          return
        }
        chunks.push(chunk)
        this.touch()
      })
      req.on('aborted', rollbackOnAbort)
      req.on('error', rollbackOnAbort)
      req.on('close', () => {
        if (!req.complete) {
          rollbackOnAbort()
        }
      })
      req.on('end', () => {
        if (settled) return
        if (!req.complete) {
          rollbackOnAbort()
          return
        }
        settled = true
        let body = Buffer.concat(chunks)
        if (isBase64) body = Buffer.from(body.toString('ascii').replace(/\s+/g, ''), 'base64')
        if (body.byteLength === 0 || body.byteLength > LAN_SYNC_MAX_PACKAGE_BYTES) {
          if (this.server !== null) this.consumed = false
          sendJson(res, 400, { ok: false, error: 'LAN_EMPTY_OR_OVERSIZED_PAYLOAD' })
          return
        }
        sendJson(res, 200, { ok: true, receivedBytes: body.byteLength })
        try {
          this.events.onIncomingPush(new Uint8Array(body.buffer, body.byteOffset, body.byteLength))
        } finally {
          void this.stop('transfer_complete')
        }
      })
      return
    }

    sendJson(res, 405, { ok: false, error: 'METHOD_NOT_ALLOWED' })
  }

  public async stop(reason: LanSyncStopReason = 'explicit'): Promise<void> {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
      this.idleTimer = null
    }
    const server = this.server
    const hadSession = this.session !== null
    this.server = null
    this.session = null
    this.payload = null
    this.consumed = true
    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections?.()
      })
    }
    if (hadSession && reason !== 'restart') this.events.onStopped?.(reason)
  }
}

// -----------------------------------------------------------------------------
// Outbound client (main process) — used for desktop -> phone pull / push.
// -----------------------------------------------------------------------------

function requestLan(
  qrUri: string,
  method: 'GET' | 'POST',
  body?: Uint8Array,
  timeoutMs = 120_000
): Promise<Buffer> {
  const parsed = parseLanSyncQrUri(qrUri)
  if (!isPrivateLanHost(parsed.host)) throw new Error('LAN_HOST_REJECTED')
  return new Promise<Buffer>((resolve, reject) => {
    const req = http.request(
      {
        host: parsed.host,
        port: parsed.port,
        path: LAN_SYNC_ENDPOINTS.SEALPACK,
        method,
        timeout: timeoutMs,
        headers: {
          [LAN_SYNC_HEADER_TOKEN]: parsed.token,
          ...(body ? { 'Content-Type': 'application/octet-stream', 'Content-Length': body.byteLength } : {})
        }
      },
      (res) => {
        const chunks: Buffer[] = []
        let total = 0
        res.on('data', (chunk: Buffer) => {
          total += chunk.byteLength
          if (total > LAN_SYNC_MAX_PACKAGE_BYTES) {
            req.destroy(new Error('LAN_PAYLOAD_TOO_LARGE'))
            return
          }
          chunks.push(chunk)
        })
        res.on('end', () => {
          const status = res.statusCode ?? 0
          if (status < 200 || status >= 300) {
            reject(new Error(`LAN_HTTP_${status}`))
            return
          }
          resolve(Buffer.concat(chunks))
        })
        res.on('error', reject)
      }
    )
    req.on('timeout', () => req.destroy(new Error('LAN_TIMEOUT')))
    req.on('error', reject)
    if (body) req.end(Buffer.from(body.buffer, body.byteOffset, body.byteLength))
    else req.end()
  })
}

export async function pullSealpackFromUri(qrUri: string): Promise<Uint8Array> {
  const parsed = parseLanSyncQrUri(qrUri)
  if (parsed.direction !== 'pull') throw new Error('LAN_DIRECTION_MISMATCH')
  const buf = await requestLan(qrUri, 'GET')
  if (buf.byteLength === 0) throw new Error('LAN_EMPTY_PAYLOAD')
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
}

export async function pushSealpackToUri(qrUri: string, bytes: Uint8Array): Promise<void> {
  const parsed = parseLanSyncQrUri(qrUri)
  if (parsed.direction !== 'push') throw new Error('LAN_DIRECTION_MISMATCH')
  if (bytes.byteLength === 0 || bytes.byteLength > LAN_SYNC_MAX_PACKAGE_BYTES) throw new Error('LAN_PAYLOAD_SIZE_INVALID')
  await requestLan(qrUri, 'POST', bytes)
}
