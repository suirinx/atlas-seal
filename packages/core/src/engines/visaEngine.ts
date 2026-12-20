import { addDaysIso, diffDaysIso, isoDateToUtcDay, utcDayToIsoDate } from '../geo'
import type {
  MrzParseResult,
  SchengenCalculationResult,
  VisaAlert,
  VisaStayRecord,
  VisaVaultItem
} from '../types'

interface NumericInterval {
  start: number
  end: number
}

/**
 * Exact EU Schengen 90/180-day rolling window calculator.
 * For any reference date `asOfDate` (YYYY-MM-DD), evaluates the inclusive 180-day
 * window `[asOfDate - 179 days, asOfDate]`, merges overlapping or adjacent stays,
 * and computes used days, remaining allowance, compliance, and next roll-off release date.
 */
export function calculateSchengen90180(
  stays: readonly Pick<VisaStayRecord, 'entryDate' | 'exitDate'>[],
  asOfDate: string
): SchengenCalculationResult {
  const windowEndDay = isoDateToUtcDay(asOfDate)
  const windowStartDay = windowEndDay - 179

  const normalized: NumericInterval[] = []
  for (const stay of stays) {
    if (!stay.entryDate || !stay.exitDate) continue
    let s = isoDateToUtcDay(stay.entryDate)
    let e = isoDateToUtcDay(stay.exitDate)
    if (e < s) {
      const tmp = s
      s = e
      e = tmp
    }
    // Clip to inclusive 180-day rolling window
    const clippedStart = Math.max(s, windowStartDay)
    const clippedEnd = Math.min(e, windowEndDay)
    if (clippedStart <= clippedEnd) {
      normalized.push({ start: clippedStart, end: clippedEnd })
    }
  }

  normalized.sort((a, b) => a.start - b.start || a.end - b.end)

  // Merge overlapping or directly adjacent intervals
  const merged: NumericInterval[] = []
  for (const item of normalized) {
    const prev = merged[merged.length - 1]
    if (!prev || item.start > prev.end + 1) {
      merged.push({ ...item })
    } else if (item.end > prev.end) {
      prev.end = item.end
    }
  }

  let usedDays = 0
  const mergedIntervals = merged.map((interval) => {
    const days = interval.end - interval.start + 1
    usedDays += days
    return {
      start: utcDayToIsoDate(interval.start),
      end: utcDayToIsoDate(interval.end),
      days
    }
  })

  const remainingDays = Math.max(0, 90 - usedDays)
  const overstayDays = Math.max(0, usedDays - 90)
  const compliant = usedDays <= 90

  // Earliest stay day in the window rolls off the rolling window at `start + 180`.
  const firstInterval = merged[0]
  const nextReleaseDate = firstInterval ? utcDayToIsoDate(firstInterval.start + 180) : null
  const nextReleaseDays = firstInterval ? firstInterval.end - firstInterval.start + 1 : 0

  return {
    asOfDate: utcDayToIsoDate(windowEndDay),
    windowStart: utcDayToIsoDate(windowStartDay),
    windowEnd: utcDayToIsoDate(windowEndDay),
    usedDays,
    remainingDays,
    compliant,
    overstayDays,
    nextReleaseDate,
    nextReleaseDays,
    mergedIntervals
  }
}

/* ========================= ICAO 9303 MRZ Parser ========================= */

const MRZ_WEIGHTS = [7, 3, 1] as const

export function mrzCharValue(ch: string): number {
  if (ch === '<') return 0
  const code = ch.charCodeAt(0)
  if (code >= 48 && code <= 57) return code - 48
  if (code >= 65 && code <= 90) return code - 55
  return 0
}

export function computeMrzCheckDigit(field: string): string {
  let sum = 0
  for (let i = 0; i < field.length; i += 1) {
    sum += mrzCharValue(field[i]) * MRZ_WEIGHTS[i % 3]
  }
  return String(sum % 10)
}

const OCR_TO_DIGIT: Record<string, string> = {
  O: '0',
  Q: '0',
  D: '0',
  I: '1',
  L: '1',
  Z: '2',
  S: '5',
  G: '6',
  B: '8'
}

const OCR_TO_ALPHA: Record<string, string> = {
  '0': 'O',
  '1': 'I',
  '2': 'Z',
  '5': 'S',
  '8': 'B'
}

function fixNumericField(raw: string, fieldName: string, corrections: string[]): string {
  let out = ''
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if (ch >= '0' && ch <= '9') {
      out += ch
    } else if (OCR_TO_DIGIT[ch]) {
      const rep = OCR_TO_DIGIT[ch]
      corrections.push(`${fieldName}[${i}]: ${ch}->${rep}`)
      out += rep
    } else {
      out += ch
    }
  }
  return out
}

function fixAlphaField(raw: string, fieldName: string, corrections: string[]): string {
  let out = ''
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i]
    if ((ch >= 'A' && ch <= 'Z') || ch === '<') {
      out += ch
    } else if (OCR_TO_ALPHA[ch]) {
      const rep = OCR_TO_ALPHA[ch]
      corrections.push(`${fieldName}[${i}]: ${ch}->${rep}`)
      out += rep
    } else {
      out += '<'
    }
  }
  return out
}

function attemptVisaNumberAutoFix(
  field: string,
  checkChar: string,
  corrections: string[]
): { field: string; checkDigit: string; valid: boolean } {
  const fixedCheck = OCR_TO_DIGIT[checkChar] ?? checkChar
  if (fixedCheck !== checkChar) {
    corrections.push(`visaNumber.check: ${checkChar}->${fixedCheck}`)
  }

  if (computeMrzCheckDigit(field) === fixedCheck) {
    return { field, checkDigit: fixedCheck, valid: true }
  }

  // Context-aware OCR repair for visa numbers:
  // - Prefix positions (0..2) may have digits misread from letters (0->O, 1->I, 8->B, 5->S)
  // - Serial body positions (>= 2) commonly have letters misread from digits (O->0, I->1, B->8, S->5)
  // Never blindly flip valid trailing digits into letters to forge a match for a corrupted check digit.
  const candidatesForIndex = (i: number, ch: string): string | null => {
    if (i < 2 && OCR_TO_ALPHA[ch]) return OCR_TO_ALPHA[ch]
    if (i >= 2 && OCR_TO_DIGIT[ch]) return OCR_TO_DIGIT[ch]
    return null
  }

  // Try single-character directional OCR correction
  for (let i = 0; i < field.length; i += 1) {
    const rep = candidatesForIndex(i, field[i])
    if (!rep) continue
    const candidate = field.slice(0, i) + rep + field.slice(i + 1)
    if (computeMrzCheckDigit(candidate) === fixedCheck) {
      corrections.push(`visaNumber[${i}]: ${field[i]}->${rep}`)
      return { field: candidate, checkDigit: fixedCheck, valid: true }
    }
  }

  // Try applying all directional OCR-letter-to-digit fixes in numeric body if multiple OCR errors occurred
  let bulkCandidate = ''
  const bulkLog: string[] = []
  for (let i = 0; i < field.length; i += 1) {
    const rep = candidatesForIndex(i, field[i])
    if (rep) {
      bulkCandidate += rep
      bulkLog.push(`visaNumber[${i}]: ${field[i]}->${rep}`)
    } else {
      bulkCandidate += field[i]
    }
  }
  if (bulkLog.length > 1 && computeMrzCheckDigit(bulkCandidate) === fixedCheck) {
    corrections.push(...bulkLog)
    return { field: bulkCandidate, checkDigit: fixedCheck, valid: true }
  }

  return { field, checkDigit: fixedCheck, valid: false }
}

function validateNumericCheckDigit(
  field: string,
  checkChar: string,
  fieldName: string,
  corrections: string[]
): { field: string; checkDigit: string; valid: boolean } {
  const fixedCheck = OCR_TO_DIGIT[checkChar] ?? checkChar
  if (fixedCheck !== checkChar) {
    corrections.push(`${fieldName}.check: ${checkChar}->${fixedCheck}`)
  }
  return {
    field,
    checkDigit: fixedCheck,
    valid: /^\d+$/.test(field) && /^\d$/.test(fixedCheck) && computeMrzCheckDigit(field) === fixedCheck
  }
}

function parseMrzYyMmDd(yymmdd: string, kind: 'birth' | 'expiry'): string | undefined {
  if (!/^\d{6}$/.test(yymmdd)) return undefined
  const yy = Number.parseInt(yymmdd.slice(0, 2), 10)
  const mm = Number.parseInt(yymmdd.slice(2, 4), 10)
  const dd = Number.parseInt(yymmdd.slice(4, 6), 10)
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return undefined
  const currentYy = new Date().getUTCFullYear() % 100
  const century =
    kind === 'birth'
      ? yy > currentYy
        ? 1900
        : 2000
      : yy >= 80
        ? 1900
        : 2000
  const year = century + yy
  return `${year.toString().padStart(4, '0')}-${mm.toString().padStart(2, '0')}-${dd.toString().padStart(2, '0')}`
}

/**
 * Parses and validates ICAO 9303 MRV-A (44x2) and MRV-B (36x2) visa machine-readable zones.
 * Automatically repairs common OCR character confusions (O/0, I/1, B/8, S/5) verified by Mod-10 check digits.
 */
export function parseAndValidateMrz(rawText: string): MrzParseResult {
  const errors: string[] = []
  const correctionsApplied: string[] = []

  const cleanedLines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim().replace(/\s+/g, '').toUpperCase())
    .filter((line) => line.length > 0)

  if (cleanedLines.length < 2) {
    return {
      valid: false,
      format: 'UNKNOWN',
      correctedLine1: cleanedLines[0] ?? '',
      correctedLine2: cleanedLines[1] ?? '',
      correctionsApplied,
      checkDigits: { visaNumberValid: false, birthDateValid: false, expiryDateValid: false },
      errors: ['MRZ must contain 2 lines']
    }
  }

  // Pick the two most MRZ-like lines (longest >= 34 chars)
  const rawLine1 = cleanedLines[0]
  const rawLine2 = cleanedLines[1]

  let format: 'MRV-A' | 'MRV-B' | 'UNKNOWN' = 'UNKNOWN'
  let targetLen = 44
  if (rawLine1.length >= 40 || rawLine2.length >= 40) {
    format = 'MRV-A'
    targetLen = 44
  } else if (rawLine1.length >= 34 && rawLine2.length >= 34) {
    format = 'MRV-B'
    targetLen = 36
  } else {
    return {
      valid: false,
      format: 'UNKNOWN',
      correctedLine1: rawLine1,
      correctedLine2: rawLine2,
      correctionsApplied,
      checkDigits: { visaNumberValid: false, birthDateValid: false, expiryDateValid: false },
      errors: [`Unsupported MRZ line lengths: ${rawLine1.length}, ${rawLine2.length}`]
    }
  }

  const l1Padded = rawLine1.padEnd(targetLen, '<').slice(0, targetLen)
  const l2Padded = rawLine2.padEnd(targetLen, '<').slice(0, targetLen)

  // Line 1: [0..1] doc type, [2..4] issuing state, [5..end] SURNAME<<GIVEN<NAMES
  const docType = fixAlphaField(l1Padded.slice(0, 2), 'docType', correctionsApplied)
  const issuingState = fixAlphaField(l1Padded.slice(2, 5), 'issuingState', correctionsApplied)
  const nameRaw = fixAlphaField(l1Padded.slice(5), 'holderName', correctionsApplied)
  const correctedLine1 = docType + issuingState + nameRaw

  const [surnameRaw = '', givenRaw = ''] = nameRaw.split('<<')
  const surname = surnameRaw.replace(/<+/g, ' ').trim()
  const givenNames = givenRaw.replace(/<+/g, ' ').trim()
  const holderName = [surname, givenNames].filter(Boolean).join(' ')

  // Line 2 layout (identical first 28 chars for both MRV-A and MRV-B):
  // 0..8 visa number (9), 9 check digit, 10..12 nationality (3),
  // 13..18 birth date (6), 19 check digit, 20 sex (1),
  // 21..26 expiry date (6), 27 check digit, 28..end optional data
  const visaFixed = attemptVisaNumberAutoFix(
    l2Padded.slice(0, 9),
    l2Padded[9],
    correctionsApplied
  )
  const nationality = fixAlphaField(l2Padded.slice(10, 13), 'nationality', correctionsApplied)
  const birthRaw = fixNumericField(l2Padded.slice(13, 19), 'birthDate', correctionsApplied)
  const birthCheck = validateNumericCheckDigit(birthRaw, l2Padded[19], 'birthDate', correctionsApplied)
  const rawSex = l2Padded[20]
  const sex: 'M' | 'F' | 'X' = rawSex === 'M' ? 'M' : rawSex === 'F' ? 'F' : 'X'
  const expiryRaw = fixNumericField(l2Padded.slice(21, 27), 'expiryDate', correctionsApplied)
  const expiryCheck = validateNumericCheckDigit(expiryRaw, l2Padded[27], 'expiryDate', correctionsApplied)
  const optionalData = l2Padded.slice(28).replace(/<+$/g, '')

  const correctedLine2 =
    visaFixed.field +
    visaFixed.checkDigit +
    nationality +
    birthCheck.field +
    birthCheck.checkDigit +
    (sex === 'X' ? '<' : sex) +
    expiryCheck.field +
    expiryCheck.checkDigit +
    l2Padded.slice(28)

  if (!visaFixed.valid) errors.push('Invalid visa number Mod-10 check digit')
  if (!birthCheck.valid) errors.push('Invalid birth date Mod-10 check digit')
  if (!expiryCheck.valid) errors.push('Invalid expiry date Mod-10 check digit')

  const birthDate = parseMrzYyMmDd(birthCheck.field, 'birth')
  const expiryDate = parseMrzYyMmDd(expiryCheck.field, 'expiry')
  if (!birthDate) errors.push('Malformed birth date')
  if (!expiryDate) errors.push('Malformed expiry date')

  const valid =
    visaFixed.valid &&
    birthCheck.valid &&
    expiryCheck.valid &&
    Boolean(birthDate) &&
    Boolean(expiryDate)

  return {
    valid,
    format,
    correctedLine1,
    correctedLine2,
    correctionsApplied,
    documentType: docType.replace(/</g, ''),
    issuingState: issuingState.replace(/</g, ''),
    surname,
    givenNames,
    holderName,
    visaNumber: visaFixed.field.replace(/<+$/g, ''),
    nationality: nationality.replace(/</g, ''),
    birthDate,
    sex,
    expiryDate,
    optionalData,
    checkDigits: {
      visaNumberValid: visaFixed.valid,
      birthDateValid: birthCheck.valid,
      expiryDateValid: expiryCheck.valid
    },
    errors
  }
}

/* ========================= Visa & Passport Alerts ========================= */

export function computeVisaAlerts(
  visas: readonly VisaVaultItem[],
  passportExpiryDate?: string,
  asOfDate: string = new Date().toISOString().slice(0, 10)
): VisaAlert[] {
  const alerts: VisaAlert[] = []

  if (passportExpiryDate && /^\d{4}-\d{2}-\d{2}/.test(passportExpiryDate)) {
    const daysRemaining = diffDaysIso(asOfDate, passportExpiryDate)
    if (daysRemaining <= 0) {
      alerts.push({
        id: 'alert-passport-expired',
        targetType: 'passport',
        severity: 'expired',
        daysRemaining,
        expiryDate: passportExpiryDate.slice(0, 10),
        titleZh: '护照已过期',
        titleEn: 'Passport Expired',
        messageZh: `护照已于 ${passportExpiryDate.slice(0, 10)} 过期，请尽快换发。`,
        messageEn: `Your passport expired on ${passportExpiryDate.slice(0, 10)}. Please renew before traveling.`
      })
    } else if (daysRemaining <= 180) {
      alerts.push({
        id: 'alert-passport-180d',
        targetType: 'passport',
        severity: 'passport_180d',
        daysRemaining,
        expiryDate: passportExpiryDate.slice(0, 10),
        titleZh: '护照有效期不足 6 个月',
        titleEn: 'Passport Valid Under 6 Months',
        messageZh: `护照还剩 ${daysRemaining} 天到期（${passportExpiryDate.slice(0, 10)}），多数国家要求入境时护照剩余有效期不少于 6 个月。`,
        messageEn: `Your passport expires in ${daysRemaining} days (${passportExpiryDate.slice(0, 10)}). Most destinations require at least 6 months validity.`
      })
    }
  }

  for (const visa of visas) {
    if (!/^\d{4}-\d{2}-\d{2}/.test(visa.expiryDate)) continue
    const daysRemaining = diffDaysIso(asOfDate, visa.expiryDate)
    if (daysRemaining > 90) continue

    let severity: VisaAlert['severity']
    let titleZh: string
    let titleEn: string
    let messageZh: string
    let messageEn: string

    if (daysRemaining <= 0) {
      severity = 'expired'
      titleZh = `${visa.title} 已过期`
      titleEn = `${visa.title} Expired`
      messageZh = `已于 ${visa.expiryDate.slice(0, 10)} 到期。`
      messageEn = `Expired on ${visa.expiryDate.slice(0, 10)}.`
    } else if (daysRemaining <= 7) {
      severity = 'urgent_7d'
      titleZh = `${visa.title} 即将到期`
      titleEn = `${visa.title} Expires Soon`
      messageZh = `仅剩 ${daysRemaining} 天到期（${visa.expiryDate.slice(0, 10)}）。`
      messageEn = `Only ${daysRemaining} day(s) remaining (${visa.expiryDate.slice(0, 10)}).`
    } else if (daysRemaining <= 30) {
      severity = 'soon_30d'
      titleZh = `${visa.title} 30 天内到期`
      titleEn = `${visa.title} Expiring Within 30 Days`
      messageZh = `剩余 ${daysRemaining} 天有效期（至 ${visa.expiryDate.slice(0, 10)}）。`
      messageEn = `${daysRemaining} days remaining until ${visa.expiryDate.slice(0, 10)}.`
    } else {
      severity = 'notice_90d'
      titleZh = `${visa.title} 90 天到期提醒`
      titleEn = `${visa.title} 90-Day Notice`
      messageZh = `剩余 ${daysRemaining} 天有效期（至 ${visa.expiryDate.slice(0, 10)}），可提前规划续签。`
      messageEn = `${daysRemaining} days remaining until ${visa.expiryDate.slice(0, 10)}. Consider planning renewal.`
    }

    alerts.push({
      id: `alert-visa-${visa.id}`,
      targetType: 'visa',
      visaId: visa.id,
      severity,
      daysRemaining,
      expiryDate: visa.expiryDate.slice(0, 10),
      titleZh,
      titleEn,
      messageZh,
      messageEn
    })
  }

  alerts.sort((a, b) => a.daysRemaining - b.daysRemaining)
  return alerts
}

export { addDaysIso }
