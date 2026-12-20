import { describe, expect, it } from 'vitest'
import {
  PRIVACY_CANARY_DIGITS,
  PRIVACY_MASK_TEXT,
  buildParallelFootprintCard,
  clearAllTracksAndVisitsFromSnapshot,
  clearAllTracksFromSnapshot,
  compareParallelFootprints,
  computeArchiveSummary,
  computeTravelStats,
  containsPrivacyCanary,
  createDemoTravelerSnapshot,
  createEmptySnapshot,
  derivePassportData,
  discoverTrips,
  evaluateMustVisit,
  isValidAtlasSealSnapshot,
  maskSensitiveText,
  parseAndValidateMrz,
  parseExifFromArrayBuffer,
  parseFootprintCsv,
  parseGpx,
  redactSnapshotForDisplay,
  removeTracksFromSnapshot,
  removeVisitsFromSnapshot
} from '../index'

/** Builds a real minimal valid JPEG with APP1 EXIF TIFF (Little-Endian or Big-Endian) for testing. */
function buildSyntheticExifJpeg(opts: {
  littleEndian: boolean
  latDeg: number
  latMin: number
  latSec: number
  latRef: 'N' | 'S'
  lngDeg: number
  lngMin: number
  lngSec: number
  lngRef: 'E' | 'W'
  altM: number
  dateTimeOriginal: string
}): Uint8Array {
  const le = opts.littleEndian
  const tiff = new Uint8Array(512)
  const v = new DataView(tiff.buffer)

  // TIFF header
  v.setUint16(0, le ? 0x4949 : 0x4d4d, false)
  v.setUint16(2, 0x002a, le)
  v.setUint32(4, 8, le) // IFD0 starts at 8

  // IFD0: 2 entries (ExifIFDPointer 0x8769, GPSInfoIFDPointer 0x8825)
  v.setUint16(8, 2, le)
  const exifIfdOffset = 40
  const gpsIfdOffset = 80

  // Entry 0: ExifIFD
  v.setUint16(10, 0x8769, le)
  v.setUint16(12, 4, le) // LONG
  v.setUint32(14, 1, le)
  v.setUint32(18, exifIfdOffset, le)

  // Entry 1: GPSInfoIFD
  v.setUint16(22, 0x8825, le)
  v.setUint16(24, 4, le)
  v.setUint32(26, 1, le)
  v.setUint32(30, gpsIfdOffset, le)
  v.setUint32(34, 0, le) // next IFD

  // ExifIFD at 40: 1 entry DateTimeOriginal (0x9003) -> string at 200
  const dtOffset = 200
  v.setUint16(exifIfdOffset, 1, le)
  v.setUint16(exifIfdOffset + 2, 0x9003, le)
  v.setUint16(exifIfdOffset + 4, 2, le) // ASCII
  v.setUint32(exifIfdOffset + 6, opts.dateTimeOriginal.length + 1, le)
  v.setUint32(exifIfdOffset + 10, dtOffset, le)
  for (let i = 0; i < opts.dateTimeOriginal.length; i += 1) {
    tiff[dtOffset + i] = opts.dateTimeOriginal.charCodeAt(i)
  }

  // GPS IFD at 80: 6 entries (LatRef, Lat, LngRef, Lng, AltRef, Alt)
  v.setUint16(gpsIfdOffset, 6, le)
  const writeGpsEntry = (idx: number, tag: number, type: number, count: number, valOrOffset: number) => {
    const p = gpsIfdOffset + 2 + idx * 12
    v.setUint16(p, tag, le)
    v.setUint16(p + 2, type, le)
    v.setUint32(p + 4, count, le)
    v.setUint32(p + 8, valOrOffset, le)
  }
  const writeRational = (pos: number, num: number, den: number) => {
    v.setUint32(pos, num, le)
    v.setUint32(pos + 4, den, le)
  }

  const latDataOffset = 240
  const lngDataOffset = 280
  const altDataOffset = 320

  // LatRef inline ASCII
  writeGpsEntry(0, 0x0001, 2, 2, 0)
  tiff[gpsIfdOffset + 2 + 0 * 12 + 8] = opts.latRef.charCodeAt(0)

  // Lat 3 rationals
  writeGpsEntry(1, 0x0002, 5, 3, latDataOffset)
  writeRational(latDataOffset, opts.latDeg, 1)
  writeRational(latDataOffset + 8, opts.latMin, 1)
  writeRational(latDataOffset + 16, Math.round(opts.latSec * 100), 100)

  // LngRef inline ASCII
  writeGpsEntry(2, 0x0003, 2, 2, 0)
  tiff[gpsIfdOffset + 2 + 2 * 12 + 8] = opts.lngRef.charCodeAt(0)

  // Lng 3 rationals
  writeGpsEntry(3, 0x0004, 5, 3, lngDataOffset)
  writeRational(lngDataOffset, opts.lngDeg, 1)
  writeRational(lngDataOffset + 8, opts.lngMin, 1)
  writeRational(lngDataOffset + 16, Math.round(opts.lngSec * 100), 100)

  // AltRef = 0 (above sea level)
  writeGpsEntry(4, 0x0005, 1, 1, 0)
  // Alt 1 rational
  writeGpsEntry(5, 0x0006, 5, 1, altDataOffset)
  writeRational(altDataOffset, Math.round(opts.altM * 10), 10)

  // Wrap in JPEG SOI + APP1 ("Exif\0\0" + tiff) + EOI
  const app1PayloadLen = 2 + 6 + tiff.length
  const jpeg = new Uint8Array(2 + 2 + app1PayloadLen + 2)
  const jv = new DataView(jpeg.buffer)
  jv.setUint16(0, 0xffd8, false) // SOI
  jv.setUint16(2, 0xffe1, false) // APP1
  jv.setUint16(4, app1PayloadLen, false)
  jpeg[6] = 0x45 // E
  jpeg[7] = 0x78 // x
  jpeg[8] = 0x69 // i
  jpeg[9] = 0x66 // f
  jpeg[10] = 0
  jpeg[11] = 0
  jpeg.set(tiff, 12)
  jv.setUint16(jpeg.length - 2, 0xffd9, false) // EOI
  return jpeg
}

describe('Intake engine: pure TS EXIF, GPX drift filter, CSV & trip discovery', () => {
  it('parses both Little-Endian and Big-Endian JPEG EXIF GPS & DateTimeOriginal', () => {
    const leJpeg = buildSyntheticExifJpeg({
      littleEndian: true,
      latDeg: 35,
      latMin: 0,
      latSec: 42,
      latRef: 'N',
      lngDeg: 135,
      lngMin: 46,
      lngSec: 5,
      lngRef: 'E',
      altM: 128.5,
      dateTimeOriginal: '2025:03:29 16:20:00'
    })
    const resLe = parseExifFromArrayBuffer(leJpeg)
    expect(resLe.hasGps).toBe(true)
    expect(resLe.lat).toBeCloseTo(35.011667, 4)
    expect(resLe.lng).toBeCloseTo(135.768056, 4)
    expect(resLe.altitudeM).toBeCloseTo(128.5, 1)
    expect(resLe.takenAt).toBe('2025-03-29T16:20:00Z')

    const beJpeg = buildSyntheticExifJpeg({
      littleEndian: false,
      latDeg: 45,
      latMin: 1,
      latSec: 52,
      latRef: 'S',
      lngDeg: 122,
      lngMin: 25,
      lngSec: 10,
      lngRef: 'W',
      altM: 310,
      dateTimeOriginal: '2025:12:06 11:00:00'
    })
    const resBe = parseExifFromArrayBuffer(beJpeg)
    expect(resBe.hasGps).toBe(true)
    expect(resBe.lat).toBeLessThan(-45)
    expect(resBe.lng).toBeLessThan(-122)

    // Corrupted / non-JPEG bytes must fail gracefully
    expect(parseExifFromArrayBuffer(new Uint8Array([1, 2, 3, 4])).hasGps).toBe(false)
  })

  it('parses GPX tracks, strips impossible GPS drift spikes, and clusters stays', () => {
    const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1">
  <trk><name>Kyoto Walk</name><trkseg>
    <trkpt lat="34.9949" lon="135.7850"><ele>120</ele><time>2025-03-29T10:00:00Z</time></trkpt>
    <trkpt lat="34.9970" lon="135.7820"><ele>110</ele><time>2025-03-29T10:15:00Z</time></trkpt>
    <trkpt lat="51.5074" lon="-0.1278"><ele>10</ele><time>2025-03-29T10:16:00Z</time></trkpt>
    <trkpt lat="35.0010" lon="135.7790"><ele>90</ele><time>2025-03-29T10:30:00Z</time></trkpt>
  </trkseg></trk>
</gpx>`

    const res = parseGpx(gpx)
    expect(res.name).toBe('Kyoto Walk')
    expect(res.droppedDriftPoints).toBe(1) // London teleport dropped!
    expect(res.points).toHaveLength(3)
    expect(res.clusteredVisits).toHaveLength(1)
    expect(res.clusteredVisits[0].countryCode).toBe('JP')
    expect(res.clusteredVisits[0].cityId).toBe('jp-kyoto')
  })

  it('parses footprint CSV and discovers multi-day trips > 80km from home', () => {
    const csv = `lat,lng,date,city,notes
31.2400,121.4905,2026-01-01,上海,Home nearby
35.0116,135.7681,2026-04-01,京都,"Cherry, blossoms"
34.6937,135.5023,2026-04-03,大阪,Food tour
bad,row,2026-04-04,Oops,Invalid
48.8566,2.3522,2026-07-02,巴黎,Summer trip`

    const parsed = parseFootprintCsv(csv)
    expect(parsed.skippedRows).toBe(1)
    expect(parsed.visits).toHaveLength(4)

    const trips = discoverTrips(parsed.visits, { lat: 31.2304, lng: 121.4737 })
    expect(trips).toHaveLength(2) // Home nearby excluded; Kyoto+Osaka grouped; Paris separate
    expect(trips[0].visitIds).toHaveLength(2)
    expect(trips[1].countryCodes).toEqual(['FR'])
  })

  it('rejects GPX and CSV inputs exceeding MAX_INTAKE_TEXT_BYTES (25 MiB) before parsing', () => {
    const overLimitAscii = 'a'.repeat(25 * 1024 * 1024 + 1)
    expect(() => parseGpx(overLimitAscii)).toThrow('INTAKE_PAYLOAD_TOO_LARGE')
    expect(() => parseFootprintCsv(overLimitAscii)).toThrow('INTAKE_PAYLOAD_TOO_LARGE')

    // Multi-byte UTF-8 string (< 25M chars, > 25 MiB UTF-8 bytes)
    const overLimitUtf8 = '京'.repeat(Math.ceil((25 * 1024 * 1024) / 3) + 1)
    expect(() => parseGpx(overLimitUtf8)).toThrow('INTAKE_PAYLOAD_TOO_LARGE')
    expect(() => parseFootprintCsv(overLimitUtf8)).toThrow('INTAKE_PAYLOAD_TOO_LARGE')
  })
})

describe('Global Privacy Mode canary (8362517) redaction audit', () => {
  it('masks ALL free-text & PII fields so canary 8362517 NEVER leaks anywhere in redacted snapshot', () => {
    const c = PRIVACY_CANARY_DIGITS
    const snap = createEmptySnapshot({
      displayName: `Traveler ${c}`,
      motto: `Motto ${c}`,
      homeCity: `City ${c}`,
      passportArchiveNo: `AS-${c}`,
      privacyMode: true
    })
    snap.privacyZones.push({
      id: 'pz-1',
      label: `Home ${c}`,
      kind: 'home',
      lat: 31.23,
      lng: 121.47,
      radiusKm: 2,
      createdAt: '2026-01-01T00:00:00Z'
    })
    snap.visits.push({
      id: 'v-1',
      countryCode: 'JP',
      cityName: `City ${c}`,
      placeName: `Spot ${c}`,
      portOfEntry: `Port ${c}`,
      notes: `Visit note ${c}`,
      lat: 35.01,
      lng: 135.77,
      arrivedAt: '2026-01-02',
      source: 'manual',
      photoIds: []
    })
    snap.trips.push({
      id: 'tr-1',
      title: `Trip ${c}`,
      startedAt: '2026-01-02',
      endedAt: '2026-01-05',
      countryCodes: ['JP'],
      cityIds: [],
      visitIds: ['v-1'],
      trackIds: [],
      distanceKm: 1200,
      notes: `Trip note ${c}`,
      postcardMessage: `Postcard ${c}`,
      autoDiscovered: false
    })
    snap.passport.customStamps.push({
      id: 'cs-1',
      title: `Stamp ${c}`,
      subtitle: `Sub ${c}`,
      locationLabel: `Loc ${c}`,
      date: '2026-01-02',
      shape: 'round',
      colorHex: '#C83E2B',
      iconKey: 'star',
      createdAt: '2026-01-02T00:00:00Z'
    })
    snap.visaVault.records.push({
      id: 'visa-1',
      countryCode: 'US',
      cardStyle: 'us',
      title: `Visa ${c}`,
      category: 'tourist',
      entryType: 'multiple',
      issueDate: '2025-01-01',
      expiryDate: '2035-01-01',
      isSchengen: false,
      entriesUsed: 1,
      stays: [{ id: 'st-1', entryDate: '2025-02-01', exitDate: '2025-02-10', port: `SFO ${c}` }],
      attachment: {
        mediaId: 'visa-doc-test-1',
        fileName: `Holder_${c}_US_Visa.pdf`,
        mimeType: 'application/pdf',
        sizeBytes: 128_000,
        uploadedAt: '2025-01-02T00:00:00Z'
      },
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z',
      sensitive: {
        visaNumber: `V${c}`,
        passportNumber: `P${c}`,
        controlNumber: `C${c}`,
        holderName: `HOLDER ${c}`,
        issuingPost: `EMBASSY ${c}`,
        mrzLine1: `V<USA${c}`,
        mrzLine2: `${c}CHN`,
        notes: `Visa note ${c}`
      }
    })
    snap.mustVisit.customSpots.push({
      id: 'cs-spot-1',
      nameZh: `秘境 ${c}`,
      nameEn: `Hidden ${c}`,
      regionZh: `地区 ${c}`,
      regionEn: `Region ${c}`,
      countryCode: 'JP',
      lat: 35.01,
      lng: 135.77,
      radiusKm: 25,
      category: 'heritage',
      descriptionZh: `简介 ${c}`,
      descriptionEn: `Desc ${c}`,
      bestSeasonZh: `秋季 ${c}`,
      bestSeasonEn: `Autumn ${c}`,
      createdAt: '2026-01-01T00:00:00Z'
    })
    snap.friends.push({
      id: 'fr-1',
      alias: `Friend ${c}`,
      note: `Friend note ${c}`,
      accentColor: '#E5B95C',
      importedAt: '2026-01-01T00:00:00Z',
      card: {
        formatVersion: 1,
        cardId: 'card-1',
        alias: `FriendCard ${c}`,
        generatedAt: '2026-01-01T00:00:00Z',
        rangeDays: null,
        dailyCells: [],
        hourlyCells: [],
        privacyAudit: {
          totalSourcePoints: 0,
          excludedPrivacyZonePoints: 0,
          dailyCellCount: 0,
          hourlyCellCount: 0,
          excludedZoneCount: 0,
          exclusionRadiusKm: 2,
          strippedPlaceNames: true,
          strippedExactCoordinates: true,
          strippedPhotos: true
        }
      }
    })
    snap.mustVisit.checkins['cn-001'] = {
      spotId: 'cn-001',
      visitedAt: '2026-01-01',
      note: `Checkin ${c}`,
      photoIds: [],
      manual: true
    }
    snap.mediaMeta['m-1'] = {
      id: 'm-1',
      sha256: 'abc',
      mimeType: 'image/webp',
      byteLength: 100,
      width: 100,
      height: 100,
      createdAt: '2026-01-01T00:00:00Z',
      caption: `Caption ${c}`
    }

    expect(containsPrivacyCanary(snap)).toBe(true)
    const redacted = redactSnapshotForDisplay(snap)
    expect(redacted.profile.passportArchiveNo).toBe(PRIVACY_MASK_TEXT)
    expect(redacted.visaVault.records[0].attachment?.fileName).toBe(PRIVACY_MASK_TEXT)
    expect(containsPrivacyCanary(redacted)).toBe(false)
    expect(maskSensitiveText(`Secret ${c}`, true)).not.toContain(c)
  })

  it('redacts custom user-typed cityName (without cityId) in Privacy Mode while keeping standard catalog cities unless canary-matched', () => {
    const snap = createEmptySnapshot({ privacyMode: true })
    snap.visits = [
      {
        id: 'v-custom',
        countryCode: 'JP',
        cityName: 'Secret Private Cabin Town',
        lat: 35.1,
        lng: 135.8,
        arrivedAt: '2026-03-01',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'v-catalog',
        countryCode: 'JP',
        cityId: 'jp-kyoto',
        cityName: '京都',
        lat: 35.0116,
        lng: 135.7681,
        arrivedAt: '2026-03-02',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'v-catalog-canary',
        countryCode: 'JP',
        cityId: 'jp-tokyo',
        cityName: `Tokyo ${PRIVACY_CANARY_DIGITS}`,
        lat: 35.6762,
        lng: 139.6503,
        arrivedAt: '2026-03-03',
        source: 'manual',
        photoIds: []
      }
    ]

    const redacted = redactSnapshotForDisplay(snap)
    expect(redacted.visits[0].cityName).toBe(PRIVACY_MASK_TEXT)
    expect(redacted.visits[1].cityName).toBe('京都')
    expect(redacted.visits[2].cityName).toBe(PRIVACY_MASK_TEXT)
    expect(containsPrivacyCanary(redacted)).toBe(false)
  })
})

describe('Demo traveler archive, schema validation & stats engine', () => {
  it('generates a rich valid demo archive meeting all milestone targets', () => {
    const demo = createDemoTravelerSnapshot()
    expect(isValidAtlasSealSnapshot(demo)).toBe(true)

    const passport = derivePassportData(demo)
    expect(passport.countryStamps.length).toBeGreaterThanOrEqual(10) // 9 foreign + HK/MO
    expect(passport.litProvinceCount).toBeGreaterThanOrEqual(22)
    expect(passport.cityStamps.length).toBeGreaterThanOrEqual(35)

    // Verify all sample visas with MRZ parse cleanly
    expect(demo.visaVault.records).toHaveLength(5)
    for (const visa of demo.visaVault.records) {
      if (visa.sensitive?.mrzLine1 && visa.sensitive?.mrzLine2) {
        const parsed = parseAndValidateMrz(`${visa.sensitive.mrzLine1}\n${visa.sensitive.mrzLine2}`)
        expect(parsed.valid, `Demo MRZ invalid for ${visa.id}`).toBe(true)
      }
    }

    // Verify Must-Visit lit count >= 40
    const mv = evaluateMustVisit(demo)
    expect(mv.totalLitCount).toBeGreaterThanOrEqual(40)

    // Verify 2 Parallel Footprint friends produce real brushed-past & same-day overlaps
    expect(demo.friends).toHaveLength(2)
    const myCard = buildParallelFootprintCard(demo, {
      alias: demo.profile.displayName,
      nowIso: '2026-12-20T10:00:00Z'
    })
    const cmp1 = compareParallelFootprints(myCard, demo.friends[0].card)
    expect(cmp1.brushedPast.length).toBeGreaterThanOrEqual(1)
    expect(cmp1.sameDayCity.length).toBeGreaterThanOrEqual(1)
    expect(cmp1.crossTimeSamePlace.length).toBeGreaterThanOrEqual(1)

    const stats = computeTravelStats(demo)
    expect(stats.worldCountriesTotal).toBe(243)
    expect(stats.chinaPrefecturesTotal).toBe(361)
    expect(stats.totalDistanceKm).toBeGreaterThan(20_000)
    expect(stats.virtualRoutes).toHaveLength(4)
    expect(stats.medals).toHaveLength(23)
    expect(stats.hourlyDistribution).toHaveLength(24)

    const summary = computeArchiveSummary(demo)
    expect(summary.visas).toBe(5)
    expect(summary.friends).toBe(2)
    expect(summary.mustVisitLit).toBe(mv.totalLitCount)

    // Schema validator rejects broken schema versions
    expect(isValidAtlasSealSnapshot({ ...demo, schemaVersion: 99 })).toBe(false)
    expect(isValidAtlasSealSnapshot(null)).toBe(false)
  })

  it('validates KR/EU nationalities, passportArchiveNo, and VisaAttachmentMeta cleanly in schema', () => {
    const krSnap = createEmptySnapshot({ passportNationality: 'KR', passportArchiveNo: 'AS-202601' })
    const euSnap = createEmptySnapshot({ passportNationality: 'EU' })
    expect(isValidAtlasSealSnapshot(krSnap)).toBe(true)
    expect(isValidAtlasSealSnapshot(euSnap)).toBe(true)

    expect(
      isValidAtlasSealSnapshot({
        ...krSnap,
        profile: { ...krSnap.profile, passportNationality: 'ZZ' }
      })
    ).toBe(false)
    expect(
      isValidAtlasSealSnapshot({
        ...krSnap,
        profile: { ...krSnap.profile, passportArchiveNo: 12345 }
      })
    ).toBe(false)

    // Valid plaintext and encrypted visa attachments
    const withValidAttachment = createEmptySnapshot()
    withValidAttachment.visaVault.records.push({
      id: 'v-pdf',
      countryCode: 'JP',
      cardStyle: 'jp',
      title: 'Japan e-Visa',
      category: 'evisa',
      entryType: 'single',
      issueDate: '2026-01-01',
      expiryDate: '2026-04-01',
      isSchengen: false,
      entriesUsed: 0,
      stays: [],
      attachment: {
        mediaId: 'visa-doc-abc123',
        fileName: 'japan-evisa.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 42_000,
        uploadedAt: '2026-01-01T10:00:00Z',
        encrypted: { alg: 'AES-256-GCM', ivBase64: 'AAAAAAAAAAAAAAAA' }
      },
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z'
    })
    expect(isValidAtlasSealSnapshot(withValidAttachment)).toBe(true)

    // Invalid attachment cases: traversal mediaId, disallowed mimeType, zero size, malformed encrypted block
    const badAttachments = [
      { ...withValidAttachment.visaVault.records[0].attachment!, mediaId: '../escape' },
      { ...withValidAttachment.visaVault.records[0].attachment!, mediaId: '__proto__' },
      { ...withValidAttachment.visaVault.records[0].attachment!, mimeType: 'text/html' as 'application/pdf' },
      { ...withValidAttachment.visaVault.records[0].attachment!, sizeBytes: 0 },
      { ...withValidAttachment.visaVault.records[0].attachment!, sizeBytes: Number.NaN },
      {
        ...withValidAttachment.visaVault.records[0].attachment!,
        encrypted: { alg: 'AES-128-CBC' as 'AES-256-GCM', ivBase64: 'AAAA' }
      },
      {
        ...withValidAttachment.visaVault.records[0].attachment!,
        encrypted: { alg: 'AES-256-GCM' as const, ivBase64: '' }
      }
    ]
    for (const bad of badAttachments) {
      const candidate = structuredClone(withValidAttachment)
      candidate.visaVault.records[0].attachment = bad
      expect(isValidAtlasSealSnapshot(candidate)).toBe(false)
    }
  })

  it('provides pure immutable track & visit partial-delete and one-click clear helpers', () => {
    const base = createEmptySnapshot({ displayName: 'Navigator', passportArchiveNo: 'AS-2026' })
    base.privacyZones.push({
      id: 'pz-home',
      label: 'Home',
      kind: 'home',
      lat: 31.23,
      lng: 121.47,
      radiusKm: 2,
      createdAt: '2026-01-01T00:00:00Z'
    })
    base.visaVault.records.push({
      id: 'visa-keep',
      countryCode: 'JP',
      cardStyle: 'jp',
      title: 'Japan Multi',
      category: 'tourist',
      entryType: 'multiple',
      issueDate: '2025-01-01',
      expiryDate: '2030-01-01',
      isSchengen: false,
      entriesUsed: 1,
      stays: [],
      createdAt: '2025-01-01T00:00:00Z',
      updatedAt: '2025-01-01T00:00:00Z'
    })
    base.visits = [
      {
        id: 'v-1',
        countryCode: 'JP',
        cityId: 'jp-kyoto',
        cityName: '京都',
        lat: 35.01,
        lng: 135.77,
        arrivedAt: '2026-04-01',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'v-2',
        countryCode: 'JP',
        cityId: 'jp-osaka',
        cityName: '大阪',
        lat: 34.69,
        lng: 135.50,
        arrivedAt: '2026-04-02',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'v-3',
        countryCode: 'FR',
        cityId: 'fr-paris',
        cityName: '巴黎',
        lat: 48.86,
        lng: 2.35,
        arrivedAt: '2026-07-01',
        source: 'manual',
        photoIds: []
      }
    ]
    base.tracks = [
      {
        id: 't-1',
        name: 'Kyoto Walk',
        startedAt: '2026-04-01T09:00:00Z',
        endedAt: '2026-04-01T11:00:00Z',
        source: 'gpx',
        points: [{ lat: 35.01, lng: 135.77 }],
        distanceKm: 5.2,
        countryCodes: ['JP'],
        cityIds: ['jp-kyoto']
      },
      {
        id: 't-2',
        name: 'Paris Seine',
        startedAt: '2026-07-01T14:00:00Z',
        endedAt: '2026-07-01T16:00:00Z',
        source: 'gps_session',
        points: [{ lat: 48.86, lng: 2.35 }],
        distanceKm: 8.1,
        countryCodes: ['FR'],
        cityIds: ['fr-paris']
      }
    ]
    base.trips = [
      {
        id: 'trip-jp',
        title: 'Kansai',
        startedAt: '2026-04-01',
        endedAt: '2026-04-02',
        countryCodes: ['JP'],
        cityIds: ['jp-kyoto', 'jp-osaka'],
        visitIds: ['v-1', 'v-2'],
        trackIds: ['t-1'],
        distanceKm: 1500,
        autoDiscovered: true
      },
      {
        id: 'trip-fr',
        title: 'Paris',
        startedAt: '2026-07-01',
        endedAt: '2026-07-01',
        countryCodes: ['FR'],
        cityIds: ['fr-paris'],
        visitIds: ['v-3'],
        trackIds: ['t-2'],
        distanceKm: 9200,
        autoDiscovered: true
      },
      {
        id: 'trip-visit-only',
        title: 'Visit Only',
        startedAt: '2026-04-02',
        endedAt: '2026-04-02',
        countryCodes: ['JP'],
        cityIds: ['jp-osaka'],
        visitIds: ['v-2'],
        trackIds: [],
        distanceKm: 400,
        autoDiscovered: false
      }
    ]

    const originalSnapshotCopy = structuredClone(base)

    // 1. removeTracksFromSnapshot removes t-1 and strips t-1 from trip-jp without mutating base
    const afterRemoveTrack = removeTracksFromSnapshot(base, ['t-1'])
    expect(afterRemoveTrack.tracks.map((t) => t.id)).toEqual(['t-2'])
    expect(afterRemoveTrack.trips.find((t) => t.id === 'trip-jp')?.trackIds).toEqual([])
    expect(afterRemoveTrack.trips.find((t) => t.id === 'trip-fr')?.trackIds).toEqual(['t-2'])
    expect(base).toEqual(originalSnapshotCopy)

    // 2. clearAllTracksFromSnapshot clears tracks and empties all trips[].trackIds while keeping visits & trips
    const afterClearTracks = clearAllTracksFromSnapshot(base)
    expect(afterClearTracks.tracks).toEqual([])
    expect(afterClearTracks.trips).toHaveLength(3)
    expect(afterClearTracks.trips.every((t) => t.trackIds.length === 0)).toBe(true)
    expect(afterClearTracks.visits).toHaveLength(3)
    expect(base).toEqual(originalSnapshotCopy)

    // 3. removeVisitsFromSnapshot strips visitIds, drops trip that becomes empty of visits+tracks, keeps trip with remaining track
    const afterRemoveVisits = removeVisitsFromSnapshot(base, ['v-2', 'v-3'])
    expect(afterRemoveVisits.visits.map((v) => v.id)).toEqual(['v-1'])
    // trip-jp still has v-1 + t-1; trip-fr still has t-2; trip-visit-only had only v-2 & no tracks -> dropped!
    expect(afterRemoveVisits.trips.map((t) => t.id)).toEqual(['trip-jp', 'trip-fr'])
    expect(afterRemoveVisits.trips.find((t) => t.id === 'trip-jp')?.visitIds).toEqual(['v-1'])
    expect(afterRemoveVisits.trips.find((t) => t.id === 'trip-fr')?.visitIds).toEqual([])
    expect(base).toEqual(originalSnapshotCopy)

    // 4. clearAllTracksAndVisitsFromSnapshot clears tracks, visits, trips while preserving all other modules
    const afterClearAll = clearAllTracksAndVisitsFromSnapshot(base)
    expect(afterClearAll.tracks).toEqual([])
    expect(afterClearAll.visits).toEqual([])
    expect(afterClearAll.trips).toEqual([])
    expect(afterClearAll.profile).toEqual(base.profile)
    expect(afterClearAll.passport).toEqual(base.passport)
    expect(afterClearAll.visaVault).toEqual(base.visaVault)
    expect(afterClearAll.mustVisit).toEqual(base.mustVisit)
    expect(afterClearAll.privacyZones).toEqual(base.privacyZones)
    expect(afterClearAll.blindBox).toEqual(base.blindBox)
    expect(afterClearAll.friends).toEqual(base.friends)
    expect(isValidAtlasSealSnapshot(afterClearAll)).toBe(true)
    expect(base).toEqual(originalSnapshotCopy)
  })
})
