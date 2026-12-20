import { MUST_VISIT_CHINA, MUST_VISIT_WORLD } from '../data/mustVisitCatalog'
import { extractIsoDate, haversineKm } from '../geo'
import type {
  AtlasSealSnapshot,
  MustVisitEvaluation,
  MustVisitSpot,
  MustVisitSpotStatus
} from '../types'

interface TierDefinition {
  min: number
  titleZh: string
  titleEn: string
  subtitleZh: string
  subtitleEn: string
}

const CHINA_TIERS: readonly TierDefinition[] = [
  { min: 100, titleZh: '九州圆满 · 锦绣山河', titleEn: 'Grand Master of China 100', subtitleZh: '百处山海皆成亲历，星图已然满辉', subtitleEn: 'All 100 iconic Chinese wonders illuminated across your star atlas' },
  { min: 70, titleZh: '行遍九州', titleEn: 'Master Explorer of China', subtitleZh: '山川湖海多已入画，余下秘境静候启程', subtitleEn: 'Most of the great peaks and ancient cities live in your memory' },
  { min: 40, titleZh: '山海知音', titleEn: 'Seasoned China Traveler', subtitleZh: '半壁风物尽收眼底，每一次出发都更从容', subtitleEn: 'Nearly half the grand landmarks have greeted your footsteps' },
  { min: 15, titleZh: '万里初成', titleEn: 'Rising Wayfarer', subtitleZh: '星火渐连成线，南北风物正在铺展开来', subtitleEn: 'Constellations of mountains and ancient towns are taking shape' },
  { min: 1, titleZh: '初启星图', titleEn: 'First Stars Lit', subtitleZh: '第一颗星辰已亮起，远方正等待你的印记', subtitleEn: 'Your first golden stars have awakened on the nocturnal chart' },
  { min: 0, titleZh: '未启征程', titleEn: 'Uncharted Atlas', subtitleZh: '导入照片或打卡第一站，点亮你的第一颗星', subtitleEn: 'Import photos or check in to light your very first star' }
]

const WORLD_TIERS: readonly TierDefinition[] = [
  { min: 100, titleZh: '寰宇大满贯', titleEn: 'World 100 Grandmaster', subtitleZh: '六大洲百处奇迹尽数点亮，致敬无畏旅人', subtitleEn: 'All 100 world wonders illuminated across six continents' },
  { min: 60, titleZh: '世界行吟者', titleEn: 'Global Odyssey Chronicler', subtitleZh: '跨越洋流与经纬，地球已是熟悉的故乡', subtitleEn: 'Across oceans and meridians, the world feels like home' },
  { min: 25, titleZh: '远洋星航者', titleEn: 'Intercontinental Voyager', subtitleZh: '从古城到极光，视野正不断延伸向地平线', subtitleEn: 'From timeless temples to auroras, your horizons keep widening' },
  { min: 10, titleZh: '跨越山海', titleEn: 'Horizon Seeker', subtitleZh: '十余处世界奇观已在星图闪耀金芒', subtitleEn: 'Over a dozen world wonders now glow gold on your map' },
  { min: 1, titleZh: '初探寰宇', titleEn: 'First World Stars', subtitleZh: '你已迈出探索世界百景的第一步', subtitleEn: 'Your first steps across the World 100 have begun' },
  { min: 0, titleZh: '待启航线', titleEn: 'Awaiting Departure', subtitleZh: '点亮第一处海外奇观，开启环球星图', subtitleEn: 'Light your first international landmark to start your global atlas' }
]

function resolveTier(count: number, tiers: readonly TierDefinition[]) {
  for (let i = 0; i < tiers.length; i += 1) {
    if (count >= tiers[i].min) {
      return {
        tierIndex: tiers.length - 1 - i,
        titleZh: tiers[i].titleZh,
        titleEn: tiers[i].titleEn,
        subtitleZh: tiers[i].subtitleZh,
        subtitleEn: tiers[i].subtitleEn
      }
    }
  }
  const last = tiers[tiers.length - 1]
  return {
    tierIndex: 0,
    titleZh: last.titleZh,
    titleEn: last.titleEn,
    subtitleZh: last.subtitleZh,
    subtitleEn: last.subtitleEn
  }
}

function matchSpotByFootprints(
  spot: Pick<MustVisitSpot, 'lat' | 'lng' | 'radiusKm'>,
  snapshot: AtlasSealSnapshot
): { visitedAt: string; visitId?: string; photoIds: string[] } | null {
  let bestDate: string | null = null
  let bestVisitId: string | undefined
  const photos = new Set<string>()

  for (const visit of snapshot.visits) {
    if (haversineKm(spot.lat, spot.lng, visit.lat, visit.lng) <= spot.radiusKm) {
      const date = extractIsoDate(visit.arrivedAt)
      if (!bestDate || date < bestDate) {
        bestDate = date
        bestVisitId = visit.id
      }
      for (const pid of visit.photoIds) photos.add(pid)
    }
  }

  for (const track of snapshot.tracks) {
    const step = Math.max(1, Math.floor(track.points.length / 200))
    for (let i = 0; i < track.points.length; i += step) {
      const pt = track.points[i]
      if (haversineKm(spot.lat, spot.lng, pt.lat, pt.lng) <= spot.radiusKm) {
        const date = extractIsoDate(pt.timestamp ?? track.startedAt)
        if (!bestDate || date < bestDate) {
          bestDate = date
        }
        break
      }
    }
  }

  if (!bestDate) return null
  return { visitedAt: bestDate, visitId: bestVisitId, photoIds: [...photos] }
}

/**
 * Evaluates all 200 Must-Visit spots (China 100 + World 100) plus user custom spots:
 * - Auto-lights spots matched within radiusKm by any visit or track point
 * - Merges manual "I've been here" check-ins and user photo galleries
 * - Computes newly lit spot IDs, wishlist state, nearest unvisited next stop, and bilingual tiers
 */
export function evaluateMustVisit(
  snapshot: AtlasSealSnapshot,
  userLocation?: { lat: number; lng: number }
): MustVisitEvaluation {
  const origin = userLocation ?? snapshot.profile.homeCoords
  const wishlistSet = new Set(snapshot.mustVisit.wishlistIds)
  const lastSeenSet = new Set(snapshot.mustVisit.lastSeenLitIds)
  const newlyLitIds: string[] = []

  const evaluateSpot = (spot: MustVisitSpot): MustVisitSpotStatus => {
    const autoMatch = matchSpotByFootprints(spot, snapshot)
    const manualCheckin = snapshot.mustVisit.checkins[spot.id]
    const autoLit = Boolean(autoMatch)
    const manualLit = Boolean(manualCheckin)
    const lit = autoLit || manualLit

    if (lit && !lastSeenSet.has(spot.id)) {
      newlyLitIds.push(spot.id)
    }

    const photoIds = new Set<string>()
    if (autoMatch) {
      for (const pid of autoMatch.photoIds) photoIds.add(pid)
    }
    if (manualCheckin) {
      for (const pid of manualCheckin.photoIds) photoIds.add(pid)
    }

    const visitedAt = manualCheckin?.visitedAt
      ? extractIsoDate(manualCheckin.visitedAt)
      : autoMatch?.visitedAt

    const distanceKmFromUser = origin
      ? Math.round(haversineKm(origin.lat, origin.lng, spot.lat, spot.lng) * 10) / 10
      : undefined

    return {
      spot,
      lit,
      autoLit,
      manualLit,
      wishlisted: wishlistSet.has(spot.id),
      visitedAt,
      visitId: autoMatch?.visitId,
      note: manualCheckin?.note,
      photoIds: [...photoIds],
      distanceKmFromUser
    }
  }

  const chinaSpots = MUST_VISIT_CHINA.map(evaluateSpot)
  const worldSpots = MUST_VISIT_WORLD.map(evaluateSpot)

  const customSpots = snapshot.mustVisit.customSpots.map((spot) => {
    const autoMatch = matchSpotByFootprints(spot, snapshot)
    const manualCheckin = snapshot.mustVisit.checkins[spot.id]
    const lit = Boolean(autoMatch || manualCheckin)
    const photos = new Set<string>()
    if (spot.photoId) photos.add(spot.photoId)
    if (manualCheckin) {
      for (const pid of manualCheckin.photoIds) photos.add(pid)
    }
    if (autoMatch) {
      for (const pid of autoMatch.photoIds) photos.add(pid)
    }
    return {
      spot,
      lit,
      visitedAt: manualCheckin?.visitedAt ?? autoMatch?.visitedAt,
      note: manualCheckin?.note,
      photoIds: [...photos]
    }
  })

  const chinaLitCount = chinaSpots.filter((s) => s.lit).length
  const worldLitCount = worldSpots.filter((s) => s.lit).length
  const totalLitCount = chinaLitCount + worldLitCount

  // Nearest unvisited next stop from user location (or home coords)
  let nearestNextStop: MustVisitSpotStatus | null = null
  if (origin) {
    const allUnvisited = [...chinaSpots, ...worldSpots].filter(
      (s) => !s.lit && s.distanceKmFromUser !== undefined
    )
    allUnvisited.sort((a, b) => (a.distanceKmFromUser ?? Infinity) - (b.distanceKmFromUser ?? Infinity))
    nearestNextStop = allUnvisited[0] ?? null
  }

  return {
    chinaSpots,
    worldSpots,
    customSpots,
    chinaLitCount,
    worldLitCount,
    totalLitCount,
    newlyLitIds,
    wishlistSpotIds: [...wishlistSet],
    nearestNextStop,
    chinaTier: resolveTier(chinaLitCount, CHINA_TIERS),
    worldTier: resolveTier(worldLitCount, WORLD_TIERS)
  }
}
