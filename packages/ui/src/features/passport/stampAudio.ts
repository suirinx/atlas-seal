/**
 * Web Audio procedural sound effects for the 4 passport stamping ceremonies.
 * Zero external audio assets; fails silently when AudioContext is unavailable or blocked.
 */

let sharedCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    if (!sharedCtx) sharedCtx = new Ctor()
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => {})
    }
    return sharedCtx
  } catch {
    return null
  }
}

function createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
  const len = Math.max(1, Math.floor(ctx.sampleRate * durationSec))
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i += 1) {
    data[i] = Math.random() * 2 - 1
  }
  return buf
}

/** Deep rubber customs stamp thud + paper contact transient. */
export function playRubberThud(muted = false): void {
  if (muted) return
  const ctx = getAudioContext()
  if (!ctx) return
  const now = ctx.currentTime

  // Low-frequency body thump
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(140, now)
  osc.frequency.exponentialRampToValueAtTime(42, now + 0.14)
  gain.gain.setValueAtTime(0.001, now)
  gain.gain.linearRampToValueAtTime(0.45, now + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
  osc.connect(gain).connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.19)

  // Filtered paper slap burst
  const noise = ctx.createBufferSource()
  noise.buffer = createNoiseBuffer(ctx, 0.09)
  const filter = ctx.createBiquadFilter()
  filter.type = 'lowpass'
  filter.frequency.setValueAtTime(950, now)
  filter.frequency.exponentialRampToValueAtTime(220, now + 0.08)
  const nGain = ctx.createGain()
  nGain.gain.setValueAtTime(0.28, now)
  nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.085)
  noise.connect(filter).connect(nGain).connect(ctx.destination)
  noise.start(now)
}

/** Soft cinnabar ink-pad dip sound. */
export function playInkDip(muted = false): void {
  if (muted) return
  const ctx = getAudioContext()
  if (!ctx) return
  const now = ctx.currentTime

  const noise = ctx.createBufferSource()
  noise.buffer = createNoiseBuffer(ctx, 0.12)
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.setValueAtTime(620, now)
  bp.frequency.linearRampToValueAtTime(340, now + 0.1)
  bp.Q.value = 1.6
  const gain = ctx.createGain()
  gain.gain.setValueAtTime(0.001, now)
  gain.gain.linearRampToValueAtTime(0.2, now + 0.025)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12)
  noise.connect(bp).connect(gain).connect(ctx.destination)
  noise.start(now)
}

/** Solid carved stone seal press & rock impression. */
export function playStoneSealPress(muted = false): void {
  if (muted) return
  const ctx = getAudioContext()
  if (!ctx) return
  const now = ctx.currentTime

  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'sine'
  osc.frequency.setValueAtTime(190, now)
  osc.frequency.exponentialRampToValueAtTime(68, now + 0.16)
  gain.gain.setValueAtTime(0.32, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2)
  osc.connect(gain).connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.22)

  // Subtle paper-fiber friction
  const noise = ctx.createBufferSource()
  noise.buffer = createNoiseBuffer(ctx, 0.16)
  const bp = ctx.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.setValueAtTime(480, now)
  bp.Q.value = 1.2
  const nGain = ctx.createGain()
  nGain.gain.setValueAtTime(0.14, now)
  nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15)
  noise.connect(bp).connect(nGain).connect(ctx.destination)
  noise.start(now)
}

/** Crisp mechanical click as the station date roller turns. */
export function playRollerTick(muted = false): void {
  if (muted) return
  const ctx = getAudioContext()
  if (!ctx) return
  const now = ctx.currentTime

  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'square'
  osc.frequency.setValueAtTime(1450, now)
  osc.frequency.exponentialRampToValueAtTime(520, now + 0.024)
  gain.gain.setValueAtTime(0.1, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.026)
  osc.connect(gain).connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.03)
}

/** Crisp double-transient station roller stamp clack. */
export function playRollerClack(muted = false): void {
  if (muted) return
  const ctx = getAudioContext()
  if (!ctx) return
  const now = ctx.currentTime

  // Mechanical spring clack
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = 'triangle'
  osc.frequency.setValueAtTime(920, now)
  osc.frequency.exponentialRampToValueAtTime(180, now + 0.055)
  gain.gain.setValueAtTime(0.28, now)
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06)
  osc.connect(gain).connect(ctx.destination)
  osc.start(now)
  osc.stop(now + 0.065)

  // Secondary stamp seat
  const osc2 = ctx.createOscillator()
  const gain2 = ctx.createGain()
  osc2.type = 'sine'
  osc2.frequency.setValueAtTime(240, now + 0.028)
  osc2.frequency.exponentialRampToValueAtTime(85, now + 0.11)
  gain2.gain.setValueAtTime(0.25, now + 0.028)
  gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.12)
  osc2.connect(gain2).connect(ctx.destination)
  osc2.start(now + 0.028)
  osc2.stop(now + 0.13)
}

/** Warm hot-press drop + metallic gold foil harmonic shimmer. */
export function playGoldFoilShimmer(muted = false): void {
  if (muted) return
  const ctx = getAudioContext()
  if (!ctx) return
  const now = ctx.currentTime

  // Soft hot-press drop
  const press = ctx.createOscillator()
  const pGain = ctx.createGain()
  press.type = 'sine'
  press.frequency.setValueAtTime(160, now)
  press.frequency.exponentialRampToValueAtTime(58, now + 0.15)
  pGain.gain.setValueAtTime(0.26, now)
  pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18)
  press.connect(pGain).connect(ctx.destination)
  press.start(now)
  press.stop(now + 0.2)

  // Harmonic gold chord sweep
  const partials = [587.33, 880, 1174.66, 1760]
  partials.forEach((freq, idx) => {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    const start = now + 0.05 + idx * 0.045
    osc.frequency.setValueAtTime(freq, start)
    osc.frequency.exponentialRampToValueAtTime(freq * 1.008, start + 0.45)
    g.gain.setValueAtTime(0.001, start)
    g.gain.linearRampToValueAtTime(0.09 / (idx + 1), start + 0.04)
    g.gain.exponentialRampToValueAtTime(0.0008, start + 0.52)
    osc.connect(g).connect(ctx.destination)
    osc.start(start)
    osc.stop(start + 0.55)
  })
}
