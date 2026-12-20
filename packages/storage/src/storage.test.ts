import { afterEach, describe, expect, it } from 'vitest'
import {
  createEmptySnapshot,
  isValidAtlasSealSnapshot,
  type AtlasSealSnapshot,
  type VisaSensitivePayload,
  type VisaVaultItem
} from '@atlas-seal/core'
import {
  ATLAS_SEAL_IDB_NAME,
  IndexedDbAtlasStore,
  MAX_VISA_ATTACHMENT_BYTES,
  MemoryAtlasStore,
  VISA_VAULT_PBKDF2_ITERATIONS,
  VisaVaultCryptoError,
  base64ToBytes,
  bytesToBase64,
  compressImageBlob,
  compressImageFile,
  computeSha256Hex,
  decryptBytesWithPassword,
  decryptVisaAttachmentBytes,
  decryptVisaSensitivePayload,
  decryptVisaVaultRecords,
  disableVisaVaultPin,
  enableVisaVaultPin,
  encryptBytesWithPassword,
  encryptVisaAttachmentBytes,
  encryptVisaSensitivePayload,
  encryptVisaVaultState,
  generateRecoveryKey,
  isReadOnlyStorageHealth,
  normalizeRecoveryKey,
  rotateVisaVaultPin,
  unlockVisaVaultWithPin,
  unlockVisaVaultWithRecoveryKey,
  validateVisaAttachmentMagicBytes,
  type StorageHealth
} from './index'

const CANARY = '8362517'

function makeSampleVisaSensitive(suffix: string): VisaSensitivePayload {
  return {
    visaNumber: `VSA-${CANARY}-${suffix}`,
    passportNumber: `E${CANARY}${suffix}`,
    controlNumber: `CTRL-${suffix}-${CANARY}`,
    holderName: `CHEN/STARLIGHT ${CANARY}`,
    issuingPost: `SHANGHAI CONSULATE ${suffix}`,
    mrzLine1: `VNJPNCHEN<<STARLIGHT<<<<<<<<<<<<<<<<<<<<<<<<`,
    mrzLine2: `V${CANARY}0CHN9205143M3012315<<<<<<<<<<<<<<04`,
    notes: `Confidential note ${CANARY} ${suffix}`
  }
}

function makeSampleVisaItem(id: string, sensitive: VisaSensitivePayload): VisaVaultItem {
  const now = '2026-12-20T10:00:00.000Z'
  return {
    id,
    countryCode: 'JP',
    cardStyle: 'jp',
    title: 'Japan Multiple Entry Visa',
    category: 'tourist',
    entryType: 'multiple',
    issueDate: '2025-01-10',
    expiryDate: '2030-01-10',
    maxStayDays: 30,
    isSchengen: false,
    entriesUsed: 2,
    stays: [],
    createdAt: now,
    updatedAt: now,
    sensitive
  }
}

function makeMinimalPngHeaderBytes(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(32))
  // PNG magic signature
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  // IHDR length (13) + 'IHDR'
  bytes.set([0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52], 8)
  const view = new DataView(bytes.buffer)
  view.setUint32(16, width, false)
  view.setUint32(20, height, false)
  return bytes
}

function makeMinimalWebpVp8xBytes(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(32))
  // RIFF....WEBP VP8X
  bytes.set([0x52, 0x49, 0x46, 0x46, 0x18, 0x00, 0x00, 0x00], 0)
  bytes.set([0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x58], 8)
  const w = width - 1
  const h = height - 1
  bytes[24] = w & 0xff
  bytes[25] = (w >> 8) & 0xff
  bytes[26] = (w >> 16) & 0xff
  bytes[27] = h & 0xff
  bytes[28] = (h >> 8) & 0xff
  bytes[29] = (h >> 16) & 0xff
  return bytes
}

function makeMinimalJpegSof0Bytes(width: number, height: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(new ArrayBuffer(20))
  // SOI (FF D8) + SOF0 (FF C0) length 11, precision 8, height BE, width BE + EOI (FF D9)
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x0b, 0x08], 0)
  bytes[7] = (height >> 8) & 0xff
  bytes[8] = height & 0xff
  bytes[9] = (width >> 8) & 0xff
  bytes[10] = width & 0xff
  bytes[18] = 0xff
  bytes[19] = 0xd9
  return bytes
}

/**
 * Lightweight synchronous-microtask mock of IndexedDB sufficient to verify
 * IndexedDbAtlasStore's exact database name, object stores, single-transaction
 * semantics, corrupted-payload recovery, media blobs, and rollback restore.
 */
function createMockIndexedDbFactory() {
  const databases = new Map<string, Map<string, Map<IDBValidKey, unknown>>>()

  function makeRequest<T>(executor: () => T): IDBRequest<T> {
    const req: Record<string, unknown> = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null
    }
    queueMicrotask(() => {
      try {
        req.result = executor()
        if (typeof req.onsuccess === 'function') {
          ;(req.onsuccess as (ev: Event) => void)({ target: req } as unknown as Event)
        }
      } catch (err) {
        req.error = err instanceof Error ? err : new Error(String(err))
        if (typeof req.onerror === 'function') {
          ;(req.onerror as (ev: Event) => void)({ target: req } as unknown as Event)
        }
      }
    })
    return req as unknown as IDBRequest<T>
  }

  const factory: Pick<IDBFactory, 'open'> = {
    open(name: string) {
      const req: Record<string, unknown> = {
        result: undefined,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null
      }
      queueMicrotask(() => {
        let stores = databases.get(name)
        const isNew = !stores
        if (!stores) {
          stores = new Map()
          databases.set(name, stores)
        }
        const activeStores = stores

        const db = {
          objectStoreNames: {
            contains: (storeName: string) => activeStores.has(storeName)
          },
          createObjectStore: (storeName: string) => {
            if (!activeStores.has(storeName)) {
              activeStores.set(storeName, new Map())
            }
            return {}
          },
          transaction: (storeNames: string | string[]) => {
            const names = Array.isArray(storeNames) ? storeNames : [storeNames]
            const tx: Record<string, unknown> = {
              error: null,
              oncomplete: null,
              onabort: null,
              onerror: null,
              objectStore: (storeName: string) => {
                if (!names.includes(storeName)) {
                  throw new Error(`Store ${storeName} not in transaction scope`)
                }
                const map = activeStores.get(storeName)
                if (!map) throw new Error(`Missing object store ${storeName}`)
                return {
                  get: (key: IDBValidKey) => makeRequest(() => map.get(key)),
                  put: (value: unknown, key: IDBValidKey) =>
                    makeRequest(() => {
                      map.set(key, structuredClone(value))
                      return key
                    }),
                  delete: (key: IDBValidKey) =>
                    makeRequest(() => {
                      map.delete(key)
                      return undefined
                    }),
                  clear: () =>
                    makeRequest(() => {
                      map.clear()
                      return undefined
                    }),
                  getAllKeys: () => makeRequest(() => Array.from(map.keys()))
                }
              }
            }
            // Complete transaction after queued request callbacks drain
            setTimeout(() => {
              if (typeof tx.oncomplete === 'function') {
                ;(tx.oncomplete as (ev: Event) => void)({ target: tx } as unknown as Event)
              }
            }, 5)
            return tx
          },
          close: () => undefined
        }

        req.result = db
        if (isNew && typeof req.onupgradeneeded === 'function') {
          ;(req.onupgradeneeded as (ev: Event) => void)({ target: req } as unknown as Event)
        }
        if (typeof req.onsuccess === 'function') {
          ;(req.onsuccess as (ev: Event) => void)({ target: req } as unknown as Event)
        }
      })
      return req as unknown as IDBOpenDBRequest
    }
  }

  return { factory, databases }
}

describe('Visa Vault Wrapped-DEK Cryptography', () => {
  it('generates and normalizes 24-char Crockford Base32 recovery keys', () => {
    const key1 = generateRecoveryKey()
    const key2 = generateRecoveryKey()
    expect(key1).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/)
    expect(key1).not.toBe(key2)
    expect(key1).not.toMatch(/[ILOU]/)

    const messy = key1.toLowerCase().replace(/-/g, '  ')
    expect(normalizeRecoveryKey(messy)).toBe(key1)

    // Lookalike substitution: O->0, I/L->1
    const withLookalikes = 'oil0-0123-4567-89ab-cdef-ghjk'
    expect(normalizeRecoveryKey(withLookalikes)).toBe('0110-0123-4567-89AB-CDEF-GHJK')

    expect(() => normalizeRecoveryKey('SHORT-KEY')).toThrow('INVALID_RECOVERY_KEY')
    expect(() => normalizeRecoveryKey('UUUU-UUUU-UUUU-UUUU-UUUU-UUUU')).toThrow(
      'INVALID_RECOVERY_KEY'
    )
  })

  it('encrypts sensitive visa payloads at rest with zero plaintext leakage and passes snapshot validation', async () => {
    const sensitiveA = makeSampleVisaSensitive('A')
    const sensitiveB = makeSampleVisaSensitive('B')

    const enabled = await enableVisaVaultPin(
      { 'visa-1': sensitiveA, 'visa-2': sensitiveB },
      '246810'
    )

    expect(enabled.pinIterations).toBe(VISA_VAULT_PBKDF2_ITERATIONS)
    expect(base64ToBytes(enabled.pinSaltBase64).byteLength).toBe(16)
    expect(base64ToBytes(enabled.recoverySaltBase64).byteLength).toBe(16)
    expect(enabled.wrappedDekByPin.alg).toBe('AES-256-GCM')
    expect(enabled.wrappedDekByRecovery.alg).toBe('AES-256-GCM')

    // Build full encrypted snapshot via encryptVisaVaultState
    const snapshot = createEmptySnapshot()
    snapshot.visaVault.records = [
      makeSampleVisaItem('visa-1', sensitiveA),
      makeSampleVisaItem('visa-2', sensitiveB)
    ]
    const { nextVault, recoveryKey, dek } = await encryptVisaVaultState(snapshot.visaVault, '246810')
    snapshot.visaVault = nextVault

    expect(isValidAtlasSealSnapshot(snapshot)).toBe(true)
    expect(recoveryKey).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){5}$/)

    // Serialized JSON MUST contain ZERO plaintext visa numbers, passport numbers, MRZ, notes, or canary
    const serialized = JSON.stringify(snapshot)
    expect(serialized).not.toContain(CANARY)
    expect(serialized).not.toContain(sensitiveA.visaNumber)
    expect(serialized).not.toContain(sensitiveA.passportNumber)
    expect(serialized).not.toContain(sensitiveA.holderName)
    expect(serialized).not.toContain(sensitiveA.mrzLine1!)
    expect(serialized).not.toContain(sensitiveA.mrzLine2!)
    expect(serialized).not.toContain(sensitiveB.visaNumber)
    expect(serialized).not.toContain('Confidential note')

    // Fresh IVs per payload even for identical input
    const blob1 = await encryptVisaSensitivePayload(dek, sensitiveA)
    const blob2 = await encryptVisaSensitivePayload(dek, sensitiveA)
    expect(blob1.ivBase64).not.toBe(blob2.ivBase64)
    expect(blob1.ciphertextBase64).not.toBe(blob2.ciphertextBase64)

    // Unlock with PIN and decrypt roundtrip
    const unlockedDek = await unlockVisaVaultWithPin(nextVault, '246810')
    const decrypted = await decryptVisaVaultRecords(nextVault, unlockedDek)
    expect(decrypted['visa-1']).toEqual(sensitiveA)
    expect(decrypted['visa-2']).toEqual(sensitiveB)

    // Disable PIN cleanly restores plaintext sensitive fields
    const unlockedVault = await disableVisaVaultPin(nextVault, unlockedDek)
    expect(unlockedVault.pinEnabled).toBe(false)
    expect(unlockedVault.wrappedDekByPin).toBeUndefined()
    expect(unlockedVault.records[0].sensitive).toEqual(sensitiveA)
    expect(unlockedVault.records[0].encryptedSensitive).toBeUndefined()
  })

  it('rejects wrong PIN, cross-AAD blob swap, and tampered ciphertexts', async () => {
    const sensitive = makeSampleVisaSensitive('SEC')
    const enabled = await enableVisaVaultPin({ 'visa-sec': sensitive }, '482913')
    const vaultMeta = {
      pinEnabled: true,
      pinSaltBase64: enabled.pinSaltBase64,
      pinIterations: enabled.pinIterations,
      wrappedDekByPin: enabled.wrappedDekByPin,
      recoverySaltBase64: enabled.recoverySaltBase64,
      wrappedDekByRecovery: enabled.wrappedDekByRecovery
    }

    await expect(unlockVisaVaultWithPin(vaultMeta, '000000')).rejects.toThrow('INVALID_PIN')
    await expect(unlockVisaVaultWithPin(vaultMeta, '')).rejects.toThrow('INVALID_PIN')

    // Swapping wrappedDekByRecovery into wrappedDekByPin must fail even with the recoveryKey as PIN (AAD isolation)
    await expect(
      unlockVisaVaultWithPin(
        {
          pinSaltBase64: enabled.recoverySaltBase64,
          pinIterations: enabled.pinIterations,
          wrappedDekByPin: enabled.wrappedDekByRecovery
        },
        enabled.recoveryKey
      )
    ).rejects.toThrow('INVALID_PIN')

    // Tampered encrypted visa payload must fail authentication
    const ctBytes = base64ToBytes(enabled.encryptedMap['visa-sec'].ciphertextBase64)
    ctBytes[0] ^= 0xff
    const tamperedBlob = {
      ...enabled.encryptedMap['visa-sec'],
      ciphertextBase64: bytesToBase64(ctBytes)
    }
    await expect(decryptVisaSensitivePayload(enabled.dek, tamperedBlob)).rejects.toThrow(
      'INVALID_CIPHERTEXT'
    )
  })

  it('rotates PIN without re-encrypting visa records and recovers via 24-char Recovery Key after forgotten PIN', async () => {
    const sensitive = makeSampleVisaSensitive('ROT')
    const enabled = await enableVisaVaultPin({ 'visa-rot': sensitive }, '135790')
    const originalEncryptedRecord = structuredClone(enabled.encryptedMap['visa-rot'])

    const initialMeta = {
      pinEnabled: true,
      pinSaltBase64: enabled.pinSaltBase64,
      pinIterations: enabled.pinIterations,
      wrappedDekByPin: enabled.wrappedDekByPin,
      recoverySaltBase64: enabled.recoverySaltBase64,
      wrappedDekByRecovery: enabled.wrappedDekByRecovery
    }

    // Rotate PIN using unlocked DEK
    const unlockedDek = await unlockVisaVaultWithPin(initialMeta, '135790')
    const rotated = await rotateVisaVaultPin(initialMeta, unlockedDek, '864209')

    expect(rotated.pinSaltBase64).not.toBe(initialMeta.pinSaltBase64)
    expect(rotated.wrappedDekByPin.ciphertextBase64).not.toBe(
      initialMeta.wrappedDekByPin.ciphertextBase64
    )
    expect(rotated.recoverySaltBase64).toBe(initialMeta.recoverySaltBase64)
    expect(rotated.wrappedDekByRecovery).toEqual(initialMeta.wrappedDekByRecovery)

    const rotatedMeta = { pinEnabled: true, ...rotated }

    // Old PIN no longer works
    await expect(unlockVisaVaultWithPin(rotatedMeta, '135790')).rejects.toThrow('INVALID_PIN')

    // New PIN unlocks SAME DEK and decrypts ORIGINAL untouched visa ciphertext
    const dekAfterRotation = await unlockVisaVaultWithPin(rotatedMeta, '864209')
    const decryptedAfterRotation = await decryptVisaSensitivePayload(
      dekAfterRotation,
      originalEncryptedRecord
    )
    expect(decryptedAfterRotation).toEqual(sensitive)

    // Forgotten PIN scenario: wrong recovery key fails, real recovery key (lowercase/no hyphens) unlocks DEK
    await expect(
      unlockVisaVaultWithRecoveryKey(rotatedMeta, '0000-0000-0000-0000-0000-0000')
    ).rejects.toThrow('INVALID_RECOVERY_KEY')

    const recoveredDek = await unlockVisaVaultWithRecoveryKey(
      rotatedMeta,
      enabled.recoveryKey.toLowerCase().replace(/-/g, '')
    )
    const decryptedAfterRecovery = await decryptVisaSensitivePayload(
      recoveredDek,
      originalEncryptedRecord
    )
    expect(decryptedAfterRecovery).toEqual(sensitive)

    // User resets PIN via recovered DEK without losing any visa records
    const resetMeta = {
      pinEnabled: true,
      ...(await rotateVisaVaultPin(rotatedMeta, recoveredDek, '555666'))
    }
    const dekAfterReset = await unlockVisaVaultWithPin(resetMeta, '555666')
    expect(await decryptVisaSensitivePayload(dekAfterReset, originalEncryptedRecord)).toEqual(
      sensitive
    )

    // rotateVisaVaultPin also accepts current PIN string directly and rejects wrong PIN
    await expect(rotateVisaVaultPin(resetMeta, 'wrong-pin', '777888')).rejects.toThrow(
      'INVALID_PIN'
    )
    const rotatedByStringPin = {
      pinEnabled: true,
      ...(await rotateVisaVaultPin(resetMeta, '555666', '777888'))
    }
    const dekFinal = await unlockVisaVaultWithPin(rotatedByStringPin, '777888')
    expect(await decryptVisaSensitivePayload(dekFinal, originalEncryptedRecord)).toEqual(sensitive)
  })

  it('encrypts and decrypts generic binary blobs with password and rejects tampering', async () => {
    const sampleBytes = new Uint8Array(256)
    for (let i = 0; i < 256; i += 1) sampleBytes[i] = i

    const encrypted = await encryptBytesWithPassword(sampleBytes, 'atlas-seal-pass-2026')
    expect(encrypted.version).toBe(1)
    expect(encrypted.kdf).toBe('PBKDF2-SHA256')
    expect(encrypted.cipher).toBe('AES-256-GCM')
    expect(encrypted.iterations).toBe(VISA_VAULT_PBKDF2_ITERATIONS)

    const decrypted = await decryptBytesWithPassword(encrypted, 'atlas-seal-pass-2026')
    expect(decrypted).toEqual(sampleBytes)

    await expect(decryptBytesWithPassword(encrypted, 'wrong-password')).rejects.toThrow(
      'INVALID_PASSWORD'
    )

    // Tamper one ciphertext byte
    const tamperedBytes = base64ToBytes(encrypted.ciphertextBase64)
    tamperedBytes[tamperedBytes.length - 1] ^= 0x01
    await expect(
      decryptBytesWithPassword(
        { ...encrypted, ciphertextBase64: bytesToBase64(tamperedBytes) },
        'atlas-seal-pass-2026'
      )
    ).rejects.toThrow('INVALID_PASSWORD')

    // Malformed envelope
    await expect(
      decryptBytesWithPassword({ ...encrypted, version: 99 as unknown as 1 }, 'atlas-seal-pass-2026')
    ).rejects.toThrow(VisaVaultCryptoError)
  })

  it('enforces PBKDF2 >= 100,000 iterations and >= 16-byte salts for PIN, recovery key, and password blobs', async () => {
    const sensitive = makeSampleVisaSensitive('HARDEN')
    const enabled = await enableVisaVaultPin({ 'visa-h': sensitive }, '918273')
    const shortSaltBase64 = bytesToBase64(new Uint8Array(8))

    // Reject < 100,000 PBKDF2 iterations on PIN & recovery unlock
    await expect(
      unlockVisaVaultWithPin(
        {
          pinSaltBase64: enabled.pinSaltBase64,
          pinIterations: 50_000,
          wrappedDekByPin: enabled.wrappedDekByPin
        },
        '918273'
      )
    ).rejects.toThrow('INVALID_PIN')

    await expect(
      unlockVisaVaultWithRecoveryKey(
        {
          recoverySaltBase64: enabled.recoverySaltBase64,
          pinIterations: 99_999,
          wrappedDekByRecovery: enabled.wrappedDekByRecovery
        },
        enabled.recoveryKey
      )
    ).rejects.toThrow('INVALID_RECOVERY_KEY')

    // Reject short salts (< 16 bytes) on PIN & recovery unlock
    await expect(
      unlockVisaVaultWithPin(
        {
          pinSaltBase64: shortSaltBase64,
          pinIterations: VISA_VAULT_PBKDF2_ITERATIONS,
          wrappedDekByPin: enabled.wrappedDekByPin
        },
        '918273'
      )
    ).rejects.toThrow('INVALID_PIN')

    await expect(
      unlockVisaVaultWithRecoveryKey(
        {
          recoverySaltBase64: shortSaltBase64,
          pinIterations: VISA_VAULT_PBKDF2_ITERATIONS,
          wrappedDekByRecovery: enabled.wrappedDekByRecovery
        },
        enabled.recoveryKey
      )
    ).rejects.toThrow('INVALID_RECOVERY_KEY')

    // Reject weak iterations and short salt in password-encrypted blob helpers
    await expect(
      encryptBytesWithPassword(new Uint8Array([1, 2, 3]), 'pass-123', 50_000)
    ).rejects.toThrow('INVALID_CIPHERTEXT')

    const validBlob = await encryptBytesWithPassword(new Uint8Array([1, 2, 3]), 'pass-123')
    await expect(
      decryptBytesWithPassword({ ...validBlob, iterations: 50_000 }, 'pass-123')
    ).rejects.toThrow('INVALID_CIPHERTEXT')
    await expect(
      decryptBytesWithPassword({ ...validBlob, saltBase64: shortSaltBase64 }, 'pass-123')
    ).rejects.toThrow('INVALID_CIPHERTEXT')
  })

  it('validates Visa attachment magic bytes (PDF/PNG/JPEG/WebP), enforces 20 MiB cap, and rejects mismatches', () => {
    expect(MAX_VISA_ATTACHMENT_BYTES).toBe(20 * 1024 * 1024)

    const pdfBytes = new TextEncoder().encode(`%PDF-1.7\n%AtlasSeal e-Visa ${CANARY}\n%%EOF`)
    const pngBytes = makeMinimalPngHeaderBytes(800, 600)
    const jpegBytes = makeMinimalJpegSof0Bytes(800, 600)
    const webpBytes = makeMinimalWebpVp8xBytes(800, 600)

    expect(validateVisaAttachmentMagicBytes('application/pdf', pdfBytes)).toBe('application/pdf')
    expect(validateVisaAttachmentMagicBytes('image/png', pngBytes)).toBe('image/png')
    expect(validateVisaAttachmentMagicBytes('image/jpeg', jpegBytes)).toBe('image/jpeg')
    expect(validateVisaAttachmentMagicBytes('image/jpg', jpegBytes)).toBe('image/jpeg')
    expect(validateVisaAttachmentMagicBytes('image/webp', webpBytes)).toBe('image/webp')
    // Empty browser file.type falls back safely to detected magic bytes
    expect(validateVisaAttachmentMagicBytes('', pdfBytes)).toBe('application/pdf')
    expect(validateVisaAttachmentMagicBytes('', webpBytes)).toBe('image/webp')

    // Reject MIME mismatch, spoofed payloads, disallowed MIME types, 0-byte, and > 20 MiB files
    expect(validateVisaAttachmentMagicBytes('application/pdf', pngBytes)).toBeNull()
    expect(validateVisaAttachmentMagicBytes('image/png', pdfBytes)).toBeNull()
    expect(validateVisaAttachmentMagicBytes('image/jpeg', webpBytes)).toBeNull()
    expect(validateVisaAttachmentMagicBytes('text/html', pdfBytes)).toBeNull()
    expect(validateVisaAttachmentMagicBytes('application/octet-stream', pdfBytes)).toBeNull()
    expect(
      validateVisaAttachmentMagicBytes('application/pdf', new TextEncoder().encode('<html>fake</html>'))
    ).toBeNull()
    expect(validateVisaAttachmentMagicBytes('application/pdf', new Uint8Array(0))).toBeNull()

    const oversizedPdf = new Uint8Array(MAX_VISA_ATTACHMENT_BYTES + 1)
    oversizedPdf.set([0x25, 0x50, 0x44, 0x46, 0x2d], 0)
    expect(validateVisaAttachmentMagicBytes('application/pdf', oversizedPdf)).toBeNull()
  })

  it('encrypts/decrypts Visa attachment binary bytes with AES-256-GCM + domain-separated visaId AAD and rejects wrong AAD/tampering', async () => {
    const enabledA = await enableVisaVaultPin({}, '112233')
    const enabledB = await enableVisaVaultPin({}, '445566')

    const pdfPlain = new TextEncoder().encode(`%PDF-1.7\nVisa Holder ${CANARY}\n%%EOF`)
    const enc1 = await encryptVisaAttachmentBytes(enabledA.dek, 'visa-jp-01', pdfPlain)
    const enc2 = await encryptVisaAttachmentBytes(enabledA.dek, 'visa-jp-01', pdfPlain)

    // Fresh 12-byte random IV per encryption; zero plaintext header or canary in ciphertext
    expect(base64ToBytes(enc1.ivBase64).byteLength).toBe(12)
    expect(enc1.ivBase64).not.toBe(enc2.ivBase64)
    expect(new TextDecoder('latin1').decode(enc1.cipherBytes)).not.toContain('%PDF-')
    expect(new TextDecoder('latin1').decode(enc1.cipherBytes)).not.toContain(CANARY)

    // Authentic decrypt roundtrip byte-for-byte
    const decrypted = await decryptVisaAttachmentBytes(
      enabledA.dek,
      'visa-jp-01',
      enc1.ivBase64,
      enc1.cipherBytes
    )
    expect(decrypted).toEqual(pdfPlain)

    // Wrong visaId (AAD mismatch: swapping attachment to another visa record) MUST fail
    await expect(
      decryptVisaAttachmentBytes(enabledA.dek, 'visa-us-02', enc1.ivBase64, enc1.cipherBytes)
    ).rejects.toMatchObject({ code: 'INVALID_CIPHERTEXT' })

    // Wrong DEK MUST fail
    await expect(
      decryptVisaAttachmentBytes(enabledB.dek, 'visa-jp-01', enc1.ivBase64, enc1.cipherBytes)
    ).rejects.toMatchObject({ code: 'INVALID_CIPHERTEXT' })

    // Tampered single ciphertext byte MUST fail
    const tampered = new Uint8Array(enc1.cipherBytes)
    tampered[0] ^= 0xff
    await expect(
      decryptVisaAttachmentBytes(enabledA.dek, 'visa-jp-01', enc1.ivBase64, tampered)
    ).rejects.toMatchObject({ code: 'INVALID_CIPHERTEXT' })

    // Invalid inputs rejected cleanly
    await expect(
      encryptVisaAttachmentBytes(enabledA.dek, '', pdfPlain)
    ).rejects.toMatchObject({ code: 'INVALID_CIPHERTEXT' })
    await expect(
      encryptVisaAttachmentBytes(enabledA.dek, 'visa-jp-01', new Uint8Array(0))
    ).rejects.toMatchObject({ code: 'INVALID_CIPHERTEXT' })
    await expect(
      decryptVisaAttachmentBytes(enabledA.dek, 'visa-jp-01', bytesToBase64(new Uint8Array(8)), enc1.cipherBytes)
    ).rejects.toMatchObject({ code: 'INVALID_CIPHERTEXT' })
  })
})

describe('MemoryAtlasStore contract, media CRUD, rollback & corrupted recovery', () => {
  it('enforces full StorageHealth read-only states and preserves corrupted raw bytes', async () => {
    const cleanStore = new MemoryAtlasStore()
    const clean = await cleanStore.load()
    expect(clean.health).toBe('not_found_clean')
    expect(clean.revision).toBe(0)
    expect(isReadOnlyStorageHealth(clean.health)).toBe(false)

    const zeroStore = new MemoryAtlasStore('')
    const loadedZero = await zeroStore.load()
    expect(loadedZero.health).toBe('truncated_zero_bytes')
    expect(isReadOnlyStorageHealth(loadedZero.health)).toBe(true)
    expect((await zeroStore.save(createEmptySnapshot())).ok).toBe(false)

    const corruptStore = new MemoryAtlasStore('{not-valid-json')
    const loadedCorrupt = await corruptStore.load()
    expect(loadedCorrupt.health).toBe('corrupted_readonly')
    expect(loadedCorrupt.corruptedRaw).toBe('{not-valid-json')
    expect((await corruptStore.save(createEmptySnapshot())).ok).toBe(false)
    expect((await corruptStore.load()).corruptedRaw).toBe('{not-valid-json')

    // Schema too new blocks BOTH normal save and allowOverwriteCorrupted
    const futureStore = new MemoryAtlasStore()
    futureStore.injectSchemaTooNew(99)
    const loadedFuture = await futureStore.load()
    expect(loadedFuture.health).toBe('schema_too_new')
    expect(isReadOnlyStorageHealth(loadedFuture.health)).toBe(true)
    expect((await futureStore.save(createEmptySnapshot())).ok).toBe(false)
    expect(
      (
        await futureStore.save(createEmptySnapshot(), {
          allowOverwriteCorrupted: true,
          confirmedCorruptedRaw: loadedFuture.corruptedRaw
        })
      ).ok
    ).toBe(false)

    // Simulated OS/storage fault states
    const faultStates: StorageHealth[] = [
      'orphaned_wal_shm',
      'file_locked',
      'permission_denied',
      'disk_full'
    ]
    for (const health of faultStates) {
      cleanStore.simulateFaultHealth(health)
      const res = await cleanStore.load()
      expect(res.health).toBe(health)
      expect(isReadOnlyStorageHealth(res.health)).toBe(true)
      const blocked = await cleanStore.save(createEmptySnapshot())
      expect(blocked.ok).toBe(false)
      expect(blocked.health).toBe(health)
    }
    cleanStore.clearSimulatedFault()
    expect((await cleanStore.load()).health).toBe('not_found_clean')
  })

  it('backs up corrupted payload atomically on confirmed reset, checks optimistic revisions, and rejects invalid snapshots', async () => {
    const store = new MemoryAtlasStore('{corrupt-v1')
    const wrongConfirm = await store.save(createEmptySnapshot(), {
      allowOverwriteCorrupted: true,
      confirmedCorruptedRaw: '{different'
    })
    expect(wrongConfirm.ok).toBe(false)

    const resetOk = await store.save(createEmptySnapshot(), {
      allowOverwriteCorrupted: true,
      confirmedCorruptedRaw: '{corrupt-v1'
    })
    expect(resetOk.ok).toBe(true)
    expect(resetOk.revision).toBe(1)
    expect(store.getCorruptedBackup()).toBe('{corrupt-v1')

    // Second confirmed reset after recovery aborts with recoveredExternally
    const redundantReset = await store.save(createEmptySnapshot(), {
      allowOverwriteCorrupted: true,
      confirmedCorruptedRaw: '{corrupt-v1'
    })
    expect(redundantReset.ok).toBe(false)
    expect(redundantReset.recoveredExternally).toBe(true)

    // Optimistic revision check
    const staleWrite = await store.save(createEmptySnapshot(), { expectedRevision: 0 })
    expect(staleWrite.ok).toBe(false)
    expect(staleWrite.revision).toBe(1)

    const snap2 = createEmptySnapshot({ displayName: 'Navigator' })
    const freshWrite = await store.save(snap2, { expectedRevision: 1 })
    expect(freshWrite.ok).toBe(true)
    expect(freshWrite.revision).toBe(2)

    // External mutation does not corrupt internal state
    snap2.profile.displayName = 'MutatedOutside'
    const reloaded = await store.load()
    expect(reloaded.snapshot.profile.displayName).toBe('Navigator')

    // Invalid snapshot fails closed
    const invalidRes = await store.save({ broken: true } as unknown as AtlasSealSnapshot)
    expect(invalidRes.ok).toBe(false)
  })

  it('supports media blob CRUD and pre-import rollback save/restore/clear', async () => {
    const store = new MemoryAtlasStore()
    let notifications = 0
    const unsub = store.subscribe(() => {
      notifications += 1
    })

    const originalSnap = createEmptySnapshot({ displayName: 'Before Import' })
    expect((await store.save(originalSnap)).ok).toBe(true)

    const photoBytes = new Uint8Array([1, 2, 3, 4, 5, 6])
    await store.putMedia('photo-b', { mimeType: 'image/webp', bytes: photoBytes, sha256: 'abc' })
    await store.putMedia('photo-a', { mimeType: 'image/jpeg', bytes: new Uint8Array([9, 8, 7]) })

    // Mutating caller's buffer must not mutate stored blob
    photoBytes[0] = 99
    const fetchedB = await store.getMedia('photo-b')
    expect(fetchedB?.bytes).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6]))
    expect(fetchedB?.mimeType).toBe('image/webp')
    expect(await store.listMediaIds()).toEqual(['photo-a', 'photo-b'])

    // Save pre-import rollback snapshot including media
    await store.saveRollbackBackup({
      id: 'rb-1',
      createdAt: '2026-12-20T12:00:00.000Z',
      reason: 'pre-import',
      sourceLabel: 'desktop-archive.sealpack',
      snapshot: originalSnap,
      media: {
        'photo-b': fetchedB!
      }
    })
    expect((await store.getLatestRollbackBackup())?.id).toBe('rb-1')

    // Simulate incoming overwrite replacing snapshot + wiping old media
    const incomingSnap = createEmptySnapshot({ displayName: 'After Import' })
    expect((await store.save(incomingSnap, { expectedRevision: 1 })).ok).toBe(true)
    await store.clearAllMedia()
    await store.putMedia('photo-new', { mimeType: 'image/webp', bytes: new Uint8Array([42]) })
    expect(await store.listMediaIds()).toEqual(['photo-new'])

    // Restore rollback -> restores snapshot AND media
    const restored = await store.restoreRollbackBackup()
    expect(restored.ok).toBe(true)
    expect(restored.revision).toBe(3)
    expect((await store.load()).snapshot.profile.displayName).toBe('Before Import')
    expect(await store.listMediaIds()).toEqual(['photo-b'])
    expect((await store.getMedia('photo-b'))?.bytes).toEqual(new Uint8Array([1, 2, 3, 4, 5, 6]))

    // Delete individual media & clear rollback
    await store.deleteMedia('photo-b')
    expect(await store.getMedia('photo-b')).toBeNull()
    await store.clearRollbackBackup()
    expect(await store.getLatestRollbackBackup()).toBeNull()

    expect(notifications).toBeGreaterThanOrEqual(3)
    unsub()
  })
})

describe('IndexedDbAtlasStore contract', () => {
  const originalIndexedDb = globalThis.indexedDB

  afterEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDb,
      configurable: true,
      writable: true
    })
  })

  it('degrades cleanly when indexedDB is unavailable', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      configurable: true,
      writable: true
    })
    const store = new IndexedDbAtlasStore()
    const loaded = await store.load()
    expect(loaded.health).toBe('permission_denied')
    expect((await store.save(createEmptySnapshot())).ok).toBe(false)
  })

  it('operates atomically across snapshots, media_blobs, and rollback_snapshots stores', async () => {
    const { factory, databases } = createMockIndexedDbFactory()
    Object.defineProperty(globalThis, 'indexedDB', {
      value: factory,
      configurable: true,
      writable: true
    })

    const store = new IndexedDbAtlasStore()
    const initial = await store.load()
    expect(initial.health).toBe('not_found_clean')
    expect(databases.has(ATLAS_SEAL_IDB_NAME)).toBe(true)

    const dbStores = databases.get(ATLAS_SEAL_IDB_NAME)!
    expect(Array.from(dbStores.keys()).sort()).toEqual([
      'media_blobs',
      'rollback_snapshots',
      'snapshots'
    ])

    // Save + optimistic revision conflict
    const snap1 = createEmptySnapshot({ displayName: 'IDB User' })
    const saved1 = await store.save(snap1, { expectedRevision: 0 })
    expect(saved1.ok).toBe(true)
    expect(saved1.revision).toBe(1)

    const conflict = await store.save(createEmptySnapshot(), { expectedRevision: 0 })
    expect(conflict.ok).toBe(false)
    expect(conflict.revision).toBe(1)

    // Media CRUD + Rollback atomic restore
    await store.putMedia('m1', { mimeType: 'image/webp', bytes: new Uint8Array([7, 8, 9]) })
    expect(await store.listMediaIds()).toEqual(['m1'])
    expect((await store.getMedia('m1'))?.bytes).toEqual(new Uint8Array([7, 8, 9]))

    await store.saveRollbackBackup({
      id: 'idb-rb-1',
      createdAt: '2026-12-20T12:15:00.000Z',
      reason: 'pre-import',
      snapshot: snap1,
      media: { m1: { mimeType: 'image/webp', bytes: new Uint8Array([7, 8, 9]) } }
    })

    const snap2 = createEmptySnapshot({ displayName: 'Imported' })
    expect((await store.save(snap2, { expectedRevision: 1 })).ok).toBe(true)
    await store.clearAllMedia()
    expect(await store.listMediaIds()).toEqual([])

    const restored = await store.restoreRollbackBackup()
    expect(restored.ok).toBe(true)
    expect((await store.load()).snapshot.profile.displayName).toBe('IDB User')
    expect(await store.listMediaIds()).toEqual(['m1'])

    // Corrupted payload read-only protection & confirmed reset with backup
    dbStores.get('snapshots')!.set('state', '{corrupted-idb-raw')
    const corruptLoad = await store.load()
    expect(corruptLoad.health).toBe('corrupted_readonly')
    expect(corruptLoad.corruptedRaw).toBe('{corrupted-idb-raw')
    expect((await store.save(createEmptySnapshot())).ok).toBe(false)

    const confirmedReset = await store.save(createEmptySnapshot({ displayName: 'Recovered' }), {
      allowOverwriteCorrupted: true,
      confirmedCorruptedRaw: '{corrupted-idb-raw'
    })
    expect(confirmedReset.ok).toBe(true)
    expect(dbStores.get('snapshots')!.get('corrupted_backup')).toBe('{corrupted-idb-raw')
    expect((await store.load()).snapshot.profile.displayName).toBe('Recovered')

    // Truncated zero-bytes & schema_too_new protections in IndexedDB
    dbStores.get('snapshots')!.set('state', '')
    expect((await store.load()).health).toBe('truncated_zero_bytes')
    expect((await store.save(createEmptySnapshot())).ok).toBe(false)

    dbStores.get('snapshots')!.set('state', { schemaVersion: 9, revision: 1, snapshot: {} })
    const futureLoad = await store.load()
    expect(futureLoad.health).toBe('schema_too_new')
    expect((await store.save(createEmptySnapshot())).ok).toBe(false)
    expect(
      (
        await store.save(createEmptySnapshot(), {
          allowOverwriteCorrupted: true,
          confirmedCorruptedRaw: futureLoad.corruptedRaw
        })
      ).ok
    ).toBe(false)
    expect((await store.restoreRollbackBackup()).ok).toBe(false)

    // Delete individual media & clear rollback
    await store.deleteMedia('m1')
    expect(await store.getMedia('m1')).toBeNull()
    await store.clearRollbackBackup()
    expect(await store.getLatestRollbackBackup()).toBeNull()
  })
})

describe('Media compression & SHA-256 helpers', () => {
  const originalCreateImageBitmap = globalThis.createImageBitmap
  const originalOffscreenCanvas = globalThis.OffscreenCanvas

  afterEach(() => {
    Object.defineProperty(globalThis, 'createImageBitmap', {
      value: originalCreateImageBitmap,
      configurable: true,
      writable: true
    })
    Object.defineProperty(globalThis, 'OffscreenCanvas', {
      value: originalOffscreenCanvas,
      configurable: true,
      writable: true
    })
  })

  it('computes RFC/NIST-compliant SHA-256 hex digests', async () => {
    expect(await computeSha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
    )
    expect(await computeSha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
    )
  })

  it('compresses/normalizes images with dimension sniffing and exact SHA-256 in Node fallback', async () => {
    const pngBytes = makeMinimalPngHeaderBytes(1200, 800)
    const pngBlob = new Blob([pngBytes], { type: 'image/png' })
    const pngResult = await compressImageFile(pngBlob, 1600, 0.82)
    expect(pngResult.width).toBe(1200)
    expect(pngResult.height).toBe(800)
    expect(pngResult.mimeType).toBe('image/png')
    expect(pngResult.bytes).toEqual(pngBytes)
    expect(pngResult.sha256).toBe(await computeSha256Hex(pngBytes))

    const webpBytes = makeMinimalWebpVp8xBytes(640, 480)
    const webpBlob = new Blob([webpBytes], { type: 'image/webp' })
    const webpResult = await compressImageBlob(webpBlob)
    expect(webpResult.width).toBe(640)
    expect(webpResult.height).toBe(480)
    expect(webpResult.mimeType).toBe('image/webp')
    expect(webpResult.sha256).toBe(await computeSha256Hex(webpBytes))

    const jpegBytes = makeMinimalJpegSof0Bytes(2400, 1800)
    const jpegBlob = new Blob([jpegBytes], { type: 'image/jpeg' })
    const jpegResult = await compressImageFile(jpegBlob)
    expect(jpegResult.width).toBe(2400)
    expect(jpegResult.height).toBe(1800)
    expect(jpegResult.mimeType).toBe('image/jpeg')
  })

  it('downscales oversized images to <= maxDim via OffscreenCanvas without upscaling small images', async () => {
    let closedCount = 0
    let drawnDims: { w: number; h: number } | null = null
    let sourceWidth = 3200
    let sourceHeight = 1600

    Object.defineProperty(globalThis, 'createImageBitmap', {
      value: async () => ({
        width: sourceWidth,
        height: sourceHeight,
        close: () => {
          closedCount += 1
        }
      }),
      configurable: true,
      writable: true
    })

    class MockOffscreenCanvas {
      width: number
      height: number
      constructor(width: number, height: number) {
        this.width = width
        this.height = height
      }
      getContext() {
        return {
          drawImage: (_src: unknown, _x: number, _y: number, w: number, h: number) => {
            drawnDims = { w, h }
          }
        }
      }
      async convertToBlob(opts: { type?: string }) {
        return new Blob([new Uint8Array([0x52, 0x49, 0x46, 0x46])], {
          type: opts.type ?? 'image/webp'
        })
      }
    }

    Object.defineProperty(globalThis, 'OffscreenCanvas', {
      value: MockOffscreenCanvas,
      configurable: true,
      writable: true
    })

    const largeRes = await compressImageFile(new Blob([new Uint8Array([1, 2, 3])]), 1600, 0.82)
    expect(largeRes.width).toBe(1600)
    expect(largeRes.height).toBe(800)
    expect(largeRes.mimeType).toBe('image/webp')
    expect(drawnDims).toEqual({ w: 1600, h: 800 })
    expect(closedCount).toBe(1)

    sourceWidth = 800
    sourceHeight = 600
    const smallRes = await compressImageFile(new Blob([new Uint8Array([1, 2, 3])]), 1600, 0.82)
    expect(smallRes.width).toBe(800)
    expect(smallRes.height).toBe(600)
    expect(closedCount).toBe(2)
  })
})
