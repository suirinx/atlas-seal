import { CHINA_PROVINCE_BY_CODE } from '../data/chinaProvinces'
import { CITY_BY_ID } from '../data/cities'
import { COUNTRY_BY_CODE, COUNTRY_CATALOG } from '../data/countries'
import { MILESTONE_MEDALS } from '../data/milestones'
import { CHINA_SPAN_KM, EARTH_CIRCUMFERENCE_KM, extractIsoDate, haversineKm } from '../geo'
import type {
  ArchiveDataSummary,
  AtlasSealSnapshot,
  FirstTimeEvent,
  MedalTier,
  MilestoneMedalProgress,
  TravelStatsResult,
  VirtualRouteProgress
} from '../types'
import { evaluateMustVisit } from './mustVisitEngine'
import { compareParallelFootprints, buildParallelFootprintCard } from './parallelEngine'
import { derivePassportData } from './passportEngine'

export const TOTAL_WORLD_COUNTRIES = COUNTRY_CATALOG.length // 243
export const TOTAL_CHINA_PREFECTURES = 361

const VIRTUAL_ROUTES = [
  { id: 'route-grand-canal', nameZh: '京杭大运河', nameEn: 'Beijing–Hangzhou Grand Canal', totalKm: 1794 },
  { id: 'route-g318', nameZh: '318 国道川藏线', nameEn: 'G318 Sichuan–Tibet Highway', totalKm: 2142 },
  { id: 'route-66', nameZh: '美国 66 号公路', nameEn: 'Historic U.S. Route 66', totalKm: 3940 },
  { id: 'route-silk-road', nameZh: '陆上丝绸之路', nameEn: 'Ancient Overland Silk Road', totalKm: 6400 }
] as const

function evaluatePersona(hourly: readonly number[]) {
  const total = hourly.reduce((a, b) => a + b, 0)
  if (total === 0) {
    return {
      id: 'awaiting-dawn',
      titleZh: '启程待发的星旅人',
      titleEn: 'Horizon Seeker',
      subtitleZh: '记录第一段旅途，点亮你的 24 小时行迹光环',
      subtitleEn: 'Log your first journey to illuminate your 24-hour traveler ring'
    }
  }
  const morning = hourly.slice(5, 11).reduce((a, b) => a + b, 0)
  const midday = hourly.slice(11, 17).reduce((a, b) => a + b, 0)
  const twilight = hourly.slice(17, 22).reduce((a, b) => a + b, 0)
  const night = hourly.slice(22, 24).reduce((a, b) => a + b, 0) + hourly.slice(0, 5).reduce((a, b) => a + b, 0)

  const maxBucket = Math.max(morning, midday, twilight, night)
  if (maxBucket === morning) {
    return {
      id: 'dawn-chaser',
      titleZh: '追光晨行者',
      titleEn: 'Dawn Chaser',
      subtitleZh: '偏爱清晨薄雾与空巷日出，总比世界早醒一步',
      subtitleEn: 'Drawn to crisp dawn mist and quiet sunrise skylines'
    }
  }
  if (maxBucket === twilight) {
    return {
      id: 'twilight-wanderer',
      titleZh: '暮色漫游者',
      titleEn: 'Twilight Wanderer',
      subtitleZh: '最迷恋黄金时刻与华灯初上的城市微风',
      subtitleEn: 'Captivated by golden-hour horizons and lantern-lit evenings'
    }
  }
  if (maxBucket === night) {
    return {
      id: 'midnight-navigator',
      titleZh: '星夜提灯人',
      titleEn: 'Starlit Lantern Traveler',
      subtitleZh: '擅长在深夜街巷与浩瀚银河间捕捉旅行的静谧诗意',
      subtitleEn: 'Finds magic in quiet midnight streets and star-filled skies'
    }
  }
  return {
    id: 'sunlit-explorer',
    titleZh: '山海日行家',
    titleEn: 'Sunlit Explorer',
    subtitleZh: '脚步从容笃定，把每一天白昼都走成辽阔风景',
    subtitleEn: 'Unfurls every daylight hour across mountain passes and avenues'
  }
}

function evaluateMedalTier(
  value: number,
  thresholds: [number, number, number, number]
): { tier: MedalTier; nextThreshold: number | null; progressPercent: number } {
  const [bronze, silver, gold, platinum] = thresholds
  if (value >= platinum) {
    return { tier: 'platinum', nextThreshold: null, progressPercent: 100 }
  }
  if (value >= gold) {
    return {
      tier: 'gold',
      nextThreshold: platinum,
      progressPercent: Math.min(99, Math.round((value / platinum) * 100))
    }
  }
  if (value >= silver) {
    return {
      tier: 'silver',
      nextThreshold: gold,
      progressPercent: Math.min(99, Math.round((value / gold) * 100))
    }
  }
  if (value >= bronze) {
    return {
      tier: 'bronze',
      nextThreshold: silver,
      progressPercent: Math.min(99, Math.round((value / silver) * 100))
    }
  }
  return {
    tier: 'none',
    nextThreshold: bronze,
    progressPercent: Math.min(99, Math.round((value / Math.max(1, bronze)) * 100))
  }
}

/**
 * Computes comprehensive global & China travel statistics, virtual route comparisons,
 * 24-hour traveler persona, First-Time timeline, yearly breakdown, and 23 tiered milestone medals.
 */
export function computeTravelStats(snapshot: AtlasSealSnapshot): TravelStatsResult {
  const visitedCountries = new Set<string>()
  const visitedContinents = new Set<string>()
  const visitedProvinces = new Set<string>()
  const visitedChinaCities = new Set<string>()
  const visitedCitiesAll = new Set<string>()
  const activeYears = new Set<number>()
  const hourlyDistribution = Array.from({ length: 24 }, () => 0)

  let maxAltitudeM = 0
  let maxNorthLat = 0
  let maxSouthLatAbs = 0

  const firstCountry = new Map<string, string>()
  const firstProvince = new Map<string, string>()
  const firstCity = new Map<string, string>()

  const yearBuckets = new Map<number, { visits: number; countries: Set<string>; distanceKm: number }>()

  const sortedVisits = snapshot.visits.slice().sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt))

  let interVisitKm = 0
  for (let i = 0; i < sortedVisits.length; i += 1) {
    const v = sortedVisits[i]
    const cc = v.countryCode.toUpperCase()
    const date = extractIsoDate(v.arrivedAt)
    const year = Number.parseInt(date.slice(0, 4), 10)

    visitedCountries.add(cc)
    const countryMeta = COUNTRY_BY_CODE.get(cc)
    if (countryMeta) visitedContinents.add(countryMeta.continent)

    const provCode =
      v.provinceCode?.toUpperCase() ?? (cc === 'HK' || cc === 'MO' || cc === 'TW' ? cc : undefined)
    if (provCode) {
      visitedProvinces.add(provCode)
      if (!firstProvince.has(provCode)) firstProvince.set(provCode, date)
    }

    const cityKey = v.cityId ?? `${cc}:${v.cityName}`
    visitedCitiesAll.add(cityKey)
    if (cc === 'CN' || cc === 'HK' || cc === 'MO' || cc === 'TW') {
      visitedChinaCities.add(cityKey)
    }

    if (!firstCountry.has(cc)) firstCountry.set(cc, date)
    if (v.cityId && !firstCity.has(v.cityId)) firstCity.set(v.cityId, date)

    if (typeof v.altitudeM === 'number' && v.altitudeM > maxAltitudeM) maxAltitudeM = v.altitudeM
    if (v.lat > maxNorthLat) maxNorthLat = v.lat
    if (v.lat < 0 && Math.abs(v.lat) > maxSouthLatAbs) maxSouthLatAbs = Math.abs(v.lat)

    const hourMatch = /[T ](\d{2})/.exec(v.arrivedAt)
    if (hourMatch) {
      const h = Number.parseInt(hourMatch[1], 10)
      if (h >= 0 && h < 24) hourlyDistribution[h] += 1
    } else {
      // Default daytime spread when only YYYY-MM-DD is recorded
      hourlyDistribution[10 + (i % 8)] += 1
    }

    let legKm = 0
    if (i > 0) {
      const prev = sortedVisits[i - 1]
      legKm = haversineKm(prev.lat, prev.lng, v.lat, v.lng)
      interVisitKm += legKm
    }

    if (Number.isFinite(year) && year > 1900) {
      activeYears.add(year)
      const yb = yearBuckets.get(year) ?? { visits: 0, countries: new Set<string>(), distanceKm: 0 }
      yb.visits += 1
      yb.countries.add(cc)
      yb.distanceKm += legKm
      yearBuckets.set(year, yb)
    }
  }

  let trackKm = 0
  for (const track of snapshot.tracks) {
    trackKm += track.distanceKm
    for (const pt of track.points) {
      if (typeof pt.altitudeM === 'number' && pt.altitudeM > maxAltitudeM) maxAltitudeM = pt.altitudeM
      if (pt.timestamp) {
        const hm = /[T ](\d{2})/.exec(pt.timestamp)
        if (hm) {
          const h = Number.parseInt(hm[1], 10)
          if (h >= 0 && h < 24) hourlyDistribution[h] += 1
        }
      }
    }
  }

  const tripDistanceSum = snapshot.trips.reduce((sum, trip) => sum + trip.distanceKm, 0)
  const totalDistanceKm = Math.round(Math.max(interVisitKm + trackKm, tripDistanceSum + trackKm))
  const earthLaps = Number((totalDistanceKm / EARTH_CIRCUMFERENCE_KM).toFixed(2))
  const chinaCrossings = Number((totalDistanceKm / CHINA_SPAN_KM).toFixed(2))

  const virtualRoutes: VirtualRouteProgress[] = VIRTUAL_ROUTES.map((route) => {
    const completedCount = Math.floor(totalDistanceKm / route.totalKm)
    const completedKm = Math.min(route.totalKm, totalDistanceKm)
    const percent = Math.min(100, Math.round((totalDistanceKm / route.totalKm) * 100))
    return {
      ...route,
      completedKm: Math.round(completedKm),
      percent,
      completedCount
    }
  })

  const firstTimes: FirstTimeEvent[] = []
  for (const [code, date] of firstCountry.entries()) {
    const meta = COUNTRY_BY_CODE.get(code)
    firstTimes.push({
      date,
      kind: 'country',
      code,
      labelZh: meta?.nameZh ?? code,
      labelEn: meta?.nameEn ?? code
    })
  }
  for (const [code, date] of firstProvince.entries()) {
    const meta = CHINA_PROVINCE_BY_CODE.get(code)
    firstTimes.push({
      date,
      kind: 'province',
      code,
      labelZh: meta?.nameZh ?? code,
      labelEn: meta?.nameEn ?? code
    })
  }
  for (const [id, date] of firstCity.entries()) {
    const meta = CITY_BY_ID.get(id)
    if (meta) {
      firstTimes.push({
        date,
        kind: 'city',
        code: id,
        labelZh: meta.nameZh,
        labelEn: meta.nameEn
      })
    }
  }
  firstTimes.sort((a, b) => a.date.localeCompare(b.date))

  // Compute cross-module metrics for 23 medals
  const passportData = derivePassportData(snapshot)
  const mvEval = evaluateMustVisit(snapshot)
  const myCard = buildParallelFootprintCard(snapshot, { alias: snapshot.profile.displayName })
  let parallelOverlaps = 0
  for (const friend of snapshot.friends) {
    parallelOverlaps += compareParallelFootprints(myCard, friend.card).totalOverlaps
  }

  const blindBoxArrivals = snapshot.blindBox.tickets.filter((t) => t.status === 'arrived').length
  const photoCount = Object.keys(snapshot.mediaMeta).length

  const metrics: Record<string, number> = {
    countries: visitedCountries.size,
    continents: visitedContinents.size,
    provinces: visitedProvinces.size,
    cities: visitedCitiesAll.size,
    visits: snapshot.visits.length,
    distanceKm: totalDistanceKm,
    earthLaps: Math.floor(earthLaps),
    trips: snapshot.trips.length,
    mustVisitChina: mvEval.chinaLitCount,
    mustVisitWorld: mvEval.worldLitCount,
    mustVisitTotal: mvEval.totalLitCount,
    stamps: passportData.totalUnlockedStamps,
    comboSets: passportData.comboProgress.filter((c) => c.unlocked).length,
    customStamps: snapshot.passport.customStamps.length,
    visas: snapshot.visaVault.records.length,
    maxAltitudeM: Math.round(maxAltitudeM),
    maxNorthLat: Math.round(maxNorthLat),
    maxSouthLatAbs: Math.round(maxSouthLatAbs),
    parallelOverlaps,
    blindBoxArrivals,
    photos: photoCount,
    tracks: snapshot.tracks.length,
    activeYears: activeYears.size
  }

  const medals: MilestoneMedalProgress[] = MILESTONE_MEDALS.map((medal) => {
    const currentValue = metrics[medal.metricKey] ?? 0
    return {
      medal,
      currentValue,
      ...evaluateMedalTier(currentValue, medal.thresholds)
    }
  })

  const byYear = [...yearBuckets.entries()]
    .map(([year, bucket]) => ({
      year,
      visits: bucket.visits,
      countries: bucket.countries.size,
      distanceKm: Math.round(bucket.distanceKm)
    }))
    .sort((a, b) => a.year - b.year)

  return {
    worldCountriesVisited: visitedCountries.size,
    worldCountriesTotal: TOTAL_WORLD_COUNTRIES,
    worldExplorePercent: Number(((visitedCountries.size / TOTAL_WORLD_COUNTRIES) * 100).toFixed(1)),
    chinaPrefecturesVisited: visitedChinaCities.size,
    chinaPrefecturesTotal: TOTAL_CHINA_PREFECTURES,
    chinaExplorePercent: Number(((visitedChinaCities.size / TOTAL_CHINA_PREFECTURES) * 100).toFixed(1)),
    chinaProvincesVisited: visitedProvinces.size,
    totalVisits: snapshot.visits.length,
    totalTrips: snapshot.trips.length,
    totalDistanceKm,
    earthLaps,
    chinaCrossings,
    hourlyDistribution,
    persona: evaluatePersona(hourlyDistribution),
    virtualRoutes,
    firstTimes,
    medals,
    byYear
  }
}

/**
 * Produces compact cross-device comparison counts used by `.sealpack` manifests
 * and Overwrite Confirmation Diff Modals.
 */
export function computeArchiveSummary(snapshot: AtlasSealSnapshot): ArchiveDataSummary {
  const passport = derivePassportData(snapshot)
  const mv = evaluateMustVisit(snapshot)
  const countries = new Set(snapshot.visits.map((v) => v.countryCode.toUpperCase())).size
  const cities = new Set(
    snapshot.visits.map((v) => v.cityId ?? `${v.countryCode}:${v.cityName}`)
  ).size

  return {
    countries,
    provinces: passport.litProvinceCount,
    cities,
    visits: snapshot.visits.length,
    trips: snapshot.trips.length,
    stamps: passport.totalUnlockedStamps,
    customStamps: snapshot.passport.customStamps.length,
    visas: snapshot.visaVault.records.length,
    visaPinEnabled: snapshot.visaVault.pinEnabled,
    mustVisitLit: mv.totalLitCount,
    friends: snapshot.friends.length,
    photosCount: Object.keys(snapshot.mediaMeta).length
  }
}
