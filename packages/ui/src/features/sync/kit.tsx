import { useEffect, useRef, type ReactNode } from 'react'
import QRCode from 'qrcode'
import type { AppLocale } from '@atlas-seal/core'
import './kit.css'

/** Inline bilingual helper: returns the zh-CN or en-US string for the active locale. */
export function tr(locale: AppLocale, zh: string, en: string): string {
  return locale === 'zh-CN' ? zh : en
}

export function formatDate(locale: AppLocale, iso: string | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00Z` : iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleDateString(locale, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function formatDateTime(locale: AppLocale, iso: string | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(locale, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function formatNumber(locale: AppLocale, n: number, digits = 0): string {
  return n.toLocaleString(locale, { maximumFractionDigits: digits, minimumFractionDigits: 0 })
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

export function FeatureRoot({
  theme,
  children,
  testId,
  labelledBy
}: {
  theme: string
  children: ReactNode
  testId?: string
  labelledBy?: string
}) {
  return (
    <section className="asf-root asf-view" data-as-theme={theme} data-testid={testId} aria-labelledby={labelledBy}>
      {children}
    </section>
  )
}

/** Scope wrapper for modal bodies so palette vars apply inside portals. */
export function ThemeScope({ theme, children, className }: { theme: string; children: ReactNode; className?: string }) {
  return (
    <div className={`asf-root ${className ?? ''}`} data-as-theme={theme}>
      {children}
    </div>
  )
}

export function StatTile({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div className="asf-stat">
      <span className="asf-stat-value">{value}</span>
      <span className="asf-stat-label">{label}</span>
    </div>
  )
}

export function ProgressBar({ percent, label }: { percent: number; label: string }) {
  const clamped = Math.max(0, Math.min(100, percent))
  return (
    <div
      className="asf-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped)}
    >
      <span style={{ width: `${clamped}%` }} />
    </div>
  )
}

/** Renders text as a crisp QR code into a canvas (fully offline). */
export function QrCanvas({ text, size = 300, label }: { text: string; size?: number; label: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !text) return
    QRCode.toCanvas(canvas, text, {
      width: size,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0b1020', light: '#ffffff' }
    }).catch(() => undefined)
  }, [text, size])
  return <canvas ref={ref} className="asf-qr-canvas" role="img" aria-label={label} width={size} height={size} />
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err)
}
