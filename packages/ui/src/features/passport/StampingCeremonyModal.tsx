import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Award, Check, Sparkles, Volume2, VolumeX, X } from 'lucide-react'
import {
  PRIVACY_MASK_TEXT,
  containsPrivacyCanary,
  type AppLocale
} from '@atlas-seal/core'
import { useAtlas, type CeremonyItem } from '../../context/AtlasContext'
import { formatStampDate, tp } from './passportI18n'
import {
  playGoldFoilShimmer,
  playInkDip,
  playRollerClack,
  playRollerTick,
  playRubberThud,
  playStoneSealPress
} from './stampAudio'
import { PAPER, serratedCircle, shapePath } from './stampGeometry'

export interface StampingCeremonyModalProps {
  /** Optional explicit ceremony override; defaults to `pendingCeremonies[0]` from AtlasContext. */
  ceremony?: CeremonyItem | null
  onClose?: () => void
}

type CeremonyPhase = 'idle' | 'dipped' | 'pressing' | 'rolling' | 'ready_to_stamp' | 'stamped'

function sanitizeText(text: string, privacyMode: boolean, isCustom: boolean): string {
  if (!privacyMode) return text
  if (isCustom || containsPrivacyCanary(text)) return PRIVACY_MASK_TEXT
  return text
}

/**
 * Interactive 4-type stamping ceremony modal:
 * - `entry`: Rubber Customs Stamp (press-and-hold drop -> thud + ink spread bleed)
 * - `province`: Cinnabar Stone Seal (ink-pad dip -> press & rock left-right -> lift reveal)
 * - `city`: Station Date Roller (date wheel rolls to target arrival date -> crisp clack)
 * - `milestone` / `combo`: Gold Foil Hot-Press (press drop -> metallic sheen sweep; combo merges member badges)
 */
export function StampingCeremonyModal({
  ceremony: propCeremony,
  onClose: propOnClose
}: StampingCeremonyModalProps = {}) {
  const { pendingCeremonies, dismissCeremony, locale, theme, privacyMode, bridge } = useAtlas()

  const active = propCeremony !== undefined ? propCeremony : (pendingCeremonies[0] ?? null)
  const queueRemaining = propCeremony !== undefined ? 0 : Math.max(0, pendingCeremonies.length - 1)

  const [phase, setPhase] = useState<CeremonyPhase>('idle')
  const [muted, setMuted] = useState(false)
  const [holdProgress, setHoldProgress] = useState(0)
  const [rollerText, setRollerText] = useState('2020.01.01')
  const holdTimerRef = useRef<number | null>(null)
  const rollTimerRef = useRef<number | null>(null)
  const activeId = active?.id ?? ''
  const activeKind = active?.kind ?? 'entry'

  const clearTimers = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current)
      holdTimerRef.current = null
    }
    if (rollTimerRef.current !== null) {
      window.clearInterval(rollTimerRef.current)
      rollTimerRef.current = null
    }
  }, [])

  // Reset stage whenever the active ceremony item changes
  useEffect(() => {
    clearTimers()
    setPhase('idle')
    setHoldProgress(0)
    setRollerText('2020.01.01')
  }, [activeId, activeKind, clearTimers])

  useEffect(() => clearTimers, [clearTimers])

  const handleClose = useCallback(() => {
    clearTimers()
    if (propOnClose) {
      propOnClose()
    } else {
      dismissCeremony()
    }
  }, [clearTimers, propOnClose, dismissCeremony])

  // Escape key closes modal
  useEffect(() => {
    if (!active || typeof window === 'undefined') return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [active, handleClose])

  const targetDateStr = useMemo(
    () => formatStampDate(active?.date, locale),
    [active?.date, locale]
  )

  const completeStrike = useCallback(
    (kind: CeremonyItem['kind']) => {
      clearTimers()
      setHoldProgress(100)
      setPhase('stamped')
      if (kind === 'entry') {
        playRubberThud(muted)
        bridge.vibrate?.('heavy')
      } else if (kind === 'province') {
        playStoneSealPress(muted)
        bridge.vibrate?.('medium')
      } else if (kind === 'city') {
        playRollerClack(muted)
        bridge.vibrate?.('medium')
      } else {
        playGoldFoilShimmer(muted)
        bridge.vibrate?.('heavy')
      }
    },
    [clearTimers, muted, bridge]
  )

  // Press-and-hold interaction for entry, province (step 2), and milestone/combo
  const beginPress = useCallback(() => {
    if (!active || phase === 'stamped') return
    if (active.kind === 'province' && phase === 'idle') return
    if (active.kind === 'city' && phase !== 'ready_to_stamp') return

    clearTimers()
    setPhase('pressing')
    if (active.kind === 'province') {
      playStoneSealPress(muted)
      bridge.vibrate?.('light')
    } else {
      bridge.vibrate?.('light')
    }

    const start = Date.now()
    const duration = active.kind === 'province' ? 520 : active.kind === 'entry' ? 320 : 450
    holdTimerRef.current = window.setInterval(() => {
      const pct = Math.min(100, Math.round(((Date.now() - start) / duration) * 100))
      setHoldProgress(pct)
      if (pct >= 100) {
        completeStrike(active.kind)
      }
    }, 24)
  }, [active, phase, clearTimers, muted, bridge, completeStrike])

  const releasePress = useCallback(() => {
    if (!active || phase !== 'pressing') return
    completeStrike(active.kind)
  }, [active, phase, completeStrike])

  // Step 1 for province stone seal: dip into cinnabar ink pad
  const handleInkDip = useCallback(() => {
    if (!active || active.kind !== 'province' || phase !== 'idle') return
    playInkDip(muted)
    bridge.vibrate?.('light')
    setPhase('dipped')
  }, [active, phase, muted, bridge])

  // Step 1 for city station roller: spin date wheel to arrival date
  const handleRollDate = useCallback(() => {
    if (!active || active.kind !== 'city' || phase !== 'idle') return
    clearTimers()
    setPhase('rolling')
    let step = 0
    const totalSteps = 10
    const targetIso = active.date && /^\d{4}-\d{2}-\d{2}/.test(active.date) ? active.date.slice(0, 10) : '2025-05-01'
    const targetY = Number(targetIso.slice(0, 4))
    const targetM = Number(targetIso.slice(5, 7))
    const targetD = Number(targetIso.slice(8, 10))

    rollTimerRef.current = window.setInterval(() => {
      step += 1
      playRollerTick(muted)
      if (step % 2 === 0) bridge.vibrate?.('light')
      if (step >= totalSteps) {
        clearTimers()
        setRollerText(targetDateStr)
        setPhase('ready_to_stamp')
      } else {
        const y = targetY - Math.max(0, totalSteps - step - 4)
        const m = ((targetM + step * 3) % 12) + 1
        const d = ((targetD + step * 5) % 28) + 1
        const mm = String(m).padStart(2, '0')
        const dd = String(d).padStart(2, '0')
        setRollerText(formatStampDate(`${y}-${mm}-${dd}`, locale))
      }
    }, 68)
  }, [active, phase, clearTimers, muted, bridge, targetDateStr, locale])

  if (!active) return null

  const isCustom = active.id.startsWith('custom')
  const safeTitle = sanitizeText(active.title, privacyMode, isCustom)
  const safeSub = sanitizeText(active.subtitle, privacyMode, isCustom)
  const accentColor =
    active.color ||
    (active.kind === 'province'
      ? PAPER.cinnabar
      : active.kind === 'milestone' || active.kind === 'combo'
        ? '#B8872C'
        : '#1E4E8C')

  const kindLabel = tp(
    locale,
    active.kind === 'entry'
      ? 'ceremony.entry'
      : active.kind === 'province'
        ? 'ceremony.province'
        : active.kind === 'city'
          ? 'ceremony.city'
          : active.kind === 'combo'
            ? 'ceremony.combo'
            : 'ceremony.milestone'
  )

  const promptHint = (() => {
    if (phase === 'stamped') return tp(locale, 'ceremony.done')
    if (active.kind === 'province') {
      if (phase === 'idle') return tp(locale, 'ceremony.dipHint')
      if (phase === 'pressing') return tp(locale, 'ceremony.liftHint')
      return tp(locale, 'ceremony.pressHint')
    }
    if (active.kind === 'city') {
      if (phase === 'idle' || phase === 'rolling') return tp(locale, 'ceremony.rollHint')
      return tp(locale, 'ceremony.stampHint')
    }
    if (active.kind === 'milestone' || active.kind === 'combo') {
      return tp(locale, 'ceremony.foilHint')
    }
    return tp(locale, 'ceremony.holdHint')
  })()

  return (
    <div
      className="asp-ceremony-backdrop"
      data-as-theme={theme}
      role="dialog"
      aria-modal="true"
      aria-label={kindLabel}
      data-testid="stamping-ceremony-modal"
    >
      <div className="asp-ceremony-card">
        {/* Header */}
        <div className="asp-ceremony-head">
          <div>
            <div className="asp-ceremony-kicker">
              <Sparkles size={14} aria-hidden="true" />
              <span>{kindLabel}</span>
              {queueRemaining > 0 && (
                <span className="asp-ceremony-queue tnum">
                  · {tp(locale, 'ceremony.queue', { n: queueRemaining })}
                </span>
              )}
            </div>
            <h2 className="asp-ceremony-title">{safeTitle}</h2>
            {safeSub && <p className="asp-ceremony-sub">{safeSub}</p>}
          </div>
          <div className="asp-ceremony-head-actions">
            <button
              type="button"
              className="asp-ceremony-icon-btn"
              onClick={() => setMuted((m) => !m)}
              aria-label={tp(locale, 'ceremony.sound')}
              aria-pressed={!muted}
            >
              {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="asp-ceremony-icon-btn"
              onClick={handleClose}
              aria-label={tp(locale, 'action.close')}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Interactive Desk & Archival Paper Sheet */}
        <div className={`asp-ceremony-stage is-${active.kind} phase-${phase}`}>
          {/* Paper target */}
          <div className="asp-ceremony-paper">
            <div className="asp-ceremony-paper-lines" aria-hidden="true" />

            {/* Combo member badges converging before/during gold foil press */}
            {active.kind === 'combo' && (
              <div className={`asp-combo-orbit${phase === 'pressing' || phase === 'stamped' ? ' is-merged' : ''}`} aria-hidden="true">
                {[0, 1, 2, 3].map((i) => (
                  <span key={i} className={`asp-combo-orb orb-${i}`} />
                ))}
              </div>
            )}

            {/* Ink spread bleed halo (entry rubber stamp) */}
            {active.kind === 'entry' && phase === 'stamped' && (
              <div className="asp-ink-bleed-ring" style={{ borderColor: accentColor }} aria-hidden="true" />
            )}

            {/* The revealed procedural SVG impression */}
            <div className={`asp-ceremony-impression${phase === 'stamped' ? ' is-visible' : ''}`}>
              <CeremonyImpressionSvg
                item={active}
                title={safeTitle}
                subtitle={safeSub}
                dateLabel={targetDateStr}
                accentColor={accentColor}
                locale={locale}
              />
              {(active.kind === 'milestone' || active.kind === 'combo') && phase === 'stamped' && (
                <div className="asp-foil-sheen" aria-hidden="true" />
              )}
            </div>

            {/* Interactive physical stamp handle overlay */}
            {phase !== 'stamped' && (
              <div className="asp-ceremony-controls-overlay">
                {active.kind === 'province' && phase === 'idle' ? (
                  <button
                    type="button"
                    className="asp-ink-pad-btn"
                    onClick={handleInkDip}
                    data-testid="ceremony-ink-dip"
                  >
                    <span className="asp-ink-pad-dish">
                      <span className="asp-ink-pad-vermilion" />
                    </span>
                    <span className="asp-ink-pad-label">{tp(locale, 'ceremony.inkPad')}</span>
                  </button>
                ) : active.kind === 'city' && (phase === 'idle' || phase === 'rolling') ? (
                  <button
                    type="button"
                    className="asp-roller-wheel-btn"
                    onClick={handleRollDate}
                    disabled={phase === 'rolling'}
                    data-testid="ceremony-roll-date"
                  >
                    <span className="asp-roller-barrel tnum">{rollerText}</span>
                    <span className="asp-roller-caption">{tp(locale, 'ceremony.roller')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className={`asp-stamp-handle is-${active.kind}${phase === 'pressing' ? ' is-pressing' : ''}${phase === 'dipped' ? ' is-inked' : ''}`}
                    onPointerDown={beginPress}
                    onPointerUp={releasePress}
                    onPointerLeave={() => {
                      if (phase === 'pressing') releasePress()
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        completeStrike(active.kind)
                      }
                    }}
                    data-testid="ceremony-press-stamp"
                    aria-label={promptHint}
                  >
                    <span className="asp-handle-knob" />
                    <span className="asp-handle-neck" />
                    <span
                      className="asp-handle-base"
                      style={{
                        borderColor: active.kind === 'milestone' || active.kind === 'combo' ? '#E5B95C' : accentColor
                      }}
                    >
                      {active.kind === 'city' ? (
                        <span className="tnum">{targetDateStr}</span>
                      ) : active.kind === 'province' ? (
                        <span>{safeTitle.slice(0, 1)}</span>
                      ) : (
                        <Award size={20} aria-hidden="true" />
                      )}
                    </span>
                    {phase === 'pressing' && (
                      <span className="asp-hold-meter" aria-hidden="true">
                        <span style={{ width: `${holdProgress}%` }} />
                      </span>
                    )}
                  </button>
                )}
              </div>
            )}
          </div>

          <p className="asp-ceremony-hint">{promptHint}</p>
        </div>

        {/* Footer */}
        <div className="asp-ceremony-foot">
          {phase !== 'stamped' ? (
            <button
              type="button"
              className="asp-btn-ghost-sm"
              onClick={() => completeStrike(active.kind)}
              data-testid="ceremony-skip"
            >
              {tp(locale, 'ceremony.skip')}
            </button>
          ) : (
            <button
              type="button"
              className="asp-btn-primary"
              onClick={handleClose}
              data-testid="ceremony-done"
            >
              <Check size={17} aria-hidden="true" />
              <span>{queueRemaining > 0 ? tp(locale, 'ceremony.next') : tp(locale, 'ceremony.finish')}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function CeremonyImpressionSvg({
  item,
  title,
  subtitle,
  dateLabel,
  accentColor,
  locale
}: {
  item: CeremonyItem
  title: string
  subtitle: string
  dateLabel: string
  accentColor: string
  locale: AppLocale
}) {
  if (item.kind === 'province') {
    const ch = title.slice(0, 1) || '印'
    return (
      <svg viewBox="0 0 140 140" width="136" height="136" role="img" aria-label={title}>
        <rect x="12" y="12" width="116" height="116" rx="10" fill={PAPER.cinnabar} fillOpacity="0.93" />
        <rect x="20" y="20" width="100" height="100" rx="5" fill="none" stroke={PAPER.base} strokeWidth="2.4" />
        <text
          x="70"
          y="92"
          textAnchor="middle"
          fill={PAPER.base}
          fontSize="64"
          fontWeight="800"
          fontFamily="'Noto Serif SC', 'STKaiti', Georgia, serif"
        >
          {ch}
        </text>
      </svg>
    )
  }

  if (item.kind === 'city') {
    return (
      <svg viewBox="0 0 180 180" width="160" height="160" role="img" aria-label={title}>
        <path d={serratedCircle(90, 90, 82, 34, 3.5)} fill="none" stroke={accentColor} strokeWidth="2.4" />
        <circle cx="90" cy="90" r="68" fill="none" stroke={accentColor} strokeWidth="1.2" strokeDasharray="4 2" />
        <text
          x="90"
          y="74"
          textAnchor="middle"
          fill={accentColor}
          fontSize={title.length > 10 ? 12 : 16}
          fontWeight="800"
          fontFamily="Georgia, 'Noto Serif SC', serif"
        >
          {title.slice(0, 14)}
        </text>
        <rect x="34" y="88" width="112" height="24" rx="4" fill={PAPER.base} stroke={accentColor} strokeWidth="1.5" />
        <text
          x="90"
          y="104"
          textAnchor="middle"
          fill={accentColor}
          fontSize="12"
          fontWeight="800"
          fontFamily="'JetBrains Mono', ui-monospace, monospace"
        >
          {dateLabel}
        </text>
        {subtitle && (
          <text x="90" y="132" textAnchor="middle" fill={accentColor} fontSize="9.5" opacity="0.86">
            {subtitle.slice(0, 20)}
          </text>
        )}
      </svg>
    )
  }

  if (item.kind === 'milestone' || item.kind === 'combo') {
    return (
      <svg viewBox="0 0 210 144" width="196" height="134" role="img" aria-label={title}>
        <defs>
          <linearGradient id="ceremony-gold-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#9A6D1F" />
            <stop offset="35%" stopColor="#E5B95C" />
            <stop offset="55%" stopColor="#FFF0B8" />
            <stop offset="80%" stopColor="#C19130" />
            <stop offset="100%" stopColor="#7C5412" />
          </linearGradient>
        </defs>
        <path
          d="M 18 10 L 192 10 Q 192 18 200 18 L 200 126 Q 192 126 192 134 L 18 134 Q 18 126 10 126 L 10 18 Q 18 18 18 10 Z"
          fill="rgba(229, 185, 92, 0.16)"
          stroke="url(#ceremony-gold-grad)"
          strokeWidth="3.2"
        />
        <rect
          x="18"
          y="18"
          width="174"
          height="108"
          rx="4"
          fill="none"
          stroke="url(#ceremony-gold-grad)"
          strokeWidth="1.2"
          strokeDasharray="4 2"
        />
        <text
          x="105"
          y="58"
          textAnchor="middle"
          fill="#7A5212"
          fontSize={title.length > 14 ? 13 : 16}
          fontWeight="800"
          letterSpacing="0.08em"
          fontFamily="Georgia, 'Noto Serif SC', serif"
        >
          {title.slice(0, 18)}
        </text>
        {subtitle && (
          <text x="105" y="82" textAnchor="middle" fill="#8B611A" fontSize="10.5" fontWeight="600">
            {subtitle.slice(0, 26)}
          </text>
        )}
        <text
          x="105"
          y="112"
          textAnchor="middle"
          fill="#7A5212"
          fontSize="10.5"
          fontWeight="800"
          fontFamily="'JetBrains Mono', ui-monospace, monospace"
        >
          {dateLabel}
        </text>
      </svg>
    )
  }

  // Default: 'entry' rubber customs stamp
  return (
    <svg viewBox="0 0 210 140" width="196" height="130" role="img" aria-label={title}>
      <path d={shapePath('octagonal', 210, 140, 8)} fill="none" stroke={accentColor} strokeWidth="3.2" />
      <path d={shapePath('octagonal', 210, 140, 15)} fill="none" stroke={accentColor} strokeWidth="1.2" />
      <text
        x="105"
        y="46"
        textAnchor="middle"
        fill={accentColor}
        fontSize={title.length > 14 ? 11.5 : 14}
        fontWeight="800"
        letterSpacing="0.08em"
        fontFamily="Georgia, 'Noto Serif SC', serif"
      >
        {title.slice(0, 18)}
      </text>
      <line x1="34" y1="56" x2="176" y2="56" stroke={accentColor} strokeWidth="1" />
      <text
        x="105"
        y="78"
        textAnchor="middle"
        fill={accentColor}
        fontSize="16"
        fontWeight="800"
        letterSpacing="0.08em"
        fontFamily="'JetBrains Mono', ui-monospace, monospace"
      >
        {dateLabel}
      </text>
      <line x1="34" y1="88" x2="176" y2="88" stroke={accentColor} strokeWidth="1" />
      <text x="105" y="109" textAnchor="middle" fill={accentColor} fontSize="10.5" fontWeight="700">
        {subtitle ? subtitle.slice(0, 22) : tp(locale, 'entry.entry')}
      </text>
    </svg>
  )
}
