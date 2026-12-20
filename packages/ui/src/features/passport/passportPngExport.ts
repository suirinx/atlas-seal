import {
  PRIVACY_MASK_TEXT,
  containsPrivacyCanary,
  maskSensitiveText,
  type AppLocale,
  type AtlasSealSnapshot,
  type DerivedPassportData
} from '@atlas-seal/core'
import type { PlatformBridge } from '../../platform/PlatformBridge'
import { getCoverPalette } from './PassportBookCover'
import { formatStampDate, tp } from './passportI18n'
import { PAPER, derivePortCode, hashString, seededRandom } from './stampGeometry'

export type PassportChapterId =
  | 'cover'
  | 'bio'
  | 'map'
  | 'entry'
  | 'provinces'
  | 'cities'
  | 'milestones'
  | 'combos'
  | 'custom'

export interface ExportSpreadOptions {
  chapter: PassportChapterId
  snapshot: AtlasSealSnapshot
  derived: DerivedPassportData
  locale: AppLocale
  privacyMode: boolean
  bridge: PlatformBridge
}

function safeCanvasText(text: string | undefined, privacyMode: boolean, alwaysMaskWhenPrivate = true): string {
  if (!text) return ''
  if (!privacyMode) return text
  if (alwaysMaskWhenPrivate || containsPrivacyCanary(text)) return PRIVACY_MASK_TEXT
  return text
}

function drawGuillocheBackground(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, seed: number) {
  ctx.save()
  ctx.fillStyle = PAPER.base
  ctx.fillRect(x, y, w, h)

  // Subtle archival paper grain stripes
  const rnd = seededRandom(seed)
  ctx.strokeStyle = 'rgba(182, 154, 102, 0.24)'
  ctx.lineWidth = 1.1
  for (let l = 0; l < 9; l += 1) {
    const baseY = y + (h / 10) * (l + 1)
    const amp = 10 + rnd() * 14
    const freq = 2 + rnd() * 3
    const phase = rnd() * Math.PI * 2
    ctx.beginPath()
    for (let px = 0; px <= w; px += 8) {
      const t = px / w
      const py = baseY + Math.sin(t * Math.PI * 2 * freq + phase) * amp
      if (px === 0) ctx.moveTo(x + px, py)
      else ctx.lineTo(x + px, py)
    }
    ctx.stroke()
  }

  // Center crease shadow
  const crease = ctx.createLinearGradient(x + w / 2 - 28, 0, x + w / 2 + 28, 0)
  crease.addColorStop(0, 'rgba(60, 42, 16, 0)')
  crease.addColorStop(0.5, 'rgba(60, 42, 16, 0.14)')
  crease.addColorStop(1, 'rgba(60, 42, 16, 0)')
  ctx.fillStyle = crease
  ctx.fillRect(x + w / 2 - 28, y, 56, h)

  // Thin security border
  ctx.strokeStyle = PAPER.line
  ctx.lineWidth = 2
  ctx.strokeRect(x + 22, y + 22, w - 44, h - 44)
  ctx.restore()
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

/**
 * Renders the current passport spread onto an offscreen high-resolution Canvas (1600 x 1040)
 * and saves it as a PNG via `bridge.saveBinaryFile`.
 * Automatically redacts ALL sensitive/free-text fields when `privacyMode === true`.
 */
export async function exportPassportSpreadPng(options: ExportSpreadOptions): Promise<boolean> {
  if (typeof document === 'undefined') return false
  const { chapter, snapshot, derived, locale, privacyMode, bridge } = options
  const W = 1600
  const H = 1040
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return false

  const palette = getCoverPalette(snapshot.passport.coverTheme)

  // Outer leather binding frame
  const bgGrad = ctx.createLinearGradient(0, 0, W, H)
  bgGrad.addColorStop(0, palette.bgStart)
  bgGrad.addColorStop(1, palette.bgEnd)
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, W, H)

  if (chapter === 'cover') {
    // Embossed gold foil cover render
    ctx.strokeStyle = palette.foil
    ctx.lineWidth = 3
    ctx.setLineDash([12, 8])
    drawRoundedRect(ctx, 180, 64, W - 360, H - 128, 28)
    ctx.stroke()
    ctx.setLineDash([])

    ctx.fillStyle = palette.foil
    ctx.textAlign = 'center'
    ctx.font = '700 28px Georgia, "Noto Serif SC", serif'
    ctx.fillText(tp(locale, 'cover.republic').toUpperCase(), W / 2, 160)

    // Astrolabe emblem
    const cx = W / 2
    const cy = 470
    ctx.strokeStyle = palette.foil
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(cx, cy, 160, 0, Math.PI * 2)
    ctx.stroke()
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.arc(cx, cy, 110, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(cx, cy - 150)
    ctx.lineTo(cx, cy + 150)
    ctx.moveTo(cx - 150, cy)
    ctx.lineTo(cx + 150, cy)
    ctx.stroke()

    ctx.fillStyle = palette.bgEnd
    ctx.fillRect(cx - 42, cy - 42, 84, 84)
    ctx.strokeRect(cx - 42, cy - 42, 84, 84)
    ctx.fillStyle = palette.foil
    ctx.font = '800 54px "Noto Serif SC", Georgia, serif'
    ctx.fillText('篆', cx, cy + 20)

    ctx.font = '800 56px Georgia, "Noto Serif SC", serif'
    ctx.fillText(tp(locale, 'cover.passport'), cx, 745)

    const safeHolder = maskSensitiveText(snapshot.profile.displayName, privacyMode) || 'ATLAS TRAVELER'
    ctx.font = '600 30px system-ui, sans-serif'
    ctx.fillText(safeHolder, cx, 815)

    ctx.font = '600 22px monospace'
    ctx.fillText(`${tp(locale, 'bio.stamps')}: ${derived.totalUnlockedStamps}`, cx, 868)
  } else {
    // Open paper spread
    const padX = 56
    const padY = 52
    const pw = W - padX * 2
    const ph = H - padY * 2
    drawGuillocheBackground(ctx, padX, padY, pw, ph, hashString(chapter))

    // Spread header
    ctx.fillStyle = PAPER.ink
    ctx.textAlign = 'left'
    ctx.font = '800 34px Georgia, "Noto Serif SC", serif'
    ctx.fillText(tp(locale, `chapter.${chapter}` as const), padX + 54, padY + 86)

    ctx.fillStyle = PAPER.inkSoft
    ctx.textAlign = 'right'
    ctx.font = '700 20px monospace'
    ctx.fillText(
      `ATLASSEAL · ${derived.totalUnlockedStamps} STAMPS`,
      padX + pw - 54,
      padY + 84
    )

    ctx.strokeStyle = PAPER.line
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(padX + 54, padY + 110)
    ctx.lineTo(padX + pw - 54, padY + 110)
    ctx.stroke()

    const bodyX = padX + 58
    const bodyY = padY + 148
    const bodyW = pw - 116
    const bodyH = ph - 220

    if (chapter === 'bio') {
      const archiveNoRaw =
        snapshot.profile.passportArchiveNo?.trim() ||
        `AS-${snapshot.profile.createdAt.slice(0, 4)}01`
      const expiryDisplay = snapshot.profile.passportExpiryDate
        ? formatStampDate(snapshot.profile.passportExpiryDate, locale)
        : '—'
      const rows: Array<[string, string]> = [
        [tp(locale, 'bio.holder'), safeCanvasText(snapshot.profile.displayName, privacyMode)],
        [tp(locale, 'bio.passportNo'), safeCanvasText(archiveNoRaw, privacyMode)],
        [tp(locale, 'bio.home'), safeCanvasText(snapshot.profile.homeCity, privacyMode)],
        [tp(locale, 'bio.issued'), formatStampDate(snapshot.profile.createdAt.slice(0, 10), locale)],
        [tp(locale, 'bio.expiry'), expiryDisplay],
        [tp(locale, 'bio.motto'), safeCanvasText(snapshot.profile.motto, privacyMode)],
        [tp(locale, 'bio.countries'), String(derived.countryStamps.length)],
        [tp(locale, 'bio.provinces'), `${derived.litProvinceCount} / 34`],
        [tp(locale, 'bio.cities'), String(derived.cityStamps.length)]
      ]
      rows.forEach(([k, v], idx) => {
        const col = idx < 5 ? 0 : 1
        const row = idx < 5 ? idx : idx - 5
        const rx = bodyX + col * (bodyW / 2 + 24)
        const ry = bodyY + 34 + row * 108
        ctx.fillStyle = PAPER.inkSoft
        ctx.textAlign = 'left'
        ctx.font = '700 18px system-ui, sans-serif'
        ctx.fillText(k.toUpperCase(), rx, ry)
        ctx.fillStyle = PAPER.ink
        ctx.font = '700 28px Georgia, "Noto Serif SC", serif'
        ctx.fillText(v || '—', rx, ry + 40)
      })
    } else if (chapter === 'provinces') {
      // Geographic 7x8 cinnabar seal matrix
      const cols = 8
      const rows = 7
      const cellW = Math.min(130, bodyW / cols)
      const cellH = Math.min(96, bodyH / rows)
      const startX = bodyX + (bodyW - cellW * cols) / 2
      const startY = bodyY + (bodyH - cellH * rows) / 2

      for (const seal of derived.provinceSeals) {
        const sx = startX + seal.gridCol * cellW + cellW / 2
        const sy = startY + seal.gridRow * cellH + cellH / 2
        const box = 66
        ctx.save()
        ctx.translate(sx, sy)
        if (seal.lit) {
          ctx.fillStyle = PAPER.cinnabar
          drawRoundedRect(ctx, -box / 2, -box / 2, box, box, 8)
          ctx.fill()
          ctx.strokeStyle = PAPER.base
          ctx.lineWidth = 2
          ctx.strokeRect(-box / 2 + 6, -box / 2 + 6, box - 12, box - 12)
          ctx.fillStyle = PAPER.base
        } else {
          ctx.strokeStyle = '#C9B998'
          ctx.lineWidth = 2.2
          drawRoundedRect(ctx, -box / 2, -box / 2, box, box, 8)
          ctx.stroke()
          ctx.fillStyle = '#C9B998'
        }
        ctx.textAlign = 'center'
        ctx.font = '800 34px "Noto Serif SC", Georgia, serif'
        ctx.fillText(seal.sealChar, 0, 12)
        ctx.restore()
      }
    } else if (chapter === 'entry') {
      const items = derived.countryStamps.slice(0, 12)
      items.forEach((st, idx) => {
        const col = idx % 4
        const row = Math.floor(idx / 4)
        const sx = bodyX + col * (bodyW / 4) + 18
        const sy = bodyY + row * 210 + 18
        const sw = bodyW / 4 - 36
        const sh = 166
        ctx.save()
        ctx.translate(sx + sw / 2, sy + sh / 2)
        ctx.rotate((((hashString(st.id) % 11) - 5) * Math.PI) / 180)
        ctx.strokeStyle = st.colorHex
        ctx.lineWidth = 4
        drawRoundedRect(ctx, -sw / 2, -sh / 2, sw, sh, 12)
        ctx.stroke()
        ctx.lineWidth = 1.5
        ctx.strokeRect(-sw / 2 + 8, -sh / 2 + 8, sw - 16, sh - 16)
        ctx.fillStyle = st.colorHex
        ctx.textAlign = 'center'
        ctx.font = '800 20px Georgia, "Noto Serif SC", serif'
        ctx.fillText(st.nativeStampName.slice(0, 16), 0, -28)
        ctx.font = '800 22px monospace'
        ctx.fillText(formatStampDate(st.firstVisitedAt, locale), 0, 10)
        ctx.font = '700 15px monospace'
        const port = derivePortCode(st.portOfEntry, st.countryCode, privacyMode)
        ctx.fillText(`${port} · ${tp(locale, 'entry.stay', { n: st.totalStayDays })}`, 0, 48)
        ctx.restore()
      })
    } else if (chapter === 'cities') {
      const items = derived.cityStamps.slice(0, 12)
      items.forEach((city, idx) => {
        const col = idx % 4
        const row = Math.floor(idx / 4)
        const cx = bodyX + col * (bodyW / 4) + bodyW / 8
        const cy = bodyY + row * 215 + 104
        const r = 82
        ctx.save()
        ctx.strokeStyle = '#2B5B84'
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(cx, cy, r, 0, Math.PI * 2)
        ctx.stroke()
        ctx.lineWidth = 1.2
        ctx.beginPath()
        ctx.arc(cx, cy, r - 10, 0, Math.PI * 2)
        ctx.stroke()
        ctx.fillStyle = '#2B5B84'
        ctx.textAlign = 'center'
        ctx.font = '800 20px Georgia, "Noto Serif SC", serif'
        ctx.fillText((locale === 'zh-CN' ? city.nameZh : city.nameEn).slice(0, 12), cx, cy - 12)
        ctx.font = '700 15px monospace'
        ctx.fillText(formatStampDate(city.firstVisitedAt, locale), cx, cy + 20)
        ctx.restore()
      })
    } else if (chapter === 'milestones') {
      derived.specialMilestones.slice(0, 9).forEach((m, idx) => {
        const col = idx % 3
        const row = Math.floor(idx / 3)
        const sx = bodyX + col * (bodyW / 3) + 16
        const sy = bodyY + row * 210 + 14
        const sw = bodyW / 3 - 32
        const sh = 176
        const color = m.unlocked ? '#8A5F18' : '#C3B494'
        ctx.strokeStyle = color
        ctx.lineWidth = 3
        drawRoundedRect(ctx, sx, sy, sw, sh, 10)
        ctx.stroke()
        ctx.fillStyle = color
        ctx.textAlign = 'center'
        ctx.font = '800 22px Georgia, "Noto Serif SC", serif'
        ctx.fillText(locale === 'zh-CN' ? m.titleZh : m.titleEn, sx + sw / 2, sy + 52)
        ctx.font = '800 24px monospace'
        ctx.fillText(m.unlocked ? m.valueLabel : tp(locale, 'mile.locked'), sx + sw / 2, sy + 98)
        ctx.font = '600 16px system-ui, sans-serif'
        const loc = privacyMode && m.locationLabel !== '--' ? PRIVACY_MASK_TEXT : m.locationLabel
        ctx.fillText(loc.slice(0, 20), sx + sw / 2, sy + 136)
      })
    } else if (chapter === 'combos') {
      derived.comboProgress.slice(0, 9).forEach((c, idx) => {
        const col = idx % 3
        const row = Math.floor(idx / 3)
        const sx = bodyX + col * (bodyW / 3) + 16
        const sy = bodyY + row * 210 + 14
        const sw = bodyW / 3 - 32
        const sh = 176
        const color = c.unlocked ? c.set.accentColor : '#B4A484'
        ctx.strokeStyle = color
        ctx.lineWidth = 3
        drawRoundedRect(ctx, sx, sy, sw, sh, 10)
        ctx.stroke()
        ctx.fillStyle = color
        ctx.textAlign = 'center'
        ctx.font = '800 22px Georgia, "Noto Serif SC", serif'
        ctx.fillText(locale === 'zh-CN' ? c.set.nameZh : c.set.nameEn, sx + sw / 2, sy + 58)
        ctx.font = '700 17px monospace'
        ctx.fillText(`${c.progressCount} / ${c.totalRequired}`, sx + sw / 2, sy + 106)
        ctx.font = '600 15px system-ui, sans-serif'
        ctx.fillText(tp(locale, `combo.style.${c.set.style}` as const), sx + sw / 2, sy + 142)
      })
    } else if (chapter === 'custom') {
      derived.customStamps.slice(0, 9).forEach((st, idx) => {
        const col = idx % 3
        const row = Math.floor(idx / 3)
        const sx = bodyX + col * (bodyW / 3) + 18
        const sy = bodyY + row * 210 + 18
        const sw = bodyW / 3 - 36
        const sh = 172
        ctx.strokeStyle = st.colorHex || PAPER.cinnabar
        ctx.lineWidth = 3.2
        drawRoundedRect(ctx, sx, sy, sw, sh, 12)
        ctx.stroke()
        ctx.fillStyle = st.colorHex || PAPER.cinnabar
        ctx.textAlign = 'center'
        ctx.font = '800 22px Georgia, "Noto Serif SC", serif'
        ctx.fillText(safeCanvasText(st.title, privacyMode).slice(0, 18), sx + sw / 2, sy + 64)
        if (st.subtitle) {
          ctx.font = '600 16px system-ui, sans-serif'
          ctx.fillText(safeCanvasText(st.subtitle, privacyMode).slice(0, 22), sx + sw / 2, sy + 100)
        }
        ctx.font = '700 16px monospace'
        ctx.fillText(formatStampDate(st.date, locale), sx + sw / 2, sy + 138)
      })
    } else {
      // 'map' chapter summary export
      const visitedCountryCount = new Set(
        snapshot.visits.map((v) => v.countryCode?.toUpperCase()).filter(Boolean)
      ).size
      ctx.fillStyle = PAPER.ink
      ctx.textAlign = 'center'
      ctx.font = '800 32px Georgia, "Noto Serif SC", serif'
      ctx.fillText(
        tp(locale, 'map.visited', { n: visitedCountryCount }),
        bodyX + bodyW / 2,
        bodyY + 120
      )
      ctx.fillStyle = PAPER.inkSoft
      ctx.font = '600 22px monospace'
      const visitedCodes = Array.from(
        new Set(snapshot.visits.map((v) => v.countryCode?.toUpperCase()).filter(Boolean))
      ).join(' · ')
      ctx.fillText(
        visitedCodes.slice(0, 86) || '—',
        bodyX + bodyW / 2,
        bodyY + 190
      )
    }

    // Footer watermark & privacy indicator
    ctx.fillStyle = PAPER.inkSoft
    ctx.textAlign = 'center'
    ctx.font = '700 15px monospace'
    ctx.fillText(
      privacyMode
        ? 'ATLASSEAL PERSONAL ARCHIVE · PRIVACY MODE REDACTED'
        : 'ATLASSEAL PERSONAL PASSPORT ARCHIVE',
      W / 2,
      padY + ph - 32
    )
  }

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/png')
  })
  if (!blob) return false
  const bytes = new Uint8Array(await blob.arrayBuffer())
  const stampDate = new Date().toISOString().slice(0, 10)
  const filename = `atlasseal-passport-${chapter}-${stampDate}.png`
  return bridge.saveBinaryFile(filename, bytes, 'image/png')
}
