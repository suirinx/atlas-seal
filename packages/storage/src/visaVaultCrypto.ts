import type {
  EncryptedPayloadBlob,
  VisaAttachmentMimeType,
  VisaSensitivePayload,
  VisaVaultItem,
  VisaVaultMeta,
  VisaVaultState
} from '@atlas-seal/core'

export const VISA_VAULT_PBKDF2_ITERATIONS = 210_000
export const VISA_VAULT_SALT_BYTES = 16
export const VISA_VAULT_IV_BYTES = 12
export const MAX_VISA_ATTACHMENT_BYTES = 20 * 1024 * 1024
const MIN_PBKDF2_ITERATIONS = 100_000
const MAX_PBKDF2_ITERATIONS = 2_000_000

/**
 * Crockford Base32 alphabet (32 symbols = 5 bits/symbol, omits I, L, O, U to avoid visual confusion).
 */
const CROCKFORD_BASE32_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

const AAD_DEK_PIN = textEncoder.encode('atlas-seal:visa-vault:v1:dek-pin')
const AAD_DEK_RECOVERY = textEncoder.encode('atlas-seal:visa-vault:v1:dek-recovery')
const AAD_VISA_PAYLOAD = textEncoder.encode('atlas-seal:visa-vault:v1:payload')
const AAD_PASSWORD_BLOB = textEncoder.encode('atlas-seal:password-blob:v1')

export type VisaVaultCryptoErrorCode =
  | 'INVALID_PIN'
  | 'INVALID_RECOVERY_KEY'
  | 'INVALID_PASSWORD'
  | 'INVALID_CIPHERTEXT'
  | 'VAULT_NOT_INITIALIZED'

export class VisaVaultCryptoError extends Error {
  public readonly code: VisaVaultCryptoErrorCode
  public readonly detail?: string

  constructor(code: VisaVaultCryptoErrorCode, detail?: string) {
    super(code)
    this.name = 'VisaVaultCryptoError'
    this.code = code
    this.detail = detail
  }
}

export interface EnableVisaVaultPinResult {
  pinSaltBase64: string
  pinIterations: number
  wrappedDekByPin: EncryptedPayloadBlob
  recoverySaltBase64: string
  wrappedDekByRecovery: EncryptedPayloadBlob
  recoveryKey: string
  encryptedMap: Record<string, EncryptedPayloadBlob>
  dek: CryptoKey
}

export interface RotateVisaVaultPinResult {
  pinSaltBase64: string
  pinIterations: number
  wrappedDekByPin: EncryptedPayloadBlob
  recoverySaltBase64?: string
  wrappedDekByRecovery?: EncryptedPayloadBlob
}

export interface PasswordEncryptedBlob {
  version: 1
  kdf: 'PBKDF2-SHA256'
  cipher: 'AES-256-GCM'
  iterations: number
  saltBase64: string
  ivBase64: string
  ciphertextBase64: string
}

function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(length))
  globalThis.crypto.getRandomValues(bytes)
  return bytes
}

function toArrayBufferCopy(input: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(input.byteLength))
  copy.set(input)
  return copy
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

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  if (typeof base64 !== 'string') {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Base64 value must be a string.')
  }
  const cleaned = base64.trim()
  if (cleaned.length === 0 || cleaned.length % 4 !== 0 || !BASE64_PATTERN.test(cleaned)) {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Malformed Base64 encoding.')
  }
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(cleaned, 'base64')
    const out = new Uint8Array(new ArrayBuffer(buf.length))
    out.set(buf)
    return out
  }
  let binary: string
  try {
    binary = atob(cleaned)
  } catch {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Invalid Base64 sequence.')
  }
  const out = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

function isValidEncryptedPayloadBlob(blob: unknown): blob is EncryptedPayloadBlob {
  if (typeof blob !== 'object' || blob === null) return false
  const candidate = blob as Partial<EncryptedPayloadBlob>
  return (
    candidate.alg === 'AES-256-GCM' &&
    typeof candidate.ivBase64 === 'string' &&
    candidate.ivBase64.length > 0 &&
    typeof candidate.ciphertextBase64 === 'string' &&
    candidate.ciphertextBase64.length > 0
  )
}

function validateIterations(iterations: number | undefined): number {
  const value = iterations ?? VISA_VAULT_PBKDF2_ITERATIONS
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < MIN_PBKDF2_ITERATIONS ||
    value > MAX_PBKDF2_ITERATIONS
  ) {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Invalid PBKDF2 iteration count.')
  }
  return value
}

async function deriveAesKeyFromSecret(
  secret: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  const encoded = textEncoder.encode(secret)
  const secretBytes = toArrayBufferCopy(encoded)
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
      salt,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usages
  )
}

async function generateDek(): Promise<CryptoKey> {
  return globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true, // Extractable so DEK can be wrapped by PIN, Recovery Key, and re-wrapped on PIN rotation
    ['encrypt', 'decrypt']
  )
}

async function wrapDekWithKek(
  dek: CryptoKey,
  kek: CryptoKey,
  aad: Uint8Array<ArrayBuffer>
): Promise<EncryptedPayloadBlob> {
  const iv = randomBytes(VISA_VAULT_IV_BYTES)
  const wrappedBuffer = await globalThis.crypto.subtle.wrapKey('raw', dek, kek, {
    name: 'AES-GCM',
    iv,
    additionalData: aad
  })
  return {
    alg: 'AES-256-GCM',
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(wrappedBuffer))
  }
}

async function unwrapDekWithKek(
  wrappedBlob: EncryptedPayloadBlob,
  kek: CryptoKey,
  aad: Uint8Array<ArrayBuffer>,
  errorCode: 'INVALID_PIN' | 'INVALID_RECOVERY_KEY'
): Promise<CryptoKey> {
  if (!isValidEncryptedPayloadBlob(wrappedBlob)) {
    throw new VisaVaultCryptoError(errorCode, 'Wrapped DEK blob is malformed.')
  }
  try {
    const iv = base64ToBytes(wrappedBlob.ivBase64)
    if (iv.byteLength !== VISA_VAULT_IV_BYTES) {
      throw new VisaVaultCryptoError(errorCode, 'Unexpected AES-GCM IV length.')
    }
    const wrappedBytes = base64ToBytes(wrappedBlob.ciphertextBase64)
    return await globalThis.crypto.subtle.unwrapKey(
      'raw',
      wrappedBytes,
      kek,
      {
        name: 'AES-GCM',
        iv,
        additionalData: aad
      },
      { name: 'AES-GCM', length: 256 },
      true, // Keep extractable so rotateVisaVaultPin can re-wrap without re-encrypting visa payloads
      ['encrypt', 'decrypt']
    )
  } catch (err) {
    if (err instanceof VisaVaultCryptoError && err.code === errorCode) {
      throw err
    }
    throw new VisaVaultCryptoError(errorCode, 'DEK unwrap authentication failed.')
  }
}

/**
 * Generates a cryptographically random 24-character Crockford Base32 recovery key
 * formatted as `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX` (120 bits of uniform entropy).
 */
export function generateRecoveryKey(): string {
  const bytes = randomBytes(24)
  try {
    const chars: string[] = []
    for (let i = 0; i < 24; i += 1) {
      // 32 symbols = exact power of two; bitmasking 5 bits introduces zero modulo bias.
      chars.push(CROCKFORD_BASE32_ALPHABET[bytes[i] & 0x1f])
    }
    const groups: string[] = []
    for (let i = 0; i < 24; i += 4) {
      groups.push(chars.slice(i, i + 4).join(''))
    }
    return groups.join('-')
  } finally {
    bytes.fill(0)
  }
}

/**
 * Normalizes a user-entered Crockford Base32 recovery key to canonical `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`.
 * Handles lowercase, optional whitespace/hyphens, and Crockford visual lookalikes (O->0, I/L->1).
 */
export function normalizeRecoveryKey(rawKey: string): string {
  if (typeof rawKey !== 'string') {
    throw new VisaVaultCryptoError('INVALID_RECOVERY_KEY', 'Recovery key must be a string.')
  }
  const compact = rawKey
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')

  if (compact.length !== 24) {
    throw new VisaVaultCryptoError('INVALID_RECOVERY_KEY', 'Recovery key must contain 24 Base32 characters.')
  }
  for (let i = 0; i < compact.length; i += 1) {
    if (!CROCKFORD_BASE32_ALPHABET.includes(compact[i])) {
      throw new VisaVaultCryptoError('INVALID_RECOVERY_KEY', 'Recovery key contains invalid characters.')
    }
  }
  return `${compact.slice(0, 4)}-${compact.slice(4, 8)}-${compact.slice(8, 12)}-${compact.slice(12, 16)}-${compact.slice(16, 20)}-${compact.slice(20, 24)}`
}

/**
 * Encrypts a visa sensitive payload object with the unlocked AES-256-GCM DEK (fresh 12-byte IV).
 */
export async function encryptVisaSensitivePayload<T = VisaSensitivePayload>(
  dek: CryptoKey,
  payload: T
): Promise<EncryptedPayloadBlob> {
  const iv = randomBytes(VISA_VAULT_IV_BYTES)
  const encoded = textEncoder.encode(JSON.stringify(payload))
  const plaintext = toArrayBufferCopy(encoded)
  encoded.fill(0)
  let cipherBuffer: ArrayBuffer
  try {
    cipherBuffer = await globalThis.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: AAD_VISA_PAYLOAD
      },
      dek,
      plaintext
    )
  } finally {
    plaintext.fill(0)
  }
  return {
    alg: 'AES-256-GCM',
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuffer))
  }
}

/**
 * Decrypts a visa sensitive payload blob using the unlocked AES-256-GCM DEK.
 */
export async function decryptVisaSensitivePayload<T = VisaSensitivePayload>(
  dek: CryptoKey,
  encryptedBlob: EncryptedPayloadBlob
): Promise<T> {
  if (!isValidEncryptedPayloadBlob(encryptedBlob)) {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Encrypted payload blob is malformed.')
  }
  try {
    const iv = base64ToBytes(encryptedBlob.ivBase64)
    if (iv.byteLength !== VISA_VAULT_IV_BYTES) {
      throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Invalid AES-GCM IV length.')
    }
    const ciphertext = base64ToBytes(encryptedBlob.ciphertextBase64)
    const plainBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: AAD_VISA_PAYLOAD
      },
      dek,
      ciphertext
    )
    const plainView = new Uint8Array(plainBuffer)
    try {
      return JSON.parse(textDecoder.decode(plainView)) as T
    } finally {
      plainView.fill(0)
    }
  } catch (err) {
    if (err instanceof VisaVaultCryptoError) {
      throw err
    }
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Failed to decrypt or parse visa payload.')
  }
}

/**
 * Enables PIN lock on the Visa Vault using Wrapped-DEK architecture:
 * - Generates random 256-bit DEK
 * - Wraps DEK with PIN (PBKDF2-SHA256, 210,000 iterations, 16-byte random salt)
 * - Wraps DEK with newly generated 24-char Recovery Key (PBKDF2-SHA256, 210,000 iterations, 16-byte random salt)
 * - Encrypts all provided sensitive visa payloads using AES-256-GCM with fresh 12-byte IVs
 */
export async function enableVisaVaultPin(
  plainSensitiveByRecordId: Record<string, VisaSensitivePayload>,
  pin: string
): Promise<EnableVisaVaultPinResult> {
  if (typeof pin !== 'string' || pin.trim().length === 0) {
    throw new VisaVaultCryptoError('INVALID_PIN', 'PIN must be a non-empty string.')
  }

  const dek = await generateDek()
  const pinSalt = randomBytes(VISA_VAULT_SALT_BYTES)
  const recoverySalt = randomBytes(VISA_VAULT_SALT_BYTES)
  const recoveryKey = generateRecoveryKey()

  const [pinKek, recoveryKek] = await Promise.all([
    deriveAesKeyFromSecret(pin, pinSalt, VISA_VAULT_PBKDF2_ITERATIONS, ['wrapKey', 'unwrapKey']),
    deriveAesKeyFromSecret(recoveryKey, recoverySalt, VISA_VAULT_PBKDF2_ITERATIONS, [
      'wrapKey',
      'unwrapKey'
    ])
  ])

  const [wrappedDekByPin, wrappedDekByRecovery] = await Promise.all([
    wrapDekWithKek(dek, pinKek, AAD_DEK_PIN),
    wrapDekWithKek(dek, recoveryKek, AAD_DEK_RECOVERY)
  ])

  const encryptedMap: Record<string, EncryptedPayloadBlob> = {}
  const entries = Object.entries(plainSensitiveByRecordId)
  for (const [recordId, payload] of entries) {
    encryptedMap[recordId] = await encryptVisaSensitivePayload(dek, payload)
  }

  return {
    pinSaltBase64: bytesToBase64(pinSalt),
    pinIterations: VISA_VAULT_PBKDF2_ITERATIONS,
    wrappedDekByPin,
    recoverySaltBase64: bytesToBase64(recoverySalt),
    wrappedDekByRecovery,
    recoveryKey,
    encryptedMap,
    dek
  }
}

/**
 * Unlocks the Visa Vault with the user's PIN, returning the unwrapped AES-256-GCM DEK.
 * Throws `VisaVaultCryptoError('INVALID_PIN')` on wrong PIN or tampered metadata.
 */
export async function unlockVisaVaultWithPin(
  vaultMeta: Pick<VisaVaultMeta, 'pinSaltBase64' | 'pinIterations' | 'wrappedDekByPin'>,
  pin: string
): Promise<CryptoKey> {
  if (
    typeof pin !== 'string' ||
    pin.trim().length === 0 ||
    typeof vaultMeta.pinSaltBase64 !== 'string' ||
    !vaultMeta.wrappedDekByPin
  ) {
    throw new VisaVaultCryptoError('INVALID_PIN', 'PIN or vault metadata is missing.')
  }
  let pinSalt: Uint8Array<ArrayBuffer>
  let iterations: number
  try {
    pinSalt = base64ToBytes(vaultMeta.pinSaltBase64)
    if (pinSalt.byteLength < VISA_VAULT_SALT_BYTES) {
      throw new VisaVaultCryptoError('INVALID_PIN', 'Vault PIN salt must be at least 16 bytes.')
    }
    iterations = validateIterations(vaultMeta.pinIterations)
  } catch {
    throw new VisaVaultCryptoError('INVALID_PIN', 'Vault PIN metadata is invalid.')
  }
  const pinKek = await deriveAesKeyFromSecret(pin, pinSalt, iterations, ['unwrapKey'])
  return unwrapDekWithKek(vaultMeta.wrappedDekByPin, pinKek, AAD_DEK_PIN, 'INVALID_PIN')
}

/**
 * Unlocks the Visa Vault with the 24-character one-time Recovery Key, returning the unwrapped DEK.
 * Throws `VisaVaultCryptoError('INVALID_RECOVERY_KEY')` on wrong/malformed key.
 */
export async function unlockVisaVaultWithRecoveryKey(
  vaultMeta: Pick<VisaVaultMeta, 'recoverySaltBase64' | 'pinIterations' | 'wrappedDekByRecovery'>,
  recoveryKey: string
): Promise<CryptoKey> {
  const canonicalKey = normalizeRecoveryKey(recoveryKey)
  if (typeof vaultMeta.recoverySaltBase64 !== 'string' || !vaultMeta.wrappedDekByRecovery) {
    throw new VisaVaultCryptoError('INVALID_RECOVERY_KEY', 'Recovery metadata is missing.')
  }
  let recoverySalt: Uint8Array<ArrayBuffer>
  let iterations: number
  try {
    recoverySalt = base64ToBytes(vaultMeta.recoverySaltBase64)
    if (recoverySalt.byteLength < VISA_VAULT_SALT_BYTES) {
      throw new VisaVaultCryptoError(
        'INVALID_RECOVERY_KEY',
        'Vault recovery salt must be at least 16 bytes.'
      )
    }
    iterations = validateIterations(vaultMeta.pinIterations)
  } catch {
    throw new VisaVaultCryptoError('INVALID_RECOVERY_KEY', 'Vault recovery metadata is invalid.')
  }
  const recoveryKek = await deriveAesKeyFromSecret(canonicalKey, recoverySalt, iterations, [
    'unwrapKey'
  ])
  return unwrapDekWithKek(
    vaultMeta.wrappedDekByRecovery,
    recoveryKek,
    AAD_DEK_RECOVERY,
    'INVALID_RECOVERY_KEY'
  )
}

/**
 * Rotates the Visa Vault PIN by re-wrapping the EXISTING DEK with a fresh random salt and IV.
 * Existing encrypted visa record payloads remain completely untouched and decryptable.
 * Accepts either an already-unlocked `CryptoKey` DEK or the current PIN string.
 */
export async function rotateVisaVaultPin(
  vaultMeta: VisaVaultMeta,
  dekOrCurrentPin: CryptoKey | string,
  newPin: string
): Promise<RotateVisaVaultPinResult> {
  if (typeof newPin !== 'string' || newPin.trim().length === 0) {
    throw new VisaVaultCryptoError('INVALID_PIN', 'New PIN must be a non-empty string.')
  }
  const dek =
    typeof dekOrCurrentPin === 'string'
      ? await unlockVisaVaultWithPin(vaultMeta, dekOrCurrentPin)
      : dekOrCurrentPin

  const newPinSalt = randomBytes(VISA_VAULT_SALT_BYTES)
  const newPinKek = await deriveAesKeyFromSecret(
    newPin,
    newPinSalt,
    VISA_VAULT_PBKDF2_ITERATIONS,
    ['wrapKey']
  )
  const wrappedDekByPin = await wrapDekWithKek(dek, newPinKek, AAD_DEK_PIN)

  return {
    pinSaltBase64: bytesToBase64(newPinSalt),
    pinIterations: VISA_VAULT_PBKDF2_ITERATIONS,
    wrappedDekByPin,
    recoverySaltBase64: vaultMeta.recoverySaltBase64,
    wrappedDekByRecovery: vaultMeta.wrappedDekByRecovery
  }
}

/**
 * Convenience helper that encrypts an entire `VisaVaultState`, stripping all plaintext
 * `sensitive` properties so zero sensitive visa data remains in serialized snapshots.
 */
export async function encryptVisaVaultState(
  vault: VisaVaultState,
  pin: string
): Promise<{ nextVault: VisaVaultState; recoveryKey: string; dek: CryptoKey }> {
  const plainById: Record<string, VisaSensitivePayload> = {}
  for (const record of vault.records) {
    if (record.sensitive) {
      plainById[record.id] = record.sensitive
    }
  }
  const enabled = await enableVisaVaultPin(plainById, pin)
  const records: VisaVaultItem[] = vault.records.map((record) => {
    const { sensitive: _omitted, ...rest } = record
    return {
      ...rest,
      encryptedSensitive: enabled.encryptedMap[record.id] ?? record.encryptedSensitive
    }
  })

  return {
    nextVault: {
      pinEnabled: true,
      pinSaltBase64: enabled.pinSaltBase64,
      pinIterations: enabled.pinIterations,
      wrappedDekByPin: enabled.wrappedDekByPin,
      recoverySaltBase64: enabled.recoverySaltBase64,
      wrappedDekByRecovery: enabled.wrappedDekByRecovery,
      records
    },
    recoveryKey: enabled.recoveryKey,
    dek: enabled.dek
  }
}

/**
 * Convenience helper that decrypts all encrypted visa records in a locked vault using an unlocked DEK.
 */
export async function decryptVisaVaultRecords(
  vault: VisaVaultState,
  dek: CryptoKey
): Promise<Record<string, VisaSensitivePayload>> {
  const result: Record<string, VisaSensitivePayload> = {}
  for (const record of vault.records) {
    if (record.encryptedSensitive) {
      result[record.id] = await decryptVisaSensitivePayload<VisaSensitivePayload>(
        dek,
        record.encryptedSensitive
      )
    } else if (record.sensitive) {
      result[record.id] = record.sensitive
    }
  }
  return result
}

/**
 * Convenience helper that disables PIN lock using an unlocked DEK, restoring plaintext `sensitive` fields
 * and clearing wrapped-DEK metadata.
 */
export async function disableVisaVaultPin(
  vault: VisaVaultState,
  dek: CryptoKey
): Promise<VisaVaultState> {
  const decryptedById = await decryptVisaVaultRecords(vault, dek)
  const records: VisaVaultItem[] = vault.records.map((record) => {
    const { encryptedSensitive: _omitted, ...rest } = record
    return {
      ...rest,
      sensitive: decryptedById[record.id] ?? record.sensitive
    }
  })
  return {
    pinEnabled: false,
    records
  }
}

export function isPasswordEncryptedBlob(value: unknown): value is PasswordEncryptedBlob {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PasswordEncryptedBlob>
  return (
    candidate.version === 1 &&
    candidate.kdf === 'PBKDF2-SHA256' &&
    candidate.cipher === 'AES-256-GCM' &&
    typeof candidate.iterations === 'number' &&
    Number.isInteger(candidate.iterations) &&
    candidate.iterations >= MIN_PBKDF2_ITERATIONS &&
    candidate.iterations <= MAX_PBKDF2_ITERATIONS &&
    typeof candidate.saltBase64 === 'string' &&
    candidate.saltBase64.length > 0 &&
    typeof candidate.ivBase64 === 'string' &&
    candidate.ivBase64.length > 0 &&
    typeof candidate.ciphertextBase64 === 'string' &&
    candidate.ciphertextBase64.length > 0
  )
}

/**
 * Encrypts arbitrary binary bytes with a user password using PBKDF2-SHA256 (210,000 iterations)
 * + AES-256-GCM (16-byte random salt, 12-byte random IV). Reusable across vault & archive workflows.
 */
export async function encryptBytesWithPassword(
  bytes: Uint8Array,
  password: string,
  iterations = VISA_VAULT_PBKDF2_ITERATIONS
): Promise<PasswordEncryptedBlob> {
  if (typeof password !== 'string' || password.length === 0) {
    throw new VisaVaultCryptoError('INVALID_PASSWORD', 'Encryption password must be non-empty.')
  }
  const safeIterations = validateIterations(iterations)
  const salt = randomBytes(VISA_VAULT_SALT_BYTES)
  const iv = randomBytes(VISA_VAULT_IV_BYTES)
  const key = await deriveAesKeyFromSecret(password, salt, safeIterations, ['encrypt'])
  const plainCopy = toArrayBufferCopy(bytes)
  let cipherBuffer: ArrayBuffer
  try {
    cipherBuffer = await globalThis.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: AAD_PASSWORD_BLOB
      },
      key,
      plainCopy
    )
  } finally {
    plainCopy.fill(0)
  }
  return {
    version: 1,
    kdf: 'PBKDF2-SHA256',
    cipher: 'AES-256-GCM',
    iterations: safeIterations,
    saltBase64: bytesToBase64(salt),
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuffer))
  }
}

/**
 * Decrypts a `PasswordEncryptedBlob` produced by `encryptBytesWithPassword`.
 * Throws `VisaVaultCryptoError('INVALID_PASSWORD')` on wrong password or failed GCM tag authentication,
 * and `VisaVaultCryptoError('INVALID_CIPHERTEXT')` on structurally invalid envelopes.
 */
export async function decryptBytesWithPassword(
  encrypted: PasswordEncryptedBlob,
  password: string
): Promise<Uint8Array> {
  if (!isPasswordEncryptedBlob(encrypted)) {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Password-encrypted envelope is malformed.')
  }
  if (typeof password !== 'string' || password.length === 0) {
    throw new VisaVaultCryptoError('INVALID_PASSWORD', 'Decryption password must be non-empty.')
  }
  const salt = base64ToBytes(encrypted.saltBase64)
  if (salt.byteLength < VISA_VAULT_SALT_BYTES) {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Unexpected salt length.')
  }
  const iv = base64ToBytes(encrypted.ivBase64)
  if (iv.byteLength !== VISA_VAULT_IV_BYTES) {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Unexpected IV length.')
  }
  const ciphertext = base64ToBytes(encrypted.ciphertextBase64)
  const key = await deriveAesKeyFromSecret(password, salt, encrypted.iterations, ['decrypt'])
  try {
    const plainBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: AAD_PASSWORD_BLOB
      },
      key,
      ciphertext
    )
    return new Uint8Array(plainBuffer)
  } catch {
    throw new VisaVaultCryptoError('INVALID_PASSWORD', 'Password decryption failed.')
  }
}

/* ========================= Visa Source Document Archival Crypto ========================= */

function detectVisaAttachmentMagicMime(bytes: Uint8Array): VisaAttachmentMimeType | null {
  // PDF: "%PDF-" (0x25 0x50 0x44 0x46 0x2D)
  if (
    bytes.byteLength >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf'
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png'
  }
  // JPEG: FF D8 FF
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  return null
}

/**
 * Verifies actual file magic bytes (`%PDF-`, PNG, JPEG, WebP) and enforces
 * `0 < bytes.byteLength <= MAX_VISA_ATTACHMENT_BYTES` (20 MiB).
 * Returns the canonical `VisaAttachmentMimeType` when valid and consistent with `mimeType`,
 * or `null` on size violation, spoofed/unrecognized magic bytes, or MIME mismatch.
 */
export function validateVisaAttachmentMagicBytes(
  mimeType: string,
  bytes: Uint8Array
): VisaAttachmentMimeType | null {
  if (
    !(bytes instanceof Uint8Array) ||
    bytes.byteLength === 0 ||
    bytes.byteLength > MAX_VISA_ATTACHMENT_BYTES
  ) {
    return null
  }
  const detected = detectVisaAttachmentMagicMime(bytes)
  if (!detected) return null

  const normalizedDeclared =
    typeof mimeType === 'string' ? mimeType.trim().toLowerCase().split(';')[0] : ''
  if (normalizedDeclared.length === 0) {
    return detected
  }
  const canonicalDeclared =
    normalizedDeclared === 'image/jpg' ? 'image/jpeg' : normalizedDeclared
  return canonicalDeclared === detected ? detected : null
}

function buildVisaDocAad(visaId: string): Uint8Array<ArrayBuffer> {
  if (typeof visaId !== 'string' || visaId.trim().length === 0) {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Visa ID is required for attachment AAD.')
  }
  const encoded = textEncoder.encode(`atlas-seal:visa-doc:v1:${visaId}`)
  const copy = toArrayBufferCopy(encoded)
  encoded.fill(0)
  return copy
}

/**
 * Encrypts binary Visa source document bytes (PDF/JPEG/PNG/WebP) with the unlocked AES-256-GCM DEK,
 * fresh 12-byte random IV, and domain-separated AAD `atlas-seal:visa-doc:v1:${visaId}`.
 * Temporary plaintext/AAD buffers are zeroed in `finally`.
 */
export async function encryptVisaAttachmentBytes(
  dek: CryptoKey,
  visaId: string,
  plainBytes: Uint8Array
): Promise<{ ivBase64: string; cipherBytes: Uint8Array }> {
  if (
    !(plainBytes instanceof Uint8Array) ||
    plainBytes.byteLength === 0 ||
    plainBytes.byteLength > MAX_VISA_ATTACHMENT_BYTES
  ) {
    throw new VisaVaultCryptoError(
      'INVALID_CIPHERTEXT',
      'Visa attachment bytes must be non-empty and within MAX_VISA_ATTACHMENT_BYTES.'
    )
  }
  const aad = buildVisaDocAad(visaId)
  const iv = randomBytes(VISA_VAULT_IV_BYTES)
  const plainCopy = toArrayBufferCopy(plainBytes)
  try {
    const cipherBuffer = await globalThis.crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: aad
      },
      dek,
      plainCopy
    )
    return {
      ivBase64: bytesToBase64(iv),
      cipherBytes: new Uint8Array(cipherBuffer)
    }
  } finally {
    plainCopy.fill(0)
    aad.fill(0)
    iv.fill(0)
  }
}

/**
 * Decrypts encrypted Visa source document bytes with the unlocked AES-256-GCM DEK and
 * domain-separated AAD `atlas-seal:visa-doc:v1:${visaId}`.
 * Throws `VisaVaultCryptoError('INVALID_CIPHERTEXT')` on wrong DEK, wrong visaId (AAD mismatch),
 * tampered ciphertext, or malformed IV. Temporary copies are zeroed in `finally`.
 */
export async function decryptVisaAttachmentBytes(
  dek: CryptoKey,
  visaId: string,
  ivBase64: string,
  cipherBytes: Uint8Array
): Promise<Uint8Array> {
  if (typeof visaId !== 'string' || visaId.trim().length === 0) {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Visa ID is required for attachment AAD.')
  }
  if (
    !(cipherBytes instanceof Uint8Array) ||
    cipherBytes.byteLength <= 16 ||
    cipherBytes.byteLength > MAX_VISA_ATTACHMENT_BYTES + 16
  ) {
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Invalid encrypted visa attachment length.')
  }
  const iv = base64ToBytes(ivBase64)
  if (iv.byteLength !== VISA_VAULT_IV_BYTES) {
    iv.fill(0)
    throw new VisaVaultCryptoError('INVALID_CIPHERTEXT', 'Invalid AES-GCM IV length.')
  }
  const aad = buildVisaDocAad(visaId)
  const cipherCopy = toArrayBufferCopy(cipherBytes)
  try {
    const plainBuffer = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv,
        additionalData: aad
      },
      dek,
      cipherCopy
    )
    return new Uint8Array(plainBuffer)
  } catch (err) {
    if (err instanceof VisaVaultCryptoError) {
      throw err
    }
    throw new VisaVaultCryptoError(
      'INVALID_CIPHERTEXT',
      'Failed to decrypt or authenticate visa attachment bytes.'
    )
  } finally {
    cipherCopy.fill(0)
    aad.fill(0)
    iv.fill(0)
  }
}
