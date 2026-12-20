import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import {
  COUNTRY_BY_CODE,
  PRIVACY_MASK_TEXT,
  type AppLocale,
  type VisaSensitivePayload,
  type VisaVaultItem
} from '@atlas-seal/core'
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Image as ImageIcon,
  Lock,
  Pencil,
  RotateCw,
  Trash2,
  Upload
} from 'lucide-react'
import { VisaCardFace } from './VisaCardFace'
import { tv } from './visaI18n'
import { daysBetweenIso, todayIso } from './visaTemplates'

export interface VisaCardStackProps {
  visas: readonly VisaVaultItem[]
  decryptedById: Record<string, VisaSensitivePayload>
  locale: AppLocale
  locked: boolean
  privacyMode: boolean
  schengenUsedDays?: number
  readOnly?: boolean
  onEdit?: (visa: VisaVaultItem) => void
  onDelete?: (visa: VisaVaultItem) => void
  onIncrementEntry?: (visa: VisaVaultItem) => void
  onViewDocument?: (visa: VisaVaultItem) => void
  onUploadDocument?: (visa: VisaVaultItem) => void
  compactPreview?: boolean
}

const MAX_VISIBLE_PEEK = 4
const PEEK_STEP_PX = 34

export function VisaCardStack({
  visas,
  decryptedById,
  locale,
  locked,
  privacyMode,
  schengenUsedDays,
  readOnly = false,
  onEdit,
  onDelete,
  onIncrementEntry,
  onViewDocument,
  onUploadDocument,
  compactPreview = false
}: VisaCardStackProps) {
  const [activeId, setActiveId] = useState<string>(() => visas[0]?.id ?? '')
  const [flippedId, setFlippedId] = useState<string | null>(null)
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, sx: 50, sy: 35, angle: 125, opacity: 0.24 })
  const deckRef = useRef<HTMLDivElement | null>(null)

  const resolvedActiveId = visas.some((v) => v.id === activeId) ? activeId : (visas[0]?.id ?? '')
  const activeIndex = Math.max(
    0,
    visas.findIndex((v) => v.id === resolvedActiveId)
  )
  const activeVisa = visas[activeIndex]

  // Mobile gyroscope shimmer & subtle tilt
  useEffect(() => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) return
    const handleOrientation = (ev: DeviceOrientationEvent) => {
      if (ev.beta === null || ev.gamma === null) return
      const gx = Math.max(-25, Math.min(25, ev.gamma))
      const gy = Math.max(-25, Math.min(25, ev.beta - 45))
      setTilt({
        rx: -gy * 0.22,
        ry: gx * 0.22,
        sx: 50 + gx * 1.4,
        sy: 50 + gy * 1.2,
        angle: 125 + gx * 2,
        opacity: 0.36
      })
    }
    window.addEventListener('deviceorientation', handleOrientation, { passive: true })
    return () => window.removeEventListener('deviceorientation', handleOrientation)
  }, [])

  if (visas.length === 0) return null

  // Reorder deck so active card is first, followed by remaining cards in circular order
  const ordered: VisaVaultItem[] = [
    ...visas.slice(activeIndex),
    ...visas.slice(0, activeIndex)
  ]
  const visibleStack = ordered.slice(0, MAX_VISIBLE_PEEK)
  const extraHeight = Math.max(0, visibleStack.length - 1) * PEEK_STEP_PX

  const selectVisa = (id: string) => {
    if (id !== resolvedActiveId) {
      setFlippedId(null)
      setActiveId(id)
    }
  }

  const stepDeck = (delta: number) => {
    if (visas.length <= 1) return
    const nextIdx = (activeIndex + delta + visas.length) % visas.length
    setFlippedId(null)
    setActiveId(visas[nextIdx].id)
  }

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const nx = (e.clientX - rect.left) / rect.width // 0..1
    const ny = (e.clientY - rect.top) / rect.height // 0..1
    setTilt({
      rx: (0.5 - ny) * 8,
      ry: (nx - 0.5) * 9,
      sx: Math.round(nx * 100),
      sy: Math.round(ny * 100),
      angle: Math.round(105 + nx * 60),
      opacity: 0.44
    })
  }

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0, sx: 50, sy: 35, angle: 125, opacity: 0.22 })
  }

  const isFlipped = !locked && flippedId === resolvedActiveId
  const today = todayIso()

  const shimmerVars = {
    '--asv-spot-x': `${tilt.sx}%`,
    '--asv-spot-y': `${tilt.sy}%`,
    '--asv-shimmer-angle': `${tilt.angle}deg`,
    '--asv-shimmer-opacity': `${tilt.opacity}`
  } as CSSProperties

  const deckContent = (
    <div className="asv-deck-stage">
      <div
        ref={deckRef}
        className="asv-deck-stack"
        style={{ paddingBottom: `${extraHeight}px`, ...shimmerVars }}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
      >
        {/* Invisible spacer keeps container height synchronized with card aspect ratio */}
        <div className="asv-card-flip-scene" style={{ visibility: 'hidden', pointerEvents: 'none' }} aria-hidden="true" />

        {/* Render back-to-front so active card sits cleanly on top */}
        {[...visibleStack].reverse().map((visa) => {
          const stackPos = visibleStack.findIndex((item) => item.id === visa.id)
          const isActive = stackPos === 0
          const scale = 1 - stackPos * 0.042
          const translateY = stackPos * PEEK_STEP_PX
          const tiltTransform =
            isActive && !isFlipped
              ? `rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg)`
              : ''
          const sensitive = locked ? undefined : (decryptedById[visa.id] ?? visa.sensitive)

          return (
            <div
              key={visa.id}
              className={`asv-deck-slot ${isActive ? 'asv-deck-slot-active' : 'asv-deck-slot-peeking'}`}
              style={{
                zIndex: 20 - stackPos,
                opacity: isActive ? 1 : Math.max(0.72, 1 - stackPos * 0.1),
                transform: `translateY(${translateY}px) scale(${scale}) ${tiltTransform}`
              }}
              onClick={isActive ? undefined : () => selectVisa(visa.id)}
              role={isActive ? undefined : 'button'}
              tabIndex={isActive ? undefined : 0}
              aria-label={isActive ? undefined : `${visa.countryCode} ${privacyMode ? PRIVACY_MASK_TEXT : visa.title}`}
              onKeyDown={
                isActive
                  ? undefined
                  : (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        selectVisa(visa.id)
                      }
                    }
              }
            >
              <VisaCardFace
                visa={visa}
                sensitive={sensitive}
                locale={locale}
                locked={locked}
                privacyMode={privacyMode}
                flipped={isActive && isFlipped}
                schengenUsedDays={schengenUsedDays}
                readOnly={readOnly}
                onFlip={() => setFlippedId((prev) => (prev === visa.id ? null : visa.id))}
                onEdit={onEdit ? () => onEdit(visa) : undefined}
                onDelete={onDelete ? () => onDelete(visa) : undefined}
                onIncrementEntry={onIncrementEntry ? () => onIncrementEntry(visa) : undefined}
                onViewDocument={onViewDocument ? () => onViewDocument(visa) : undefined}
              />
            </div>
          )
        })}
      </div>

      {!compactPreview && activeVisa && (
        <div className="asv-deck-controls">
          {visas.length > 1 && (
            <button
              type="button"
              className="asv-btn asv-btn-icon"
              onClick={() => stepDeck(-1)}
              aria-label={tv(locale, 'wallet.prevVisa')}
            >
              <ChevronLeft size={18} />
            </button>
          )}
          {!locked && (
            <button
              type="button"
              className="asv-btn"
              onClick={() => setFlippedId((prev) => (prev === activeVisa.id ? null : activeVisa.id))}
            >
              <RotateCw size={16} />
              {isFlipped ? tv(locale, 'wallet.flipBack') : tv(locale, 'wallet.flip')}
            </button>
          )}
          {activeVisa.attachment && onViewDocument ? (
            <button
              type="button"
              className="asv-btn asv-btn-primary"
              disabled={locked || privacyMode}
              title={locked || privacyMode ? tv(locale, 'wallet.sourceLocked') : undefined}
              onClick={() => onViewDocument(activeVisa)}
              data-testid="visa-view-source-btn"
            >
              {activeVisa.attachment.mimeType === 'application/pdf' ? (
                <FileText size={16} />
              ) : (
                <ImageIcon size={16} />
              )}
              {tv(locale, 'wallet.viewSource')}
            </button>
          ) : (
            !locked &&
            !readOnly &&
            (onUploadDocument || onEdit) && (
              <button
                type="button"
                className="asv-btn"
                disabled={privacyMode}
                title={privacyMode ? tv(locale, 'wallet.sourceLocked') : undefined}
                onClick={() => (onUploadDocument ?? onEdit)?.(activeVisa)}
                data-testid="visa-upload-source-btn"
              >
                <Upload size={16} />
                {tv(locale, 'wallet.uploadSource')}
              </button>
            )
          )}
          {!locked && !readOnly && onEdit && (
            <button type="button" className="asv-btn" onClick={() => onEdit(activeVisa)}>
              <Pencil size={16} />
              {tv(locale, 'wallet.edit')}
            </button>
          )}
          {!locked && !readOnly && onDelete && (
            <button
              type="button"
              className="asv-btn asv-btn-danger"
              onClick={() => onDelete(activeVisa)}
              aria-label={tv(locale, 'wallet.delete')}
            >
              <Trash2 size={16} />
            </button>
          )}
          {visas.length > 1 && (
            <button
              type="button"
              className="asv-btn asv-btn-icon"
              onClick={() => stepDeck(1)}
              aria-label={tv(locale, 'wallet.nextVisa')}
            >
              <ChevronRight size={18} />
            </button>
          )}
        </div>
      )}
    </div>
  )

  if (compactPreview) {
    return deckContent
  }

  return (
    <div className="asv-deck-layout">
      {deckContent}

      <aside className="asv-card-index" aria-label={tv(locale, 'wallet.tabCards')}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <strong style={{ fontSize: '0.88rem' }}>{tv(locale, 'wallet.count', { n: visas.length })}</strong>
          {locked && (
            <span className="asv-pill asv-pill-gold">
              <Lock size={12} />
              {tv(locale, 'wallet.locked')}
            </span>
          )}
        </div>
        {visas.map((visa) => {
          const daysLeft = daysBetweenIso(today, visa.expiryDate)
          const country = COUNTRY_BY_CODE.get(visa.countryCode.toUpperCase())
          const label = privacyMode
            ? `${visa.countryCode} · ${PRIVACY_MASK_TEXT}`
            : visa.title || (country ? (locale === 'zh-CN' ? country.nameZh : country.nameEn) : visa.countryCode)
          const badgeClass =
            daysLeft <= 0
              ? 'asv-pill-danger'
              : daysLeft <= 30
                ? 'asv-pill-warn'
                : 'asv-pill-ok'

          return (
            <button
              key={visa.id}
              type="button"
              className="asv-index-item"
              data-active={visa.id === resolvedActiveId ? 'true' : 'false'}
              onClick={() => selectVisa(visa.id)}
            >
              <div className="asv-index-meta">
                <span className="asv-index-title">{label}</span>
                <span className="asv-index-sub asv-tnum">
                  {visa.countryCode} · {visa.expiryDate}
                </span>
              </div>
              <div className="asv-index-badges">
                {visa.attachment && (
                  <span
                    className="asv-pill asv-pill-gold"
                    title={
                      visa.attachment.mimeType === 'application/pdf'
                        ? tv(locale, 'card.docPdfBadge')
                        : tv(locale, 'card.docImgBadge')
                    }
                  >
                    {visa.attachment.mimeType === 'application/pdf' ? (
                      <FileText size={11} aria-hidden="true" />
                    ) : (
                      <ImageIcon size={11} aria-hidden="true" />
                    )}
                    {visa.attachment.mimeType === 'application/pdf' ? 'PDF' : 'IMG'}
                  </span>
                )}
                <span className={`asv-pill asv-tnum ${badgeClass}`}>
                  {daysLeft <= 0 ? tv(locale, 'card.expired') : `${daysLeft}d`}
                </span>
              </div>
            </button>
          )
        })}
      </aside>
    </div>
  )
}
