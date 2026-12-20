import { describe, expect, it } from 'vitest'
import {
  PRIVACY_CANARY_DIGITS,
  PRIVACY_CANARY_MINOR,
  PRIVACY_MASK_TEXT,
  computeTotalMinor,
  createDefaultSnapshot,
  formatExportSummary,
  formatMinorCurrency,
  generateEntityId,
  isValidWorkbenchSnapshot,
  parseAmountToMinor
} from './index'

describe('@shared-ts-app/core domain & privacy invariants', () => {
  it('parses decimal amounts into exact integer minor units and rejects empty/negative strings', () => {
    expect(parseAmountToMinor('')).toBeNull()
    expect(parseAmountToMinor('   ')).toBeNull()
    expect(parseAmountToMinor('-5')).toBeNull()
    expect(parseAmountToMinor('12.345')).toBeNull()
    expect(parseAmountToMinor('0')).toBe(0)
    expect(parseAmountToMinor('19.99')).toBe(1999)
    expect(parseAmountToMinor('8362517')).toBe(PRIVACY_CANARY_MINOR)
  })

  it('masks synthetic privacy canary 8362517 across formatting and export summary', () => {
    const snap = createDefaultSnapshot()
    expect(formatMinorCurrency(PRIVACY_CANARY_MINOR, false)).toContain('8,362,517.00')
    expect(formatMinorCurrency(PRIVACY_CANARY_MINOR, true)).toBe(PRIVACY_MASK_TEXT)

    const maskedExport = formatExportSummary(snap, true)
    expect(maskedExport).not.toContain(PRIVACY_CANARY_DIGITS)
    expect(maskedExport).not.toContain('8,362,517')
  })

  it('validates snapshot structure and generates unique IDs', () => {
    const snap = createDefaultSnapshot()
    expect(isValidWorkbenchSnapshot(snap)).toBe(true)
    expect(computeTotalMinor(snap.records)).toBe(24800000 + PRIVACY_CANARY_MINOR)
    expect(isValidWorkbenchSnapshot({ schemaVersion: 1, records: 'broken' })).toBe(false)

    const ids = new Set(Array.from({ length: 40 }, () => generateEntityId('rec')))
    expect(ids.size).toBe(40)
  })
})
