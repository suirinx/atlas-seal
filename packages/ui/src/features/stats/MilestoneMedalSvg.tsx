import type { MedalTier } from '@atlas-seal/core'

/**
 * Bespoke tiered milestone medal (Bronze / Silver / Gold / Platinum) rendered as pure SVG.
 * Each medal combines a tier-colored scalloped rim, a ribbon, and a hand-drawn glyph keyed by `iconKey`.
 */

const TIER_PALETTE: Record<MedalTier, { rim: string; rimDark: string; face: string; glyph: string; ribbonA: string; ribbonB: string }> = {
  none: { rim: '#6B7280', rimDark: '#374151', face: '#1F2937', glyph: '#9CA3AF', ribbonA: '#4B5563', ribbonB: '#374151' },
  bronze: { rim: '#C98A4B', rimDark: '#7A4B1E', face: '#3A2413', glyph: '#F0C9A0', ribbonA: '#8E3B2E', ribbonB: '#5E2219' },
  silver: { rim: '#D7DDE4', rimDark: '#7D8792', face: '#2A3039', glyph: '#F4F7FA', ribbonA: '#2F4B7C', ribbonB: '#1D3157' },
  gold: { rim: '#E5B95C', rimDark: '#8A6420', face: '#2C2110', glyph: '#FCE7B0', ribbonA: '#C83E2B', ribbonB: '#8C2518' },
  platinum: { rim: '#BFE9F2', rimDark: '#4F8FA0', face: '#0E2530', glyph: '#E8FBFF', ribbonA: '#5B3FA8', ribbonB: '#3A2577' }
}

function glyphPath(iconKey: string): string {
  switch (iconKey) {
    case 'globe':
      return 'M0,-14 A14,14 0 1,0 0.01,-14 M-14,0 H14 M0,-14 C-8,-6 -8,6 0,14 M0,-14 C8,-6 8,6 0,14'
    case 'compass':
      return 'M0,-15 L5,0 L0,15 L-5,0 Z M-15,0 L0,-4 L15,0 L0,4 Z'
    case 'stamp':
      return 'M-10,-14 H10 V2 H-10 Z M-14,2 H14 V8 H-14 Z M-12,12 H12'
    case 'building':
      return 'M-12,14 V-4 H-4 V14 M-4,14 V-14 H6 V14 M6,14 V-2 H12 V14 M-15,14 H15'
    case 'pin':
      return 'M0,15 C-10,3 -11,-3 -11,-5 A11,11 0 0,1 11,-5 C11,-3 10,3 0,15 Z M0,-9 A4,4 0 1,0 0.01,-9'
    case 'route':
      return 'M-13,12 C-13,0 13,6 13,-6 M-13,12 A3,3 0 1,0 -12.9,12 M13,-10 A3,3 0 1,0 13.1,-10'
    case 'orbit':
      return 'M0,-6 A6,6 0 1,0 0.01,-6 M-15,4 C-15,-8 15,-12 15,-2 C15,8 -15,12 -15,4 Z'
    case 'luggage':
      return 'M-10,-6 H10 V14 H-10 Z M-5,-6 V-12 H5 V-6 M-4,-1 V9 M4,-1 V9'
    case 'star':
      return 'M0,-15 L4.4,-4.6 L15,-4.6 L6.5,2.6 L9.3,14 L0,7.2 L-9.3,14 L-6.5,2.6 L-15,-4.6 L-4.4,-4.6 Z'
    case 'sparkles':
      return 'M-4,-14 L-1,-5 L8,-2 L-1,1 L-4,10 L-7,1 L-16,-2 L-7,-5 Z M10,4 L11.5,8.5 L16,10 L11.5,11.5 L10,16 L8.5,11.5 L4,10 L8.5,8.5 Z'
    case 'award':
      return 'M0,-15 A9,9 0 1,0 0.01,-15 M-6,1 L-9,15 L0,10 L9,15 L6,1'
    case 'badge':
      return 'M0,-15 L11,-9 V3 C11,9 5,13 0,15 C-5,13 -11,9 -11,3 V-9 Z M-5,0 L-1,4 L6,-4'
    case 'layers':
      return 'M0,-14 L15,-6 L0,2 L-15,-6 Z M-15,0 L0,8 L15,0 M-15,6 L0,14 L15,6'
    case 'pen':
      return 'M-12,14 L-10,6 L6,-10 L10,-6 L-6,10 Z M3,-7 L7,-3 M-12,14 L-6,10'
    case 'shield':
      return 'M0,-15 L12,-10 V0 C12,8 6,13 0,15 C-6,13 -12,8 -12,0 V-10 Z M0,-9 V9 M-7,0 H7'
    case 'mountain':
      return 'M-16,13 L-5,-8 L1,2 L6,-4 L16,13 Z M-8,-2 L-5,-8 L-2,-2'
    case 'north':
      return 'M0,-15 L8,10 L0,4 L-8,10 Z M-6,-15 V-7 M-6,-15 L6,-7 M6,-15 V-7'
    case 'south':
      return 'M0,15 L8,-10 L0,-4 L-8,-10 Z M-4,8 A3,3 0 1,1 0,10 A3,3 0 1,0 4,13'
    case 'waves':
      return 'M-15,-6 C-10,-12 -5,0 0,-6 C5,-12 10,0 15,-6 M-15,2 C-10,-4 -5,8 0,2 C5,-4 10,8 15,2 M-15,10 C-10,4 -5,16 0,10 C5,4 10,16 15,10'
    case 'ticket':
      return 'M-15,-8 H15 V-3 A3,3 0 0,0 15,3 V8 H-15 V3 A3,3 0 0,0 -15,-3 Z M-4,-8 V8'
    case 'camera':
      return 'M-15,-6 H-7 L-4,-11 H4 L7,-6 H15 V12 H-15 Z M0,-2 A6,6 0 1,0 0.01,-2'
    case 'activity':
      return 'M-16,0 H-8 L-4,-11 L2,11 L6,0 H16'
    case 'calendar':
      return 'M-13,-9 H13 V13 H-13 Z M-13,-3 H13 M-7,-14 V-6 M7,-14 V-6 M-6,4 H-2 M2,4 H6 M-6,9 H-2'
    default:
      return 'M0,-12 A12,12 0 1,0 0.01,-12'
  }
}

export interface MilestoneMedalSvgProps {
  tier: MedalTier
  iconKey: string
  size?: number
  title: string
  progressPercent?: number
}

export function MilestoneMedalSvg({ tier, iconKey, size = 88, title, progressPercent = 0 }: MilestoneMedalSvgProps) {
  const p = TIER_PALETTE[tier]
  const gid = `medal-${iconKey}-${tier}`
  const scallops = Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * Math.PI * 2
    return `${(Math.cos(a) * 33).toFixed(2)},${(Math.sin(a) * 33).toFixed(2)}`
  })
  const ringR = 38
  const ringLen = 2 * Math.PI * ringR
  const clamped = Math.max(0, Math.min(100, progressPercent))
  return (
    <svg width={size} height={size} viewBox="-50 -50 100 100" role="img" aria-label={title}>
      <title>{title}</title>
      <defs>
        <radialGradient id={`${gid}-rim`} cx="35%" cy="30%" r="80%">
          <stop offset="0%" stopColor={p.glyph} />
          <stop offset="45%" stopColor={p.rim} />
          <stop offset="100%" stopColor={p.rimDark} />
        </radialGradient>
        <linearGradient id={`${gid}-shine`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" stopOpacity={tier === 'none' ? 0 : 0.35} />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M-14,20 L-22,48 L-12,42 L-6,50 L0,24 Z" fill={p.ribbonA} />
      <path d="M14,20 L22,48 L12,42 L6,50 L0,24 Z" fill={p.ribbonB} />
      <circle r={ringR} fill="none" stroke={p.rimDark} strokeOpacity="0.35" strokeWidth="3" />
      {tier !== 'platinum' && clamped > 0 ? (
        <circle
          r={ringR}
          fill="none"
          stroke={p.rim}
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={`${(ringLen * clamped) / 100} ${ringLen}`}
          transform="rotate(-90)"
        />
      ) : null}
      {tier === 'platinum' ? <circle r={ringR} fill="none" stroke={p.rim} strokeWidth="3" /> : null}
      <polygon points={scallops.join(' ')} fill={`url(#${gid}-rim)`} />
      <circle r="31" fill={`url(#${gid}-rim)`} stroke={p.rimDark} strokeWidth="1" />
      <circle r="25" fill={p.face} stroke={p.rim} strokeWidth="1.2" />
      <g transform="scale(0.95)">
        <path
          d={glyphPath(iconKey)}
          fill="none"
          stroke={p.glyph}
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={tier === 'none' ? 0.55 : 1}
        />
      </g>
      <circle r="31" fill={`url(#${gid}-shine)`} />
    </svg>
  )
}

export const MEDAL_TIER_LABEL: Record<MedalTier, { zh: string; en: string }> = {
  none: { zh: '未解锁', en: 'Locked' },
  bronze: { zh: '铜章', en: 'Bronze' },
  silver: { zh: '银章', en: 'Silver' },
  gold: { zh: '金章', en: 'Gold' },
  platinum: { zh: '铂金章', en: 'Platinum' }
}
