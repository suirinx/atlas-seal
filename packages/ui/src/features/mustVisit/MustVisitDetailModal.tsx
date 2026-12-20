import { useEffect, useState, type ChangeEvent } from 'react'
import {
  Calendar,
  CheckCircle2,
  Compass,
  Heart,
  ImagePlus,
  Info,
  MapPin,
  Sparkles,
  Trash2,
  Upload
} from 'lucide-react'
import {
  PRIVACY_MASK_TEXT,
  maskCoordinates,
  t,
  type MustVisitSpotStatus
} from '@atlas-seal/core'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'

export interface PhotoAttributionEntry {
  file?: string
  title?: string
  author?: string
  license?: string
  licenseUrl?: string
  sourceUrl?: string
}

/** Procedural fallback art cover displayed if a bundled WebP photo fails to load. */
export function ScenicFallbackArt({
  title,
  category,
  height = 200
}: {
  title: string
  category: string
  height?: number
}) {
  return (
    <svg
      width="100%"
      height={height}
      viewBox="0 0 640 280"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label={title}
      style={{ display: 'block', borderRadius: 12 }}
    >
      <defs>
        <linearGradient id="as-scenic-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0E1730" />
          <stop offset="55%" stopColor="#1D2E54" />
          <stop offset="100%" stopColor="#3B496E" />
        </linearGradient>
      </defs>
      <rect width="640" height="280" fill="url(#as-scenic-sky)" />
      <circle cx="510" cy="68" r="24" fill="#E5B95C" fillOpacity="0.88" />
      <circle cx="510" cy="68" r="46" fill="#E5B95C" fillOpacity="0.16" />
      <circle cx="140" cy="54" r="2" fill="#F6D78B" />
      <circle cx="230" cy="36" r="1.5" fill="#F3EFE6" />
      <circle cx="360" cy="64" r="1.8" fill="#F6D78B" />
      <path d="M0 220 L130 135 L255 190 L380 115 L520 180 L640 130 L640 280 L0 280 Z" fill="#131C33" />
      <path d="M0 245 L180 175 L320 225 L490 165 L640 220 L640 280 L0 280 Z" fill="#0B1020" />
      <text
        x="24"
        y="252"
        fill="#E5B95C"
        fontSize="13"
        fontFamily="system-ui, sans-serif"
        letterSpacing="2"
      >
        {category.toUpperCase()}
      </text>
    </svg>
  )
}

export interface MustVisitDetailModalProps {
  status: MustVisitSpotStatus | null
  attribution?: PhotoAttributionEntry
  onClose: () => void
}

export function MustVisitDetailModal({
  status,
  attribution,
  onClose
}: MustVisitDetailModalProps) {
  const {
    snapshot,
    locale,
    privacyMode,
    bridge,
    updateSnapshot,
    jumpToVisit,
    getMediaObjectUrl,
    saveCompressedPhoto,
    toast
  } = useAtlas()

  const spot = status?.spot ?? null
  const [imgFailed, setImgFailed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [visitDate, setVisitDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [noteInput, setNoteInput] = useState('')
  const [uploading, setUploading] = useState(false)
  const [galleryUrls, setGalleryUrls] = useState<Array<{ id: string; url: string }>>([])

  const spotId = spot?.id ?? ''
  const existingCheckin = spotId ? snapshot.mustVisit.checkins[spotId] : undefined

  // Reset image fallback & edit toggle ONLY when switching to a different landmark,
  // so uploading a photo during editing preserves unsaved notes & visit date.
  useEffect(() => {
    setImgFailed(false)
    setEditing(false)
    if (spotId) {
      setVisitDate(status?.visitedAt?.slice(0, 10) ?? new Date().toISOString().slice(0, 10))
      setNoteInput(privacyMode ? '' : (existingCheckin?.note ?? ''))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spotId])

  useEffect(() => {
    if (privacyMode) {
      setNoteInput('')
    } else if (!editing) {
      setNoteInput(existingCheckin?.note ?? '')
    }
  }, [privacyMode, editing, existingCheckin?.note])

  useEffect(() => {
    let active = true
    if (!status || status.photoIds.length === 0 || privacyMode) {
      setGalleryUrls([])
      return
    }
    void (async () => {
      const items: Array<{ id: string; url: string }> = []
      for (const pid of status.photoIds) {
        const url = await getMediaObjectUrl(pid)
        if (url) items.push({ id: pid, url })
      }
      if (active) setGalleryUrls(items)
    })()
    return () => {
      active = false
    }
  }, [status, privacyMode, getMediaObjectUrl])

  if (!status || !spot) return null

  const photoSrc = bridge.resolveAssetUrl(spot.photoPath)

  const handleToggleWishlist = async () => {
    await updateSnapshot((prev) => {
      const exists = prev.mustVisit.wishlistIds.includes(spot.id)
      const nextWishlist = exists
        ? prev.mustVisit.wishlistIds.filter((id) => id !== spot.id)
        : [...prev.mustVisit.wishlistIds, spot.id]
      return {
        ...prev,
        mustVisit: {
          ...prev.mustVisit,
          wishlistIds: nextWishlist
        }
      }
    })
  }

  const handleSaveCheckin = async () => {
    const ok = await updateSnapshot((prev) => {
      const current = prev.mustVisit.checkins[spot.id]
      const preservedNote = privacyMode ? current?.note : noteInput.trim() || undefined
      const nextCheckin = {
        spotId: spot.id,
        visitedAt: visitDate,
        note: preservedNote,
        photoIds: current?.photoIds ?? [],
        manual: true
      }
      const nextLastSeen = prev.mustVisit.lastSeenLitIds.includes(spot.id)
        ? prev.mustVisit.lastSeenLitIds
        : [...prev.mustVisit.lastSeenLitIds, spot.id]
      return {
        ...prev,
        mustVisit: {
          ...prev.mustVisit,
          checkins: {
            ...prev.mustVisit.checkins,
            [spot.id]: nextCheckin
          },
          lastSeenLitIds: nextLastSeen
        }
      }
    })
    if (ok) {
      setEditing(false)
      toast(
        locale === 'zh-CN'
          ? `已点亮此生必去：${spot.nameZh}`
          : `Illuminated: ${spot.nameEn}`,
        'success'
      )
    }
  }

  const handleRemoveManualCheckin = async () => {
    const ok = await updateSnapshot((prev) => {
      const nextCheckins = { ...prev.mustVisit.checkins }
      delete nextCheckins[spot.id]
      return {
        ...prev,
        mustVisit: {
          ...prev.mustVisit,
          checkins: nextCheckins
        }
      }
    })
    if (ok) {
      setEditing(false)
      toast(
        locale === 'zh-CN' ? '已取消手动点亮记录' : 'Removed manual check-in',
        'info'
      )
    }
  }

  const handlePhotoUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0) return

    setUploading(true)
    try {
      const addedMetas: Array<{ id: string; meta: NonNullable<typeof snapshot.mediaMeta[string]> }> = []
      for (const file of files.slice(0, 6)) {
        const saved = await saveCompressedPhoto(file)
        addedMetas.push(saved)
      }

      await updateSnapshot((prev) => {
        const current = prev.mustVisit.checkins[spot.id]
        const nextMediaMeta = { ...prev.mediaMeta }
        for (const item of addedMetas) {
          nextMediaMeta[item.id] = item.meta
        }
        return {
          ...prev,
          mediaMeta: nextMediaMeta,
          mustVisit: {
            ...prev.mustVisit,
            checkins: {
              ...prev.mustVisit.checkins,
              [spot.id]: {
                spotId: spot.id,
                visitedAt: current?.visitedAt ?? visitDate,
                note: current?.note,
                photoIds: [...(current?.photoIds ?? []), ...addedMetas.map((m) => m.id)],
                manual: true
              }
            }
          }
        }
      })

      toast(
        locale === 'zh-CN'
          ? `已压缩并挂载 ${addedMetas.length} 张旅行照片`
          : `Compressed and attached ${addedMetas.length} photo(s)`,
        'success'
      )
    } catch {
      toast(
        locale === 'zh-CN' ? '照片压缩上传失败' : 'Failed to compress photo',
        'danger'
      )
    } finally {
      setUploading(false)
    }
  }

  return (
    <Modal
      open={Boolean(status)}
      onClose={onClose}
      title={locale === 'zh-CN' ? spot.nameZh : spot.nameEn}
      subtitle={
        locale === 'zh-CN'
          ? `${spot.nameEn} · ${spot.regionZh}`
          : `${spot.nameZh} · ${spot.regionEn}`
      }
      size="lg"
      closeLabel={t(locale, 'common.close')}
      testId="must-visit-detail-modal"
    >
      <div className="as-stack" style={{ gap: 16 }}>
        {/* Bundled Scenic Hero Photo with Bespoke Art Fallback */}
        <div
          style={{
            position: 'relative',
            borderRadius: 14,
            overflow: 'hidden',
            border: '1px solid var(--as-border)',
            background: 'var(--as-bg-deep)'
          }}
        >
          {imgFailed ? (
            <ScenicFallbackArt
              title={locale === 'zh-CN' ? spot.nameZh : spot.nameEn}
              category={spot.category}
              height={220}
            />
          ) : (
            <img
              src={photoSrc}
              alt={locale === 'zh-CN' ? spot.nameZh : spot.nameEn}
              onError={() => setImgFailed(true)}
              style={{ width: '100%', height: 220, objectFit: 'cover', display: 'block' }}
            />
          )}

          <div
            className="as-row-wrap"
            style={{ position: 'absolute', left: 12, top: 12, gap: 6 }}
          >
            {status.lit ? (
              <span className="as-badge" style={{ background: 'var(--as-gold)', color: 'var(--as-on-gold)' }}>
                <Sparkles size={12} aria-hidden="true" />
                {t(locale, 'mustVisit.litBadge')}
              </span>
            ) : (
              <span className="as-badge as-badge-muted">
                {locale === 'zh-CN' ? '待点亮' : 'Unvisited'}
              </span>
            )}
            <span className="as-badge as-badge-muted">{spot.category}</span>
          </div>
        </div>

        {/* Metadata Strip */}
        <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 10 }}>
          <div className="as-row-wrap as-muted" style={{ fontSize: '0.84rem', gap: 12 }}>
            <span className="as-row" style={{ gap: 4 }}>
              <Calendar size={14} aria-hidden="true" />
              {t(locale, 'mustVisit.bestSeason')}:{' '}
              <strong>{locale === 'zh-CN' ? spot.bestSeasonZh : spot.bestSeasonEn}</strong>
            </span>
            <span className="as-row as-mono" style={{ gap: 4, fontSize: '0.78rem' }}>
              <MapPin size={14} aria-hidden="true" />
              {maskCoordinates(spot.lat, spot.lng, privacyMode)}
            </span>
            {status.distanceKmFromUser !== undefined ? (
              <span className="as-tnum">
                {t(locale, 'common.km', { value: Math.round(status.distanceKmFromUser).toLocaleString() })}
              </span>
            ) : null}
          </div>

          <div className="as-row-wrap">
            <button
              type="button"
              className="as-btn as-btn-sm"
              aria-pressed={status.wishlisted}
              onClick={() => void handleToggleWishlist()}
              data-testid="must-visit-wishlist-btn"
            >
              <Heart
                size={15}
                aria-hidden="true"
                fill={status.wishlisted ? 'currentColor' : 'none'}
                className={status.wishlisted ? 'as-cinnabar-text' : undefined}
              />
              <span>
                {status.wishlisted
                  ? t(locale, 'mustVisit.wishlistAdded')
                  : t(locale, 'mustVisit.wishlistAdd')}
              </span>
            </button>

            {status.visitId ? (
              <button
                type="button"
                className="as-btn as-btn-sm"
                onClick={() => {
                  onClose()
                  jumpToVisit(status.visitId!)
                }}
                data-testid="must-visit-jump-day-btn"
              >
                <Compass size={15} aria-hidden="true" />
                <span>{t(locale, 'mustVisit.backToThatDay')}</span>
              </button>
            ) : null}

            <button
              type="button"
              className="as-btn as-btn-primary as-btn-sm"
              onClick={() => setEditing((v) => !v)}
              data-testid="must-visit-mark-visited-btn"
            >
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>
                {status.lit
                  ? locale === 'zh-CN'
                    ? '编辑到访记忆'
                    : 'Edit Memory'
                  : t(locale, 'mustVisit.iveBeenHere')}
              </span>
            </button>
          </div>
        </div>

        {/* Curated Bilingual Guide Copy */}
        <p style={{ margin: 0, lineHeight: 1.65 }}>
          {locale === 'zh-CN' ? spot.descriptionZh : spot.descriptionEn}
        </p>

        {/* Existing Visit Note / Date Summary */}
        {status.lit ? (
          <div className="as-elevated as-stack" style={{ padding: 14, gap: 6 }}>
            <div className="as-row-wrap" style={{ justifyContent: 'space-between' }}>
              <span className="as-gold-text" style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                {status.autoLit
                  ? locale === 'zh-CN'
                    ? '由足迹轨迹自动点亮'
                    : 'Auto-illuminated by your footprints'
                  : locale === 'zh-CN'
                    ? '手动打卡点亮'
                    : 'Manually illuminated'}
              </span>
              {status.visitedAt ? (
                <span className="as-tnum as-muted" style={{ fontSize: '0.84rem' }}>
                  {status.visitedAt.slice(0, 10)}
                </span>
              ) : null}
            </div>
            {status.note ? (
              <p className="as-muted" style={{ margin: 0, fontSize: '0.88rem' }}>
                {privacyMode ? PRIVACY_MASK_TEXT : status.note}
              </p>
            ) : null}
          </div>
        ) : null}

        {/* Manual Mark Visited / Edit Panel */}
        {editing ? (
          <div className="as-elevated as-stack" style={{ padding: 14, gap: 12 }}>
            <div className="as-grid as-grid-2">
              <label className="as-field">
                <span className="as-label">{locale === 'zh-CN' ? '到访日期' : 'Visit Date'}</span>
                <input
                  type="date"
                  className="as-input as-tnum"
                  value={visitDate}
                  onChange={(e) => setVisitDate(e.target.value)}
                />
              </label>

              <label className="as-field">
                <span className="as-label">
                  {locale === 'zh-CN' ? '添加个人实拍照片（自动有界压缩）' : 'Attach Photos (Auto-Compressed)'}
                </span>
                <label className="as-btn as-btn-sm" style={{ cursor: 'pointer', width: 'fit-content' }}>
                  <Upload size={14} aria-hidden="true" />
                  <span>
                    {uploading
                      ? t(locale, 'common.loading')
                      : locale === 'zh-CN'
                        ? '选择多张照片'
                        : 'Choose Photos'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={uploading}
                    onChange={(e) => void handlePhotoUpload(e)}
                    style={{ display: 'none' }}
                  />
                </label>
              </label>
            </div>

            <label className="as-field">
              <span className="as-label">{locale === 'zh-CN' ? '此地记忆笔记' : 'Personal Note'}</span>
              {privacyMode ? (
                <div className="as-input as-muted" aria-live="polite">
                  {PRIVACY_MASK_TEXT} ({locale === 'zh-CN' ? '隐私模式已隐藏笔记编辑' : 'Note editing masked in Privacy Mode'})
                </div>
              ) : (
                <textarea
                  className="as-textarea"
                  value={noteInput}
                  onChange={(e) => setNoteInput(e.target.value)}
                  placeholder={
                    locale === 'zh-CN'
                      ? '写下抵达这一刻的光影与心情...'
                      : 'Record the light, weather, and story of your arrival...'
                  }
                />
              )}
            </label>

            <div className="as-row-wrap" style={{ justifyContent: 'space-between' }}>
              {status.manualLit ? (
                <button
                  type="button"
                  className="as-btn as-btn-sm as-btn-ghost as-cinnabar-text"
                  onClick={() => void handleRemoveManualCheckin()}
                >
                  <Trash2 size={14} aria-hidden="true" />
                  <span>{locale === 'zh-CN' ? '取消手动打卡' : 'Remove Manual Check-in'}</span>
                </button>
              ) : (
                <span />
              )}
              <div className="as-row">
                <button type="button" className="as-btn as-btn-sm" onClick={() => setEditing(false)}>
                  {t(locale, 'common.cancel')}
                </button>
                <button
                  type="button"
                  className="as-btn as-btn-primary as-btn-sm"
                  onClick={() => void handleSaveCheckin()}
                  data-testid="must-visit-save-checkin-btn"
                >
                  <span>{t(locale, 'common.save')}</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Attached Personal Photo Gallery */}
        {status.photoIds.length > 0 ? (
          <div className="as-stack" style={{ gap: 8 }}>
            <div className="as-row" style={{ gap: 6 }}>
              <ImagePlus size={15} className="as-gold-text" aria-hidden="true" />
              <strong style={{ fontSize: '0.88rem' }}>
                {locale === 'zh-CN'
                  ? `我的此地照片 (${status.photoIds.length})`
                  : `My Attached Photos (${status.photoIds.length})`}
              </strong>
            </div>
            {privacyMode ? (
              <div className="as-banner">
                <span>
                  {locale === 'zh-CN'
                    ? '隐私模式已开启：个人旅行照片已自动隐藏。'
                    : 'Privacy Mode active: personal photos are hidden.'}
                </span>
              </div>
            ) : (
              <div className="as-grid as-grid-3" style={{ gap: 8 }}>
                {galleryUrls.map((item) => (
                  <img
                    key={item.id}
                    src={item.url}
                    alt={locale === 'zh-CN' ? spot.nameZh : spot.nameEn}
                    style={{
                      width: '100%',
                      height: 112,
                      objectFit: 'cover',
                      borderRadius: 10,
                      border: '1px solid var(--as-border)'
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        ) : null}

        {/* Bundled Scenic Photo License Attribution Footer */}
        <div
          className="as-row-wrap as-faint"
          style={{
            fontSize: '0.75rem',
            paddingTop: 10,
            borderTop: '1px solid var(--as-border)',
            gap: 6
          }}
        >
          <Info size={13} aria-hidden="true" />
          {attribution ? (
            <span>
              {locale === 'zh-CN' ? '实景图署名：' : 'Photo attribution: '}
              {attribution.author ?? 'Wikimedia Commons'} · {attribution.license ?? 'CC'}
              {attribution.title ? ` (${attribution.title})` : ''}
            </span>
          ) : (
            <span>
              {locale === 'zh-CN'
                ? '离线开源实景图片包 · 星篆本地内置'
                : 'Offline open-licensed scenic photo bundle · AtlasSeal'}
            </span>
          )}
        </div>
      </div>
    </Modal>
  )
}
