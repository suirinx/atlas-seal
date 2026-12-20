import type { GeoPoint } from './types'

export const EARTH_RADIUS_KM = 6371.0088
export const EARTH_CIRCUMFERENCE_KM = 40075
export const CHINA_SPAN_KM = 5200

export function toRadians(deg: number): number {
  return (deg * Math.PI) / 180
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = toRadians(lat2 - lat1)
  const dLng = toRadians(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
  return EARTH_RADIUS_KM * c
}

export function computePathDistanceKm(points: readonly GeoPoint[]): number {
  if (points.length < 2) return 0
  let total = 0
  for (let i = 1; i < points.length; i += 1) {
    total += haversineKm(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng)
  }
  return Math.round(total * 100) / 100
}

/** Parse YYYY-MM-DD (or ISO timestamp prefix) into a UTC midnight epoch day integer. */
export function isoDateToUtcDay(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim())
  if (!match) {
    throw new Error(`Invalid ISO date string: ${dateStr}`)
  }
  const year = Number.parseInt(match[1], 10)
  const month = Number.parseInt(match[2], 10)
  const day = Number.parseInt(match[3], 10)
  const ms = Date.UTC(year, month - 1, day)
  return Math.floor(ms / 86_400_000)
}

export function utcDayToIsoDate(utcDay: number): string {
  const d = new Date(utcDay * 86_400_000)
  const yyyy = d.getUTCFullYear().toString().padStart(4, '0')
  const mm = (d.getUTCMonth() + 1).toString().padStart(2, '0')
  const dd = d.getUTCDate().toString().padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

export function addDaysIso(dateStr: string, deltaDays: number): string {
  return utcDayToIsoDate(isoDateToUtcDay(dateStr) + deltaDays)
}

export function diffDaysIso(startDateStr: string, endDateStr: string): number {
  return isoDateToUtcDay(endDateStr) - isoDateToUtcDay(startDateStr)
}

export function extractIsoDate(isoOrDate: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(isoOrDate.trim())
  return match ? match[1] : isoOrDate.slice(0, 10)
}

export function extractHourKey(isoOrDate: string): string | null {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2})/.exec(isoOrDate.trim())
  if (!match) return null
  return `${match[1]}T${match[2]}`
}
