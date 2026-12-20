import { Suspense, lazy, useMemo, useState } from 'react'
import {
  Compass,
  Globe,
  ListChecks,
  Map as MapIcon,
  Plus,
  Route,
  Search,
  Sparkles
} from 'lucide-react'
import {
  CHINA_SPAN_KM,
  COUNTRY_CATALOG,
  EARTH_CIRCUMFERENCE_KM,
  haversineKm,
  t,
  type AtlasSealSnapshot,
  type ContinentCode
} from '@atlas-seal/core'
import { WorldVectorMap, type MapArc, type MapPin } from '../../components/WorldVectorMap'
import { useAtlas } from '../../context/AtlasContext'
import { GpsRecorderBar } from '../intake/GpsRecorderBar'
import {
  NocturnalGlobeCanvas,
  type GlobeCityPoint,
  type GlobeFlightArc
} from './NocturnalGlobeCanvas'

const CountryDetailModal = lazy(() =>
  import('./CountryDetailModal').then((m) => ({ default: m.CountryDetailModal }))
)
const TrackManagerModal = lazy(() =>
  import('./TrackManagerModal').then((m) => ({ default: m.TrackManagerModal }))
)

const TOTAL_WORLD_COUNTRIES = COUNTRY_CATALOG.length
const TOTAL_CHINA_PREFECTURES = 361

function evaluateGlobePersona(hourly: readonly number[]) {
  const total = hourly.reduce((a, b) => a + b, 0)
  if (total === 0) {
    return { titleZh: '启程待发的星旅人', titleEn: 'Horizon Seeker' }
  }
  const morning = hourly.slice(5, 11).reduce((a, b) => a + b, 0)
  const midday = hourly.slice(11, 17).reduce((a, b) => a + b, 0)
  const twilight = hourly.slice(17, 22).reduce((a, b) => a + b, 0)
  const night =
    hourly.slice(22, 24).reduce((a, b) => a + b, 0) +
    hourly.slice(0, 5).reduce((a, b) => a + b, 0)

  const maxBucket = Math.max(morning, midday, twilight, night)
  if (maxBucket === morning) {
    return { titleZh: '追光晨行者', titleEn: 'Dawn Chaser' }
  }
  if (maxBucket === twilight) {
    return { titleZh: '暮色漫游者', titleEn: 'Twilight Wanderer' }
  }
  if (maxBucket === night) {
    return { titleZh: '星夜提灯人', titleEn: 'Starlit Lantern Traveler' }
  }
  return { titleZh: '山海日行家', titleEn: 'Sunlit Explorer' }
}

/**
 * Lightweight HUD overview stats for the initial Globe screen.
 * Mirrors `computeTravelStats` without pulling Must-Visit/Passport/Parallel/Milestone engines into the initial bundle.
 */
function computeGlobeOverviewStats(snapshot: AtlasSealSnapshot) {
  const visitedCountries = new Set<string>()
  const visitedProvinces = new Set<string>()
  const visitedChinaCities = new Set<string>()
  const hourlyDistribution = Array.from({ length: 24 }, () => 0)

  const sortedVisits = snapshot.visits.slice().sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt))

  let interVisitKm = 0
  for (let i = 0; i < sortedVisits.length; i += 1) {
    const v = sortedVisits[i]
    const cc = v.countryCode.toUpperCase()
    visitedCountries.add(cc)

    const provCode =
      v.provinceCode?.toUpperCase() ?? (cc === 'HK' || cc === 'MO' || cc === 'TW' ? cc : undefined)
    if (provCode) {
      visitedProvinces.add(provCode)
    }

    if (cc === 'CN' || cc === 'HK' || cc === 'MO' || cc === 'TW') {
      visitedChinaCities.add(v.cityId ?? `${cc}:${v.cityName}`)
    }

    const hourMatch = /[T ](\d{2})/.exec(v.arrivedAt)
    if (hourMatch) {
      const h = Number.parseInt(hourMatch[1], 10)
      if (h >= 0 && h < 24) hourlyDistribution[h] += 1
    } else {
      hourlyDistribution[10 + (i % 8)] += 1
    }

    if (i > 0) {
      const prev = sortedVisits[i - 1]
      interVisitKm += haversineKm(prev.lat, prev.lng, v.lat, v.lng)
    }
  }

  let trackKm = 0
  for (const track of snapshot.tracks) {
    trackKm += track.distanceKm
    for (const pt of track.points) {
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

  return {
    worldCountriesVisited: visitedCountries.size,
    worldCountriesTotal: TOTAL_WORLD_COUNTRIES,
    worldExplorePercent: Number(((visitedCountries.size / TOTAL_WORLD_COUNTRIES) * 100).toFixed(1)),
    chinaPrefecturesVisited: visitedChinaCities.size,
    chinaPrefecturesTotal: TOTAL_CHINA_PREFECTURES,
    chinaExplorePercent: Number(
      ((visitedChinaCities.size / TOTAL_CHINA_PREFECTURES) * 100).toFixed(1)
    ),
    chinaProvincesVisited: visitedProvinces.size,
    totalDistanceKm,
    earthLaps: Number((totalDistanceKm / EARTH_CIRCUMFERENCE_KM).toFixed(2)),
    chinaCrossings: Number((totalDistanceKm / CHINA_SPAN_KM).toFixed(2)),
    persona: evaluateGlobePersona(hourlyDistribution)
  }
}

const CONTINENT_OPTIONS: ReadonlyArray<{ code: ContinentCode | 'ALL'; zh: string; en: string }> = [
  { code: 'ALL', zh: '全部大洲', en: 'All' },
  { code: 'AS', zh: '亚洲', en: 'Asia' },
  { code: 'EU', zh: '欧洲', en: 'Europe' },
  { code: 'NA', zh: '北美洲', en: 'N. America' },
  { code: 'SA', zh: '南美洲', en: 'S. America' },
  { code: 'AF', zh: '非洲', en: 'Africa' },
  { code: 'OC', zh: '大洋洲', en: 'Oceania' },
  { code: 'AN', zh: '南极洲', en: 'Antarctica' }
]

export function GlobeFootprintsView() {
  const {
    displaySnapshot,
    locale,
    theme,
    setIntakeModalOpen
  } = useAtlas()

  const [mapMode, setMapMode] = useState<'globe' | 'flat'>('globe')
  const [scope, setScope] = useState<'world' | 'china'>('world')
  const [continent, setContinent] = useState<ContinentCode | 'ALL'>('ALL')
  const [visitedOnly, setVisitedOnly] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCountry, setSelectedCountry] = useState<string | null>(null)
  const [trackManagerOpen, setTrackManagerOpen] = useState(false)

  const stats = useMemo(() => computeGlobeOverviewStats(displaySnapshot), [displaySnapshot])

  const visitsByCountry = useMemo(() => {
    const map = new Map<string, number>()
    for (const v of displaySnapshot.visits) {
      map.set(v.countryCode, (map.get(v.countryCode) ?? 0) + 1)
    }
    return map
  }, [displaySnapshot.visits])

  const visitedCountryCodes = useMemo(() => Array.from(visitsByCountry.keys()), [visitsByCountry])

  const { cityPoints, globeArcs, mapPins, mapArcs } = useMemo(() => {
    const sortedVisits = displaySnapshot.visits
      .slice()
      .sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt))

    const uniqueCities = new Map<string, GlobeCityPoint>()
    for (const v of sortedVisits) {
      const key = v.cityId ?? `${v.countryCode}:${v.cityName}`
      if (!uniqueCities.has(key)) {
        uniqueCities.set(key, {
          id: v.id,
          lat: v.lat,
          lng: v.lng,
          label: v.cityName,
          countryCode: v.countryCode
        })
      }
    }

    const gArcs: GlobeFlightArc[] = []
    const mArcs: MapArc[] = []
    for (let i = 1; i < sortedVisits.length; i++) {
      const prev = sortedVisits[i - 1]
      const cur = sortedVisits[i]
      if (Math.hypot(cur.lat - prev.lat, cur.lng - prev.lng) < 0.4) continue
      const id = `arc-${prev.id}-${cur.id}`
      gArcs.push({
        id,
        fromLat: prev.lat,
        fromLng: prev.lng,
        toLat: cur.lat,
        toLng: cur.lng
      })
      mArcs.push({
        id,
        fromLat: prev.lat,
        fromLng: prev.lng,
        toLat: cur.lat,
        toLng: cur.lng
      })
    }

    const pts = Array.from(uniqueCities.values())
    const pins: MapPin[] = pts.map((pt) => ({
      id: pt.id,
      lat: pt.lat,
      lng: pt.lng,
      label: pt.label,
      lit: true,
      shape: 'star',
      size: 'md'
    }))

    return { cityPoints: pts, globeArcs: gArcs, mapPins: pins, mapArcs: mArcs }
  }, [displaySnapshot.visits])

  const filteredCountries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return COUNTRY_CATALOG.filter((country) => {
      if (continent !== 'ALL' && country.continent !== continent) return false
      if (visitedOnly && !visitsByCountry.has(country.code)) return false
      if (!q) return true
      return (
        country.nameZh.toLowerCase().includes(q) ||
        country.nameEn.toLowerCase().includes(q) ||
        country.code.toLowerCase().includes(q) ||
        country.nativeStampName.toLowerCase().includes(q)
      )
    }).sort((a, b) => {
      const aVisited = visitsByCountry.get(a.code) ?? 0
      const bVisited = visitsByCountry.get(b.code) ?? 0
      if (aVisited !== bVisited) return bVisited - aVisited
      return locale === 'zh-CN'
        ? a.nameZh.localeCompare(b.nameZh, 'zh-CN')
        : a.nameEn.localeCompare(b.nameEn, 'en-US')
    })
  }, [continent, visitedOnly, searchQuery, visitsByCountry, locale])

  const activePercent = scope === 'world' ? stats.worldExplorePercent : stats.chinaExplorePercent

  return (
    <div className="as-page" data-testid="globe-footprints-view">
      {/* Page Header */}
      <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 12 }}>
        <div className="as-stack" style={{ gap: 3 }}>
          <span className="as-eyebrow">
            {locale === 'zh-CN' ? '足迹总览' : 'GLOBAL FOOTPRINTS'}
          </span>
          <h1 className="as-page-title">{t(locale, 'globe.title')}</h1>
        </div>

        <div className="as-row-wrap">
          <div className="as-segmented" role="tablist" aria-label={locale === 'zh-CN' ? '地图投影模式' : 'Map projection'}>
            <button
              type="button"
              role="tab"
              aria-selected={mapMode === 'globe'}
              onClick={() => setMapMode('globe')}
            >
              <Globe size={15} aria-hidden="true" />
              <span>{locale === 'zh-CN' ? '3D 地球' : '3D Globe'}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mapMode === 'flat'}
              onClick={() => setMapMode('flat')}
            >
              <MapIcon size={15} aria-hidden="true" />
              <span>{locale === 'zh-CN' ? '星图展开' : 'Flat Map'}</span>
            </button>
          </div>

          <button
            type="button"
            className="as-btn as-btn-sm"
            onClick={() => setTrackManagerOpen(true)}
            data-testid="globe-manage-tracks-btn"
            title={
              locale === 'zh-CN'
                ? `轨迹管理（${displaySnapshot.tracks.length} 条轨迹，${displaySnapshot.visits.length} 条足迹）`
                : `Manage Tracks (${displaySnapshot.tracks.length} tracks, ${displaySnapshot.visits.length} visits)`
            }
          >
            <ListChecks size={15} aria-hidden="true" />
            <span>{locale === 'zh-CN' ? '轨迹管理' : 'Manage Tracks'}</span>
            <span className="as-badge as-tnum">
              {displaySnapshot.tracks.length + displaySnapshot.visits.length}
            </span>
          </button>

          <button
            type="button"
            className="as-btn as-btn-primary as-btn-sm"
            onClick={() => setIntakeModalOpen(true)}
          >
            <Plus size={15} aria-hidden="true" />
            <span>{t(locale, 'nav.intake')}</span>
          </button>
        </div>
      </div>

      {/* Hero Globe / Map + Exploration Metrics */}
      <div
        style={{
          display: 'grid',
          gap: 16,
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))'
        }}
      >
        <div style={{ gridColumn: 'span 1', minWidth: 0 }}>
          {mapMode === 'globe' ? (
            <NocturnalGlobeCanvas
              visitedCountryCodes={visitedCountryCodes}
              cityPoints={cityPoints}
              arcs={globeArcs}
              selectedCountryCode={selectedCountry}
              theme={theme}
              locale={locale}
              height={370}
              onCountryClick={(code) => setSelectedCountry(code)}
            />
          ) : (
            <WorldVectorMap
              highlightedCountries={visitedCountryCodes}
              pins={mapPins}
              arcs={mapArcs}
              region={scope === 'china' ? 'china' : 'world'}
              height={370}
              selectedCountryCode={selectedCountry}
              onCountryClick={(code) => setSelectedCountry(code)}
              locale={locale}
              ariaLabel={t(locale, 'globe.title')}
            />
          )}
        </div>

        {/* Exploration Progress & Orbital Mileage HUD */}
        <div className="as-card as-card-pad as-stack" style={{ gap: 16, justifyContent: 'space-between' }}>
          <div className="as-stack" style={{ gap: 12 }}>
            <div className="as-row-wrap" style={{ justifyContent: 'space-between' }}>
              <div className="as-segmented" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={scope === 'world'}
                  onClick={() => setScope('world')}
                  data-testid="globe-scope-world"
                >
                  {t(locale, 'globe.worldExplore')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={scope === 'china'}
                  onClick={() => setScope('china')}
                  data-testid="globe-scope-china"
                >
                  {t(locale, 'globe.chinaExplore')}
                </button>
              </div>
              <span className="as-badge as-tnum">{activePercent.toFixed(1)}%</span>
            </div>

            <div className="as-stack" style={{ gap: 6 }}>
              <div className="as-row" style={{ justifyContent: 'space-between', alignItems: 'baseline' }}>
                <span className="as-stat-value">
                  {scope === 'world'
                    ? `${stats.worldCountriesVisited} / ${stats.worldCountriesTotal}`
                    : `${stats.chinaPrefecturesVisited} / ${stats.chinaPrefecturesTotal}`}
                </span>
                <span className="as-muted" style={{ fontSize: '0.84rem' }}>
                  {scope === 'world'
                    ? t(locale, 'globe.provincesCount', { visited: stats.chinaProvincesVisited })
                    : locale === 'zh-CN'
                      ? `${stats.chinaProvincesVisited} / 34 省级行政区`
                      : `${stats.chinaProvincesVisited} / 34 Provinces`}
                </span>
              </div>
              <div
                className="as-progress"
                role="progressbar"
                aria-valuenow={Math.round(activePercent)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={locale === 'zh-CN' ? '探索进度' : 'Exploration progress'}
              >
                <span style={{ width: `${Math.min(100, Math.max(2, activePercent))}%` }} />
              </div>
            </div>

            <div className="as-grid as-grid-2" style={{ gap: 10 }}>
              <div className="as-elevated" style={{ padding: 12 }}>
                <div className="as-row as-muted" style={{ fontSize: '0.78rem', gap: 5 }}>
                  <Route size={14} aria-hidden="true" />
                  <span>{t(locale, 'stats.totalDistance')}</span>
                </div>
                <div className="as-tnum" style={{ fontWeight: 700, fontSize: '1.15rem', marginTop: 4 }}>
                  {t(locale, 'common.km', { value: Math.round(stats.totalDistanceKm).toLocaleString() })}
                </div>
              </div>

              <div className="as-elevated" style={{ padding: 12 }}>
                <div className="as-row as-muted" style={{ fontSize: '0.78rem', gap: 5 }}>
                  <Sparkles size={14} aria-hidden="true" />
                  <span>{locale === 'zh-CN' ? '旅人称号' : 'Traveler Persona'}</span>
                </div>
                <div className="as-serif" style={{ fontWeight: 700, fontSize: '1.02rem', marginTop: 4 }}>
                  {locale === 'zh-CN' ? stats.persona.titleZh : stats.persona.titleEn}
                </div>
              </div>
            </div>
          </div>

          <div className="as-elevated as-row-wrap" style={{ padding: 12, justifyContent: 'space-between', gap: 8 }}>
            <span className="as-tnum as-gold-text" style={{ fontWeight: 700, fontSize: '0.88rem' }}>
              {t(locale, 'globe.earthLaps', { laps: stats.earthLaps.toFixed(2) })}
            </span>
            <span className="as-tnum as-muted" style={{ fontSize: '0.84rem' }}>
              {t(locale, 'stats.chinaCrossings', { count: stats.chinaCrossings.toFixed(1) })}
            </span>
          </div>
        </div>
      </div>

      {/* On-Demand Single-Trip GPS Recorder Bar */}
      <GpsRecorderBar />

      {/* Continent Filter + Search + Country Directory */}
      <section className="as-card as-card-pad as-stack" style={{ gap: 14 }}>
        <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 10 }}>
          <h2 className="as-section-title">
            {locale === 'zh-CN'
              ? `世界与地区足迹名录 (${filteredCountries.length})`
              : `World Countries & Territories (${filteredCountries.length})`}
          </h2>
          <button
            type="button"
            className="as-chip"
            aria-pressed={visitedOnly}
            onClick={() => setVisitedOnly((v) => !v)}
          >
            <Compass size={14} aria-hidden="true" />
            <span>
              {locale === 'zh-CN'
                ? `仅看已到访 (${visitedCountryCodes.length})`
                : `Visited Only (${visitedCountryCodes.length})`}
            </span>
          </button>
        </div>

        <div className="as-row-wrap" style={{ gap: 8 }}>
          <div style={{ position: 'relative', flex: '1 1 220px', minWidth: 0 }}>
            <Search
              size={16}
              className="as-faint"
              aria-hidden="true"
              style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}
            />
            <input
              className="as-input"
              style={{ paddingLeft: 36 }}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                locale === 'zh-CN'
                  ? '搜索国家、地区或代码（如 日本 / JP / 冰岛）...'
                  : 'Search country, territory, or code (e.g. Japan / JP)...'
              }
              aria-label={t(locale, 'common.search')}
            />
          </div>

          <div className="as-row-wrap" style={{ gap: 6 }}>
            {CONTINENT_OPTIONS.map((opt) => (
              <button
                key={opt.code}
                type="button"
                className="as-chip"
                aria-pressed={continent === opt.code}
                onClick={() => setContinent(opt.code)}
              >
                {locale === 'zh-CN' ? opt.zh : opt.en}
              </button>
            ))}
          </div>
        </div>

        <div className="as-grid as-grid-4" style={{ gap: 10 }}>
          {filteredCountries.slice(0, 60).map((country) => {
            const count = visitsByCountry.get(country.code) ?? 0
            const visited = count > 0
            return (
              <button
                key={country.code}
                type="button"
                className="as-elevated"
                onClick={() => setSelectedCountry(country.code)}
                style={{
                  textAlign: 'left',
                  padding: 12,
                  cursor: 'pointer',
                  borderColor: visited ? 'var(--as-gold)' : 'var(--as-border)',
                  background: visited ? 'var(--as-gold-soft)' : 'var(--as-elevated)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4
                }}
              >
                <div className="as-row" style={{ justifyContent: 'space-between' }}>
                  <span className="as-mono as-faint" style={{ fontSize: '0.72rem' }}>
                    {country.code}
                  </span>
                  {visited ? (
                    <span className="as-badge as-tnum">
                      {t(locale, 'globe.visitCount', { count })}
                    </span>
                  ) : null}
                </div>
                <strong className="as-truncate">
                  {locale === 'zh-CN' ? country.nameZh : country.nameEn}
                </strong>
                <span className="as-faint as-truncate" style={{ fontSize: '0.76rem' }}>
                  {country.nativeStampName}
                </span>
              </button>
            )
          })}
        </div>

        {filteredCountries.length > 60 ? (
          <p className="as-muted" style={{ margin: 0, fontSize: '0.82rem', textAlign: 'center' }}>
            {locale === 'zh-CN'
              ? `当前展示前 60 项，共匹配 ${filteredCountries.length} 个国家/地区，可输入名称快速筛选。`
              : `Showing first 60 of ${filteredCountries.length} matching countries/territories. Type to narrow results.`}
          </p>
        ) : null}
      </section>

      {selectedCountry ? (
        <Suspense fallback={null}>
          <CountryDetailModal
            countryCode={selectedCountry}
            onClose={() => setSelectedCountry(null)}
          />
        </Suspense>
      ) : null}

      {trackManagerOpen ? (
        <Suspense fallback={null}>
          <TrackManagerModal
            open={trackManagerOpen}
            onClose={() => setTrackManagerOpen(false)}
          />
        </Suspense>
      ) : null}
    </div>
  )
}
