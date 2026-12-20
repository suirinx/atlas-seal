import { useMemo, useState } from 'react'
import type {
  AppLocale,
  ParallelCompareResult,
  ParallelFootprintCard,
  ParallelOverlapItem
} from '@atlas-seal/core'
import { WorldVectorMap, type MapArc, type MapPin, type MapRegionPreset } from '../../components/WorldVectorMap'
import { tr } from '../sync/kit'

export interface OverlapMapCanvasProps {
  myCard: ParallelFootprintCard
  friendCard: ParallelFootprintCard | null
  friendAlias: string
  compareResult: ParallelCompareResult | null
  selectedOverlapId: string | null
  onSelectOverlap: (item: ParallelOverlapItem) => void
  locale: AppLocale
}

const REGION_OPTIONS: Array<{ key: MapRegionPreset; zh: string; en: string }> = [
  { key: 'world', zh: '世界', en: 'World' },
  { key: 'china', zh: '中国', en: 'China' },
  { key: 'asia', zh: '亚洲', en: 'Asia' },
  { key: 'europe', zh: '欧洲', en: 'Europe' },
  { key: 'americas', zh: '美洲', en: 'Americas' }
]

/**
 * Resonance dark-sky map plotting my quantized daily cells (gold), friend's daily cells (cyan),
 * and glowing dual-color pins & arcs across all 3 parallel overlap categories.
 */
export function OverlapMapCanvas({
  myCard,
  friendCard,
  friendAlias,
  compareResult,
  selectedOverlapId,
  onSelectOverlap,
  locale
}: OverlapMapCanvasProps) {
  const [region, setRegion] = useState<MapRegionPreset>('world')

  const allOverlaps = useMemo(() => {
    if (!compareResult) return [] as ParallelOverlapItem[]
    return [
      ...compareResult.brushedPast,
      ...compareResult.sameDayCity,
      ...compareResult.crossTimeSamePlace
    ]
  }, [compareResult])

  const overlapById = useMemo(() => {
    const map = new Map<string, ParallelOverlapItem>()
    for (const item of allOverlaps) map.set(item.id, item)
    return map
  }, [allOverlaps])

  const { pins, arcs, highlightedCountries } = useMemo(() => {
    const outPins: MapPin[] = []
    const outArcs: MapArc[] = []
    const countries = new Set<string>()
    const seenMy = new Set<string>()
    const seenFriend = new Set<string>()

    for (const c of myCard.dailyCells) {
      if (c.countryCode) countries.add(c.countryCode)
      const k = `${c.latCell}:${c.lngCell}`
      if (seenMy.has(k) || seenMy.size >= 80) continue
      seenMy.add(k)
      outPins.push({
        id: `my-${k}`,
        lat: c.centerLat,
        lng: c.centerLng,
        color: '#E5B95C',
        lit: false,
        size: 'sm',
        shape: 'dot',
        label: tr(locale, '我的足迹网格', 'My footprint cell'),
        sublabel: c.date
      })
    }

    if (friendCard) {
      for (const c of friendCard.dailyCells) {
        if (c.countryCode) countries.add(c.countryCode)
        const k = `${c.latCell}:${c.lngCell}`
        if (seenFriend.has(k) || seenFriend.size >= 80) continue
        seenFriend.add(k)
        outPins.push({
          id: `fr-${k}`,
          lat: c.centerLat,
          lng: c.centerLng,
          color: '#5FD3E0',
          lit: false,
          size: 'sm',
          shape: 'dot',
          label: friendAlias,
          sublabel: c.date
        })
      }
    }

    // Highlight overlap resonance pins
    for (const ov of allOverlaps) {
      const color =
        ov.kind === 'brushed_past'
          ? '#F08A78'
          : ov.kind === 'same_day_city'
            ? '#E5B95C'
            : '#5FD3E0'
      outPins.push({
        id: ov.id,
        lat: ov.lat,
        lng: ov.lng,
        color,
        lit: true,
        size: ov.kind === 'brushed_past' ? 'lg' : 'md',
        shape: ov.kind === 'cross_time_same_place' ? 'ring' : 'star',
        pulse: ov.kind === 'brushed_past',
        label: locale === 'zh-CN' ? ov.labelZh : ov.labelEn,
        sublabel: ov.dateA === ov.dateB ? ov.dateA : `${ov.dateA} / ${ov.dateB}`
      })
    }

    // Connect sequential overlap points with glowing resonance arcs
    for (let i = 1; i < allOverlaps.length && i < 16; i += 1) {
      const prev = allOverlaps[i - 1]
      const cur = allOverlaps[i]
      if (Math.abs(prev.lat - cur.lat) < 0.05 && Math.abs(prev.lng - cur.lng) < 0.05) continue
      outArcs.push({
        id: `arc-${prev.id}-${cur.id}`,
        fromLat: prev.lat,
        fromLng: prev.lng,
        toLat: cur.lat,
        toLng: cur.lng,
        color: cur.kind === 'brushed_past' ? '#F08A78' : i % 2 === 0 ? '#E5B95C' : '#5FD3E0',
        dashed: true
      })
    }

    return {
      pins: outPins,
      arcs: outArcs,
      highlightedCountries: Array.from(countries)
    }
  }, [myCard, friendCard, friendAlias, allOverlaps, locale])

  return (
    <div className="asf-stack" style={{ gap: 10 }} data-testid="parallel-resonance-map">
      <div className="asf-row-between">
        <div className="asf-row" role="group" aria-label={tr(locale, '地图视野', 'Map Region')}>
          {REGION_OPTIONS.map((opt) => (
            <button
              key={opt.key}
              type="button"
              className="asf-chip"
              aria-pressed={region === opt.key}
              onClick={() => setRegion(opt.key)}
            >
              {locale === 'zh-CN' ? opt.zh : opt.en}
            </button>
          ))}
        </div>
        <div className="asf-row asf-small">
          <span className="asf-badge asf-badge-accent">{tr(locale, '金 · 我的轨迹 / 同天同城', 'Gold · Mine / Same Day')}</span>
          <span className="asf-badge asf-badge-cyan">{tr(locale, '青 · 好友轨迹 / 跨时空', 'Cyan · Friend / Cross-Time')}</span>
          <span className="asf-badge asf-badge-danger">{tr(locale, '朱红 · 同小时擦肩', 'Cinnabar · Brushed Past')}</span>
        </div>
      </div>

      <WorldVectorMap
        highlightedCountries={highlightedCountries}
        pins={pins}
        arcs={arcs}
        region={region}
        height={340}
        selectedPinId={selectedOverlapId}
        onPinClick={(pin) => {
          const found = overlapById.get(pin.id)
          if (found) onSelectOverlap(found)
        }}
        ariaLabel={tr(locale, '平行足迹共振地图', 'Parallel Footprints resonance map')}
      />
    </div>
  )
}
