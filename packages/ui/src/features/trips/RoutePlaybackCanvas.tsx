import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, RotateCcw } from 'lucide-react'
import type { AppLocale } from '@atlas-seal/core'
import { tr } from '../sync/kit'

export interface RouteStop {
  id: string
  lat: number
  lng: number
  label: string
  date: string
}

export interface RoutePlaybackCanvasProps {
  path: Array<{ lat: number; lng: number }>
  stops: RouteStop[]
  theme: string
  locale: AppLocale
  /** Total playback duration in ms at 1x. */
  durationMs?: number
  /** Optional visit/stop ID to highlight and seek to. */
  focusStopId?: string | null
  /** Incrementing nonce to re-seek when clicking Locate repeatedly. */
  focusNonce?: number
}

const PALETTES = {
  nocturne: { bg: '#0b1020', grid: 'rgba(229,185,92,0.08)', route: '#e5b95c', routeGlow: 'rgba(229,185,92,0.45)', ghost: 'rgba(243,239,230,0.14)', stop: '#5fd3e0', label: '#f3efe6', labelBg: 'rgba(11,16,32,0.78)' },
  parchment: { bg: '#f3ead8', grid: 'rgba(122,84,20,0.1)', route: '#9a3b22', routeGlow: 'rgba(184,51,34,0.25)', ghost: 'rgba(30,36,48,0.14)', stop: '#0e6470', label: '#1e2430', labelBg: 'rgba(255,253,247,0.88)' }
} as const

interface Projected {
  x: number
  y: number
}

function projectAll(path: RoutePlaybackCanvasProps['path'], stops: RouteStop[], w: number, h: number, pad: number) {
  const all = [...path, ...stops]
  if (all.length === 0) return { pathPts: [] as Projected[], stopPts: [] as Projected[] }
  const meanLat = all.reduce((s, p) => s + p.lat, 0) / all.length
  const k = Math.cos((meanLat * Math.PI) / 180) || 1
  const xs = all.map((p) => p.lng * k)
  const ys = all.map((p) => -p.lat)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const spanX = Math.max(maxX - minX, 0.02)
  const spanY = Math.max(maxY - minY, 0.02)
  const scale = Math.min((w - pad * 2) / spanX, (h - pad * 2) / spanY)
  const offX = (w - spanX * scale) / 2
  const offY = (h - spanY * scale) / 2
  const proj = (p: { lat: number; lng: number }) => ({
    x: offX + (p.lng * k - minX) * scale,
    y: offY + (-p.lat - minY) * scale
  })
  return { pathPts: path.map(proj), stopPts: stops.map(proj) }
}

/**
 * Animated canvas route playback: route segments are drawn stroke-by-stroke and visit stops
 * appear sequentially as the playhead passes them. Supports Play / Pause / Scrub / Restart.
 */
export function RoutePlaybackCanvas({
  path,
  stops,
  theme,
  locale,
  durationMs = 9000,
  focusStopId = null,
  focusNonce = 0
}: RoutePlaybackCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [progress, setProgress] = useState(0)
  const [playing, setPlaying] = useState(false)
  const rafRef = useRef<number | null>(null)
  const lastRef = useRef<number | null>(null)
  const palette = theme === 'parchment' ? PALETTES.parchment : PALETTES.nocturne
  const W = 960
  const H = 540

  const geometry = useMemo(() => {
    const { pathPts, stopPts } = projectAll(path, stops, W, H, 56)
    const cum: number[] = [0]
    for (let i = 1; i < pathPts.length; i += 1) {
      cum.push(cum[i - 1] + Math.hypot(pathPts[i].x - pathPts[i - 1].x, pathPts[i].y - pathPts[i - 1].y))
    }
    const total = cum[cum.length - 1] || 1
    // Fraction along path where each stop is reached (nearest path vertex).
    const stopFractions = stopPts.map((sp) => {
      let best = 0
      let bestD = Number.POSITIVE_INFINITY
      for (let i = 0; i < pathPts.length; i += 1) {
        const d = Math.hypot(pathPts[i].x - sp.x, pathPts[i].y - sp.y)
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
      return pathPts.length > 1 ? cum[best] / total : 0
    })
    return { pathPts, stopPts, cum, total, stopFractions }
  }, [path, stops])

  const draw = useCallback(
    (p: number) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.clearRect(0, 0, W, H)
      ctx.fillStyle = palette.bg
      ctx.fillRect(0, 0, W, H)
      ctx.strokeStyle = palette.grid
      ctx.lineWidth = 1
      for (let x = 0; x <= W; x += 48) {
        ctx.beginPath()
        ctx.moveTo(x, 0)
        ctx.lineTo(x, H)
        ctx.stroke()
      }
      for (let y = 0; y <= H; y += 48) {
        ctx.beginPath()
        ctx.moveTo(0, y)
        ctx.lineTo(W, y)
        ctx.stroke()
      }
      const { pathPts, cum, total, stopPts, stopFractions } = geometry
      if (pathPts.length > 1) {
        ctx.setLineDash([6, 8])
        ctx.strokeStyle = palette.ghost
        ctx.lineWidth = 2
        ctx.beginPath()
        pathPts.forEach((pt, i) => (i === 0 ? ctx.moveTo(pt.x, pt.y) : ctx.lineTo(pt.x, pt.y)))
        ctx.stroke()
        ctx.setLineDash([])

        const target = p * total
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.shadowColor = palette.routeGlow
        ctx.shadowBlur = 14
        ctx.strokeStyle = palette.route
        ctx.lineWidth = 4
        ctx.beginPath()
        ctx.moveTo(pathPts[0].x, pathPts[0].y)
        let head = pathPts[0]
        for (let i = 1; i < pathPts.length; i += 1) {
          if (cum[i] <= target) {
            ctx.lineTo(pathPts[i].x, pathPts[i].y)
            head = pathPts[i]
          } else {
            const segLen = cum[i] - cum[i - 1] || 1
            const t = Math.max(0, (target - cum[i - 1]) / segLen)
            head = {
              x: pathPts[i - 1].x + (pathPts[i].x - pathPts[i - 1].x) * t,
              y: pathPts[i - 1].y + (pathPts[i].y - pathPts[i - 1].y) * t
            }
            ctx.lineTo(head.x, head.y)
            break
          }
        }
        ctx.stroke()
        ctx.shadowBlur = 0
        if (p > 0 && p < 1) {
          ctx.fillStyle = palette.route
          ctx.beginPath()
          ctx.arc(head.x, head.y, 7, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      ctx.font = '600 15px system-ui, -apple-system, "Segoe UI", "Noto Sans SC", sans-serif'
      stopPts.forEach((sp, idx) => {
        const stop = stops[idx]
        const isFocused = Boolean(focusStopId && stop.id === focusStopId)
        const reached = stopFractions[idx] <= p + 1e-6 || pathPts.length <= 1 || isFocused
        if (!reached) return
        // Stop 1 (and focused stops) always render at full 1.0 opacity for crisp legibility even when idle (p = 0)
        const local =
          idx === 0 || stopFractions[idx] <= 0.001 || isFocused
            ? 1
            : Math.min(1, 0.9 + Math.max(0, (p - stopFractions[idx]) * 10) * 0.1)
        ctx.globalAlpha = local
        if (isFocused) {
          ctx.strokeStyle = palette.route
          ctx.lineWidth = 3
          ctx.beginPath()
          ctx.arc(sp.x, sp.y, 13, 0, Math.PI * 2)
          ctx.stroke()
        }
        ctx.fillStyle = isFocused ? palette.route : palette.stop
        ctx.beginPath()
        ctx.arc(sp.x, sp.y, isFocused ? 8 : 6.5, 0, Math.PI * 2)
        ctx.fill()
        ctx.strokeStyle = palette.bg
        ctx.lineWidth = 2
        ctx.stroke()
        const label = `${idx + 1}. ${stop.label}`
        const tw = ctx.measureText(label).width
        const lx = Math.min(Math.max(sp.x + 12, 4), W - tw - 16)
        const ly = Math.max(sp.y - 26, 4)
        ctx.fillStyle = palette.labelBg
        ctx.fillRect(lx, ly, tw + 12, 22)
        ctx.fillStyle = palette.label
        ctx.fillText(label, lx + 6, ly + 16)
        ctx.globalAlpha = 1
      })
    },
    [geometry, palette, stops, focusStopId]
  )

  useEffect(() => {
    if (!focusStopId) return
    const idx = stops.findIndex((s) => s.id === focusStopId)
    if (idx < 0) return
    setPlaying(false)
    setProgress(geometry.stopFractions[idx] ?? 0)
  }, [focusStopId, focusNonce, stops, geometry.stopFractions])

  useEffect(() => {
    draw(progress)
  }, [draw, progress])

  useEffect(() => {
    if (!playing) {
      lastRef.current = null
      return
    }
    const step = (now: number) => {
      const last = lastRef.current ?? now
      lastRef.current = now
      setProgress((prev) => {
        const next = Math.min(1, prev + (now - last) / durationMs)
        if (next >= 1) setPlaying(false)
        return next
      })
      rafRef.current = requestAnimationFrame(step)
    }
    rafRef.current = requestAnimationFrame(step)
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    }
  }, [playing, durationMs])

  const reachedCount = geometry.stopFractions.filter((f) => f <= progress + 1e-6).length
  const empty = path.length < 2 && stops.length < 2

  return (
    <div className="asf-stack" data-testid="route-playback">
      <div className="asf-canvas-frame">
        <canvas
          ref={canvasRef}
          width={W}
          height={H}
          role="img"
          aria-label={tr(locale, `路线回放，已到达 ${reachedCount}/${stops.length} 站`, `Route playback, ${reachedCount}/${stops.length} stops reached`)}
        />
      </div>
      {empty ? (
        <p className="asf-small asf-muted">{tr(locale, '至少需要两个到访点或一段轨迹才能回放路线。', 'At least two visits or one track are needed to play back a route.')}</p>
      ) : null}
      <div className="asf-row">
        <button
          type="button"
          className="asf-btn asf-btn-primary"
          onClick={() => {
            if (progress >= 1) setProgress(0)
            setPlaying((v) => !v)
          }}
          disabled={empty}
          data-testid="route-play-toggle"
        >
          {playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
          {playing ? tr(locale, '暂停', 'Pause') : tr(locale, '播放', 'Play')}
        </button>
        <button
          type="button"
          className="asf-icon-btn"
          onClick={() => {
            setPlaying(false)
            setProgress(0)
          }}
          aria-label={tr(locale, '从头开始', 'Restart')}
          disabled={empty}
        >
          <RotateCcw size={18} aria-hidden />
        </button>
        <label className="asf-label" style={{ flex: 1, minWidth: 160 }}>
          <span className="asf-sr-only">{tr(locale, '播放进度', 'Playback progress')}</span>
          <input
            className="asf-range"
            type="range"
            min={0}
            max={1000}
            value={Math.round(progress * 1000)}
            onChange={(e) => {
              setPlaying(false)
              setProgress(Number(e.target.value) / 1000)
            }}
            disabled={empty}
          />
        </label>
        <span className="asf-badge asf-badge-accent">
          {reachedCount}/{stops.length}
        </span>
      </div>
    </div>
  )
}
