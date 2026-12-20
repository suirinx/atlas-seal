/**
 * LAN Same-Wi-Fi QR Direct Transfer URI & HTTP Contract for AtlasSeal.
 *
 * Strictly restricts LAN transfer hosts to RFC1918 private IPv4 ranges
 * (10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16) and localhost/loopback
 * so scanned QR codes can never redirect transfer traffic to public servers.
 */

export const LAN_SYNC_URI_SCHEME = 'atlasseal-lan'
export const LAN_SYNC_TOKEN_HEX_LENGTH = 64
export const LAN_SYNC_MAX_IDLE_MS = 5 * 60 * 1000
export const LAN_SYNC_HEADER_TOKEN = 'x-atlasseal-token'

export const LAN_SYNC_ENDPOINTS = {
  HEALTH: '/api/v1/health',
  SEALPACK: '/api/v1/sealpack'
} as const

export type LanSyncDirection = 'pull' | 'push'

export interface LanSyncQrParams {
  host: string
  port: number
  token: string
  direction: LanSyncDirection
  deviceName?: string
}

export interface ParsedLanSyncQrUri {
  host: string
  port: number
  token: string
  direction: LanSyncDirection
  deviceName: string
  httpBaseUrl: string
}

export interface LanSyncSessionInfo {
  host: string
  port: number
  token: string
  direction: LanSyncDirection
  deviceName: string
  qrUri: string
  httpBaseUrl: string
  expiresAt?: string
}

export type LanSyncErrorCode =
  | 'INVALID_LAN_URI'
  | 'INVALID_LAN_SCHEME'
  | 'INVALID_LAN_HOST'
  | 'INVALID_LAN_PORT'
  | 'INVALID_LAN_TOKEN'
  | 'INVALID_LAN_DIRECTION'

export class LanSyncProtocolError extends Error {
  public readonly code: LanSyncErrorCode

  constructor(code: LanSyncErrorCode, message: string) {
    super(`${code}: ${message}`)
    this.name = 'LanSyncProtocolError'
    this.code = code
  }
}

const STRICT_HEX_64_RE = /^[0-9a-fA-F]{64}$/
const STRICT_PORT_RE = /^[1-9]\d{0,4}$/
const STRICT_IPV4_OCTET_RE = /^(?:0|[1-9]\d{0,2})$/
const MAX_DEVICE_NAME_LEN = 120

/**
 * Generates a cryptographically random 256-bit (64 lowercase hex characters) single-use LAN token.
 */
export function generateLanSyncToken(): string {
  const bytes = new Uint8Array(32)
  globalThis.crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Returns true ONLY for RFC1918 private IPv4 addresses (10.0.0.0/8, 172.16.0.0/12,
 * 192.168.0.0/16), IPv4 loopback (127.0.0.0/8), or 'localhost'.
 * Rejects public IPs, CGNAT, link-local, domains, IPv6, and malformed octets.
 */
export function isPrivateLanHost(host: string): boolean {
  if (typeof host !== 'string') return false
  const normalized = host.trim().toLowerCase()
  if (normalized.length === 0) return false
  if (normalized === 'localhost') return true

  const parts = normalized.split('.')
  if (parts.length !== 4) return false

  const octets: number[] = []
  for (const part of parts) {
    if (!STRICT_IPV4_OCTET_RE.test(part)) return false
    const value = Number.parseInt(part, 10)
    if (value < 0 || value > 255) return false
    octets.push(value)
  }

  const [a, b] = octets
  // 10.0.0.0/8 (RFC1918)
  if (a === 10) return true
  // 172.16.0.0/12 (RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true
  // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 168) return true
  // 127.0.0.0/8 (localhost loopback)
  if (a === 127) return true

  return false
}

export function isValidLanSyncPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535
}

export function isValidLanSyncToken(token: string): boolean {
  return typeof token === 'string' && STRICT_HEX_64_RE.test(token)
}

export function isValidLanSyncDirection(direction: string): direction is LanSyncDirection {
  return direction === 'pull' || direction === 'push'
}

/**
 * Builds a validated `atlasseal-lan://<host>:<port>?token=<token>&dir=<pull|push>&name=<encoded>` QR URI.
 */
export function buildLanSyncQrUri(params: LanSyncQrParams): string {
  const host = typeof params.host === 'string' ? params.host.trim().toLowerCase() : ''
  if (!isPrivateLanHost(host)) {
    throw new LanSyncProtocolError(
      'INVALID_LAN_HOST',
      `Host "${params.host}" is not an RFC1918 private IPv4 address or localhost`
    )
  }
  if (!isValidLanSyncPort(params.port)) {
    throw new LanSyncProtocolError(
      'INVALID_LAN_PORT',
      `Port "${String(params.port)}" must be an integer between 1 and 65535`
    )
  }
  if (!isValidLanSyncToken(params.token)) {
    throw new LanSyncProtocolError(
      'INVALID_LAN_TOKEN',
      'Token must be a 64-character hexadecimal string (256-bit)'
    )
  }
  if (!isValidLanSyncDirection(params.direction)) {
    throw new LanSyncProtocolError(
      'INVALID_LAN_DIRECTION',
      `Direction must be "pull" or "push", received "${String(params.direction)}"`
    )
  }

  const deviceName = (params.deviceName ?? '').trim().slice(0, MAX_DEVICE_NAME_LEN)
  const base = `${LAN_SYNC_URI_SCHEME}://${host}:${params.port}?token=${params.token}&dir=${params.direction}`
  return deviceName.length > 0 ? `${base}&name=${encodeURIComponent(deviceName)}` : base
}

/**
 * Parses and strictly validates a LAN Same-Wi-Fi transfer QR URI.
 */
export function parseLanSyncQrUri(rawUri: string): ParsedLanSyncQrUri {
  if (typeof rawUri !== 'string') {
    throw new LanSyncProtocolError('INVALID_LAN_URI', 'URI must be a string')
  }
  const trimmed = rawUri.trim()
  if (trimmed.length === 0) {
    throw new LanSyncProtocolError('INVALID_LAN_URI', 'URI cannot be empty')
  }

  const schemePrefix = `${LAN_SYNC_URI_SCHEME}://`
  if (!trimmed.toLowerCase().startsWith(schemePrefix)) {
    throw new LanSyncProtocolError(
      'INVALID_LAN_SCHEME',
      `URI must start with "${schemePrefix}"`
    )
  }

  const remainder = trimmed.slice(schemePrefix.length)
  if (remainder.includes('#') || remainder.includes('@') || /[\s\\]/.test(remainder)) {
    throw new LanSyncProtocolError(
      'INVALID_LAN_URI',
      'URI contains disallowed characters (userinfo, fragment, or whitespace)'
    )
  }

  const qIndex = remainder.indexOf('?')
  if (qIndex === -1) {
    throw new LanSyncProtocolError('INVALID_LAN_URI', 'URI is missing required query parameters')
  }

  let authority = remainder.slice(0, qIndex)
  const queryStr = remainder.slice(qIndex + 1)

  if (authority.endsWith('/')) {
    authority = authority.slice(0, -1)
  }
  if (authority.includes('/')) {
    throw new LanSyncProtocolError('INVALID_LAN_URI', 'URI must not contain a path segment')
  }

  const colonIndex = authority.lastIndexOf(':')
  if (colonIndex <= 0 || authority.indexOf(':') !== colonIndex) {
    throw new LanSyncProtocolError('INVALID_LAN_PORT', 'URI authority must be in <host>:<port> format')
  }

  const host = authority.slice(0, colonIndex).toLowerCase()
  const portStr = authority.slice(colonIndex + 1)

  if (!isPrivateLanHost(host)) {
    throw new LanSyncProtocolError(
      'INVALID_LAN_HOST',
      `Host "${host}" is not an RFC1918 private IPv4 address or localhost`
    )
  }

  if (!STRICT_PORT_RE.test(portStr)) {
    throw new LanSyncProtocolError('INVALID_LAN_PORT', `Invalid port "${portStr}"`)
  }
  const port = Number.parseInt(portStr, 10)
  if (!isValidLanSyncPort(port)) {
    throw new LanSyncProtocolError('INVALID_LAN_PORT', `Port ${port} is out of valid range 1..65535`)
  }

  const searchParams = new URLSearchParams(queryStr)
  const token = searchParams.get('token') ?? ''
  if (!isValidLanSyncToken(token)) {
    throw new LanSyncProtocolError(
      'INVALID_LAN_TOKEN',
      'Query parameter "token" must be a 64-character hexadecimal string'
    )
  }

  const dir = searchParams.get('dir') ?? ''
  if (!isValidLanSyncDirection(dir)) {
    throw new LanSyncProtocolError(
      'INVALID_LAN_DIRECTION',
      'Query parameter "dir" must be "pull" or "push"'
    )
  }

  const rawName = searchParams.get('name') ?? ''
  const deviceName = rawName.trim().slice(0, MAX_DEVICE_NAME_LEN)

  return {
    host,
    port,
    token,
    direction: dir,
    deviceName,
    httpBaseUrl: `http://${host}:${port}`
  }
}

/**
 * Convenience helper to assemble a complete `LanSyncSessionInfo` with validated QR URI and HTTP base URL.
 */
export function createLanSyncSessionInfo(params: {
  host: string
  port: number
  direction: LanSyncDirection
  deviceName?: string
  token?: string
  expiresAt?: string
}): LanSyncSessionInfo {
  const token = params.token ?? generateLanSyncToken()
  const deviceName = (params.deviceName ?? '').trim().slice(0, MAX_DEVICE_NAME_LEN)
  const qrUri = buildLanSyncQrUri({
    host: params.host,
    port: params.port,
    token,
    direction: params.direction,
    deviceName
  })
  const parsed = parseLanSyncQrUri(qrUri)
  return {
    host: parsed.host,
    port: parsed.port,
    token: parsed.token,
    direction: parsed.direction,
    deviceName: parsed.deviceName,
    qrUri,
    httpBaseUrl: parsed.httpBaseUrl,
    ...(params.expiresAt ? { expiresAt: params.expiresAt } : {})
  }
}
