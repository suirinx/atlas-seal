import { useMemo, useRef, useState } from 'react'
import { Award, ChevronLeft, ChevronRight, Compass, Download, Globe2, Share2, Sparkles } from 'lucide-react'
import {
  PRIVACY_MASK_TEXT,
  maskSensitiveText,
  type AppLocale,
  type SpecialMilestoneStamp,
  type TravelStatsResult
} from '@atlas-seal/core'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'
import { ThemeScope, formatNumber, tr } from '../sync/kit'
import { canvasToPngBytes } from '../trips/exportUtils'

export interface AnnualStoryModalProps {
  open: boolean
  onClose: () => void
  stats: TravelStatsResult
  fourCorners: SpecialMilestoneStamp[]
}

function renderStoryPosterCanvas(opts: {
  yearLabel: string
  travelerName: string
  locale: AppLocale
  stats: TravelStatsResult
  yearVisits: number
  yearCountries: number
  yearDistanceKm: number
  unlockedMedals: number
  topRouteName: string
  topRoutePercent: number
}): HTMLCanvasElement {
  const W = 1080
  const H = 1920
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  // Deep nocturnal starlight gradient
  const bg = ctx.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#070b18')
  bg.addColorStop(0.5, '#111a34')
  bg.addColorStop(1, '#090e1f')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  // Starfield
  for (let i = 0; i < 140; i += 1) {
    const x = ((i * 293) % (W - 60)) + 30
    const y = ((i * 467) % (H - 80)) + 40
    const r = i % 6 === 0 ? 2.5 : 1.3
    ctx.fillStyle = i % 5 === 0 ? 'rgba(229,185,92,0.85)' : 'rgba(243,239,230,0.45)'
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }

  // Ornamental gold frame
  ctx.strokeStyle = 'rgba(229,185,92,0.65)'
  ctx.lineWidth = 3
  ctx.strokeRect(48, 48, W - 96, H - 96)
  ctx.strokeStyle = 'rgba(229,185,92,0.22)'
  ctx.lineWidth = 1.5
  ctx.strokeRect(64, 64, W - 128, H - 128)

  // Header
  ctx.fillStyle = '#E5B95C'
  ctx.font = '700 28px system-ui, "Noto Sans SC", sans-serif'
  ctx.textAlign = 'center'
  ctx.fillText('ATLASSEAL · ANNUAL FOOTPRINTS', W / 2, 140)

  ctx.fillStyle = '#F3EFE6'
  ctx.font = '700 96px "Noto Serif SC", Georgia, serif'
  ctx.fillText(opts.yearLabel, W / 2, 270)

  ctx.fillStyle = '#C9C3B5'
  ctx.font = '500 34px "Noto Serif SC", Georgia, serif'
  ctx.fillText(opts.travelerName, W / 2, 340)

  // Persona medallion circle + 24h ring
  const cx = W / 2
  const cy = 620
  const maxHour = Math.max(1, ...opts.stats.hourlyDistribution)
  for (let h = 0; h < 24; h += 1) {
    const angle = (h / 24) * Math.PI * 2 - Math.PI / 2
    const val = opts.stats.hourlyDistribution[h] ?? 0
    const innerR = 135
    const outerR = innerR + 18 + (val / maxHour) * 76
    ctx.strokeStyle = val > 0 ? '#E5B95C' : 'rgba(229,185,92,0.22)'
    ctx.lineWidth = 12
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(angle) * innerR, cy + Math.sin(angle) * innerR)
    ctx.lineTo(cx + Math.cos(angle) * outerR, cy + Math.sin(angle) * outerR)
    ctx.stroke()
  }
  ctx.fillStyle = '#F3EFE6'
  ctx.font = '700 40px "Noto Serif SC", Georgia, serif'
  ctx.fillText(
    opts.locale === 'zh-CN' ? opts.stats.persona.titleZh : opts.stats.persona.titleEn,
    cx,
    cy + 12
  )

  // Key stats 2x2 grid
  const tiles = [
    {
      value: `${opts.yearCountries}`,
      label: opts.locale === 'zh-CN' ? '点亮国家 / 地区' : 'Countries Lit'
    },
    {
      value: `${opts.yearVisits}`,
      label: opts.locale === 'zh-CN' ? '足迹记录数' : 'Place Visits'
    },
    {
      value: `${Math.round(opts.yearDistanceKm).toLocaleString()} km`,
      label: opts.locale === 'zh-CN' ? '累计旅途里程' : 'Distance Traveled'
    },
    {
      value: `${opts.unlockedMedals} / ${opts.stats.medals.length}`,
      label: opts.locale === 'zh-CN' ? '已解锁里程碑勋章' : 'Milestone Medals'
    }
  ]

  tiles.forEach((tile, idx) => {
    const col = idx % 2
    const row = Math.floor(idx / 2)
    const tx = 110 + col * 450
    const ty = 920 + row * 220
    ctx.fillStyle = 'rgba(20,27,48,0.85)'
    ctx.fillRect(tx, ty, 410, 180)
    ctx.strokeStyle = 'rgba(229,185,92,0.35)'
    ctx.lineWidth = 2
    ctx.strokeRect(tx, ty, 410, 180)
    ctx.textAlign = 'left'
    ctx.fillStyle = '#E5B95C'
    ctx.font = '800 54px system-ui, sans-serif'
    ctx.fillText(tile.value, tx + 32, ty + 90)
    ctx.fillStyle = '#C9C3B5'
    ctx.font = '500 26px system-ui, "Noto Sans SC", sans-serif'
    ctx.fillText(tile.label, tx + 32, ty + 144)
  })

  // Virtual route highlight & Earth laps
  ctx.textAlign = 'center'
  ctx.fillStyle = '#5FD3E0'
  ctx.font = '700 32px system-ui, "Noto Sans SC", sans-serif'
  ctx.fillText(
    opts.locale === 'zh-CN'
      ? `相当于绕地球 ${opts.stats.earthLaps.toFixed(2)} 圈 · 纵贯中国 ${opts.stats.chinaCrossings.toFixed(1)} 次`
      : `${opts.stats.earthLaps.toFixed(2)} Earth Laps · ${opts.stats.chinaCrossings.toFixed(1)} China Crossings`,
    W / 2,
    1460
  )

  ctx.fillStyle = '#F3EFE6'
  ctx.font = '600 30px "Noto Serif SC", Georgia, serif'
  ctx.fillText(`${opts.topRouteName} · ${Math.round(opts.topRoutePercent)}%`, W / 2, 1530)

  // Footer
  ctx.fillStyle = '#E5B95C'
  ctx.font = '600 26px "Noto Serif SC", Georgia, serif'
  ctx.fillText(
    opts.locale === 'zh-CN' ? '星篆 · 以星辰为经纬，以篆印封存每一次抵达' : 'AtlasSeal · Charted by stars, sealed by every arrival',
    W / 2,
    1770
  )

  return canvas
}

export function AnnualStoryModal({ open, onClose, stats, fourCorners }: AnnualStoryModalProps) {
  const { snapshot, displaySnapshot, locale, theme, privacyMode, bridge, toast } = useAtlas()
  const [selectedYear, setSelectedYear] = useState<'all' | number>('all')
  const [slideIdx, setSlideIdx] = useState(0)
  const [exporting, setExporting] = useState(false)
  const swipeStartX = useRef<number | null>(null)

  const yearRow = useMemo(() => {
    if (selectedYear === 'all') return null
    return stats.byYear.find((y) => y.year === selectedYear) ?? null
  }, [stats.byYear, selectedYear])

  const unlockedMedals = useMemo(
    () => stats.medals.filter((m) => m.tier !== 'none').length,
    [stats.medals]
  )

  const yearLabel =
    selectedYear === 'all'
      ? tr(locale, '全部旅程档案', 'All-Time Atlas')
      : tr(locale, `${selectedYear} 年度足迹`, `${selectedYear} Footprints`)
  const travelerName = privacyMode
    ? PRIVACY_MASK_TEXT
    : displaySnapshot.profile.displayName || tr(locale, '星篆旅人', 'Atlas Traveler')

  const slides = useMemo(() => {
    const visitsCount = yearRow ? yearRow.visits : stats.totalVisits
    const countriesCount = yearRow ? yearRow.countries : stats.worldCountriesVisited
    const distanceKm = yearRow ? yearRow.distanceKm : stats.totalDistanceKm
    const topRoute = stats.virtualRoutes[0]

    return [
      {
        id: 'cover',
        badge: tr(locale, '01 / 序章', '01 / PROLOGUE'),
        title: yearLabel,
        hero: travelerName,
        body: tr(
          locale,
          '以星辰为经纬，以篆印封存每一次抵达。点击或左右滑动翻阅你的年度山海报告。',
          'Charted by stars, sealed by every arrival. Swipe or click to step through your story deck.'
        )
      },
      {
        id: 'world',
        badge: tr(locale, '02 / 版图', '02 / HORIZONS'),
        title: tr(locale, `点亮 ${countriesCount} 国 · ${stats.chinaProvincesVisited} 省`, `${countriesCount} Countries · ${stats.chinaProvincesVisited} Provinces`),
        hero: `${stats.worldExplorePercent.toFixed(1)}%`,
        body: tr(
          locale,
          `累计留下 ${formatNumber(locale, visitsCount)} 次足迹，探索世界版图 ${stats.worldExplorePercent.toFixed(1)}%，探索中国地级市 ${stats.chinaExplorePercent.toFixed(1)}%。`,
          `${formatNumber(locale, visitsCount)} place visits logged — ${stats.worldExplorePercent.toFixed(1)}% of the world and ${stats.chinaExplorePercent.toFixed(1)}% of China prefectures.`
        )
      },
      {
        id: 'distance',
        badge: tr(locale, '03 / 万里征程', '03 / DISTANCE'),
        title: `${formatNumber(locale, Math.round(distanceKm))} km`,
        hero: tr(locale, `绕地球 ${stats.earthLaps.toFixed(2)} 圈`, `${stats.earthLaps.toFixed(2)} Earth Laps`),
        body: tr(
          locale,
          `相当于纵贯中国 ${stats.chinaCrossings.toFixed(1)} 次${topRoute ? `，已走完「${topRoute.nameZh}」的 ${Math.round(topRoute.percent)}%` : ''}。`,
          `Equivalent to ${stats.chinaCrossings.toFixed(1)} crossings of China${topRoute ? ` and ${Math.round(topRoute.percent)}% of ${topRoute.nameEn}` : ''}.`
        )
      },
      {
        id: 'persona',
        badge: tr(locale, '04 / 旅人画像', '04 / TRAVELER PERSONA'),
        title: locale === 'zh-CN' ? stats.persona.titleZh : stats.persona.titleEn,
        hero: tr(locale, '24 小时节律光环', '24h Luminous Rhythm'),
        body: locale === 'zh-CN' ? stats.persona.subtitleZh : stats.persona.subtitleEn
      },
      {
        id: 'crown',
        badge: tr(locale, '05 / 荣耀印记', '05 / MILESTONES'),
        title: tr(locale, `已点亮 ${unlockedMedals} / ${stats.medals.length} 枚里程碑勋章`, `${unlockedMedals} / ${stats.medals.length} Milestone Medals`),
        hero:
          fourCorners.find((c) => c.unlocked)
            ? `${locale === 'zh-CN' ? fourCorners.find((c) => c.unlocked)!.titleZh : fourCorners.find((c) => c.unlocked)!.titleEn}`
            : tr(locale, '四极待探索', 'Four Corners Await'),
        body: tr(
          locale,
          `共有 ${fourCorners.filter((c) => c.unlocked).length} 项极点与跨界传奇印记已被永久封存入护照档案。`,
          `${fourCorners.filter((c) => c.unlocked).length} Four Corners & special expedition milestones sealed in your archive.`
        )
      }
    ]
  }, [yearRow, stats, yearLabel, travelerName, locale, unlockedMedals, fourCorners])

  const safeSlide = slides[slideIdx % slides.length]

  const handleExportPoster = async (share: boolean) => {
    setExporting(true)
    try {
      const topRoute = stats.virtualRoutes[0]
      const canvas = renderStoryPosterCanvas({
        yearLabel,
        travelerName:
          maskSensitiveText(snapshot.profile.displayName, privacyMode) ||
          tr(locale, '星篆旅人', 'Atlas Traveler'),
        locale,
        stats,
        yearVisits: yearRow ? yearRow.visits : stats.totalVisits,
        yearCountries: yearRow ? yearRow.countries : stats.worldCountriesVisited,
        yearDistanceKm: yearRow ? yearRow.distanceKm : stats.totalDistanceKm,
        unlockedMedals,
        topRouteName: topRoute ? (locale === 'zh-CN' ? topRoute.nameZh : topRoute.nameEn) : 'AtlasSeal',
        topRoutePercent: topRoute?.percent ?? 0
      })
      const bytes = await canvasToPngBytes(canvas)
      const filename = `atlasseal-story-${selectedYear}.png`
      const ok =
        share && bridge.shareBinaryFile
          ? await bridge.shareBinaryFile(filename, bytes, 'image/png', yearLabel)
          : await bridge.saveBinaryFile(filename, bytes, 'image/png')
      if (ok) toast(tr(locale, `已导出年度故事海报：${filename}`, `Exported Story Poster: ${filename}`), 'success')
    } finally {
      setExporting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(locale, '年度足迹故事卡', 'Annual Footprints Story')}
      subtitle={tr(locale, '左右滑动或点击翻页，支持一键导出高清竖版故事海报 PNG', 'Swipe or step through slides and export a high-res PNG Story Poster')}
      size="lg"
      closeLabel={tr(locale, '关闭', 'Close')}
      testId="annual-story-modal"
    >
      <ThemeScope theme={theme} className="asf-stack">
        <div className="asf-row" role="group" aria-label={tr(locale, '选择年份', 'Choose Year')}>
          <button
            type="button"
            className="asf-chip"
            aria-pressed={selectedYear === 'all'}
            onClick={() => {
              setSelectedYear('all')
              setSlideIdx(0)
            }}
          >
            {tr(locale, '全部年份', 'All Time')}
          </button>
          {stats.byYear.map((y) => (
            <button
              key={y.year}
              type="button"
              className="asf-chip"
              aria-pressed={selectedYear === y.year}
              onClick={() => {
                setSelectedYear(y.year)
                setSlideIdx(0)
              }}
            >
              {y.year}
            </button>
          ))}
        </div>

        {/* SWIPEABLE STORY SLIDE STAGE */}
        <div
          onPointerDown={(e) => {
            swipeStartX.current = e.clientX
          }}
          onPointerUp={(e) => {
            if (swipeStartX.current === null) return
            const dx = e.clientX - swipeStartX.current
            swipeStartX.current = null
            if (Math.abs(dx) > 40) {
              setSlideIdx((prev) => (dx < 0 ? (prev + 1) % slides.length : (prev - 1 + slides.length) % slides.length))
            }
          }}
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') setSlideIdx((prev) => (prev + 1) % slides.length)
            if (e.key === 'ArrowLeft') setSlideIdx((prev) => (prev - 1 + slides.length) % slides.length)
          }}
          data-testid="annual-story-slide"
          style={{
            minHeight: 320,
            borderRadius: 20,
            padding: '32px 24px',
            background: 'radial-gradient(circle at 80% 15%, rgba(229,185,92,0.22), transparent 55%), linear-gradient(160deg, #0b1020 0%, #16213d 100%)',
            border: '1px solid rgba(229,185,92,0.45)',
            color: '#F3EFE6',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 16,
            userSelect: 'none'
          }}
        >
          <div className="asf-row-between">
            <span className="asf-badge asf-badge-accent">{safeSlide.badge}</span>
            <div className="asf-row" style={{ gap: 6 }}>
              {safeSlide.id === 'world' ? <Globe2 size={18} color="#E5B95C" aria-hidden /> : null}
              {safeSlide.id === 'distance' ? <Compass size={18} color="#5FD3E0" aria-hidden /> : null}
              {safeSlide.id === 'crown' ? <Award size={18} color="#E5B95C" aria-hidden /> : null}
              {safeSlide.id === 'cover' || safeSlide.id === 'persona' ? <Sparkles size={18} color="#E5B95C" aria-hidden /> : null}
            </div>
          </div>

          <div className="asf-stack" style={{ gap: 10 }}>
            <div style={{ fontSize: 'clamp(28px, 5vw, 44px)', fontWeight: 800, color: '#E5B95C', fontFamily: 'Georgia, "Noto Serif SC", serif' }}>
              {safeSlide.hero}
            </div>
            <h3 style={{ margin: 0, fontSize: 22, color: '#F3EFE6' }}>{safeSlide.title}</h3>
            <p style={{ margin: 0, fontSize: 15, lineHeight: 1.7, color: '#D4CEC0', maxWidth: 620 }}>
              {safeSlide.body}
            </p>
          </div>

          <div className="asf-row-between">
            <div className="asf-row" style={{ gap: 6 }}>
              {slides.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`${idx + 1} / ${slides.length}`}
                  onClick={() => setSlideIdx(idx)}
                  style={{
                    width: idx === slideIdx ? 28 : 10,
                    height: 10,
                    borderRadius: 999,
                    border: 0,
                    background: idx === slideIdx ? '#E5B95C' : 'rgba(243,239,230,0.32)',
                    cursor: 'pointer',
                    transition: 'width 0.2s ease'
                  }}
                />
              ))}
            </div>
            <div className="asf-row">
              <button
                type="button"
                className="asf-icon-btn"
                style={{ color: '#F3EFE6', borderColor: 'rgba(243,239,230,0.3)' }}
                onClick={() => setSlideIdx((prev) => (prev - 1 + slides.length) % slides.length)}
                aria-label={tr(locale, '上一页', 'Previous slide')}
              >
                <ChevronLeft size={18} aria-hidden />
              </button>
              <button
                type="button"
                className="asf-icon-btn"
                style={{ color: '#F3EFE6', borderColor: 'rgba(243,239,230,0.3)' }}
                onClick={() => setSlideIdx((prev) => (prev + 1) % slides.length)}
                aria-label={tr(locale, '下一页', 'Next slide')}
              >
                <ChevronRight size={18} aria-hidden />
              </button>
            </div>
          </div>
        </div>

        <div className="asf-row">
          <button
            type="button"
            className="asf-btn asf-btn-primary"
            onClick={() => void handleExportPoster(false)}
            disabled={exporting}
            data-testid="story-export-png-btn"
          >
            <Download size={18} aria-hidden />
            {exporting ? tr(locale, '正在生成海报…', 'Rendering poster…') : tr(locale, '导出高清故事海报 PNG', 'Export Story Poster PNG')}
          </button>
          {bridge.shareBinaryFile ? (
            <button
              type="button"
              className="asf-btn"
              onClick={() => void handleExportPoster(true)}
              disabled={exporting}
            >
              <Share2 size={18} aria-hidden />
              {tr(locale, '分享海报', 'Share Poster')}
            </button>
          ) : null}
        </div>
      </ThemeScope>
    </Modal>
  )
}
