import { useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  Compass,
  Grid3x3,
  Heart,
  LayoutGrid,
  Map as MapIcon,
  Plus,
  Search,
  Sparkles,
  Trash2
} from 'lucide-react'
import {
  MUST_VISIT_BY_ID,
  evaluateMustVisit,
  t,
  type MustVisitSpotStatus
} from '@atlas-seal/core'
import { WorldVectorMap, type MapPin } from '../../components/WorldVectorMap'
import { useAtlas } from '../../context/AtlasContext'
import { CustomSpotModal } from './CustomSpotModal'
import {
  MustVisitDetailModal,
  ScenicFallbackArt,
  type PhotoAttributionEntry
} from './MustVisitDetailModal'

type MustVisitTab = 'china' | 'world' | 'custom'
type MustVisitViewMode = 'map' | 'matrix' | 'grid'
type StatusFilter = 'all' | 'lit' | 'unlit' | 'wishlist'

function SpotCardThumb({
  src,
  alt,
  category
}: {
  src: string
  alt: string
  category: string
}) {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return <ScenicFallbackArt title={alt} category={category} height={132} />
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      style={{
        width: '100%',
        height: 132,
        objectFit: 'cover',
        display: 'block'
      }}
    />
  )
}

export function MustVisitView() {
  const { displaySnapshot, locale, bridge, updateSnapshot, toast } = useAtlas()

  const [tab, setTab] = useState<MustVisitTab>('china')
  const [viewMode, setViewMode] = useState<MustVisitViewMode>('grid')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedSpotId, setSelectedSpotId] = useState<string | null>(null)
  const [customModalOpen, setCustomModalOpen] = useState(false)
  const [attributions, setAttributions] = useState<Record<string, PhotoAttributionEntry>>({})

  // Load bundled photo attributions without violating Electron's `connect-src 'none'` CSP.
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        let jsonText: string | null = null
        if (bridge.readAssetBytes) {
          const bytes = await bridge.readAssetBytes('assets/must-visit/attribution.json')
          jsonText = new TextDecoder().decode(bytes)
        } else if (typeof fetch === 'function') {
          const res = await fetch(bridge.resolveAssetUrl('assets/must-visit/attribution.json'))
          if (res.ok) jsonText = await res.text()
        }
        if (active && jsonText) {
          const parsed = JSON.parse(jsonText) as Record<string, PhotoAttributionEntry>
          setAttributions(parsed)
        }
      } catch {
        // Non-fatal: fallback attribution footer renders cleanly
      }
    })()
    return () => {
      active = false
    }
  }, [bridge])

  const evaluation = useMemo(
    () => evaluateMustVisit(displaySnapshot),
    [displaySnapshot]
  )

  const activeList: readonly MustVisitSpotStatus[] =
    tab === 'china' ? evaluation.chinaSpots : evaluation.worldSpots
  const activeTier = tab === 'china' ? evaluation.chinaTier : evaluation.worldTier
  const activeLitCount = tab === 'china' ? evaluation.chinaLitCount : evaluation.worldLitCount

  const filteredSpots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return activeList.filter((item) => {
      if (statusFilter === 'lit' && !item.lit) return false
      if (statusFilter === 'unlit' && item.lit) return false
      if (statusFilter === 'wishlist' && !item.wishlisted) return false
      if (!q) return true
      return (
        item.spot.nameZh.toLowerCase().includes(q) ||
        item.spot.nameEn.toLowerCase().includes(q) ||
        item.spot.regionZh.toLowerCase().includes(q) ||
        item.spot.regionEn.toLowerCase().includes(q) ||
        item.spot.category.toLowerCase().includes(q)
      )
    })
  }, [activeList, statusFilter, searchQuery])

  const selectedStatus = useMemo(() => {
    if (!selectedSpotId) return null
    return (
      evaluation.chinaSpots.find((s) => s.spot.id === selectedSpotId) ??
      evaluation.worldSpots.find((s) => s.spot.id === selectedSpotId) ??
      null
    )
  }, [selectedSpotId, evaluation])

  const starMapPins: MapPin[] = useMemo(
    () =>
      filteredSpots.map((item) => ({
        id: item.spot.id,
        lat: item.spot.lat,
        lng: item.spot.lng,
        label: locale === 'zh-CN' ? item.spot.nameZh : item.spot.nameEn,
        sublabel: locale === 'zh-CN' ? item.spot.regionZh : item.spot.regionEn,
        lit: item.lit,
        color: item.lit
          ? 'var(--as-gold-hi)'
          : item.wishlisted
            ? 'var(--as-cinnabar)'
            : 'var(--as-ink-2)',
        shape: item.lit ? 'star' : item.wishlisted ? 'ring' : 'dot',
        size: item.lit ? 'md' : 'sm',
        pulse: item.lit
      })),
    [filteredSpots, locale]
  )

  const handleAcknowledgeNewlyLit = async () => {
    const allCurrentlyLit = [
      ...evaluation.chinaSpots.filter((s) => s.lit).map((s) => s.spot.id),
      ...evaluation.worldSpots.filter((s) => s.lit).map((s) => s.spot.id)
    ]
    await updateSnapshot((prev) => ({
      ...prev,
      mustVisit: {
        ...prev.mustVisit,
        lastSeenLitIds: Array.from(new Set([...prev.mustVisit.lastSeenLitIds, ...allCurrentlyLit]))
      }
    }))
  }

  const handleToggleCustomLit = async (spotId: string, currentlyLit: boolean) => {
    await updateSnapshot((prev) => {
      const nextCheckins = { ...prev.mustVisit.checkins }
      if (currentlyLit) {
        delete nextCheckins[spotId]
      } else {
        nextCheckins[spotId] = {
          spotId,
          visitedAt: new Date().toISOString().slice(0, 10),
          photoIds: [],
          manual: true
        }
      }
      return {
        ...prev,
        mustVisit: {
          ...prev.mustVisit,
          checkins: nextCheckins
        }
      }
    })
  }

  const handleDeleteCustomSpot = async (spotId: string) => {
    const ok = await updateSnapshot((prev) => {
      const nextCheckins = { ...prev.mustVisit.checkins }
      delete nextCheckins[spotId]
      return {
        ...prev,
        mustVisit: {
          ...prev.mustVisit,
          checkins: nextCheckins,
          customSpots: prev.mustVisit.customSpots.filter((s) => s.id !== spotId)
        }
      }
    })
    if (ok) {
      toast(locale === 'zh-CN' ? '已删除私人必去项' : 'Deleted custom spot', 'info')
    }
  }

  return (
    <div className="as-page" data-testid="must-visit-view">
      {/* Header */}
      <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 12 }}>
        <div className="as-stack" style={{ gap: 3 }}>
          <span className="as-eyebrow">
            {locale === 'zh-CN' ? '山海星图 · 200 处精选实景' : '200 CURATED LANDMARKS'}
          </span>
          <h1 className="as-page-title">{t(locale, 'mustVisit.title')}</h1>
        </div>

        <button
          type="button"
          className="as-btn as-btn-primary as-btn-sm"
          onClick={() => setCustomModalOpen(true)}
          data-testid="add-custom-spot-btn"
        >
          <Plus size={15} aria-hidden="true" />
          <span>{t(locale, 'mustVisit.addCustom')}</span>
        </button>
      </div>

      {/* Newly Lit Celebration Banner */}
      {evaluation.newlyLitIds.length > 0 ? (
        <div
          className="as-banner as-banner-gold"
          data-testid="newly-lit-banner"
          style={{ alignItems: 'center', flexWrap: 'wrap' }}
        >
          <Sparkles size={18} className="as-gold-text" aria-hidden="true" />
          <div className="as-stack" style={{ gap: 2, flex: '1 1 220px' }}>
            <strong className="as-gold-text">
              {t(locale, 'mustVisit.newlyLit', { count: evaluation.newlyLitIds.length })}
            </strong>
            <span className="as-muted" style={{ fontSize: '0.82rem' }}>
              {evaluation.newlyLitIds
                .slice(0, 5)
                .map((id) => {
                  const sp = MUST_VISIT_BY_ID.get(id)
                  return sp ? (locale === 'zh-CN' ? sp.nameZh : sp.nameEn) : id
                })
                .join(' · ')}
            </span>
          </div>
          <button
            type="button"
            className="as-btn as-btn-sm"
            onClick={() => void handleAcknowledgeNewlyLit()}
          >
            {locale === 'zh-CN' ? '收下星芒' : 'Celebrate'}
          </button>
        </div>
      ) : null}

      {/* Tiered Progress Banner + Nearest Next Stop Card */}
      <div className="as-grid as-grid-2">
        <div className="as-card as-card-pad as-stack" style={{ gap: 10 }}>
          <div className="as-row-wrap" style={{ justifyContent: 'space-between' }}>
            <span className="as-badge as-tnum">
              {evaluation.totalLitCount} / 200 {t(locale, 'mustVisit.litBadge')}
            </span>
            <span className="as-muted as-tnum" style={{ fontSize: '0.82rem' }}>
              {locale === 'zh-CN'
                ? `中国 ${evaluation.chinaLitCount}/100 · 世界 ${evaluation.worldLitCount}/100`
                : `China ${evaluation.chinaLitCount}/100 · World ${evaluation.worldLitCount}/100`}
            </span>
          </div>
          <div className="as-serif" style={{ fontSize: '1.15rem', fontWeight: 700 }}>
            {locale === 'zh-CN' ? activeTier.titleZh : activeTier.titleEn}
          </div>
          <p className="as-muted" style={{ margin: 0, fontSize: '0.86rem' }}>
            {locale === 'zh-CN' ? activeTier.subtitleZh : activeTier.subtitleEn}
          </p>
          <div
            className="as-progress"
            role="progressbar"
            aria-valuenow={activeLitCount}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={locale === 'zh-CN' ? '此生必去点亮进度' : 'Must-Visit illumination progress'}
          >
            <span style={{ width: `${Math.max(2, activeLitCount)}%` }} />
          </div>
        </div>

        {/* Nearest Unvisited Next Stop */}
        {evaluation.nearestNextStop ? (
          <button
            type="button"
            className="as-card as-card-pad"
            onClick={() => setSelectedSpotId(evaluation.nearestNextStop!.spot.id)}
            style={{
              textAlign: 'left',
              cursor: 'pointer',
              display: 'flex',
              gap: 14,
              alignItems: 'center'
            }}
            data-testid="nearest-next-stop-card"
          >
            <div
              style={{
                width: 84,
                height: 84,
                borderRadius: 12,
                overflow: 'hidden',
                flexShrink: 0,
                border: '1px solid var(--as-border)'
              }}
            >
              <img
                src={bridge.resolveAssetUrl(evaluation.nearestNextStop.spot.photoPath)}
                alt={
                  locale === 'zh-CN'
                    ? evaluation.nearestNextStop.spot.nameZh
                    : evaluation.nearestNextStop.spot.nameEn
                }
                decoding="async"
                style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
              />
            </div>
            <div className="as-stack" style={{ gap: 4, flex: 1 }}>
              <span className="as-eyebrow">{t(locale, 'mustVisit.nearestNext')}</span>
              <strong className="as-serif" style={{ fontSize: '1.05rem' }}>
                {locale === 'zh-CN'
                  ? evaluation.nearestNextStop.spot.nameZh
                  : evaluation.nearestNextStop.spot.nameEn}
              </strong>
              <span className="as-muted" style={{ fontSize: '0.82rem' }}>
                {locale === 'zh-CN'
                  ? evaluation.nearestNextStop.spot.regionZh
                  : evaluation.nearestNextStop.spot.regionEn}
                {evaluation.nearestNextStop.distanceKmFromUser !== undefined
                  ? ` · ${t(locale, 'common.km', {
                      value: Math.round(evaluation.nearestNextStop.distanceKmFromUser).toLocaleString()
                    })}`
                  : ''}
              </span>
            </div>
            <Compass size={18} className="as-gold-text" aria-hidden="true" style={{ flexShrink: 0 }} />
          </button>
        ) : null}
      </div>

      {/* Group Tabs + View Mode Switcher */}
      <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 10 }}>
        <div
          className="as-segmented"
          role="tablist"
          aria-label={locale === 'zh-CN' ? '此生必去分类' : 'Must-Visit collections'}
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'china'}
            data-testid="must-visit-tab-china"
            onClick={() => setTab('china')}
          >
            {t(locale, 'mustVisit.tabChina')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'world'}
            data-testid="must-visit-tab-world"
            onClick={() => setTab('world')}
          >
            {t(locale, 'mustVisit.tabWorld')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'custom'}
            data-testid="must-visit-tab-custom"
            onClick={() => setTab('custom')}
          >
            {t(locale, 'mustVisit.tabCustom')} ({evaluation.customSpots.length})
          </button>
        </div>

        {tab !== 'custom' ? (
          <div
            className="as-segmented"
            role="tablist"
            aria-label={locale === 'zh-CN' ? '展示视图模式' : 'Display mode'}
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'map'}
              data-testid="must-visit-mode-map"
              onClick={() => setViewMode('map')}
            >
              <MapIcon size={14} aria-hidden="true" />
              <span>{t(locale, 'mustVisit.viewMap')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'matrix'}
              data-testid="must-visit-mode-matrix"
              onClick={() => setViewMode('matrix')}
            >
              <Grid3x3 size={14} aria-hidden="true" />
              <span>{t(locale, 'mustVisit.viewMatrix')}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'grid'}
              data-testid="must-visit-mode-grid"
              onClick={() => setViewMode('grid')}
            >
              <LayoutGrid size={14} aria-hidden="true" />
              <span>{t(locale, 'mustVisit.viewList')}</span>
            </button>
          </div>
        ) : null}
      </div>

      {/* China 100 & World 100 Body */}
      {tab !== 'custom' ? (
        <>
          {/* Filter Bar */}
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
                    ? '搜索景点、省份、国家或主题...'
                    : 'Search landmarks, regions, or categories...'
                }
                aria-label={t(locale, 'common.search')}
              />
            </div>

            <div className="as-row-wrap" style={{ gap: 6 }}>
              {(
                [
                  ['all', locale === 'zh-CN' ? '全部 100' : 'All 100'],
                  ['lit', `${t(locale, 'mustVisit.litBadge')} (${activeLitCount})`],
                  ['unlit', locale === 'zh-CN' ? '待点亮' : 'Unvisited'],
                  ['wishlist', locale === 'zh-CN' ? '想去清单' : 'Wishlist']
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className="as-chip"
                  aria-pressed={statusFilter === key}
                  onClick={() => setStatusFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Mode 1: Night-Sky Star Map */}
          {viewMode === 'map' ? (
            <div className="as-card as-card-pad as-stack" style={{ gap: 10 }}>
              <WorldVectorMap
                region={tab === 'china' ? 'china' : 'world'}
                pins={starMapPins}
                height={400}
                selectedPinId={selectedSpotId}
                onPinClick={(pin) => setSelectedSpotId(pin.id)}
                locale={locale}
                ariaLabel={
                  tab === 'china' ? t(locale, 'mustVisit.tabChina') : t(locale, 'mustVisit.tabWorld')
                }
              />
              <div className="as-row-wrap as-faint" style={{ fontSize: '0.78rem', gap: 14 }}>
                <span className="as-row" style={{ gap: 5 }}>
                  <Sparkles size={13} className="as-gold-text" aria-hidden="true" />
                  {locale === 'zh-CN' ? '暖金星芒 = 已点亮' : 'Gold Star = Illuminated'}
                </span>
                <span className="as-row" style={{ gap: 5 }}>
                  <Heart size={13} className="as-cinnabar-text" aria-hidden="true" />
                  {locale === 'zh-CN' ? '朱砂星环 = 想去清单' : 'Cinnabar Ring = Wishlist'}
                </span>
              </div>
            </div>
          ) : null}

          {/* Mode 2: 100-Square Illumination Matrix */}
          {viewMode === 'matrix' ? (
            <div className="as-card as-card-pad as-stack" style={{ gap: 12 }}>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(64px, 1fr))',
                  gap: 6
                }}
                data-testid="must-visit-matrix-grid"
              >
                {activeList.map((item, idx) => (
                  <button
                    key={item.spot.id}
                    type="button"
                    onClick={() => setSelectedSpotId(item.spot.id)}
                    title={locale === 'zh-CN' ? item.spot.nameZh : item.spot.nameEn}
                    style={{
                      position: 'relative',
                      minHeight: 58,
                      padding: 6,
                      borderRadius: 10,
                      border: `1px solid ${item.lit ? 'var(--as-gold)' : 'var(--as-border)'}`,
                      background: item.lit ? 'var(--as-gold-soft)' : 'var(--as-elevated)',
                      color: item.lit ? 'var(--as-gold-ink)' : 'var(--as-ink-2)',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 2,
                      textAlign: 'center'
                    }}
                  >
                    <span className="as-mono" style={{ fontSize: '0.68rem', opacity: 0.78 }}>
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      className="as-truncate"
                      style={{ fontSize: '0.72rem', fontWeight: 600, maxWidth: '100%' }}
                    >
                      {locale === 'zh-CN' ? item.spot.nameZh : item.spot.nameEn}
                    </span>
                    {item.wishlisted ? (
                      <Heart
                        size={10}
                        fill="currentColor"
                        className="as-cinnabar-text"
                        aria-hidden="true"
                        style={{ position: 'absolute', top: 4, right: 4 }}
                      />
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Mode 3: Scenic Card Gallery */}
          {viewMode === 'grid' ? (
            <div className="as-grid as-grid-3" style={{ gap: 12 }} data-testid="must-visit-card-grid">
              {filteredSpots.map((item) => {
                const title = locale === 'zh-CN' ? item.spot.nameZh : item.spot.nameEn
                const region = locale === 'zh-CN' ? item.spot.regionZh : item.spot.regionEn
                return (
                  <article
                    key={item.spot.id}
                    className="as-card as-mv-card"
                    style={{
                      overflow: 'hidden',
                      borderColor: item.lit ? 'var(--as-gold)' : 'var(--as-border)',
                      display: 'flex',
                      flexDirection: 'column'
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedSpotId(item.spot.id)}
                      style={{
                        border: 0,
                        padding: 0,
                        background: 'transparent',
                        cursor: 'pointer',
                        textAlign: 'left',
                        width: '100%',
                        flex: 1,
                        display: 'flex',
                        flexDirection: 'column'
                      }}
                    >
                      <div style={{ position: 'relative', width: '100%' }}>
                        <SpotCardThumb
                          src={bridge.resolveAssetUrl(item.spot.photoPath)}
                          alt={title}
                          category={item.spot.category}
                        />
                        <div
                          className="as-row"
                          style={{ position: 'absolute', left: 8, top: 8, gap: 5 }}
                        >
                          {item.lit ? (
                            <span
                              className="as-badge"
                              style={{ background: 'var(--as-gold)', color: 'var(--as-on-gold)' }}
                            >
                              <Sparkles size={11} aria-hidden="true" />
                              {t(locale, 'mustVisit.litBadge')}
                            </span>
                          ) : null}
                          {item.wishlisted ? (
                            <span className="as-badge as-badge-cinnabar">
                              <Heart size={11} fill="currentColor" aria-hidden="true" />
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="as-stack" style={{ padding: 12, gap: 4, flex: 1 }}>
                        <strong className="as-serif as-truncate" style={{ fontSize: '0.98rem' }}>
                          {title}
                        </strong>
                        <span className="as-muted as-truncate" style={{ fontSize: '0.8rem' }}>
                          {region} · {locale === 'zh-CN' ? item.spot.bestSeasonZh : item.spot.bestSeasonEn}
                        </span>
                      </div>
                    </button>
                  </article>
                )
              })}
            </div>
          ) : null}
        </>
      ) : (
        /* Custom Private Bucket List */
        <section className="as-card as-card-pad as-stack" style={{ gap: 12 }}>
          {evaluation.customSpots.length === 0 ? (
            <div className="as-empty">
              <Sparkles size={24} className="as-gold-text" aria-hidden="true" />
              <p style={{ margin: 0 }}>
                {locale === 'zh-CN'
                  ? '打造属于你的私人此生必去清单，记录心底独一无二的远方。'
                  : 'Create your private bucket list for places beyond the curated 200.'}
              </p>
              <button
                type="button"
                className="as-btn as-btn-primary as-btn-sm"
                onClick={() => setCustomModalOpen(true)}
              >
                <Plus size={15} aria-hidden="true" />
                <span>{t(locale, 'mustVisit.addCustom')}</span>
              </button>
            </div>
          ) : (
            <div className="as-grid as-grid-2">
              {evaluation.customSpots.map((item) => (
                <div
                  key={item.spot.id}
                  className="as-elevated as-stack"
                  style={{
                    padding: 14,
                    gap: 8,
                    borderColor: item.lit ? 'var(--as-gold)' : 'var(--as-border)'
                  }}
                >
                  <div className="as-row" style={{ justifyContent: 'space-between' }}>
                    <strong className="as-serif">
                      {locale === 'zh-CN' ? item.spot.nameZh : item.spot.nameEn}
                    </strong>
                    <span className="as-badge as-badge-muted">{item.spot.countryCode}</span>
                  </div>
                  <span className="as-muted" style={{ fontSize: '0.82rem' }}>
                    {locale === 'zh-CN' ? item.spot.regionZh : item.spot.regionEn} ·{' '}
                    {locale === 'zh-CN' ? item.spot.bestSeasonZh : item.spot.bestSeasonEn}
                  </span>
                  <p className="as-muted" style={{ margin: 0, fontSize: '0.84rem' }}>
                    {locale === 'zh-CN' ? item.spot.descriptionZh : item.spot.descriptionEn}
                  </p>
                  <div className="as-row-wrap" style={{ justifyContent: 'space-between', marginTop: 4 }}>
                    <button
                      type="button"
                      className={`as-btn as-btn-sm ${item.lit ? 'as-btn-primary' : ''}`}
                      onClick={() => void handleToggleCustomLit(item.spot.id, item.lit)}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      <span>
                        {item.lit ? t(locale, 'mustVisit.litBadge') : t(locale, 'mustVisit.iveBeenHere')}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="as-icon-btn"
                      aria-label={t(locale, 'common.delete')}
                      onClick={() => void handleDeleteCustomSpot(item.spot.id)}
                    >
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <MustVisitDetailModal
        status={selectedStatus}
        attribution={selectedStatus ? attributions[selectedStatus.spot.id] : undefined}
        onClose={() => setSelectedSpotId(null)}
      />

      <CustomSpotModal open={customModalOpen} onClose={() => setCustomModalOpen(false)} />
    </div>
  )
}
