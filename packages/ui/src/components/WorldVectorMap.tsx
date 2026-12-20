import { useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { feature } from 'topojson-client'
import type { GeometryCollection, Topology } from 'topojson-specification'
import type { AppLocale } from '@atlas-seal/core'
import worldAtlasTopo from 'world-atlas/countries-110m.json'

export type MapRegionPreset =
  | 'world'
  | 'china'
  | 'asia'
  | 'europe'
  | 'americas'
  | 'africa'
  | 'oceania'

export interface MapPin {
  id: string
  lat: number
  lng: number
  label?: string
  sublabel?: string
  color?: string
  lit?: boolean
  size?: 'sm' | 'md' | 'lg'
  shape?: 'star' | 'dot' | 'ring'
  pulse?: boolean
}

export interface MapArc {
  id: string
  fromLat: number
  fromLng: number
  toLat: number
  toLng: number
  color?: string
  dashed?: boolean
}

export interface WorldVectorMapProps {
  /** ISO-3166-1 alpha-2 codes highlighted with default active fill. */
  highlightedCountries?: readonly string[]
  /** Per-country custom fill colors keyed by ISO-3166-1 alpha-2 code (overrides highlightedCountries). */
  countryFills?: Readonly<Record<string, string>>
  pins?: readonly MapPin[]
  arcs?: readonly MapArc[]
  region?: MapRegionPreset
  height?: number
  interactive?: boolean
  showGraticule?: boolean
  selectedCountryCode?: string | null
  selectedPinId?: string | null
  onCountryClick?: (countryCode: string) => void
  onPinClick?: (pin: MapPin) => void
  locale?: AppLocale
  ariaLabel?: string
  className?: string
}

/** Complete ISO-3166-1 numeric -> alpha-2 lookup covering all geometries in world-atlas/countries-110m.json. */
export const ISO_NUMERIC_TO_ALPHA2: Readonly<Record<string, string>> = {
  '004': 'AF', '008': 'AL', '010': 'AQ', '012': 'DZ', '024': 'AO', '031': 'AZ', '032': 'AR',
  '036': 'AU', '040': 'AT', '044': 'BS', '050': 'BD', '051': 'AM', '056': 'BE', '064': 'BT',
  '068': 'BO', '070': 'BA', '072': 'BW', '076': 'BR', '084': 'BZ', '090': 'SB', '096': 'BN',
  '100': 'BG', '104': 'MM', '108': 'BI', '112': 'BY', '116': 'KH', '120': 'CM', '124': 'CA',
  '140': 'CF', '144': 'LK', '148': 'TD', '152': 'CL', '156': 'CN', '158': 'TW', '170': 'CO',
  '178': 'CG', '180': 'CD', '188': 'CR', '191': 'HR', '192': 'CU', '196': 'CY', '203': 'CZ',
  '204': 'BJ', '208': 'DK', '214': 'DO', '218': 'EC', '222': 'SV', '226': 'GQ', '231': 'ET',
  '232': 'ER', '233': 'EE', '238': 'FK', '242': 'FJ', '246': 'FI', '250': 'FR', '260': 'TF',
  '262': 'DJ', '266': 'GA', '268': 'GE', '270': 'GM', '275': 'PS', '276': 'DE', '288': 'GH',
  '300': 'GR', '304': 'GL', '320': 'GT', '324': 'GN', '328': 'GY', '332': 'HT', '340': 'HN',
  '348': 'HU', '352': 'IS', '356': 'IN', '360': 'ID', '364': 'IR', '368': 'IQ', '372': 'IE',
  '376': 'IL', '380': 'IT', '384': 'CI', '388': 'JM', '392': 'JP', '398': 'KZ', '400': 'JO',
  '404': 'KE', '408': 'KP', '410': 'KR', '414': 'KW', '417': 'KG', '418': 'LA', '422': 'LB',
  '426': 'LS', '428': 'LV', '430': 'LR', '434': 'LY', '440': 'LT', '442': 'LU', '450': 'MG',
  '454': 'MW', '458': 'MY', '466': 'ML', '478': 'MR', '484': 'MX', '496': 'MN', '498': 'MD',
  '499': 'ME', '504': 'MA', '508': 'MZ', '512': 'OM', '516': 'NA', '524': 'NP', '528': 'NL',
  '540': 'NC', '548': 'VU', '554': 'NZ', '558': 'NI', '562': 'NE', '566': 'NG', '578': 'NO',
  '586': 'PK', '591': 'PA', '598': 'PG', '600': 'PY', '604': 'PE', '608': 'PH', '616': 'PL',
  '620': 'PT', '624': 'GW', '626': 'TL', '630': 'PR', '634': 'QA', '642': 'RO', '643': 'RU',
  '646': 'RW', '682': 'SA', '686': 'SN', '688': 'RS', '694': 'SL', '703': 'SK', '704': 'VN',
  '705': 'SI', '706': 'SO', '710': 'ZA', '716': 'ZW', '724': 'ES', '728': 'SS', '729': 'SD',
  '732': 'EH', '740': 'SR', '748': 'SZ', '752': 'SE', '756': 'CH', '760': 'SY', '762': 'TJ',
  '764': 'TH', '768': 'TG', '780': 'TT', '784': 'AE', '788': 'TN', '792': 'TR', '795': 'TM',
  '800': 'UG', '804': 'UA', '807': 'MK', '818': 'EG', '826': 'GB', '834': 'TZ', '840': 'US',
  '854': 'BF', '858': 'UY', '860': 'UZ', '862': 'VE', '887': 'YE', '894': 'ZM'
}

const NAME_TO_ALPHA2_FALLBACK: Readonly<Record<string, string>> = {
  Kosovo: 'XK',
  'N. Cyprus': 'CY',
  Somaliland: 'SO'
}

export interface ParsedCountryPolygon {
  id: string
  code: string
  name: string
  rings: number[][][]
  svgPath: string
}

const MAP_WIDTH = 1000
const MAP_HEIGHT = 500
const LAT_MAX = 85
const LAT_MIN = -65

export function projectEquirectangular(lat: number, lng: number): [number, number] {
  const clampedLat = Math.max(LAT_MIN, Math.min(LAT_MAX, lat))
  const x = ((lng + 180) / 360) * MAP_WIDTH
  const y = ((LAT_MAX - clampedLat) / (LAT_MAX - LAT_MIN)) * MAP_HEIGHT
  return [x, y]
}

function clipPolygonByLongitude(
  poly: ReadonlyArray<readonly [number, number]>,
  bound: number,
  keepGreaterOrEqual: boolean
): Array<[number, number]> {
  if (poly.length < 3) return []
  const out: Array<[number, number]> = []
  const isInside = (lng: number) => (keepGreaterOrEqual ? lng >= bound : lng <= bound)

  let prev = poly[poly.length - 1]
  let prevIn = isInside(prev[0])

  for (let i = 0; i < poly.length; i++) {
    const curr = poly[i]
    const currIn = isInside(curr[0])

    if (currIn !== prevIn) {
      const denom = curr[0] - prev[0]
      const ratio = Math.abs(denom) < 1e-12 ? 0 : (bound - prev[0]) / denom
      const interLat = prev[1] + ratio * (curr[1] - prev[1])
      out.push([bound, interLat])
    }
    if (currIn) {
      out.push([curr[0], curr[1]])
    }
    prev = curr
    prevIn = currIn
  }
  return out
}

function closedPolyToSvgPath(poly: ReadonlyArray<readonly [number, number]>): string {
  if (poly.length < 3) return ''
  const parts: string[] = []
  for (let i = 0; i < poly.length; i++) {
    const [x, y] = projectEquirectangular(poly[i][1], poly[i][0])
    parts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
  }
  parts.push('Z')
  return parts.join(' ')
}

/**
 * Projects a GeoJSON linear ring to closed SVG subpaths with exact antimeridian (±180°) clipping.
 * Unwraps longitudes continuously, handles polar rings (Antarctica), and clips each 360° wrap
 * to [-180, 180] via Sutherland-Hodgman so filled polygons never emit diagonal cross-map chords.
 */
function ringToSvgPath(ring: readonly number[][]): string {
  if (ring.length < 3) return ''

  // Fast path: ring never jumps across the antimeridian
  let hasJump = false
  for (let i = 1; i < ring.length; i++) {
    if (Math.abs(ring[i][0] - ring[i - 1][0]) > 180) {
      hasJump = true
      break
    }
  }
  if (!hasJump) {
    const simple: Array<[number, number]> = ring.map((pt) => [pt[0], pt[1]])
    return closedPolyToSvgPath(simple)
  }

  // Unwrap longitudes continuously so every consecutive segment has |dLng| <= 180
  const unwrapped: Array<[number, number]> = [[ring[0][0], ring[0][1]]]
  let prevLng = ring[0][0]
  for (let i = 1; i < ring.length; i++) {
    let lng = ring[i][0]
    while (lng - prevLng > 180) lng -= 360
    while (lng - prevLng < -180) lng += 360
    unwrapped.push([lng, ring[i][1]])
    prevLng = lng
  }

  const first = unwrapped[0]
  const last = unwrapped[unwrapped.length - 1]
  const netDeltaLng = last[0] - first[0]

  // Polar-enclosing ring (e.g. Antarctica winding 360° around the South Pole):
  // close cleanly along the southern boundary without wrapping back across the map.
  if (Math.abs(netDeltaLng) >= 180) {
    const poleLat = first[1] < 0 ? -90 : 90
    const polarClosed: Array<[number, number]> = [
      ...unwrapped,
      [last[0], poleLat],
      [first[0], poleLat]
    ]
    const clippedLeft = clipPolygonByLongitude(polarClosed, -180, true)
    const clippedBoth = clipPolygonByLongitude(clippedLeft, 180, false)
    return closedPolyToSvgPath(clippedBoth)
  }

  // Drop duplicate closing vertex before polygon clipping
  const poly =
    unwrapped.length > 3 &&
    Math.abs(last[0] - first[0]) < 1e-6 &&
    Math.abs(last[1] - first[1]) < 1e-6
      ? unwrapped.slice(0, -1)
      : unwrapped

  let minLng = Infinity
  let maxLng = -Infinity
  for (const pt of poly) {
    if (pt[0] < minLng) minLng = pt[0]
    if (pt[0] > maxLng) maxLng = pt[0]
  }

  const kStart = Math.floor((minLng - 180) / 360) + 1
  const kEnd = Math.ceil((maxLng + 180) / 360) - 1
  const paths: string[] = []

  for (let k = kStart; k <= kEnd; k++) {
    const offset = -360 * k
    const shifted: Array<[number, number]> = poly.map(([lng, lat]) => [lng + offset, lat])
    const clippedLeft = clipPolygonByLongitude(shifted, -180, true)
    const clipped = clipPolygonByLongitude(clippedLeft, 180, false)
    if (clipped.length >= 3) {
      paths.push(closedPolyToSvgPath(clipped))
    }
  }
  return paths.join(' ')
}

let cachedCountryPolygons: ParsedCountryPolygon[] | null = null

/**
 * Parses the statically bundled world-atlas TopoJSON once and caches both raw spherical rings
 * (used by 3D orthographic globe) and projected SVG paths (used by 2D vector maps).
 */
export function getWorldCountryFeatures(): readonly ParsedCountryPolygon[] {
  if (cachedCountryPolygons) return cachedCountryPolygons

  try {
    const topo = worldAtlasTopo as unknown as Topology<{
      countries: GeometryCollection<{ name?: string }>
    }>
    const fc = feature(topo, topo.objects.countries)
    const parsed: ParsedCountryPolygon[] = []

    for (let idx = 0; idx < fc.features.length; idx++) {
      const f = fc.features[idx]
      const rawId = f.id !== undefined && f.id !== null ? String(f.id).padStart(3, '0') : ''
      const name = f.properties?.name ?? ''
      const code =
        ISO_NUMERIC_TO_ALPHA2[rawId] ??
        NAME_TO_ALPHA2_FALLBACK[name] ??
        `X${idx}`

      const rings: number[][][] = []
      const geom = f.geometry
      if (geom?.type === 'Polygon') {
        for (const ring of geom.coordinates) {
          rings.push(ring)
        }
      } else if (geom?.type === 'MultiPolygon') {
        for (const poly of geom.coordinates) {
          for (const ring of poly) {
            rings.push(ring)
          }
        }
      }

      const pathParts = rings.map(ringToSvgPath).filter(Boolean)
      if (pathParts.length > 0) {
        parsed.push({
          id: `${code}-${idx}`,
          code,
          name,
          rings,
          svgPath: pathParts.join(' ')
        })
      }
    }

    cachedCountryPolygons = parsed
    return parsed
  } catch {
    cachedCountryPolygons = []
    return cachedCountryPolygons
  }
}

interface RegionViewport {
  x: number
  y: number
  w: number
  h: number
}

const REGION_VIEWPORTS: Readonly<Record<MapRegionPreset, RegionViewport>> = {
  world: { x: 0, y: 0, w: MAP_WIDTH, h: MAP_HEIGHT },
  china: { x: 695, y: 92, w: 198, h: 146 },
  asia: { x: 585, y: 55, w: 340, h: 270 },
  europe: { x: 455, y: 38, w: 175, h: 145 },
  americas: { x: 45, y: 20, w: 365, h: 430 },
  africa: { x: 430, y: 155, w: 225, h: 255 },
  oceania: { x: 790, y: 265, w: 205, h: 185 }
}

function starPath(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = []
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR
    const angle = (i * Math.PI) / 4 - Math.PI / 2
    const x = cx + r * Math.cos(angle)
    const y = cy + r * Math.sin(angle)
    pts.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`)
  }
  return pts.join(' ') + ' Z'
}

export function WorldVectorMap({
  highlightedCountries,
  countryFills,
  pins = [],
  arcs = [],
  region = 'world',
  height = 340,
  interactive = true,
  showGraticule = true,
  selectedCountryCode = null,
  selectedPinId = null,
  onCountryClick,
  onPinClick,
  locale,
  ariaLabel,
  className = ''
}: WorldVectorMapProps) {
  const isZh =
    locale !== undefined
      ? locale === 'zh-CN'
      : typeof document !== 'undefined' && document.documentElement.lang.startsWith('zh')
  const resolvedAriaLabel = ariaLabel ?? (isZh ? '世界矢量地图' : 'World map')
  const countries = useMemo(() => getWorldCountryFeatures(), [])
  const highlightedSet = useMemo(
    () => new Set((highlightedCountries ?? []).map((c) => c.toUpperCase())),
    [highlightedCountries]
  )

  const baseVp = REGION_VIEWPORTS[region] ?? REGION_VIEWPORTS.world
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [hoveredLabel, setHoveredLabel] = useState<string | null>(null)
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0
  })

  const viewW = baseVp.w / zoom
  const viewH = baseVp.h / zoom
  const maxPanX = Math.max(0, (MAP_WIDTH - viewW) / 2)
  const maxPanY = Math.max(0, (MAP_HEIGHT - viewH) / 2)
  const clampedPanX = Math.max(-maxPanX, Math.min(maxPanX, pan.x))
  const clampedPanY = Math.max(-maxPanY, Math.min(maxPanY, pan.y))
  const vx = Math.max(0, Math.min(MAP_WIDTH - viewW, baseVp.x + (baseVp.w - viewW) / 2 + clampedPanX))
  const vy = Math.max(0, Math.min(MAP_HEIGHT - viewH, baseVp.y + (baseVp.h - viewH) / 2 + clampedPanY))

  const scaleFactor = viewW / MAP_WIDTH

  const handleZoom = (factor: number) => {
    setZoom((z) => Math.max(1, Math.min(6, Number((z * factor).toFixed(2)))))
  }

  const handleReset = () => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }

  const handleWheel = (event: WheelEvent<SVGSVGElement>) => {
    if (!interactive) return
    if (event.ctrlKey || zoom > 1) {
      event.preventDefault()
      handleZoom(event.deltaY < 0 ? 1.2 : 1 / 1.2)
    }
  }

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (!interactive || zoom <= 1) return
    dragRef.current = {
      active: true,
      startX: event.clientX,
      startY: event.clientY,
      origX: clampedPanX,
      origY: clampedPanY
    }
  }

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return
    const dx = (event.clientX - dragRef.current.startX) * (viewW / 600)
    const dy = (event.clientY - dragRef.current.startY) * (viewH / Math.max(200, height))
    setPan({
      x: dragRef.current.origX - dx,
      y: dragRef.current.origY - dy
    })
  }

  const handlePointerUp = () => {
    dragRef.current.active = false
  }

  return (
    <div className={`as-map-frame ${className}`} style={{ height }}>
      <svg
        viewBox={`${vx.toFixed(1)} ${vy.toFixed(1)} ${viewW.toFixed(1)} ${viewH.toFixed(1)}`}
        preserveAspectRatio="xMidYMid meet"
        width="100%"
        height="100%"
        role="img"
        aria-label={resolvedAriaLabel}
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onPointerLeave={() => {
          handlePointerUp()
          setHoveredLabel(null)
        }}
        style={{ display: 'block', cursor: interactive && zoom > 1 ? 'grab' : 'default' }}
      >
        <defs>
          <filter id="as-star-glow" x="-60%" y="-60%" width="220%" height="220%">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Graticule lines */}
        {showGraticule ? (
          <g stroke="var(--as-map-grid)" strokeWidth={0.6 * scaleFactor} fill="none">
            {[-45, -23.5, 0, 23.5, 45, 66.5].map((lat) => {
              const [, y] = projectEquirectangular(lat, 0)
              return (
                <line
                  key={`lat-${lat}`}
                  x1={0}
                  y1={y}
                  x2={MAP_WIDTH}
                  y2={y}
                  strokeDasharray={lat === 0 ? '4 4' : undefined}
                />
              )
            })}
            {[-120, -60, 0, 60, 120].map((lng) => {
              const [x] = projectEquirectangular(0, lng)
              return <line key={`lng-${lng}`} x1={x} y1={0} x2={x} y2={MAP_HEIGHT} />
            })}
          </g>
        ) : null}

        {/* Country Polygons */}
        <g>
          {countries.map((country) => {
            const customFill = countryFills?.[country.code]
            const isHighlighted = highlightedSet.has(country.code)
            const isSelected = selectedCountryCode === country.code
            const fill =
              customFill ?? (isHighlighted ? 'var(--as-map-lit)' : 'var(--as-map-land)')
            const stroke = isSelected ? 'var(--as-gold-hi)' : 'var(--as-map-land-stroke)'
            const strokeWidth = (isSelected ? 1.5 : 0.55) * scaleFactor
            const clickable = Boolean(onCountryClick)

            return (
              <path
                key={country.id}
                d={country.svgPath}
                fill={fill}
                fillOpacity={customFill ? 0.88 : isHighlighted ? 0.82 : 0.94}
                stroke={stroke}
                strokeWidth={strokeWidth}
                className="as-country-path"
                data-country={country.code}
                data-clickable={clickable ? 'true' : 'false'}
                onMouseEnter={() => {
                  if (country.name) setHoveredLabel(country.name)
                }}
                onClick={() => {
                  if (onCountryClick && country.code.length === 2) {
                    onCountryClick(country.code)
                  }
                }}
              />
            )
          })}
        </g>

        {/* Flight / Resonance Arcs */}
        {arcs.length > 0 ? (
          <g fill="none">
            {arcs.map((arc) => {
              const [x1, y1] = projectEquirectangular(arc.fromLat, arc.fromLng)
              const [x2, y2] = projectEquirectangular(arc.toLat, arc.toLng)
              const mx = (x1 + x2) / 2
              const dist = Math.hypot(x2 - x1, y2 - y1)
              const my = (y1 + y2) / 2 - Math.min(85, dist * 0.22)
              return (
                <path
                  key={arc.id}
                  d={`M${x1.toFixed(1)},${y1.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`}
                  stroke={arc.color ?? 'var(--as-gold)'}
                  strokeWidth={1.6 * scaleFactor}
                  strokeOpacity={0.82}
                  strokeDasharray={arc.dashed === false ? undefined : `${5 * scaleFactor} ${4 * scaleFactor}`}
                  className={arc.dashed === false ? undefined : 'as-arc'}
                />
              )
            })}
          </g>
        ) : null}

        {/* Star / Dot Pins */}
        {pins.length > 0 ? (
          <g>
            {pins.map((pin) => {
              const [cx, cy] = projectEquirectangular(pin.lat, pin.lng)
              const isSelected = selectedPinId === pin.id
              const baseSize = pin.size === 'lg' ? 6.5 : pin.size === 'sm' ? 3.2 : 4.6
              const r = (isSelected ? baseSize * 1.35 : baseSize) * scaleFactor
              const pinColor = pin.color ?? (pin.lit === false ? 'var(--as-ink-2)' : 'var(--as-gold-hi)')
              const clickable = Boolean(onPinClick)

              return (
                <g
                  key={pin.id}
                  data-pin={pin.id}
                  style={{ cursor: clickable ? 'pointer' : 'default' }}
                  onMouseEnter={() => {
                    if (pin.label) {
                      setHoveredLabel(pin.sublabel ? `${pin.label} · ${pin.sublabel}` : pin.label)
                    }
                  }}
                  onClick={(event) => {
                    event.stopPropagation()
                    onPinClick?.(pin)
                  }}
                >
                  {/* Generous invisible hit area */}
                  <circle cx={cx} cy={cy} r={Math.max(10 * scaleFactor, r * 2.2)} fill="transparent" />

                  {pin.lit !== false ? (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r * 1.9}
                      fill={pinColor}
                      fillOpacity={isSelected ? 0.34 : 0.18}
                    />
                  ) : null}

                  {pin.shape === 'star' || (pin.shape === undefined && pin.lit !== false) ? (
                    <path
                      d={starPath(cx, cy, r * 1.25, r * 0.45)}
                      fill={pinColor}
                      filter={pin.lit !== false ? 'url(#as-star-glow)' : undefined}
                      className={pin.pulse ? 'as-star-pin' : undefined}
                    />
                  ) : pin.shape === 'ring' ? (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r}
                      fill="none"
                      stroke={pinColor}
                      strokeWidth={1.6 * scaleFactor}
                    />
                  ) : (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={r * 0.85}
                      fill={pinColor}
                      fillOpacity={pin.lit === false ? 0.58 : 0.95}
                      stroke="var(--as-bg)"
                      strokeWidth={0.7 * scaleFactor}
                    />
                  )}
                </g>
              )
            })}
          </g>
        ) : null}
      </svg>

      {hoveredLabel ? (
        <div
          style={{
            position: 'absolute',
            left: 10,
            bottom: 10,
            padding: '4px 10px',
            borderRadius: 999,
            background: 'color-mix(in srgb, var(--as-surface) 92%, transparent)',
            border: '1px solid var(--as-border)',
            fontSize: '0.78rem',
            fontWeight: 600,
            color: 'var(--as-ink)',
            pointerEvents: 'none',
            maxWidth: 'calc(100% - 76px)'
          }}
          className="as-truncate"
        >
          {hoveredLabel}
        </div>
      ) : null}

      {interactive ? (
        <div className="as-map-controls">
          <button
            type="button"
            className="as-icon-btn"
            onClick={() => handleZoom(1.4)}
            aria-label={isZh ? '放大地图' : 'Zoom in'}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="as-icon-btn"
            onClick={() => handleZoom(1 / 1.4)}
            aria-label={isZh ? '缩小地图' : 'Zoom out'}
          >
            <Minus size={16} aria-hidden="true" />
          </button>
          {zoom > 1 ? (
            <button
              type="button"
              className="as-icon-btn"
              onClick={handleReset}
              aria-label={isZh ? '重置地图视图' : 'Reset map view'}
            >
              <RotateCcw size={15} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
