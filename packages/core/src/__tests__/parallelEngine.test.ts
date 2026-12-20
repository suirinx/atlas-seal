import { describe, expect, it } from 'vitest'
import {
  buildParallelFootprintCard,
  compareParallelFootprints,
  createEmptySnapshot,
  haversineKm
} from '../index'

describe('Parallel Footprints desensitization & overlap matching', () => {
  it('enforces HARD >= 2.0 km exclusion around all privacy zones and strips PII/place names', () => {
    const snap = createEmptySnapshot({ displayName: 'Alice' })
    // User configures a small 0.5km zone — engine MUST still enforce hard 2.0km minimum!
    snap.privacyZones = [
      {
        id: 'home-1',
        label: 'Secret Home 8362517',
        kind: 'home',
        lat: 31.2304,
        lng: 121.4737,
        radiusKm: 0.5,
        createdAt: '2025-01-01T00:00:00Z'
      }
    ]

    snap.visits = [
      // 0.0 km from home -> MUST exclude
      {
        id: 'v-home-0',
        countryCode: 'CN',
        cityId: 'cn-shanghai',
        cityName: '上海',
        placeName: 'My Apartment 8362517',
        lat: 31.2304,
        lng: 121.4737,
        arrivedAt: '2026-05-01T08:30:00Z',
        source: 'manual',
        notes: 'Private note 8362517',
        photoIds: ['secret-photo-1']
      },
      // ~1.6 km north of home -> STILL inside hard 2.0km guardrail -> MUST exclude!
      {
        id: 'v-home-1600m',
        countryCode: 'CN',
        cityId: 'cn-shanghai',
        cityName: '上海',
        placeName: 'Nearby Cafe',
        lat: 31.2448,
        lng: 121.4737,
        arrivedAt: '2026-05-02T09:15:00Z',
        source: 'manual',
        photoIds: []
      },
      // ~3.5 km away from home -> MUST include (quantized)
      {
        id: 'v-outside-3500m',
        countryCode: 'CN',
        cityId: 'cn-shanghai',
        cityName: '上海',
        placeName: 'Outer Park Sensitive Name',
        lat: 31.2620,
        lng: 121.4737,
        arrivedAt: '2026-05-03T14:20:00Z',
        source: 'manual',
        photoIds: ['p-2']
      }
    ]

    expect(haversineKm(31.2304, 121.4737, 31.2448, 121.4737)).toBeLessThan(2.0)
    expect(haversineKm(31.2304, 121.4737, 31.2620, 121.4737)).toBeGreaterThan(2.0)

    const card = buildParallelFootprintCard(snap, {
      alias: 'Alice',
      nowIso: '2026-05-10T00:00:00Z'
    })

    expect(card.privacyAudit.totalSourcePoints).toBe(3)
    expect(card.privacyAudit.excludedPrivacyZonePoints).toBe(2)
    expect(card.privacyAudit.exclusionRadiusKm).toBe(2.0)
    expect(card.privacyAudit.strippedPlaceNames).toBe(true)
    expect(card.privacyAudit.strippedExactCoordinates).toBe(true)
    expect(card.privacyAudit.strippedPhotos).toBe(true)

    expect(card.dailyCells).toHaveLength(1)
    expect(card.dailyCells[0].date).toBe('2026-05-03')
    expect(card.hourlyCells).toHaveLength(1)
    expect(card.hourlyCells[0].hourKey).toBe('2026-05-03T14')

    const serialized = JSON.stringify(card)
    expect(serialized).not.toContain('Secret Home')
    expect(serialized).not.toContain('My Apartment')
    expect(serialized).not.toContain('Outer Park Sensitive Name')
    expect(serialized).not.toContain('secret-photo-1')
    expect(serialized).not.toContain('8362517')
  })

  it('automatically applies mandatory 2.0 km exclusion around profile.homeCoords even when privacyZones is empty', () => {
    const snap = createEmptySnapshot({
      displayName: 'Bob',
      homeCoords: { lat: 39.9042, lng: 116.4074 }
    })
    snap.privacyZones = []
    snap.visits = [
      // ~1.1 km from profile.homeCoords -> MUST be excluded automatically
      {
        id: 'v-near-home',
        countryCode: 'CN',
        cityId: 'cn-beijing',
        cityName: '北京',
        lat: 39.9141,
        lng: 116.4074,
        arrivedAt: '2026-06-01T10:00:00Z',
        source: 'manual',
        photoIds: []
      },
      // ~5.0 km from profile.homeCoords -> MUST be included
      {
        id: 'v-far-home',
        countryCode: 'CN',
        cityId: 'cn-beijing',
        cityName: '北京',
        lat: 39.95,
        lng: 116.4074,
        arrivedAt: '2026-06-02T15:00:00Z',
        source: 'manual',
        photoIds: []
      }
    ]

    expect(haversineKm(39.9042, 116.4074, 39.9141, 116.4074)).toBeLessThan(2.0)
    expect(haversineKm(39.9042, 116.4074, 39.95, 116.4074)).toBeGreaterThan(2.0)

    const card = buildParallelFootprintCard(snap, {
      alias: 'Bob',
      nowIso: '2026-06-10T00:00:00Z'
    })
    expect(card.privacyAudit.totalSourcePoints).toBe(2)
    expect(card.privacyAudit.excludedPrivacyZonePoints).toBe(1)
    expect(card.privacyAudit.excludedZoneCount).toBe(1)
    expect(card.privacyAudit.exclusionRadiusKm).toBe(2.0)
    expect(card.dailyCells).toHaveLength(1)
    expect(card.dailyCells[0].date).toBe('2026-06-02')
  })

  it('detects Brushed Past (<= 1.5km same hour), Same Day City, and Cross-Time Same Place accurately', () => {
    const snapA = createEmptySnapshot({ displayName: 'Traveler A' })
    snapA.visits = [
      // Brushed past in Kyoto same hour (< 0.4 km)
      {
        id: 'a1',
        countryCode: 'JP',
        cityId: 'jp-kyoto',
        cityName: '京都',
        lat: 34.9949,
        lng: 135.7850,
        arrivedAt: '2026-04-02T15:10:00Z',
        source: 'manual',
        photoIds: []
      },
      // Same day in Paris (~5 km apart, different hours)
      {
        id: 'a2',
        countryCode: 'FR',
        cityId: 'fr-paris',
        cityName: '巴黎',
        lat: 48.8584,
        lng: 2.2945,
        arrivedAt: '2026-07-05T10:00:00Z',
        source: 'manual',
        photoIds: []
      },
      // Cross-time same place in Rome
      {
        id: 'a3',
        countryCode: 'IT',
        cityId: 'it-rome',
        cityName: '罗马',
        lat: 41.8902,
        lng: 12.4922,
        arrivedAt: '2025-09-01T11:00:00Z',
        source: 'manual',
        photoIds: []
      }
    ]

    const snapB = createEmptySnapshot({ displayName: 'Traveler B' })
    snapB.visits = [
      {
        id: 'b1',
        countryCode: 'JP',
        cityId: 'jp-kyoto',
        cityName: '京都',
        lat: 34.9970,
        lng: 135.7820,
        arrivedAt: '2026-04-02T15:45:00Z',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'b2',
        countryCode: 'FR',
        cityId: 'fr-paris',
        cityName: '巴黎',
        lat: 48.8606,
        lng: 2.3376,
        arrivedAt: '2026-07-05T18:00:00Z',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'b3',
        countryCode: 'IT',
        cityId: 'it-rome',
        cityName: '罗马',
        lat: 41.9028,
        lng: 12.4964,
        arrivedAt: '2026-03-14T14:00:00Z',
        source: 'manual',
        photoIds: []
      }
    ]

    const cardA = buildParallelFootprintCard(snapA, { alias: 'A', nowIso: '2026-08-01T00:00:00Z' })
    const cardB = buildParallelFootprintCard(snapB, { alias: 'B', nowIso: '2026-08-01T00:00:00Z' })
    const comparison = compareParallelFootprints(cardA, cardB)

    expect(comparison.brushedPast).toHaveLength(1)
    expect(comparison.brushedPast[0].hourKey).toBe('2026-04-02T15')
    expect(comparison.brushedPast[0].distanceKm).toBeLessThanOrEqual(1.5)

    expect(comparison.sameDayCity.length).toBeGreaterThanOrEqual(2) // Kyoto + Paris
    expect(comparison.crossTimeSamePlace.some((c) => c.cityId === 'it-rome')).toBe(true)
    expect(comparison.resonanceScore).toBeGreaterThan(40)
  })
})
