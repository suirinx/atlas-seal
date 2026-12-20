import type { ReactNode } from 'react'
import {
  COUNTRY_BY_CODE,
  PRIVACY_MASK_TEXT,
  maskSensitiveText,
  type AppLocale,
  type VisaCardStyle,
  type VisaSensitivePayload,
  type VisaVaultItem
} from '@atlas-seal/core'
import { FileText, Image as ImageIcon, Lock, Pencil, Plus, RotateCw, Trash2 } from 'lucide-react'
import { tv } from './visaI18n'
import { daysBetweenIso, formatAttachmentSize, formatVisaDate, todayIso } from './visaTemplates'

export interface VisaCardFaceProps {
  visa: VisaVaultItem
  sensitive: VisaSensitivePayload | undefined
  locale: AppLocale
  locked: boolean
  privacyMode: boolean
  flipped: boolean
  schengenUsedDays?: number
  readOnly?: boolean
  onFlip: () => void
  onEdit?: () => void
  onDelete?: () => void
  onIncrementEntry?: () => void
  onViewDocument?: () => void
}

/**
 * Pure procedural geometric backdrops (ZERO copied government coats of arms).
 */
function CardBackdropSvg({ style }: { style: VisaCardStyle }) {
  switch (style) {
    case 'us':
      return (
        <svg className="asv-face-bg" viewBox="0 0 400 252" preserveAspectRatio="none" aria-hidden="true">
          {/* Stylized suspension bridge geometry + horizontal security lines */}
          <g stroke="#29456b" strokeOpacity="0.11" fill="none">
            {[28, 44, 60, 180, 196, 212].map((y) => (
              <line key={y} x1="0" y1={y} x2="400" y2={y} strokeWidth="0.7" />
            ))}
            <path d="M25 205 L110 96 L110 205 M290 205 L290 96 L375 205" strokeWidth="1.8" />
            <path d="M20 175 Q110 96 200 170 Q290 96 380 175" strokeWidth="1.5" />
            <line x1="20" y1="184" x2="380" y2="184" strokeWidth="2" />
            {[135, 155, 175, 200, 225, 245, 265].map((x) => (
              <line key={x} x1={x} y1="145" x2={x} y2="184" strokeWidth="0.9" />
            ))}
          </g>
        </svg>
      )
    case 'schengen':
      return (
        <svg className="asv-face-bg" viewBox="0 0 400 252" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="#1b5e4b" strokeOpacity="0.12" fill="none">
            {[0, 1, 2, 3, 4].map((i) => (
              <path
                key={i}
                d={`M0 ${65 + i * 28} Q100 ${45 + i * 28} 200 ${65 + i * 28} T400 ${65 + i * 28}`}
                strokeWidth="1"
              />
            ))}
            <circle cx="328" cy="126" r="44" strokeDasharray="3 5" strokeWidth="1.4" />
            <circle cx="328" cy="126" r="30" strokeWidth="0.9" />
          </g>
        </svg>
      )
    case 'jp':
      return (
        <svg className="asv-face-bg" viewBox="0 0 400 252" preserveAspectRatio="none" aria-hidden="true">
          {/* Geometric seigaiha-inspired concentric arcs */}
          <g stroke="#9b3a4a" strokeOpacity="0.1" fill="none">
            {[40, 120, 200, 280, 360].map((cx) => (
              <g key={cx}>
                <circle cx={cx} cy="215" r="24" strokeWidth="1" />
                <circle cx={cx} cy="215" r="36" strokeWidth="0.9" />
                <circle cx={cx} cy="215" r="48" strokeWidth="0.8" />
              </g>
            ))}
            <circle cx="330" cy="72" r="28" strokeWidth="1.2" />
            <circle cx="330" cy="72" r="18" strokeDasharray="2 4" strokeWidth="1" />
          </g>
        </svg>
      )
    case 'uk':
      return (
        <svg className="asv-face-bg" viewBox="0 0 400 252" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="#4f2a68" strokeOpacity="0.11" fill="none">
            <circle cx="326" cy="124" r="52" strokeWidth="1.1" />
            <circle cx="326" cy="124" r="36" strokeDasharray="4 4" strokeWidth="1" />
            <polygon points="326,80 335,115 370,124 335,133 326,168 317,133 282,124 317,115" strokeWidth="1" />
            {[50, 90, 130, 170].map((y) => (
              <line key={y} x1="0" y1={y} x2="400" y2={y} strokeWidth="0.6" />
            ))}
          </g>
        </svg>
      )
    case 'ca':
      return (
        <svg className="asv-face-bg" viewBox="0 0 400 252" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="#8e282e" strokeOpacity="0.1" fill="none">
            <path d="M0 190 L130 120 L260 190 L400 110" strokeWidth="1.4" />
            <path d="M0 212 L130 142 L260 212 L400 132" strokeWidth="1" />
            <polygon points="335,76 348,108 372,114 352,130 358,156 335,142 312,156 318,130 298,114 322,108" strokeWidth="1.1" />
          </g>
        </svg>
      )
    case 'au_nz':
      return (
        <svg className="asv-face-bg" viewBox="0 0 400 252" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="#e5b95c" strokeOpacity="0.16" fill="none">
            <path d="M0 55 H400 M0 198 H400" strokeWidth="0.8" />
            <circle cx="332" cy="116" r="46" strokeDasharray="2 6" strokeWidth="1.2" />
            <circle cx="332" cy="116" r="24" strokeWidth="0.9" />
            {/* Southern constellation star dots */}
            {[
              [332, 82],
              [352, 108],
              [332, 146],
              [312, 114],
              [344, 128]
            ].map(([x, y], idx) => (
              <circle key={idx} cx={x} cy={y} r="2.2" fill="#f6d78b" fillOpacity="0.45" stroke="none" />
            ))}
          </g>
        </svg>
      )
    case 'kr':
      return (
        <svg className="asv-face-bg" viewBox="0 0 400 252" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="#1b4d82" strokeOpacity="0.12" fill="none">
            {[0, 1, 2].map((i) => (
              <path
                key={i}
                d={`M-10 ${150 + i * 18} C90 ${110 + i * 18}, 210 ${190 + i * 18}, 410 ${140 + i * 18}`}
                strokeWidth="1.2"
              />
            ))}
            <circle cx="332" cy="116" r="36" strokeWidth="1.2" />
            <path d="M332 80 A18 18 0 0 1 332 116 A18 18 0 0 0 332 152" strokeWidth="1.2" />
          </g>
        </svg>
      )
    default:
      return (
        <svg className="asv-face-bg" viewBox="0 0 400 252" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="#e5b95c" strokeOpacity="0.14" fill="none">
            <circle cx="328" cy="126" r="56" strokeWidth="1" />
            <ellipse cx="328" cy="126" rx="28" ry="56" strokeWidth="0.9" />
            <line x1="272" y1="126" x2="384" y2="126" strokeWidth="0.9" />
            <line x1="280" y1="100" x2="376" y2="100" strokeWidth="0.7" />
            <line x1="280" y1="152" x2="376" y2="152" strokeWidth="0.7" />
          </g>
        </svg>
      )
  }
}

function getHeaderCopy(style: VisaCardStyle, countryCode: string, locale: AppLocale): { heading: string; sub: string } {
  const country = COUNTRY_BY_CODE.get(countryCode.toUpperCase())
  const countryLabel = country ? (locale === 'zh-CN' ? `${country.nameZh} · ${country.nameEn}` : country.nameEn) : countryCode
  switch (style) {
    case 'us':
      return { heading: 'UNITED STATES OF AMERICA', sub: 'NONIMMIGRANT VISA ARCHIVE' }
    case 'schengen':
      return { heading: 'SCHENGEN STATES · VISA', sub: countryLabel }
    case 'jp':
      return { heading: '査証 · JAPAN VISA', sub: 'MINISTRY ARCHIVE RECORD' }
    case 'uk':
      return { heading: 'UNITED KINGDOM · VISA', sub: 'ENTRY CLEARANCE ARCHIVE' }
    case 'ca':
      return { heading: 'CANADA · VISA', sub: 'TEMPORARY RESIDENT ARCHIVE' }
    case 'au_nz':
      return {
        heading: countryCode.toUpperCase() === 'NZ' ? 'NEW ZEALAND eVISA' : 'AUSTRALIA eVISA',
        sub: tv(locale, 'card.grantNotice')
      }
    case 'kr':
      return { heading: '대한민국 사증 · KOREA VISA', sub: countryLabel }
    default:
      return { heading: `${countryLabel}`, sub: 'INTERNATIONAL VISA' }
  }
}

function RemainingRing({
  daysRemaining,
  totalSpanDays,
  locale
}: {
  daysRemaining: number
  totalSpanDays: number
  locale: AppLocale
}) {
  const size = 84
  const stroke = 7
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const ratio = daysRemaining <= 0 ? 0 : Math.min(1, Math.max(0.03, daysRemaining / Math.max(1, totalSpanDays)))
  const offset = c * (1 - ratio)
  const ringColor =
    daysRemaining <= 0
      ? 'var(--asv-cinnabar)'
      : daysRemaining <= 30
        ? 'var(--asv-cinnabar)'
        : daysRemaining <= 90
          ? 'var(--asv-gold)'
          : 'var(--asv-emerald)'

  return (
    <div className="asv-ring-wrap" aria-label={`${tv(locale, 'card.daysLeft')}: ${Math.max(0, daysRemaining)}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--asv-border)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={ringColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
        <text
          x="50%"
          y="46%"
          textAnchor="middle"
          dominantBaseline="central"
          fill="var(--asv-ink)"
          fontSize={daysRemaining <= 0 ? '11' : '16'}
          fontWeight="700"
          className="asv-tnum"
        >
          {daysRemaining <= 0 ? tv(locale, 'card.expired') : daysRemaining}
        </text>
        {daysRemaining > 0 && (
          <text
            x="50%"
            y="68%"
            textAnchor="middle"
            dominantBaseline="central"
            fill="var(--asv-ink-muted)"
            fontSize="9"
            fontWeight="600"
          >
            {tv(locale, 'card.days')}
          </text>
        )}
      </svg>
    </div>
  )
}

export function VisaCardFace({
  visa,
  sensitive,
  locale,
  locked,
  privacyMode,
  flipped,
  schengenUsedDays,
  readOnly = false,
  onFlip,
  onEdit,
  onDelete,
  onIncrementEntry,
  onViewDocument
}: VisaCardFaceProps) {
  const hideSensitive = locked || privacyMode
  const safe = (v: string | undefined) => {
    if (hideSensitive) return PRIVACY_MASK_TEXT
    return v && v.trim().length > 0 ? v : '—'
  }

  const today = todayIso()
  const daysRemaining = daysBetweenIso(today, visa.expiryDate)
  const totalSpanDays = Math.max(1, daysBetweenIso(visa.issueDate, visa.expiryDate))
  const header = getHeaderCopy(visa.cardStyle, visa.countryCode, locale)
  const entriesLabel = tv(locale, `card.${visa.entryType}` as 'card.single' | 'card.double' | 'card.multiple')
  const categoryLabel = tv(locale, `cat.${visa.category}` as 'cat.tourist')

  const allowedEntriesLabel =
    visa.entryType === 'single' ? '1' : visa.entryType === 'double' ? '2' : '∞'

  const visaNoText = locked
    ? PRIVACY_MASK_TEXT
    : maskSensitiveText(sensitive?.visaNumber || '—', privacyMode) || '—'

  const mrz1 = hideSensitive
    ? 'V<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<'
    : sensitive?.mrzLine1 || `V<${visa.countryCode.padEnd(3, '<')}ATLASSEAL<<ARCHIVE<<<<<<<<<<<<<<<<<<`
  const mrz2 = hideSensitive
    ? '<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<'
    : sensitive?.mrzLine2 || `${(sensitive?.visaNumber || '000000000').slice(0, 9).padEnd(9, '<')}0<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<<`

  const extraRow: ReactNode =
    visa.cardStyle === 'us' ? (
      <>
        <div className="asv-face-field">
          <span className="asv-face-label">{tv(locale, 'card.issuingPost')}</span>
          <span className="asv-face-val">{safe(sensitive?.issuingPost)}</span>
        </div>
        <div className="asv-face-field">
          <span className="asv-face-label">{tv(locale, 'card.controlNo')}</span>
          <span className="asv-face-val asv-mono">{safe(sensitive?.controlNumber)}</span>
        </div>
        <div className="asv-face-field">
          <span className="asv-face-label">{tv(locale, 'card.entries')}</span>
          <span className="asv-face-val">{entriesLabel}</span>
        </div>
      </>
    ) : visa.cardStyle === 'schengen' ? (
      <>
        <div className="asv-face-field">
          <span className="asv-face-label">VALID FOR</span>
          <span className="asv-face-val">SCHENGEN STATES</span>
        </div>
        <div className="asv-face-field">
          <span className="asv-face-label">DURATION OF STAY</span>
          <span className="asv-face-val asv-tnum">
            {visa.maxStayDays ? `${visa.maxStayDays} ${tv(locale, 'card.days')}` : '90 / 180'}
          </span>
        </div>
        <div className="asv-face-field">
          <span className="asv-face-label">TYPE / ENTRIES</span>
          <span className="asv-face-val">{categoryLabel} · {entriesLabel}</span>
        </div>
      </>
    ) : (
      <>
        <div className="asv-face-field">
          <span className="asv-face-label">{tv(locale, 'card.type')}</span>
          <span className="asv-face-val">{categoryLabel}</span>
        </div>
        <div className="asv-face-field">
          <span className="asv-face-label">{tv(locale, 'card.entries')}</span>
          <span className="asv-face-val">{entriesLabel}</span>
        </div>
        <div className="asv-face-field">
          <span className="asv-face-label">{tv(locale, 'card.duration')}</span>
          <span className="asv-face-val asv-tnum">
            {visa.maxStayDays ? `${visa.maxStayDays} ${tv(locale, 'card.days')}` : '—'}
          </span>
        </div>
      </>
    )

  return (
    <div className="asv-card-flip-scene" data-flipped={flipped ? 'true' : 'false'}>
      {/* FRONT */}
      <div className={`asv-card-side asv-style-${visa.cardStyle}`}>
        <div className="asv-face">
          <CardBackdropSvg style={visa.cardStyle} />
          <div className="asv-face-watermark" aria-hidden="true">
            {tv(locale, 'wallet.watermark')}
          </div>
          <div className="asv-card-shimmer" aria-hidden="true" />

          <div className="asv-face-content">
            <div className="asv-face-top">
              <div>
                <div className="asv-face-country">{header.heading}</div>
                <div className="asv-face-sub">
                  {privacyMode ? `${visa.countryCode} · ${PRIVACY_MASK_TEXT}` : header.sub}
                </div>
              </div>
              <div className="asv-face-visano">
                {locked && <Lock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />}
                {visaNoText}
              </div>
            </div>

            <div className="asv-face-grid">
              <div className="asv-face-field">
                <span className="asv-face-label">{tv(locale, 'card.holder')}</span>
                <span className="asv-face-val">{safe(sensitive?.holderName)}</span>
              </div>
              <div className="asv-face-field">
                <span className="asv-face-label">{tv(locale, 'card.passportNo')}</span>
                <span className="asv-face-val asv-mono">{safe(sensitive?.passportNumber)}</span>
              </div>
              <div className="asv-face-field">
                <span className="asv-face-label">{tv(locale, 'card.validUntil')}</span>
                <span className="asv-face-val asv-tnum">{formatVisaDate(visa.expiryDate, locale)}</span>
              </div>
              {extraRow}
            </div>

            <div className="asv-face-mrz" aria-label={tv(locale, 'scan.mrzLinesLabel')}>
              <div>{mrz1}</div>
              <div>{mrz2}</div>
            </div>

            <div className="asv-face-footer">
              <span className="asv-face-archive-tag">{tv(locale, 'wallet.watermark')}</span>
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                {visa.attachment && (
                  <span
                    className="asv-face-doc-badge"
                    data-testid="visa-card-attachment-badge"
                  >
                    {visa.attachment.mimeType === 'application/pdf' ? (
                      <FileText size={11} aria-hidden="true" />
                    ) : (
                      <ImageIcon size={11} aria-hidden="true" />
                    )}
                    {visa.attachment.mimeType === 'application/pdf'
                      ? tv(locale, 'card.docPdfBadge')
                      : tv(locale, 'card.docImgBadge')}
                  </span>
                )}
                <span className="asv-face-archive-tag asv-tnum">
                  {tv(locale, 'card.validFrom')}: {formatVisaDate(visa.issueDate, locale)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* BACK */}
      <div className="asv-card-side asv-card-side-back">
        <div className="asv-back-top">
          <RemainingRing daysRemaining={daysRemaining} totalSpanDays={totalSpanDays} locale={locale} />
          <div className="asv-back-stats">
            <div className="asv-back-kv">
              <span className="asv-back-k">{tv(locale, 'card.entriesUsed')}</span>
              <span className="asv-back-v asv-tnum">
                {visa.entriesUsed} / {allowedEntriesLabel}
              </span>
            </div>
            <div className="asv-back-kv">
              <span className="asv-back-k">{tv(locale, 'card.validUntil')}</span>
              <span className="asv-back-v asv-tnum">{visa.expiryDate}</span>
            </div>
            <div className="asv-back-kv">
              <span className="asv-back-k">{tv(locale, 'card.issuingPost')}</span>
              <span className="asv-back-v">{safe(sensitive?.issuingPost)}</span>
            </div>
            <div className="asv-back-kv">
              <span className="asv-back-k">
                {visa.isSchengen ? tv(locale, 'card.schengenUsage') : tv(locale, 'card.controlNo')}
              </span>
              <span className="asv-back-v asv-tnum">
                {visa.isSchengen && typeof schengenUsedDays === 'number'
                  ? `${schengenUsedDays} / 90 ${tv(locale, 'card.days')}`
                  : safe(sensitive?.controlNumber)}
              </span>
            </div>
          </div>
        </div>

        <div className="asv-back-notes" title={hideSensitive ? undefined : sensitive?.notes}>
          <strong>{tv(locale, 'card.notes')}: </strong>
          {safe(sensitive?.notes)}
          {visa.attachment && (
            <>
              {' · '}
              <strong>{tv(locale, 'card.docFile')}: </strong>
              {hideSensitive
                ? PRIVACY_MASK_TEXT
                : `${visa.attachment.fileName} (${formatAttachmentSize(visa.attachment.sizeBytes)})`}
            </>
          )}
        </div>

        <div className="asv-back-actions">
          <button type="button" className="asv-btn asv-btn-sm" onClick={onFlip}>
            <RotateCw size={14} />
            {tv(locale, 'wallet.flipBack')}
          </button>
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
            {visa.attachment && onViewDocument && (
              <button
                type="button"
                className="asv-btn asv-btn-sm"
                disabled={locked || privacyMode}
                title={locked || privacyMode ? tv(locale, 'wallet.sourceLocked') : undefined}
                onClick={onViewDocument}
              >
                {visa.attachment.mimeType === 'application/pdf' ? (
                  <FileText size={14} />
                ) : (
                  <ImageIcon size={14} />
                )}
                {tv(locale, 'wallet.viewSource')}
              </button>
            )}
            {!locked && !readOnly && onIncrementEntry && (
              <button
                type="button"
                className="asv-btn asv-btn-sm"
                onClick={onIncrementEntry}
                aria-label={tv(locale, 'wallet.addStay')}
              >
                <Plus size={14} />
                +1
              </button>
            )}
            {!locked && !readOnly && onEdit && (
              <button type="button" className="asv-btn asv-btn-sm" onClick={onEdit}>
                <Pencil size={14} />
                {tv(locale, 'wallet.edit')}
              </button>
            )}
            {!locked && !readOnly && onDelete && (
              <button
                type="button"
                className="asv-btn asv-btn-sm asv-btn-danger"
                onClick={onDelete}
                aria-label={tv(locale, 'wallet.delete')}
              >
                <Trash2 size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
