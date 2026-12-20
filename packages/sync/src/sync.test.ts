import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { unzipSync, zipSync, zlibSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ATLAS_SEAL_APP_ID,
  CURRENT_SNAPSHOT_SCHEMA_VERSION,
  PRIVACY_CANARY_DIGITS,
  createEmptySnapshot,
  type AtlasSealSnapshot,
  type ParallelFootprintCard
} from '@atlas-seal/core'
import {
  InMemorySyncStateStore,
  LAN_SYNC_TOKEN_HEX_LENGTH,
  LanSyncProtocolError,
  MemorySyncTransport,
  PFCARD_QR_PREFIX,
  PFCARD_TEXT_PREFIX,
  PfCardCodecError,
  QrFrameAssembler,
  SEALPACK_APP_ID,
  SEALPACK_FORMAT_VERSION,
  SealpackError,
  SyncCoordinator,
  buildLanSyncQrUri,
  collectReferencedMediaIds,
  computeOverwriteDiff,
  crc16Ccitt,
  createLanSyncSessionInfo,
  decodePfCardFromJsonBytes,
  decodePfCardFromText,
  decodeSealpack,
  deriveSyncKey,
  encodePfCardToJsonBytes,
  encodePfCardToQrFrames,
  encodePfCardToText,
  encryptOperationBatch,
  exportSealpack,
  generateLanSyncToken,
  inspectSealpack,
  isPrivateLanHost,
  parseLanSyncQrUri,
  type SealpackMediaMap,
  type SyncOperation
} from './index'
import { FolderSyncTransport } from './node'
import { bytesToBase64Url, computePayloadEntriesSha256 } from './sealpackCrypto'

const cleanupDirs: string[] = []
afterEach(() => {
  vi.restoreAllMocks()
  while (cleanupDirs.length > 0) {
    const dir = cleanupDirs.pop()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
})

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlasseal-sync-test-'))
  cleanupDirs.push(dir)
  return dir
}

function makeRichSnapshot(options?: {
  privacyMode?: boolean
  pinEnabled?: boolean
  withCanary?: boolean
  withPhotos?: boolean
}): AtlasSealSnapshot {
  const snap = createEmptySnapshot({
    displayName: options?.withCanary ? `Traveler ${PRIVACY_CANARY_DIGITS}` : 'Lin Xing',
    homeCountryCode: 'CN',
    homeCity: options?.withCanary ? `City-${PRIVACY_CANARY_DIGITS}` : 'Shanghai',
    privacyMode: options?.privacyMode ?? false
  })

  snap.visits = [
    {
      id: 'v-cn-sh',
      countryCode: 'CN',
      provinceCode: 'SH',
      cityId: 'cn-shanghai',
      cityName: 'Shanghai',
      lat: 31.2304,
      lng: 121.4737,
      arrivedAt: '2026-01-10T09:00:00.000Z',
      source: 'manual',
      notes: options?.withCanary ? `Secret note ${PRIVACY_CANARY_DIGITS}` : 'Bund morning walk',
      photoIds: options?.withPhotos ? ['photo-sh-1'] : []
    },
    {
      id: 'v-jp-kyoto',
      countryCode: 'JP',
      cityId: 'jp-kyoto',
      cityName: 'Kyoto',
      lat: 35.0116,
      lng: 135.7681,
      arrivedAt: '2026-04-02T11:30:00.000Z',
      departedAt: '2026-04-06T16:00:00.000Z',
      source: 'exif',
      portOfEntry: 'KIX',
      photoIds: options?.withPhotos ? ['photo-jp-1'] : []
    },
    {
      id: 'v-fr-paris',
      countryCode: 'FR',
      cityId: 'fr-paris',
      cityName: 'Paris',
      lat: 48.8566,
      lng: 2.3522,
      arrivedAt: '2026-07-15T14:00:00.000Z',
      departedAt: '2026-07-22T10:00:00.000Z',
      source: 'gpx',
      portOfEntry: 'CDG',
      photoIds: []
    }
  ]

  snap.trips = [
    {
      id: 'trip-1',
      title: 'Spring Kansai',
      startedAt: '2026-04-02',
      endedAt: '2026-04-06',
      countryCodes: ['JP'],
      cityIds: ['jp-kyoto'],
      visitIds: ['v-jp-kyoto'],
      trackIds: [],
      distanceKm: 1350,
      autoDiscovered: true
    }
  ]

  snap.passport.customStamps = [
    {
      id: 'cstamp-1',
      title: 'Starlight Wharf',
      date: '2026-04-03',
      shape: 'round',
      colorHex: '#C83E2B',
      iconKey: 'compass',
      createdAt: '2026-04-03T12:00:00.000Z'
    }
  ]

  if (options?.pinEnabled) {
    snap.visaVault = {
      pinEnabled: true,
      pinSaltBase64: 'AAAAAAAAAAAAAAAAAAAAAA==',
      pinIterations: 210_000,
      wrappedDekByPin: {
        alg: 'AES-256-GCM',
        ivBase64: 'BBBBBBBBBBBBBBBB',
        ciphertextBase64: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC'
      },
      recoverySaltBase64: 'DDDDDDDDDDDDDDDDDDDDDD==',
      wrappedDekByRecovery: {
        alg: 'AES-256-GCM',
        ivBase64: 'EEEEEEEEEEEEEEEE',
        ciphertextBase64: 'FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF'
      },
      records: [
        {
          id: 'visa-1',
          countryCode: 'FR',
          cardStyle: 'schengen',
          title: 'Schengen Multi',
          category: 'tourist',
          entryType: 'multiple',
          issueDate: '2026-01-01',
          expiryDate: '2028-01-01',
          maxStayDays: 90,
          isSchengen: true,
          entriesUsed: 1,
          stays: [],
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          encryptedSensitive: {
            alg: 'AES-256-GCM',
            ivBase64: 'GGGGGGGGGGGGGGGG',
            ciphertextBase64: 'HHHHHHHHHHHHHHHHHHHHHHHHHHHHHHHH'
          }
        }
      ]
    }
  } else {
    snap.visaVault = {
      pinEnabled: false,
      records: [
        {
          id: 'visa-1',
          countryCode: 'JP',
          cardStyle: 'jp',
          title: 'Japan 5-Year Multi',
          category: 'tourist',
          entryType: 'multiple',
          issueDate: '2025-05-01',
          expiryDate: '2030-05-01',
          maxStayDays: 90,
          isSchengen: false,
          entriesUsed: 2,
          stays: [],
          createdAt: '2025-05-01T00:00:00.000Z',
          updatedAt: '2025-05-01T00:00:00.000Z',
          sensitive: {
            visaNumber: options?.withCanary ? `JP-${PRIVACY_CANARY_DIGITS}` : 'JP99887766',
            passportNumber: 'E12345678',
            holderName: 'LIN XING'
          }
        }
      ]
    }
  }

  snap.mustVisit.checkins = {
    'cn-001': {
      spotId: 'cn-001',
      visitedAt: '2026-01-10',
      photoIds: [],
      manual: true
    }
  }
  snap.mustVisit.lastSeenLitIds = ['cn-001', 'world-002']

  snap.friends = [
    {
      id: 'friend-1',
      alias: 'Aoi',
      accentColor: '#2F8F6B',
      importedAt: '2026-05-01T00:00:00.000Z',
      card: makeSamplePfCard('card-aoi', 'Aoi', 4)
    }
  ]

  if (options?.withPhotos) {
    snap.mediaMeta = {
      'photo-sh-1': {
        id: 'photo-sh-1',
        sha256: 'a'.repeat(64),
        mimeType: 'image/webp',
        byteLength: 16,
        width: 800,
        height: 600,
        createdAt: '2026-01-10T09:00:00.000Z'
      },
      'photo-jp-1': {
        id: 'photo-jp-1',
        sha256: 'b'.repeat(64),
        mimeType: 'image/jpeg',
        byteLength: 24,
        width: 1200,
        height: 900,
        createdAt: '2026-04-02T11:30:00.000Z'
      }
    }
  }

  return snap
}

function makeSampleMedia(): SealpackMediaMap {
  return {
    'photo-sh-1': {
      mimeType: 'image/webp',
      bytes: new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 1, 2, 3, 4])
    },
    'photo-jp-1': {
      mimeType: 'image/jpeg',
      bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0xaa, 0xbb, 0xff, 0xd9])
    },
    'photo-extra-png': {
      mimeType: 'image/png',
      bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 42, 43, 44, 45])
    }
  }
}

function makeSamplePfCard(cardId: string, alias: string, count = 20): ParallelFootprintCard {
  const dailyCells = Array.from({ length: count }, (_, i) => ({
    date: `2026-05-${String((i % 28) + 1).padStart(2, '0')}`,
    latCell: 170 + i,
    lngCell: 600 + i * 2,
    centerLat: 30.1 + i * 0.18,
    centerLng: 120.2 + i * 0.21,
    countryCode: i % 2 === 0 ? 'CN' : 'JP',
    cityId: i % 2 === 0 ? 'cn-hangzhou' : 'jp-kyoto'
  }))

  const hourlyCells = Array.from({ length: count }, (_, i) => ({
    hourKey: `2026-05-${String((i % 28) + 1).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}`,
    latCell: 3400 + i * 3,
    lngCell: 12000 + i * 5,
    centerLat: 30.12 + i * 0.01,
    centerLng: 120.22 + i * 0.01
  }))

  return {
    formatVersion: 1,
    cardId,
    alias,
    generatedAt: '2026-12-20T12:00:00.000Z',
    rangeDays: 365,
    dailyCells,
    hourlyCells,
    privacyAudit: {
      totalSourcePoints: count * 3,
      excludedPrivacyZonePoints: 7,
      dailyCellCount: dailyCells.length,
      hourlyCellCount: hourlyCells.length,
      excludedZoneCount: 2,
      exclusionRadiusKm: 2.0,
      strippedPlaceNames: true,
      strippedExactCoordinates: true,
      strippedPhotos: true
    }
  }
}

describe('.sealpack ZIP Archive Engine', () => {
  it('roundtrips Lite .sealpack accurately without media entries', async () => {
    const snapshot = makeRichSnapshot({ withPhotos: true })
    const media = makeSampleMedia()

    const zipBytes = await exportSealpack(snapshot, media, {
      mode: 'lite',
      sourcePlatform: 'windows',
      sourceDeviceName: 'Studio-Win11'
    })

    const inspected = await inspectSealpack(zipBytes)
    expect(inspected.requiresPassword).toBe(false)
    expect(inspected.totalBytes).toBe(zipBytes.byteLength)
    expect(inspected.manifest.formatVersion).toBe(SEALPACK_FORMAT_VERSION)
    expect(inspected.manifest.appId).toBe(SEALPACK_APP_ID)
    expect(inspected.manifest.mode).toBe('lite')
    expect(inspected.manifest.encrypted).toBe(false)
    expect(inspected.manifest.sourcePlatform).toBe('windows')
    expect(inspected.manifest.sourceDeviceName).toBe('Studio-Win11')
    expect(inspected.manifest.summary).toEqual({
      countries: 3,
      provinces: 1,
      cities: 3,
      visits: 3,
      trips: 1,
      stamps: 7, // 2 foreign countries + 1 province + 3 cities + 1 customStamp
      customStamps: 1,
      visas: 1,
      visaPinEnabled: false,
      mustVisitLit: 2,
      friends: 1,
      photosCount: 0
    })

    // Lite ZIP must only contain manifest.json + snapshot.json
    const rawZip = unzipSync(zipBytes)
    expect(Object.keys(rawZip).sort()).toEqual(['manifest.json', 'snapshot.json'])

    const decoded = await decodeSealpack(zipBytes)
    expect(decoded.snapshot).toEqual(snapshot)
    expect(decoded.mediaMap).toEqual({})
    expect(decoded.manifest).toEqual(inspected.manifest)
  })

  it('roundtrips Full .sealpack with and without media blobs byte-for-byte', async () => {
    const snapshot = makeRichSnapshot({ withPhotos: true })
    const media = makeSampleMedia()

    const fullWithMedia = await exportSealpack(snapshot, media, {
      mode: 'full',
      sourcePlatform: 'android',
      sourceDeviceName: 'Pixel-Travel'
    })

    const rawFiles = unzipSync(fullWithMedia)
    expect(rawFiles['manifest.json']).toBeDefined()
    expect(rawFiles['snapshot.json']).toBeDefined()
    expect(rawFiles['media-index.json']).toBeDefined()
    expect(rawFiles['media/photo-sh-1.webp']).toBeDefined()
    expect(rawFiles['media/photo-jp-1.jpg']).toBeDefined()
    expect(rawFiles['media/photo-extra-png.png']).toBeDefined()

    const decoded = await decodeSealpack(fullWithMedia)
    expect(decoded.manifest.mode).toBe('full')
    expect(decoded.manifest.summary.photosCount).toBe(3)
    expect(decoded.snapshot).toEqual(snapshot)
    expect(Object.keys(decoded.mediaMap).sort()).toEqual([
      'photo-extra-png',
      'photo-jp-1',
      'photo-sh-1'
    ])
    for (const [id, expectedEntry] of Object.entries(media)) {
      expect(decoded.mediaMap[id].mimeType).toBe(expectedEntry.mimeType)
      expect(Array.from(decoded.mediaMap[id].bytes)).toEqual(Array.from(expectedEntry.bytes))
    }

    // Full mode without any media blobs
    const fullEmptyMedia = await exportSealpack(snapshot, {}, {
      mode: 'full',
      sourcePlatform: 'web',
      sourceDeviceName: 'Browser-Web'
    })
    const decodedEmpty = await decodeSealpack(fullEmptyMedia)
    expect(decodedEmpty.manifest.summary.photosCount).toBe(0)
    expect(decodedEmpty.mediaMap).toEqual({})

    // Full mode rejects unsafe media IDs containing path traversal or prototype keys,
    // while valid alphanumeric/underscore/hyphen IDs roundtrip cleanly
    const unsafeMedia: SealpackMediaMap = {
      '../weird..id/photo 1': {
        mimeType: 'image/webp',
        bytes: new Uint8Array([1, 2, 3, 4, 5, 6])
      }
    }
    await expect(
      exportSealpack(snapshot, unsafeMedia, {
        mode: 'full',
        sourcePlatform: 'windows',
        sourceDeviceName: 'PC'
      })
    ).rejects.toMatchObject({ code: 'INTEGRITY_MISMATCH' })

    const validComplexMedia: SealpackMediaMap = {
      Photo_Valid_01_ABC: {
        mimeType: 'image/webp',
        bytes: new Uint8Array([1, 2, 3, 4, 5, 6])
      }
    }
    const validComplexZip = await exportSealpack(snapshot, validComplexMedia, {
      mode: 'full',
      sourcePlatform: 'windows',
      sourceDeviceName: 'PC'
    })
    const decodedComplex = await decodeSealpack(validComplexZip)
    expect(Object.getPrototypeOf(decodedComplex.mediaMap)).toBeNull()
    expect(Array.from(decodedComplex.mediaMap.Photo_Valid_01_ABC.bytes)).toEqual([
      1, 2, 3, 4, 5, 6
    ])
  })

  it('encrypts .sealpack with AES-256-GCM PBKDF2-210k, rejects missing/wrong passwords, and enforces Privacy Mode export block', async () => {
    const privateSnap = makeRichSnapshot({
      privacyMode: true,
      withCanary: true,
      withPhotos: true
    })
    const media = makeSampleMedia()

    // CRITICAL PRIVACY RULE: refuse unencrypted export when privacyMode === true
    await expect(
      exportSealpack(privateSnap, media, {
        mode: 'lite',
        sourcePlatform: 'windows',
        sourceDeviceName: 'MyPC'
      })
    ).rejects.toMatchObject({ code: 'PRIVACY_MODE_REQUIRES_PASSWORD' })

    await expect(
      exportSealpack(privateSnap, media, {
        mode: 'full',
        password: '   ',
        sourcePlatform: 'windows',
        sourceDeviceName: 'MyPC'
      })
    ).rejects.toMatchObject({ code: 'PRIVACY_MODE_REQUIRES_PASSWORD' })

    // With password, export succeeds and leaks zero plaintext canary or raw photo headers
    const secretPass = 'AtlasSeal-Vault-Pass!2026'
    const encZip = await exportSealpack(privateSnap, media, {
      mode: 'full',
      password: secretPass,
      sourcePlatform: 'windows',
      sourceDeviceName: 'MyPC'
    })

    const rawTextView = new TextDecoder('latin1').decode(encZip)
    expect(rawTextView).not.toContain(PRIVACY_CANARY_DIGITS)

    const rawFiles = unzipSync(encZip)
    expect(rawFiles['snapshot.json']).toBeUndefined()
    expect(rawFiles['snapshot.enc']).toBeDefined()
    const encEnvelope = JSON.parse(new TextDecoder().decode(rawFiles['snapshot.enc']))
    expect(encEnvelope.algorithm).toBe('AES-256-GCM')
    expect(encEnvelope.kdf).toBe('PBKDF2-SHA256')
    expect(encEnvelope.iterations).toBe(210_000)

    // Media blobs inside encrypted archive must also be ciphertext (no raw WEBP header)
    expect(new TextDecoder('latin1').decode(rawFiles['media/photo-sh-1.webp'])).not.toContain('WEBP')

    // inspectSealpack works without password
    const inspected = await inspectSealpack(encZip)
    expect(inspected.requiresPassword).toBe(true)
    expect(inspected.manifest.encrypted).toBe(true)

    // decodeSealpack rejects missing password and wrong password cleanly
    await expect(decodeSealpack(encZip)).rejects.toMatchObject({ code: 'PASSWORD_REQUIRED' })
    await expect(decodeSealpack(encZip, 'wrong-password-123')).rejects.toMatchObject({
      code: 'INVALID_PASSWORD'
    })

    // Correct password decodes snapshot & media identically
    const decoded = await decodeSealpack(encZip, secretPass)
    expect(decoded.snapshot).toEqual(privateSnap)
    expect(Array.from(decoded.mediaMap['photo-sh-1'].bytes)).toEqual(
      Array.from(media['photo-sh-1'].bytes)
    )
    expect(Array.from(decoded.mediaMap['photo-jp-1'].bytes)).toEqual(
      Array.from(media['photo-jp-1'].bytes)
    )
  })

  it('rejects ANY single-byte tampering in raw ZIP, snapshot, media, or manifest with INTEGRITY_MISMATCH', async () => {
    const snapshot = makeRichSnapshot({ withPhotos: true })
    const media = makeSampleMedia()

    const plainZip = await exportSealpack(snapshot, media, {
      mode: 'full',
      sourcePlatform: 'windows',
      sourceDeviceName: 'PC'
    })

    // 1. Flip single bytes at multiple offsets across the raw ZIP container
    const testOffsets = [
      0, // local file header magic
      15, // local header CRC32
      Math.floor(plainZip.byteLength * 0.25),
      Math.floor(plainZip.byteLength * 0.5),
      Math.floor(plainZip.byteLength * 0.75),
      plainZip.byteLength - 10 // EOCD
    ]
    for (const offset of testOffsets) {
      const tampered = new Uint8Array(plainZip)
      tampered[offset] ^= 0x01
      await expect(decodeSealpack(tampered)).rejects.toThrow(SealpackError)
      await expect(decodeSealpack(tampered)).rejects.toMatchObject({ code: 'INTEGRITY_MISMATCH' })
    }

    // 2. Re-zip with 1-byte modified snapshot.json (valid ZIP CRC32, stale payloadSha256)
    const filesA = unzipSync(plainZip)
    const modifiedSnap = new Uint8Array(filesA['snapshot.json'])
    modifiedSnap[modifiedSnap.byteLength - 2] ^= 0x01
    filesA['snapshot.json'] = modifiedSnap
    const rezippedSnapTamper = zipSync(filesA)
    await expect(inspectSealpack(rezippedSnapTamper)).rejects.toMatchObject({
      code: 'INTEGRITY_MISMATCH'
    })
    await expect(decodeSealpack(rezippedSnapTamper)).rejects.toMatchObject({
      code: 'INTEGRITY_MISMATCH'
    })

    // 3. Re-zip with 1-byte modified media file
    const filesB = unzipSync(plainZip)
    const modifiedMedia = new Uint8Array(filesB['media/photo-sh-1.webp'])
    modifiedMedia[modifiedMedia.byteLength - 1] ^= 0x01
    filesB['media/photo-sh-1.webp'] = modifiedMedia
    const rezippedMediaTamper = zipSync(filesB)
    await expect(decodeSealpack(rezippedMediaTamper)).rejects.toMatchObject({
      code: 'INTEGRITY_MISMATCH'
    })

    // 4. Encrypted archive with tampered ciphertext byte must throw INTEGRITY_MISMATCH (not INVALID_PASSWORD)
    const encZip = await exportSealpack(snapshot, media, {
      mode: 'lite',
      password: 'correct-password',
      sourcePlatform: 'windows',
      sourceDeviceName: 'PC'
    })
    const encFiles = unzipSync(encZip)
    const tamperedEnc = new Uint8Array(encFiles['snapshot.enc'])
    tamperedEnc[Math.floor(tamperedEnc.byteLength / 2)] ^= 0x01
    encFiles['snapshot.enc'] = tamperedEnc
    const rezippedEncTamper = zipSync(encFiles)
    await expect(decodeSealpack(rezippedEncTamper, 'correct-password')).rejects.toMatchObject({
      code: 'INTEGRITY_MISMATCH'
    })

    // 5. Forged manifest.summary without changing payload
    const filesC = unzipSync(plainZip)
    const forgedManifest = JSON.parse(new TextDecoder().decode(filesC['manifest.json']))
    forgedManifest.summary.countries = 999
    filesC['manifest.json'] = new TextEncoder().encode(JSON.stringify(forgedManifest))
    const rezippedForgedSummary = zipSync(filesC)
    await expect(decodeSealpack(rezippedForgedSummary)).rejects.toMatchObject({
      code: 'INTEGRITY_MISMATCH'
    })
  })

  it('rejects unsupported formatVersion and invalid snapshot schema cleanly', async () => {
    const snapshot = makeRichSnapshot()
    const zipBytes = await exportSealpack(snapshot, {}, {
      mode: 'lite',
      sourcePlatform: 'web',
      sourceDeviceName: 'Web'
    })

    // Unsupported formatVersion === 2
    const filesV2 = unzipSync(zipBytes)
    const manifestV2 = JSON.parse(new TextDecoder().decode(filesV2['manifest.json']))
    manifestV2.formatVersion = 2
    filesV2['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifestV2))
    const v2Zip = zipSync(filesV2)
    await expect(inspectSealpack(v2Zip)).rejects.toMatchObject({
      code: 'UNSUPPORTED_FORMAT_VERSION'
    })

    // Valid hash but invalid AtlasSealSnapshot schema
    const badSnapBytes = new TextEncoder().encode(
      JSON.stringify({ schemaVersion: CURRENT_SNAPSHOT_SCHEMA_VERSION, appId: ATLAS_SEAL_APP_ID, invalid: true })
    )
    const validSha = await computePayloadEntriesSha256([['snapshot.json', badSnapBytes]])
    const filesBadSnap = unzipSync(zipBytes)
    const manifestBadSnap = JSON.parse(new TextDecoder().decode(filesBadSnap['manifest.json']))
    manifestBadSnap.payloadSha256 = validSha
    filesBadSnap['snapshot.json'] = badSnapBytes
    filesBadSnap['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifestBadSnap))
    const badSnapZip = zipSync(filesBadSnap)

    await expect(decodeSealpack(badSnapZip)).rejects.toMatchObject({
      code: 'INVALID_SNAPSHOT'
    })
  })

  it('computes accurate OverwriteDiff including all PIN transitions and liteDropsLocalPhotos warnings', async () => {
    const emptyLocal = createEmptySnapshot()
    const richUnlocked = makeRichSnapshot({ pinEnabled: false, withPhotos: true })
    const richLocked = makeRichSnapshot({ pinEnabled: true, withPhotos: true })

    const fullLockedZip = await exportSealpack(richLocked, makeSampleMedia(), {
      mode: 'full',
      sourcePlatform: 'windows',
      sourceDeviceName: 'Win-Desktop'
    })
    const { manifest: fullLockedManifest } = await inspectSealpack(fullLockedZip)

    const liteUnlockedZip = await exportSealpack(richUnlocked, makeSampleMedia(), {
      mode: 'lite',
      sourcePlatform: 'android',
      sourceDeviceName: 'Android-Phone'
    })
    const { manifest: liteUnlockedManifest } = await inspectSealpack(liteUnlockedZip)

    // Case 1: Empty local -> incoming PIN-enabled Full
    const diffEnable = computeOverwriteDiff(emptyLocal, richLocked, fullLockedManifest)
    expect(diffEnable.hasLocalData).toBe(false)
    expect(diffEnable.pinStatusChange).toBe('will_enable')
    expect(diffEnable.liteDropsLocalPhotos).toBe(false)
    expect(diffEnable.localSummary.visits).toBe(0)
    expect(diffEnable.incomingSummary.visits).toBe(3)
    expect(diffEnable.incomingSummary.photosCount).toBe(3)
    expect(diffEnable.deltas.visits).toBe(3)

    // Case 2: Local PIN-locked WITH photos -> incoming PIN-locked Full
    const diffReplaceLocked = computeOverwriteDiff(richLocked, richLocked, fullLockedManifest)
    expect(diffReplaceLocked.hasLocalData).toBe(true)
    expect(diffReplaceLocked.pinStatusChange).toBe('will_replace_locked')
    expect(diffReplaceLocked.liteDropsLocalPhotos).toBe(false)

    // Case 3: Local PIN-locked WITH photos -> incoming unlocked Lite
    const diffDisableAndDrop = computeOverwriteDiff(richLocked, richUnlocked, liteUnlockedManifest)
    expect(diffDisableAndDrop.hasLocalData).toBe(true)
    expect(diffDisableAndDrop.pinStatusChange).toBe('will_disable')
    expect(diffDisableAndDrop.liteDropsLocalPhotos).toBe(true)
    expect(diffDisableAndDrop.localSummary.photosCount).toBe(2)
    expect(diffDisableAndDrop.incomingSummary.photosCount).toBe(0)

    // Case 4: Both unlocked, local has no photos -> incoming Lite
    const noPhotoLocal = makeRichSnapshot({ pinEnabled: false, withPhotos: false })
    const diffUnchanged = computeOverwriteDiff(noPhotoLocal, richUnlocked, liteUnlockedManifest)
    expect(diffUnchanged.pinStatusChange).toBe('unchanged')
    expect(diffUnchanged.liteDropsLocalPhotos).toBe(false)
  })

  it('blocks ZIP bombs (declared oversized, spoofed headers), >2000 entries, unsafe entry paths, and __proto__ media IDs', async () => {
    const snapshot = makeRichSnapshot({ withPhotos: true })
    const media = makeSampleMedia()
    const validFullZip = await exportSealpack(snapshot, media, {
      mode: 'full',
      sourcePlatform: 'windows',
      sourceDeviceName: 'SecTest'
    })

    // 1. Declared oversized single-entry ZIP bomb (> 50 MiB uncompressed, tiny ~55 KB compressed)
    const oversizedPayload = new Uint8Array(51 * 1024 * 1024)
    const bombZip = zipSync({
      'manifest.json': [new TextEncoder().encode('{}'), { level: 1 }],
      'snapshot.json': [oversizedPayload, { level: 1 }]
    })
    expect(bombZip.byteLength).toBeLessThan(200_000)
    await expect(inspectSealpack(bombZip)).rejects.toMatchObject({ code: 'INTEGRITY_MISMATCH' })
    await expect(decodeSealpack(bombZip)).rejects.toMatchObject({ code: 'INTEGRITY_MISMATCH' })

    // 1b. Aggregate uncompressed size > 256 MiB across valid-sized entries (6 * 45 MiB = 270 MiB)
    const chunk45MiB = new Uint8Array(45 * 1024 * 1024)
    const aggBombZip = zipSync({
      'manifest.json': [new TextEncoder().encode('{}'), { level: 1 }],
      'snapshot.json': [new TextEncoder().encode('{}'), { level: 1 }],
      'media/a0.bin': [chunk45MiB, { level: 1 }],
      'media/a1.bin': [chunk45MiB, { level: 1 }],
      'media/a2.bin': [chunk45MiB, { level: 1 }],
      'media/a3.bin': [chunk45MiB, { level: 1 }],
      'media/a4.bin': [chunk45MiB, { level: 1 }],
      'media/a5.bin': [chunk45MiB, { level: 1 }]
    })
    expect(aggBombZip.byteLength).toBeLessThan(500_000)
    await expect(inspectSealpack(aggBombZip)).rejects.toMatchObject({ code: 'INTEGRITY_MISMATCH' })
    await expect(decodeSealpack(aggBombZip)).rejects.toMatchObject({ code: 'INTEGRITY_MISMATCH' })

    // 2. Spoofed Central Directory + Local Header claiming tiny uncompressed size while deflate stream expands to 2 MiB
    const spoofedSource = new Uint8Array(2 * 1024 * 1024)
    const spoofedZip = new Uint8Array(
      zipSync({
        'snapshot.json': [spoofedSource, { level: 1 }]
      })
    )
    const spoofView = new DataView(spoofedZip.buffer, spoofedZip.byteOffset, spoofedZip.byteLength)
    // Patch local header uncompressed size (offset 22)
    spoofView.setUint32(22, 64, true)
    // Locate central directory and patch CD uncompressed size (cdOffset + 24)
    let cdOff = -1
    for (let pos = spoofedZip.byteLength - 22; pos >= 0; pos -= 1) {
      if (spoofView.getUint32(pos, true) === 0x06054b50) {
        cdOff = spoofView.getUint32(pos + 16, true)
        break
      }
    }
    expect(cdOff).toBeGreaterThan(0)
    spoofView.setUint32(cdOff + 24, 64, true)
    await expect(inspectSealpack(spoofedZip)).rejects.toMatchObject({ code: 'INTEGRITY_MISMATCH' })
    await expect(decodeSealpack(spoofedZip)).rejects.toMatchObject({ code: 'INTEGRITY_MISMATCH' })

    // 3. > 2000 ZIP entries rejected before inflation
    const manyFiles: Record<string, [Uint8Array, { level: 0 }]> = {
      'manifest.json': [new TextEncoder().encode('{}'), { level: 0 }],
      'snapshot.json': [new TextEncoder().encode('{}'), { level: 0 }],
      'media-index.json': [new TextEncoder().encode('{}'), { level: 0 }]
    }
    const emptyBuf = new Uint8Array(0)
    for (let i = 0; i < 1998; i += 1) {
      manyFiles[`media/f${i}.bin`] = [emptyBuf, { level: 0 }]
    }
    const tooManyEntriesZip = zipSync(manyFiles)
    await expect(inspectSealpack(tooManyEntriesZip)).rejects.toMatchObject({
      code: 'INTEGRITY_MISMATCH'
    })

    // 4. Nested media/a/b, path traversal, backslash, NUL/control chars, and prototype keys rejected
    const forbiddenEntryNames = [
      'media/a/b.webp',
      '../escape.json',
      'media/..secret.webp',
      'media\\back.webp',
      'media/bad\x00name.webp',
      'constructor',
      'prototype',
      '__proto__'
    ]
    for (const badName of forbiddenEntryNames) {
      const filesMap = Object.create(null) as Record<string, Uint8Array>
      const baseEntries = unzipSync(validFullZip)
      for (const [k, v] of Object.entries(baseEntries)) {
        filesMap[k] = v
      }
      filesMap[badName] = new Uint8Array([1, 2, 3])
      const craftedZip = zipSync(filesMap)
      await expect(inspectSealpack(craftedZip)).rejects.toMatchObject({
        code: 'INTEGRITY_MISMATCH'
      })
    }

    // 5. Malicious __proto__ / constructor / traversal media ID inside media-index.json rejected
    for (const badMediaId of ['__proto__', 'constructor', '../escape', 'bad id']) {
      const files = unzipSync(validFullZip)
      const mediaIdx = JSON.parse(new TextDecoder().decode(files['media-index.json']))
      mediaIdx.entries[0].id = badMediaId
      const updatedMediaIdxBytes = new TextEncoder().encode(JSON.stringify(mediaIdx))
      files['media-index.json'] = updatedMediaIdxBytes

      const payloadEntries: Array<[string, Uint8Array]> = Object.entries(files).filter(
        ([name]) => name !== 'manifest.json'
      )
      const manifestObj = JSON.parse(new TextDecoder().decode(files['manifest.json']))
      manifestObj.payloadSha256 = await computePayloadEntriesSha256(payloadEntries)
      files['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifestObj))

      const craftedZip = zipSync(files)
      await expect(decodeSealpack(craftedZip)).rejects.toMatchObject({
        code: 'INTEGRITY_MISMATCH'
      })
    }
  })

  it('includes visa.attachment.mediaId in collectReferencedMediaIds and roundtrips Visa PDF/encrypted source files in Full .sealpack', async () => {
    const snap = makeRichSnapshot({ withPhotos: false, privacyMode: false })
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\nAtlasSeal Archived Japan e-Visa\n%%EOF')
    const visaMediaId = 'visa-doc-jp-001'
    snap.visaVault.records[0].attachment = {
      mediaId: visaMediaId,
      fileName: 'japan-evisa.pdf',
      mimeType: 'application/pdf',
      sizeBytes: pdfBytes.byteLength,
      uploadedAt: '2026-04-01T08:00:00.000Z'
    }

    // collectReferencedMediaIds MUST include visa.attachment.mediaId
    const referenced = collectReferencedMediaIds(snap)
    expect(referenced.has(visaMediaId)).toBe(true)

    // Full .sealpack roundtrip carries archived Visa PDF byte-for-byte with .pdf extension
    const fullZip = await exportSealpack(
      snap,
      {
        [visaMediaId]: {
          mimeType: 'application/pdf',
          bytes: pdfBytes
        }
      },
      {
        mode: 'full',
        sourcePlatform: 'windows',
        sourceDeviceName: 'Win-Desktop'
      }
    )

    const rawFiles = unzipSync(fullZip)
    expect(rawFiles[`media/${visaMediaId}.pdf`]).toBeDefined()

    const decoded = await decodeSealpack(fullZip)
    expect(decoded.manifest.summary.photosCount).toBe(1)
    expect(decoded.snapshot.visaVault.records[0].attachment).toEqual(
      snap.visaVault.records[0].attachment
    )
    expect(decoded.mediaMap[visaMediaId].mimeType).toBe('application/pdf')
    expect(Array.from(decoded.mediaMap[visaMediaId].bytes)).toEqual(Array.from(pdfBytes))

    // Encrypted .sealpack with PIN-encrypted Visa attachment (application/octet-stream) also roundtrips cleanly
    const encryptedDocSnap = makeRichSnapshot({ pinEnabled: true, withPhotos: false })
    const encryptedDocMediaId = 'visa-doc-fr-enc-001'
    const encAttachmentBytes = new Uint8Array([0xde, 0xad, 0xbe, 0xef, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18])
    encryptedDocSnap.visaVault.records[0].attachment = {
      mediaId: encryptedDocMediaId,
      fileName: 'schengen-visa-scan.png',
      mimeType: 'image/png',
      sizeBytes: 1024,
      uploadedAt: '2026-05-01T09:00:00.000Z',
      encrypted: {
        alg: 'AES-256-GCM',
        ivBase64: 'AAAAAAAAAAAAAAAA'
      }
    }
    const encZip = await exportSealpack(
      encryptedDocSnap,
      {
        [encryptedDocMediaId]: {
          mimeType: 'application/octet-stream',
          bytes: encAttachmentBytes
        }
      },
      {
        mode: 'full',
        password: 'VisaDocSyncPassword!2026',
        sourcePlatform: 'android',
        sourceDeviceName: 'Android-Phone'
      }
    )
    const decodedEnc = await decodeSealpack(encZip, 'VisaDocSyncPassword!2026')
    expect(decodedEnc.snapshot.visaVault.records[0].attachment).toEqual(
      encryptedDocSnap.visaVault.records[0].attachment
    )
    expect(decodedEnc.mediaMap[encryptedDocMediaId].mimeType).toBe('application/octet-stream')
    expect(Array.from(decodedEnc.mediaMap[encryptedDocMediaId].bytes)).toEqual(
      Array.from(encAttachmentBytes)
    )

    // Lite incoming archive triggers liteDropsLocalPhotos warning when local device has an archived Visa document
    const liteZip = await exportSealpack(makeRichSnapshot({ withPhotos: false }), {}, {
      mode: 'lite',
      sourcePlatform: 'web',
      sourceDeviceName: 'Web'
    })
    const { manifest: liteManifest } = await inspectSealpack(liteZip)
    const diff = computeOverwriteDiff(snap, makeRichSnapshot({ withPhotos: false }), liteManifest)
    expect(diff.localSummary.photosCount).toBe(1)
    expect(diff.liteDropsLocalPhotos).toBe(true)
  })

  it('roundtrips macOS .sealpack export, inspect, decode, and overwrite diff while rejecting unknown sourcePlatform', async () => {
    const incomingSnap = makeRichSnapshot({ withPhotos: true, pinEnabled: true })
    const localSnap = createEmptySnapshot()
    const media = makeSampleMedia()

    const fullMacZip = await exportSealpack(incomingSnap, media, {
      mode: 'full',
      password: 'MacBook-Vault-Pass!2026',
      sourcePlatform: 'macos',
      sourceDeviceName: 'MacBook-Pro'
    })

    const inspectedFull = await inspectSealpack(fullMacZip)
    expect(inspectedFull.requiresPassword).toBe(true)
    expect(inspectedFull.manifest.sourcePlatform).toBe('macos')
    expect(inspectedFull.manifest.sourceDeviceName).toBe('MacBook-Pro')
    expect(inspectedFull.manifest.summary.photosCount).toBe(3)

    const decodedFull = await decodeSealpack(fullMacZip, 'MacBook-Vault-Pass!2026')
    expect(decodedFull.manifest.sourcePlatform).toBe('macos')
    expect(decodedFull.snapshot).toEqual(incomingSnap)
    expect(Array.from(decodedFull.mediaMap['photo-sh-1'].bytes)).toEqual(
      Array.from(media['photo-sh-1'].bytes)
    )

    const diffFromMac = computeOverwriteDiff(localSnap, decodedFull.snapshot, decodedFull.manifest)
    expect(diffFromMac.sourcePlatform).toBe('macos')
    expect(diffFromMac.sourceDeviceName).toBe('MacBook-Pro')
    expect(diffFromMac.pinStatusChange).toBe('will_enable')
    expect(diffFromMac.incomingSummary.visits).toBe(3)
    expect(diffFromMac.incomingSummary.photosCount).toBe(3)

    // Lite unencrypted macOS archive also roundtrips cleanly
    const liteMacZip = await exportSealpack(makeRichSnapshot({ withPhotos: false }), {}, {
      mode: 'lite',
      sourcePlatform: 'macos',
      sourceDeviceName: 'Mac-mini'
    })
    const inspectedLite = await inspectSealpack(liteMacZip)
    expect(inspectedLite.manifest.sourcePlatform).toBe('macos')
    expect(inspectedLite.manifest.mode).toBe('lite')
    const decodedLite = await decodeSealpack(liteMacZip)
    expect(decodedLite.manifest.sourcePlatform).toBe('macos')

    // Unknown sourcePlatform in manifest.json must still be rejected with INVALID_MANIFEST
    const tamperedFiles = unzipSync(liteMacZip)
    const badManifest = JSON.parse(new TextDecoder().decode(tamperedFiles['manifest.json']))
    badManifest.sourcePlatform = 'unknown-os'
    tamperedFiles['manifest.json'] = new TextEncoder().encode(JSON.stringify(badManifest))
    const badPlatformZip = zipSync(tamperedFiles)
    await expect(inspectSealpack(badPlatformZip)).rejects.toMatchObject({
      code: 'INVALID_MANIFEST'
    })
  })
})

describe('Parallel Footprints .pfcard & Multi-Part Animated QR Codec', () => {
  it('computes standard CRC-16/CCITT-FALSE check vector', () => {
    expect(crc16Ccitt('123456789')).toBe('29B1')
    expect(crc16Ccitt('AtlasSeal')).toMatch(/^[0-9A-F]{4}$/)
  })

  it('roundtrips .pfcard JSON file bytes and ASEAL-PF1 compressed text tokens', () => {
    const card = makeSamplePfCard('pf-test-1', 'StarVoyager', 12)

    const fileBytes = encodePfCardToJsonBytes(card)
    expect(decodePfCardFromJsonBytes(fileBytes)).toEqual(card)

    const token = encodePfCardToText(card)
    expect(token.startsWith(PFCARD_TEXT_PREFIX)).toBe(true)
    expect(decodePfCardFromText(token)).toEqual(card)

    expect(() => decodePfCardFromText('WRONG-PREFIX:abc')).toThrow(PfCardCodecError)
    expect(() => decodePfCardFromText(`${PFCARD_TEXT_PREFIX}!!!invalid!!!`)).toThrow(PfCardCodecError)
    expect(() => decodePfCardFromJsonBytes(new TextEncoder().encode('{"formatVersion":99}'))).toThrow(
      PfCardCodecError
    )
  })

  it('immediately aborts ASEAL-PF1 zlib decompression bombs exceeding MAX_PFCARD_JSON_BYTES', () => {
    const oversizedUncompressed = new Uint8Array(17 * 1024 * 1024)
    const compressedBomb = zlibSync(oversizedUncompressed, { level: 1 })
    expect(compressedBomb.byteLength).toBeLessThan(64_000)

    const bombToken = `${PFCARD_TEXT_PREFIX}${bytesToBase64Url(compressedBomb)}`
    expect(() => decodePfCardFromText(bombToken)).toThrow(PfCardCodecError)
    try {
      decodePfCardFromText(bombToken)
    } catch (err) {
      expect(err).toBeInstanceOf(PfCardCodecError)
      expect((err as PfCardCodecError).code).toBe('INVALID_PFCARD_TOKEN')
    }
  })

  it('reassembles out-of-order, duplicated, ignored, and CRC16-corrupted QR frames cleanly and switches sessions on new sid', () => {
    const cardA = makeSamplePfCard('pf-qr-alpha', 'AlphaTraveler', 18)
    const frames = encodePfCardToQrFrames(cardA, 64)
    expect(frames.length).toBeGreaterThanOrEqual(4)

    for (let i = 0; i < frames.length; i += 1) {
      const parts = frames[i].split('|')
      expect(parts).toHaveLength(5)
      expect(parts[0]).toBe(PFCARD_QR_PREFIX)
      expect(parts[1]).toMatch(/^[0-9A-F]{6}$/)
      expect(parts[2]).toBe(`${i + 1}/${frames.length}`)
      expect(parts[3]).toMatch(/^[0-9A-F]{4}$/)
      expect(parts[4].length).toBeLessThanOrEqual(64)
    }

    const assembler = new QrFrameAssembler()

    // Non-PF1 QR code is ignored without error
    const ignoredRes = assembler.ingest('https://example.com/unrelated')
    expect(ignoredRes.status).toBe('ignored')
    expect(ignoredRes.receivedCount).toBe(0)

    // Deterministic shuffle (out-of-order: odd indices then even indices reversed)
    const shuffled: string[] = [
      ...frames.filter((_, idx) => idx % 2 === 1),
      ...frames.filter((_, idx) => idx % 2 === 0).reverse()
    ]

    // Ingest first half
    const mid = Math.floor(shuffled.length / 2)
    for (let i = 0; i < mid; i += 1) {
      const res = assembler.ingest(shuffled[i])
      expect(res.status).toBe('accepted')
      expect(res.complete).toBe(false)
    }

    // Re-ingest a duplicate frame -> status 'duplicate', receivedCount unchanged
    const dupRes = assembler.ingest(shuffled[0])
    expect(dupRes.status).toBe('duplicate')
    expect(dupRes.receivedCount).toBe(mid)

    // Ingest CRC16-corrupted frames (corrupted payload char, corrupted index, corrupted sid)
    const targetFrame = shuffled[mid]
    const parts = targetFrame.split('|')
    const flippedChunk =
      (parts[4][0] === 'A' ? 'B' : 'A') + parts[4].slice(1)
    const corruptPayloadFrame = [parts[0], parts[1], parts[2], parts[3], flippedChunk].join('|')
    const corruptSidFrame = [parts[0], '000000', parts[2], parts[3], parts[4]].join('|')
    const corruptCrcFrame = [parts[0], parts[1], parts[2], 'FFFF', parts[4]].join('|')

    for (const badFrame of [corruptPayloadFrame, corruptSidFrame, corruptCrcFrame]) {
      const badRes = assembler.ingest(badFrame)
      expect(badRes.status).toBe('corrupt')
      // Active session must remain intact!
      expect(badRes.receivedCount).toBe(mid)
      expect(badRes.complete).toBe(false)
    }

    // Feed remaining valid frames -> completes and returns exact cardA
    let finalRes = assembler.ingest(shuffled[mid])
    for (let i = mid + 1; i < shuffled.length; i += 1) {
      finalRes = assembler.ingest(shuffled[i])
    }
    expect(finalRes.status).toBe('accepted')
    expect(finalRes.complete).toBe(true)
    expect(finalRes.receivedCount).toBe(frames.length)
    expect(finalRes.totalCount).toBe(frames.length)
    expect(finalRes.receivedMask.every(Boolean)).toBe(true)
    expect(finalRes.card).toEqual(cardA)

    // Starting a brand-new session (new sid) resets cleanly and assembles cardB
    const cardB = makeSamplePfCard('pf-qr-beta', 'BetaTraveler', 5)
    const framesB = encodePfCardToQrFrames(cardB, 80)
    let resB = assembler.ingest(framesB[0])
    expect(resB.status).toBe('accepted')
    expect(resB.receivedCount).toBe(1)
    expect(resB.totalCount).toBe(framesB.length)
    for (let i = 1; i < framesB.length; i += 1) {
      resB = assembler.ingest(framesB[i])
    }
    expect(resB.complete).toBe(true)
    expect(resB.card).toEqual(cardB)

    // Explicit reset clears session state
    assembler.reset()
    expect(assembler.getState().sessionId).toBeNull()
    expect(assembler.getState().receivedCount).toBe(0)
    expect(assembler.getState().complete).toBe(false)

    // Single-frame card completes in one scan
    const tinyCard = makeSamplePfCard('pf-tiny', 'Tiny', 1)
    const singleFrames = encodePfCardToQrFrames(tinyCard, 1000)
    expect(singleFrames).toHaveLength(1)
    const tinyRes = assembler.ingest(singleFrames[0])
    expect(tinyRes.status).toBe('accepted')
    expect(tinyRes.complete).toBe(true)
    expect(tinyRes.percent).toBe(100)
    expect(tinyRes.card).toEqual(tinyCard)
  })
})

describe('LAN Same-Wi-Fi QR Direct Transfer Protocol', () => {
  it('builds and parses valid RFC1918 & localhost LAN QR URIs', () => {
    const token = generateLanSyncToken()
    expect(token).toHaveLength(LAN_SYNC_TOKEN_HEX_LENGTH)
    expect(token).toMatch(/^[0-9a-f]{64}$/)

    const validHosts = [
      '10.0.0.1',
      '10.255.255.254',
      '172.16.0.5',
      '172.31.255.254',
      '192.168.1.42',
      '192.168.0.100',
      '127.0.0.1',
      'localhost'
    ]

    for (const host of validHosts) {
      expect(isPrivateLanHost(host)).toBe(true)
      const uri = buildLanSyncQrUri({
        host,
        port: 48123,
        token,
        direction: 'pull',
        deviceName: '星篆 Desktop (Win11)'
      })
      expect(uri.startsWith(`atlasseal-lan://${host}:48123?token=${token}&dir=pull&name=`)).toBe(
        true
      )

      const parsed = parseLanSyncQrUri(uri)
      expect(parsed).toEqual({
        host,
        port: 48123,
        token,
        direction: 'pull',
        deviceName: '星篆 Desktop (Win11)',
        httpBaseUrl: `http://${host}:48123`
      })
    }

    const session = createLanSyncSessionInfo({
      host: '192.168.31.9',
      port: 39000,
      direction: 'push',
      deviceName: 'Studio Desktop'
    })
    expect(session.direction).toBe('push')
    expect(parseLanSyncQrUri(session.qrUri).token).toBe(session.token)
  })

  it('rejects public IPs, domains, spoofed userinfo, invalid ports, invalid tokens, and invalid directions', () => {
    const token = 'a'.repeat(64)

    const forbiddenHosts = [
      '8.8.8.8',
      '1.1.1.1',
      '172.15.255.255',
      '172.32.0.1',
      '192.167.1.1',
      '192.169.1.1',
      '100.64.0.1',
      '169.254.1.1',
      '0.0.0.0',
      'example.com',
      '192.168.1.1.evil.com',
      '192.168.01.1',
      '256.168.1.1'
    ]

    for (const host of forbiddenHosts) {
      expect(isPrivateLanHost(host)).toBe(false)
      expect(() =>
        parseLanSyncQrUri(`atlasseal-lan://${host}:8080?token=${token}&dir=pull`)
      ).toThrow(LanSyncProtocolError)
    }

    const badUris = [
      '',
      `http://192.168.1.5:8080?token=${token}&dir=pull`,
      `https://192.168.1.5:8080?token=${token}&dir=pull`,
      `atlasseal-lan://192.168.1.5@8.8.8.8:8080?token=${token}&dir=pull`,
      `atlasseal-lan://192.168.1.5:0?token=${token}&dir=pull`,
      `atlasseal-lan://192.168.1.5:65536?token=${token}&dir=pull`,
      `atlasseal-lan://192.168.1.5:08080?token=${token}&dir=pull`,
      `atlasseal-lan://192.168.1.5:8080/extra?token=${token}&dir=pull`,
      `atlasseal-lan://192.168.1.5:8080?token=short&dir=pull`,
      `atlasseal-lan://192.168.1.5:8080?token=${'z'.repeat(64)}&dir=pull`,
      `atlasseal-lan://192.168.1.5:8080?token=${token}&dir=upload`,
      `atlasseal-lan://192.168.1.5:8080?token=${token}&dir=pull#frag`
    ]

    for (const uri of badUris) {
      expect(() => parseLanSyncQrUri(uri)).toThrow(LanSyncProtocolError)
    }
  })
})

function makeOp(seq: number, actorId = 'dev-a', ledgerId = 'ledger-1'): SyncOperation {
  return {
    operationId: `op-${actorId}-${seq}`,
    ledgerId,
    actorId,
    seq,
    createdAt: '2026-12-20T00:00:00.000Z',
    opType: 'UPSERT_RECORD',
    entityId: `rec-${seq}`,
    payload: { seq }
  }
}

describe('@atlas-seal/sync E2EE SyncCoordinator invariants', () => {
  it('replays download after incomplete bytes or failed merge without losing ops', async () => {
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16))
    const key = await deriveSyncKey('passphrase-strong-123', salt)
    const store = new InMemorySyncStateStore()
    const transport = new FolderSyncTransport({ rootDir: makeTempDir(), ledgerId: 'ledger-1' })

    const remoteOp = makeOp(1, 'dev-remote')
    const packet = await encryptOperationBatch(key, 'ledger-1', 1, [remoteOp])
    await transport.uploadObjects([packet])

    const coordinator = new SyncCoordinator({
      ledgerId: 'ledger-1',
      key,
      writeMode: 'peer',
      store
    })
    coordinator.registerTransport(transport)
    const scopeKey = await coordinator.computeDeliveryScopeKey(transport)

    vi.spyOn(transport, 'downloadObjects').mockResolvedValueOnce([])
    await expect(coordinator.syncNow()).rejects.toThrow('INCOMPLETE_SYNC_DOWNLOAD')
    expect(store.getRemoteCursor(scopeKey)).toBeNull()
    expect(store.getSeenObjectNames(scopeKey).size).toBe(0)

    const mergeSpy = vi.spyOn(store, 'mergeRemoteOperations').mockImplementationOnce(() => {
      throw new Error('SIMULATED_MERGE_FAILURE')
    })
    await expect(coordinator.syncNow()).rejects.toThrow('SIMULATED_MERGE_FAILURE')
    expect(store.getRemoteCursor(scopeKey)).toBeNull()
    expect(store.getSeenObjectNames(scopeKey).size).toBe(0)

    const [summary] = await coordinator.syncNow()
    expect(mergeSpy).toHaveBeenCalledTimes(2)
    expect(summary.mergedOps).toBe(1)
    expect(store.listLocalOperations('ledger-1')).toHaveLength(1)
    expect(store.getRemoteCursor(scopeKey)).toBe(packet.objectName)
  })

  it('never marks outbox delivered on missing or mismatched upload receipt and halts in read-only mode', async () => {
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16))
    const key = await deriveSyncKey('passphrase-strong-123', salt)
    const store = new InMemorySyncStateStore()
    const transport = new MemorySyncTransport('mem', 'memory://vault-a')
    store.appendLocalOperation(makeOp(1))

    const coordinator = new SyncCoordinator({
      ledgerId: 'ledger-1',
      key,
      writeMode: 'peer',
      store
    })
    coordinator.registerTransport(transport)

    vi.spyOn(transport, 'uploadObjects')
      .mockResolvedValueOnce([])
      .mockImplementationOnce(async ([pkt]) => [
        { objectName: pkt.objectName, packetSha256: '0'.repeat(64), alreadyExisted: false }
      ])

    await expect(coordinator.syncNow()).rejects.toThrow('MISSING_UPLOAD_RECEIPT')
    await expect(coordinator.syncNow()).rejects.toThrow('INVALID_UPLOAD_RECEIPT')

    const [okSummary] = await coordinator.syncNow()
    expect(okSummary.uploadedOps).toBe(1)

    const lockedCoordinator = new SyncCoordinator({
      ledgerId: 'ledger-1',
      key,
      writeMode: 'peer',
      store,
      isReadOnlyLocked: () => true
    })
    lockedCoordinator.registerTransport(new MemorySyncTransport())
    await expect(lockedCoordinator.syncNow()).rejects.toThrow('SYNC_HALTED_READONLY')
  })

  it('hardens deriveSyncKey random salt / bounds and blocks path traversal in FolderSyncTransport.uploadObjects & downloadObjects', async () => {
    // Reject short salts (< 16 bytes)
    await expect(deriveSyncKey('strong-pass', new Uint8Array(8))).rejects.toThrow(
      'INVALID_SYNC_SALT'
    )

    // Omitting salt generates a fresh random 16-byte salt per call (non-deterministic key)
    const randomKeyA = await deriveSyncKey('same-passphrase')
    const randomKeyB = await deriveSyncKey('same-passphrase')
    const pktA = await encryptOperationBatch(randomKeyA, 'ledger-1', 1, [makeOp(1)])
    const store = new InMemorySyncStateStore()
    const coordB = new SyncCoordinator({
      ledgerId: 'ledger-1',
      key: randomKeyB,
      writeMode: 'companion',
      store
    })
    const memTransport = new MemorySyncTransport('mem-rand', 'memory://rand')
    await memTransport.uploadObjects([pktA])
    coordB.registerTransport(memTransport)
    await expect(coordB.syncNow()).rejects.toThrow()

    // FolderSyncTransport strictly rejects path traversal, separators, and NUL in uploadObjects & downloadObjects
    const folderTransport = new FolderSyncTransport({
      rootDir: makeTempDir(),
      ledgerId: 'ledger-sec'
    })
    const unsafeNames = [
      '../escape.enc.json',
      'sub/nested.enc.json',
      'sub\\nested.enc.json',
      'bad\0name.enc.json',
      '..',
      ''
    ]
    for (const badName of unsafeNames) {
      await expect(folderTransport.downloadObjects([badName])).rejects.toThrow(
        'INVALID_OBJECT_NAME'
      )
      await expect(
        folderTransport.uploadObjects([{ ...pktA, objectName: badName }])
      ).rejects.toThrow('INVALID_OBJECT_NAME')
    }
  })
})
