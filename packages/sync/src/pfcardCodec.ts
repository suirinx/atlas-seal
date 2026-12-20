import { Unzlib, zlibSync } from 'fflate'
import type {
  ParallelDailyCell,
  ParallelFootprintCard,
  ParallelHourlyCell,
  ParallelPrivacyAudit
} from '@atlas-seal/core'
import { base64UrlToBytes, bytesToBase64Url } from './sealpackCrypto'

export const PFCARD_TEXT_PREFIX = 'ASEAL-PF1:'
export const PFCARD_QR_PREFIX = 'PF1'

const MAX_PFCARD_COMPRESSED_CHARS = 1_048_576
const MAX_PFCARD_JSON_BYTES = 16 * 1024 * 1024
const UNZLIB_INPUT_CHUNK_BYTES = 1024
const MAX_QR_TOTAL_FRAMES = 999
const MIN_QR_PAYLOAD_CHARS = 16

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

export type PfCardCodecErrorCode =
  | 'INVALID_PFCARD'
  | 'INVALID_PFCARD_TOKEN'
  | 'INVALID_CHUNK_SIZE'
  | 'TOO_MANY_QR_FRAMES'

export class PfCardCodecError extends Error {
  public readonly code: PfCardCodecErrorCode

  constructor(code: PfCardCodecErrorCode, message: string) {
    super(`${code}: ${message}`)
    this.name = 'PfCardCodecError'
    this.code = code
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidDailyCell(value: unknown): value is ParallelDailyCell {
  if (!isObject(value)) return false
  return (
    typeof value.date === 'string' &&
    value.date.length >= 8 &&
    typeof value.latCell === 'number' &&
    Number.isFinite(value.latCell) &&
    typeof value.lngCell === 'number' &&
    Number.isFinite(value.lngCell) &&
    typeof value.centerLat === 'number' &&
    Number.isFinite(value.centerLat) &&
    value.centerLat >= -90 &&
    value.centerLat <= 90 &&
    typeof value.centerLng === 'number' &&
    Number.isFinite(value.centerLng) &&
    value.centerLng >= -180 &&
    value.centerLng <= 180 &&
    (value.countryCode === undefined || typeof value.countryCode === 'string') &&
    (value.cityId === undefined || typeof value.cityId === 'string')
  )
}

function isValidHourlyCell(value: unknown): value is ParallelHourlyCell {
  if (!isObject(value)) return false
  return (
    typeof value.hourKey === 'string' &&
    value.hourKey.length >= 10 &&
    typeof value.latCell === 'number' &&
    Number.isFinite(value.latCell) &&
    typeof value.lngCell === 'number' &&
    Number.isFinite(value.lngCell) &&
    typeof value.centerLat === 'number' &&
    Number.isFinite(value.centerLat) &&
    value.centerLat >= -90 &&
    value.centerLat <= 90 &&
    typeof value.centerLng === 'number' &&
    Number.isFinite(value.centerLng) &&
    value.centerLng >= -180 &&
    value.centerLng <= 180
  )
}

function isValidPrivacyAudit(value: unknown): value is ParallelPrivacyAudit {
  if (!isObject(value)) return false
  const nonNegInt = (n: unknown): boolean =>
    typeof n === 'number' && Number.isFinite(n) && n >= 0
  return (
    nonNegInt(value.totalSourcePoints) &&
    nonNegInt(value.excludedPrivacyZonePoints) &&
    nonNegInt(value.dailyCellCount) &&
    nonNegInt(value.hourlyCellCount) &&
    nonNegInt(value.excludedZoneCount) &&
    typeof value.exclusionRadiusKm === 'number' &&
    Number.isFinite(value.exclusionRadiusKm) &&
    value.exclusionRadiusKm >= 0 &&
    typeof value.strippedPlaceNames === 'boolean' &&
    typeof value.strippedExactCoordinates === 'boolean' &&
    typeof value.strippedPhotos === 'boolean'
  )
}

export function isValidParallelFootprintCard(value: unknown): value is ParallelFootprintCard {
  if (!isObject(value)) return false
  if (value.formatVersion !== 1) return false
  if (typeof value.cardId !== 'string' || value.cardId.trim().length === 0) return false
  if (typeof value.alias !== 'string' || value.alias.trim().length === 0) return false
  if (typeof value.generatedAt !== 'string' || value.generatedAt.trim().length === 0) return false
  if (
    value.rangeDays !== null &&
    (typeof value.rangeDays !== 'number' || !Number.isFinite(value.rangeDays) || value.rangeDays <= 0)
  ) {
    return false
  }
  if (!Array.isArray(value.dailyCells) || !value.dailyCells.every(isValidDailyCell)) return false
  if (!Array.isArray(value.hourlyCells) || !value.hourlyCells.every(isValidHourlyCell)) return false
  if (!isValidPrivacyAudit(value.privacyAudit)) return false
  return true
}

/**
 * Computes standard CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF, no reflection, xorout 0x0000)
 * over UTF-8 bytes of a string (or raw Uint8Array), returning a 4-char uppercase hex checksum.
 * Standard check vector: crc16Ccitt("123456789") === "29B1".
 */
export function crc16Ccitt(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? utf8Encoder.encode(input) : input
  let crc = 0xffff
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i] << 8
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff
      } else {
        crc = (crc << 1) & 0xffff
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0')
}

/**
 * Encodes a ParallelFootprintCard as UTF-8 JSON bytes for `.pfcard` file export.
 */
export function encodePfCardToJsonBytes(card: ParallelFootprintCard): Uint8Array {
  if (!isValidParallelFootprintCard(card)) {
    throw new PfCardCodecError('INVALID_PFCARD', 'ParallelFootprintCard failed schema validation')
  }
  return utf8Encoder.encode(`${JSON.stringify(card, null, 2)}\n`)
}

/**
 * Decodes and validates a `.pfcard` JSON byte buffer into a ParallelFootprintCard.
 */
export function decodePfCardFromJsonBytes(bytes: Uint8Array): ParallelFootprintCard {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    throw new PfCardCodecError('INVALID_PFCARD', 'Empty or invalid .pfcard byte buffer')
  }
  if (bytes.byteLength > MAX_PFCARD_JSON_BYTES) {
    throw new PfCardCodecError('INVALID_PFCARD', '.pfcard payload exceeds maximum allowed size')
  }
  let text: string
  try {
    text = utf8Decoder.decode(bytes)
  } catch {
    throw new PfCardCodecError('INVALID_PFCARD', '.pfcard file is not valid UTF-8')
  }
  if (text.startsWith('\uFEFF')) {
    text = text.slice(1)
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new PfCardCodecError('INVALID_PFCARD', '.pfcard file does not contain valid JSON')
  }
  if (!isValidParallelFootprintCard(parsed)) {
    throw new PfCardCodecError('INVALID_PFCARD', '.pfcard JSON does not match ParallelFootprintCard v1 schema')
  }
  return parsed
}

/**
 * Encodes a ParallelFootprintCard into a compact shareable text token:
 * `ASEAL-PF1:<base64url(zlibSync(json))>`.
 */
export function encodePfCardToText(card: ParallelFootprintCard): string {
  if (!isValidParallelFootprintCard(card)) {
    throw new PfCardCodecError('INVALID_PFCARD', 'ParallelFootprintCard failed schema validation')
  }
  const jsonBytes = utf8Encoder.encode(JSON.stringify(card))
  const compressed = zlibSync(jsonBytes, { level: 9 })
  return `${PFCARD_TEXT_PREFIX}${bytesToBase64Url(compressed)}`
}

/**
 * Streaming bounded zlib decompressor that feeds small input slices into fflate's `Unzlib`
 * and aborts immediately if inflated output exceeds `maxBytes`, preventing decompression bombs.
 */
function unzlibBounded(compressed: Uint8Array, maxBytes: number): Uint8Array {
  if (compressed.byteLength < 6) {
    throw new PfCardCodecError('INVALID_PFCARD_TOKEN', 'Token contains truncated zlib data')
  }

  const chunks: Uint8Array[] = []
  let totalBytes = 0
  let finished = false

  const stream = new Unzlib((chunk, final) => {
    if (chunk.byteLength > 0) {
      totalBytes += chunk.byteLength
      if (totalBytes > maxBytes) {
        throw new PfCardCodecError(
          'INVALID_PFCARD_TOKEN',
          `Token inflated payload exceeds maximum allowed size of ${maxBytes} bytes`
        )
      }
      chunks.push(chunk)
    }
    if (final) {
      finished = true
    }
  })

  try {
    // Hold back the 4-byte zlib Adler-32 trailer until the final push so intermediate chunks
    // never over-consume trailer bytes and each chunk expands by at most ~1 MiB.
    const bodyEnd = compressed.byteLength - 4
    for (let offset = 0; offset < bodyEnd; offset += UNZLIB_INPUT_CHUNK_BYTES) {
      const end = Math.min(offset + UNZLIB_INPUT_CHUNK_BYTES, bodyEnd)
      stream.push(compressed.subarray(offset, end), false)
    }
    stream.push(compressed.subarray(bodyEnd), true)
  } catch (err) {
    if (err instanceof PfCardCodecError) throw err
    throw new PfCardCodecError('INVALID_PFCARD_TOKEN', 'Token failed zlib decompression')
  }

  if (!finished) {
    throw new PfCardCodecError('INVALID_PFCARD_TOKEN', 'Token contains incomplete zlib stream')
  }

  if (chunks.length === 0) return new Uint8Array(0)
  if (chunks.length === 1) return chunks[0]

  const combined = new Uint8Array(totalBytes)
  let writeOffset = 0
  for (const chunk of chunks) {
    combined.set(chunk, writeOffset)
    writeOffset += chunk.byteLength
  }
  return combined
}

/**
 * Decodes and validates a compact `ASEAL-PF1:<base64url(zlibSync(json))>` text token.
 */
export function decodePfCardFromText(token: string): ParallelFootprintCard {
  if (typeof token !== 'string') {
    throw new PfCardCodecError('INVALID_PFCARD_TOKEN', 'Token must be a string')
  }
  const trimmed = token.trim()
  if (!trimmed.startsWith(PFCARD_TEXT_PREFIX)) {
    throw new PfCardCodecError(
      'INVALID_PFCARD_TOKEN',
      `Token must begin with "${PFCARD_TEXT_PREFIX}"`
    )
  }
  const payload = trimmed.slice(PFCARD_TEXT_PREFIX.length)
  if (payload.length === 0 || payload.length > MAX_PFCARD_COMPRESSED_CHARS) {
    throw new PfCardCodecError('INVALID_PFCARD_TOKEN', 'Token payload is empty or exceeds max length')
  }

  let compressed: Uint8Array
  try {
    compressed = base64UrlToBytes(payload)
  } catch {
    throw new PfCardCodecError('INVALID_PFCARD_TOKEN', 'Token contains invalid base64url encoding')
  }

  const inflated = unzlibBounded(compressed, MAX_PFCARD_JSON_BYTES)
  return decodePfCardFromJsonBytes(inflated)
}

function deriveSessionId6(payload: string): string {
  const partA = crc16Ccitt(payload)
  const partB = crc16Ccitt(`S2:${payload.length}:${payload}`)
  return `${partA}${partB.slice(0, 2)}`
}

/**
 * Splits a compressed ParallelFootprintCard into an array of animated multi-part QR frames:
 * `PF1|<sid6>|<idx1Based>/<total>|<crc4>|<chunk>`
 *
 * Each frame's CRC16-CCITT covers `<sid6>|<idx1Based>/<total>|<chunk>` so any corruption in
 * the session ID, frame index, total count, or payload chunk is rejected immediately.
 */
export function encodePfCardToQrFrames(
  card: ParallelFootprintCard,
  maxPayloadChars = 200
): string[] {
  if (!Number.isInteger(maxPayloadChars) || maxPayloadChars < MIN_QR_PAYLOAD_CHARS) {
    throw new PfCardCodecError(
      'INVALID_CHUNK_SIZE',
      `maxPayloadChars must be an integer >= ${MIN_QR_PAYLOAD_CHARS}`
    )
  }
  const token = encodePfCardToText(card)
  const payload = token.slice(PFCARD_TEXT_PREFIX.length)
  const total = Math.ceil(payload.length / maxPayloadChars)
  if (total > MAX_QR_TOTAL_FRAMES) {
    throw new PfCardCodecError(
      'TOO_MANY_QR_FRAMES',
      `Card requires ${total} QR frames, exceeding maximum of ${MAX_QR_TOTAL_FRAMES}`
    )
  }

  const sid6 = deriveSessionId6(payload)
  const frames: string[] = []
  for (let i = 0; i < total; i += 1) {
    const idx1 = i + 1
    const chunk = payload.slice(i * maxPayloadChars, (i + 1) * maxPayloadChars)
    const body = `${sid6}|${idx1}/${total}|${chunk}`
    const crc4 = crc16Ccitt(body)
    frames.push(`${PFCARD_QR_PREFIX}|${sid6}|${idx1}/${total}|${crc4}|${chunk}`)
  }
  return frames
}

export type QrFrameIngestStatus = 'accepted' | 'duplicate' | 'corrupt' | 'ignored'

export interface QrFrameAssemblerState {
  sessionId: string | null
  receivedCount: number
  totalCount: number
  receivedMask: boolean[]
  receivedIndices: number[]
  percent: number
  complete: boolean
  card?: ParallelFootprintCard
}

export interface QrFrameIngestResult extends QrFrameAssemblerState {
  status: QrFrameIngestStatus
  error?: string
}

const VALID_SID_RE = /^[A-Za-z0-9_-]{4,12}$/
const VALID_INDEX_SPEC_RE = /^([1-9]\d{0,2})\/([1-9]\d{0,2})$/
const VALID_CRC4_RE = /^[0-9A-Fa-f]{4}$/
const VALID_CHUNK_RE = /^[A-Za-z0-9_-]+$/

/**
 * Stateful multi-part QR frame reassembler for face-to-face animated QR scanning.
 *
 * - Accepts frames in any order.
 * - Verifies prefix, structure, bounds, and CRC16-CCITT before accepting or switching sessions.
 * - Ignores duplicates (`duplicate`), corrupt frames (`corrupt`), and unrelated QR strings (`ignored`)
 *   without disturbing an active session.
 * - Resets cleanly when a valid frame carrying a new `sid` arrives.
 */
export class QrFrameAssembler {
  private sessionId: string | null = null
  private totalCount = 0
  private chunks: Array<string | null> = []
  private receivedCount = 0
  private assembledCard: ParallelFootprintCard | undefined = undefined

  public reset(): void {
    this.sessionId = null
    this.totalCount = 0
    this.chunks = []
    this.receivedCount = 0
    this.assembledCard = undefined
  }

  public getState(): QrFrameAssemblerState {
    const receivedMask = this.chunks.map((c) => c !== null)
    const receivedIndices: number[] = []
    for (let i = 0; i < this.chunks.length; i += 1) {
      if (this.chunks[i] !== null) {
        receivedIndices.push(i + 1)
      }
    }
    const percent =
      this.totalCount > 0 ? Math.round((this.receivedCount / this.totalCount) * 100) : 0
    return {
      sessionId: this.sessionId,
      receivedCount: this.receivedCount,
      totalCount: this.totalCount,
      receivedMask,
      receivedIndices,
      percent,
      complete: this.assembledCard !== undefined,
      ...(this.assembledCard ? { card: this.assembledCard } : {})
    }
  }

  public ingest(rawFrame: string): QrFrameIngestResult {
    if (typeof rawFrame !== 'string') {
      return { status: 'ignored', ...this.getState() }
    }
    const trimmed = rawFrame.trim()
    if (!trimmed.startsWith(`${PFCARD_QR_PREFIX}|`)) {
      return { status: 'ignored', ...this.getState() }
    }

    const parts = trimmed.split('|')
    if (parts.length !== 5) {
      return {
        status: 'corrupt',
        error: 'Malformed PF1 frame segment count',
        ...this.getState()
      }
    }

    const [, sid, indexSpec, crc4, chunk] = parts
    if (!VALID_SID_RE.test(sid)) {
      return {
        status: 'corrupt',
        error: 'Invalid PF1 session identifier',
        ...this.getState()
      }
    }

    const idxMatch = VALID_INDEX_SPEC_RE.exec(indexSpec)
    if (!idxMatch) {
      return {
        status: 'corrupt',
        error: 'Invalid PF1 index/total specification',
        ...this.getState()
      }
    }

    const idx1 = Number.parseInt(idxMatch[1], 10)
    const total = Number.parseInt(idxMatch[2], 10)
    if (total < 1 || total > MAX_QR_TOTAL_FRAMES || idx1 < 1 || idx1 > total) {
      return {
        status: 'corrupt',
        error: 'PF1 frame index out of bounds',
        ...this.getState()
      }
    }

    if (!VALID_CRC4_RE.test(crc4)) {
      return {
        status: 'corrupt',
        error: 'Invalid PF1 CRC16 format',
        ...this.getState()
      }
    }

    if (!VALID_CHUNK_RE.test(chunk)) {
      return {
        status: 'corrupt',
        error: 'Invalid PF1 chunk payload characters',
        ...this.getState()
      }
    }

    const expectedCrc = crc16Ccitt(`${sid}|${idx1}/${total}|${chunk}`)
    if (expectedCrc !== crc4.toUpperCase()) {
      return {
        status: 'corrupt',
        error: `CRC16 mismatch (expected ${expectedCrc}, got ${crc4.toUpperCase()})`,
        ...this.getState()
      }
    }

    // Valid frame! Switch session cleanly if a new valid sid arrives.
    if (this.sessionId !== sid) {
      this.sessionId = sid
      this.totalCount = total
      this.chunks = new Array<string | null>(total).fill(null)
      this.receivedCount = 0
      this.assembledCard = undefined
    } else if (this.totalCount !== total) {
      return {
        status: 'corrupt',
        error: `Conflicting total frame count for session ${sid}`,
        ...this.getState()
      }
    }

    const slot = idx1 - 1
    const existing = this.chunks[slot]
    if (existing !== null) {
      if (existing === chunk) {
        return { status: 'duplicate', ...this.getState() }
      }
      return {
        status: 'corrupt',
        error: `Conflicting payload for frame ${idx1}/${total} in session ${sid}`,
        ...this.getState()
      }
    }

    this.chunks[slot] = chunk
    this.receivedCount += 1

    if (this.receivedCount === this.totalCount) {
      const joined = this.chunks.join('')
      try {
        this.assembledCard = decodePfCardFromText(`${PFCARD_TEXT_PREFIX}${joined}`)
      } catch (err) {
        // Undo the final invalid frame / reset corrupt completed payload
        this.chunks[slot] = null
        this.receivedCount -= 1
        return {
          status: 'corrupt',
          error: err instanceof Error ? err.message : 'Failed to decode assembled PF1 payload',
          ...this.getState()
        }
      }
    }

    return { status: 'accepted', ...this.getState() }
  }
}
