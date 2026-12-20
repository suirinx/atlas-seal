import { CITY_CATALOG } from '../data/cities'
import { COUNTRY_BY_CODE, COUNTRY_CATALOG } from '../data/countries'
import { MUST_VISIT_CATALOG } from '../data/mustVisitCatalog'
import { VISA_FREE_RULES } from '../data/visaFreeRules'
import { extractIsoDate, haversineKm } from '../geo'
import { generateEntityId } from '../schema'
import type {
  AppLocale,
  AtlasSealSnapshot,
  BlindBoxDuration,
  BlindBoxMood,
  BlindBoxTicket,
  ContinentCode,
  CountryInfo
} from '../types'
import { evaluateMustVisit } from './mustVisitEngine'

export const BLIND_BOX_DAILY_LIMIT = 3

export interface DrawBlindBoxOptions {
  duration: BlindBoxDuration
  mood: BlindBoxMood
  /**
   * Destination country scope:
   * - `undefined` or `'GLOBAL'` draws from a fair worldwide pool without home-country bias.
   * - Any 2-letter ISO-3166-1 alpha-2 country code (e.g. `'JP'`, `'KR'`, `'FR'`, `'CN'`) restricts candidates strictly to that country.
   */
  countryScope?: string
  now?: Date
  seed?: number
}

export interface BlindBoxCountryOption {
  code: string
  nameZh: string
  nameEn: string
  remainingCount: number
}

export type DrawBlindBoxResult =
  | {
      ok: true
      ticket: BlindBoxTicket
      remainingDrawsToday: number
      updatedDrawsByDate: Record<string, number>
    }
  | {
      ok: false
      reason: 'DAILY_LIMIT_REACHED' | 'NO_UNVISITED_CANDIDATES'
      remainingDrawsToday: number
    }

/**
 * Returns a contextual bilingual greeting aware of seasonal and major calendar holidays.
 */
export function getHolidayContextGreeting(date: Date, locale: AppLocale): string {
  const m = date.getMonth() + 1
  const d = date.getDate()
  const dayOfWeek = date.getDay()

  const pick = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)

  if ((m === 12 && d >= 28) || (m === 1 && d <= 3)) {
    return pick('新岁将启，拆一张开年远行登机牌吧。', 'A new year unfolds — tear open your first boarding pass of the season.')
  }
  if (m === 2 && d <= 18) {
    return pick('新春佳节，把一份奔赴山海的灵感装进行囊。', 'Spring Festival glow — unseal a fresh destination for the holiday.')
  }
  if (m === 4 && d >= 1 && d <= 7) {
    return pick('清明春和景明，正是踏青出走的好时节。', 'Clear spring skies — perfect weather to unbox a blooming escape.')
  }
  if (m === 5 && d >= 1 && d <= 5) {
    return pick('五一初夏微风，开启一段不期而遇的小长假。', 'Early summer breeze — unwrap a spontaneous holiday route.')
  }
  if (m === 9 && d >= 26 || (m === 10 && d <= 7)) {
    return pick('金秋黄金周在即，让盲盒为你挑一座秋色正浓之城。', 'Golden autumn awaits — let the parcel pick your next fall horizon.')
  }
  if (m === 12 && d >= 20 && d <= 26) {
    return pick('冬夜灯火温暖，拆一份雪国或暖阳的冬日私藏。', 'Winter lights shimmer — unbox a snowy ridge or sunlit island.')
  }
  if (dayOfWeek === 5 || dayOfWeek === 6 || dayOfWeek === 0) {
    return pick('周末铃声已响，拆开牛皮纸包裹，去一个未曾踏足的坐标。', 'Weekend mode on — tear open the kraft parcel for an uncharted coordinate.')
  }
  return pick('忙碌日常之间，拆一张通往未知山海的秘密登机牌。', 'Pause the routine — tear open a kraft boarding pass to somewhere new.')
}

interface CandidateDestination {
  targetType: 'must_visit' | 'city'
  targetId: string
  titleZh: string
  titleEn: string
  regionZh: string
  regionEn: string
  countryCode: string
  lat: number
  lng: number
  moods: BlindBoxMood[]
  baseDescZh: string
  baseDescEn: string
}

function categoryToMoods(cat: string): BlindBoxMood[] {
  switch (cat) {
    case 'heritage':
    case 'culture':
    case 'architecture':
      return ['culture', 'food']
    case 'mountain':
    case 'aurora':
    case 'desert':
      return ['adventure', 'nature']
    case 'island':
    case 'water':
      return ['healing', 'nature']
    case 'cityscape':
      return ['food', 'culture']
    case 'wildlife':
      return ['nature', 'adventure']
    default:
      return ['nature']
  }
}

const ACTIVITIES_BY_MOOD: Record<
  BlindBoxMood,
  { zh: [string, string]; en: [string, string]; taskZh: string; taskEn: string }
> = {
  culture: {
    zh: ['清晨趁人潮未至漫步核心古迹与老街巷', '寻访一处当地独立书店或手作博物馆并盖下纪念印'],
    en: ['Walk the historic quarter at dawn before the crowds arrive', 'Visit an independent local museum or bookshop and collect a keepsake'],
    taskZh: '与当地人聊一句关于这座城市最难忘的故事',
    taskEn: 'Ask a local for their favorite hidden corner and walk there'
  },
  nature: {
    zh: ['在黄金时刻守候一场山海日出或落日余晖', '沿一条 5 公里以上的自然步道记录一条专属轨迹'],
    en: ['Watch sunrise or golden-hour sunset from a scenic overlook', 'Record a 5 km+ nature walk as a fresh GPS track'],
    taskZh: '拍下一张没有路人的纯自然地貌特写收入画廊',
    taskEn: 'Capture one serene landscape frame for your spot gallery'
  },
  food: {
    zh: ['早起打卡本地人排队的传统早市与招牌风味', '入夜逛一次地道夜市或百年老馆尝两道时令小菜'],
    en: ['Start early at a neighborhood morning market for local specialties', 'Sample two seasonal dishes at a beloved night stall or heritage kitchen'],
    taskZh: '记录一道名字最特别的地方美食并写进到访笔记',
    taskEn: 'Log the most memorable regional dish in your visit journal'
  },
  healing: {
    zh: ['在水岸或山林咖啡馆放空两小时，不设闹钟慢游', '黄昏沿湖畔或海岸慢步听风，寄出一张时间胶囊明信片'],
    en: ['Unplug for two unhurried hours at a waterside café', 'Take a twilight stroll and write a time-capsule postcard to your future self'],
    taskZh: '关掉导航漫无目的地散步 30 分钟',
    taskEn: 'Wander for 30 minutes without checking turn-by-turn directions'
  },
  adventure: {
    zh: ['挑战一处高海拔观景点、峡谷栈道或越野风光带', '在无光害夜空下仰望银河或记录一次特别的海拔印记'],
    en: ['Climb to a dramatic ridge viewpoint, canyon trail, or coastal cliff', 'Log an unforgettable elevation or dark-sky stargazing moment'],
    taskZh: '在旅程最高点拍下当前经纬度与风的记忆',
    taskEn: 'Mark the highest point of the trip with a custom commemorative stamp'
  }
}

function buildItinerary(
  duration: BlindBoxDuration,
  titleZh: string,
  titleEn: string
): { zh: string[]; en: string[] } {
  if (duration === 'weekend') {
    return {
      zh: [
        `Day 1：抵达 ${titleZh}，老城/核心观景线慢游与暮色摄影`,
        `Day 2：清晨秘境打卡，品尝本地风味后从容返程`
      ],
      en: [
        `Day 1: Arrive in ${titleEn}, explore the iconic core and sunset views`,
        `Day 2: Early morning highlight visit, regional brunch, and relaxed return`
      ]
    }
  }
  if (duration === 'short_3_5') {
    return {
      zh: [
        `Day 1：抵达 ${titleZh}，熟悉街区肌理与夜色初体验`,
        `Day 2：全天深入标志性山水/人文核心，记录完整轨迹`,
        `Day 3：周边小众村落或博物馆延伸探索，品尝地道餐馆`,
        `Day 4：晨光补拍与手作纪念挑选，满载星篆印记返程`
      ],
      en: [
        `Day 1: Arrive in ${titleEn} and settle in with an evening walk`,
        `Day 2: Full-day immersion at the signature landmark with GPS track`,
        `Day 3: Venture to a nearby hidden village, café district, or museum`,
        `Day 4: Morning light photography and keepsake shopping before departure`
      ]
    }
  }
  return {
    zh: [
      `Day 1-2：抵达 ${titleZh} 适应节奏，深度漫游核心地标`,
      `Day 3-4：展开周边深度环线，串联自然奇观与在地风物`,
      `Day 5-6：放慢脚步体验慢生活、小众秘境与星夜摄影`,
      `Day 7+：整理旅途明信片与纪念章，画下完美句点`
    ],
    en: [
      `Days 1–2: Arrive in ${titleEn}, acclimatize, and explore signature sights`,
      `Days 3–4: Embark on a scenic regional loop linking nature and heritage`,
      `Days 5–6: Slow travel days for hidden trails, artisan food, and night skies`,
      `Day 7+: Curate your travel postcard and seal the journey in your passport`
    ]
  }
}

function makeSyntheticCountryCandidate(country: CountryInfo): CandidateDestination {
  return {
    targetType: 'city',
    targetId: `country-${country.code.toLowerCase()}`,
    titleZh: country.nameZh,
    titleEn: country.nameEn,
    regionZh: country.nameZh,
    regionEn: country.nameEn,
    countryCode: country.code,
    lat: country.lat,
    lng: country.lng,
    moods: ['culture', 'nature', 'food', 'healing', 'adventure'],
    baseDescZh: `探索 ${country.nameZh}（${country.nameEn}）的风土人文与未至山海`,
    baseDescEn: `Discover the landscapes, culture, and hidden corners of ${country.nameEn}`
  }
}

function stableTieHash(id: string): number {
  let hash = 2166136261
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function collectBlindBoxCandidateIndex(snapshot: AtlasSealSnapshot) {
  const mvEval = evaluateMustVisit(snapshot)
  const litMustVisitIds = new Set<string>()
  const visitedCountryCodes = new Set<string>()

  for (const status of [...mvEval.chinaSpots, ...mvEval.worldSpots]) {
    if (status.lit) {
      litMustVisitIds.add(status.spot.id)
      visitedCountryCodes.add(status.spot.countryCode.toUpperCase())
    }
  }
  const visitedCityIds = new Set<string>()
  for (const visit of snapshot.visits) {
    if (visit.cityId) visitedCityIds.add(visit.cityId)
    if (visit.countryCode) visitedCountryCodes.add(visit.countryCode.trim().toUpperCase())
  }

  const previouslyDrawnIds = new Set<string>()
  const drawnCountryCodes = new Set<string>()
  for (const ticket of snapshot.blindBox.tickets) {
    previouslyDrawnIds.add(ticket.targetId)
    if (ticket.countryCode) drawnCountryCodes.add(ticket.countryCode.trim().toUpperCase())
  }

  const byCountry = new Map<string, CandidateDestination[]>()
  const addCandidate = (candidate: CandidateDestination) => {
    const cc = candidate.countryCode.toUpperCase()
    const list = byCountry.get(cc)
    if (list) {
      list.push(candidate)
    } else {
      byCountry.set(cc, [candidate])
    }
  }

  for (const spot of MUST_VISIT_CATALOG) {
    if (litMustVisitIds.has(spot.id) || previouslyDrawnIds.has(spot.id)) continue
    addCandidate({
      targetType: 'must_visit',
      targetId: spot.id,
      titleZh: spot.nameZh,
      titleEn: spot.nameEn,
      regionZh: spot.regionZh,
      regionEn: spot.regionEn,
      countryCode: spot.countryCode,
      lat: spot.lat,
      lng: spot.lng,
      moods: categoryToMoods(spot.category),
      baseDescZh: spot.descriptionZh,
      baseDescEn: spot.descriptionEn
    })
  }

  for (const city of CITY_CATALOG) {
    if (visitedCityIds.has(city.id) || previouslyDrawnIds.has(city.id)) continue
    addCandidate({
      targetType: 'city',
      targetId: city.id,
      titleZh: city.nameZh,
      titleEn: city.nameEn,
      regionZh: city.nameZh,
      regionEn: city.nameEn,
      countryCode: city.countryCode,
      lat: city.lat,
      lng: city.lng,
      moods: city.moods,
      baseDescZh: city.taglineZh,
      baseDescEn: city.taglineEn
    })
  }

  return {
    byCountry,
    visitedCountryCodes,
    previouslyDrawnIds,
    drawnCountryCodes
  }
}

/**
 * Lists all countries from `COUNTRY_CATALOG` with their remaining unvisited/undrawn Blind Box
 * candidate counts, sorted by `remainingCount` descending then English country name ascending.
 */
export function getBlindBoxAvailableCountries(
  snapshot: AtlasSealSnapshot
): ReadonlyArray<BlindBoxCountryOption> {
  const { byCountry, visitedCountryCodes, previouslyDrawnIds, drawnCountryCodes } =
    collectBlindBoxCandidateIndex(snapshot)

  return COUNTRY_CATALOG.map((country) => {
    const catalogCount = byCountry.get(country.code)?.length ?? 0
    const synthId = `country-${country.code.toLowerCase()}`
    const canSynthesize =
      catalogCount === 0 &&
      !visitedCountryCodes.has(country.code) &&
      !drawnCountryCodes.has(country.code) &&
      !previouslyDrawnIds.has(synthId)
    return {
      code: country.code,
      nameZh: country.nameZh,
      nameEn: country.nameEn,
      remainingCount: catalogCount > 0 ? catalogCount : canSynthesize ? 1 : 0
    }
  }).sort((a, b) => {
    if (b.remainingCount !== a.remainingCount) return b.remainingCount - a.remainingCount
    return a.nameEn.localeCompare(b.nameEn)
  })
}

/**
 * Draws a kraft-paper Travel Blind Box boarding pass:
 * - Strictly excludes all visited spots & cities, plus already-drawn tickets (non-repeat)
 * - Enforces hard 3-draw daily cap
 * - Supports `countryScope`: `'GLOBAL'` (default, fair worldwide mix across continents/countries)
 *   or any ISO-3166-1 alpha-2 country code (with automatic `COUNTRY_CATALOG` synthesis if unvisited)
 * - Boosts wishlist items, mood matches, duration fit, and valid-visa / visa-free countries
 */
export function drawBlindBox(
  snapshot: AtlasSealSnapshot,
  options: DrawBlindBoxOptions
): DrawBlindBoxResult {
  const now = options.now ?? new Date()
  const todayKey = extractIsoDate(now.toISOString())
  const usedToday = snapshot.blindBox.drawsByDate[todayKey] ?? 0

  if (usedToday >= BLIND_BOX_DAILY_LIMIT) {
    return {
      ok: false,
      reason: 'DAILY_LIMIT_REACHED',
      remainingDrawsToday: 0
    }
  }

  const rawScope = options.countryScope?.trim().toUpperCase()
  const isGlobalScope = !rawScope || rawScope === 'GLOBAL'

  const { byCountry, visitedCountryCodes, previouslyDrawnIds, drawnCountryCodes } =
    collectBlindBoxCandidateIndex(snapshot)
  const wishlistSet = new Set(snapshot.mustVisit.wishlistIds)
  const homeCountry = snapshot.profile.homeCountryCode.trim().toUpperCase()

  // Determine visa-friendly country codes (home country + valid visas + visa-free/voa/eta)
  const easyCountries = new Set<string>([homeCountry])
  for (const visa of snapshot.visaVault.records) {
    if (visa.expiryDate >= todayKey) {
      easyCountries.add(visa.countryCode.toUpperCase())
    }
  }
  const rules = VISA_FREE_RULES[snapshot.profile.passportNationality] ?? []
  for (const rule of rules) {
    if (rule.policy === 'visa_free' || rule.policy === 'voa' || rule.policy === 'eta') {
      easyCountries.add(rule.destinationCode.toUpperCase())
    }
  }

  const candidates: CandidateDestination[] = []
  if (isGlobalScope) {
    for (const list of byCountry.values()) {
      candidates.push(...list)
    }
    if (candidates.length === 0) {
      for (const country of COUNTRY_CATALOG) {
        const synthId = `country-${country.code.toLowerCase()}`
        if (
          !visitedCountryCodes.has(country.code) &&
          !drawnCountryCodes.has(country.code) &&
          !previouslyDrawnIds.has(synthId)
        ) {
          candidates.push(makeSyntheticCountryCandidate(country))
        }
      }
    }
  } else {
    const scopedList = byCountry.get(rawScope)
    if (scopedList && scopedList.length > 0) {
      candidates.push(...scopedList)
    } else {
      const countryInfo = COUNTRY_BY_CODE.get(rawScope)
      const synthId = `country-${rawScope.toLowerCase()}`
      if (
        countryInfo &&
        !visitedCountryCodes.has(countryInfo.code) &&
        !drawnCountryCodes.has(countryInfo.code) &&
        !previouslyDrawnIds.has(synthId)
      ) {
        candidates.push(makeSyntheticCountryCandidate(countryInfo))
      }
    }
  }

  if (candidates.length === 0) {
    return {
      ok: false,
      reason: 'NO_UNVISITED_CANDIDATES',
      remainingDrawsToday: BLIND_BOX_DAILY_LIMIT - usedToday
    }
  }

  const homeCoords = snapshot.profile.homeCoords ?? { lat: 31.2304, lng: 121.4737 }
  const scored = candidates.map((c) => {
    let score = 10
    const cc = c.countryCode.toUpperCase()
    const isHomeCountry = cc === homeCountry
    const isWishlist = wishlistSet.has(c.targetId)
    const hasEasyEntry = easyCountries.has(cc)
    const distKm = haversineKm(homeCoords.lat, homeCoords.lng, c.lat, c.lng)

    if (isWishlist) score += 45
    if (c.moods.includes(options.mood)) score += 25

    if (isGlobalScope) {
      // Keep global mode fair across continents/countries without domestic dominance
      if (hasEasyEntry && !isHomeCountry) score += 10
      if (options.duration === 'weekend') {
        score += distKm <= 2800 ? 6 : 0
      } else if (options.duration === 'short_3_5') {
        score += distKm <= 6500 ? 6 : 2
      } else {
        score += distKm >= 2500 ? 8 : 2
      }
    } else {
      if (hasEasyEntry) score += 15
      if (options.duration === 'weekend') {
        score += distKm <= 1600 ? 15 : 0
      } else if (options.duration === 'short_3_5') {
        score += distKm <= 4500 ? 12 : 0
      } else {
        score += distKm >= 1500 ? 12 : 4
      }
    }

    return {
      candidate: c,
      score,
      isWishlist,
      hasEasyEntry,
      tieHash: stableTieHash(c.targetId)
    }
  })

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    return a.tieHash - b.tieHash
  })

  let topPool: typeof scored
  if (isGlobalScope) {
    // Build a fair, country- and continent-diversified global pool while keeping wishlist matches first
    const pool: typeof scored = []
    const usedIds = new Set<string>()
    const usedCountries = new Set<string>()

    // 1. Honor top wishlist items first (up to 4)
    for (const item of scored) {
      if (pool.length >= 4) break
      if (!item.isWishlist) continue
      pool.push(item)
      usedIds.add(item.candidate.targetId)
      usedCountries.add(item.candidate.countryCode.toUpperCase())
    }

    // 2. Pick top candidate per remaining country, grouped by continent, then interleave across continents
    const perContinent = new Map<ContinentCode, typeof scored>()
    for (const item of scored) {
      const cc = item.candidate.countryCode.toUpperCase()
      if (usedIds.has(item.candidate.targetId) || usedCountries.has(cc)) continue
      usedCountries.add(cc)
      const continent: ContinentCode = COUNTRY_BY_CODE.get(cc)?.continent ?? 'AS'
      const bucket = perContinent.get(continent)
      if (bucket) {
        bucket.push(item)
      } else {
        perContinent.set(continent, [item])
      }
    }

    const continentOrder: ContinentCode[] = ['EU', 'AS', 'NA', 'OC', 'SA', 'AF', 'AN']
    const GLOBAL_POOL_LIMIT = 24
    let addedInPass = true
    let passIdx = 0
    while (pool.length < GLOBAL_POOL_LIMIT && addedInPass) {
      addedInPass = false
      for (const continent of continentOrder) {
        if (pool.length >= GLOBAL_POOL_LIMIT) break
        const bucket = perContinent.get(continent)
        if (bucket && passIdx < bucket.length) {
          const next = bucket[passIdx]
          pool.push(next)
          usedIds.add(next.candidate.targetId)
          addedInPass = true
        }
      }
      passIdx += 1
    }

    // 3. Pad if fewer than 12 distinct countries remain
    if (pool.length < 12) {
      for (const item of scored) {
        if (pool.length >= 12) break
        if (usedIds.has(item.candidate.targetId)) continue
        pool.push(item)
        usedIds.add(item.candidate.targetId)
      }
    }

    topPool = pool
  } else {
    topPool = scored.slice(0, Math.min(12, scored.length))
  }

  const deterministicIdx =
    options.seed !== undefined
      ? Math.abs(Math.floor(options.seed)) % topPool.length
      : (now.getDate() * 7 + usedToday * 3 + snapshot.blindBox.tickets.length * 5) % topPool.length
  const picked = topPool[deterministicIdx]

  const moodBundle = ACTIVITIES_BY_MOOD[options.mood]
  const itinerary = buildItinerary(options.duration, picked.candidate.titleZh, picked.candidate.titleEn)

  const reasonPartsZh: string[] = []
  const reasonPartsEn: string[] = []
  if (picked.isWishlist) {
    reasonPartsZh.push('来自你的想去清单')
    reasonPartsEn.push('From your personal wishlist')
  }
  if (picked.hasEasyEntry && picked.candidate.countryCode !== snapshot.profile.homeCountryCode) {
    reasonPartsZh.push('免签/持有有效签证，说走就走')
    reasonPartsEn.push('Visa-friendly or covered by your valid visa')
  }
  reasonPartsZh.push(picked.candidate.baseDescZh)
  reasonPartsEn.push(picked.candidate.baseDescEn)

  const ticket: BlindBoxTicket = {
    id: generateEntityId('bbox'),
    drawnAt: now.toISOString(),
    targetType: picked.candidate.targetType,
    targetId: picked.candidate.targetId,
    titleZh: picked.candidate.titleZh,
    titleEn: picked.candidate.titleEn,
    regionZh: picked.candidate.regionZh,
    regionEn: picked.candidate.regionEn,
    countryCode: picked.candidate.countryCode,
    lat: picked.candidate.lat,
    lng: picked.candidate.lng,
    duration: options.duration,
    mood: options.mood,
    reasonZh: reasonPartsZh.join(' · '),
    reasonEn: reasonPartsEn.join(' · '),
    itineraryZh: itinerary.zh,
    itineraryEn: itinerary.en,
    activitiesZh: moodBundle.zh,
    activitiesEn: moodBundle.en,
    miniTaskZh: moodBundle.taskZh,
    miniTaskEn: moodBundle.taskEn,
    status: 'active'
  }

  const nextUsed = usedToday + 1
  return {
    ok: true,
    ticket,
    remainingDrawsToday: Math.max(0, BLIND_BOX_DAILY_LIMIT - nextUsed),
    updatedDrawsByDate: {
      ...snapshot.blindBox.drawsByDate,
      [todayKey]: nextUsed
    }
  }
}

/**
 * Checks whether any active Blind Box ticket has been fulfilled by a subsequent visit or track
 * within 35 km, returning arrival matches to stamp arrival postmarks.
 */
export function checkBlindBoxArrivals(
  snapshot: AtlasSealSnapshot
): Array<{ ticketId: string; arrivedAt: string }> {
  const matches: Array<{ ticketId: string; arrivedAt: string }> = []
  for (const ticket of snapshot.blindBox.tickets) {
    if (ticket.status !== 'active') continue
    const drawnDate = extractIsoDate(ticket.drawnAt)

    let arrivalDate: string | null = null
    for (const visit of snapshot.visits) {
      const vDate = extractIsoDate(visit.arrivedAt)
      if (vDate < drawnDate) continue
      if (haversineKm(ticket.lat, ticket.lng, visit.lat, visit.lng) <= 35) {
        if (!arrivalDate || vDate < arrivalDate) arrivalDate = vDate
      }
    }
    if (!arrivalDate) {
      for (const track of snapshot.tracks) {
        const tDate = extractIsoDate(track.startedAt)
        if (tDate < drawnDate) continue
        if (track.points.some((pt) => haversineKm(ticket.lat, ticket.lng, pt.lat, pt.lng) <= 35)) {
          arrivalDate = tDate
          break
        }
      }
    }
    if (arrivalDate) {
      matches.push({ ticketId: ticket.id, arrivedAt: arrivalDate })
    }
  }
  return matches
}
