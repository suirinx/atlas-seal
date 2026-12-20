import { useId, useMemo, type ReactNode } from 'react'
import { BookOpen, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  maskSensitiveText,
  type AppLocale,
  type PassportCoverTheme
} from '@atlas-seal/core'
import { tp } from './passportI18n'
import { guillochePaths, rosettePath, safeId } from './stampGeometry'

export const COVER_THEMES: readonly {
  id: PassportCoverTheme
  swatch: string
  bgStart: string
  bgEnd: string
  foil: string
  labelKey: 'cover.burgundy' | 'cover.navy' | 'cover.emerald' | 'cover.obsidian'
}[] = [
  {
    id: 'burgundy',
    swatch: '#631D2D',
    bgStart: '#571928',
    bgEnd: '#2B0A12',
    foil: '#EBC878',
    labelKey: 'cover.burgundy'
  },
  {
    id: 'navy',
    swatch: '#162B4E',
    bgStart: '#152A4E',
    bgEnd: '#091428',
    foil: '#E8C574',
    labelKey: 'cover.navy'
  },
  {
    id: 'emerald',
    swatch: '#163F32',
    bgStart: '#164234',
    bgEnd: '#091F18',
    foil: '#E9C97B',
    labelKey: 'cover.emerald'
  },
  {
    id: 'obsidian',
    swatch: '#1E212E',
    bgStart: '#202330',
    bgEnd: '#0C0D14',
    foil: '#E5B95C',
    labelKey: 'cover.obsidian'
  }
] as const

export function getCoverPalette(theme: PassportCoverTheme) {
  return COVER_THEMES.find((c) => c.id === theme) ?? COVER_THEMES[1]
}

/* ========================= Tactile Leather Passport Cover ========================= */

export interface PassportBookCoverProps {
  coverTheme: PassportCoverTheme
  onChangeCover: (theme: PassportCoverTheme) => void
  onOpenBook: () => void
  holderName: string
  totalStamps: number
  locale: AppLocale
  privacyMode: boolean
}

export function PassportBookCover({
  coverTheme,
  onChangeCover,
  onOpenBook,
  holderName,
  totalStamps,
  locale,
  privacyMode
}: PassportBookCoverProps) {
  const uid = safeId(useId())
  const palette = getCoverPalette(coverTheme)
  const safeHolder = maskSensitiveText(holderName, privacyMode) || 'ATLAS TRAVELER'

  return (
    <div className="asp-cover-stage">
      <div
        className="asp-cover-book"
        style={{
          background: `linear-gradient(148deg, ${palette.bgStart} 0%, ${palette.bgEnd} 100%)`
        }}
      >
        {/* Leather grain & spine crease overlay */}
        <svg className="asp-cover-grain" viewBox="0 0 360 500" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <filter id={`${uid}-grain`}>
              <feTurbulence type="fractalNoise" baseFrequency="0.92" numOctaves="3" seed="17" />
              <feColorMatrix type="saturate" values="0" />
            </filter>
            <linearGradient id={`${uid}-foil`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#B88A30" />
              <stop offset="35%" stopColor={palette.foil} />
              <stop offset="55%" stopColor="#FFF0BD" />
              <stop offset="80%" stopColor="#C89B3C" />
              <stop offset="100%" stopColor="#946A1B" />
            </linearGradient>
          </defs>
          <rect width="360" height="500" filter={`url(#${uid}-grain)`} opacity="0.16" />
          {/* Spine shadow & stitched frame */}
          <rect x="0" y="0" width="22" height="500" fill="rgba(0,0,0,0.34)" />
          <line x1="22" y1="0" x2="22" y2="500" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
          <rect
            x="32"
            y="18"
            width="310"
            height="464"
            rx="12"
            fill="none"
            stroke={`url(#${uid}-foil)`}
            strokeWidth="1.2"
            strokeDasharray="5 3.5"
            opacity="0.55"
          />
        </svg>

        <div className="asp-cover-content" style={{ color: palette.foil }}>
          <div className="asp-cover-top">
            <span className="asp-cover-republic">{tp(locale, 'cover.republic')}</span>
          </div>

          {/* Original embossed celestial astrolabe & seal crest (zero third-party coat of arms) */}
          <div className="asp-cover-crest" aria-hidden="true">
            <svg viewBox="0 0 180 180" width="142" height="142">
              <defs>
                <linearGradient id={`${uid}-crest-foil`} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#C19236" />
                  <stop offset="40%" stopColor="#F5DC93" />
                  <stop offset="70%" stopColor="#D9AB4E" />
                  <stop offset="100%" stopColor="#9D7220" />
                </linearGradient>
              </defs>
              <g stroke={`url(#${uid}-crest-foil)`} fill="none">
                <circle cx="90" cy="90" r="76" strokeWidth="2.2" />
                <circle cx="90" cy="90" r="68" strokeWidth="1" strokeDasharray="3 3" />
                <circle cx="90" cy="90" r="48" strokeWidth="1.4" />
                {/* Meridian & latitude arcs */}
                <ellipse cx="90" cy="90" rx="24" ry="48" strokeWidth="1" opacity="0.82" />
                <ellipse cx="90" cy="90" rx="48" ry="20" strokeWidth="1" opacity="0.82" />
                <line x1="42" y1="90" x2="138" y2="90" strokeWidth="1" />
                <line x1="90" y1="42" x2="90" y2="138" strokeWidth="1" />
                {/* Eight-point compass star */}
                <path
                  d="M 90 18 L 97 78 L 162 90 L 97 102 L 90 162 L 83 102 L 18 90 L 83 78 Z"
                  fill={`url(#${uid}-crest-foil)`}
                  fillOpacity="0.22"
                  strokeWidth="1.5"
                />
                {/* Inner carved seal square */}
                <rect x="74" y="74" width="32" height="32" rx="4" fill={palette.bgEnd} strokeWidth="2" />
                <text
                  x="90"
                  y="97"
                  textAnchor="middle"
                  fill={`url(#${uid}-crest-foil)`}
                  stroke="none"
                  fontSize="20"
                  fontWeight="800"
                  fontFamily="'Noto Serif SC', Georgia, serif"
                >
                  篆
                </text>
              </g>
            </svg>
          </div>

          <div className="asp-cover-title-block">
            <div className="asp-cover-passport-word">{tp(locale, 'cover.passport')}</div>
            <div className="asp-cover-holder">{safeHolder}</div>
            <div className="asp-cover-stamps tnum">
              {tp(locale, 'bio.stamps')}: {totalStamps}
            </div>
          </div>

          {/* Embossed biometric archive symbol */}
          <div className="asp-cover-chip" aria-hidden="true">
            <svg viewBox="0 0 64 36" width="44" height="24">
              <rect x="4" y="4" width="56" height="28" rx="4" fill="none" stroke={palette.foil} strokeWidth="2" />
              <line x1="4" y1="18" x2="21" y2="18" stroke={palette.foil} strokeWidth="2" />
              <line x1="43" y1="18" x2="60" y2="18" stroke={palette.foil} strokeWidth="2" />
              <circle cx="32" cy="18" r="7" fill="none" stroke={palette.foil} strokeWidth="2" />
            </svg>
          </div>

          <button type="button" className="asp-cover-open-btn" onClick={onOpenBook}>
            <BookOpen size={18} aria-hidden="true" />
            <span>{tp(locale, 'cover.open')}</span>
          </button>
        </div>
      </div>

      {/* 4 Leather Cover Theme Switcher */}
      <div className="asp-cover-switcher" role="radiogroup" aria-label={tp(locale, 'cover.label')}>
        <span className="asp-cover-switcher-label">{tp(locale, 'cover.label')}</span>
        <div className="asp-cover-swatches">
          {COVER_THEMES.map((item) => {
            const active = item.id === coverTheme
            return (
              <button
                key={item.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`asp-swatch-btn${active ? ' is-active' : ''}`}
                onClick={() => onChangeCover(item.id)}
              >
                <span className="asp-swatch-dot" style={{ background: item.swatch, borderColor: item.foil }} />
                <span>{tp(locale, item.labelKey)}</span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/* ========================= Inner Guilloché Spread Shell ========================= */

export interface PassportSpreadShellProps {
  coverTheme: PassportCoverTheme
  pageTitle: string
  pageSubtitle?: string
  pageNumber: number
  totalPages: number
  flipDir: 'next' | 'prev' | 'none'
  locale: AppLocale
  onPrev: () => void
  onNext: () => void
  canPrev: boolean
  canNext: boolean
  headerExtra?: ReactNode
  children: ReactNode
}

export function PassportSpreadShell({
  coverTheme,
  pageTitle,
  pageSubtitle,
  pageNumber,
  totalPages,
  flipDir,
  locale,
  onPrev,
  onNext,
  canPrev,
  canNext,
  headerExtra,
  children
}: PassportSpreadShellProps) {
  const palette = getCoverPalette(coverTheme)
  const wavePaths = useMemo(() => guillochePaths(920, 520, pageNumber * 13 + 5, 8), [pageNumber])
  const rosette = useMemo(() => rosettePath(460, 260, 140, 42, 68, 9), [])

  return (
    <div
      className="asp-spread-binding"
      style={{
        background: `linear-gradient(145deg, ${palette.bgStart}, ${palette.bgEnd})`
      }}
    >
      <div
        key={`${pageNumber}-${flipDir}`}
        className={`asp-paper-sheet${flipDir === 'next' ? ' asp-flip-next' : flipDir === 'prev' ? ' asp-flip-prev' : ''}`}
      >
        {/* Guilloché security line pattern & watermark */}
        <svg className="asp-guilloche-bg" viewBox="0 0 920 520" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="#BFA97E" fill="none" strokeWidth="0.7" opacity="0.26">
            {wavePaths.map((d, i) => (
              <path key={i} d={d} />
            ))}
          </g>
          <path d={rosette} fill="none" stroke="#B69963" strokeWidth="0.65" opacity="0.16" />
        </svg>

        {/* Center book spine gutter crease (visible on desktop wide spreads) */}
        <div className="asp-spine-crease" aria-hidden="true" />

        <div className="asp-paper-inner">
          <div className="asp-paper-topbar">
            <div>
              <h2 className="asp-paper-title">{pageTitle}</h2>
              {pageSubtitle && <p className="asp-paper-sub">{pageSubtitle}</p>}
            </div>
            <div className="asp-paper-top-right">
              {headerExtra}
              <span className="asp-page-num tnum">
                {tp(locale, 'nav.page', { n: pageNumber })} · {tp(locale, 'nav.pageOf', { a: pageNumber, b: totalPages })}
              </span>
            </div>
          </div>

          <div className="asp-paper-body">{children}</div>

          <div className="asp-paper-footer">
            <button
              type="button"
              className="asp-page-turn-btn"
              onClick={onPrev}
              disabled={!canPrev}
              aria-label={tp(locale, 'nav.prev')}
            >
              <ChevronLeft size={18} aria-hidden="true" />
              <span>{tp(locale, 'nav.prev')}</span>
            </button>
            <span className="asp-watermark-line">ATLASSEAL PERSONAL PASSPORT ARCHIVE</span>
            <button
              type="button"
              className="asp-page-turn-btn"
              onClick={onNext}
              disabled={!canNext}
              aria-label={tp(locale, 'nav.next')}
            >
              <span>{tp(locale, 'nav.next')}</span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
