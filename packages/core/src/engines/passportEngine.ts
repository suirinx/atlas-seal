import { CHINA_PROVINCES } from '../data/chinaProvinces'
import { CITY_BY_ID } from '../data/cities'
import { COMBO_STAMP_SETS } from '../data/comboSets'
import { COUNTRY_BY_CODE } from '../data/countries'
import { diffDaysIso, extractIsoDate } from '../geo'
import type {
  AtlasSealSnapshot,
  CityStampRecord,
  ComboStampProgress,
  CountryStampRecord,
  DerivedPassportData,
  GeoPoint,
  ProvinceSealRecord,
  SpecialMilestoneStamp
} from '../types'

function normalizeTrackPoints(points: readonly GeoPoint[]): Array<{ x: number; y: number }> | undefined {
  if (points.length < 2) return undefined
  const sampled =
    points.length <= 24
      ? points
      : Array.from({ length: 24 }, (_, i) => points[Math.floor((i * (points.length - 1)) / 23)])

  let minLat = Infinity
  let maxLat = -Infinity
  let minLng = Infinity
  let maxLng = -Infinity
  for (const pt of sampled) {
    if (pt.lat < minLat) minLat = pt.lat
    if (pt.lat > maxLat) maxLat = pt.lat
    if (pt.lng < minLng) minLng = pt.lng
    if (pt.lng > maxLng) maxLng = pt.lng
  }
  const spanLat = Math.max(maxLat - minLat, 0.0005)
  const spanLng = Math.max(maxLng - minLng, 0.0005)

  return sampled.map((pt) => ({
    x: Number(((pt.lng - minLng) / spanLng).toFixed(3)),
    y: Number((1 - (pt.lat - minLat) / spanLat).toFixed(3))
  }))
}

/**
 * Derives all passport & stamp collections deterministically from an AtlasSealSnapshot:
 * - Country entry/exit stamps (excluding the traveler's homeCountryCode as issuer)
 * - All 34 Chinese provincial cinnabar seals on directional grid
 * - City stamps enriched with normalized first-day track polyline when available
 * - Four Corners (N/S/E/W), Highest Altitude, Equator, IDL, Arctic Circle & NYE Abroad milestones
 * - 14 themed Combo Stamp Sets with progress and unlock state
 */
export function derivePassportData(snapshot: AtlasSealSnapshot): DerivedPassportData {
  const issuerCountryCode = (snapshot.profile.homeCountryCode || 'CN').toUpperCase()
  const backfilledDates = snapshot.passport.stampedDatesByTargetId ?? {}

  // 1. Country stamps (homeCountryCode excluded as passport issuer)
  const countryBuckets = new Map<
    string,
    {
      firstVisitedAt: string
      lastVisitedAt: string
      visitCount: number
      totalStayDays: number
      portOfEntry: string
      isBackfilled: boolean
    }
  >()

  const visitedCountryCodesAll = new Set<string>()
  const visitedProvinceMap = new Map<string, { firstVisitedAt: string; visitCount: number }>()
  const cityBuckets = new Map<string, { firstVisitedAt: string; visitCount: number }>()

  for (const visit of snapshot.visits) {
    const cc = visit.countryCode.toUpperCase()
    visitedCountryCodesAll.add(cc)
    const arriveDate = extractIsoDate(visit.arrivedAt)
    const departDate = visit.departedAt ? extractIsoDate(visit.departedAt) : arriveDate
    let stayDays = 1
    try {
      stayDays = Math.max(1, diffDaysIso(arriveDate, departDate) + 1)
    } catch {
      stayDays = 1
    }

    if (cc !== issuerCountryCode) {
      const existing = countryBuckets.get(cc)
      if (!existing) {
        countryBuckets.set(cc, {
          firstVisitedAt: backfilledDates[`country:${cc}`] ?? arriveDate,
          lastVisitedAt: arriveDate,
          visitCount: 1,
          totalStayDays: stayDays,
          portOfEntry: visit.portOfEntry || visit.cityName || cc,
          isBackfilled: Boolean(visit.isHistoricalBackfill || backfilledDates[`country:${cc}`])
        })
      } else {
        if (arriveDate < existing.firstVisitedAt && !backfilledDates[`country:${cc}`]) {
          existing.firstVisitedAt = arriveDate
        }
        if (arriveDate > existing.lastVisitedAt) {
          existing.lastVisitedAt = arriveDate
        }
        existing.visitCount += 1
        existing.totalStayDays += stayDays
        if (!existing.portOfEntry && visit.portOfEntry) {
          existing.portOfEntry = visit.portOfEntry
        }
      }
    }

    // China provinces (also count HK, MO, TW country codes directly)
    const provCode =
      visit.provinceCode?.toUpperCase() ??
      (cc === 'HK' || cc === 'MO' || cc === 'TW' ? cc : undefined)
    if (provCode) {
      const pEntry = visitedProvinceMap.get(provCode)
      if (!pEntry) {
        visitedProvinceMap.set(provCode, {
          firstVisitedAt: backfilledDates[`province:${provCode}`] ?? arriveDate,
          visitCount: 1
        })
      } else {
        if (arriveDate < pEntry.firstVisitedAt && !backfilledDates[`province:${provCode}`]) {
          pEntry.firstVisitedAt = arriveDate
        }
        pEntry.visitCount += 1
      }
    }

    // Cities
    if (visit.cityId && CITY_BY_ID.has(visit.cityId)) {
      const cEntry = cityBuckets.get(visit.cityId)
      if (!cEntry) {
        cityBuckets.set(visit.cityId, {
          firstVisitedAt: backfilledDates[`city:${visit.cityId}`] ?? arriveDate,
          visitCount: 1
        })
      } else {
        if (arriveDate < cEntry.firstVisitedAt && !backfilledDates[`city:${visit.cityId}`]) {
          cEntry.firstVisitedAt = arriveDate
        }
        cEntry.visitCount += 1
      }
    }
  }

  const countryStamps: CountryStampRecord[] = [...countryBuckets.entries()]
    .map(([code, bucket]) => {
      const meta = COUNTRY_BY_CODE.get(code)
      return {
        id: `stamp-country-${code}`,
        countryCode: code,
        nameZh: meta?.nameZh ?? code,
        nameEn: meta?.nameEn ?? code,
        nativeStampName: meta?.nativeStampName ?? code,
        shape: meta?.stampShape ?? 'rect',
        colorHex: meta?.stampColor ?? '#1E4E8C',
        ...bucket
      }
    })
    .sort((a, b) => a.firstVisitedAt.localeCompare(b.firstVisitedAt))

  // 2. China 34 Province Seals
  const provinceSeals: ProvinceSealRecord[] = CHINA_PROVINCES.map((prov) => {
    const info = visitedProvinceMap.get(prov.code)
    return {
      code: prov.code,
      sealChar: prov.sealChar,
      nameZh: prov.nameZh,
      nameEn: prov.nameEn,
      gridRow: prov.gridRow,
      gridCol: prov.gridCol,
      lit: Boolean(info),
      firstVisitedAt: info?.firstVisitedAt,
      visitCount: info?.visitCount ?? 0
    }
  })
  const litProvinceCount = provinceSeals.filter((p) => p.lit).length

  // 3. City Stamps (+ first-day track normalized polyline)
  const cityStamps: CityStampRecord[] = [...cityBuckets.entries()]
    .map(([cityId, bucket]) => {
      const city = CITY_BY_ID.get(cityId)!
      const matchingTrack = snapshot.tracks.find((tr) => tr.cityIds.includes(cityId))
      return {
        id: `stamp-city-${cityId}`,
        cityId,
        nameZh: city.nameZh,
        nameEn: city.nameEn,
        taglineZh: city.taglineZh,
        taglineEn: city.taglineEn,
        countryCode: city.countryCode,
        provinceCode: city.provinceCode,
        motifKey: city.motifKey,
        firstVisitedAt: bucket.firstVisitedAt,
        visitCount: bucket.visitCount,
        normalizedRoute: matchingTrack ? normalizeTrackPoints(matchingTrack.points) : undefined
      }
    })
    .sort((a, b) => a.firstVisitedAt.localeCompare(b.firstVisitedAt))

  // 4. Special Milestones (Four Corners + Altitude + Geographic crossings + NYE abroad)
  let northVisit = snapshot.visits[0]
  let southVisit = snapshot.visits[0]
  let eastVisit = snapshot.visits[0]
  let westVisit = snapshot.visits[0]
  let highestAlt: { alt: number; label: string; date: string } | null = null
  let hasNorthern = false
  let hasSouthern = false
  let hasFarEast = false
  let hasFarWest = false
  let arcticVisit: { lat: number; label: string; date: string } | null = null
  let nyeAbroadVisit: { label: string; date: string } | null = null

  for (const v of snapshot.visits) {
    if (v.lat > northVisit.lat) northVisit = v
    if (v.lat < southVisit.lat) southVisit = v
    if (v.lng > eastVisit.lng) eastVisit = v
    if (v.lng < westVisit.lng) westVisit = v

    if (v.lat > 0.1) hasNorthern = true
    if (v.lat < -0.1) hasSouthern = true
    if (v.lng >= 120) hasFarEast = true
    if (v.lng <= -100) hasFarWest = true

    if (v.lat >= 66.56 && (!arcticVisit || v.lat > arcticVisit.lat)) {
      arcticVisit = { lat: v.lat, label: v.cityName, date: extractIsoDate(v.arrivedAt) }
    }

    if (typeof v.altitudeM === 'number' && (!highestAlt || v.altitudeM > highestAlt.alt)) {
      highestAlt = { alt: v.altitudeM, label: v.cityName, date: extractIsoDate(v.arrivedAt) }
    }

    const md = extractIsoDate(v.arrivedAt).slice(5, 10)
    if (v.countryCode.toUpperCase() !== issuerCountryCode && (md === '12-31' || md === '01-01')) {
      if (!nyeAbroadVisit) {
        nyeAbroadVisit = { label: v.cityName, date: extractIsoDate(v.arrivedAt) }
      }
    }
  }

  for (const track of snapshot.tracks) {
    for (const pt of track.points) {
      if (typeof pt.altitudeM === 'number' && (!highestAlt || pt.altitudeM > highestAlt.alt)) {
        highestAlt = {
          alt: pt.altitudeM,
          label: track.name,
          date: extractIsoDate(pt.timestamp ?? track.startedAt)
        }
      }
    }
  }

  const hasVisits = snapshot.visits.length > 0
  const fmtLat = (lat: number) => `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`
  const fmtLng = (lng: number) => `${Math.abs(lng).toFixed(2)}°${lng >= 0 ? 'E' : 'W'}`

  const specialMilestones: SpecialMilestoneStamp[] = [
    {
      id: 'milestone-north',
      kind: 'extreme_north',
      titleZh: '最北至',
      titleEn: 'Northernmost Point',
      valueLabel: hasVisits ? fmtLat(northVisit.lat) : '--',
      locationLabel: hasVisits ? northVisit.cityName : '--',
      achievedAt: hasVisits ? extractIsoDate(northVisit.arrivedAt) : undefined,
      unlocked: hasVisits
    },
    {
      id: 'milestone-south',
      kind: 'extreme_south',
      titleZh: '最南至',
      titleEn: 'Southernmost Point',
      valueLabel: hasVisits ? fmtLat(southVisit.lat) : '--',
      locationLabel: hasVisits ? southVisit.cityName : '--',
      achievedAt: hasVisits ? extractIsoDate(southVisit.arrivedAt) : undefined,
      unlocked: hasVisits
    },
    {
      id: 'milestone-east',
      kind: 'extreme_east',
      titleZh: '最东至',
      titleEn: 'Easternmost Point',
      valueLabel: hasVisits ? fmtLng(eastVisit.lng) : '--',
      locationLabel: hasVisits ? eastVisit.cityName : '--',
      achievedAt: hasVisits ? extractIsoDate(eastVisit.arrivedAt) : undefined,
      unlocked: hasVisits
    },
    {
      id: 'milestone-west',
      kind: 'extreme_west',
      titleZh: '最西至',
      titleEn: 'Westernmost Point',
      valueLabel: hasVisits ? fmtLng(westVisit.lng) : '--',
      locationLabel: hasVisits ? westVisit.cityName : '--',
      achievedAt: hasVisits ? extractIsoDate(westVisit.arrivedAt) : undefined,
      unlocked: hasVisits
    },
    {
      id: 'milestone-altitude',
      kind: 'highest_altitude',
      titleZh: '云端海拔',
      titleEn: 'Highest Altitude',
      valueLabel: highestAlt ? `${Math.round(highestAlt.alt)} m` : '--',
      locationLabel: highestAlt?.label ?? '--',
      achievedAt: highestAlt?.date,
      unlocked: Boolean(highestAlt && highestAlt.alt >= 500)
    },
    {
      id: 'milestone-equator',
      kind: 'crossed_equator',
      titleZh: '跨越赤道',
      titleEn: 'Equator Crosser',
      valueLabel: '0°00′',
      locationLabel: hasNorthern && hasSouthern ? 'N ↔ S' : '--',
      unlocked: hasNorthern && hasSouthern
    },
    {
      id: 'milestone-idl',
      kind: 'crossed_idl',
      titleZh: '跨越日界线',
      titleEn: 'Date Line Crosser',
      valueLabel: '180°',
      locationLabel: hasFarEast && hasFarWest ? 'Pacific Span' : '--',
      unlocked: hasFarEast && hasFarWest
    },
    {
      id: 'milestone-arctic',
      kind: 'arctic_circle',
      titleZh: '踏入北极圈',
      titleEn: 'Arctic Circle',
      valueLabel: arcticVisit ? fmtLat(arcticVisit.lat) : '66.56°N',
      locationLabel: arcticVisit?.label ?? '--',
      achievedAt: arcticVisit?.date,
      unlocked: Boolean(arcticVisit)
    },
    {
      id: 'milestone-nye',
      kind: 'new_years_eve_abroad',
      titleZh: '异国跨年',
      titleEn: 'New Year Abroad',
      valueLabel: nyeAbroadVisit?.date ?? '12/31',
      locationLabel: nyeAbroadVisit?.label ?? '--',
      achievedAt: nyeAbroadVisit?.date,
      unlocked: Boolean(nyeAbroadVisit)
    }
  ]

  // 5. Combo Stamp Sets (14)
  const visitedCitySet = new Set(cityBuckets.keys())
  const visitedProvSet = new Set(visitedProvinceMap.keys())

  const comboProgress: ComboStampProgress[] = COMBO_STAMP_SETS.map((set) => {
    const sourceSet =
      set.requiredType === 'city'
        ? visitedCitySet
        : set.requiredType === 'province'
          ? visitedProvSet
          : visitedCountryCodesAll
    const matchedIds = set.requiredIds.filter((id) => sourceSet.has(id))
    return {
      set,
      matchedIds,
      progressCount: matchedIds.length,
      totalRequired: set.minCountToUnlock,
      unlocked: matchedIds.length >= set.minCountToUnlock
    }
  })

  const unlockedMilestones = specialMilestones.filter((m) => m.unlocked).length
  const unlockedCombos = comboProgress.filter((c) => c.unlocked).length
  const totalUnlockedStamps =
    countryStamps.length +
    litProvinceCount +
    cityStamps.length +
    unlockedMilestones +
    unlockedCombos +
    snapshot.passport.customStamps.length

  return {
    issuerCountryCode,
    countryStamps,
    provinceSeals,
    litProvinceCount,
    cityStamps,
    specialMilestones,
    comboProgress,
    customStamps: snapshot.passport.customStamps,
    totalUnlockedStamps
  }
}
