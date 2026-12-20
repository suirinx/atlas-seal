import { useEffect, useState, type FormEvent } from 'react'
import { Calendar, Check, Plus, Trash2 } from 'lucide-react'
import {
  PRIVACY_MASK_TEXT,
  generateEntityId,
  type AppLocale,
  type CustomStamp,
  type StampShape
} from '@atlas-seal/core'
import { Modal } from '../../components/Modal'
import { CUSTOM_EMBLEM_KEYS, getEmblemPaths } from './landmarkMotifs'
import { tp, todayIso } from './passportI18n'
import { INK_PALETTE } from './stampGeometry'
import { CustomStampSvg } from './StampSvgRenderer'

const SHAPES: readonly StampShape[] = ['rect', 'round', 'oval', 'octagonal', 'shield', 'diamond']

/* ========================= Custom Commemorative Stamp Studio ========================= */

export interface CustomStampStudioModalProps {
  open: boolean
  onClose: () => void
  existingStamps: readonly CustomStamp[]
  editingStamp?: CustomStamp | null
  locale: AppLocale
  privacyMode: boolean
  isReadOnly: boolean
  onSaveStamp: (stamp: CustomStamp, isEdit: boolean) => Promise<void>
  onDeleteStamp: (stampId: string) => Promise<void>
}

export function CustomStampStudioModal({
  open,
  onClose,
  existingStamps,
  editingStamp,
  locale,
  privacyMode,
  isReadOnly,
  onSaveStamp,
  onDeleteStamp
}: CustomStampStudioModalProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [locationLabel, setLocationLabel] = useState('')
  const [date, setDate] = useState(todayIso())
  const [shape, setShape] = useState<StampShape>('octagonal')
  const [colorHex, setColorHex] = useState<string>(INK_PALETTE[0])
  const [iconKey, setIconKey] = useState<string>('compass')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const loadDraft = (stamp: CustomStamp | null) => {
    if (stamp) {
      setSelectedId(stamp.id)
      setTitle(stamp.title)
      setSubtitle(stamp.subtitle ?? '')
      setLocationLabel(stamp.locationLabel ?? '')
      setDate(stamp.date || todayIso())
      setShape(stamp.shape)
      setColorHex(stamp.colorHex || INK_PALETTE[0])
      setIconKey(stamp.iconKey || 'compass')
    } else {
      setSelectedId(null)
      setTitle('')
      setSubtitle('')
      setLocationLabel('')
      setDate(todayIso())
      setShape('octagonal')
      setColorHex(INK_PALETTE[0])
      setIconKey('compass')
    }
    setError(null)
  }

  useEffect(() => {
    if (open) {
      loadDraft(editingStamp ?? null)
    }
  }, [open, editingStamp])

  const previewStamp: CustomStamp = {
    id: selectedId ?? 'preview-custom-stamp',
    title: privacyMode ? PRIVACY_MASK_TEXT : title.trim() || (locale === 'zh-CN' ? '星篆纪念' : 'ATLAS SEAL'),
    subtitle: privacyMode
      ? subtitle
        ? PRIVACY_MASK_TEXT
        : undefined
      : subtitle.trim() || undefined,
    locationLabel: privacyMode
      ? locationLabel
        ? PRIVACY_MASK_TEXT
        : undefined
      : locationLabel.trim() || undefined,
    date: date || todayIso(),
    shape,
    colorHex,
    iconKey,
    createdAt: new Date().toISOString()
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (privacyMode || isReadOnly) return
    const trimmed = title.trim()
    if (!trimmed) {
      setError(tp(locale, 'studio.titleRequired'))
      return
    }
    setError(null)
    setSaving(true)
    try {
      const now = new Date().toISOString()
      const stamp: CustomStamp = {
        id: selectedId ?? generateEntityId('cstamp'),
        title: trimmed,
        subtitle: subtitle.trim() || undefined,
        locationLabel: locationLabel.trim() || undefined,
        date: date || todayIso(),
        shape,
        colorHex,
        iconKey,
        createdAt: selectedId
          ? (existingStamps.find((s) => s.id === selectedId)?.createdAt ?? now)
          : now
      }
      await onSaveStamp(stamp, Boolean(selectedId))
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tp(locale, 'studio.title')}
      size="lg"
      closeLabel={tp(locale, 'action.close')}
      testId="custom-stamp-studio-modal"
    >
      <div className="asp-studio-layout">
        {/* Live archival paper preview */}
        <div className="asp-studio-preview-col">
          <div className="asp-studio-paper-card">
            <span className="asp-studio-preview-label">{tp(locale, 'studio.preview')}</span>
            <CustomStampSvg
              stamp={previewStamp}
              locale={locale}
              privacyMode={privacyMode}
              size={188}
              tilt={false}
            />
          </div>

          {existingStamps.length > 0 && (
            <div className="asp-studio-existing">
              <div className="asp-studio-existing-head">
                <span className="as-label">{tp(locale, 'studio.existing')}</span>
                <button
                  type="button"
                  className="as-btn as-btn-sm"
                  onClick={() => loadDraft(null)}
                >
                  <Plus size={14} aria-hidden="true" />
                  <span>{tp(locale, 'studio.new')}</span>
                </button>
              </div>
              <div className="asp-studio-existing-list">
                {existingStamps.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    className={`asp-studio-item-btn${selectedId === st.id ? ' is-active' : ''}`}
                    onClick={() => loadDraft(st)}
                  >
                    <span className="asp-studio-item-dot" style={{ background: st.colorHex }} />
                    <span className="as-truncate">
                      {privacyMode ? PRIVACY_MASK_TEXT : st.title}
                    </span>
                    <span className="tnum as-faint" style={{ fontSize: '0.74rem' }}>
                      {st.date}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Controls form */}
        <form className="asp-studio-form" onSubmit={handleSubmit}>
          {privacyMode && (
            <div className="as-banner as-banner-warn" role="status">
              <span>{tp(locale, 'studio.privacyLocked')}</span>
            </div>
          )}

          <label className="as-field">
            <span className="as-label">{tp(locale, 'studio.titleField')} *</span>
            <input
              type="text"
              className="as-input"
              maxLength={32}
              value={privacyMode ? PRIVACY_MASK_TEXT : title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={privacyMode || isReadOnly}
              placeholder={locale === 'zh-CN' ? '如：环岛骑行纪念' : 'e.g. Autumn Coastline Loop'}
              data-testid="custom-stamp-title-input"
            />
          </label>

          <div className="asp-form-row-2">
            <label className="as-field">
              <span className="as-label">{tp(locale, 'studio.subtitleField')}</span>
              <input
                type="text"
                className="as-input"
                maxLength={40}
                value={privacyMode ? (subtitle ? PRIVACY_MASK_TEXT : '') : subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
                disabled={privacyMode || isReadOnly}
                placeholder={locale === 'zh-CN' ? '如：晴空万里' : 'e.g. Clear skies'}
              />
            </label>

            <label className="as-field">
              <span className="as-label">{tp(locale, 'studio.locationField')}</span>
              <input
                type="text"
                className="as-input"
                maxLength={24}
                value={privacyMode ? (locationLabel ? PRIVACY_MASK_TEXT : '') : locationLabel}
                onChange={(e) => setLocationLabel(e.target.value)}
                disabled={privacyMode || isReadOnly}
                placeholder={locale === 'zh-CN' ? '如：大理洱海' : 'e.g. Lake Erhai'}
              />
            </label>
          </div>

          <label className="as-field">
            <span className="as-label">{tp(locale, 'studio.dateField')}</span>
            <input
              type="date"
              className="as-input tnum"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={isReadOnly}
            />
          </label>

          {/* Shape picker */}
          <div className="as-field">
            <span className="as-label">{tp(locale, 'studio.shape')}</span>
            <div className="asp-chip-grid">
              {SHAPES.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="as-chip"
                  aria-pressed={shape === s}
                  onClick={() => setShape(s)}
                  disabled={isReadOnly}
                >
                  {tp(locale, `shape.${s}` as const)}
                </button>
              ))}
            </div>
          </div>

          {/* Ink color picker */}
          <div className="as-field">
            <span className="as-label">{tp(locale, 'studio.ink')}</span>
            <div className="asp-ink-row">
              {INK_PALETTE.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`asp-ink-dot${colorHex === hex ? ' is-active' : ''}`}
                  style={{ background: hex }}
                  onClick={() => setColorHex(hex)}
                  aria-label={hex}
                  aria-pressed={colorHex === hex}
                  disabled={isReadOnly}
                />
              ))}
            </div>
          </div>

          {/* Vector emblem picker */}
          <div className="as-field">
            <span className="as-label">{tp(locale, 'studio.emblem')}</span>
            <div className="asp-emblem-grid">
              {CUSTOM_EMBLEM_KEYS.map((key) => {
                const paths = getEmblemPaths(key)
                const active = iconKey === key
                return (
                  <button
                    key={key}
                    type="button"
                    className={`asp-emblem-btn${active ? ' is-active' : ''}`}
                    onClick={() => setIconKey(key)}
                    aria-label={key}
                    aria-pressed={active}
                    disabled={isReadOnly}
                  >
                    <svg viewBox="0 0 100 100" width="24" height="24" aria-hidden="true">
                      {paths.map((d, idx) => (
                        <path
                          key={idx}
                          d={d}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="6"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      ))}
                    </svg>
                  </button>
                )
              })}
            </div>
          </div>

          {error && <p className="as-cinnabar-text" style={{ margin: 0, fontSize: '0.84rem' }}>{error}</p>}

          <div className="asp-form-actions">
            {selectedId && (
              <button
                type="button"
                className="as-btn as-btn-danger"
                disabled={isReadOnly || saving}
                onClick={async () => {
                  setSaving(true)
                  try {
                    await onDeleteStamp(selectedId)
                    onClose()
                  } finally {
                    setSaving(false)
                  }
                }}
              >
                <Trash2 size={16} aria-hidden="true" />
                <span>{tp(locale, 'action.delete')}</span>
              </button>
            )}
            <div className="as-spacer" />
            <button type="button" className="as-btn" onClick={onClose}>
              {tp(locale, 'action.cancel')}
            </button>
            <button
              type="submit"
              className="as-btn as-btn-primary"
              disabled={privacyMode || isReadOnly || saving}
              data-testid="custom-stamp-save-btn"
            >
              <Check size={16} aria-hidden="true" />
              <span>{tp(locale, 'action.save')}</span>
            </button>
          </div>
        </form>
      </div>
    </Modal>
  )
}

/* ========================= Historical Date Backfill Modal ========================= */

export interface DateBackfillModalProps {
  open: boolean
  onClose: () => void
  stampLabel: string
  currentDate?: string
  hasOverride: boolean
  allowClear: boolean
  locale: AppLocale
  isReadOnly: boolean
  onSaveDate: (dateIso: string) => Promise<void>
  onClearOverride?: () => Promise<void>
}

export function DateBackfillModal({
  open,
  onClose,
  stampLabel,
  currentDate,
  hasOverride,
  allowClear,
  locale,
  isReadOnly,
  onSaveDate,
  onClearOverride
}: DateBackfillModalProps) {
  const [date, setDate] = useState(currentDate || todayIso())
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (open) {
      setDate(currentDate && /^\d{4}-\d{2}-\d{2}/.test(currentDate) ? currentDate.slice(0, 10) : todayIso())
      setError(null)
    }
  }, [open, currentDate])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (isReadOnly) return
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayIso()) {
      setError(tp(locale, 'backfill.invalid'))
      return
    }
    setError(null)
    setSaving(true)
    try {
      await onSaveDate(date)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tp(locale, 'backfill.title')}
      subtitle={stampLabel}
      size="sm"
      closeLabel={tp(locale, 'action.close')}
      testId="stamp-backfill-modal"
    >
      <form className="as-stack" style={{ gap: 14 }} onSubmit={handleSubmit}>
        <p className="as-muted" style={{ margin: 0, fontSize: '0.88rem' }}>
          {tp(locale, 'backfill.hint')}
        </p>

        <label className="as-field">
          <span className="as-label">
            <Calendar size={14} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 6 }} aria-hidden="true" />
            {tp(locale, 'backfill.date')}
          </span>
          <input
            type="date"
            className="as-input tnum"
            max={todayIso()}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            disabled={isReadOnly}
            data-testid="backfill-date-input"
          />
        </label>

        {error && <p className="as-cinnabar-text" style={{ margin: 0, fontSize: '0.84rem' }}>{error}</p>}

        <div className="as-row-wrap" style={{ justifyContent: 'flex-end' }}>
          {hasOverride && allowClear && onClearOverride && (
            <button
              type="button"
              className="as-btn as-btn-sm"
              disabled={isReadOnly || saving}
              onClick={async () => {
                setSaving(true)
                try {
                  await onClearOverride()
                  onClose()
                } finally {
                  setSaving(false)
                }
              }}
            >
              {tp(locale, 'action.clear')}
            </button>
          )}
          <button type="button" className="as-btn" onClick={onClose}>
            {tp(locale, 'action.cancel')}
          </button>
          <button
            type="submit"
            className="as-btn as-btn-primary"
            disabled={isReadOnly || saving}
            data-testid="backfill-save-btn"
          >
            <Check size={16} aria-hidden="true" />
            <span>{tp(locale, 'action.save')}</span>
          </button>
        </div>
      </form>
    </Modal>
  )
}
