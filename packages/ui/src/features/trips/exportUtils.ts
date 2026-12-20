import type { AtlasSealSnapshot, Trip } from '@atlas-seal/core'
import { PRIVACY_MASK_TEXT, maskSensitiveText } from '@atlas-seal/core'

/** Converts a canvas into PNG bytes (works in Electron, Capacitor WebView, and modern browsers). */
export async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob: Blob | null = await new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'))
  if (blob) return new Uint8Array(await blob.arrayBuffer())
  const dataUrl = canvas.toDataURL('image/png')
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1)
  const bin = atob(base64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i)
  return out
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function toIsoTime(value: string): string {
  const d = new Date(value.length <= 10 ? `${value}T12:00:00Z` : value)
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString()
}

/**
 * Builds a GPX 1.1 document for a trip (tracks + visit waypoints).
 * When `privacyMode === true`, every user-authored name / note / place label is masked and
 * coordinates are coarsened to 2 decimals (~1 km), so the export never leaks private text.
 */
export function buildTripGpx(snapshot: AtlasSealSnapshot, trip: Trip, privacyMode: boolean): string {
  const round = (n: number) => (privacyMode ? n.toFixed(2) : n.toFixed(6))
  const title = maskSensitiveText(trip.title, privacyMode) || PRIVACY_MASK_TEXT
  const lines: string[] = []
  lines.push('<?xml version="1.0" encoding="UTF-8"?>')
  lines.push(
    '<gpx version="1.1" creator="AtlasSeal" xmlns="http://www.topografix.com/GPX/1/1">'
  )
  lines.push(`  <metadata><name>${escapeXml(title)}</name><time>${toIsoTime(trip.startedAt)}</time></metadata>`)

  const visits = snapshot.visits
    .filter((v) => trip.visitIds.includes(v.id) || v.tripId === trip.id)
    .sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt))
  for (const v of visits) {
    const name = privacyMode ? PRIVACY_MASK_TEXT : v.placeName || v.cityName
    lines.push(`  <wpt lat="${round(v.lat)}" lon="${round(v.lng)}">`)
    lines.push(`    <time>${toIsoTime(v.arrivedAt)}</time>`)
    lines.push(`    <name>${escapeXml(name)}</name>`)
    if (v.notes && !privacyMode) lines.push(`    <desc>${escapeXml(v.notes)}</desc>`)
    lines.push('  </wpt>')
  }

  const tracks = snapshot.tracks.filter((t) => trip.trackIds.includes(t.id) || t.tripId === trip.id)
  for (const tr of tracks) {
    lines.push('  <trk>')
    lines.push(`    <name>${escapeXml(privacyMode ? PRIVACY_MASK_TEXT : tr.name)}</name>`)
    lines.push('    <trkseg>')
    for (const p of tr.points) {
      const ele = p.altitudeM !== undefined ? `<ele>${p.altitudeM.toFixed(1)}</ele>` : ''
      const time = p.timestamp ? `<time>${toIsoTime(p.timestamp)}</time>` : ''
      lines.push(`      <trkpt lat="${round(p.lat)}" lon="${round(p.lng)}">${ele}${time}</trkpt>`)
    }
    lines.push('    </trkseg>')
    lines.push('  </trk>')
  }
  if (tracks.length === 0 && visits.length > 1) {
    lines.push('  <trk>')
    lines.push(`    <name>${escapeXml(title)}</name>`)
    lines.push('    <trkseg>')
    for (const v of visits) {
      lines.push(`      <trkpt lat="${round(v.lat)}" lon="${round(v.lng)}"><time>${toIsoTime(v.arrivedAt)}</time></trkpt>`)
    }
    lines.push('    </trkseg>')
    lines.push('  </trk>')
  }
  lines.push('</gpx>')
  return lines.join('\n')
}

export function safeFileStem(value: string, fallback: string): string {
  const stem = value
    .replace(/[\\/:*?"<>|\u2022]+/g, '')
    .replace(/\s+/g, '-')
    .slice(0, 48)
    .trim()
  return stem.length > 0 ? stem : fallback
}

export function todayStamp(date = new Date()): string {
  return date.toISOString().slice(0, 10)
}
