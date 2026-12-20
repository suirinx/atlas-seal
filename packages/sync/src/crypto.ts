import type { EncryptedSyncPacket, SyncOperation } from './types'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64')
  }
  let bin = ''
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i])
  }
  return btoa(bin)
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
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

export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const raw = typeof input === 'string' ? encoder.encode(input) : input
  const copy = new Uint8Array(new ArrayBuffer(raw.byteLength))
  copy.set(raw)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export const SYNC_PBKDF2_ITERATIONS = 210_000
export const SYNC_SALT_BYTES = 16

/**
 * Generates a cryptographically random 16-byte salt for PBKDF2-SHA256 sync key derivation.
 */
export function generateSyncSalt(): Uint8Array<ArrayBuffer> {
  const salt = new Uint8Array(new ArrayBuffer(SYNC_SALT_BYTES))
  globalThis.crypto.getRandomValues(salt)
  return salt
}

/**
 * Derives a 256-bit AES-GCM key from a master secret or passphrase and a random >= 16-byte salt
 * using PBKDF2-SHA256 (210,000 iterations, WebCrypto standard — works identically in Node 22+,
 * Electron, Web, and Capacitor). If `salt` is omitted, a fresh cryptographically random 16-byte
 * salt is generated per call.
 */
export async function deriveSyncKey(
  passphrase: string,
  salt?: Uint8Array
): Promise<CryptoKey> {
  if (typeof passphrase !== 'string' || passphrase.length === 0) {
    throw new Error('INVALID_SYNC_PASSPHRASE: passphrase must be non-empty')
  }
  let safeSalt: Uint8Array<ArrayBuffer>
  if (salt !== undefined) {
    if (!(salt instanceof Uint8Array) || salt.byteLength < SYNC_SALT_BYTES) {
      throw new Error(
        `INVALID_SYNC_SALT: salt must be a Uint8Array of at least ${SYNC_SALT_BYTES} random bytes`
      )
    }
    safeSalt = new Uint8Array(new ArrayBuffer(salt.byteLength))
    safeSalt.set(salt)
  } else {
    safeSalt = generateSyncSalt()
  }

  const encoded = encoder.encode(passphrase)
  const secretBytes = new Uint8Array(new ArrayBuffer(encoded.byteLength))
  secretBytes.set(encoded)
  encoded.fill(0)

  let keyMaterial: CryptoKey
  try {
    keyMaterial = await globalThis.crypto.subtle.importKey(
      'raw',
      secretBytes,
      'PBKDF2',
      false,
      ['deriveKey']
    )
  } finally {
    secretBytes.fill(0)
  }

  return globalThis.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: safeSalt,
      iterations: SYNC_PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export async function encryptOperationBatch(
  key: CryptoKey,
  ledgerId: string,
  keyEpoch: number,
  operations: readonly SyncOperation[]
): Promise<EncryptedSyncPacket> {
  const iv = new Uint8Array(new ArrayBuffer(12))
  globalThis.crypto.getRandomValues(iv)

  const plaintext = encoder.encode(JSON.stringify({ ledgerId, operations }))
  const aad = encoder.encode(`v1|${ledgerId}|${keyEpoch}`)
  let cipherBuf: ArrayBuffer
  try {
    cipherBuf = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: aad },
      key,
      plaintext
    )
  } finally {
    plaintext.fill(0)
  }
  const ciphertextBase64 = toBase64(new Uint8Array(cipherBuf))
  const ivBase64 = toBase64(iv)
  const packetSha256 = await sha256Hex(`${keyEpoch}|${ivBase64}|${ciphertextBase64}`)
  const objectName = `op-${packetSha256.slice(0, 20)}.enc.json`

  return {
    schemaVersion: 1,
    keyEpoch,
    objectName,
    packetSha256,
    ivBase64,
    ciphertextBase64
  }
}

export async function decryptOperationBatch(
  key: CryptoKey,
  ledgerId: string,
  packet: EncryptedSyncPacket
): Promise<SyncOperation[]> {
  const expectedDigest = await sha256Hex(
    `${packet.keyEpoch}|${packet.ivBase64}|${packet.ciphertextBase64}`
  )
  if (expectedDigest !== packet.packetSha256) {
    throw new Error(`CORRUPTED_SYNC_PACKET: digest mismatch for ${packet.objectName}`)
  }
  const iv = fromBase64(packet.ivBase64)
  const ciphertext = fromBase64(packet.ciphertextBase64)
  const aad = encoder.encode(`v1|${ledgerId}|${packet.keyEpoch}`)
  const plainBuf = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    key,
    ciphertext
  )
  const parsed = JSON.parse(decoder.decode(plainBuf)) as {
    ledgerId?: string
    operations?: SyncOperation[]
  }
  if (parsed.ledgerId !== ledgerId || !Array.isArray(parsed.operations)) {
    throw new Error(`INVALID_SYNC_PAYLOAD: ledger mismatch for ${packet.objectName}`)
  }
  return parsed.operations
}
