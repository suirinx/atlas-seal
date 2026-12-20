/**
 * Web-standard + Node 22+ cryptographic and binary encoding helpers for `.sealpack` archives
 * and `.pfcard` tokens. Zero `node:*` imports so this module bundles cleanly for Web,
 * Electron renderer, Electron main, Android Capacitor WebView, and Vitest.
 */

export const SEALPACK_PBKDF2_ITERATIONS = 210_000
export const SEALPACK_SALT_BYTES = 16
export const SEALPACK_IV_BYTES = 12

const SEALPACK_SNAPSHOT_AAD = new TextEncoder().encode('atlasseal:sealpack:v1:snapshot')
const SEALPACK_MEDIA_AAD_PREFIX = 'atlasseal:sealpack:v1:media:'
const PAYLOAD_HASH_DOMAIN = new TextEncoder().encode('ASEAL-SHA256-V1\n')

const utf8Encoder = new TextEncoder()

export interface SealpackEncryptedEnvelope {
  formatVersion: 1
  algorithm: 'AES-256-GCM'
  kdf: 'PBKDF2-SHA256'
  iterations: number
  saltBase64: string
  ivBase64: string
  ciphertextBase64: string
}

export function toArrayBufferBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(bytes.byteLength))
  out.set(bytes)
  return out
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
  }
  const chunkSize = 0x8000
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length))
    chunks.push(String.fromCharCode(...slice))
  }
  return btoa(chunks.join(''))
}

export function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  if (typeof b64 !== 'string' || b64.length === 0) {
    throw new Error('INVALID_BASE64: empty input')
  }
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) {
    throw new Error('INVALID_BASE64: malformed base64 characters or padding')
  }
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64')
    const out = new Uint8Array(new ArrayBuffer(buf.length))
    out.set(buf)
    return out
  }
  const bin = atob(b64)
  const out = new Uint8Array(new ArrayBuffer(bin.length))
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

export function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> {
  if (typeof b64url !== 'string' || b64url.length === 0) {
    throw new Error('INVALID_BASE64URL: empty input')
  }
  if (!/^[A-Za-z0-9_-]+$/.test(b64url) || b64url.length % 4 === 1) {
    throw new Error('INVALID_BASE64URL: invalid characters or length')
  }
  const normalized = b64url.replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (normalized.length % 4)) % 4
  return base64ToBytes(normalized + '='.repeat(padLen))
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const safe = toArrayBufferBytes(bytes)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', safe)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

function compareCodePointOrder(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Computes a deterministic SHA-256 digest over a set of named ZIP payload entries.
 * Entries are sorted strictly by UTF-16 code unit order and length-prefixed so
 * entry boundaries are unambiguous and reordering or tampering a single byte changes the hash.
 */
export async function computePayloadEntriesSha256(
  entries: ReadonlyArray<readonly [string, Uint8Array]>
): Promise<string> {
  const sorted = [...entries].sort(([nameA], [nameB]) => compareCodePointOrder(nameA, nameB))

  const encodedEntries = sorted.map(([name, data]) => ({
    nameBytes: utf8Encoder.encode(name),
    data
  }))

  let totalLength = PAYLOAD_HASH_DOMAIN.byteLength
  for (const entry of encodedEntries) {
    totalLength += 4 + entry.nameBytes.byteLength + 4 + entry.data.byteLength
  }

  const buffer = new ArrayBuffer(totalLength)
  const out = new Uint8Array(buffer)
  const view = new DataView(buffer)

  let offset = 0
  out.set(PAYLOAD_HASH_DOMAIN, offset)
  offset += PAYLOAD_HASH_DOMAIN.byteLength

  for (const entry of encodedEntries) {
    view.setUint32(offset, entry.nameBytes.byteLength, false)
    offset += 4
    out.set(entry.nameBytes, offset)
    offset += entry.nameBytes.byteLength

    view.setUint32(offset, entry.data.byteLength, false)
    offset += 4
    out.set(entry.data, offset)
    offset += entry.data.byteLength
  }

  return computeSha256Hex(out)
}

export async function deriveSealpackKey(
  password: string,
  salt: Uint8Array,
  iterations = SEALPACK_PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    toArrayBufferBytes(utf8Encoder.encode(password)),
    'PBKDF2',
    false,
    ['deriveKey']
  )
  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBufferBytes(salt),
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export async function encryptBytesWithKey(
  key: CryptoKey,
  plaintext: Uint8Array,
  aad?: Uint8Array
): Promise<{ ivBase64: string; ciphertext: Uint8Array<ArrayBuffer> }> {
  const iv = new Uint8Array(new ArrayBuffer(SEALPACK_IV_BYTES))
  globalThis.crypto.getRandomValues(iv)

  const algorithm: AesGcmParams = aad
    ? { name: 'AES-GCM', iv, additionalData: toArrayBufferBytes(aad) }
    : { name: 'AES-GCM', iv }

  const cipherBuf = await globalThis.crypto.subtle.encrypt(
    algorithm,
    key,
    toArrayBufferBytes(plaintext)
  )
  return {
    ivBase64: bytesToBase64(iv),
    ciphertext: new Uint8Array(cipherBuf)
  }
}

export async function decryptBytesWithKey(
  key: CryptoKey,
  ivBase64: string,
  ciphertext: Uint8Array,
  aad?: Uint8Array
): Promise<Uint8Array<ArrayBuffer>> {
  const iv = base64ToBytes(ivBase64)
  if (iv.byteLength !== SEALPACK_IV_BYTES) {
    throw new Error('INVALID_IV_LENGTH')
  }
  const algorithm: AesGcmParams = aad
    ? { name: 'AES-GCM', iv, additionalData: toArrayBufferBytes(aad) }
    : { name: 'AES-GCM', iv }

  const plainBuf = await globalThis.crypto.subtle.decrypt(
    algorithm,
    key,
    toArrayBufferBytes(ciphertext)
  )
  return new Uint8Array(plainBuf)
}

export function getMediaEncryptionAad(mediaPath: string): Uint8Array {
  return utf8Encoder.encode(`${SEALPACK_MEDIA_AAD_PREFIX}${mediaPath}`)
}

export async function encryptSnapshotEnvelope(
  plaintextBytes: Uint8Array,
  password: string
): Promise<{ envelope: SealpackEncryptedEnvelope; key: CryptoKey }> {
  const salt = new Uint8Array(new ArrayBuffer(SEALPACK_SALT_BYTES))
  globalThis.crypto.getRandomValues(salt)

  const key = await deriveSealpackKey(password, salt, SEALPACK_PBKDF2_ITERATIONS)
  const { ivBase64, ciphertext } = await encryptBytesWithKey(
    key,
    plaintextBytes,
    SEALPACK_SNAPSHOT_AAD
  )

  return {
    key,
    envelope: {
      formatVersion: 1,
      algorithm: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA256',
      iterations: SEALPACK_PBKDF2_ITERATIONS,
      saltBase64: bytesToBase64(salt),
      ivBase64,
      ciphertextBase64: bytesToBase64(ciphertext)
    }
  }
}

export function isValidEncryptedEnvelope(value: unknown): value is SealpackEncryptedEnvelope {
  if (!value || typeof value !== 'object') return false
  const rec = value as Record<string, unknown>
  return (
    rec.formatVersion === 1 &&
    rec.algorithm === 'AES-256-GCM' &&
    rec.kdf === 'PBKDF2-SHA256' &&
    typeof rec.iterations === 'number' &&
    Number.isInteger(rec.iterations) &&
    rec.iterations >= 100_000 &&
    rec.iterations <= 5_000_000 &&
    typeof rec.saltBase64 === 'string' &&
    rec.saltBase64.length > 0 &&
    typeof rec.ivBase64 === 'string' &&
    rec.ivBase64.length > 0 &&
    typeof rec.ciphertextBase64 === 'string' &&
    rec.ciphertextBase64.length > 0
  )
}

export async function decryptSnapshotEnvelope(
  envelope: SealpackEncryptedEnvelope,
  password: string
): Promise<{ plaintext: Uint8Array<ArrayBuffer>; key: CryptoKey }> {
  const salt = base64ToBytes(envelope.saltBase64)
  if (salt.byteLength < 8) {
    throw new Error('INVALID_SALT_LENGTH')
  }
  const key = await deriveSealpackKey(password, salt, envelope.iterations)
  const ciphertext = base64ToBytes(envelope.ciphertextBase64)
  const plaintext = await decryptBytesWithKey(
    key,
    envelope.ivBase64,
    ciphertext,
    SEALPACK_SNAPSHOT_AAD
  )
  return { plaintext, key }
}
