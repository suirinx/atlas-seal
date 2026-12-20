import { useId } from 'react'
import {
  PRIVACY_MASK_TEXT,
  maskSensitiveText,
  type AppLocale,
  type CityStampRecord,
  type ComboStampProgress,
  type CountryStampRecord,
  type CustomStamp,
  type ProvinceSealRecord,
  type SpecialMilestoneStamp
} from '@atlas-seal/core'
import { getEmblemPaths, getMotifPaths } from './landmarkMotifs'
import { formatStampDate, tp } from './passportI18n'
import {
  PAPER,
  arcPath,
  derivePortCode,
  hashString,
  normalizeShape,
  safeId,
  serratedCircle,
  shapePath,
  stampTilt
} from './stampGeometry'

/** Shared reusable SVG defs for organic rubber/cinnabar ink grain and debossed blind-impression relief. */
function StampFilterDefs({ uid, gold }: { uid: string; gold?: boolean }) {
  return (
    <defs>
      <filter id={`${uid}-ink`} x="-6%" y="-6%" width="112%" height="112%">
        <feTurbulence
          type="fractalNoise"
          baseFrequency="0.68"
          numOctaves="2"
          seed={hashString(uid) % 997}
          result="noise"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="noise"
          scale="1.25"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>

      {/* Debossed blind impression: same paper color with recessed inner bevel shadow */}
      <filter id={`${uid}-blind`} x="-8%" y="-8%" width="116%" height="116%">
        <feOffset dx="-0.9" dy="-0.9" in="SourceAlpha" result="offDark" />
        <feGaussianBlur stdDeviation="0.8" in="offDark" result="blurDark" />
        <feFlood floodColor="#856F49" floodOpacity="0.48" result="colDark" />
        <feComposite in="colDark" in2="blurDark" operator="in" result="darkShadow" />

        <feOffset dx="0.9" dy="0.9" in="SourceAlpha" result="offLight" />
        <feGaussianBlur stdDeviation="0.6" in="offLight" result="blurLight" />
        <feFlood floodColor="#FFFDF7" floodOpacity="0.82" result="colLight" />
        <feComposite in="colLight" in2="blurLight" operator="in" result="lightHighlight" />

        <feFlood floodColor={PAPER.deep} floodOpacity="0.85" result="paperFill" />
        <feComposite in="paperFill" in2="SourceAlpha" operator="in" result="base" />

        <feMerge>
          <feMergeNode in="lightHighlight" />
          <feMergeNode in="darkShadow" />
          <feMergeNode in="base" />
        </feMerge>
      </filter>

      {gold && (
        <linearGradient id={`${uid}-gold`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#9C7123" />
          <stop offset="32%" stopColor="#E4B858" />
          <stop offset="56%" stopColor="#F8E19E" />
          <stop offset="78%" stopColor="#B8872C" />
          <stop offset="100%" stopColor="#7C5616" />
        </linearGradient>
      )}
    </defs>
  )
}

/* ========================= 1. Country Entry / Exit Stamp ========================= */

export interface CountryStampSvgProps {
  record: CountryStampRecord
  locale: AppLocale
  privacyMode?: boolean
  collected?: boolean
  direction?: 'entry' | 'exit'
  size?: number
  tilt?: boolean
  className?: string
}

export function CountryStampSvg({
  record,
  locale,
  privacyMode = false,
  collected = true,
  direction = 'entry',
  size = 168,
  tilt = true,
  className
}: CountryStampSvgProps) {
  const uid = safeId(useId())
  const shape = normalizeShape(record.shape)
  const w = 180
  const h = shape === 'round' || shape === 'octagonal' || shape === 'diamond' ? 160 : 126
  const cx = w / 2
  const cy = h / 2
  const angle = tilt ? stampTilt(record.id, 5.5) : 0

  const ink = collected ? record.colorHex : '#B9AA8B'
  const outer = shapePath(shape, w, h, 7)
  const inner = shapePath(shape, w, h, 13)
  const dateText = collected ? formatStampDate(record.firstVisitedAt, locale) : '--.--.--'
  const portCode = collected
    ? derivePortCode(record.portOfEntry, record.countryCode, privacyMode)
    : record.countryCode.slice(0, 3).toUpperCase()
  const stayLabel = collected
    ? tp(locale, 'entry.stay', { n: record.totalStayDays })
    : tp(locale, 'entry.awaiting')
  const dirLabel = direction === 'exit' ? tp(locale, 'entry.exit') : tp(locale, 'entry.entry')
  const primaryTitle = record.nativeStampName || (locale === 'zh-CN' ? record.nameZh : record.nameEn)
  const subTitle = locale === 'zh-CN' ? record.nameZh : record.nameEn

  const displayTitle =
    primaryTitle.length > 18 ? `${primaryTitle.slice(0, 17)}…` : primaryTitle

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={size}
      height={Math.round((size * h) / w)}
      className={className}
      role="img"
      aria-label={`${subTitle} ${dirLabel} ${dateText}`}
      style={{
        overflow: 'visible',
        transform: angle ? `rotate(${angle}deg)` : undefined
      }}
    >
      <StampFilterDefs uid={uid} />
      <g filter={collected ? `url(#${uid}-ink)` : `url(#${uid}-blind)`} opacity={collected ? 0.92 : 0.88}>
        <path
          d={outer}
          fill={collected ? 'none' : PAPER.base}
          stroke={ink}
          strokeWidth={shape === 'octagonal' ? 3.2 : 2.8}
          strokeLinejoin="round"
        />
        <path
          d={inner}
          fill="none"
          stroke={ink}
          strokeWidth="1.2"
          strokeDasharray={shape === 'oval' ? '3 2' : undefined}
        />

        {/* Top native country script */}
        <text
          x={cx}
          y={shape === 'round' || shape === 'diamond' ? cy - 32 : 34}
          textAnchor="middle"
          fill={ink}
          fontSize={displayTitle.length > 12 ? 9.5 : 11.5}
          fontWeight="700"
          letterSpacing="0.06em"
          fontFamily="Georgia, 'Noto Serif SC', serif"
        >
          {displayTitle}
        </text>

        {/* Horizontal customs dividers */}
        <line
          x1={shape === 'diamond' ? 42 : 24}
          y1={cy - 15}
          x2={shape === 'diamond' ? w - 42 : w - 24}
          y2={cy - 15}
          stroke={ink}
          strokeWidth="1"
          strokeOpacity="0.7"
        />
        <line
          x1={shape === 'diamond' ? 42 : 24}
          y1={cy + 16}
          x2={shape === 'diamond' ? w - 42 : w - 24}
          y2={cy + 16}
          stroke={ink}
          strokeWidth="1"
          strokeOpacity="0.7"
        />

        {/* Center date stamp (tabular numerals) */}
        <text
          x={cx}
          y={cy + 5}
          textAnchor="middle"
          fill={ink}
          fontSize="13.5"
          fontWeight="800"
          letterSpacing="0.08em"
          fontFamily="'JetBrains Mono', ui-monospace, monospace"
        >
          {dateText}
        </text>

        {/* Entry / Exit directional badge + port code */}
        <g transform={`translate(${cx - 46}, ${cy + 22})`}>
          {direction === 'entry' ? (
            <path d="M 0 6 L 10 6 L 7 2 M 10 6 L 7 10" fill="none" stroke={ink} strokeWidth="1.5" strokeLinecap="round" />
          ) : (
            <path d="M 10 6 L 0 6 L 3 2 M 0 6 L 3 10" fill="none" stroke={ink} strokeWidth="1.5" strokeLinecap="round" />
          )}
          <text
            x="14"
            y="9.5"
            fill={ink}
            fontSize="8.5"
            fontWeight="700"
            letterSpacing="0.08em"
          >
            {dirLabel}
          </text>
        </g>

        <text
          x={cx + 46}
          y={cy + 31.5}
          textAnchor="end"
          fill={ink}
          fontSize="8.5"
          fontWeight="700"
          letterSpacing="0.1em"
          fontFamily="'JetBrains Mono', ui-monospace, monospace"
        >
          {portCode}
        </text>

        {/* Bottom stay duration & secondary name */}
        <text
          x={cx}
          y={h - (shape === 'diamond' ? 24 : 18)}
          textAnchor="middle"
          fill={ink}
          fontSize="8.2"
          fontWeight="600"
          letterSpacing="0.05em"
        >
          {`${record.countryCode} · ${stayLabel}`}
        </text>
      </g>
    </svg>
  )
}

/* ========================= 2. China Province Cinnabar Seal ========================= */

export interface ProvinceSealSvgProps {
  seal: ProvinceSealRecord
  locale: AppLocale
  size?: number
  className?: string
}

export function ProvinceSealSvg({ seal, locale, size = 60, className }: ProvinceSealSvgProps) {
  const uid = safeId(useId())
  const label = locale === 'zh-CN' ? seal.nameZh : seal.nameEn

  if (!seal.lit) {
    // Debossed paper blind-impression: zero ink, recessed paper relief
    return (
      <svg
        viewBox="0 0 80 80"
        width={size}
        height={size}
        className={className}
        role="img"
        aria-label={`${label} (${tp(locale, 'detail.uncollected')})`}
      >
        <StampFilterDefs uid={uid} />
        <g filter={`url(#${uid}-blind)`}>
          <rect
            x="7"
            y="7"
            width="66"
            height="66"
            rx="6"
            fill="none"
            stroke="#C7B796"
            strokeWidth="3.2"
          />
          <rect
            x="13"
            y="13"
            width="54"
            height="54"
            rx="3"
            fill="none"
            stroke="#C7B796"
            strokeWidth="1.2"
          />
          <text
            x="40"
            y="52"
            textAnchor="middle"
            fill="#C7B796"
            fontSize="36"
            fontWeight="800"
            fontFamily="'Noto Serif SC', 'STKaiti', Georgia, serif"
          >
            {seal.sealChar}
          </text>
        </g>
      </svg>
    )
  }

  // Visited: rich cinnabar ink seal with organic ink-grain displacement & carved corners
  const angle = stampTilt(`prov-${seal.code}`, 3.8)
  return (
    <svg
      viewBox="0 0 80 80"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label={`${label} (${tp(locale, 'detail.collected')})`}
      style={{ transform: `rotate(${angle}deg)` }}
    >
      <StampFilterDefs uid={uid} />
      <g filter={`url(#${uid}-ink)`}>
        <rect
          x="6"
          y="6"
          width="68"
          height="68"
          rx="7"
          fill={PAPER.cinnabar}
          fillOpacity="0.93"
        />
        <rect
          x="10.5"
          y="10.5"
          width="59"
          height="59"
          rx="4"
          fill="none"
          stroke={PAPER.base}
          strokeWidth="1.6"
          strokeOpacity="0.88"
        />
        {/* Carved corner notches */}
        <path
          d="M 15 15 L 21 15 M 59 15 L 65 15 M 15 65 L 21 65 M 59 65 L 65 65"
          stroke={PAPER.base}
          strokeWidth="1.1"
          strokeOpacity="0.6"
        />
        <text
          x="40"
          y="53"
          textAnchor="middle"
          fill={PAPER.base}
          fontSize="37"
          fontWeight="800"
          fontFamily="'Noto Serif SC', 'STKaiti', Georgia, serif"
        >
          {seal.sealChar}
        </text>
      </g>
    </svg>
  )
}

/* ========================= 3. City Station Stamp (Track OR Landmark Motif) ========================= */

export interface CityStampSvgProps {
  record: CityStampRecord
  locale: AppLocale
  collected?: boolean
  size?: number
  tilt?: boolean
  className?: string
}

export function CityStampSvg({
  record,
  locale,
  collected = true,
  size = 156,
  tilt = true,
  className
}: CityStampSvgProps) {
  const uid = safeId(useId())
  const palette = ['#2B5B84', '#8A3B2B', '#2F6F5E', '#6D4364', '#8B5A2B', '#3E4C88']
  const ink = collected ? palette[hashString(record.cityId) % palette.length] : '#B9AA8B'
  const angle = tilt ? stampTilt(record.id, 4.5) : 0
  const cityName = locale === 'zh-CN' ? record.nameZh : record.nameEn
  const tagline = locale === 'zh-CN' ? record.taglineZh : record.taglineEn
  const shortTag = tagline.length > 22 ? `${tagline.slice(0, 21)}…` : tagline
  const dateText = collected ? formatStampDate(record.firstVisitedAt, locale) : '----.--.--'
  const hasRoute = Boolean(record.normalizedRoute && record.normalizedRoute.length >= 2)
  const routePoints = hasRoute
    ? record.normalizedRoute!
        .map((p) => `${(58 + p.x * 64).toFixed(1)},${(58 + p.y * 54).toFixed(1)}`)
        .join(' ')
    : ''
  const motifPaths = getMotifPaths(record.motifKey)

  return (
    <svg
      viewBox="0 0 180 180"
      width={size}
      height={size}
      className={className}
      role="img"
      aria-label={`${cityName} · ${dateText}`}
      style={{ transform: angle ? `rotate(${angle}deg)` : undefined }}
    >
      <StampFilterDefs uid={uid} />
      <defs>
        <path id={`${uid}-top-arc`} d={arcPath(90, 90, 68, 'top')} />
        <path id={`${uid}-bot-arc`} d={arcPath(90, 90, 72, 'bottom')} />
      </defs>

      <g filter={collected ? `url(#${uid}-ink)` : `url(#${uid}-blind)`} opacity={collected ? 0.92 : 0.88}>
        {/* Outer serrated station border */}
        <path
          d={serratedCircle(90, 90, 84, 36, 3.2)}
          fill={collected ? 'none' : PAPER.base}
          stroke={ink}
          strokeWidth="2.1"
        />
        <circle cx="90" cy="90" r="76" fill="none" stroke={ink} strokeWidth="1" strokeDasharray="3 2" />
        <circle cx="90" cy="90" r="52" fill="none" stroke={ink} strokeWidth="1.4" />

        {/* Curved city title */}
        <text
          fill={ink}
          fontSize={cityName.length > 10 ? 10 : 12}
          fontWeight="800"
          letterSpacing="0.1em"
          fontFamily="Georgia, 'Noto Serif SC', serif"
        >
          <textPath href={`#${uid}-top-arc`} startOffset="50%" textAnchor="middle">
            {cityName.toUpperCase()}
          </textPath>
        </text>

        {/* Curved bilingual tagline */}
        <text
          fill={ink}
          fontSize="7.4"
          fontWeight="600"
          letterSpacing="0.04em"
        >
          <textPath href={`#${uid}-bot-arc`} startOffset="50%" textAnchor="middle">
            {shortTag}
          </textPath>
        </text>

        {/* Center medallion: normalized first-day track OR procedural geometric landmark */}
        {hasRoute ? (
          <g>
            <polyline
              points={routePoints}
              fill="none"
              stroke={ink}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {record.normalizedRoute && (
              <>
                <circle
                  cx={58 + record.normalizedRoute[0].x * 64}
                  cy={58 + record.normalizedRoute[0].y * 54}
                  r="3.2"
                  fill={ink}
                />
                <circle
                  cx={58 + record.normalizedRoute[record.normalizedRoute.length - 1].x * 64}
                  cy={58 + record.normalizedRoute[record.normalizedRoute.length - 1].y * 54}
                  r="4"
                  fill="none"
                  stroke={ink}
                  strokeWidth="1.6"
                />
              </>
            )}
          </g>
        ) : (
          <g transform="translate(56, 52) scale(0.68)">
            {motifPaths.map((d, idx) => (
              <path
                key={idx}
                d={d}
                fill="none"
                stroke={ink}
                strokeWidth="3.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </g>
        )}

        {/* Date ribbon across lower center */}
        <rect
          x="45"
          y="118"
          width="90"
          height="16"
          rx="3"
          fill={PAPER.base}
          stroke={ink}
          strokeWidth="1.1"
        />
        <text
          x="90"
          y="129.5"
          textAnchor="middle"
          fill={ink}
          fontSize="9"
          fontWeight="800"
          fontFamily="'JetBrains Mono', ui-monospace, monospace"
        >
          {dateText}
        </text>
      </g>
    </svg>
  )
}

/* ========================= 4. Milestone & Four Corners Stamp ========================= */

export interface MilestoneStampSvgProps {
  milestone: SpecialMilestoneStamp
  locale: AppLocale
  privacyMode?: boolean
  size?: number
  className?: string
}

function getMilestoneGlyph(kind: SpecialMilestoneStamp['kind'], locale: AppLocale): {
  badge: string
  paths: readonly string[]
} {
  switch (kind) {
    case 'extreme_north':
      return {
        badge: tp(locale, 'mile.north'),
        paths: ['M50 14 L64 52 L50 44 L36 52 Z', 'M50 44 L50 86', 'M32 70 L68 70']
      }
    case 'extreme_south':
      return {
        badge: tp(locale, 'mile.south'),
        paths: ['M50 86 L64 48 L50 56 L36 48 Z', 'M50 14 L50 56', 'M32 30 L68 30']
      }
    case 'extreme_east':
      return {
        badge: tp(locale, 'mile.east'),
        paths: ['M86 50 L48 36 L56 50 L48 64 Z', 'M14 50 L56 50', 'M30 32 L30 68']
      }
    case 'extreme_west':
      return {
        badge: tp(locale, 'mile.west'),
        paths: ['M14 50 L52 36 L44 50 L52 64 Z', 'M44 50 L86 50', 'M70 32 L70 68']
      }
    case 'highest_altitude':
      return {
        badge: 'ALT',
        paths: ['M12 82 L46 24 L62 52 L74 34 L90 82 Z', 'M36 40 L46 24 L56 40']
      }
    case 'crossed_equator':
      return {
        badge: '0°',
        paths: ['M50 50 m -32 0 a 32 32 0 1 0 64 0 a 32 32 0 1 0 -64 0', 'M10 50 L90 50', 'M50 18 Q68 50 50 82 M50 18 Q32 50 50 82']
      }
    case 'crossed_idl':
      return {
        badge: '180°',
        paths: ['M50 12 L50 38 L62 50 L38 64 L50 76 L50 90', 'M18 50 L32 50 M68 50 L82 50']
      }
    case 'arctic_circle':
      return {
        badge: '66.5°N',
        paths: ['M50 14 L50 86 M18 32 L82 68 M18 68 L82 32', 'M50 50 m -12 0 a 12 12 0 1 0 24 0 a 12 12 0 1 0 -24 0']
      }
    case 'new_years_eve_abroad':
      return {
        badge: '12·31',
        paths: ['M50 16 L55 38 L78 38 L60 52 L66 76 L50 62 L34 76 L40 52 L22 38 L45 38 Z']
      }
  }
}

export function MilestoneStampSvg({
  milestone,
  locale,
  privacyMode = false,
  size = 166,
  className
}: MilestoneStampSvgProps) {
  const uid = safeId(useId())
  const unlocked = milestone.unlocked
  const glyph = getMilestoneGlyph(milestone.kind, locale)
  const title = locale === 'zh-CN' ? milestone.titleZh : milestone.titleEn
  const location =
    privacyMode && milestone.locationLabel !== '--'
      ? PRIVACY_MASK_TEXT
      : milestone.locationLabel
  const stroke = unlocked ? `url(#${uid}-gold)` : '#B9AA8B'
  const textFill = unlocked ? '#7C5412' : '#B3A281'

  return (
    <svg
      viewBox="0 0 180 144"
      width={size}
      height={Math.round((size * 144) / 180)}
      className={className}
      role="img"
      aria-label={`${title} ${milestone.valueLabel}`}
    >
      <StampFilterDefs uid={uid} gold />
      <g filter={unlocked ? undefined : `url(#${uid}-blind)`} opacity={unlocked ? 1 : 0.85}>
        {/* Classic deed-style notched frame */}
        <path
          d="M 16 8 L 164 8 Q 164 16 172 16 L 172 128 Q 164 128 164 136 L 16 136 Q 16 128 8 128 L 8 16 Q 16 16 16 8 Z"
          fill={unlocked ? 'rgba(229, 185, 92, 0.11)' : PAPER.base}
          stroke={stroke}
          strokeWidth="2.6"
        />
        <rect
          x="14"
          y="14"
          width="152"
          height="116"
          rx="3"
          fill="none"
          stroke={stroke}
          strokeWidth="1"
          strokeDasharray="4 2"
        />

        {/* Top deed banner */}
        <text
          x="90"
          y="33"
          textAnchor="middle"
          fill={textFill}
          fontSize="11.5"
          fontWeight="800"
          letterSpacing="0.12em"
          fontFamily="Georgia, 'Noto Serif SC', serif"
        >
          {title}
        </text>

        {/* Left compass/emblem badge */}
        <g transform="translate(22, 42) scale(0.46)">
          {glyph.paths.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="none"
              stroke={stroke}
              strokeWidth="4.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </g>

        {/* Right deed telemetry */}
        <text
          x="154"
          y="63"
          textAnchor="end"
          fill={textFill}
          fontSize="14"
          fontWeight="800"
          fontFamily="'JetBrains Mono', ui-monospace, monospace"
        >
          {unlocked ? milestone.valueLabel : tp(locale, 'mile.locked')}
        </text>
        <text
          x="154"
          y="82"
          textAnchor="end"
          fill={textFill}
          fontSize="10"
          fontWeight="600"
        >
          {location.length > 16 ? `${location.slice(0, 15)}…` : location}
        </text>

        <line x1="24" y1="98" x2="156" y2="98" stroke={stroke} strokeWidth="0.9" strokeOpacity="0.6" />

        {/* Deed footer */}
        <text
          x="26"
          y="117"
          fill={textFill}
          fontSize="9"
          fontWeight="700"
          letterSpacing="0.1em"
        >
          {glyph.badge}
        </text>
        <text
          x="154"
          y="117"
          textAnchor="end"
          fill={textFill}
          fontSize="9"
          fontWeight="700"
          fontFamily="'JetBrains Mono', ui-monospace, monospace"
        >
          {unlocked && milestone.achievedAt ? formatStampDate(milestone.achievedAt, locale) : '----.--.--'}
        </text>
      </g>
    </svg>
  )
}

/* ========================= 5. 14 Combo Stamp Sets (seal / route / tag) ========================= */

export interface ComboStampSvgProps {
  progress: ComboStampProgress
  locale: AppLocale
  size?: number
  className?: string
}

export function ComboStampSvg({ progress, locale, size = 192, className }: ComboStampSvgProps) {
  const uid = safeId(useId())
  const { set, matchedIds, progressCount, totalRequired, unlocked } = progress
  const matched = new Set(matchedIds)
  const title = locale === 'zh-CN' ? set.nameZh : set.nameEn
  const subtitle = locale === 'zh-CN' ? set.subtitleZh : set.subtitleEn
  const shortSub = subtitle.length > 26 ? `${subtitle.slice(0, 25)}…` : subtitle
  const accent = unlocked ? set.accentColor : '#A89878'

  if (set.style === 'seal') {
    // Traditional carved seal composition
    return (
      <svg
        viewBox="0 0 200 150"
        width={size}
        height={Math.round((size * 150) / 200)}
        className={className}
        role="img"
        aria-label={`${title} ${progressCount}/${totalRequired}`}
      >
        <StampFilterDefs uid={uid} gold />
        <g filter={unlocked ? `url(#${uid}-ink)` : `url(#${uid}-blind)`}>
          <rect
            x="8"
            y="8"
            width="184"
            height="134"
            rx="10"
            fill={unlocked ? `${accent}14` : PAPER.base}
            stroke={accent}
            strokeWidth="3.2"
          />
          <rect x="15" y="15" width="170" height="120" rx="6" fill="none" stroke={accent} strokeWidth="1.2" />

          {/* Corner seal ornaments */}
          <path d="M 22 22 L 32 22 M 22 22 L 22 32 M 178 22 L 168 22 M 178 22 L 178 32 M 22 128 L 32 128 M 22 128 L 22 118 M 178 128 L 168 128 M 178 128 L 178 118" stroke={accent} strokeWidth="1.6" />

          <text
            x="100"
            y="50"
            textAnchor="middle"
            fill={accent}
            fontSize={title.length > 12 ? 13 : 17}
            fontWeight="800"
            letterSpacing="0.14em"
            fontFamily="Georgia, 'Noto Serif SC', serif"
          >
            {title}
          </text>
          <text x="100" y="70" textAnchor="middle" fill={accent} fontSize="8.2" opacity="0.88">
            {shortSub}
          </text>

          {/* Member stamp pips */}
          <g transform="translate(100, 96)">
            {set.requiredIds.map((id, idx) => {
              const total = set.requiredIds.length
              const spacing = Math.min(22, 130 / Math.max(1, total - 1))
              const x = (idx - (total - 1) / 2) * spacing
              const isLit = matched.has(id)
              return (
                <g key={id} transform={`translate(${x}, 0)`}>
                  <rect
                    x="-7"
                    y="-7"
                    width="14"
                    height="14"
                    rx="2.5"
                    fill={isLit ? accent : 'none'}
                    stroke={accent}
                    strokeWidth="1.3"
                  />
                  {isLit && <circle cx="0" cy="0" r="2.2" fill={PAPER.base} />}
                </g>
              )
            })}
          </g>

          <text
            x="100"
            y="124"
            textAnchor="middle"
            fill={accent}
            fontSize="9"
            fontWeight="700"
            fontFamily="'JetBrains Mono', ui-monospace, monospace"
          >
            {`${tp(locale, 'combo.style.seal')} · ${progressCount}/${totalRequired}`}
          </text>
        </g>
      </svg>
    )
  }

  if (set.style === 'route') {
    // Expedition route chart & waypoint nodes
    const count = set.requiredIds.length
    const waypoints = set.requiredIds.map((id, i) => {
      const x = 28 + (count > 1 ? (i / (count - 1)) * 144 : 72)
      const y = 84 + Math.sin(i * 1.45) * 14
      return { id, x, y, lit: matched.has(id) }
    })
    const routeLine = waypoints.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')

    return (
      <svg
        viewBox="0 0 200 150"
        width={size}
        height={Math.round((size * 150) / 200)}
        className={className}
        role="img"
        aria-label={`${title} ${progressCount}/${totalRequired}`}
      >
        <StampFilterDefs uid={uid} gold />
        <g filter={unlocked ? `url(#${uid}-ink)` : `url(#${uid}-blind)`}>
          <rect
            x="8"
            y="8"
            width="184"
            height="134"
            rx="6"
            fill={unlocked ? `${accent}12` : PAPER.base}
            stroke={accent}
            strokeWidth="2.4"
          />
          <rect x="13" y="13" width="174" height="124" rx="4" fill="none" stroke={accent} strokeWidth="0.9" strokeDasharray="5 3" />

          <text
            x="22"
            y="34"
            fill={accent}
            fontSize={title.length > 14 ? 11.5 : 14}
            fontWeight="800"
            fontFamily="Georgia, 'Noto Serif SC', serif"
          >
            {title}
          </text>
          <text x="22" y="49" fill={accent} fontSize="8" opacity="0.85">
            {shortSub}
          </text>

          {/* Dashed route path */}
          <path d={routeLine} fill="none" stroke={accent} strokeWidth="2" strokeDasharray="4 3" />
          {waypoints.map((wp) => (
            <g key={wp.id}>
              <circle
                cx={wp.x}
                cy={wp.y}
                r={wp.lit ? 6 : 4.5}
                fill={wp.lit ? accent : PAPER.base}
                stroke={accent}
                strokeWidth="1.8"
              />
              {wp.lit && <circle cx={wp.x} cy={wp.y} r="2" fill={PAPER.base} />}
            </g>
          ))}

          <line x1="20" y1="114" x2="180" y2="114" stroke={accent} strokeWidth="0.8" strokeOpacity="0.55" />
          <text x="22" y="129" fill={accent} fontSize="8.5" fontWeight="700" letterSpacing="0.08em">
            {tp(locale, 'combo.style.route')}
          </text>
          <text
            x="178"
            y="129"
            textAnchor="end"
            fill={accent}
            fontSize="9"
            fontWeight="800"
            fontFamily="'JetBrains Mono', ui-monospace, monospace"
          >
            {`${progressCount} / ${totalRequired}`}
          </text>
        </g>
      </svg>
    )
  }

  // 'tag' — Vintage luggage / railway ticket label
  return (
    <svg
      viewBox="0 0 200 150"
      width={size}
      height={Math.round((size * 150) / 200)}
      className={className}
      role="img"
      aria-label={`${title} ${progressCount}/${totalRequired}`}
    >
      <StampFilterDefs uid={uid} gold />
      <g filter={unlocked ? `url(#${uid}-ink)` : `url(#${uid}-blind)`}>
        {/* Notched luggage tag outline */}
        <path
          d="M 28 12 L 186 12 Q 192 12 192 18 L 192 132 Q 192 138 186 138 L 28 138 L 10 112 L 10 38 Z"
          fill={unlocked ? `${accent}15` : PAPER.base}
          stroke={accent}
          strokeWidth="2.5"
          strokeLinejoin="round"
        />
        {/* Tag punch eyelet */}
        <circle cx="28" cy="75" r="7" fill={PAPER.base} stroke={accent} strokeWidth="2" />
        <line x1="44" y1="18" x2="44" y2="132" stroke={accent} strokeWidth="1" strokeDasharray="3 2" />

        <text
          x="54"
          y="42"
          fill={accent}
          fontSize={title.length > 14 ? 12 : 15}
          fontWeight="800"
          fontFamily="Georgia, 'Noto Serif SC', serif"
        >
          {title}
        </text>
        <text x="54" y="58" fill={accent} fontSize="8" opacity="0.86">
          {shortSub}
        </text>

        {/* Ticket bars representing members */}
        <g transform="translate(54, 72)">
          {set.requiredIds.map((id, i) => {
            const lit = matched.has(id)
            return (
              <rect
                key={id}
                x={i * 18}
                y="0"
                width="12"
                height="24"
                rx="2"
                fill={lit ? accent : 'none'}
                stroke={accent}
                strokeWidth="1.4"
              />
            )
          })}
        </g>

        <text x="54" y="122" fill={accent} fontSize="8.5" fontWeight="700" letterSpacing="0.08em">
          {tp(locale, 'combo.style.tag')}
        </text>
        <text
          x="182"
          y="122"
          textAnchor="end"
          fill={accent}
          fontSize="9.5"
          fontWeight="800"
          fontFamily="'JetBrains Mono', ui-monospace, monospace"
        >
          {`${progressCount}/${totalRequired}`}
        </text>
      </g>
    </svg>
  )
}

/* ========================= 6. Custom Commemorative Stamp ========================= */

export interface CustomStampSvgProps {
  stamp: CustomStamp
  locale: AppLocale
  privacyMode?: boolean
  size?: number
  tilt?: boolean
  className?: string
}

export function CustomStampSvg({
  stamp,
  locale,
  privacyMode = false,
  size = 160,
  tilt = true,
  className
}: CustomStampSvgProps) {
  const uid = safeId(useId())
  const shape = normalizeShape(stamp.shape)
  const w = 180
  const h = shape === 'round' || shape === 'octagonal' || shape === 'diamond' ? 160 : 132
  const cx = w / 2
  const cy = h / 2
  const ink = stamp.colorHex || PAPER.cinnabar
  const angle = tilt ? stampTilt(stamp.id, 4) : 0

  const safeTitle = maskSensitiveText(stamp.title, privacyMode) || 'ATLAS SEAL'
  const safeSub = stamp.subtitle ? maskSensitiveText(stamp.subtitle, privacyMode) : ''
  const safeLoc = stamp.locationLabel ? maskSensitiveText(stamp.locationLabel, privacyMode) : ''
  const dateText = formatStampDate(stamp.date, locale)
  const emblem = getEmblemPaths(stamp.iconKey)

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={size}
      height={Math.round((size * h) / w)}
      className={className}
      role="img"
      aria-label={`${safeTitle} ${dateText}`}
      style={{ transform: angle ? `rotate(${angle}deg)` : undefined }}
    >
      <StampFilterDefs uid={uid} />
      <g filter={`url(#${uid}-ink)`} opacity="0.93">
        <path d={shapePath(shape, w, h, 7)} fill="none" stroke={ink} strokeWidth="2.8" strokeLinejoin="round" />
        <path d={shapePath(shape, w, h, 13)} fill="none" stroke={ink} strokeWidth="1.1" strokeDasharray="3 2" />

        {/* Emblem centered in upper band */}
        <g transform={`translate(${cx - 17}, ${shape === 'diamond' ? 22 : 18}) scale(0.34)`}>
          {emblem.map((d, i) => (
            <path
              key={i}
              d={d}
              fill="none"
              stroke={ink}
              strokeWidth="4.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
        </g>

        <text
          x={cx}
          y={cy + 8}
          textAnchor="middle"
          fill={ink}
          fontSize={safeTitle.length > 12 ? 10.5 : 13}
          fontWeight="800"
          letterSpacing="0.06em"
          fontFamily="Georgia, 'Noto Serif SC', serif"
        >
          {safeTitle.length > 16 ? `${safeTitle.slice(0, 15)}…` : safeTitle}
        </text>

        {safeSub && (
          <text x={cx} y={cy + 24} textAnchor="middle" fill={ink} fontSize="8.4" opacity="0.86">
            {safeSub.length > 20 ? `${safeSub.slice(0, 19)}…` : safeSub}
          </text>
        )}

        <text
          x={cx}
          y={h - (shape === 'diamond' ? 24 : 18)}
          textAnchor="middle"
          fill={ink}
          fontSize="8.4"
          fontWeight="700"
          fontFamily="'JetBrains Mono', ui-monospace, monospace"
        >
          {safeLoc ? `${safeLoc.slice(0, 10)} · ${dateText}` : dateText}
        </text>
      </g>
    </svg>
  )
}
