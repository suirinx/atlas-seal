import { describe, expect, it } from 'vitest'
import {
  addDaysIso,
  calculateSchengen90180,
  computeMrzCheckDigit,
  computeVisaAlerts,
  parseAndValidateMrz,
  type VisaVaultItem
} from '../index'

describe('Schengen 90/180 rolling window engine', () => {
  it('calculates exact inclusive 180-day window and merges overlapping/adjacent stays', () => {
    const stays = [
      { entryDate: '2026-01-01', exitDate: '2026-01-20' }, // 20 days
      { entryDate: '2026-01-15', exitDate: '2026-01-30' }, // overlaps -> merged 01-01..01-30 = 30 days
      { entryDate: '2026-01-31', exitDate: '2026-02-09' } // adjacent -> merged 01-01..02-09 = 40 days
    ]

    const result = calculateSchengen90180(stays, '2026-05-01')
    expect(result.windowStart).toBe(addDaysIso('2026-05-01', -179))
    expect(result.windowEnd).toBe('2026-05-01')
    expect(result.mergedIntervals).toHaveLength(1)
    expect(result.usedDays).toBe(40)
    expect(result.remainingDays).toBe(50)
    expect(result.compliant).toBe(true)
    expect(result.overstayDays).toBe(0)
    expect(result.nextReleaseDate).toBe(addDaysIso('2026-01-01', 180))
    expect(result.nextReleaseDays).toBe(40)
  })

  it('handles leap-year 180-day roll-off boundary accurately to the single day', () => {
    // 2024 is a leap year (Feb has 29 days). Jan 1 + 179 days = Jun 28; Jan 1 + 180 days = Jun 29!
    const stays = [{ entryDate: '2024-01-01', exitDate: '2024-01-10' }] // 10 days

    const day180 = calculateSchengen90180(stays, '2024-06-28')
    expect(day180.windowStart).toBe('2024-01-01')
    expect(day180.usedDays).toBe(10)
    expect(day180.nextReleaseDate).toBe('2024-06-29')

    const day181 = calculateSchengen90180(stays, '2024-06-29')
    expect(day181.windowStart).toBe('2024-01-02')
    expect(day181.usedDays).toBe(9) // Jan 1 rolled off!
    expect(day181.remainingDays).toBe(81)
  })

  it('detects Schengen overstays cleanly when usedDays > 90', () => {
    const stays = [
      { entryDate: '2026-01-01', exitDate: '2026-02-28' }, // 59 days
      { entryDate: '2026-04-01', exitDate: '2026-05-10' } // 40 days -> total 99 days
    ]
    const result = calculateSchengen90180(stays, '2026-05-10')
    expect(result.usedDays).toBe(99)
    expect(result.remainingDays).toBe(0)
    expect(result.compliant).toBe(false)
    expect(result.overstayDays).toBe(9)
  })
})

describe('ICAO 9303 MRZ parser, Mod-10 check digits & OCR auto-correction', () => {
  const buildMrvA = (visa9: string, dob: string, exp: string) => {
    const l1 = 'V<FRALIN<<XINGYE<<<<<<<<<<<<<<<<<<<<<<<<<<<<'
    const l2 = (
      visa9 +
      computeMrzCheckDigit(visa9) +
      'CHN' +
      dob +
      computeMrzCheckDigit(dob) +
      'F' +
      exp +
      computeMrzCheckDigit(exp)
    ).padEnd(44, '<')
    return `${l1}\n${l2}`
  }

  const buildMrvB = (visa9: string, dob: string, exp: string) => {
    const l1 = 'VBJPNCHEN<<MING<<<<<<<<<<<<<<<<<<<<<'
    const l2 = (
      visa9 +
      computeMrzCheckDigit(visa9) +
      'CHN' +
      dob +
      computeMrzCheckDigit(dob) +
      'M' +
      exp +
      computeMrzCheckDigit(exp)
    ).padEnd(36, '<')
    return `${l1}\n${l2}`
  }

  it('parses valid MRV-A (44x2) and MRV-B (36x2) visas with exact Mod-10 verification', () => {
    const resA = parseAndValidateMrz(buildMrvA('FRA250891', '930618', '270615'))
    expect(resA.valid).toBe(true)
    expect(resA.format).toBe('MRV-A')
    expect(resA.issuingState).toBe('FRA')
    expect(resA.holderName).toBe('LIN XINGYE')
    expect(resA.visaNumber).toBe('FRA250891')
    expect(resA.birthDate).toBe('1993-06-18')
    expect(resA.expiryDate).toBe('2027-06-15')
    expect(resA.checkDigits).toEqual({
      visaNumberValid: true,
      birthDateValid: true,
      expiryDateValid: true
    })

    const resB = parseAndValidateMrz(buildMrvB('JP8831042', '951102', '300310'))
    expect(resB.valid).toBe(true)
    expect(resB.format).toBe('MRV-B')
    expect(resB.issuingState).toBe('JPN')
    expect(resB.holderName).toBe('CHEN MING')
    expect(resB.birthDate).toBe('1995-11-02')
    expect(resB.expiryDate).toBe('2030-03-10')
  })

  it('auto-repairs common OCR confusions (O/0, I/1, B/8, S/5) verified by Mod-10', () => {
    const clean = buildMrvA('FRA250891', '930618', '270615')
    const [l1, l2] = clean.split('\n')
    // Inject OCR errors: '0'->'O' in visaNumber, '1'->'I' in birthDate, '5'->'S' in expiryDate, '8'->'B' in check/digits
    const noisyL1 = l1.replace('LIN', 'L1N')
    const noisyL2 =
      l2.slice(0, 5) +
      'O' + // was '0' in FRA250891
      l2.slice(6, 13) +
      '93O6I8' + // was '930618'
      l2.slice(19, 21) +
      '27O6IS' + // was '270615'
      l2.slice(27)

    const parsed = parseAndValidateMrz(`${noisyL1}\n${noisyL2}`)
    expect(parsed.valid).toBe(true)
    expect(parsed.holderName).toBe('LIN XINGYE')
    expect(parsed.visaNumber).toBe('FRA250891')
    expect(parsed.birthDate).toBe('1993-06-18')
    expect(parsed.expiryDate).toBe('2027-06-15')
    expect(parsed.correctionsApplied.length).toBeGreaterThanOrEqual(4)
  })

  it('rejects unrecoverable check digit corruption cleanly', () => {
    const clean = buildMrvA('FRA250891', '930618', '270615')
    const [l1, l2] = clean.split('\n')
    const wrongCheck = String((Number(l2[9]) + 3) % 10)
    const badL2 = l2.slice(0, 9) + wrongCheck + l2.slice(10)
    const parsed = parseAndValidateMrz(`${l1}\n${badL2}`)
    expect(parsed.valid).toBe(false)
    expect(parsed.checkDigits.visaNumberValid).toBe(false)
    expect(parsed.errors.length).toBeGreaterThan(0)
  })
})

describe('Visa & passport expiry alerts', () => {
  const makeVisa = (id: string, title: string, expiryDate: string): VisaVaultItem => ({
    id,
    countryCode: 'FR',
    cardStyle: 'schengen',
    title,
    category: 'tourist',
    entryType: 'multiple',
    issueDate: '2025-01-01',
    expiryDate,
    isSchengen: true,
    entriesUsed: 0,
    stays: [],
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z'
  })

  it('generates sorted alerts for expired, 7d, 30d, 90d visas and 180d passport', () => {
    const asOf = '2026-06-01'
    const visas = [
      makeVisa('v-far', 'Far Visa', '2027-01-01'), // > 90d -> ignored
      makeVisa('v-90', 'Notice Visa', '2026-08-15'), // 75d -> notice_90d
      makeVisa('v-30', 'Soon Visa', '2026-06-25'), // 24d -> soon_30d
      makeVisa('v-7', 'Urgent Visa', '2026-06-05'), // 4d -> urgent_7d
      makeVisa('v-exp', 'Expired Visa', '2026-05-20') // -12d -> expired
    ]

    const alerts = computeVisaAlerts(visas, '2026-10-01', asOf) // passport 122d -> passport_180d
    expect(alerts.map((a) => a.severity)).toEqual([
      'expired',
      'urgent_7d',
      'soon_30d',
      'notice_90d',
      'passport_180d'
    ])
  })
})
