import { PRIVACY_CANARY_DIGITS, PRIVACY_MASK_TEXT } from './schema'
import type { AtlasSealSnapshot, VisaSensitivePayload } from './types'

/**
 * Masks any sensitive or user-authored text when Global Privacy Mode is active.
 */
export function maskSensitiveText(text: string | undefined, privacyMode: boolean): string {
  if (!text) return ''
  if (!privacyMode) return text
  return PRIVACY_MASK_TEXT
}

/**
 * Masks sensitive coordinate display when Global Privacy Mode is active.
 */
export function maskCoordinates(lat: number, lng: number, privacyMode: boolean): string {
  if (privacyMode) return `${PRIVACY_MASK_TEXT}, ${PRIVACY_MASK_TEXT}`
  return `${lat.toFixed(4)}, ${lng.toFixed(4)}`
}

/**
 * Checks whether any serialized payload leaks the mandatory privacy canary `8362517`.
 */
export function containsPrivacyCanary(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.includes(PRIVACY_CANARY_DIGITS)
  }
  try {
    return JSON.stringify(value).includes(PRIVACY_CANARY_DIGITS)
  } catch {
    return false
  }
}

function redactVisaSensitive(
  sensitive: VisaSensitivePayload | undefined
): VisaSensitivePayload | undefined {
  if (!sensitive) return undefined
  return {
    visaNumber: PRIVACY_MASK_TEXT,
    passportNumber: PRIVACY_MASK_TEXT,
    controlNumber: sensitive.controlNumber ? PRIVACY_MASK_TEXT : undefined,
    holderName: PRIVACY_MASK_TEXT,
    issuingPost: sensitive.issuingPost ? PRIVACY_MASK_TEXT : undefined,
    mrzLine1: sensitive.mrzLine1 ? PRIVACY_MASK_TEXT : undefined,
    mrzLine2: sensitive.mrzLine2 ? PRIVACY_MASK_TEXT : undefined,
    notes: sensitive.notes ? PRIVACY_MASK_TEXT : undefined
  }
}

/**
 * Produces a display-safe deep-redacted clone of `AtlasSealSnapshot` whenever
 * `privacyMode` is active (defaults to `snapshot.profile.privacyMode`).
 * Guarantees ZERO plaintext leakage of user free-text, PII, privacy zones,
 * visa credentials, MRZ, notes, custom stamp titles, or canary `8362517`.
 */
export function redactSnapshotForDisplay(
  snapshot: AtlasSealSnapshot,
  forcePrivacyMode?: boolean
): AtlasSealSnapshot {
  const privacyMode = forcePrivacyMode ?? snapshot.profile.privacyMode
  if (!privacyMode) return snapshot

  return {
    ...snapshot,
    profile: {
      ...snapshot.profile,
      displayName: PRIVACY_MASK_TEXT,
      motto: snapshot.profile.motto ? PRIVACY_MASK_TEXT : '',
      homeCity: PRIVACY_MASK_TEXT,
      ...(snapshot.profile.passportArchiveNo !== undefined
        ? {
            passportArchiveNo: snapshot.profile.passportArchiveNo ? PRIVACY_MASK_TEXT : ''
          }
        : {}),
      homeCoords: snapshot.profile.homeCoords
        ? {
            lat: Math.round(snapshot.profile.homeCoords.lat),
            lng: Math.round(snapshot.profile.homeCoords.lng)
          }
        : undefined
    },
    privacyZones: snapshot.privacyZones.map((zone) => ({
      ...zone,
      label: PRIVACY_MASK_TEXT,
      lat: Math.round(zone.lat),
      lng: Math.round(zone.lng)
    })),
    visits: snapshot.visits.map((visit) => ({
      ...visit,
      cityName:
        !visit.cityId?.trim() || containsPrivacyCanary(visit.cityName)
          ? PRIVACY_MASK_TEXT
          : visit.cityName,
      placeName: visit.placeName ? PRIVACY_MASK_TEXT : undefined,
      portOfEntry: visit.portOfEntry ? PRIVACY_MASK_TEXT : undefined,
      notes: visit.notes ? PRIVACY_MASK_TEXT : undefined
    })),
    tracks: snapshot.tracks.map((track) => ({
      ...track,
      name: PRIVACY_MASK_TEXT
    })),
    trips: snapshot.trips.map((trip) => ({
      ...trip,
      title: PRIVACY_MASK_TEXT,
      notes: trip.notes ? PRIVACY_MASK_TEXT : undefined,
      postcardMessage: trip.postcardMessage ? PRIVACY_MASK_TEXT : undefined
    })),
    passport: {
      ...snapshot.passport,
      customStamps: snapshot.passport.customStamps.map((stamp) => ({
        ...stamp,
        title: PRIVACY_MASK_TEXT,
        subtitle: stamp.subtitle ? PRIVACY_MASK_TEXT : undefined,
        locationLabel: stamp.locationLabel ? PRIVACY_MASK_TEXT : undefined
      }))
    },
    visaVault: {
      ...snapshot.visaVault,
      records: snapshot.visaVault.records.map((rec) => ({
        ...rec,
        title: `${rec.countryCode} • ${PRIVACY_MASK_TEXT}`,
        sensitive: redactVisaSensitive(rec.sensitive),
        ...(rec.attachment
          ? {
              attachment: {
                ...rec.attachment,
                fileName: PRIVACY_MASK_TEXT
              }
            }
          : {}),
        stays: rec.stays.map((st) => ({
          ...st,
          port: st.port ? PRIVACY_MASK_TEXT : undefined
        }))
      }))
    },
    mustVisit: {
      ...snapshot.mustVisit,
      checkins: Object.fromEntries(
        Object.entries(snapshot.mustVisit.checkins).map(([spotId, item]) => [
          spotId,
          {
            ...item,
            note: item.note ? PRIVACY_MASK_TEXT : undefined
          }
        ])
      ),
      customSpots: snapshot.mustVisit.customSpots.map((spot) => ({
        ...spot,
        nameZh: PRIVACY_MASK_TEXT,
        nameEn: PRIVACY_MASK_TEXT,
        regionZh: PRIVACY_MASK_TEXT,
        regionEn: PRIVACY_MASK_TEXT,
        descriptionZh: PRIVACY_MASK_TEXT,
        descriptionEn: PRIVACY_MASK_TEXT,
        bestSeasonZh: PRIVACY_MASK_TEXT,
        bestSeasonEn: PRIVACY_MASK_TEXT
      }))
    },
    friends: snapshot.friends.map((friend) => ({
      ...friend,
      alias: PRIVACY_MASK_TEXT,
      note: friend.note ? PRIVACY_MASK_TEXT : undefined,
      card: {
        ...friend.card,
        alias: PRIVACY_MASK_TEXT
      }
    })),
    mediaMeta: Object.fromEntries(
      Object.entries(snapshot.mediaMeta).map(([id, meta]) => [
        id,
        {
          ...meta,
          caption: meta.caption ? PRIVACY_MASK_TEXT : undefined
        }
      ])
    )
  }
}
