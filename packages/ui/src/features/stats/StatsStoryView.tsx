import { useMemo, useState } from 'react'
import { Award, Compass, Flag, Globe2, Route, Sparkles, SunMoon } from 'lucide-react'
import { computeTravelStats, derivePassportData, maskSensitiveText } from '@atlas-seal/core'
import { useAtlas } from '../../context/AtlasContext'
import { FeatureRoot, ProgressBar, StatTile, formatDate, formatNumber, tr } from '../sync/kit'
import { AnnualStoryModal } from './AnnualStoryModal'
import { MEDAL_TIER_LABEL, MilestoneMedalSvg } from './MilestoneMedalSvg'

export function StatsStoryView() {
  const { displaySnapshot, locale, theme, privacyMode } = useAtlas()
  const [storyOpen, setStoryOpen] = useState(false)
  const [medalFilter, setMedalFilter] = useState<'all' | 'unlocked' | 'locked'>('all')
  const [firstFilter, setFirstFilter] = useState<'all' | 'country' | 'province' | 'city'>('all')

  // Compute stats from displaySnapshot so privacy-canary strings in city names are masked while all numeric stats stay exact
  const stats = useMemo(() => computeTravelStats(displaySnapshot), [displaySnapshot])
  const passport = useMemo(() => derivePassportData(displaySnapshot), [displaySnapshot])

  const unlockedMedalCount = useMemo(
    () => stats.medals.filter((m) => m.tier !== 'none').length,
    [stats.medals]
  )

  const visibleMedals = useMemo(() => {
    if (medalFilter === 'unlocked') return stats.medals.filter((m) => m.tier !== 'none')
    if (medalFilter === 'locked') return stats.medals.filter((m) => m.tier === 'none')
    return stats.medals
  }, [stats.medals, medalFilter])

  const visibleFirstTimes = useMemo(() => {
    if (firstFilter === 'all') return stats.firstTimes
    return stats.firstTimes.filter((e) => e.kind === firstFilter)
  }, [stats.firstTimes, firstFilter])

  const maxHourVal = Math.max(1, ...stats.hourlyDistribution)

  return (
    <FeatureRoot theme={theme} testId="stats-view" labelledBy="stats-view-title">
      <header className="asf-header">
        <div>
          <h1 id="stats-view-title" className="asf-title">
            {tr(locale, '旅行统计与年度故事', 'Travel Stats & Annual Story')}
          </h1>
          <p className="asf-subtitle">
            {tr(
              locale,
              '24 小时旅人光环画像、虚拟里程征途、极点与初次抵达编年史，以及 23 枚分级里程碑勋章。',
              '24-hour luminous traveler persona, virtual mileage routes, Four Corners, First-Times chronicle, and 23 tiered milestone medals.'
            )}
          </p>
        </div>
        <button
          type="button"
          className="asf-btn asf-btn-primary"
          onClick={() => setStoryOpen(true)}
          data-testid="open-annual-story-btn"
        >
          <Sparkles size={18} aria-hidden />
          {tr(locale, '播放年度足迹故事', 'Open Annual Story')}
        </button>
      </header>

      {/* HEADLINE METRICS */}
      <div className="asf-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
        <StatTile
          value={`${stats.worldCountriesVisited} / ${stats.worldCountriesTotal}`}
          label={tr(locale, `世界探索 (${stats.worldExplorePercent.toFixed(1)}%)`, `World (${stats.worldExplorePercent.toFixed(1)}%)`)}
        />
        <StatTile
          value={`${stats.chinaProvincesVisited} / 34`}
          label={tr(locale, `中国省份 (${stats.chinaExplorePercent.toFixed(1)}% 地市)`, `China Provinces (${stats.chinaExplorePercent.toFixed(1)}%)`)}
        />
        <StatTile
          value={`${formatNumber(locale, Math.round(stats.totalDistanceKm))} km`}
          label={tr(locale, `绕地球 ${stats.earthLaps.toFixed(2)} 圈`, `${stats.earthLaps.toFixed(2)} Earth Laps`)}
        />
        <StatTile
          value={`${stats.chinaCrossings.toFixed(1)}×`}
          label={tr(locale, '纵贯中国次数', 'China Crossings')}
        />
        <StatTile
          value={`${unlockedMedalCount} / ${stats.medals.length}`}
          label={tr(locale, '已获里程碑勋章', 'Milestone Medals')}
        />
      </div>

      {/* TRAVELER PERSONA + 24H LUMINOUS RING & VIRTUAL MILEAGE ROUTES */}
      <div className="asf-grid asf-grid-2">
        <div className="asf-card asf-stack" style={{ gap: 14 }} data-testid="stats-persona-card">
          <h2 className="asf-card-title" style={{ margin: 0 }}>
            <SunMoon size={18} aria-hidden />
            {tr(locale, '旅人画像 · 24 小时昼夜光环', 'Traveler Persona · 24h Luminous Ring')}
          </h2>

          <div className="asf-row" style={{ alignItems: 'center', gap: 20 }}>
            <svg
              width="210"
              height="210"
              viewBox="-105 -105 210 210"
              role="img"
              aria-label={tr(locale, '24 小时足迹活跃光环图', '24-hour activity light ring')}
              style={{ flexShrink: 0, margin: '0 auto' }}
            >
              <defs>
                <radialGradient id="asf-ring-glow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="var(--asf-accent)" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="var(--asf-accent)" stopOpacity="0" />
                </radialGradient>
              </defs>
              <circle r="92" fill="url(#asf-ring-glow)" />
              <circle r="54" fill="none" stroke="var(--asf-border-strong)" strokeWidth="1.2" strokeDasharray="3 3" />
              <circle r="86" fill="none" stroke="var(--asf-border)" strokeWidth="1" />
              {stats.hourlyDistribution.map((count, hour) => {
                const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2
                const inner = 56
                const outer = inner + 5 + (count / maxHourVal) * 28
                const x1 = Math.cos(angle) * inner
                const y1 = Math.sin(angle) * inner
                const x2 = Math.cos(angle) * outer
                const y2 = Math.sin(angle) * outer
                const isNight = hour >= 20 || hour < 5
                return (
                  <line
                    key={hour}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={count === 0 ? 'var(--asf-border-strong)' : isNight ? 'var(--asf-cyan)' : 'var(--asf-accent)'}
                    strokeWidth={count > 0 ? 5.5 : 2.5}
                    strokeLinecap="round"
                  />
                )
              })}
              <text x="0" y="-92" textAnchor="middle" fill="var(--asf-muted)" fontSize="9" fontWeight="700">00</text>
              <text x="95" y="3" textAnchor="middle" fill="var(--asf-muted)" fontSize="9" fontWeight="700">06</text>
              <text x="0" y="99" textAnchor="middle" fill="var(--asf-muted)" fontSize="9" fontWeight="700">12</text>
              <text x="-95" y="3" textAnchor="middle" fill="var(--asf-muted)" fontSize="9" fontWeight="700">18</text>
              <text x="0" y="-4" textAnchor="middle" fill="var(--asf-ink)" fontSize="13" fontWeight="800">
                {locale === 'zh-CN' ? stats.persona.titleZh : stats.persona.titleEn}
              </text>
              <text x="0" y="15" textAnchor="middle" fill="var(--asf-muted)" fontSize="9.5">
                {tr(locale, `${stats.totalVisits} 次足迹分布`, `${stats.totalVisits} visits`)}
              </text>
            </svg>

            <div className="asf-stack" style={{ flex: 1, gap: 8 }}>
              <strong style={{ fontSize: 18 }}>
                {locale === 'zh-CN' ? stats.persona.titleZh : stats.persona.titleEn}
              </strong>
              <p className="asf-small asf-muted" style={{ margin: 0, lineHeight: 1.6 }}>
                {locale === 'zh-CN' ? stats.persona.subtitleZh : stats.persona.subtitleEn}
              </p>
              <div className="asf-row">
                <span className="asf-badge asf-badge-accent">{tr(locale, '金色 · 白昼探索', 'Gold · Daylight')}</span>
                <span className="asf-badge asf-badge-cyan">{tr(locale, '青色 · 星夜行旅', 'Cyan · Night Hours')}</span>
              </div>
            </div>
          </div>
        </div>

        {/* VIRTUAL MILEAGE ROUTES (GRAND CANAL / G318 / ROUTE 66 / SILK ROAD) */}
        <div className="asf-card asf-stack" style={{ gap: 14 }} data-testid="stats-virtual-routes">
          <h2 className="asf-card-title" style={{ margin: 0 }}>
            <Route size={18} aria-hidden />
            {tr(locale, '虚拟长征里程进度', 'Virtual Mileage Progress')}
          </h2>
          <div className="asf-stack" style={{ gap: 12 }}>
            {stats.virtualRoutes.map((route) => (
              <div key={route.id} className="asf-stack" style={{ gap: 6 }}>
                <div className="asf-row-between">
                  <strong className="asf-small">
                    {locale === 'zh-CN' ? route.nameZh : route.nameEn}
                  </strong>
                  <div className="asf-row">
                    <span className="asf-small asf-muted">
                      {formatNumber(locale, Math.round(route.completedKm))} / {formatNumber(locale, route.totalKm)} km
                    </span>
                    {route.completedCount > 0 ? (
                      <span className="asf-badge asf-badge-success">
                        {route.completedCount}×
                      </span>
                    ) : (
                      <span className="asf-badge asf-badge-accent">{Math.round(route.percent)}%</span>
                    )}
                  </div>
                </div>
                <ProgressBar
                  percent={route.percent}
                  label={locale === 'zh-CN' ? route.nameZh : route.nameEn}
                />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* FOUR CORNERS & FIRST-TIMES CHRONOLOGICAL TIMELINE */}
      <div className="asf-grid asf-grid-2">
        <div className="asf-card asf-stack" style={{ gap: 12 }} data-testid="stats-four-corners">
          <h2 className="asf-card-title" style={{ margin: 0 }}>
            <Compass size={18} aria-hidden />
            {tr(locale, '足迹四极与传奇极点', 'Four Corners & Extremes')}
          </h2>
          <div className="asf-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
            {passport.specialMilestones.map((m) => (
              <div
                key={m.id}
                className="asf-stat"
                style={{
                  border: m.unlocked ? '1px solid var(--asf-accent)' : '1px solid var(--asf-border)',
                  opacity: m.unlocked ? 1 : 0.65
                }}
              >
                <span className="asf-stat-label">
                  {locale === 'zh-CN' ? m.titleZh : m.titleEn}
                </span>
                <strong style={{ fontSize: 16, color: m.unlocked ? 'var(--asf-accent)' : 'var(--asf-muted)' }}>
                  {m.unlocked ? m.valueLabel : tr(locale, '待点亮', 'Locked')}
                </strong>
                <span className="asf-stat-label asf-truncate">
                  {m.unlocked ? maskSensitiveText(m.locationLabel, privacyMode) : '—'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="asf-card asf-stack" style={{ gap: 12 }} data-testid="stats-first-times">
          <div className="asf-row-between">
            <h2 className="asf-card-title" style={{ margin: 0 }}>
              <Flag size={18} aria-hidden />
              {tr(locale, '初次抵达编年史', 'First-Times Timeline')}
            </h2>
            <div className="asf-row">
              {(['all', 'country', 'province', 'city'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  className="asf-chip"
                  aria-pressed={firstFilter === k}
                  onClick={() => setFirstFilter(k)}
                >
                  {k === 'all'
                    ? tr(locale, '全部', 'All')
                    : k === 'country'
                      ? tr(locale, '国家', 'Country')
                      : k === 'province'
                        ? tr(locale, '省份', 'Province')
                        : tr(locale, '城市', 'City')}
                </button>
              ))}
            </div>
          </div>

          {visibleFirstTimes.length === 0 ? (
            <div className="asf-empty">
              <Globe2 size={24} aria-hidden />
              <p style={{ margin: 0 }}>{tr(locale, '暂无初次抵达记录。', 'No first-time arrivals logged yet.')}</p>
            </div>
          ) : (
            <ul className="asf-list" style={{ maxHeight: 320, overflowY: 'auto' }}>
              {visibleFirstTimes.slice(0, 40).map((evt, idx) => (
                <li key={`${evt.kind}-${evt.code}-${idx}`} className="asf-list-item">
                  <span className="asf-badge asf-badge-accent">{formatDate(locale, evt.date)}</span>
                  <strong className="asf-small asf-truncate" style={{ flex: 1 }}>
                    {locale === 'zh-CN' ? evt.labelZh : evt.labelEn}
                  </strong>
                  <span className="asf-badge">
                    {evt.kind === 'country'
                      ? tr(locale, '首访国', 'Country')
                      : evt.kind === 'province'
                        ? tr(locale, '首访省', 'Province')
                        : tr(locale, '首访城', 'City')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* 23 BESPOKE SVG TIERED MILESTONE MEDALS */}
      <div className="asf-card asf-stack" style={{ gap: 14 }} data-testid="stats-medals-section">
        <div className="asf-row-between">
          <h2 className="asf-card-title" style={{ margin: 0 }}>
            <Award size={18} aria-hidden />
            {tr(
              locale,
              `23 枚分级里程碑勋章（已解锁 ${unlockedMedalCount}/${stats.medals.length}）`,
              `23 Tiered Milestone Medals (${unlockedMedalCount}/${stats.medals.length} Unlocked)`
            )}
          </h2>
          <div className="asf-row">
            {(['all', 'unlocked', 'locked'] as const).map((k) => (
              <button
                key={k}
                type="button"
                className="asf-chip"
                aria-pressed={medalFilter === k}
                onClick={() => setMedalFilter(k)}
              >
                {k === 'all'
                  ? tr(locale, '全部 23 枚', 'All 23')
                  : k === 'unlocked'
                    ? tr(locale, '已获得', 'Unlocked')
                    : tr(locale, '未解锁', 'Locked')}
              </button>
            ))}
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gap: 12,
            gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))'
          }}
        >
          {visibleMedals.map((item) => {
            const name = locale === 'zh-CN' ? item.medal.nameZh : item.medal.nameEn
            const unit = locale === 'zh-CN' ? item.medal.unitZh : item.medal.unitEn
            const tierLabel =
              locale === 'zh-CN' ? MEDAL_TIER_LABEL[item.tier].zh : MEDAL_TIER_LABEL[item.tier].en
            return (
              <div
                key={item.medal.id}
                className="asf-stat"
                data-testid={`medal-card-${item.medal.id}`}
                style={{
                  alignItems: 'center',
                  textAlign: 'center',
                  gap: 6,
                  border: item.tier !== 'none' ? '1px solid var(--asf-accent)' : '1px solid var(--asf-border)'
                }}
              >
                <MilestoneMedalSvg
                  tier={item.tier}
                  iconKey={item.medal.iconKey}
                  title={`${name} · ${tierLabel}`}
                  progressPercent={item.progressPercent}
                  size={84}
                />
                <strong className="asf-small">{name}</strong>
                <span className={`asf-badge ${item.tier !== 'none' ? 'asf-badge-accent' : ''}`}>
                  {tierLabel}
                </span>
                <span className="asf-stat-label">
                  {formatNumber(locale, item.currentValue, item.currentValue % 1 === 0 ? 0 : 1)} {unit}
                  {item.nextThreshold !== null ? ` / ${formatNumber(locale, item.nextThreshold)}` : ' · MAX'}
                </span>
                <div style={{ width: '100%' }}>
                  <ProgressBar percent={item.progressPercent} label={name} />
                </div>
              </div>
            )
          })}
        </div>
      </div>

      <AnnualStoryModal
        open={storyOpen}
        onClose={() => setStoryOpen(false)}
        stats={stats}
        fourCorners={passport.specialMilestones}
      />
    </FeatureRoot>
  )
}
