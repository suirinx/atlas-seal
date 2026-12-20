import { CHINA_PROVINCES } from '../data/chinaProvinces'
import { CITY_CATALOG } from '../data/cities'
import { COUNTRY_CATALOG } from '../data/countries'
import { computePathDistanceKm, diffDaysIso, extractIsoDate, haversineKm } from '../geo'
import { generateEntityId } from '../schema'
import type {
  AtlasSealSnapshot,
  CsvParseResult,
  ExifParseResult,
  GeoPoint,
  GpxParseResult,
  PlaceVisit,
  Trip
} from '../types'

/** Maximum UTF-8 byte size accepted by GPX & CSV intake parsers (25 MiB). */
export const MAX_INTAKE_TEXT_BYTES = 25 * 1024 * 1024

function utf8ByteLengthExceeds(text: string, maxBytes: number): boolean {
  if (text.length > maxBytes) return true
  if (text.length * 3 <= maxBytes) return false
  let bytes = 0
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (code <= 0x7f) {
      bytes += 1
    } else if (code <= 0x7ff) {
      bytes += 2
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        i += 1
      } else {
        bytes += 3
      }
    } else {
      bytes += 3
    }
    if (bytes > maxBytes) return true
  }
  return false
}

function assertIntakeTextBounds(input: string, format: 'GPX' | 'CSV'): void {
  if (typeof input !== 'string') {
    throw new Error(`INTAKE_INPUT_INVALID: ${format} input must be a string`)
  }
  if (utf8ByteLengthExceeds(input, MAX_INTAKE_TEXT_BYTES)) {
    throw new Error(
      `INTAKE_PAYLOAD_TOO_LARGE: ${format} input exceeds maximum allowed size of ${MAX_INTAKE_TEXT_BYTES} bytes (25 MiB)`
    )
  }
}

export interface GeoLookupResult {
  countryCode: string
  provinceCode?: string
  cityId?: string
  cityName: string
  distanceKm: number
}

/**
 * Resolves the nearest curated city, province (for China), and country for any (lat, lng).
 */
export function nearestCityAndCountry(lat: number, lng: number): GeoLookupResult {
  let bestCity = CITY_CATALOG[0]
  let bestCityDist = Infinity
  for (const city of CITY_CATALOG) {
    const d = haversineKm(lat, lng, city.lat, city.lng)
    if (d < bestCityDist) {
      bestCityDist = d
      bestCity = city
    }
  }

  if (bestCityDist <= 180) {
    return {
      countryCode: bestCity.countryCode,
      provinceCode: bestCity.provinceCode,
      cityId: bestCity.id,
      cityName: bestCity.nameZh,
      distanceKm: Math.round(bestCityDist * 10) / 10
    }
  }

  let bestCountry = COUNTRY_CATALOG[0]
  let bestCountryDist = Infinity
  for (const country of COUNTRY_CATALOG) {
    const d = haversineKm(lat, lng, country.lat, country.lng)
    if (d < bestCountryDist) {
      bestCountryDist = d
      bestCountry = country
    }
  }

  let provinceCode: string | undefined
  if (bestCountry.code === 'CN') {
    let bestProv = CHINA_PROVINCES[0]
    let bestProvDist = Infinity
    for (const prov of CHINA_PROVINCES) {
      const d = haversineKm(lat, lng, prov.lat, prov.lng)
      if (d < bestProvDist) {
        bestProvDist = d
        bestProv = prov
      }
    }
    provinceCode = bestProv.code
  }

  return {
    countryCode: bestCountry.code,
    provinceCode,
    cityId: undefined,
    cityName: bestCountry.nameZh,
    distanceKm: Math.round(bestCountryDist * 10) / 10
  }
}

/* ========================= Pure TS JPEG/TIFF EXIF Parser ========================= */

function readAscii(view: DataView, offset: number, length: number): string {
  const end = Math.min(view.byteLength, offset + length)
  let out = ''
  for (let i = offset; i < end; i += 1) {
    const ch = view.getUint8(i)
    if (ch === 0) break
    out += String.fromCharCode(ch)
  }
  return out.trim()
}

function readRational(view: DataView, offset: number, littleEndian: boolean): number {
  if (offset + 8 > view.byteLength) return 0
  const num = view.getUint32(offset, littleEndian)
  const den = view.getUint32(offset + 4, littleEndian)
  return den === 0 ? 0 : num / den
}

function normalizeExifTimestamp(raw: string): string | undefined {
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw.trim())
  if (!match) return undefined
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}Z`
}

/**
 * Pure TypeScript zero-dependency JPEG/TIFF EXIF metadata extractor.
 * Extracts GPS coordinates, altitude, DateTimeOriginal, and camera make/model
 * strictly in memory without copying raw photo bytes.
 */
export function parseExifFromArrayBuffer(input: ArrayBuffer | Uint8Array): ExifParseResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (bytes.byteLength < 12) return { hasGps: false }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  // Verify JPEG SOI 0xFFD8
  if (view.getUint16(0, false) !== 0xffd8) {
    return { hasGps: false }
  }

  let pos = 2
  let tiffStart = -1

  while (pos + 4 <= view.byteLength) {
    if (view.getUint8(pos) !== 0xff) break
    const marker = view.getUint8(pos + 1)
    if (marker === 0xda || marker === 0xd9) break // SOS or EOI
    const segLen = view.getUint16(pos + 2, false)
    if (segLen < 2 || pos + 2 + segLen > view.byteLength) break

    // APP1 marker 0xFFE1 with "Exif\0\0"
    if (marker === 0xe1 && segLen >= 14) {
      const header = readAscii(view, pos + 4, 6)
      if (header === 'Exif' && view.getUint8(pos + 8) === 0 && view.getUint8(pos + 9) === 0) {
        tiffStart = pos + 10
        break
      }
    }
    pos += 2 + segLen
  }

  if (tiffStart < 0 || tiffStart + 8 > view.byteLength) {
    return { hasGps: false }
  }

  const byteOrder = view.getUint16(tiffStart, false)
  const littleEndian = byteOrder === 0x4949
  if (!littleEndian && byteOrder !== 0x4d4d) {
    return { hasGps: false }
  }
  if (view.getUint16(tiffStart + 2, littleEndian) !== 0x002a) {
    return { hasGps: false }
  }

  const ifd0Offset = view.getUint32(tiffStart + 4, littleEndian)
  const parseIfdEntries = (relOffset: number) => {
    const abs = tiffStart + relOffset
    const entries = new Map<number, { type: number; count: number; valueOffset: number; rawValuePos: number }>()
    if (abs + 2 > view.byteLength) return entries
    const count = view.getUint16(abs, littleEndian)
    for (let i = 0; i < count; i += 1) {
      const entryPos = abs + 2 + i * 12
      if (entryPos + 12 > view.byteLength) break
      const tag = view.getUint16(entryPos, littleEndian)
      const type = view.getUint16(entryPos + 2, littleEndian)
      const numValues = view.getUint32(entryPos + 4, littleEndian)
      const valueOffset = view.getUint32(entryPos + 8, littleEndian)
      entries.set(tag, { type, count: numValues, valueOffset, rawValuePos: entryPos + 8 })
    }
    return entries
  }

  const readStringEntry = (entry?: { count: number; valueOffset: number; rawValuePos: number }): string | undefined => {
    if (!entry || entry.count === 0) return undefined
    const offset = entry.count <= 4 ? entry.rawValuePos : tiffStart + entry.valueOffset
    if (offset < 0 || offset >= view.byteLength) return undefined
    return readAscii(view, offset, entry.count)
  }

  const ifd0 = parseIfdEntries(ifd0Offset)
  const cameraMake = readStringEntry(ifd0.get(0x010f))
  const cameraModel = readStringEntry(ifd0.get(0x0110))
  let takenAt = readStringEntry(ifd0.get(0x0132))
    ? normalizeExifTimestamp(readStringEntry(ifd0.get(0x0132))!)
    : undefined

  // Exif sub-IFD (0x8769)
  const exifPtr = ifd0.get(0x8769)
  if (exifPtr) {
    const exifIfd = parseIfdEntries(exifPtr.valueOffset)
    const dtOrig = readStringEntry(exifIfd.get(0x9003)) ?? readStringEntry(exifIfd.get(0x9004))
    if (dtOrig) {
      takenAt = normalizeExifTimestamp(dtOrig) ?? takenAt
    }
  }

  // GPS sub-IFD (0x8825)
  const gpsPtr = ifd0.get(0x8825)
  if (!gpsPtr) {
    return { hasGps: false, takenAt, cameraMake, cameraModel }
  }

  const gpsIfd = parseIfdEntries(gpsPtr.valueOffset)
  const latRef = readStringEntry(gpsIfd.get(0x0001))
  const latEntry = gpsIfd.get(0x0002)
  const lngRef = readStringEntry(gpsIfd.get(0x0003))
  const lngEntry = gpsIfd.get(0x0004)
  const altRefEntry = gpsIfd.get(0x0005)
  const altEntry = gpsIfd.get(0x0006)

  if (!latEntry || !lngEntry || latEntry.count < 3 || lngEntry.count < 3) {
    return { hasGps: false, takenAt, cameraMake, cameraModel }
  }

  const readDms = (entry: { valueOffset: number }): number => {
    const base = tiffStart + entry.valueOffset
    const deg = readRational(view, base, littleEndian)
    const min = readRational(view, base + 8, littleEndian)
    const sec = readRational(view, base + 16, littleEndian)
    return deg + min / 60 + sec / 3600
  }

  let lat = readDms(latEntry)
  let lng = readDms(lngEntry)
  if (latRef?.toUpperCase() === 'S') lat = -lat
  if (lngRef?.toUpperCase() === 'W') lng = -lng

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return { hasGps: false, takenAt, cameraMake, cameraModel }
  }

  let altitudeM: number | undefined
  if (altEntry) {
    const rawAlt = readRational(view, tiffStart + altEntry.valueOffset, littleEndian)
    const belowSea = altRefEntry ? view.getUint8(altRefEntry.rawValuePos) === 1 : false
    altitudeM = Math.round((belowSea ? -rawAlt : rawAlt) * 10) / 10
  }

  return {
    hasGps: true,
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    altitudeM,
    takenAt,
    cameraMake,
    cameraModel
  }
}

/* ========================= GPX Parser with Drift Cleaner & Stay Clusterer ========================= */

/**
 * Parses GPX XML tracks/waypoints, cleans impossible GPS drift spikes (> 1100 km/h),
 * and clusters spatial stays into enriched visit candidates.
 */
export function parseGpx(xml: string): GpxParseResult {
  assertIntakeTextBounds(xml, 'GPX')
  const nameMatch = /<name>([\s\S]*?)<\/name>/i.exec(xml)
  const name = (nameMatch?.[1] ?? 'Imported Track').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim()

  const rawPoints: GeoPoint[] = []
  const ptRegex = /<(?:trkpt|wpt)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:trkpt|wpt)>)/gi

  let match: RegExpExecArray | null
  while ((match = ptRegex.exec(xml)) !== null) {
    const attrs = match[1]
    const body = match[2] ?? ''
    const latM = /\blat=["']([^"']+)["']/i.exec(attrs)
    const lonM = /\blon=["']([^"']+)["']/i.exec(attrs)
    if (!latM || !lonM) continue
    const lat = Number.parseFloat(latM[1])
    const lng = Number.parseFloat(lonM[1])
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      continue
    }
    const eleM = /<ele>([^<]+)<\/ele>/i.exec(body)
    const timeM = /<time>([^<]+)<\/time>/i.exec(body)
    const altitudeM = eleM ? Number.parseFloat(eleM[1]) : undefined
    rawPoints.push({
      lat,
      lng,
      altitudeM: altitudeM !== undefined && Number.isFinite(altitudeM) ? altitudeM : undefined,
      timestamp: timeM ? timeM[1].trim() : undefined
    })
  }

  // Drift cleaner: drop impossible velocity jumps (> 1100 km/h) or instantaneous > 50 km leaps
  const cleanPoints: GeoPoint[] = []
  let droppedDriftPoints = 0

  for (const pt of rawPoints) {
    const prev = cleanPoints[cleanPoints.length - 1]
    if (!prev) {
      cleanPoints.push(pt)
      continue
    }
    const distKm = haversineKm(prev.lat, prev.lng, pt.lat, pt.lng)
    let isDrift = false
    if (prev.timestamp && pt.timestamp) {
      const dtSec = (Date.parse(pt.timestamp) - Date.parse(prev.timestamp)) / 1000
      if (dtSec > 0) {
        const speedKmh = distKm / (dtSec / 3600)
        if (speedKmh > 1100) {
          isDrift = true
        }
      } else if (distKm > 50) {
        isDrift = true
      }
    } else if (distKm > 300) {
      isDrift = true
    }

    if (isDrift) {
      droppedDriftPoints += 1
    } else {
      cleanPoints.push(pt)
    }
  }

  // Stay clusterer: group points within 8 km into visits
  const clusters: Array<{
    latSum: number
    lngSum: number
    count: number
    firstTs: string
    lastTs: string
    anchorLat: number
    anchorLng: number
  }> = []

  const fallbackDate = new Date().toISOString()
  for (const pt of cleanPoints) {
    const ts = pt.timestamp ?? fallbackDate
    const current = clusters[clusters.length - 1]
    if (current && haversineKm(current.anchorLat, current.anchorLng, pt.lat, pt.lng) <= 8) {
      current.latSum += pt.lat
      current.lngSum += pt.lng
      current.count += 1
      current.lastTs = ts
    } else {
      clusters.push({
        latSum: pt.lat,
        lngSum: pt.lng,
        count: 1,
        firstTs: ts,
        lastTs: ts,
        anchorLat: pt.lat,
        anchorLng: pt.lng
      })
    }
  }

  const clusteredVisits = clusters.map((c) => {
    const lat = Number((c.latSum / c.count).toFixed(5))
    const lng = Number((c.lngSum / c.count).toFixed(5))
    const geo = nearestCityAndCountry(lat, lng)
    return {
      lat,
      lng,
      arrivedAt: c.firstTs,
      departedAt: c.lastTs,
      pointCount: c.count,
      countryCode: geo.countryCode,
      provinceCode: geo.provinceCode,
      cityId: geo.cityId,
      cityName: geo.cityName
    }
  })

  return {
    name,
    points: cleanPoints,
    droppedDriftPoints,
    distanceKm: computePathDistanceKm(cleanPoints),
    clusteredVisits
  }
}

/* ========================= CSV Footprint Parser ========================= */

function splitCsvRow(line: string): string[] {
  const cells: string[] = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i += 1
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  cells.push(current.trim())
  return cells
}

export function parseFootprintCsv(csv: string): CsvParseResult {
  assertIntakeTextBounds(csv, 'CSV')
  const lines = csv
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)

  if (lines.length < 2) {
    return { visits: [], skippedRows: 0 }
  }

  const headers = splitCsvRow(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''))
  const findCol = (...aliases: string[]) => headers.findIndex((h) => aliases.includes(h))

  const latIdx = findCol('lat', 'latitude')
  const lngIdx = findCol('lng', 'lon', 'long', 'longitude')
  const dateIdx = findCol('date', 'arrivedat', 'timestamp', 'time', 'visitedat')
  const cityIdx = findCol('city', 'cityname', 'location')
  const countryIdx = findCol('country', 'countrycode', 'iso2')
  const placeIdx = findCol('place', 'placename', 'spot', 'name')
  const altIdx = findCol('alt', 'altitude', 'altitudem', 'ele')
  const notesIdx = findCol('notes', 'note', 'memo')

  if (latIdx < 0 || lngIdx < 0) {
    return { visits: [], skippedRows: lines.length - 1 }
  }

  const visits: PlaceVisit[] = []
  let skippedRows = 0

  for (let i = 1; i < lines.length; i += 1) {
    const cols = splitCsvRow(lines[i])
    const lat = Number.parseFloat(cols[latIdx] ?? '')
    const lng = Number.parseFloat(cols[lngIdx] ?? '')
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      skippedRows += 1
      continue
    }

    const rawDate = dateIdx >= 0 ? cols[dateIdx] : ''
    const arrivedAt =
      rawDate && /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate : new Date().toISOString()

    const geo = nearestCityAndCountry(lat, lng)
    const countryCode =
      countryIdx >= 0 && cols[countryIdx]?.length === 2
        ? cols[countryIdx].toUpperCase()
        : geo.countryCode
    const cityName = (cityIdx >= 0 && cols[cityIdx]) || geo.cityName
    const placeName = placeIdx >= 0 && cols[placeIdx] ? cols[placeIdx] : undefined
    const alt = altIdx >= 0 ? Number.parseFloat(cols[altIdx]) : NaN
    const notes = notesIdx >= 0 && cols[notesIdx] ? cols[notesIdx] : undefined

    visits.push({
      id: generateEntityId('visit'),
      countryCode,
      provinceCode: geo.provinceCode,
      cityId: geo.cityId,
      cityName,
      placeName,
      lat,
      lng,
      altitudeM: Number.isFinite(alt) ? alt : undefined,
      arrivedAt,
      source: 'csv',
      notes,
      photoIds: []
    })
  }

  return { visits, skippedRows }
}

/* ========================= Auto Trip Discovery (> 80km away) ========================= */

/**
 * Discovers multi-day or distant trips automatically from visits located > 80 km
 * from the traveler's home coordinates, grouping consecutive away days (gap <= 3 days).
 */
export function discoverTrips(
  visits: readonly PlaceVisit[],
  homeCoords?: { lat: number; lng: number }
): Trip[] {
  const awayVisits = visits
    .filter((v) => {
      if (!homeCoords) return true
      return haversineKm(homeCoords.lat, homeCoords.lng, v.lat, v.lng) > 80
    })
    .slice()
    .sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt))

  if (awayVisits.length === 0) return []

  const groups: PlaceVisit[][] = []
  for (const visit of awayVisits) {
    const currentGroup = groups[groups.length - 1]
    if (!currentGroup) {
      groups.push([visit])
      continue
    }
    const prev = currentGroup[currentGroup.length - 1]
    const prevEnd = extractIsoDate(prev.departedAt ?? prev.arrivedAt)
    const currStart = extractIsoDate(visit.arrivedAt)
    let gapDays = 999
    try {
      gapDays = diffDaysIso(prevEnd, currStart)
    } catch {
      gapDays = 999
    }
    if (gapDays <= 3) {
      currentGroup.push(visit)
    } else {
      groups.push([visit])
    }
  }

  return groups.map((group, idx) => {
    const startedAt = extractIsoDate(group[0].arrivedAt)
    const last = group[group.length - 1]
    const endedAt = extractIsoDate(last.departedAt ?? last.arrivedAt)
    const countryCodes = [...new Set(group.map((v) => v.countryCode.toUpperCase()))]
    const cityIds = [...new Set(group.map((v) => v.cityId).filter((id): id is string => Boolean(id)))]
    const cityNames = [...new Set(group.map((v) => v.cityName))]

    const legPoints: GeoPoint[] = []
    if (homeCoords) legPoints.push({ lat: homeCoords.lat, lng: homeCoords.lng })
    for (const v of group) legPoints.push({ lat: v.lat, lng: v.lng })
    if (homeCoords) legPoints.push({ lat: homeCoords.lat, lng: homeCoords.lng })

    const title =
      cityNames.length === 1
        ? `${cityNames[0]} 之旅`
        : `${cityNames[0]} — ${cityNames[cityNames.length - 1]}`

    return {
      id: `trip-auto-${startedAt}-${idx + 1}`,
      title,
      startedAt,
      endedAt,
      countryCodes,
      cityIds,
      visitIds: group.map((v) => v.id),
      trackIds: [],
      distanceKm: computePathDistanceKm(legPoints),
      autoDiscovered: true
    }
  })
}

/* ========================= Pure Immutable Track & Footprint Cleanup Helpers ========================= */

/**
 * Pure immutable helper that removes matching tracks from `snapshot.tracks`
 * and strips those track IDs from every `trips[].trackIds` array.
 */
export function removeTracksFromSnapshot(
  snapshot: AtlasSealSnapshot,
  trackIds: readonly string[]
): AtlasSealSnapshot {
  const removeSet = new Set(trackIds)
  if (removeSet.size === 0) return snapshot

  const nextTracks = snapshot.tracks.filter((track) => !removeSet.has(track.id))
  let tripsChanged = false
  const nextTrips = snapshot.trips.map((trip) => {
    const filteredTrackIds = trip.trackIds.filter((id) => !removeSet.has(id))
    if (filteredTrackIds.length === trip.trackIds.length) return trip
    tripsChanged = true
    return {
      ...trip,
      trackIds: filteredTrackIds
    }
  })

  if (nextTracks.length === snapshot.tracks.length && !tripsChanged) {
    return snapshot
  }

  return {
    ...snapshot,
    updatedAt: new Date().toISOString(),
    tracks: nextTracks,
    trips: nextTrips
  }
}

/**
 * Pure immutable helper that clears all tracks (`tracks: []`) and empties `trips[].trackIds`.
 */
export function clearAllTracksFromSnapshot(snapshot: AtlasSealSnapshot): AtlasSealSnapshot {
  const hasAnyTrackRef = snapshot.trips.some((trip) => trip.trackIds.length > 0)
  if (snapshot.tracks.length === 0 && !hasAnyTrackRef) {
    return {
      ...snapshot,
      tracks: [],
      trips: snapshot.trips.map((trip) => ({ ...trip, trackIds: [] }))
    }
  }

  return {
    ...snapshot,
    updatedAt: new Date().toISOString(),
    tracks: [],
    trips: snapshot.trips.map((trip) =>
      trip.trackIds.length > 0 ? { ...trip, trackIds: [] } : trip
    )
  }
}

/**
 * Pure immutable helper that removes matching visits from `snapshot.visits`,
 * strips those visit IDs from `trips[].visitIds`, and drops any trip that becomes
 * completely empty of both visits and tracks.
 */
export function removeVisitsFromSnapshot(
  snapshot: AtlasSealSnapshot,
  visitIds: readonly string[]
): AtlasSealSnapshot {
  const removeSet = new Set(visitIds)
  if (removeSet.size === 0) return snapshot

  const nextVisits = snapshot.visits.filter((visit) => !removeSet.has(visit.id))
  let tripsChanged = false
  const nextTrips: Trip[] = []

  for (const trip of snapshot.trips) {
    const filteredVisitIds = trip.visitIds.filter((id) => !removeSet.has(id))
    const visitRefRemoved = filteredVisitIds.length !== trip.visitIds.length
    if (visitRefRemoved) {
      tripsChanged = true
      if (filteredVisitIds.length === 0 && trip.trackIds.length === 0) {
        continue
      }
      nextTrips.push({
        ...trip,
        visitIds: filteredVisitIds
      })
    } else {
      nextTrips.push(trip)
    }
  }

  if (nextVisits.length === snapshot.visits.length && !tripsChanged) {
    return snapshot
  }

  return {
    ...snapshot,
    updatedAt: new Date().toISOString(),
    visits: nextVisits,
    trips: nextTrips
  }
}

/**
 * Pure immutable helper that clears all tracks, visits, and trips while preserving
 * `profile`, `passport`, `visaVault`, `mustVisit`, `privacyZones`, `blindBox`, `friends`, and `mediaMeta`.
 */
export function clearAllTracksAndVisitsFromSnapshot(
  snapshot: AtlasSealSnapshot
): AtlasSealSnapshot {
  return {
    ...snapshot,
    updatedAt: new Date().toISOString(),
    tracks: [],
    visits: [],
    trips: []
  }
}
