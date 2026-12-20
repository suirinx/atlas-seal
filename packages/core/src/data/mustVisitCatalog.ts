import type { MustVisitManifestEntry, MustVisitSpot } from '../types'
import { MUST_VISIT_CHINA } from './mustVisitChina'
import { MUST_VISIT_WORLD } from './mustVisitWorld'

export { MUST_VISIT_CHINA, MUST_VISIT_WORLD }

export const MUST_VISIT_CATALOG: readonly MustVisitSpot[] = [...MUST_VISIT_CHINA, ...MUST_VISIT_WORLD]

export const MUST_VISIT_BY_ID: ReadonlyMap<string, MustVisitSpot> = new Map(
  MUST_VISIT_CATALOG.map((spot) => [spot.id, spot])
)

export const MUST_VISIT_MANIFEST: readonly MustVisitManifestEntry[] = MUST_VISIT_CATALOG.map((spot) => ({
  id: spot.id,
  group: spot.group,
  nameZh: spot.nameZh,
  nameEn: spot.nameEn,
  wikiTitle: spot.wikiTitle,
  photoFile: `${spot.id}.webp`
}))
