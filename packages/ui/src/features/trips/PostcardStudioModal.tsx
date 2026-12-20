import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarClock, Download, ImagePlus, Mail, Save, Share2, Stamp } from 'lucide-react'
import {
  PRIVACY_MASK_TEXT,
  addDaysIso,
  extractIsoDate,
  maskSensitiveText,
  type PlaceVisit,
  type Trip
} from '@atlas-seal/core'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'
import { ThemeScope, formatDate, tr } from '../sync/kit'
import { canvasToPngBytes, safeFileStem, todayStamp } from './exportUtils'

export interface PostcardStudioModalProps {
  open: boolean
  onClose: () => void
  trip: Trip | null
  displayTrip: Trip | null
  visits: PlaceVisit[]
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const lines: string[] = []
  for (const para of text.split(/\r?\n/)) {
    let line = ''
    for (const ch of para) {
      const test = line + ch
      if (ctx.measureText(test).width > maxWidth && line.length > 0) {
        lines.push(line)
        line = ch
        if (lines.length >= maxLines) return lines
      } else {
        line = test
      }
    }
    if (line.length > 0 && lines.length < maxLines) lines.push(line)
    if (lines.length >= maxLines) return lines
  }
  return lines
}

function drawPostcardCanvas(
  canvas: HTMLCanvasElement,
  opts: {
    side: 'front' | 'back'
    theme: string
    title: string
    subtitle: string
    cityMark: string
    dateMark: string
    message: string
    sender: string
    capsuleDate: string | null
    coverImg: HTMLImageElement | null
    locale: 'zh-CN' | 'en-US'
  }
) {
  const W = 1600
  const H = 1000
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const isDark = opts.theme !== 'parchment'

  if (opts.side === 'front') {
    // Rich scenic cover (attached photo or bespoke nocturnal starlight landscape)
    if (opts.coverImg && opts.coverImg.complete && opts.coverImg.naturalWidth > 0) {
      const iw = opts.coverImg.naturalWidth
      const ih = opts.coverImg.naturalHeight
      const scale = Math.max(W / iw, H / ih)
      const dw = iw * scale
      const dh = ih * scale
      ctx.drawImage(opts.coverImg, (W - dw) / 2, (H - dh) / 2, dw, dh)
      const grad = ctx.createLinearGradient(0, H * 0.45, 0, H)
      grad.addColorStop(0, 'rgba(11,16,32,0)')
      grad.addColorStop(1, 'rgba(11,16,32,0.88)')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, W, H)
    } else {
      const sky = ctx.createLinearGradient(0, 0, 0, H)
      sky.addColorStop(0, '#070b18')
      sky.addColorStop(0.55, '#132042')
      sky.addColorStop(1, '#26324d')
      ctx.fillStyle = sky
      ctx.fillRect(0, 0, W, H)

      // Starlight constellation field
      for (let i = 0; i < 110; i += 1) {
        const sx = ((i * 397) % 1560) + 20
        const sy = ((i * 223) % 560) + 20
        const r = (i % 5 === 0 ? 2.6 : 1.3)
        ctx.fillStyle = i % 7 === 0 ? 'rgba(229,185,92,0.92)' : 'rgba(243,239,230,0.68)'
        ctx.beginPath()
        ctx.arc(sx, sy, r, 0, Math.PI * 2)
        ctx.fill()
      }

      // Golden celestial meridian arc
      ctx.strokeStyle = 'rgba(229,185,92,0.28)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(W * 0.72, H * 0.34, 240, 0, Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(W * 0.72, H * 0.34, 170, 0, Math.PI * 2)
      ctx.stroke()

      // Mountain ridge silhouettes
      ctx.fillStyle = '#0d152a'
      ctx.beginPath()
      ctx.moveTo(0, H)
      ctx.lineTo(0, 690)
      ctx.lineTo(240, 560)
      ctx.lineTo(480, 660)
      ctx.lineTo(790, 490)
      ctx.lineTo(1080, 630)
      ctx.lineTo(1360, 520)
      ctx.lineTo(W, 640)
      ctx.lineTo(W, H)
      ctx.closePath()
      ctx.fill()

      ctx.fillStyle = '#080d1b'
      ctx.beginPath()
      ctx.moveTo(0, H)
      ctx.lineTo(0, 770)
      ctx.lineTo(350, 680)
      ctx.lineTo(680, 760)
      ctx.lineTo(1050, 670)
      ctx.lineTo(1420, 740)
      ctx.lineTo(W, 710)
      ctx.lineTo(W, H)
      ctx.closePath()
      ctx.fill()
    }

    // Archival hairline border
    ctx.strokeStyle = 'rgba(229,185,92,0.65)'
    ctx.lineWidth = 3
    ctx.strokeRect(36, 36, W - 72, H - 72)

    ctx.fillStyle = '#E5B95C'
    ctx.font = '600 22px system-ui, "Noto Sans SC", sans-serif'
    ctx.fillText('ATLASSEAL · POSTCARD', 76, 98)

    ctx.fillStyle = '#F3EFE6'
    ctx.font = '700 62px "Noto Serif SC", Georgia, serif'
    ctx.fillText(opts.title.slice(0, 26), 76, H - 150)

    ctx.fillStyle = '#D9D2C2'
    ctx.font = '500 28px system-ui, "Noto Sans SC", sans-serif'
    ctx.fillText(opts.subtitle, 76, H - 96)
    return
  }

  // BACK SIDE — Archival postcard stock with divider, handwritten message, and city postmark
  ctx.fillStyle = isDark ? '#F5ECD8' : '#FBF6EA'
  ctx.fillRect(0, 0, W, H)

  // Subtle paper frame
  ctx.strokeStyle = '#C9B58C'
  ctx.lineWidth = 4
  ctx.strokeRect(32, 32, W - 64, H - 64)
  ctx.strokeStyle = '#DECFA8'
  ctx.lineWidth = 1.5
  ctx.strokeRect(46, 46, W - 92, H - 92)

  // Center vertical divider
  ctx.strokeStyle = '#C6B48F'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(W / 2 + 40, 110)
  ctx.lineTo(W / 2 + 40, H - 110)
  ctx.stroke()

  // Header caption
  ctx.fillStyle = '#7A5414'
  ctx.font = '700 24px Georgia, "Noto Serif SC", serif'
  ctx.fillText(opts.locale === 'zh-CN' ? '星篆 · 旅途明信片' : 'ATLASSEAL · TRAVEL POSTCARD', 82, 108)

  // Left side: Handwritten-style note
  ctx.fillStyle = '#241D14'
  ctx.font = 'italic 32px "KaiTi", "STKaiti", Georgia, serif'
  const msg =
    opts.message.trim() ||
    (opts.locale === 'zh-CN'
      ? '山河远阔，星篆为凭。愿未来的自己仍记得这一程的风声与灯火。'
      : 'Charted by stars, sealed by arrival. May your future self still hear the wind of this road.')
  const wrapped = wrapLines(ctx, msg, W / 2 - 90, 12)
  wrapped.forEach((line, i) => {
    ctx.fillText(line, 86, 200 + i * 52)
  })

  // Signature
  ctx.fillStyle = '#5B4626'
  ctx.font = '600 26px "Noto Serif SC", Georgia, serif'
  ctx.fillText(`— ${opts.sender}`, 86, H - 124)
  ctx.fillStyle = '#7C694A'
  ctx.font = '500 22px system-ui, "Noto Sans SC", sans-serif'
  ctx.fillText(opts.dateMark, 86, H - 84)

  // Right side: Perforated postage stamp frame + Procedural Cinnabar City Postmark
  const stampX = W - 270
  const stampY = 92
  ctx.strokeStyle = '#B83322'
  ctx.lineWidth = 3
  ctx.setLineDash([8, 6])
  ctx.strokeRect(stampX, stampY, 176, 210)
  ctx.setLineDash([])
  ctx.fillStyle = 'rgba(184,51,34,0.08)'
  ctx.fillRect(stampX + 10, stampY + 10, 156, 190)
  ctx.fillStyle = '#B83322'
  ctx.font = '700 22px Georgia, serif'
  ctx.fillText('ATLAS', stampX + 46, stampY + 86)
  ctx.fillText('SEAL', stampX + 54, stampY + 118)
  ctx.font = '600 18px system-ui, sans-serif'
  ctx.fillText(opts.cityMark.slice(0, 12), stampX + 24, stampY + 164)

  // Procedural circular city postmark + cancellation waves
  const pmX = W - 360
  const pmY = 230
  ctx.save()
  ctx.translate(pmX, pmY)
  ctx.rotate(-0.12)
  ctx.strokeStyle = '#B83322'
  ctx.lineWidth = 3.5
  ctx.beginPath()
  ctx.arc(0, 0, 86, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(0, 0, 74, 0, Math.PI * 2)
  ctx.stroke()
  ctx.fillStyle = '#B83322'
  ctx.textAlign = 'center'
  ctx.font = '700 21px "Noto Serif SC", Georgia, serif'
  ctx.fillText(opts.cityMark.slice(0, 10), 0, -14)
  ctx.font = '700 20px monospace'
  ctx.fillText(opts.dateMark, 0, 16)
  ctx.font = '600 14px system-ui, sans-serif'
  ctx.fillText('POSTMARK', 0, 44)
  // Cancellation waves
  ctx.lineWidth = 2.5
  for (let w = -2; w <= 2; w += 1) {
    ctx.beginPath()
    ctx.moveTo(96, w * 14)
    ctx.bezierCurveTo(136, w * 14 - 8, 176, w * 14 + 8, 224, w * 14)
    ctx.stroke()
  }
  ctx.restore()

  // Address lines & 1-Year Time Capsule Seal
  const rightX = W / 2 + 94
  ctx.textAlign = 'left'
  ctx.strokeStyle = '#C6B48F'
  ctx.lineWidth = 1.8
  for (let i = 0; i < 4; i += 1) {
    const ly = 470 + i * 86
    ctx.beginPath()
    ctx.moveTo(rightX, ly)
    ctx.lineTo(W - 92, ly)
    ctx.stroke()
  }

  ctx.fillStyle = '#2A2218'
  ctx.font = '700 30px "Noto Serif SC", Georgia, serif'
  ctx.fillText(opts.title.slice(0, 22), rightX + 6, 456)
  ctx.fillStyle = '#5B4626'
  ctx.font = '500 24px system-ui, "Noto Sans SC", sans-serif'
  ctx.fillText(opts.subtitle.slice(0, 32), rightX + 6, 542)

  if (opts.capsuleDate) {
    ctx.fillStyle = '#B83322'
    ctx.font = '700 24px system-ui, "Noto Sans SC", sans-serif'
    const capText =
      opts.locale === 'zh-CN'
        ? `时空胶囊开启日：${opts.capsuleDate}`
        : `Time Capsule Opens: ${opts.capsuleDate}`
    ctx.fillText(capText, rightX + 6, 628)
    ctx.fillStyle = '#7A5414'
    ctx.font = '500 20px system-ui, "Noto Sans SC", sans-serif'
    ctx.fillText(
      opts.locale === 'zh-CN' ? '致一年后的自己 · 封存留念' : 'Sent to Future Self (1 Year)',
      rightX + 6,
      714
    )
  }
}

export function PostcardStudioModal({
  open,
  onClose,
  trip,
  displayTrip,
  visits
}: PostcardStudioModalProps) {
  const {
    snapshot,
    displaySnapshot,
    locale,
    theme,
    privacyMode,
    isReadOnly,
    bridge,
    updateSnapshot,
    getMediaObjectUrl,
    saveCompressedPhoto,
    toast
  } = useAtlas()

  const [side, setSide] = useState<'front' | 'back'>('back')
  const [message, setMessage] = useState('')
  const [capsuleEnabled, setCapsuleEnabled] = useState(true)
  const [capsuleDate, setCapsuleDate] = useState(() => addDaysIso(todayStamp(), 365))
  const [coverPhotoId, setCoverPhotoId] = useState<string | undefined>(undefined)
  const [coverImg, setCoverImg] = useState<HTMLImageElement | null>(null)
  const [exporting, setExporting] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (!open || !trip) return
    setMessage(privacyMode ? PRIVACY_MASK_TEXT : trip.postcardMessage ?? '')
    setCapsuleEnabled(Boolean(trip.postcardCapsuleDate))
    setCapsuleDate(trip.postcardCapsuleDate ?? addDaysIso(todayStamp(), 365))
    setCoverPhotoId(trip.coverPhotoId ?? visits.find((v) => v.photoIds.length > 0)?.photoIds[0])
    setSide('back')
  }, [open, trip, visits, privacyMode])

  useEffect(() => {
    let active = true
    if (privacyMode || !coverPhotoId) {
      setCoverImg(null)
      return
    }
    void getMediaObjectUrl(coverPhotoId).then((url) => {
      if (!active || !url) {
        if (active) setCoverImg(null)
        return
      }
      const img = new Image()
      img.onload = () => {
        if (active) setCoverImg(img)
      }
      img.onerror = () => {
        if (active) setCoverImg(null)
      }
      img.src = url
    })
    return () => {
      active = false
    }
  }, [coverPhotoId, getMediaObjectUrl, privacyMode])

  const cityMark = useMemo(() => {
    if (privacyMode) return PRIVACY_MASK_TEXT
    const first = visits[0]
    return first?.cityName || trip?.countryCodes[0] || 'ATLAS'
  }, [privacyMode, visits, trip])

  const renderedTitle = displayTrip?.title ?? PRIVACY_MASK_TEXT
  const renderedSubtitle = trip
    ? `${formatDate(locale, trip.startedAt)} — ${formatDate(locale, trip.endedAt)} · ${Math.round(trip.distanceKm)} km`
    : ''
  const renderedSender = privacyMode
    ? PRIVACY_MASK_TEXT
    : displaySnapshot.profile.displayName || tr(locale, '星篆旅人', 'Atlas Traveler')
  const renderedMessage = privacyMode ? PRIVACY_MASK_TEXT : message

  useEffect(() => {
    if (!open || !canvasRef.current || !trip) return
    drawPostcardCanvas(canvasRef.current, {
      side,
      theme,
      title: renderedTitle,
      subtitle: renderedSubtitle,
      cityMark,
      dateMark: extractIsoDate(trip.startedAt),
      message: renderedMessage,
      sender: renderedSender,
      capsuleDate: capsuleEnabled ? capsuleDate : null,
      coverImg: privacyMode ? null : coverImg,
      locale
    })
  }, [
    open,
    trip,
    side,
    theme,
    renderedTitle,
    renderedSubtitle,
    cityMark,
    renderedMessage,
    renderedSender,
    capsuleEnabled,
    capsuleDate,
    coverImg,
    privacyMode,
    locale
  ])

  const handleUploadCover = async (file: File | undefined) => {
    if (!file || !trip || isReadOnly || privacyMode) return
    try {
      const saved = await saveCompressedPhoto(file)
      setCoverPhotoId(saved.id)
      await updateSnapshot((prev) => ({
        ...prev,
        mediaMeta: { ...prev.mediaMeta, [saved.id]: saved.meta },
        trips: prev.trips.map((item) =>
          item.id === trip.id
            ? { ...item, coverPhotoId: saved.id, autoDiscovered: false }
            : item
        )
      }))
      toast(tr(locale, '明信片封面照已保存', 'Postcard cover photo saved'), 'success')
    } catch {
      toast(tr(locale, '封面照片压缩失败', 'Failed to process cover photo'), 'danger')
    }
  }

  const handleSavePostcard = async () => {
    if (!trip || isReadOnly || privacyMode) return
    const ok = await updateSnapshot((prev) => ({
      ...prev,
      trips: prev.trips.map((item) =>
        item.id === trip.id
          ? {
              ...item,
              postcardMessage: message.trim() || undefined,
              postcardCapsuleDate: capsuleEnabled ? capsuleDate : undefined,
              coverPhotoId,
              autoDiscovered: false
            }
          : item
      )
    }))
    if (ok) {
      toast(tr(locale, '明信片与时空胶囊日期已封存', 'Postcard and time-capsule date saved'), 'success')
    }
  }

  const handleExportPng = async (share: boolean) => {
    if (!trip || !canvasRef.current) return
    setExporting(true)
    try {
      // Re-draw freshly to ensure latest masked state is exported
      drawPostcardCanvas(canvasRef.current, {
        side,
        theme,
        title: maskSensitiveText(trip.title, privacyMode),
        subtitle: renderedSubtitle,
        cityMark,
        dateMark: extractIsoDate(trip.startedAt),
        message: maskSensitiveText(message, privacyMode),
        sender: maskSensitiveText(snapshot.profile.displayName, privacyMode) || renderedSender,
        capsuleDate: capsuleEnabled ? capsuleDate : null,
        coverImg: privacyMode ? null : coverImg,
        locale
      })
      const bytes = await canvasToPngBytes(canvasRef.current)
      const stem = safeFileStem(privacyMode ? 'postcard' : trip.title, 'postcard')
      const filename = `atlasseal-${stem}-${side}.png`
      const ok =
        share && bridge.shareBinaryFile
          ? await bridge.shareBinaryFile(filename, bytes, 'image/png', tr(locale, '星篆旅途明信片', 'AtlasSeal Postcard'))
          : await bridge.saveBinaryFile(filename, bytes, 'image/png')
      if (ok) toast(tr(locale, `已导出高清 PNG：${filename}`, `Exported PNG: ${filename}`), 'success')
    } finally {
      setExporting(false)
    }
  }

  if (!trip) return null

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(locale, '旅途明信片工坊', 'Travel Postcard Studio')}
      subtitle={tr(
        locale,
        '生成正反面明信片、城市日戳邮印与「寄给一年后的自己」时空胶囊',
        'Design front & back travel postcards with a procedural city postmark and 1-year time capsule'
      )}
      size="xl"
      closeLabel={tr(locale, '关闭', 'Close')}
      testId="postcard-studio-modal"
    >
      <ThemeScope theme={theme} className="asf-stack">
        <div className="asf-row-between">
          <div className="asf-row">
            <button
              type="button"
              className="asf-chip"
              aria-pressed={side === 'front'}
              onClick={() => setSide('front')}
            >
              {tr(locale, '正面风景封面', 'Front Scenic Cover')}
            </button>
            <button
              type="button"
              className="asf-chip"
              aria-pressed={side === 'back'}
              onClick={() => setSide('back')}
            >
              <Stamp size={16} aria-hidden />
              {tr(locale, '背面手写寄语与邮戳', 'Back Note & City Postmark')}
            </button>
          </div>
          <label
            className="asf-btn"
            style={{
              cursor: isReadOnly || privacyMode ? 'not-allowed' : 'pointer',
              opacity: isReadOnly || privacyMode ? 0.55 : 1
            }}
          >
            <ImagePlus size={18} aria-hidden />
            {tr(locale, '上传封面照', 'Cover Photo')}
            <input
              type="file"
              accept="image/*"
              disabled={isReadOnly || privacyMode}
              style={{ display: 'none' }}
              onChange={(e) => void handleUploadCover(e.target.files?.[0])}
            />
          </label>
        </div>

        <div className="asf-canvas-frame">
          <canvas
            ref={canvasRef}
            width={1600}
            height={1000}
            role="img"
            aria-label={tr(locale, '明信片高清预览', 'Postcard preview')}
          />
        </div>

        <div className="asf-grid asf-grid-2">
          <label className="asf-label">
            <span>
              <Mail size={14} aria-hidden style={{ verticalAlign: '-2px', marginRight: 6 }} />
              {tr(locale, '明信片手写寄语', 'Postcard Message')}
            </span>
            <textarea
              className="asf-textarea"
              value={privacyMode ? PRIVACY_MASK_TEXT : message}
              disabled={privacyMode || isReadOnly}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={tr(locale, '写给此刻，或写给一年后的自己…', 'Write a note for today or for your future self…')}
              data-testid="postcard-message-input"
            />
          </label>

          <div className="asf-stack" style={{ gap: 10 }}>
            <label className="asf-row" style={{ cursor: 'pointer', minHeight: 48 }}>
              <input
                type="checkbox"
                checked={capsuleEnabled}
                onChange={(e) => setCapsuleEnabled(e.target.checked)}
                disabled={isReadOnly}
                style={{ width: 20, height: 20, accentColor: 'var(--asf-accent)' }}
              />
              <CalendarClock size={18} aria-hidden />
              <span style={{ fontWeight: 700, fontSize: 14 }}>
                {tr(locale, '寄给一年后的自己（时空胶囊）', 'Send to Future Self (1 Year Time Capsule)')}
              </span>
            </label>

            {capsuleEnabled ? (
              <label className="asf-label">
                <span>{tr(locale, '胶囊预计开启日期', 'Time Capsule Open Date')}</span>
                <input
                  type="date"
                  className="asf-input"
                  value={capsuleDate}
                  disabled={isReadOnly}
                  onChange={(e) => setCapsuleDate(e.target.value)}
                />
              </label>
            ) : null}

            <div className="asf-row" style={{ marginTop: 'auto' }}>
              <button
                type="button"
                className="asf-btn"
                onClick={() => void handleSavePostcard()}
                disabled={isReadOnly || privacyMode}
                data-testid="postcard-save-btn"
              >
                <Save size={18} aria-hidden />
                {tr(locale, '保存寄语', 'Save Note')}
              </button>
              <button
                type="button"
                className="asf-btn asf-btn-primary"
                onClick={() => void handleExportPng(false)}
                disabled={exporting}
                data-testid="postcard-export-png-btn"
              >
                <Download size={18} aria-hidden />
                {tr(locale, '导出高清 PNG', 'Export High-Res PNG')}
              </button>
              {bridge.shareBinaryFile ? (
                <button
                  type="button"
                  className="asf-btn"
                  onClick={() => void handleExportPng(true)}
                  disabled={exporting}
                >
                  <Share2 size={18} aria-hidden />
                  {tr(locale, '分享', 'Share')}
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </ThemeScope>
    </Modal>
  )
}
