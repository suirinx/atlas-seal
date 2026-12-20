import { Inflate, zipSync, type Zippable } from 'fflate'
import {
  ATLAS_SEAL_APP_ID,
  isValidAtlasSealSnapshot,
  type ArchiveDataSummary,
  type AtlasSealSnapshot
} from '@atlas-seal/core'
import {
  computePayloadEntriesSha256,
  computeSha256Hex,
  decryptBytesWithKey,
  decryptSnapshotEnvelope,
  encryptBytesWithKey,
  encryptSnapshotEnvelope,
  getMediaEncryptionAad,
  isValidEncryptedEnvelope
} from './sealpackCrypto'

export const SEALPACK_FORMAT_VERSION = 1 as const
export const SEALPACK_APP_ID = ATLAS_SEAL_APP_ID

const MANIFEST_ENTRY = 'manifest.json'
const SNAPSHOT_JSON_ENTRY = 'snapshot.json'
const SNAPSHOT_ENC_ENTRY = 'snapshot.enc'
const MEDIA_INDEX_ENTRY = 'media-index.json'
const MEDIA_PREFIX = 'media/'

export const MAX_SEALPACK_ENTRIES = 2000
export const MAX_SEALPACK_ENTRY_BYTES = 50 * 1024 * 1024
export const MAX_SEALPACK_TOTAL_BYTES = 256 * 1024 * 1024

const INFLATE_INPUT_CHUNK_BYTES = 2048
const MEDIA_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/
const SAFE_MEDIA_ENTRY_RE = /^media\/[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/
const FORBIDDEN_PROTOTYPE_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype'])
const ALLOWED_TOP_LEVEL_ENTRIES = new Set<string>([
  MANIFEST_ENTRY,
  SNAPSHOT_JSON_ENTRY,
  SNAPSHOT_ENC_ENTRY,
  MEDIA_INDEX_ENTRY
])

const utf8Encoder = new TextEncoder()
const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

export type SealpackMode = 'full' | 'lite'
export type SealpackPlatform = 'windows' | 'macos' | 'android' | 'web'

export interface SealpackMediaEntry {
  mimeType: string
  bytes: Uint8Array
}

export type SealpackMediaMap = Record<string, SealpackMediaEntry>

export interface SealpackManifest {
  formatVersion: typeof SEALPACK_FORMAT_VERSION
  appId: typeof SEALPACK_APP_ID
  mode: SealpackMode
  encrypted: boolean
  exportedAt: string
  sourcePlatform: SealpackPlatform
  sourceDeviceName: string
  summary: ArchiveDataSummary
  payloadSha256: string
}

export interface ExportSealpackOptions {
  mode: SealpackMode
  password?: string
  sourcePlatform: SealpackPlatform
  sourceDeviceName: string
  exportedAt?: string
}

export interface SealpackInspectResult {
  manifest: SealpackManifest
  requiresPassword: boolean
  totalBytes: number
}

export interface SealpackDecodeResult {
  manifest: SealpackManifest
  snapshot: AtlasSealSnapshot
  mediaMap: SealpackMediaMap
}

export type PinStatusChange =
  | 'unchanged'
  | 'will_enable'
  | 'will_disable'
  | 'will_replace_locked'

export interface OverwriteDiffResult {
  localSummary: ArchiveDataSummary
  incomingSummary: ArchiveDataSummary
  deltas: {
    countries: number
    provinces: number
    cities: number
    visits: number
    trips: number
    stamps: number
    customStamps: number
    visas: number
    mustVisitLit: number
    friends: number
    photosCount: number
  }
  pinStatusChange: PinStatusChange
  liteDropsLocalPhotos: boolean
  hasLocalData: boolean
  incomingMode: SealpackMode
  incomingEncrypted: boolean
  sourcePlatform: SealpackPlatform
  sourceDeviceName: string
  exportedAt: string
}

export type SealpackErrorCode =
  | 'PRIVACY_MODE_REQUIRES_PASSWORD'
  | 'PASSWORD_REQUIRED'
  | 'INVALID_PASSWORD'
  | 'INTEGRITY_MISMATCH'
  | 'INVALID_MANIFEST'
  | 'UNSUPPORTED_FORMAT_VERSION'
  | 'INVALID_SNAPSHOT'

export class SealpackError extends Error {
  public readonly code: SealpackErrorCode

  constructor(code: SealpackErrorCode, message: string) {
    super(`${code}: ${message}`)
    this.name = 'SealpackError'
    this.code = code
  }
}

interface MediaIndexItem {
  id: string
  path: string
  mimeType: string
  byteLength: number
  sha256: string
  ivBase64?: string
}

interface MediaIndexFile {
  formatVersion: 1
  encrypted: boolean
  entries: MediaIndexItem[]
}

/* ========================= IEEE 802.3 CRC32 for Strict ZIP Verification ========================= */

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i += 1) {
    let c = i
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

function crc32Bytes(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

interface ValidatedZipEntry {
  name: string
  method: number
  crc32: number
  compSize: number
  uncompSize: number
  dataOffset: number
}

function getOwn<T>(map: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined
}

function isSafeMediaId(id: string): boolean {
  return MEDIA_ID_RE.test(id) && !FORBIDDEN_PROTOTYPE_KEYS.has(id)
}

function isSafeMediaEntryName(name: string): boolean {
  if (!SAFE_MEDIA_ENTRY_RE.test(name)) return false
  if (name.includes('..') || CONTROL_CHAR_RE.test(name)) return false
  const basename = name.slice(MEDIA_PREFIX.length)
  return !FORBIDDEN_PROTOTYPE_KEYS.has(basename)
}

function isAllowedZipEntryName(name: string): boolean {
  if (
    name.length === 0 ||
    CONTROL_CHAR_RE.test(name) ||
    name.includes('\\') ||
    name.includes('..') ||
    FORBIDDEN_PROTOTYPE_KEYS.has(name)
  ) {
    return false
  }
  return ALLOWED_TOP_LEVEL_ENTRIES.has(name) || isSafeMediaEntryName(name)
}

function hasZip64ExtraField(extraBytes: Uint8Array): boolean {
  const extraView = new DataView(extraBytes.buffer, extraBytes.byteOffset, extraBytes.byteLength)
  let pos = 0
  while (pos + 4 <= extraBytes.byteLength) {
    const headerId = extraView.getUint16(pos, true)
    const dataSize = extraView.getUint16(pos + 2, true)
    if (headerId === 0x0001) return true
    if (pos + 4 + dataSize > extraBytes.byteLength) break
    pos += 4 + dataSize
  }
  return false
}

/**
 * Strictly parses and validates ZIP EOCD, Central Directory headers, Local File headers,
 * entry count/size caps, ZIP64 rejection, and allowlisted filenames BEFORE any inflation occurs.
 */
function parseAndValidateZipDirectory(zipBytes: Uint8Array): ValidatedZipEntry[] {
  if (zipBytes.byteLength < 22) {
    throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP archive is truncated')
  }
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength)

  // Locate EOCD signature 0x06054b50 scanning backward
  const minEocdOffset = Math.max(0, zipBytes.byteLength - 65557)
  let eocdOffset = -1
  for (let pos = zipBytes.byteLength - 22; pos >= minEocdOffset; pos -= 1) {
    if (view.getUint32(pos, true) === 0x06054b50) {
      const commentLen = view.getUint16(pos + 20, true)
      if (pos + 22 + commentLen === zipBytes.byteLength) {
        eocdOffset = pos
        break
      }
    }
  }
  if (eocdOffset === -1) {
    throw new SealpackError('INTEGRITY_MISMATCH', 'Missing or corrupted ZIP EOCD record')
  }

  // Reject ZIP64 locator preceding EOCD
  if (eocdOffset >= 20 && view.getUint32(eocdOffset - 20, true) === 0x07064b50) {
    throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP64 .sealpack archives are not supported')
  }

  const diskNumber = view.getUint16(eocdOffset + 4, true)
  const cdDiskNumber = view.getUint16(eocdOffset + 6, true)
  const entriesOnDisk = view.getUint16(eocdOffset + 8, true)
  const totalEntries = view.getUint16(eocdOffset + 10, true)
  const cdSize = view.getUint32(eocdOffset + 12, true)
  const cdOffset = view.getUint32(eocdOffset + 16, true)

  if (diskNumber !== 0 || cdDiskNumber !== 0 || entriesOnDisk !== totalEntries) {
    throw new SealpackError('INTEGRITY_MISMATCH', 'Multi-disk or corrupted ZIP EOCD record')
  }
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP64 or corrupted EOCD size fields')
  }
  if (totalEntries === 0 || totalEntries > MAX_SEALPACK_ENTRIES) {
    throw new SealpackError(
      'INTEGRITY_MISMATCH',
      `ZIP entry count (${totalEntries}) must be between 1 and ${MAX_SEALPACK_ENTRIES}`
    )
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP central directory bounds are corrupted')
  }

  const entries: ValidatedZipEntry[] = []
  const seenNames = new Set<string>()
  let declaredTotalUncomp = 0
  let cursor = cdOffset

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > cdOffset + cdSize) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'Truncated ZIP central directory entry')
    }
    if (view.getUint32(cursor, true) !== 0x02014b50) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'Invalid ZIP central directory signature')
    }

    const gpFlags = view.getUint16(cursor + 8, true)
    const cdMethod = view.getUint16(cursor + 10, true)
    const cdModTime = view.getUint16(cursor + 12, true)
    const cdModDate = view.getUint16(cursor + 14, true)
    const cdCrc32 = view.getUint32(cursor + 16, true)
    const cdCompSize = view.getUint32(cursor + 20, true)
    const uncompSize = view.getUint32(cursor + 24, true)
    const nameLen = view.getUint16(cursor + 28, true)
    const extraLen = view.getUint16(cursor + 30, true)
    const commentLen = view.getUint16(cursor + 32, true)
    const localOffset = view.getUint32(cursor + 42, true)

    if ((gpFlags & 0x01) !== 0) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP-level encryption is not supported')
    }
    if (cdMethod !== 0 && cdMethod !== 8) {
      throw new SealpackError(
        'INTEGRITY_MISMATCH',
        `Unsupported ZIP compression method (${cdMethod})`
      )
    }
    if (cdCompSize === 0xffffffff || uncompSize === 0xffffffff || localOffset === 0xffffffff) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP64 entry headers are not supported')
    }
    if (uncompSize > MAX_SEALPACK_ENTRY_BYTES) {
      throw new SealpackError(
        'INTEGRITY_MISMATCH',
        `ZIP entry uncompressed size (${uncompSize}) exceeds ${MAX_SEALPACK_ENTRY_BYTES}-byte limit`
      )
    }
    if (cdCompSize > zipBytes.byteLength) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP entry compressed size exceeds archive bounds')
    }
    if (cdMethod === 0 && cdCompSize !== uncompSize) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'Stored ZIP entry size mismatch')
    }

    declaredTotalUncomp += uncompSize
    if (declaredTotalUncomp > MAX_SEALPACK_TOTAL_BYTES) {
      throw new SealpackError(
        'INTEGRITY_MISMATCH',
        `Aggregate ZIP uncompressed size exceeds ${MAX_SEALPACK_TOTAL_BYTES}-byte limit`
      )
    }

    const nameStart = cursor + 46
    const nameEnd = nameStart + nameLen
    const extraEnd = nameEnd + extraLen
    if (extraEnd + commentLen > cdOffset + cdSize) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP entry header exceeds central directory')
    }
    if (extraLen > 0 && hasZip64ExtraField(zipBytes.subarray(nameEnd, extraEnd))) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP64 extra field is not supported')
    }

    let name: string
    try {
      name = utf8Decoder.decode(zipBytes.subarray(nameStart, nameEnd))
    } catch {
      throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP entry filename is not valid UTF-8')
    }

    if (!isAllowedZipEntryName(name)) {
      throw new SealpackError('INTEGRITY_MISMATCH', `Disallowed or unsafe ZIP entry "${name}"`)
    }
    if (seenNames.has(name)) {
      throw new SealpackError('INTEGRITY_MISMATCH', `Duplicate ZIP entry "${name}" detected`)
    }
    seenNames.add(name)

    if (localOffset + 30 > cdOffset || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new SealpackError('INTEGRITY_MISMATCH', `Invalid local header for ZIP entry "${name}"`)
    }

    const localFlags = view.getUint16(localOffset + 6, true)
    const localMethod = view.getUint16(localOffset + 8, true)
    const localModTime = view.getUint16(localOffset + 10, true)
    const localModDate = view.getUint16(localOffset + 12, true)
    const localCrc32 = view.getUint32(localOffset + 14, true)
    const localCompSize = view.getUint32(localOffset + 18, true)
    const localUncompSize = view.getUint32(localOffset + 22, true)
    const localNameLen = view.getUint16(localOffset + 26, true)
    const localExtraLen = view.getUint16(localOffset + 28, true)

    const dataOffset = localOffset + 30 + localNameLen + localExtraLen
    if (
      localMethod !== cdMethod ||
      localModTime !== cdModTime ||
      localModDate !== cdModDate ||
      localNameLen !== nameLen ||
      dataOffset > cdOffset ||
      dataOffset + cdCompSize > cdOffset
    ) {
      throw new SealpackError('INTEGRITY_MISMATCH', `Local/central header mismatch for "${name}"`)
    }
    if (
      localExtraLen > 0 &&
      hasZip64ExtraField(
        zipBytes.subarray(localOffset + 30 + localNameLen, localOffset + 30 + localNameLen + localExtraLen)
      )
    ) {
      throw new SealpackError('INTEGRITY_MISMATCH', `ZIP64 local extra field not supported for "${name}"`)
    }

    let localName: string
    try {
      localName = utf8Decoder.decode(
        zipBytes.subarray(localOffset + 30, localOffset + 30 + localNameLen)
      )
    } catch {
      throw new SealpackError('INTEGRITY_MISMATCH', `Invalid UTF-8 local filename for "${name}"`)
    }
    if (localName !== name) {
      throw new SealpackError('INTEGRITY_MISMATCH', `Local/central filename mismatch for "${name}"`)
    }

    const hasDataDescriptor = (gpFlags & 0x08) !== 0 || (localFlags & 0x08) !== 0
    if (
      !hasDataDescriptor &&
      (localCrc32 !== cdCrc32 || localCompSize !== cdCompSize || localUncompSize !== uncompSize)
    ) {
      throw new SealpackError('INTEGRITY_MISMATCH', `Header metadata mismatch for ZIP entry "${name}"`)
    }

    entries.push({
      name,
      method: cdMethod,
      crc32: cdCrc32,
      compSize: cdCompSize,
      uncompSize,
      dataOffset
    })

    cursor = extraEnd + commentLen
  }

  if (cursor !== cdOffset + cdSize) {
    throw new SealpackError('INTEGRITY_MISMATCH', 'ZIP central directory contains unexpected trailing data')
  }

  return entries
}

/**
 * Streaming bounded DEFLATE inflater that feeds small compressed chunks and immediately aborts
 * if inflated output exceeds `maxBytes`, defeating spoofed Central Directory header ZIP bombs.
 */
function inflateEntryBounded(
  compressed: Uint8Array,
  maxBytes: number,
  entryName: string
): Uint8Array {
  const chunks: Uint8Array[] = []
  let totalOut = 0
  let finished = false

  const inflater = new Inflate((chunk, final) => {
    if (chunk.byteLength > 0) {
      totalOut += chunk.byteLength
      if (totalOut > maxBytes) {
        throw new SealpackError(
          'INTEGRITY_MISMATCH',
          `ZIP entry "${entryName}" inflated beyond allowed limit (${maxBytes} bytes)`
        )
      }
      chunks.push(chunk)
    }
    if (final) {
      finished = true
    }
  })

  try {
    if (compressed.byteLength === 0) {
      inflater.push(compressed, true)
    } else {
      for (let offset = 0; offset < compressed.byteLength; offset += INFLATE_INPUT_CHUNK_BYTES) {
        const end = Math.min(offset + INFLATE_INPUT_CHUNK_BYTES, compressed.byteLength)
        const isLast = end === compressed.byteLength
        inflater.push(compressed.subarray(offset, end), isLast)
      }
    }
  } catch (err) {
    if (err instanceof SealpackError) throw err
    throw new SealpackError(
      'INTEGRITY_MISMATCH',
      `Failed to inflate ZIP entry "${entryName}": ${err instanceof Error ? err.message : String(err)}`
    )
  }

  if (!finished) {
    throw new SealpackError('INTEGRITY_MISMATCH', `Truncated deflate stream for ZIP entry "${entryName}"`)
  }

  if (chunks.length === 0) {
    return new Uint8Array(0)
  }
  if (chunks.length === 1) {
    return chunks[0]
  }
  const combined = new Uint8Array(totalOut)
  let writeOffset = 0
  for (const chunk of chunks) {
    combined.set(chunk, writeOffset)
    writeOffset += chunk.byteLength
  }
  return combined
}

/**
 * Extracts validated ZIP entries into a null-prototype map using bounded streaming inflation,
 * enforcing exact uncompressed size, aggregate size cap, and IEEE 802.3 CRC32 verification.
 */
function extractValidatedZipEntries(
  zipBytes: Uint8Array,
  entries: readonly ValidatedZipEntry[]
): Record<string, Uint8Array> {
  const extracted: Record<string, Uint8Array> = Object.create(null)
  let actualTotalBytes = 0

  for (const entry of entries) {
    const remainingBudget = MAX_SEALPACK_TOTAL_BYTES - actualTotalBytes
    const entryMaxBytes = Math.min(entry.uncompSize, MAX_SEALPACK_ENTRY_BYTES, remainingBudget)
    const rawSlice = zipBytes.subarray(entry.dataOffset, entry.dataOffset + entry.compSize)

    let content: Uint8Array
    if (entry.method === 0) {
      if (rawSlice.byteLength > entryMaxBytes) {
        throw new SealpackError(
          'INTEGRITY_MISMATCH',
          `Stored ZIP entry "${entry.name}" exceeds allowed size (${entryMaxBytes} bytes)`
        )
      }
      content = rawSlice.slice()
    } else {
      content = inflateEntryBounded(rawSlice, entryMaxBytes, entry.name)
    }

    if (content.byteLength !== entry.uncompSize) {
      throw new SealpackError('INTEGRITY_MISMATCH', `Size mismatch for ZIP entry "${entry.name}"`)
    }
    actualTotalBytes += content.byteLength
    if (actualTotalBytes > MAX_SEALPACK_TOTAL_BYTES) {
      throw new SealpackError(
        'INTEGRITY_MISMATCH',
        `Aggregate inflated ZIP size exceeds ${MAX_SEALPACK_TOTAL_BYTES}-byte limit`
      )
    }
    if (crc32Bytes(content) !== entry.crc32) {
      throw new SealpackError('INTEGRITY_MISMATCH', `CRC32 mismatch for ZIP entry "${entry.name}"`)
    }

    extracted[entry.name] = content
  }

  return extracted
}

/* ========================= Summary & Helper Functions ========================= */

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extensionFromMimeType(mimeType: string): string {
  const normalized = mimeType.trim().toLowerCase().split(';')[0]
  switch (normalized) {
    case 'image/webp':
      return 'webp'
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg'
    case 'image/png':
      return 'png'
    case 'image/avif':
      return 'avif'
    case 'image/gif':
      return 'gif'
    case 'application/pdf':
      return 'pdf'
    default:
      return 'bin'
  }
}

function sanitizeMediaId(id: string, usedPaths: Set<string>, ext: string): string {
  const cleaned = id
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^[^a-zA-Z0-9]+/, '')
  const rawBase = cleaned.length > 0 ? cleaned.slice(0, 96) : 'media'
  const base = FORBIDDEN_PROTOTYPE_KEYS.has(rawBase) ? `m_${rawBase}` : rawBase
  let candidate = `${MEDIA_PREFIX}${base}.${ext}`
  let counter = 1
  while (usedPaths.has(candidate)) {
    candidate = `${MEDIA_PREFIX}${base}_${counter}.${ext}`
    counter += 1
  }
  usedPaths.add(candidate)
  return candidate
}

function normalizeMediaMap(
  mediaMap: SealpackMediaMap | ReadonlyMap<string, SealpackMediaEntry> | null | undefined
): Array<[string, SealpackMediaEntry]> {
  if (!mediaMap) return []
  const pairs: Array<[string, SealpackMediaEntry]> =
    mediaMap instanceof Map
      ? [...mediaMap.entries()]
      : Object.entries(mediaMap as SealpackMediaMap)

  return pairs
    .filter(([id, entry]) => Boolean(id) && entry && entry.bytes instanceof Uint8Array)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
}

/**
 * Collects every media asset ID referenced by an `AtlasSealSnapshot`, including
 * `mediaMeta`, visit photos, trip covers, visa card photos, archived visa source documents
 * (`visa.attachment?.mediaId`), must-visit check-in photos, and custom spot photos.
 */
export function collectReferencedMediaIds(snapshot: AtlasSealSnapshot): Set<string> {
  const ids = new Set<string>(Object.keys(snapshot.mediaMeta ?? {}))
  for (const visit of snapshot.visits) {
    for (const pid of visit.photoIds ?? []) {
      if (pid) ids.add(pid)
    }
  }
  for (const trip of snapshot.trips) {
    if (trip.coverPhotoId) ids.add(trip.coverPhotoId)
  }
  for (const visa of snapshot.visaVault.records) {
    if (visa.photoId) ids.add(visa.photoId)
    if (visa.attachment?.mediaId) ids.add(visa.attachment.mediaId)
  }
  for (const checkin of Object.values(snapshot.mustVisit.checkins)) {
    for (const pid of checkin.photoIds ?? []) {
      if (pid) ids.add(pid)
    }
  }
  for (const spot of snapshot.mustVisit.customSpots) {
    if (spot.photoId) ids.add(spot.photoId)
  }
  return ids
}

function countSnapshotPhotoReferences(snapshot: AtlasSealSnapshot): number {
  return collectReferencedMediaIds(snapshot).size
}

/**
 * Deterministically summarizes an AtlasSealSnapshot into an `ArchiveDataSummary`.
 * If `explicitPhotosCount` is provided (e.g., included media count inside a `.sealpack`),
 * that exact count is used; otherwise references + `mediaMeta` entries are counted.
 */
export function summarizeAtlasSealSnapshot(
  snapshot: AtlasSealSnapshot,
  explicitPhotosCount?: number
): ArchiveDataSummary {
  const homeCountry = snapshot.profile.homeCountryCode.trim().toUpperCase()
  const countries = new Set<string>()
  const foreignCountries = new Set<string>()
  const provinces = new Set<string>()
  const cities = new Set<string>()

  for (const visit of snapshot.visits) {
    const cc = visit.countryCode.trim().toUpperCase()
    if (cc.length >= 2) {
      countries.add(cc)
      if (cc !== homeCountry) {
        foreignCountries.add(cc)
      }
    }
    const prov = visit.provinceCode?.trim().toUpperCase()
    if (prov) {
      provinces.add(prov)
    }
    const cityKey = visit.cityId?.trim()
      ? `id:${visit.cityId.trim()}`
      : visit.cityName?.trim()
        ? `name:${cc}:${visit.cityName.trim().toLowerCase()}`
        : ''
    if (cityKey) {
      cities.add(cityKey)
    }
  }

  for (const track of snapshot.tracks) {
    for (const rawCc of track.countryCodes ?? []) {
      const cc = rawCc.trim().toUpperCase()
      if (cc.length >= 2) {
        countries.add(cc)
        if (cc !== homeCountry) {
          foreignCountries.add(cc)
        }
      }
    }
  }

  const litSpotIds = new Set<string>([
    ...Object.keys(snapshot.mustVisit.checkins),
    ...(snapshot.mustVisit.lastSeenLitIds ?? [])
  ])

  const customStamps = snapshot.passport.customStamps.length
  const stamps = foreignCountries.size + provinces.size + cities.size + customStamps

  return {
    countries: countries.size,
    provinces: provinces.size,
    cities: cities.size,
    visits: snapshot.visits.length,
    trips: snapshot.trips.length,
    stamps,
    customStamps,
    visas: snapshot.visaVault.records.length,
    visaPinEnabled: snapshot.visaVault.pinEnabled,
    mustVisitLit: litSpotIds.size,
    friends: snapshot.friends.length,
    photosCount:
      explicitPhotosCount !== undefined
        ? explicitPhotosCount
        : countSnapshotPhotoReferences(snapshot)
  }
}

function isValidArchiveDataSummary(value: unknown): value is ArchiveDataSummary {
  if (!isObject(value)) return false
  const nonNegInt = (v: unknown): boolean =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0
  return (
    nonNegInt(value.countries) &&
    nonNegInt(value.provinces) &&
    nonNegInt(value.cities) &&
    nonNegInt(value.visits) &&
    nonNegInt(value.trips) &&
    nonNegInt(value.stamps) &&
    nonNegInt(value.customStamps) &&
    nonNegInt(value.visas) &&
    typeof value.visaPinEnabled === 'boolean' &&
    nonNegInt(value.mustVisitLit) &&
    nonNegInt(value.friends) &&
    nonNegInt(value.photosCount)
  )
}

function summariesEqual(a: ArchiveDataSummary, b: ArchiveDataSummary): boolean {
  return (
    a.countries === b.countries &&
    a.provinces === b.provinces &&
    a.cities === b.cities &&
    a.visits === b.visits &&
    a.trips === b.trips &&
    a.stamps === b.stamps &&
    a.customStamps === b.customStamps &&
    a.visas === b.visas &&
    a.visaPinEnabled === b.visaPinEnabled &&
    a.mustVisitLit === b.mustVisitLit &&
    a.friends === b.friends &&
    a.photosCount === b.photosCount
  )
}

function parseAndValidateManifest(rawBytes: Uint8Array): SealpackManifest {
  let parsed: unknown
  try {
    parsed = JSON.parse(utf8Decoder.decode(rawBytes))
  } catch {
    throw new SealpackError('INVALID_MANIFEST', 'manifest.json is not valid UTF-8 JSON')
  }
  if (!isObject(parsed)) {
    throw new SealpackError('INVALID_MANIFEST', 'manifest.json root must be a JSON object')
  }
  if (parsed.formatVersion !== SEALPACK_FORMAT_VERSION) {
    throw new SealpackError(
      'UNSUPPORTED_FORMAT_VERSION',
      `Unsupported .sealpack formatVersion "${String(parsed.formatVersion)}" (expected ${SEALPACK_FORMAT_VERSION})`
    )
  }
  if (parsed.appId !== SEALPACK_APP_ID) {
    throw new SealpackError(
      'INVALID_MANIFEST',
      `Unexpected appId "${String(parsed.appId)}" (expected "${SEALPACK_APP_ID}")`
    )
  }
  if (parsed.mode !== 'full' && parsed.mode !== 'lite') {
    throw new SealpackError('INVALID_MANIFEST', `Invalid archive mode "${String(parsed.mode)}"`)
  }
  if (typeof parsed.encrypted !== 'boolean') {
    throw new SealpackError('INVALID_MANIFEST', 'Manifest "encrypted" flag must be boolean')
  }
  if (typeof parsed.exportedAt !== 'string' || parsed.exportedAt.length === 0) {
    throw new SealpackError('INVALID_MANIFEST', 'Manifest "exportedAt" must be a non-empty string')
  }
  if (
    parsed.sourcePlatform !== 'windows' &&
    parsed.sourcePlatform !== 'macos' &&
    parsed.sourcePlatform !== 'android' &&
    parsed.sourcePlatform !== 'web'
  ) {
    throw new SealpackError(
      'INVALID_MANIFEST',
      `Invalid sourcePlatform "${String(parsed.sourcePlatform)}"`
    )
  }
  if (typeof parsed.sourceDeviceName !== 'string') {
    throw new SealpackError('INVALID_MANIFEST', 'Manifest "sourceDeviceName" must be a string')
  }
  if (!isValidArchiveDataSummary(parsed.summary)) {
    throw new SealpackError('INVALID_MANIFEST', 'Manifest "summary" is missing or malformed')
  }
  if (
    typeof parsed.payloadSha256 !== 'string' ||
    !/^[0-9a-f]{64}$/.test(parsed.payloadSha256)
  ) {
    throw new SealpackError('INVALID_MANIFEST', 'Manifest "payloadSha256" must be 64 lowercase hex chars')
  }

  return parsed as unknown as SealpackManifest
}

function isValidMediaIndexFile(value: unknown): value is MediaIndexFile {
  if (!isObject(value)) return false
  if (value.formatVersion !== 1 || typeof value.encrypted !== 'boolean') return false
  if (!Array.isArray(value.entries) || value.entries.length > MAX_SEALPACK_ENTRIES) return false
  const seenIds = new Set<string>()
  for (const item of value.entries) {
    if (!isObject(item)) return false
    if (
      typeof item.id !== 'string' ||
      !isSafeMediaId(item.id) ||
      seenIds.has(item.id) ||
      typeof item.path !== 'string' ||
      !isSafeMediaEntryName(item.path) ||
      typeof item.mimeType !== 'string' ||
      item.mimeType.length === 0 ||
      typeof item.byteLength !== 'number' ||
      !Number.isInteger(item.byteLength) ||
      item.byteLength < 0 ||
      item.byteLength > MAX_SEALPACK_ENTRY_BYTES ||
      typeof item.sha256 !== 'string' ||
      !/^[0-9a-f]{64}$/.test(item.sha256)
    ) {
      return false
    }
    if (value.encrypted && (typeof item.ivBase64 !== 'string' || item.ivBase64.length === 0)) {
      return false
    }
    seenIds.add(item.id)
  }
  return true
}

function unpackAndVerifyStructure(zipBytes: Uint8Array): {
  files: Record<string, Uint8Array>
  manifest: SealpackManifest
  payloadEntryName: string
  payloadEntries: Array<[string, Uint8Array]>
} {
  if (!(zipBytes instanceof Uint8Array) || zipBytes.byteLength === 0) {
    throw new SealpackError('INTEGRITY_MISMATCH', 'Empty or non-binary .sealpack input')
  }

  // Strictly parse & validate EOCD, Central Directory, entry/size caps, and filenames BEFORE inflation
  const validatedEntries = parseAndValidateZipDirectory(zipBytes)
  const files = extractValidatedZipEntries(zipBytes, validatedEntries)

  const manifestBytes = getOwn(files, MANIFEST_ENTRY)
  if (!manifestBytes) {
    throw new SealpackError('INVALID_MANIFEST', 'Archive is missing required manifest.json')
  }

  const manifest = parseAndValidateManifest(manifestBytes)
  const expectedPayloadEntry = manifest.encrypted ? SNAPSHOT_ENC_ENTRY : SNAPSHOT_JSON_ENTRY
  const forbiddenPayloadEntry = manifest.encrypted ? SNAPSHOT_JSON_ENTRY : SNAPSHOT_ENC_ENTRY

  const expectedPayloadBytes = getOwn(files, expectedPayloadEntry)
  if (!expectedPayloadBytes) {
    throw new SealpackError(
      'INTEGRITY_MISMATCH',
      `Archive is missing expected payload "${expectedPayloadEntry}"`
    )
  }
  if (getOwn(files, forbiddenPayloadEntry)) {
    throw new SealpackError(
      'INTEGRITY_MISMATCH',
      `Archive contains unexpected conflicting entry "${forbiddenPayloadEntry}"`
    )
  }

  const payloadEntries: Array<[string, Uint8Array]> = [
    [expectedPayloadEntry, expectedPayloadBytes]
  ]

  for (const [entryName, entryBytes] of Object.entries(files)) {
    if (entryName === MANIFEST_ENTRY || entryName === expectedPayloadEntry) {
      continue
    }
    if (manifest.mode === 'lite') {
      throw new SealpackError(
        'INTEGRITY_MISMATCH',
        `Lite archive contains unexpected extra entry "${entryName}"`
      )
    }
    if (entryName === MEDIA_INDEX_ENTRY) {
      payloadEntries.push([entryName, entryBytes])
      continue
    }
    if (isSafeMediaEntryName(entryName)) {
      payloadEntries.push([entryName, entryBytes])
      continue
    }
    throw new SealpackError(
      'INTEGRITY_MISMATCH',
      `Archive contains unexpected extra entry "${entryName}"`
    )
  }

  if (manifest.mode === 'full' && !getOwn(files, MEDIA_INDEX_ENTRY)) {
    throw new SealpackError(
      'INTEGRITY_MISMATCH',
      `Full archive is missing required "${MEDIA_INDEX_ENTRY}"`
    )
  }

  return {
    files,
    manifest,
    payloadEntryName: expectedPayloadEntry,
    payloadEntries
  }
}

/* ========================= Public `.sealpack` API ========================= */

/**
 * Builds a self-contained `.sealpack` ZIP archive from an `AtlasSealSnapshot` and optional media blobs.
 *
 * CRITICAL PRIVACY RULE: When `snapshot.profile.privacyMode === true`, exporting without a non-empty
 * password throws `SealpackError('PRIVACY_MODE_REQUIRES_PASSWORD')`.
 */
export async function exportSealpack(
  snapshot: AtlasSealSnapshot,
  mediaMap: SealpackMediaMap | ReadonlyMap<string, SealpackMediaEntry> = {},
  options: ExportSealpackOptions
): Promise<Uint8Array> {
  if (!isValidAtlasSealSnapshot(snapshot)) {
    throw new SealpackError('INVALID_SNAPSHOT', 'Cannot export an invalid AtlasSealSnapshot')
  }

  const hasPassword = typeof options.password === 'string' && options.password.trim().length > 0
  if (snapshot.profile.privacyMode && !hasPassword) {
    throw new SealpackError(
      'PRIVACY_MODE_REQUIRES_PASSWORD',
      'Global Privacy Mode is enabled: unencrypted .sealpack export is blocked. Provide an export password.'
    )
  }

  const encrypted = hasPassword
  const password = hasPassword ? options.password! : undefined
  const snapshotJsonBytes = utf8Encoder.encode(JSON.stringify(snapshot))

  const zipFiles: Zippable = {}
  const payloadEntriesForHash: Array<[string, Uint8Array]> = []
  let archiveCryptoKey: CryptoKey | null = null

  if (encrypted && password) {
    const { envelope, key } = await encryptSnapshotEnvelope(snapshotJsonBytes, password)
    archiveCryptoKey = key
    const encBytes = utf8Encoder.encode(JSON.stringify(envelope, null, 2))
    zipFiles[SNAPSHOT_ENC_ENTRY] = [encBytes, { level: 6 }]
    payloadEntriesForHash.push([SNAPSHOT_ENC_ENTRY, encBytes])
  } else {
    zipFiles[SNAPSHOT_JSON_ENTRY] = [snapshotJsonBytes, { level: 6 }]
    payloadEntriesForHash.push([SNAPSHOT_JSON_ENTRY, snapshotJsonBytes])
  }

  let includedPhotosCount = 0
  if (options.mode === 'full') {
    const normalizedMedia = normalizeMediaMap(mediaMap)
    const usedPaths = new Set<string>()
    const mediaIndexEntries: MediaIndexItem[] = []

    for (const [id, entry] of normalizedMedia) {
      if (!isSafeMediaId(id)) {
        throw new SealpackError('INTEGRITY_MISMATCH', `Invalid media ID "${id}"`)
      }
      const ext = extensionFromMimeType(entry.mimeType)
      const mediaPath = sanitizeMediaId(id, usedPaths, ext)
      const plainSha256 = await computeSha256Hex(entry.bytes)

      let storedBytes: Uint8Array = entry.bytes
      let ivBase64: string | undefined

      if (encrypted && archiveCryptoKey) {
        const encMedia = await encryptBytesWithKey(
          archiveCryptoKey,
          entry.bytes,
          getMediaEncryptionAad(mediaPath)
        )
        storedBytes = encMedia.ciphertext
        ivBase64 = encMedia.ivBase64
      }

      // Media images (WebP/JPEG/PNG) or AES-GCM ciphertexts are already incompressible; store at level 0
      zipFiles[mediaPath] = [storedBytes, { level: 0 }]
      payloadEntriesForHash.push([mediaPath, storedBytes])

      mediaIndexEntries.push({
        id,
        path: mediaPath,
        mimeType: entry.mimeType,
        byteLength: entry.bytes.byteLength,
        sha256: plainSha256,
        ...(ivBase64 ? { ivBase64 } : {})
      })
    }

    includedPhotosCount = mediaIndexEntries.length
    const mediaIndexObj: MediaIndexFile = {
      formatVersion: 1,
      encrypted,
      entries: mediaIndexEntries
    }
    const mediaIndexBytes = utf8Encoder.encode(JSON.stringify(mediaIndexObj, null, 2))
    zipFiles[MEDIA_INDEX_ENTRY] = [mediaIndexBytes, { level: 6 }]
    payloadEntriesForHash.push([MEDIA_INDEX_ENTRY, mediaIndexBytes])
  }

  const payloadSha256 = await computePayloadEntriesSha256(payloadEntriesForHash)
  const summary = summarizeAtlasSealSnapshot(snapshot, includedPhotosCount)

  const manifest: SealpackManifest = {
    formatVersion: SEALPACK_FORMAT_VERSION,
    appId: SEALPACK_APP_ID,
    mode: options.mode,
    encrypted,
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    sourcePlatform: options.sourcePlatform,
    sourceDeviceName: options.sourceDeviceName.trim() || 'AtlasSeal',
    summary,
    payloadSha256
  }

  const manifestBytes = utf8Encoder.encode(JSON.stringify(manifest, null, 2))
  zipFiles[MANIFEST_ENTRY] = [manifestBytes, { level: 6 }]

  return zipSync(zipFiles)
}

/**
 * Inspects a `.sealpack` ZIP archive without mutating any state or requiring the decryption password.
 * Validates ZIP container integrity, `manifest.json` structure, `formatVersion === 1`, and `payloadSha256`.
 */
export async function inspectSealpack(zipBytes: Uint8Array): Promise<SealpackInspectResult> {
  const { manifest, payloadEntries } = unpackAndVerifyStructure(zipBytes)
  const computedSha = await computePayloadEntriesSha256(payloadEntries)
  if (computedSha !== manifest.payloadSha256) {
    throw new SealpackError(
      'INTEGRITY_MISMATCH',
      `Archive payloadSha256 mismatch (expected ${manifest.payloadSha256}, computed ${computedSha})`
    )
  }

  return {
    manifest,
    requiresPassword: manifest.encrypted,
    totalBytes: zipBytes.byteLength
  }
}

/**
 * Fully verifies, decrypts (if password-protected), validates, and decodes a `.sealpack` archive.
 *
 * Error contract:
 * - Tampered ZIP bytes / CRC32 / payloadSha256 / extra files / forged summary -> `INTEGRITY_MISMATCH`
 * - Encrypted archive without password -> `PASSWORD_REQUIRED`
 * - Wrong password on authentic encrypted archive -> `INVALID_PASSWORD`
 * - Unsupported formatVersion -> `UNSUPPORTED_FORMAT_VERSION`
 * - Snapshot fails `isValidAtlasSealSnapshot` -> `INVALID_SNAPSHOT`
 */
export async function decodeSealpack(
  zipBytes: Uint8Array,
  password?: string
): Promise<SealpackDecodeResult> {
  const { files, manifest, payloadEntryName, payloadEntries } = unpackAndVerifyStructure(zipBytes)

  // Step 1: Verify payloadSha256 BEFORE decryption so tampering is never misreported as wrong password
  const computedSha = await computePayloadEntriesSha256(payloadEntries)
  if (computedSha !== manifest.payloadSha256) {
    throw new SealpackError(
      'INTEGRITY_MISMATCH',
      `Archive payloadSha256 mismatch (expected ${manifest.payloadSha256}, computed ${computedSha})`
    )
  }

  // Step 2: Obtain plaintext snapshot bytes (decrypting if needed)
  let snapshotJsonBytes: Uint8Array
  let archiveCryptoKey: CryptoKey | null = null

  if (manifest.encrypted) {
    if (typeof password !== 'string' || password.length === 0) {
      throw new SealpackError(
        'PASSWORD_REQUIRED',
        'This .sealpack archive is encrypted; a password is required to decode it.'
      )
    }

    const payloadBytes = getOwn(files, payloadEntryName)
    if (!payloadBytes) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'Missing snapshot.enc payload entry')
    }

    let rawEnvelope: unknown
    try {
      rawEnvelope = JSON.parse(utf8Decoder.decode(payloadBytes))
    } catch {
      throw new SealpackError('INTEGRITY_MISMATCH', 'snapshot.enc is not valid JSON')
    }
    if (!isValidEncryptedEnvelope(rawEnvelope)) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'snapshot.enc envelope structure is invalid')
    }

    try {
      const decrypted = await decryptSnapshotEnvelope(rawEnvelope, password)
      snapshotJsonBytes = decrypted.plaintext
      archiveCryptoKey = decrypted.key
    } catch {
      throw new SealpackError(
        'INVALID_PASSWORD',
        'Incorrect export password for encrypted .sealpack archive.'
      )
    }
  } else {
    const payloadBytes = getOwn(files, payloadEntryName)
    if (!payloadBytes) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'Missing snapshot.json payload entry')
    }
    snapshotJsonBytes = payloadBytes
  }

  // Step 3: Parse & validate AtlasSealSnapshot schema
  let parsedSnapshot: unknown
  try {
    parsedSnapshot = JSON.parse(utf8Decoder.decode(snapshotJsonBytes))
  } catch {
    throw new SealpackError('INVALID_SNAPSHOT', 'Decoded snapshot payload is not valid UTF-8 JSON')
  }

  if (!isValidAtlasSealSnapshot(parsedSnapshot)) {
    throw new SealpackError(
      'INVALID_SNAPSHOT',
      'Decoded snapshot failed AtlasSealSnapshot v1 schema validation'
    )
  }

  // Step 4: Decode & verify media entries in full mode
  const mediaMap: SealpackMediaMap = Object.create(null)
  if (manifest.mode === 'full') {
    const mediaIndexBytes = getOwn(files, MEDIA_INDEX_ENTRY)
    if (!mediaIndexBytes) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'Full archive is missing media-index.json')
    }
    let rawMediaIndex: unknown
    try {
      rawMediaIndex = JSON.parse(utf8Decoder.decode(mediaIndexBytes))
    } catch {
      throw new SealpackError('INTEGRITY_MISMATCH', 'media-index.json is not valid UTF-8 JSON')
    }

    if (!isValidMediaIndexFile(rawMediaIndex) || rawMediaIndex.encrypted !== manifest.encrypted) {
      throw new SealpackError('INTEGRITY_MISMATCH', 'media-index.json structure or encryption flag mismatch')
    }

    const expectedMediaPaths = new Set<string>()
    for (const item of rawMediaIndex.entries) {
      if (expectedMediaPaths.has(item.path)) {
        throw new SealpackError('INTEGRITY_MISMATCH', `Duplicate media path "${item.path}" in media-index.json`)
      }
      if (Object.hasOwn(mediaMap, item.id)) {
        throw new SealpackError('INTEGRITY_MISMATCH', `Duplicate media ID "${item.id}" in media-index.json`)
      }
      expectedMediaPaths.add(item.path)

      const rawMediaBytes = getOwn(files, item.path)
      if (!rawMediaBytes) {
        throw new SealpackError('INTEGRITY_MISMATCH', `Missing media entry "${item.path}" in ZIP`)
      }

      let plainMediaBytes: Uint8Array
      if (manifest.encrypted) {
        if (!archiveCryptoKey || !item.ivBase64) {
          throw new SealpackError('INTEGRITY_MISMATCH', `Missing encryption metadata for "${item.path}"`)
        }
        try {
          plainMediaBytes = await decryptBytesWithKey(
            archiveCryptoKey,
            item.ivBase64,
            rawMediaBytes,
            getMediaEncryptionAad(item.path)
          )
        } catch {
          throw new SealpackError(
            'INTEGRITY_MISMATCH',
            `Failed to authenticate encrypted media entry "${item.path}"`
          )
        }
      } else {
        plainMediaBytes = rawMediaBytes
      }

      if (plainMediaBytes.byteLength !== item.byteLength) {
        throw new SealpackError('INTEGRITY_MISMATCH', `Decoded byteLength mismatch for media "${item.id}"`)
      }
      const actualSha = await computeSha256Hex(plainMediaBytes)
      if (actualSha !== item.sha256) {
        throw new SealpackError('INTEGRITY_MISMATCH', `SHA-256 mismatch for media "${item.id}"`)
      }

      mediaMap[item.id] = {
        mimeType: item.mimeType,
        bytes: plainMediaBytes
      }
    }

    // Reject orphan media/* files not declared in media-index.json
    for (const name of Object.keys(files)) {
      if (name.startsWith(MEDIA_PREFIX) && !expectedMediaPaths.has(name)) {
        throw new SealpackError('INTEGRITY_MISMATCH', `Undeclared orphan media file "${name}" in ZIP`)
      }
    }
  }

  // Step 5: Cross-verify manifest.summary against the decoded snapshot & media
  const recomputedSummary = summarizeAtlasSealSnapshot(
    parsedSnapshot,
    Object.keys(mediaMap).length
  )
  if (!summariesEqual(recomputedSummary, manifest.summary)) {
    throw new SealpackError(
      'INTEGRITY_MISMATCH',
      'manifest.json summary does not match decoded snapshot & media contents'
    )
  }

  return {
    manifest,
    snapshot: parsedSnapshot,
    mediaMap
  }
}

/**
 * Computes a side-by-side comparison between the local device snapshot and an incoming decoded
 * `.sealpack` snapshot/manifest for the mandatory Overwrite Confirmation Modal.
 */
export function computeOverwriteDiff(
  localSnapshot: AtlasSealSnapshot,
  incomingSnapshot: AtlasSealSnapshot,
  incomingManifest: SealpackManifest
): OverwriteDiffResult {
  const localSummary = summarizeAtlasSealSnapshot(localSnapshot)
  const incomingSummary = summarizeAtlasSealSnapshot(
    incomingSnapshot,
    incomingManifest.summary.photosCount
  )

  const localPin = localSnapshot.visaVault.pinEnabled
  const incomingPin = incomingSnapshot.visaVault.pinEnabled
  let pinStatusChange: PinStatusChange
  if (!localPin && !incomingPin) {
    pinStatusChange = 'unchanged'
  } else if (!localPin && incomingPin) {
    pinStatusChange = 'will_enable'
  } else if (localPin && !incomingPin) {
    pinStatusChange = 'will_disable'
  } else {
    pinStatusChange = 'will_replace_locked'
  }

  const liteDropsLocalPhotos = incomingManifest.mode === 'lite' && localSummary.photosCount > 0

  const hasLocalData =
    localSummary.visits > 0 ||
    localSummary.trips > 0 ||
    localSummary.customStamps > 0 ||
    localSummary.visas > 0 ||
    localSummary.mustVisitLit > 0 ||
    localSummary.friends > 0 ||
    localSummary.photosCount > 0 ||
    localSnapshot.tracks.length > 0 ||
    localSnapshot.privacyZones.length > 0 ||
    localSnapshot.mustVisit.wishlistIds.length > 0 ||
    localSnapshot.mustVisit.customSpots.length > 0 ||
    localSnapshot.blindBox.tickets.length > 0

  return {
    localSummary,
    incomingSummary,
    deltas: {
      countries: incomingSummary.countries - localSummary.countries,
      provinces: incomingSummary.provinces - localSummary.provinces,
      cities: incomingSummary.cities - localSummary.cities,
      visits: incomingSummary.visits - localSummary.visits,
      trips: incomingSummary.trips - localSummary.trips,
      stamps: incomingSummary.stamps - localSummary.stamps,
      customStamps: incomingSummary.customStamps - localSummary.customStamps,
      visas: incomingSummary.visas - localSummary.visas,
      mustVisitLit: incomingSummary.mustVisitLit - localSummary.mustVisitLit,
      friends: incomingSummary.friends - localSummary.friends,
      photosCount: incomingSummary.photosCount - localSummary.photosCount
    },
    pinStatusChange,
    liteDropsLocalPhotos,
    hasLocalData,
    incomingMode: incomingManifest.mode,
    incomingEncrypted: incomingManifest.encrypted,
    sourcePlatform: incomingManifest.sourcePlatform,
    sourceDeviceName: incomingManifest.sourceDeviceName,
    exportedAt: incomingManifest.exportedAt
  }
}
