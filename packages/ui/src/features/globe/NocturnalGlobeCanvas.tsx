import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react'
import { Compass, Minus, Pause, Play, Plus } from 'lucide-react'
import { COUNTRY_BY_CODE, type AppLocale, type AppTheme } from '@atlas-seal/core'
import { getWorldCountryFeatures, type ParsedCountryPolygon } from '../../components/WorldVectorMap'

export interface GlobeCityPoint {
  id: string
  lat: number
  lng: number
  label: string
  countryCode: string
}

export interface GlobeFlightArc {
  id: string
  fromLat: number
  fromLng: number
  toLat: number
  toLng: number
}

export interface NocturnalGlobeCanvasProps {
  visitedCountryCodes: readonly string[]
  cityPoints: readonly GlobeCityPoint[]
  arcs: readonly GlobeFlightArc[]
  selectedCountryCode?: string | null
  theme: AppTheme
  locale: AppLocale
  height?: number
  onCountryClick?: (countryCode: string) => void
}

const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI
/** Smooth ~30 FPS budget while auto-rotating (halves idle renderer CPU & GC pressure). */
const AUTO_ROTATE_FRAME_MS = 33

interface PrecomputedRing {
  count: number
  sinPhi: Float64Array
  cosPhi: Float64Array
  lam: Float64Array
  sinLam: Float64Array
  cosLam: Float64Array
}

interface PrecomputedCountry {
  code: string
  rings: readonly PrecomputedRing[]
}

interface PrecomputedArc {
  count: number
  sinPhi: Float64Array
  cosPhi: Float64Array
  sinLam: Float64Array
  cosLam: Float64Array
  lift: Float64Array
}

interface PrecomputedCityPoints {
  count: number
  sinPhi: Float64Array
  cosPhi: Float64Array
  sinLam: Float64Array
  cosLam: Float64Array
}

function precomputeLatLngRing(coords: ReadonlyArray<readonly [number, number]>): PrecomputedRing {
  const count = coords.length
  const sinPhi = new Float64Array(count)
  const cosPhi = new Float64Array(count)
  const lam = new Float64Array(count)
  const sinLam = new Float64Array(count)
  const cosLam = new Float64Array(count)
  for (let i = 0; i < count; i++) {
    const phi = coords[i][1] * DEG2RAD
    const l = coords[i][0] * DEG2RAD
    sinPhi[i] = Math.sin(phi)
    cosPhi[i] = Math.cos(phi)
    lam[i] = l
    sinLam[i] = Math.sin(l)
    cosLam[i] = Math.cos(l)
  }
  return { count, sinPhi, cosPhi, lam, sinLam, cosLam }
}

/** Pre-computed spherical graticule lines (zero per-frame trig allocations). */
const GRATICULE_LINES: readonly PrecomputedRing[] = (() => {
  const lines: PrecomputedRing[] = []
  for (let lat = -60; lat <= 60; lat += 30) {
    const pts: Array<readonly [number, number]> = []
    for (let lng = -180; lng <= 180; lng += 6) {
      pts.push([lng, lat])
    }
    lines.push(precomputeLatLngRing(pts))
  }
  for (let lng = -180; lng < 180; lng += 30) {
    const pts: Array<readonly [number, number]> = []
    for (let lat = -84; lat <= 84; lat += 6) {
      pts.push([lng, lat])
    }
    lines.push(precomputeLatLngRing(pts))
  }
  return lines
})()

function orthoInverse(
  px: number,
  py: number,
  cx: number,
  cy: number,
  radius: number,
  centerLatDeg: number,
  centerLngDeg: number
): { lat: number; lng: number } | null {
  const x = (px - cx) / radius
  const y = (cy - py) / radius
  const rho = Math.hypot(x, y)
  if (rho > 1) return null
  if (rho < 1e-6) return { lat: centerLatDeg, lng: centerLngDeg }

  const c = Math.asin(Math.min(1, rho))
  const sinC = Math.sin(c)
  const cosC = Math.cos(c)
  const phi0 = centerLatDeg * DEG2RAD
  const lam0 = centerLngDeg * DEG2RAD

  const phi = Math.asin(cosC * Math.sin(phi0) + (y * sinC * Math.cos(phi0)) / rho)
  const lam = lam0 + Math.atan2(x * sinC, rho * Math.cos(phi0) * cosC - y * Math.sin(phi0) * sinC)
  let lng = lam * RAD2DEG
  while (lng > 180) lng -= 360
  while (lng < -180) lng += 360
  return { lat: phi * RAD2DEG, lng }
}

function pointInRing(lng: number, lat: number, ring: readonly number[][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0]
    const yi = ring[i][1]
    const xj = ring[j][0]
    const yj = ring[j][1]
    // Skip antimeridian jump edges
    if (Math.abs(xi - xj) > 180) continue
    const intersect =
      yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function findCountryAtCoords(
  lat: number,
  lng: number,
  features: readonly ParsedCountryPolygon[]
): string | null {
  for (const country of features) {
    if (country.code.length !== 2) continue
    for (const ring of country.rings) {
      if (pointInRing(lng, lat, ring)) {
        return country.code
      }
    }
  }
  return null
}

/** Deterministic starfield points so nocturnal space sparkles cleanly without layout thrash. */
const STARFIELD = Array.from({ length: 72 }, (_, idx) => {
  const s1 = Math.sin(idx * 12.9898) * 43758.5453
  const s2 = Math.sin(idx * 78.233) * 24634.6345
  const s3 = Math.sin(idx * 39.425) * 19532.1234
  return {
    fx: s1 - Math.floor(s1),
    fy: s2 - Math.floor(s2),
    r: 0.6 + (s3 - Math.floor(s3)) * 1.4,
    phase: idx * 0.7
  }
})

export function NocturnalGlobeCanvas({
  visitedCountryCodes,
  cityPoints,
  arcs,
  selectedCountryCode = null,
  theme,
  locale,
  height = 380,
  onCountryClick
}: NocturnalGlobeCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const countries = useMemo(() => getWorldCountryFeatures(), [])

  // Pre-compute spherical trig coordinates ONCE per country ring (avoids ~18,000 Math.sin/cos calls/frame).
  const precomputedCountries = useMemo<readonly PrecomputedCountry[]>(
    () =>
      countries.map((country) => ({
        code: country.code,
        rings: country.rings.map((ring) => {
          const count = ring.length
          const sinPhi = new Float64Array(count)
          const cosPhi = new Float64Array(count)
          const lam = new Float64Array(count)
          const sinLam = new Float64Array(count)
          const cosLam = new Float64Array(count)
          for (let i = 0; i < count; i++) {
            const phi = ring[i][1] * DEG2RAD
            const l = ring[i][0] * DEG2RAD
            sinPhi[i] = Math.sin(phi)
            cosPhi[i] = Math.cos(phi)
            lam[i] = l
            sinLam[i] = Math.sin(l)
            cosLam[i] = Math.cos(l)
          }
          return { count, sinPhi, cosPhi, lam, sinLam, cosLam }
        })
      })),
    [countries]
  )

  const precomputedArcs = useMemo<readonly PrecomputedArc[]>(() => {
    const steps = 20
    const count = steps + 1
    return arcs.slice(0, 48).map((arc) => {
      const sinPhi = new Float64Array(count)
      const cosPhi = new Float64Array(count)
      const sinLam = new Float64Array(count)
      const cosLam = new Float64Array(count)
      const lift = new Float64Array(count)
      let dLng = arc.toLng - arc.fromLng
      if (dLng > 180) dLng -= 360
      if (dLng < -180) dLng += 360
      for (let s = 0; s <= steps; s++) {
        const t = s / steps
        const phi = (arc.fromLat + (arc.toLat - arc.fromLat) * t) * DEG2RAD
        const l = (arc.fromLng + dLng * t) * DEG2RAD
        sinPhi[s] = Math.sin(phi)
        cosPhi[s] = Math.cos(phi)
        sinLam[s] = Math.sin(l)
        cosLam[s] = Math.cos(l)
        lift[s] = 1 + Math.sin(Math.PI * t) * 0.055
      }
      return { count, sinPhi, cosPhi, sinLam, cosLam, lift }
    })
  }, [arcs])

  const precomputedCities = useMemo<PrecomputedCityPoints>(() => {
    const count = cityPoints.length
    const sinPhi = new Float64Array(count)
    const cosPhi = new Float64Array(count)
    const sinLam = new Float64Array(count)
    const cosLam = new Float64Array(count)
    for (let i = 0; i < count; i++) {
      const phi = cityPoints[i].lat * DEG2RAD
      const l = cityPoints[i].lng * DEG2RAD
      sinPhi[i] = Math.sin(phi)
      cosPhi[i] = Math.cos(phi)
      sinLam[i] = Math.sin(l)
      cosLam[i] = Math.cos(l)
    }
    return { count, sinPhi, cosPhi, sinLam, cosLam }
  }, [cityPoints])

  const visitedSet = useMemo(
    () => new Set(visitedCountryCodes.map((c) => c.toUpperCase())),
    [visitedCountryCodes]
  )

  const rotationRef = useRef({ lat: 24, lng: 105 })
  const zoomRef = useRef(1)
  const [autoRotate, setAutoRotate] = useState(true)
  const autoRotateRef = useRef(true)
  autoRotateRef.current = autoRotate

  const [hoveredCountry, setHoveredCountry] = useState<string | null>(null)
  const hoveredCountryRef = useRef<string | null>(null)
  const dragRef = useRef<{
    active: boolean
    moved: boolean
    startX: number
    startY: number
    origLat: number
    origLng: number
  }>({ active: false, moved: false, startX: 0, startY: 0, origLat: 24, origLng: 105 })

  const sizeRef = useRef({ w: 640, h: height })
  const heightRef = useRef(height)
  heightRef.current = height

  const renderStateRef = useRef({
    precomputedCountries,
    visitedSet,
    precomputedCities,
    precomputedArcs,
    selectedCountryCode,
    theme
  })
  renderStateRef.current = {
    precomputedCountries,
    visitedSet,
    precomputedCities,
    precomputedArcs,
    selectedCountryCode,
    theme
  }

  const requestRenderRef = useRef<() => void>(() => {})
  const syncLoopRef = useRef<(markDirty?: boolean) => void>(() => {})

  useEffect(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas) return
    let ctx: CanvasRenderingContext2D | null = null
    try {
      ctx = canvas.getContext('2d')
    } catch {
      return
    }
    if (!ctx) return

    let rafId = 0
    let dirty = true
    let lastDrawTs = 0
    let lastStepTs = performance.now()
    let isDocVisible = typeof document === 'undefined' ? true : !document.hidden
    let isInViewport = true
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches

    const drawFrame = (now: number) => {
      const {
        precomputedCountries: countryGeoms,
        visitedSet: visited,
        precomputedCities: cities,
        precomputedArcs: arcGeoms,
        selectedCountryCode: selectedCode,
        theme: currentTheme
      } = renderStateRef.current

      const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1
      const { w, h } = sizeRef.current
      const targetW = Math.round(w * dpr)
      const targetH = Math.round(h * dpr)
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW
        canvas.height = targetH
      }

      const c = ctx!
      c.save()
      c.scale(dpr, dpr)
      c.clearRect(0, 0, w, h)

      const isNocturne = currentTheme === 'nocturne'
      const cx = w / 2
      const cy = h / 2
      const baseRadius = Math.min(w, h) * 0.42
      const radius = baseRadius * zoomRef.current
      const { lat: centerLat, lng: centerLng } = rotationRef.current

      // Compute viewport center trig ONCE per frame
      const phi0 = centerLat * DEG2RAD
      const lam0 = centerLng * DEG2RAD
      const sinPhi0 = Math.sin(phi0)
      const cosPhi0 = Math.cos(phi0)
      const sinLam0 = Math.sin(lam0)
      const cosLam0 = Math.cos(lam0)

      // Space / parchment backdrop
      const bgGrad = c.createRadialGradient(
        cx,
        cy * 0.8,
        radius * 0.15,
        cx,
        cy,
        Math.max(w, h) * 0.72
      )
      if (isNocturne) {
        bgGrad.addColorStop(0, '#13203F')
        bgGrad.addColorStop(0.55, '#0B1020')
        bgGrad.addColorStop(1, '#060914')
      } else {
        bgGrad.addColorStop(0, '#FBF7EF')
        bgGrad.addColorStop(0.7, '#F0E6D2')
        bgGrad.addColorStop(1, '#E5D8BD')
      }
      c.fillStyle = bgGrad
      c.fillRect(0, 0, w, h)

      // Starfield in Nocturne mode
      if (isNocturne) {
        for (let i = 0; i < STARFIELD.length; i++) {
          const star = STARFIELD[i]
          const alpha = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(now * 0.0016 + star.phase))
          c.fillStyle = `rgba(246, 215, 139, ${alpha.toFixed(2)})`
          c.beginPath()
          c.arc(star.fx * w, star.fy * h, star.r, 0, Math.PI * 2)
          c.fill()
        }
      }

      // Outer atmospheric halo
      const haloGrad = c.createRadialGradient(cx, cy, radius * 0.88, cx, cy, radius * 1.18)
      if (isNocturne) {
        haloGrad.addColorStop(0, 'rgba(229, 185, 92, 0.22)')
        haloGrad.addColorStop(0.5, 'rgba(62, 102, 180, 0.14)')
        haloGrad.addColorStop(1, 'rgba(11, 16, 32, 0)')
      } else {
        haloGrad.addColorStop(0, 'rgba(154, 109, 31, 0.2)')
        haloGrad.addColorStop(1, 'rgba(247, 242, 232, 0)')
      }
      c.fillStyle = haloGrad
      c.beginPath()
      c.arc(cx, cy, radius * 1.18, 0, Math.PI * 2)
      c.fill()

      // Clip sphere interior
      c.save()
      c.beginPath()
      c.arc(cx, cy, radius, 0, Math.PI * 2)
      c.clip()

      // Ocean sphere shading
      const oceanGrad = c.createRadialGradient(
        cx - radius * 0.28,
        cy - radius * 0.28,
        radius * 0.12,
        cx,
        cy,
        radius
      )
      if (isNocturne) {
        oceanGrad.addColorStop(0, '#18284B')
        oceanGrad.addColorStop(0.7, '#0D1730')
        oceanGrad.addColorStop(1, '#070C1B')
      } else {
        oceanGrad.addColorStop(0, '#F7F1E4')
        oceanGrad.addColorStop(0.75, '#E9DEC8')
        oceanGrad.addColorStop(1, '#D7C6A5')
      }
      c.fillStyle = oceanGrad
      c.fillRect(cx - radius, cy - radius, radius * 2, radius * 2)

      // Spherical graticule (pre-computed unit vectors)
      c.strokeStyle = isNocturne ? 'rgba(98, 128, 196, 0.18)' : 'rgba(138, 105, 52, 0.2)'
      c.lineWidth = 0.75
      for (let g = 0; g < GRATICULE_LINES.length; g++) {
        const line = GRATICULE_LINES[g]
        const { count, sinPhi, cosPhi, sinLam, cosLam } = line
        c.beginPath()
        let penDown = false
        for (let i = 0; i < count; i++) {
          const sPhi = sinPhi[i]
          const cPhi = cosPhi[i]
          const sLam = sinLam[i]
          const cLam = cosLam[i]
          const cosDLam = cLam * cosLam0 + sLam * sinLam0
          const cosC = sinPhi0 * sPhi + cosPhi0 * cPhi * cosDLam
          if (cosC >= 0) {
            const sinDLam = sLam * cosLam0 - cLam * sinLam0
            const x = cx + radius * cPhi * sinDLam
            const y = cy - radius * (cosPhi0 * sPhi - sinPhi0 * cPhi * cosDLam)
            if (!penDown) {
              c.moveTo(x, y)
              penDown = true
            } else {
              c.lineTo(x, y)
            }
          } else {
            penDown = false
          }
        }
        c.stroke()
      }

      // Country polygons (pre-computed spherical trig; zero per-vertex allocations)
      const visitedFill = isNocturne ? 'rgba(229, 185, 92, 0.76)' : 'rgba(184, 51, 34, 0.74)'
      const unvisitedFill = isNocturne ? 'rgba(32, 48, 86, 0.92)' : 'rgba(218, 203, 173, 0.92)'
      const selectedStroke = isNocturne ? '#F6D78B' : '#8A5F18'
      const visitedStroke = isNocturne ? '#F6D78B' : '#7D2014'
      const unvisitedStroke = isNocturne ? 'rgba(72, 98, 152, 0.65)' : 'rgba(156, 136, 98, 0.75)'

      for (let idx = 0; idx < countryGeoms.length; idx++) {
        const country = countryGeoms[idx]
        const isVisited = visited.has(country.code)
        const isSelected = selectedCode === country.code

        c.fillStyle = isVisited ? visitedFill : unvisitedFill
        c.strokeStyle = isSelected ? selectedStroke : isVisited ? visitedStroke : unvisitedStroke
        c.lineWidth = isSelected ? 1.8 : 0.65

        const rings = country.rings
        for (let rIdx = 0; rIdx < rings.length; rIdx++) {
          const { count, sinPhi, cosPhi, sinLam, cosLam } = rings[rIdx]
          let visibleCount = 0
          c.beginPath()
          let started = false
          for (let i = 0; i < count; i++) {
            const sPhi = sinPhi[i]
            const cPhi = cosPhi[i]
            const sLam = sinLam[i]
            const cLam = cosLam[i]
            const cosDLam = cLam * cosLam0 + sLam * sinLam0
            const cosC = sinPhi0 * sPhi + cosPhi0 * cPhi * cosDLam
            if (cosC > -0.05) {
              const sinDLam = sLam * cosLam0 - cLam * sinLam0
              const x = cx + radius * cPhi * sinDLam
              const y = cy - radius * (cosPhi0 * sPhi - sinPhi0 * cPhi * cosDLam)
              visibleCount++
              if (!started) {
                c.moveTo(x, y)
                started = true
              } else {
                c.lineTo(x, y)
              }
            } else {
              started = false
            }
          }
          if (visibleCount >= 3) {
            c.closePath()
            c.fill()
            c.stroke()
          }
        }
      }

      // Orbital flight arcs between visits
      if (arcGeoms.length > 0) {
        c.strokeStyle = isNocturne ? 'rgba(246, 215, 139, 0.72)' : 'rgba(154, 109, 31, 0.72)'
        c.lineWidth = 1.4
        for (let a = 0; a < arcGeoms.length; a++) {
          const { count, sinPhi, cosPhi, sinLam, cosLam, lift } = arcGeoms[a]
          c.beginPath()
          let penDown = false
          for (let s = 0; s < count; s++) {
            const sPhi = sinPhi[s]
            const cPhi = cosPhi[s]
            const sLam = sinLam[s]
            const cLam = cosLam[s]
            const cosDLam = cLam * cosLam0 + sLam * sinLam0
            const cosC = sinPhi0 * sPhi + cosPhi0 * cPhi * cosDLam
            if (cosC >= 0) {
              const r = radius * lift[s]
              const sinDLam = sLam * cosLam0 - cLam * sinLam0
              const x = cx + r * cPhi * sinDLam
              const y = cy - r * (cosPhi0 * sPhi - sinPhi0 * cPhi * cosDLam)
              if (!penDown) {
                c.moveTo(x, y)
                penDown = true
              } else {
                c.lineTo(x, y)
              }
            } else {
              penDown = false
            }
          }
          c.stroke()
        }
      }

      // Luminous city star points
      if (cities.count > 0) {
        const pulse = 0.75 + 0.25 * Math.sin(now * 0.003)
        const haloColor = isNocturne
          ? `rgba(246, 215, 139, ${(0.28 * pulse).toFixed(2)})`
          : `rgba(184, 51, 34, ${(0.22 * pulse).toFixed(2)})`
        const coreColor = isNocturne ? '#FFF5D6' : '#B83322'
        const { count, sinPhi, cosPhi, sinLam, cosLam } = cities

        for (let i = 0; i < count; i++) {
          const sPhi = sinPhi[i]
          const cPhi = cosPhi[i]
          const sLam = sinLam[i]
          const cLam = cosLam[i]
          const cosDLam = cLam * cosLam0 + sLam * sinLam0
          const cosC = sinPhi0 * sPhi + cosPhi0 * cPhi * cosDLam
          if (cosC <= 0.04) continue

          const sinDLam = sLam * cosLam0 - cLam * sinLam0
          const x = cx + radius * cPhi * sinDLam
          const y = cy - radius * (cosPhi0 * sPhi - sinPhi0 * cPhi * cosDLam)

          c.fillStyle = haloColor
          c.beginPath()
          c.arc(x, y, 6.2, 0, Math.PI * 2)
          c.fill()

          c.fillStyle = coreColor
          c.beginPath()
          c.arc(x, y, 2.4, 0, Math.PI * 2)
          c.fill()
        }
      }

      c.restore() // end sphere clip

      // Crisp gilded globe rim
      c.strokeStyle = isNocturne ? 'rgba(229, 185, 92, 0.5)' : 'rgba(138, 95, 24, 0.55)'
      c.lineWidth = 1.4
      c.beginPath()
      c.arc(cx, cy, radius, 0, Math.PI * 2)
      c.stroke()

      c.restore()
    }

    const tick = (now: number) => {
      rafId = 0
      if (!isDocVisible || !isInViewport) {
        return
      }

      const shouldAnimate =
        autoRotateRef.current && !dragRef.current.active && !prefersReducedMotion

      if (shouldAnimate) {
        // 1ms tolerance keeps smooth 30 FPS on 60Hz/120Hz displays without dropping to 20 FPS
        if (dirty || now - lastDrawTs >= AUTO_ROTATE_FRAME_MS - 1) {
          const dt = Math.min(0.1, Math.max(0, (now - lastStepTs) / 1000))
          rotationRef.current.lng = ((rotationRef.current.lng + dt * 5.2 + 540) % 360) - 180
          lastStepTs = now
          lastDrawTs = now
          dirty = false
          drawFrame(now)
        }
        rafId = requestAnimationFrame(tick)
      } else if (dirty) {
        dirty = false
        lastDrawTs = now
        lastStepTs = now
        drawFrame(now)
      }
    }

    const requestRender = () => {
      dirty = true
      if (!isDocVisible || !isInViewport) return
      if (rafId === 0) {
        rafId = requestAnimationFrame(tick)
      }
    }

    const syncLoop = (markDirty = false) => {
      if (markDirty) dirty = true
      if (!isDocVisible || !isInViewport) {
        if (rafId !== 0) {
          cancelAnimationFrame(rafId)
          rafId = 0
        }
        return
      }

      const shouldAnimate =
        autoRotateRef.current && !dragRef.current.active && !prefersReducedMotion
      if (shouldAnimate) {
        lastStepTs = performance.now()
        if (rafId === 0) {
          rafId = requestAnimationFrame(tick)
        }
      } else if (dirty) {
        if (rafId === 0) {
          rafId = requestAnimationFrame(tick)
        }
      } else if (rafId !== 0) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
    }

    requestRenderRef.current = requestRender
    syncLoopRef.current = syncLoop

    // Measure initial container width and observe resize changes
    const updateSize = () => {
      if (!container) return
      const rect = container.getBoundingClientRect()
      const nextW = Math.round(rect.width)
      const nextH = heightRef.current
      if (nextW > 0 && (sizeRef.current.w !== nextW || sizeRef.current.h !== nextH)) {
        sizeRef.current = { w: nextW, h: nextH }
        requestRender()
      }
    }
    updateSize()

    let resizeObserver: ResizeObserver | null = null
    if (container && typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(updateSize)
      resizeObserver.observe(container)
    }

    // Pause RAF completely when canvas is scrolled out of the viewport
    let intersectionObserver: IntersectionObserver | null = null
    if (container && typeof IntersectionObserver !== 'undefined') {
      intersectionObserver = new IntersectionObserver((entries) => {
        const latest = entries[entries.length - 1]
        const nextVisible = latest ? latest.isIntersecting : true
        if (nextVisible !== isInViewport) {
          isInViewport = nextVisible
          syncLoop(nextVisible)
        }
      })
      intersectionObserver.observe(container)
    }

    // Pause RAF completely when window/tab is hidden
    const handleVisibilityChange = () => {
      const nextVisible = !document.hidden
      if (nextVisible !== isDocVisible) {
        isDocVisible = nextVisible
        syncLoop(nextVisible)
      }
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange)
    }

    syncLoop(true)

    return () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId)
        rafId = 0
      }
      resizeObserver?.disconnect()
      intersectionObserver?.disconnect()
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange)
      }
      requestRenderRef.current = () => {}
      syncLoopRef.current = () => {}
    }
  }, [])

  // Redraw on demand whenever size, theme, locale, selection, or geographic data changes
  useEffect(() => {
    if (sizeRef.current.h !== height) {
      sizeRef.current = { w: sizeRef.current.w, h: height }
    }
    requestRenderRef.current()
  }, [precomputedCountries, visitedSet, precomputedCities, precomputedArcs, selectedCountryCode, theme, locale, height])

  // Start or stop continuous 30 FPS RAF loop when autoRotate toggles
  useEffect(() => {
    syncLoopRef.current(false)
  }, [autoRotate])

  const getCountryFromPointer = (clientX: number, clientY: number): string | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const px = clientX - rect.left
    const py = clientY - rect.top
    const cx = rect.width / 2
    const cy = rect.height / 2
    const radius = Math.min(rect.width, rect.height) * 0.42 * zoomRef.current
    const geo = orthoInverse(px, py, cx, cy, radius, rotationRef.current.lat, rotationRef.current.lng)
    if (!geo) return null
    return findCountryAtCoords(geo.lat, geo.lng, countries)
  }

  const handlePointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    event.currentTarget.setPointerCapture?.(event.pointerId)
    dragRef.current = {
      active: true,
      moved: false,
      startX: event.clientX,
      startY: event.clientY,
      origLat: rotationRef.current.lat,
      origLng: rotationRef.current.lng
    }
    syncLoopRef.current(false)
  }

  const handlePointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    if (dragRef.current.active) {
      const dx = event.clientX - dragRef.current.startX
      const dy = event.clientY - dragRef.current.startY
      if (Math.hypot(dx, dy) > 4) {
        dragRef.current.moved = true
      }
      const sensitivity = 0.36 / zoomRef.current
      rotationRef.current.lng =
        (((dragRef.current.origLng - dx * sensitivity + 540) % 360) + 360) % 360 - 180
      rotationRef.current.lat = Math.max(
        -68,
        Math.min(68, dragRef.current.origLat + dy * sensitivity)
      )
      requestRenderRef.current()
      return
    }

    const code = getCountryFromPointer(event.clientX, event.clientY)
    const nextHover = code
      ? (() => {
          const info = COUNTRY_BY_CODE.get(code)
          return info ? (locale === 'zh-CN' ? info.nameZh : info.nameEn) : code
        })()
      : null
    if (hoveredCountryRef.current !== nextHover) {
      hoveredCountryRef.current = nextHover
      setHoveredCountry(nextHover)
      requestRenderRef.current()
    }
  }

  const handlePointerUp = (event: PointerEvent<HTMLCanvasElement>) => {
    const wasMoved = dragRef.current.moved
    dragRef.current.active = false
    syncLoopRef.current(false)
    if (!wasMoved && onCountryClick) {
      const code = getCountryFromPointer(event.clientX, event.clientY)
      if (code) {
        onCountryClick(code)
      }
    }
  }

  const handleWheel = (event: WheelEvent<HTMLCanvasElement>) => {
    if (event.ctrlKey) {
      event.preventDefault()
      zoomRef.current = Math.max(0.85, Math.min(2.6, zoomRef.current * (event.deltaY < 0 ? 1.12 : 0.9)))
      requestRenderRef.current()
    }
  }

  return (
    <div
      ref={containerRef}
      className="as-map-frame"
      style={{ height }}
      data-testid="nocturnal-globe-canvas-wrap"
    >
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={locale === 'zh-CN' ? '交互式 3D 暗夜地球' : 'Interactive 3D nocturnal globe'}
        style={{ width: '100%', height: '100%', display: 'block', cursor: 'grab' }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragRef.current.active = false
          syncLoopRef.current(false)
        }}
        onPointerLeave={() => {
          if (dragRef.current.active) {
            dragRef.current.active = false
            syncLoopRef.current(false)
          }
          if (hoveredCountryRef.current !== null) {
            hoveredCountryRef.current = null
            setHoveredCountry(null)
            requestRenderRef.current()
          }
        }}
        onWheel={handleWheel}
      />

      {hoveredCountry ? (
        <div
          style={{
            position: 'absolute',
            left: 12,
            bottom: 12,
            padding: '5px 12px',
            borderRadius: 999,
            background: 'color-mix(in srgb, var(--as-surface) 92%, transparent)',
            border: '1px solid var(--as-border)',
            fontSize: '0.8rem',
            fontWeight: 600,
            pointerEvents: 'none'
          }}
        >
          {hoveredCountry}
        </div>
      ) : null}

      <div className="as-map-controls">
        <button
          type="button"
          className="as-icon-btn"
          onClick={() => {
            zoomRef.current = Math.min(2.6, zoomRef.current * 1.22)
            requestRenderRef.current()
          }}
          aria-label={locale === 'zh-CN' ? '放大地球' : 'Zoom in globe'}
        >
          <Plus size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="as-icon-btn"
          onClick={() => {
            zoomRef.current = Math.max(0.85, zoomRef.current / 1.22)
            requestRenderRef.current()
          }}
          aria-label={locale === 'zh-CN' ? '缩小地球' : 'Zoom out globe'}
        >
          <Minus size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="as-icon-btn"
          aria-pressed={autoRotate}
          onClick={() => setAutoRotate((v) => !v)}
          aria-label={
            autoRotate
              ? locale === 'zh-CN'
                ? '暂停自转'
                : 'Pause rotation'
              : locale === 'zh-CN'
                ? '继续自转'
                : 'Resume rotation'
          }
        >
          {autoRotate ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
        </button>
        <button
          type="button"
          className="as-icon-btn"
          onClick={() => {
            rotationRef.current = { lat: 30, lng: 105 }
            zoomRef.current = 1.25
            requestRenderRef.current()
          }}
          aria-label={locale === 'zh-CN' ? '聚焦东亚' : 'Focus East Asia'}
          title={locale === 'zh-CN' ? '聚焦东亚' : 'Focus East Asia'}
        >
          <Compass size={15} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
