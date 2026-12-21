import {
  ATLAS_SEAL_APP_ID,
  CURRENT_SNAPSHOT_SCHEMA_VERSION,
  type AtlasSealSnapshot,
  type EncryptedPayloadBlob,
  type UserProfile
} from './types'

export { ATLAS_SEAL_APP_ID, CURRENT_SNAPSHOT_SCHEMA_VERSION, type AtlasSealSnapshot }

export const PRIVACY_CANARY_DIGITS = '8362517'
export const PRIVACY_MASK_TEXT = '•••••••'

export function generateEntityId(prefix = 'id'): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `${prefix}-${globalThis.crypto.randomUUID()}`
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function createEmptySnapshot(overrides?: Partial<UserProfile>): AtlasSealSnapshot {
  const now = new Date().toISOString()
  return {
    schemaVersion: CURRENT_SNAPSHOT_SCHEMA_VERSION,
    appId: ATLAS_SEAL_APP_ID,
    updatedAt: now,
    profile: {
      displayName: '星旅人',
      motto: '以星为印，篆刻山海',
      homeCountryCode: 'CN',
      homeCity: '上海',
      homeCoords: { lat: 31.2304, lng: 121.4737 },
      passportNationality: 'CN',
      locale: 'zh-CN',
      theme: 'nocturne',
      privacyMode: false,
      passportCover: 'navy',
      ceremonyStyle: 'classic_press',
      avatarAccent: '#E5B95C',
      createdAt: now,
      updatedAt: now,
      ...overrides
    },
    privacyZones: [],
    visits: [],
    tracks: [],
    trips: [],
    passport: {
      coverTheme: overrides?.passportCover ?? 'navy',
      ceremonyStyle: overrides?.ceremonyStyle ?? 'classic_press',
      customStamps: [],
      pinnedStampIds: [],
      stampedDatesByTargetId: {}
    },
    visaVault: {
      pinEnabled: false,
      records: []
    },
    mustVisit: {
      checkins: {},
      wishlistIds: [],
      customSpots: [],
      lastSeenLitIds: []
    },
    friends: [],
    blindBox: {
      tickets: [],
      drawsByDate: {}
    },
    mediaMeta: {}
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const VALID_PASSPORT_NATIONALITIES = new Set<string>([
  'CN',
  'HK',
  'MO',
  'TW',
  'US',
  'JP',
  'KR',
  'EU',
  'SG',
  'MY'
])

const SAFE_ATTACHMENT_MEDIA_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/
const FORBIDDEN_MEDIA_ID_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype'])
const VALID_VISA_ATTACHMENT_MIMES = new Set<string>([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp'
])

function isValidVisaAttachmentMeta(value: unknown): boolean {
  if (!isObject(value)) return false
  if (
    typeof value.mediaId !== 'string' ||
    !SAFE_ATTACHMENT_MEDIA_ID_RE.test(value.mediaId) ||
    FORBIDDEN_MEDIA_ID_KEYS.has(value.mediaId)
  ) {
    return false
  }
  if (
    typeof value.fileName !== 'string' ||
    value.fileName.trim().length === 0 ||
    value.fileName.length > 180 ||
    /[\x00-\x1f\x7f]/.test(value.fileName)
  ) {
    return false
  }
  if (typeof value.mimeType !== 'string' || !VALID_VISA_ATTACHMENT_MIMES.has(value.mimeType)) {
    return false
  }
  if (
    typeof value.sizeBytes !== 'number' ||
    !Number.isFinite(value.sizeBytes) ||
    value.sizeBytes <= 0
  ) {
    return false
  }
  if (typeof value.uploadedAt !== 'string' || value.uploadedAt.length === 0) {
    return false
  }
  if (value.encrypted !== undefined) {
    if (
      !isObject(value.encrypted) ||
      value.encrypted.alg !== 'AES-256-GCM' ||
      typeof value.encrypted.ivBase64 !== 'string' ||
      value.encrypted.ivBase64.length === 0
    ) {
      return false
    }
  }
  return true
}

function isEncryptedBlob(value: unknown): value is EncryptedPayloadBlob {
  if (!isObject(value)) return false
  return (
    value.alg === 'AES-256-GCM' &&
    typeof value.ivBase64 === 'string' &&
    value.ivBase64.length > 0 &&
    typeof value.ciphertextBase64 === 'string' &&
    value.ciphertextBase64.length > 0
  )
}

export function isValidAtlasSealSnapshot(value: unknown): value is AtlasSealSnapshot {
  if (!isObject(value)) return false
  if (value.schemaVersion !== CURRENT_SNAPSHOT_SCHEMA_VERSION) return false
  if (value.appId !== ATLAS_SEAL_APP_ID) return false
  if (typeof value.updatedAt !== 'string' || value.updatedAt.length === 0) return false

  const profile = value.profile
  if (!isObject(profile)) return false
  if (typeof profile.displayName !== 'string') return false
  if (typeof profile.homeCountryCode !== 'string' || profile.homeCountryCode.length < 2) return false
  if (
    typeof profile.passportNationality !== 'string' ||
    !VALID_PASSPORT_NATIONALITIES.has(profile.passportNationality)
  ) {
    return false
  }
  if (profile.passportArchiveNo !== undefined && typeof profile.passportArchiveNo !== 'string') {
    return false
  }
  if (profile.locale !== 'zh-CN' && profile.locale !== 'en-US') return false
  if (profile.theme !== 'nocturne' && profile.theme !== 'parchment') return false
  if (typeof profile.privacyMode !== 'boolean') return false

  if (!Array.isArray(value.privacyZones)) return false
  if (!Array.isArray(value.visits)) return false
  if (!Array.isArray(value.tracks)) return false
  if (!Array.isArray(value.trips)) return false
  if (!Array.isArray(value.friends)) return false

  for (const visit of value.visits) {
    if (!isObject(visit)) return false
    if (typeof visit.id !== 'string' || typeof visit.countryCode !== 'string') return false
    if (typeof visit.lat !== 'number' || !Number.isFinite(visit.lat)) return false
    if (typeof visit.lng !== 'number' || !Number.isFinite(visit.lng)) return false
    if (typeof visit.arrivedAt !== 'string') return false
  }

  for (const zone of value.privacyZones) {
    if (!isObject(zone)) return false
    if (typeof zone.id !== 'string' || typeof zone.label !== 'string') return false
    if (typeof zone.lat !== 'number' || !Number.isFinite(zone.lat)) return false
    if (typeof zone.lng !== 'number' || !Number.isFinite(zone.lng)) return false
    if (typeof zone.radiusKm !== 'number' || zone.radiusKm < 0) return false
  }

  if (!isObject(value.passport) || !Array.isArray(value.passport.customStamps)) return false

  const visaVault = value.visaVault
  if (!isObject(visaVault) || typeof visaVault.pinEnabled !== 'boolean' || !Array.isArray(visaVault.records)) {
    return false
  }
  if (visaVault.pinEnabled) {
    if (
      typeof visaVault.pinSaltBase64 !== 'string' ||
      !isEncryptedBlob(visaVault.wrappedDekByPin) ||
      typeof visaVault.recoverySaltBase64 !== 'string' ||
      !isEncryptedBlob(visaVault.wrappedDekByRecovery)
    ) {
      return false
    }
  }
  for (const rec of visaVault.records) {
    if (!isObject(rec)) return false
    if (typeof rec.id !== 'string' || typeof rec.countryCode !== 'string') return false
    if (typeof rec.issueDate !== 'string' || typeof rec.expiryDate !== 'string') return false
    if (rec.encryptedSensitive !== undefined && !isEncryptedBlob(rec.encryptedSensitive)) {
      return false
    }
    if (rec.attachment !== undefined && !isValidVisaAttachmentMeta(rec.attachment)) {
      return false
    }
  }

  const mustVisit = value.mustVisit
  if (
    !isObject(mustVisit) ||
    !isObject(mustVisit.checkins) ||
    !Array.isArray(mustVisit.wishlistIds) ||
    !Array.isArray(mustVisit.customSpots)
  ) {
    return false
  }

  const blindBox = value.blindBox
  if (!isObject(blindBox) || !Array.isArray(blindBox.tickets) || !isObject(blindBox.drawsByDate)) {
    return false
  }

  if (!isObject(value.mediaMeta)) return false

  return true
}
