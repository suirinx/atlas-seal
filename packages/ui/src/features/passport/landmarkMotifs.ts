/**
 * Original procedural landmark motifs drawn as stroke paths inside a 100 x 100 box.
 * Each motif is generic, geometric line art (no traced photos, no third-party artwork).
 */
export const LANDMARK_MOTIFS: Record<string, readonly string[]> = {
  pagoda: [
    'M50 12 L50 20',
    'M30 30 Q50 18 70 30 L64 30 L64 40 L36 40 L36 30 Z',
    'M24 52 Q50 38 76 52 L68 52 L68 64 L32 64 L32 52 Z',
    'M18 78 Q50 62 82 78 L72 78 L72 90 L28 90 L28 78 Z',
    'M46 90 L46 82 L54 82 L54 90'
  ],
  skyline: [
    'M10 90 L90 90',
    'M16 90 L16 58 L26 58 L26 90',
    'M30 90 L30 40 L40 34 L40 90',
    'M44 90 L44 22 L50 12 L56 22 L56 90',
    'M60 90 L60 46 L72 46 L72 90',
    'M76 90 L76 62 L86 62 L86 90',
    'M48 34 L52 34 M48 46 L52 46 M48 58 L52 58'
  ],
  tower: [
    'M50 8 L50 20',
    'M44 20 L56 20 L54 34 L46 34 Z',
    'M46 34 L42 70 L58 70 L54 34',
    'M38 70 L62 70 L66 90 L34 90 Z',
    'M43 50 L57 50'
  ],
  wave: [
    'M8 60 Q20 40 32 56 Q44 72 56 52 Q68 32 80 50 Q88 60 94 52',
    'M8 74 Q20 56 32 70 Q44 84 56 66 Q68 50 80 66 Q88 74 94 68',
    'M56 52 Q60 36 74 38 Q66 42 68 50',
    'M8 86 L94 86'
  ],
  bridge: [
    'M6 70 L94 70',
    'M6 70 Q50 30 94 70',
    'M24 70 L24 52 M38 70 L38 44 M50 70 L50 42 M62 70 L62 44 M76 70 L76 52',
    'M14 70 L14 88 M86 70 L86 88',
    'M6 88 Q30 82 50 88 Q70 94 94 88'
  ],
  harbor: [
    'M10 78 L90 78',
    'M28 78 L34 64 L70 64 L76 78',
    'M44 64 L44 40 L60 64',
    'M44 40 L44 30',
    'M70 30 L70 64 M70 30 L82 30 L82 40 L70 40',
    'M10 88 Q30 82 50 88 Q70 94 90 88'
  ],
  garden: [
    'M50 50 m -26 0 a 26 26 0 1 0 52 0 a 26 26 0 1 0 -52 0',
    'M30 50 Q40 40 50 50 Q60 60 70 50',
    'M12 88 L88 88',
    'M18 88 Q24 72 34 76 M82 88 Q76 70 66 76',
    'M50 24 L50 18 M50 82 L50 76'
  ],
  gate: [
    'M14 36 L86 36 L80 28 L20 28 Z',
    'M20 36 L20 90 M80 36 L80 90',
    'M20 52 L80 52',
    'M40 90 L40 64 Q50 54 60 64 L60 90',
    'M10 90 L90 90'
  ],
  bamboo: [
    'M34 92 L34 10 M34 30 L36 30 M34 52 L36 52 M34 74 L36 74',
    'M58 92 L58 20 M58 42 L60 42 M58 66 L60 66',
    'M34 30 Q20 24 14 30 M34 52 Q48 44 56 46 M58 42 Q72 34 82 38 M58 66 Q74 62 80 70'
  ],
  mountain: [
    'M6 86 L36 36 L52 60 L66 42 L94 86 Z',
    'M30 46 L36 36 L42 46 L38 44 L34 48 Z',
    'M6 86 L94 86'
  ],
  lake: [
    'M8 52 L30 28 L44 44 L58 22 L92 52',
    'M8 64 Q30 58 50 64 Q70 70 92 64',
    'M16 74 Q34 70 50 74 Q66 78 84 74',
    'M26 84 Q40 80 50 84 Q60 88 74 84'
  ],
  peak: [
    'M8 88 L50 14 L92 88 Z',
    'M38 36 L50 14 L62 36 L56 32 L50 40 L44 32 Z',
    'M24 88 L50 50 L76 88'
  ],
  vase: [
    'M40 12 L60 12 M42 12 L42 22 Q22 40 30 66 Q36 86 50 90 Q64 86 70 66 Q78 40 58 22 L58 12',
    'M32 48 Q50 56 68 48',
    'M34 66 Q50 72 66 66',
    'M44 34 Q50 40 56 34'
  ],
  flower: [
    'M50 50 m -8 0 a 8 8 0 1 0 16 0 a 8 8 0 1 0 -16 0',
    'M50 42 Q40 20 50 12 Q60 20 50 42',
    'M58 50 Q80 40 88 50 Q80 60 58 50',
    'M50 58 Q60 80 50 88 Q40 80 50 58',
    'M42 50 Q20 60 12 50 Q20 40 42 50'
  ],
  palm: [
    'M50 90 Q46 60 54 36',
    'M54 36 Q36 24 18 34 M54 36 Q66 18 84 24 M54 36 Q76 34 90 50 M54 36 Q38 40 28 58 M54 36 Q52 18 40 10',
    'M20 90 L84 90'
  ],
  palace: [
    'M10 40 L90 40 L80 30 L20 30 Z',
    'M50 20 L50 30',
    'M16 40 L16 84 M30 40 L30 84 M44 40 L44 84 M56 40 L56 84 M70 40 L70 84 M84 40 L84 84',
    'M8 84 L92 84 L92 92 L8 92 Z'
  ],
  desert: [
    'M4 80 Q26 60 48 76 Q70 92 96 70',
    'M4 92 Q30 80 56 90 Q76 96 96 88',
    'M74 34 m -10 0 a 10 10 0 1 0 20 0 a 10 10 0 1 0 -20 0',
    'M28 70 L28 50 M28 58 L22 54 M28 56 L34 50'
  ],
  arch: [
    'M16 90 L16 38 Q50 4 84 38 L84 90',
    'M30 90 L30 46 Q50 22 70 46 L70 90',
    'M8 90 L92 90',
    'M16 38 L84 38'
  ],
  tent: [
    'M10 84 L50 18 L90 84 Z',
    'M50 18 L50 84',
    'M40 84 L50 62 L60 84',
    'M50 18 L50 10 L60 13 L50 16'
  ],
  dome: [
    'M22 60 Q22 24 50 22 Q78 24 78 60 Z',
    'M50 22 L50 10 M46 12 L54 12',
    'M16 60 L84 60 L84 90 L16 90 Z',
    'M30 90 L30 72 M42 90 L42 72 M58 90 L58 72 M70 90 L70 72'
  ],
  aurora: [
    'M8 60 Q24 20 40 48 Q56 76 72 30 Q82 10 94 36',
    'M8 72 Q24 40 40 62 Q56 86 72 48 Q82 30 94 54',
    'M20 18 L21 20 M60 14 L61 16 M84 22 L85 24',
    'M6 90 L36 70 L54 82 L72 66 L94 90'
  ],
  tram: [
    'M24 30 L76 30 Q82 30 82 36 L82 76 L18 76 L18 36 Q18 30 24 30 Z',
    'M26 40 L42 40 L42 54 L26 54 Z M48 40 L74 40 L74 54 L48 54 Z',
    'M30 76 L30 84 M70 76 L70 84',
    'M50 30 L42 14 L58 14',
    'M10 88 L90 88'
  ],
  food: [
    'M16 56 Q50 96 84 56 Z',
    'M12 56 L88 56',
    'M36 44 Q30 34 38 26 M50 44 Q44 32 52 22 M64 44 Q58 34 66 26',
    'M70 20 L30 52 M78 26 L36 54'
  ],
  torii: [
    'M10 24 Q50 14 90 24 L88 32 Q50 24 12 32 Z',
    'M18 42 L82 42',
    'M26 30 L22 90 M74 30 L78 90',
    'M50 30 L50 42'
  ],
  castle: [
    'M14 90 L14 40 L22 40 L22 46 L30 46 L30 40 L38 40 L38 90',
    'M62 90 L62 40 L70 40 L70 46 L78 46 L78 40 L86 40 L86 90',
    'M38 56 L62 56 L62 90',
    'M44 90 L44 72 Q50 64 56 72 L56 90',
    'M50 56 L50 30 L64 34 L50 38'
  ],
  snowflake: [
    'M50 10 L50 90 M15 30 L85 70 M15 70 L85 30',
    'M42 18 L50 26 L58 18 M42 82 L50 74 L58 82',
    'M18 40 L28 36 L24 26 M82 60 L72 64 L76 74',
    'M18 60 L28 64 L24 74 M82 40 L72 36 L76 26'
  ],
  temple: [
    'M8 42 L50 16 L92 42 Z',
    'M14 42 L86 42 L86 48 L14 48 Z',
    'M22 48 L22 84 M36 48 L36 84 M50 48 L50 84 M64 48 L64 84 M78 48 L78 84',
    'M8 84 L92 84 L92 92 L8 92 Z'
  ],
  eiffel: [
    'M50 8 L50 16',
    'M47 16 L53 16 L60 50 L40 50 Z',
    'M36 50 L64 50',
    'M40 50 L26 90 M60 50 L74 90',
    'M34 70 Q50 58 66 70',
    'M20 90 L80 90'
  ],
  pyramid: [
    'M8 86 L44 22 L80 86 Z',
    'M44 22 L56 86',
    'M60 86 L76 56 L92 86',
    'M84 22 m -6 0 a 6 6 0 1 0 12 0 a 6 6 0 1 0 -12 0'
  ],
  safari: [
    'M10 88 L90 88',
    'M30 88 L32 50 Q34 36 30 24 M30 24 Q34 18 40 22',
    'M60 88 Q58 62 70 54 Q86 50 88 64 L88 88',
    'M20 46 Q30 30 44 40 Q56 30 66 42 Q40 42 20 46 Z'
  ],
  sail: [
    'M50 12 L50 74',
    'M50 14 L84 70 L50 70 Z',
    'M48 22 L20 66 L48 66',
    'M14 78 L86 78 L76 88 L24 88 Z'
  ]
}

const FALLBACK = [
  'M50 14 L58 40 L86 40 L64 56 L72 84 L50 68 L28 84 L36 56 L14 40 L42 40 Z'
]

export function getMotifPaths(key: string | undefined): readonly string[] {
  if (!key) return FALLBACK
  return LANDMARK_MOTIFS[key] ?? FALLBACK
}

/** Vector emblems for custom commemorative stamps. */
export const CUSTOM_EMBLEMS: Record<string, readonly string[]> = {
  star: FALLBACK,
  compass: [
    'M50 50 m -34 0 a 34 34 0 1 0 68 0 a 34 34 0 1 0 -68 0',
    'M50 18 L58 50 L50 82 L42 50 Z',
    'M18 50 L50 44 L82 50 L50 56 Z'
  ],
  plane: [
    'M50 10 Q56 14 56 26 L56 42 L88 60 L88 68 L56 58 L56 78 L66 86 L66 90 L50 86 L34 90 L34 86 L44 78 L44 58 L12 68 L12 60 L44 42 L44 26 Q44 14 50 10 Z'
  ],
  heart: ['M50 84 Q14 58 14 36 Q14 18 32 18 Q44 18 50 30 Q56 18 68 18 Q86 18 86 36 Q86 58 50 84 Z'],
  moon: ['M62 14 Q30 20 30 50 Q30 80 62 86 Q36 92 22 70 Q10 50 22 30 Q36 8 62 14 Z', 'M72 30 L74 34 M80 50 L82 54'],
  lantern: [
    'M44 12 L56 12 M50 12 L50 20',
    'M36 24 Q24 50 36 76 L64 76 Q76 50 64 24 Z',
    'M38 24 L62 24 M36 76 L64 76',
    'M50 24 L50 76 M42 26 Q36 50 42 74 M58 26 Q64 50 58 74',
    'M46 76 L46 88 M54 76 L54 88'
  ],
  mountain: LANDMARK_MOTIFS.mountain,
  wave: LANDMARK_MOTIFS.wave,
  pagoda: LANDMARK_MOTIFS.pagoda,
  aurora: LANDMARK_MOTIFS.aurora,
  palm: LANDMARK_MOTIFS.palm,
  sail: LANDMARK_MOTIFS.sail
}

export const CUSTOM_EMBLEM_KEYS = Object.keys(CUSTOM_EMBLEMS)

export function getEmblemPaths(key: string | undefined): readonly string[] {
  if (!key) return FALLBACK
  return CUSTOM_EMBLEMS[key] ?? LANDMARK_MOTIFS[key] ?? FALLBACK
}
