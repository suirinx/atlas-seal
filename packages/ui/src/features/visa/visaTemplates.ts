import {
  SCHENGEN_COUNTRY_CODES,
  computeMrzCheckDigit,
  type MrzParseResult,
  type VisaAttachmentMimeType,
  type VisaCardStyle,
  type VisaCategory,
  type VisaEntryType
} from '@atlas-seal/core'

export const VISA_CARD_STYLES: readonly VisaCardStyle[] = [
  'us',
  'schengen',
  'jp',
  'uk',
  'ca',
  'au_nz',
  'kr',
  'generic'
]

export const VISA_CATEGORIES: readonly VisaCategory[] = [
  'tourist',
  'business',
  'student',
  'work',
  'transit',
  'residence',
  'evisa',
  'other'
]

export const VISA_ENTRY_TYPES: readonly VisaEntryType[] = ['single', 'double', 'multiple']

export function isSchengenCountry(code: string): boolean {
  return SCHENGEN_COUNTRY_CODES.has(code.toUpperCase())
}

export function inferCardStyle(countryCode: string): VisaCardStyle {
  const cc = countryCode.toUpperCase()
  if (cc === 'US') return 'us'
  if (cc === 'JP') return 'jp'
  if (cc === 'GB') return 'uk'
  if (cc === 'CA') return 'ca'
  if (cc === 'AU' || cc === 'NZ') return 'au_nz'
  if (cc === 'KR') return 'kr'
  if (isSchengenCountry(cc)) return 'schengen'
  return 'generic'
}

export const DEFAULT_COUNTRY_BY_STYLE: Record<VisaCardStyle, string> = {
  us: 'US',
  schengen: 'FR',
  jp: 'JP',
  uk: 'GB',
  ca: 'CA',
  au_nz: 'AU',
  kr: 'KR',
  generic: 'TH'
}

/** ICAO 9303 three-letter issuing state codes (incl. 'D' for Germany) to ISO alpha-2. */
const ALPHA3_TO_ALPHA2: Record<string, string> = {
  USA: 'US', JPN: 'JP', GBR: 'GB', CAN: 'CA', AUS: 'AU', NZL: 'NZ', KOR: 'KR', CHN: 'CN',
  HKG: 'HK', MAC: 'MO', TWN: 'TW', SGP: 'SG', MYS: 'MY', THA: 'TH', VNM: 'VN', IDN: 'ID',
  PHL: 'PH', IND: 'IN', ARE: 'AE', TUR: 'TR', RUS: 'RU', BRA: 'BR', MEX: 'MX', ARG: 'AR',
  ZAF: 'ZA', EGY: 'EG', D: 'DE', DEU: 'DE', FRA: 'FR', ITA: 'IT', ESP: 'ES', PRT: 'PT',
  NLD: 'NL', BEL: 'BE', LUX: 'LU', AUT: 'AT', CHE: 'CH', CZE: 'CZ', POL: 'PL', HUN: 'HU',
  GRC: 'GR', SWE: 'SE', NOR: 'NO', DNK: 'DK', FIN: 'FI', ISL: 'IS', EST: 'EE', LVA: 'LV',
  LTU: 'LT', SVK: 'SK', SVN: 'SI', HRV: 'HR', MLT: 'MT', LIE: 'LI', BGR: 'BG', ROU: 'RO',
  IRL: 'IE', KHM: 'KH', LAO: 'LA', MMR: 'MM', NPL: 'NP', LKA: 'LK', QAT: 'QA', SAU: 'SA',
  ISR: 'IL', JOR: 'JO', MAR: 'MA', KEN: 'KE', TZA: 'TZ', CHL: 'CL', PER: 'PE', COL: 'CO'
}

export function alpha3ToAlpha2(code: string | undefined): string {
  if (!code) return ''
  const key = code.replace(/</g, '').toUpperCase()
  if (key.length === 2) return key
  return ALPHA3_TO_ALPHA2[key] ?? ''
}

export interface MrzFieldDiagnostic {
  key: 'visaNumber' | 'birthDate' | 'expiryDate'
  raw: string
  found: string
  expected: string
  valid: boolean
}

/** Recomputes Mod-10 check digits on the corrected MRZ line 2 for badge display. */
export function buildMrzDiagnostics(result: MrzParseResult): MrzFieldDiagnostic[] {
  const l2 = result.correctedLine2
  if (l2.length < 28) return []
  const fields: Array<[MrzFieldDiagnostic['key'], number, number, boolean]> = [
    ['visaNumber', 0, 9, result.checkDigits.visaNumberValid],
    ['birthDate', 13, 6, result.checkDigits.birthDateValid],
    ['expiryDate', 21, 6, result.checkDigits.expiryDateValid]
  ]
  return fields.map(([key, start, len, valid]) => {
    const raw = l2.slice(start, start + len)
    let expected = '?'
    try {
      expected = computeMrzCheckDigit(raw)
    } catch {
      expected = '?'
    }
    return { key, raw, found: l2[start + len] ?? '?', expected, valid }
  })
}

export function todayIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function isIsoDate(value: string | undefined): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const a = Date.UTC(+fromIso.slice(0, 4), +fromIso.slice(5, 7) - 1, +fromIso.slice(8, 10))
  const b = Date.UTC(+toIso.slice(0, 4), +toIso.slice(5, 7) - 1, +toIso.slice(8, 10))
  return Math.round((b - a) / 86_400_000)
}

/** Formats ISO date to visa-style `DD MMM YYYY` (en) or `YYYY年MM月DD日` (zh). */
export function formatVisaDate(iso: string | undefined, locale: 'zh-CN' | 'en-US'): string {
  if (!isIsoDate(iso)) return '—'
  if (locale === 'zh-CN') return `${iso.slice(0, 4)}年${iso.slice(5, 7)}月${iso.slice(8, 10)}日`
  const months = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
  return `${iso.slice(8, 10)} ${months[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`
}

const EXT_BY_ATTACHMENT_MIME: Record<VisaAttachmentMimeType, string> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
}

const ALLOWED_EXTS_BY_ATTACHMENT_MIME: Record<VisaAttachmentMimeType, readonly string[]> = {
  'application/pdf': ['pdf'],
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/webp': ['webp']
}

/**
 * Sanitizes an uploaded visa document filename while preserving readable characters
 * and strictly enforcing a canonical extension matching the verified MIME type.
 */
export function sanitizeAttachmentFileName(
  rawName: string | undefined,
  mimeType: VisaAttachmentMimeType
): string {
  const ext = EXT_BY_ATTACHMENT_MIME[mimeType]
  const allowedExts = ALLOWED_EXTS_BY_ATTACHMENT_MIME[mimeType]
  const cleaned = (rawName ?? '')
    .split(/[\\/]/)
    .pop()
    ?.replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/[<>:"|?*]/g, '_')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)

  if (!cleaned) {
    return `visa-document.${ext}`
  }

  const lastDot = cleaned.lastIndexOf('.')
  const rawExt = lastDot > 0 ? cleaned.slice(lastDot + 1).toLowerCase() : ''
  if (rawExt && allowedExts.includes(rawExt)) {
    return cleaned
  }
  const stem = (lastDot > 0 ? cleaned.slice(0, lastDot) : cleaned)
    .replace(/\.+$/, '')
    .trim()
    .slice(0, Math.max(1, 119 - ext.length))
  return `${stem || 'visa-document'}.${ext}`
}

/** Formats attachment byte size cleanly for display. */
export function formatAttachmentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

/** Short canonical format label for a visa attachment MIME type. */
export function formatAttachmentMimeBadge(mimeType: VisaAttachmentMimeType): string {
  switch (mimeType) {
    case 'application/pdf':
      return 'PDF'
    case 'image/jpeg':
      return 'JPEG'
    case 'image/png':
      return 'PNG'
    case 'image/webp':
      return 'WEBP'
  }
}
