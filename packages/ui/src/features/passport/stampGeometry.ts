import type { StampShape } from '@atlas-seal/core'

/** Deterministic 32-bit string hash (FNV-1a). */
export function hashString(input: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

/** Seeded PRNG (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Slight deterministic rotation so stamps feel hand-struck. */
export function stampTilt(id: string, maxDeg = 7): number {
  const r = seededRandom(hashString(id))()
  return Number(((r * 2 - 1) * maxDeg).toFixed(2))
}

/** Normalizes shape aliases from other naming schemes. */
export function normalizeShape(shape: string): StampShape {
  switch (shape) {
    case 'octagon':
      return 'octagonal'
    case 'circle':
      return 'round'
    case 'rect':
    case 'round':
    case 'oval':
    case 'octagonal':
    case 'shield':
    case 'diamond':
      return shape
    default:
      return 'rect'
  }
}

/**
 * Returns an SVG path outlining a stamp shape centered in a `w x h` box, inset by `inset` px.
 */
export function shapePath(shape: StampShape, w: number, h: number, inset = 0): string {
  const x0 = inset
  const y0 = inset
  const x1 = w - inset
  const y1 = h - inset
  const cx = w / 2
  const cy = h / 2
  const rx = (x1 - x0) / 2
  const ry = (y1 - y0) / 2
  switch (shape) {
    case 'round': {
      const r = Math.min(rx, ry)
      return `M ${cx - r} ${cy} a ${r} ${r} 0 1 0 ${r * 2} 0 a ${r} ${r} 0 1 0 ${-r * 2} 0 Z`
    }
    case 'oval':
      return `M ${cx - rx} ${cy} a ${rx} ${ry} 0 1 0 ${rx * 2} 0 a ${rx} ${ry} 0 1 0 ${-rx * 2} 0 Z`
    case 'octagonal': {
      const c = Math.min(rx, ry) * 0.58
      return `M ${x0 + c} ${y0} L ${x1 - c} ${y0} L ${x1} ${y0 + c} L ${x1} ${y1 - c} L ${x1 - c} ${y1} L ${x0 + c} ${y1} L ${x0} ${y1 - c} L ${x0} ${y0 + c} Z`
    }
    case 'shield': {
      const shoulder = (y1 - y0) * 0.12
      return `M ${x0} ${y0 + shoulder} Q ${cx} ${y0 - shoulder * 0.6} ${x1} ${y0 + shoulder} L ${x1} ${cy} Q ${x1} ${y1 - (y1 - y0) * 0.12} ${cx} ${y1} Q ${x0} ${y1 - (y1 - y0) * 0.12} ${x0} ${cy} Z`
    }
    case 'diamond':
      return `M ${cx} ${y0} L ${x1} ${cy} L ${cx} ${y1} L ${x0} ${cy} Z`
    case 'rect':
    default: {
      const r = Math.min(rx, ry) * 0.12
      return `M ${x0 + r} ${y0} L ${x1 - r} ${y0} Q ${x1} ${y0} ${x1} ${y0 + r} L ${x1} ${y1 - r} Q ${x1} ${y1} ${x1 - r} ${y1} L ${x0 + r} ${y1} Q ${x0} ${y1} ${x0} ${y1 - r} L ${x0} ${y0 + r} Q ${x0} ${y0} ${x0 + r} ${y0} Z`
    }
  }
}

/** Builds a perforated/serrated circle (postage-like) path. */
export function serratedCircle(cx: number, cy: number, r: number, teeth: number, depth: number): string {
  const pts: string[] = []
  const steps = teeth * 2
  for (let i = 0; i <= steps; i += 1) {
    const a = (i / steps) * Math.PI * 2
    const rr = i % 2 === 0 ? r : r - depth
    pts.push(`${(cx + Math.cos(a) * rr).toFixed(2)} ${(cy + Math.sin(a) * rr).toFixed(2)}`)
  }
  return `M ${pts.join(' L ')} Z`
}

/** Arc path for curved text (top arc runs left->right clockwise; bottom arc counter-clockwise). */
export function arcPath(cx: number, cy: number, r: number, position: 'top' | 'bottom'): string {
  if (position === 'top') return `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`
  return `M ${cx - r} ${cy} A ${r} ${r} 0 0 0 ${cx + r} ${cy}`
}

/** Generates the passport guilloché security line pattern as SVG paths in a w x h box. */
export function guillochePaths(w: number, h: number, seed = 7, lines = 9): string[] {
  const rnd = seededRandom(seed)
  const out: string[] = []
  for (let l = 0; l < lines; l += 1) {
    const baseY = (h / (lines + 1)) * (l + 1)
    const amp = 6 + rnd() * 10
    const freq = 2 + rnd() * 3
    const phase = rnd() * Math.PI * 2
    const amp2 = 2 + rnd() * 4
    const freq2 = 9 + rnd() * 6
    const parts: string[] = []
    const step = Math.max(4, w / 120)
    for (let x = 0; x <= w; x += step) {
      const t = x / w
      const y =
        baseY +
        Math.sin(t * Math.PI * 2 * freq + phase) * amp +
        Math.sin(t * Math.PI * 2 * freq2 + phase * 1.7) * amp2
      parts.push(`${x.toFixed(1)} ${y.toFixed(1)}`)
    }
    out.push(`M ${parts.join(' L ')}`)
  }
  return out
}

/** Rosette guilloché (spirograph) path. */
export function rosettePath(cx: number, cy: number, R: number, r: number, d: number, turns = 12): string {
  const pts: string[] = []
  const total = Math.PI * 2 * turns
  const steps = 720
  for (let i = 0; i <= steps; i += 1) {
    const t = (i / steps) * total
    const x = cx + (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t)
    const y = cy + (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t)
    pts.push(`${x.toFixed(2)} ${y.toFixed(2)}`)
  }
  return `M ${pts.join(' L ')}`
}

/** Derives a 3-letter port code from a free-text port label (privacy-aware). */
export function derivePortCode(label: string | undefined, fallback: string, privacyMode: boolean): string {
  if (privacyMode) return '•••'
  const letters = (label ?? '').normalize('NFKD').replace(/[^A-Za-z]/g, '').toUpperCase()
  if (letters.length >= 3) return letters.slice(0, 3)
  return (fallback + 'XXX').slice(0, 3).toUpperCase()
}

/** Safe DOM id from a React useId output. */
export function safeId(raw: string): string {
  return raw.replace(/[^A-Za-z0-9_-]/g, '')
}

export const INK_PALETTE = ['#B83322', '#1E4E8C', '#2F6F5E', '#7C3F58', '#8B5A2B', '#3E4C88', '#9A6D1F', '#1E2430'] as const

/** Archival passport paper & ink colors (pages are always paper, in both app themes). */
export const PAPER = {
  base: '#F4ECDC',
  deep: '#EADFC8',
  line: '#D3C3A3',
  ink: '#1E2430',
  inkSoft: '#4A5465',
  cinnabar: '#B83322',
  gold: '#9A6D1F',
  shadow: 'rgba(70, 52, 24, 0.34)',
  highlight: 'rgba(255, 252, 244, 0.95)'
} as const
