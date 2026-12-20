export interface LedgerRecord {
  id: string
  label: string
  category: string
  /** Stored as exact integer minor units (e.g. cents) to avoid IEEE-754 rounding drift. */
  amountMinor: number
  updatedAt: string
}

export interface WorkbenchSnapshot {
  schemaVersion: 1
  records: LedgerRecord[]
}

export const PRIVACY_CANARY_DIGITS = '8362517'
export const PRIVACY_CANARY_MINOR = 836251700 // 8,362,517.00
export const PRIVACY_MASK_TEXT = '•••••••'

export function createDefaultSnapshot(): WorkbenchSnapshot {
  return {
    schemaVersion: 1,
    records: [
      {
        id: 'rec-core',
        label: '核心储备账户',
        category: '储备',
        amountMinor: 24800000,
        updatedAt: '2026-01-15'
      },
      {
        id: 'rec-canary',
        label: '主资金池',
        category: '配置',
        amountMinor: PRIVACY_CANARY_MINOR,
        updatedAt: '2026-01-15'
      }
    ]
  }
}

export function generateEntityId(prefix = 'rec'): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Strictly parses a non-negative decimal amount string into integer minor units (100x).
 * Rejects empty/whitespace strings so "" NEVER coerces to 0.
 */
export function parseAmountToMinor(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === '' || !/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    return null
  }
  const [wholePart, fracPart = ''] = trimmed.split('.')
  const whole = Number.parseInt(wholePart, 10)
  const frac = Number.parseInt(fracPart.padEnd(2, '0'), 10)
  const minor = whole * 100 + frac
  if (!Number.isSafeInteger(minor) || minor < 0) return null
  return minor
}

export function formatMinorCurrency(amountMinor: number, privacyMode: boolean, symbol = '¥'): string {
  if (privacyMode) return PRIVACY_MASK_TEXT
  const major = amountMinor / 100
  return `${symbol}${major.toLocaleString('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`
}

export function computeTotalMinor(records: readonly LedgerRecord[]): number {
  return records.reduce((acc, r) => acc + r.amountMinor, 0)
}

export function isValidWorkbenchSnapshot(value: unknown): value is WorkbenchSnapshot {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<WorkbenchSnapshot>
  if (candidate.schemaVersion !== 1 || !Array.isArray(candidate.records)) return false
  return candidate.records.every(
    (item) =>
      typeof item === 'object' &&
      item !== null &&
      typeof item.id === 'string' &&
      item.id.length > 0 &&
      typeof item.label === 'string' &&
      typeof item.category === 'string' &&
      typeof item.amountMinor === 'number' &&
      Number.isSafeInteger(item.amountMinor) &&
      item.amountMinor >= 0 &&
      typeof item.updatedAt === 'string'
  )
}

export function formatExportSummary(snapshot: WorkbenchSnapshot, privacyMode: boolean): string {
  const header = privacyMode ? 'Summary (Privacy Masked)' : 'Summary'
  const lines = snapshot.records.map(
    (r) => `${r.label} [${r.category}]: ${formatMinorCurrency(r.amountMinor, privacyMode)}`
  )
  return [header, ...lines].join('\n')
}
