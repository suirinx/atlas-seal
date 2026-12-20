import { CITY_BY_ID } from '../data/cities'
import { COUNTRY_BY_CODE } from '../data/countries'
import { extractHourKey, extractIsoDate, haversineKm, isoDateToUtcDay } from '../geo'
import { generateEntityId } from '../schema'
import type {
  AtlasSealSnapshot,
  ParallelCompareResult,
  ParallelDailyCell,
  ParallelFootprintCard,
  ParallelHourlyCell,
  ParallelOverlapItem,
  PrivacyZone
} from '../types'

/** Mandatory minimum privacy zone exclusion radius in km (hard guardrail). */
export const PARALLEL_PRIVACY_EXCLUSION_MIN_KM = 2.0
/** ~20km latitude/longitude quantization step for daily summaries. */
export const PARALLEL_DAILY_GRID_DEG = 0.18
/** ~1km latitude/longitude quantization step for hourly brushed-past matching. */
export const PARALLEL_HOURLY_GRID_DEG = 0.009
/** Maximum separation for "Brushed Past" match within the same hour. */
export const PARALLEL_BRUSHED_PAST_MAX_KM = 1.5
/** Maximum separation for "Same Day City" match when cityId is absent. */
export const PARALLEL_SAME_DAY_MAX_KM = 25.0
/** Maximum separation for "Cross-Time Same Place" match. */
export const PARALLEL_CROSS_TIME_MAX_KM = 20.0

export interface BuildParallelCardOptions {
  alias: string
  rangeDays?: number | null
  nowIso?: string
}

type EffectiveExclusionZone = Pick<PrivacyZone, 'lat' | 'lng' | 'radiusKm'>

function buildEffectiveExclusionZones(snapshot: AtlasSealSnapshot): EffectiveExclusionZone[] {
  const zones: EffectiveExclusionZone[] = snapshot.privacyZones.map((zone) => ({
    lat: zone.lat,
    lng: zone.lng,
    radiusKm: Math.max(zone.radiusKm, PARALLEL_PRIVACY_EXCLUSION_MIN_KM)
  }))

  const homeCoords = snapshot.profile.homeCoords
  if (
    homeCoords &&
    Number.isFinite(homeCoords.lat) &&
    Number.isFinite(homeCoords.lng)
  ) {
    const alreadyCovered = zones.some(
      (z) => haversineKm(z.lat, z.lng, homeCoords.lat, homeCoords.lng) < 0.01
    )
    if (!alreadyCovered) {
      zones.push({
        lat: homeCoords.lat,
        lng: homeCoords.lng,
        radiusKm: PARALLEL_PRIVACY_EXCLUSION_MIN_KM
      })
    }
  }

  return zones
}

function isInsidePrivacyZone(
  lat: number,
  lng: number,
  zones: readonly EffectiveExclusionZone[]
): boolean {
  for (const zone of zones) {
    const effectiveRadius = Math.max(zone.radiusKm, PARALLEL_PRIVACY_EXCLUSION_MIN_KM)
    if (haversineKm(lat, lng, zone.lat, zone.lng) <= effectiveRadius) {
      return true
    }
  }
  return false
}

function quantizeDaily(lat: number, lng: number) {
  const latCell = Math.round(lat / PARALLEL_DAILY_GRID_DEG)
  const lngCell = Math.round(lng / PARALLEL_DAILY_GRID_DEG)
  return {
    latCell,
    lngCell,
    centerLat: Number((latCell * PARALLEL_DAILY_GRID_DEG).toFixed(3)),
    centerLng: Number((lngCell * PARALLEL_DAILY_GRID_DEG).toFixed(3))
  }
}

function quantizeHourly(lat: number, lng: number) {
  const latCell = Math.round(lat / PARALLEL_HOURLY_GRID_DEG)
  const lngCell = Math.round(lng / PARALLEL_HOURLY_GRID_DEG)
  return {
    latCell,
    lngCell,
    centerLat: Number((latCell * PARALLEL_HOURLY_GRID_DEG).toFixed(4)),
    centerLng: Number((lngCell * PARALLEL_HOURLY_GRID_DEG).toFixed(4))
  }
}

/**
 * Generates a strictly desensitized Parallel Footprint summary card (`.pfcard`).
 * - Enforces a hard >= 2.0 km exclusion radius around every configured privacy zone.
 * - Quantizes coordinates into ~20km daily cells and ~1km hourly cells.
 * - Strips all exact coordinates, place names, notes, and photo references.
 */
export function buildParallelFootprintCard(
  snapshot: AtlasSealSnapshot,
  options: BuildParallelCardOptions
): ParallelFootprintCard {
  const nowIso = options.nowIso ?? new Date().toISOString()
  const nowDay = isoDateToUtcDay(extractIsoDate(nowIso))
  const rangeDays = options.rangeDays ?? null
  const minAllowedDay = rangeDays !== null ? nowDay - rangeDays : Number.NEGATIVE_INFINITY

  const effectiveExclusionZones = buildEffectiveExclusionZones(snapshot)
  const dailyMap = new Map<string, ParallelDailyCell>()
  const hourlyMap = new Map<string, ParallelHourlyCell>()

  let totalSourcePoints = 0
  let excludedPrivacyZonePoints = 0

  const ingestPoint = (
    lat: number,
    lng: number,
    timestamp: string,
    countryCode?: string,
    cityId?: string
  ) => {
    const date = extractIsoDate(timestamp)
    let pointDay: number
    try {
      pointDay = isoDateToUtcDay(date)
    } catch {
      return
    }
    if (pointDay < minAllowedDay) return

    totalSourcePoints += 1
    if (isInsidePrivacyZone(lat, lng, effectiveExclusionZones)) {
      excludedPrivacyZonePoints += 1
      return
    }

    const dailyQ = quantizeDaily(lat, lng)
    const dailyKey = `${date}|${dailyQ.latCell}|${dailyQ.lngCell}`
    if (!dailyMap.has(dailyKey)) {
      dailyMap.set(dailyKey, {
        date,
        ...dailyQ,
        countryCode,
        cityId
      })
    }

    const hourKey = extractHourKey(timestamp)
    if (hourKey) {
      const hourlyQ = quantizeHourly(lat, lng)
      const hKey = `${hourKey}|${hourlyQ.latCell}|${hourlyQ.lngCell}`
      if (!hourlyMap.has(hKey)) {
        hourlyMap.set(hKey, {
          hourKey,
          ...hourlyQ
        })
      }
    }
  }

  for (const visit of snapshot.visits) {
    ingestPoint(visit.lat, visit.lng, visit.arrivedAt, visit.countryCode, visit.cityId)
    if (visit.departedAt && visit.departedAt !== visit.arrivedAt) {
      ingestPoint(visit.lat, visit.lng, visit.departedAt, visit.countryCode, visit.cityId)
    }
  }

  for (const track of snapshot.tracks) {
    for (const pt of track.points) {
      if (!pt.timestamp) continue
      ingestPoint(pt.lat, pt.lng, pt.timestamp, track.countryCodes[0], track.cityIds[0])
    }
  }

  const dailyCells = [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date))
  const hourlyCells = [...hourlyMap.values()].sort((a, b) => a.hourKey.localeCompare(b.hourKey))

  return {
    formatVersion: 1,
    cardId: generateEntityId('pfcard'),
    alias: options.alias.trim() || '旅人',
    generatedAt: nowIso,
    rangeDays,
    dailyCells,
    hourlyCells,
    privacyAudit: {
      totalSourcePoints,
      excludedPrivacyZonePoints,
      dailyCellCount: dailyCells.length,
      hourlyCellCount: hourlyCells.length,
      excludedZoneCount: effectiveExclusionZones.length,
      exclusionRadiusKm: PARALLEL_PRIVACY_EXCLUSION_MIN_KM,
      strippedPlaceNames: true,
      strippedExactCoordinates: true,
      strippedPhotos: true
    }
  }
}

function resolvePlaceLabels(
  cityId?: string,
  countryCode?: string,
  lat?: number,
  lng?: number
): { labelZh: string; labelEn: string } {
  if (cityId) {
    const city = CITY_BY_ID.get(cityId)
    if (city) return { labelZh: city.nameZh, labelEn: city.nameEn }
  }
  if (countryCode) {
    const country = COUNTRY_BY_CODE.get(countryCode)
    if (country) return { labelZh: country.nameZh, labelEn: country.nameEn }
  }
  const latStr = (lat ?? 0).toFixed(2)
  const lngStr = (lng ?? 0).toFixed(2)
  return {
    labelZh: `坐标网格 (${latStr}, ${lngStr})`,
    labelEn: `Grid (${latStr}, ${lngStr})`
  }
}

/**
 * Compares two desensitized Parallel Footprint cards locally to discover:
 * 1. Brushed Past (same hour, <= 1.5 km apart)
 * 2. Same Day City (same date, same city or <= 25 km apart)
 * 3. Cross-Time Same Place (different dates, same city or <= 20 km apart)
 */
export function compareParallelFootprints(
  myCard: ParallelFootprintCard,
  friendCard: ParallelFootprintCard
): ParallelCompareResult {
  const brushedPast: ParallelOverlapItem[] = []
  const sameDayCity: ParallelOverlapItem[] = []
  const crossTimeSamePlace: ParallelOverlapItem[] = []

  // 1. Brushed Past: index friend hourly cells by hourKey
  const friendHourlyByHour = new Map<string, ParallelHourlyCell[]>()
  for (const cell of friendCard.hourlyCells) {
    const list = friendHourlyByHour.get(cell.hourKey) ?? []
    list.push(cell)
    friendHourlyByHour.set(cell.hourKey, list)
  }

  const brushedSeen = new Set<string>()
  for (const mine of myCard.hourlyCells) {
    const candidates = friendHourlyByHour.get(mine.hourKey)
    if (!candidates) continue
    for (const theirs of candidates) {
      const dist = haversineKm(mine.centerLat, mine.centerLng, theirs.centerLat, theirs.centerLng)
      if (dist <= PARALLEL_BRUSHED_PAST_MAX_KM) {
        const key = `${mine.hourKey}|${mine.latCell}|${mine.lngCell}`
        if (brushedSeen.has(key)) continue
        brushedSeen.add(key)

        // Find matching daily metadata for readable city label
        const dateOnly = mine.hourKey.slice(0, 10)
        const dailyMeta = myCard.dailyCells.find(
          (d) => d.date === dateOnly && haversineKm(d.centerLat, d.centerLng, mine.centerLat, mine.centerLng) <= 30
        )
        const labels = resolvePlaceLabels(dailyMeta?.cityId, dailyMeta?.countryCode, mine.centerLat, mine.centerLng)

        brushedPast.push({
          id: `bp-${key}`,
          kind: 'brushed_past',
          dateA: dateOnly,
          dateB: dateOnly,
          hourKey: mine.hourKey,
          lat: Number(((mine.centerLat + theirs.centerLat) / 2).toFixed(4)),
          lng: Number(((mine.centerLng + theirs.centerLng) / 2).toFixed(4)),
          distanceKm: Math.round(dist * 100) / 100,
          cityId: dailyMeta?.cityId,
          countryCode: dailyMeta?.countryCode,
          ...labels
        })
      }
    }
  }

  // 2. Same Day Same City
  const friendDailyByDate = new Map<string, ParallelDailyCell[]>()
  for (const cell of friendCard.dailyCells) {
    const list = friendDailyByDate.get(cell.date) ?? []
    list.push(cell)
    friendDailyByDate.set(cell.date, list)
  }

  const sameDaySeen = new Set<string>()
  for (const mine of myCard.dailyCells) {
    const candidates = friendDailyByDate.get(mine.date)
    if (!candidates) continue
    for (const theirs of candidates) {
      const dist = haversineKm(mine.centerLat, mine.centerLng, theirs.centerLat, theirs.centerLng)
      const sameCity = Boolean(mine.cityId && theirs.cityId && mine.cityId === theirs.cityId)
      if (sameCity || dist <= PARALLEL_SAME_DAY_MAX_KM) {
        const placeKey = mine.cityId ?? theirs.cityId ?? `${mine.latCell},${mine.lngCell}`
        const dedupKey = `${mine.date}|${placeKey}`
        if (sameDaySeen.has(dedupKey)) continue
        sameDaySeen.add(dedupKey)

        const labels = resolvePlaceLabels(
          mine.cityId ?? theirs.cityId,
          mine.countryCode ?? theirs.countryCode,
          mine.centerLat,
          mine.centerLng
        )
        sameDayCity.push({
          id: `sd-${dedupKey}`,
          kind: 'same_day_city',
          dateA: mine.date,
          dateB: theirs.date,
          lat: mine.centerLat,
          lng: mine.centerLng,
          distanceKm: Math.round(dist * 10) / 10,
          cityId: mine.cityId ?? theirs.cityId,
          countryCode: mine.countryCode ?? theirs.countryCode,
          ...labels
        })
      }
    }
  }

  // 3. Cross-Time Same Place (different dates, same city or <= 20km)
  const crossSeen = new Set<string>()
  for (const mine of myCard.dailyCells) {
    for (const theirs of friendCard.dailyCells) {
      if (mine.date === theirs.date) continue
      const dist = haversineKm(mine.centerLat, mine.centerLng, theirs.centerLat, theirs.centerLng)
      const sameCity = Boolean(mine.cityId && theirs.cityId && mine.cityId === theirs.cityId)
      if (!sameCity && dist > PARALLEL_CROSS_TIME_MAX_KM) continue

      const placeKey = mine.cityId ?? theirs.cityId ?? `${mine.latCell},${mine.lngCell}`
      if (crossSeen.has(placeKey)) continue
      crossSeen.add(placeKey)

      const labels = resolvePlaceLabels(
        mine.cityId ?? theirs.cityId,
        mine.countryCode ?? theirs.countryCode,
        mine.centerLat,
        mine.centerLng
      )
      crossTimeSamePlace.push({
        id: `ct-${placeKey}`,
        kind: 'cross_time_same_place',
        dateA: mine.date,
        dateB: theirs.date,
        lat: mine.centerLat,
        lng: mine.centerLng,
        distanceKm: Math.round(dist * 10) / 10,
        cityId: mine.cityId ?? theirs.cityId,
        countryCode: mine.countryCode ?? theirs.countryCode,
        ...labels
      })
    }
  }

  brushedPast.sort((a, b) => (b.hourKey ?? '').localeCompare(a.hourKey ?? ''))
  sameDayCity.sort((a, b) => b.dateA.localeCompare(a.dateA))
  crossTimeSamePlace.sort((a, b) => b.dateA.localeCompare(a.dateA))

  const totalOverlaps = brushedPast.length + sameDayCity.length + crossTimeSamePlace.length
  const rawScore = brushedPast.length * 30 + sameDayCity.length * 15 + crossTimeSamePlace.length * 6
  const resonanceScore = Math.min(100, rawScore)

  return {
    friendAlias: friendCard.alias,
    brushedPast,
    sameDayCity,
    crossTimeSamePlace,
    totalOverlaps,
    resonanceScore
  }
}
