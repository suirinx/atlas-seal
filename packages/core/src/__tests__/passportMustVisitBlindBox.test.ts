import { describe, expect, it } from 'vitest'
import {
  BLIND_BOX_DAILY_LIMIT,
  COUNTRY_BY_CODE,
  checkBlindBoxArrivals,
  createEmptySnapshot,
  derivePassportData,
  drawBlindBox,
  evaluateMustVisit,
  getBlindBoxAvailableCountries,
  getHolidayContextGreeting
} from '../index'

describe('Passport engine', () => {
  it('excludes homeCountryCode, lights provinces/cities/polylines, milestones, and combo sets', () => {
    const snap = createEmptySnapshot({ homeCountryCode: 'CN' })
    snap.visits = [
      {
        id: 'v-sh',
        countryCode: 'CN',
        provinceCode: 'SH',
        cityId: 'cn-shanghai',
        cityName: '上海',
        lat: 31.23,
        lng: 121.47,
        arrivedAt: '2025-01-10',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'v-hz',
        countryCode: 'CN',
        provinceCode: 'ZJ',
        cityId: 'cn-hangzhou',
        cityName: '杭州',
        lat: 30.25,
        lng: 120.15,
        arrivedAt: '2025-02-10',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'v-sz',
        countryCode: 'CN',
        provinceCode: 'JS',
        cityId: 'cn-suzhou',
        cityName: '苏州',
        lat: 31.30,
        lng: 120.59,
        arrivedAt: '2025-03-10',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'v-kyoto',
        countryCode: 'JP',
        cityId: 'jp-kyoto',
        cityName: '京都',
        lat: 35.01,
        lng: 135.77,
        arrivedAt: '2025-12-31',
        altitudeM: 3650,
        source: 'manual',
        portOfEntry: 'KIX',
        photoIds: []
      },
      {
        id: 'v-tromso',
        countryCode: 'NO',
        cityName: 'Tromsø',
        lat: 69.65,
        lng: 18.96,
        arrivedAt: '2026-01-15',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'v-nz',
        countryCode: 'NZ',
        cityId: 'nz-queenstown',
        cityName: '皇后镇',
        lat: -45.03,
        lng: 168.66,
        arrivedAt: '2026-02-01',
        source: 'manual',
        photoIds: []
      },
      {
        id: 'v-sf',
        countryCode: 'US',
        cityId: 'us-sanfrancisco',
        cityName: '旧金山',
        lat: 37.77,
        lng: -122.42,
        arrivedAt: '2026-03-01',
        source: 'manual',
        photoIds: []
      }
    ]
    snap.tracks = [
      {
        id: 't-kyoto',
        name: 'Kyoto Walk',
        startedAt: '2025-12-31T10:00:00Z',
        endedAt: '2025-12-31T12:00:00Z',
        source: 'gpx',
        points: [
          { lat: 35.00, lng: 135.75 },
          { lat: 35.01, lng: 135.77 },
          { lat: 35.02, lng: 135.78 }
        ],
        distanceKm: 3.5,
        countryCodes: ['JP'],
        cityIds: ['jp-kyoto']
      }
    ]

    const derived = derivePassportData(snap)
    // Home country CN must NOT appear in countryStamps
    expect(derived.countryStamps.some((s) => s.countryCode === 'CN')).toBe(false)
    expect(derived.countryStamps.map((s) => s.countryCode).sort()).toEqual(['JP', 'NO', 'NZ', 'US'])
    expect(derived.litProvinceCount).toBe(3)

    const kyotoStamp = derived.cityStamps.find((c) => c.cityId === 'jp-kyoto')
    expect(kyotoStamp?.normalizedRoute?.length).toBe(3)

    // Milestones: equator, IDL, arctic circle, NYE abroad, highest altitude all unlocked!
    const unlockedKinds = new Set(
      derived.specialMilestones.filter((m) => m.unlocked).map((m) => m.kind)
    )
    expect(unlockedKinds.has('crossed_equator')).toBe(true)
    expect(unlockedKinds.has('crossed_idl')).toBe(true)
    expect(unlockedKinds.has('arctic_circle')).toBe(true)
    expect(unlockedKinds.has('new_years_eve_abroad')).toBe(true)
    expect(unlockedKinds.has('highest_altitude')).toBe(true)

    // Jiangnan combo set unlocked (Shanghai + Hangzhou + Suzhou >= 3)
    const jiangnan = derived.comboProgress.find((c) => c.set.id === 'combo-jiangnan')
    expect(jiangnan?.unlocked).toBe(true)
  })
})

describe('Must-Visit engine', () => {
  it('auto-lights by radius, merges manual check-ins, tracks newlyLitIds & nearestNextStop', () => {
    const snap = createEmptySnapshot({ homeCoords: { lat: 31.2304, lng: 121.4737 } })
    // Visit right at The Bund (cn-005: 31.2400, 121.4905, radius 3km)
    snap.visits = [
      {
        id: 'v-bund',
        countryCode: 'CN',
        provinceCode: 'SH',
        cityId: 'cn-shanghai',
        cityName: '上海',
        lat: 31.2401,
        lng: 121.4906,
        arrivedAt: '2026-04-01',
        source: 'manual',
        photoIds: ['img-1']
      }
    ]
    snap.mustVisit.checkins['world-001'] = {
      spotId: 'world-001',
      visitedAt: '2026-03-15',
      note: 'Saw Mount Fuji at sunrise',
      photoIds: ['img-fuji'],
      manual: true
    }

    const res = evaluateMustVisit(snap)
    expect(res.chinaLitCount).toBe(1)
    expect(res.worldLitCount).toBe(1)
    expect(res.totalLitCount).toBe(2)
    expect(res.newlyLitIds).toEqual(expect.arrayContaining(['cn-005', 'world-001']))
    expect(res.nearestNextStop).not.toBeNull()
    expect(res.nearestNextStop?.lit).toBe(false)
    expect(res.nearestNextStop?.spot.id).not.toBe('cn-005')
  })
})

describe('Travel Blind Box engine', () => {
  it('enforces daily 3-draw cap, strictly skips visited spots, avoids duplicates, and stamps arrivals', () => {
    const snap = createEmptySnapshot()
    snap.mustVisit.wishlistIds = ['world-051']
    // Mark cn-005 as visited
    snap.visits = [
      {
        id: 'v-bund',
        countryCode: 'CN',
        provinceCode: 'SH',
        cityId: 'cn-shanghai',
        cityName: '上海',
        lat: 31.2400,
        lng: 121.4905,
        arrivedAt: '2025-01-01',
        source: 'manual',
        photoIds: []
      }
    ]

    const greetingZh = getHolidayContextGreeting(new Date('2026-10-01T10:00:00Z'), 'zh-CN')
    const greetingEn = getHolidayContextGreeting(new Date('2026-10-01T10:00:00Z'), 'en-US')
    expect(greetingZh.length).toBeGreaterThan(5)
    expect(greetingEn.length).toBeGreaterThan(5)

    const now = new Date('2026-06-15T10:00:00Z')
    const drawnTargets = new Set<string>()

    for (let i = 0; i < BLIND_BOX_DAILY_LIMIT; i += 1) {
      const draw = drawBlindBox(snap, { duration: 'short_3_5', mood: 'nature', now, seed: i })
      expect(draw.ok).toBe(true)
      if (draw.ok) {
        expect(draw.ticket.targetId).not.toBe('cn-005')
        expect(draw.ticket.targetId).not.toBe('cn-shanghai')
        expect(drawnTargets.has(draw.ticket.targetId)).toBe(false)
        drawnTargets.add(draw.ticket.targetId)
        expect(draw.ticket.activitiesZh).toHaveLength(2)
        expect(draw.ticket.activitiesEn).toHaveLength(2)
        snap.blindBox.tickets.push(draw.ticket)
        snap.blindBox.drawsByDate = draw.updatedDrawsByDate
      }
    }

    // 4th draw on the same day MUST be blocked!
    const fourth = drawBlindBox(snap, { duration: 'short_3_5', mood: 'nature', now })
    expect(fourth.ok).toBe(false)
    if (!fourth.ok) {
      expect(fourth.reason).toBe('DAILY_LIMIT_REACHED')
      expect(fourth.remainingDrawsToday).toBe(0)
    }

    // Simulate arriving at the first drawn ticket's coordinates after drawnAt
    const firstTicket = snap.blindBox.tickets[0]
    snap.visits.push({
      id: 'v-arrive',
      countryCode: firstTicket.countryCode,
      cityName: firstTicket.titleZh,
      lat: firstTicket.lat,
      lng: firstTicket.lng,
      arrivedAt: '2026-07-01',
      source: 'manual',
      photoIds: []
    })
    const arrivals = checkBlindBoxArrivals(snap)
    expect(arrivals.some((a) => a.ticketId === firstTicket.id && a.arrivedAt === '2026-07-01')).toBe(
      true
    )
  })

  it('draws a fair worldwide mix in GLOBAL scope without China-only bias while honoring wishlist', () => {
    const snap = createEmptySnapshot({ homeCountryCode: 'CN', passportNationality: 'CN' })
    const drawnCountries = new Set<string>()
    const drawnContinents = new Set<string>()
    const now = new Date('2026-08-10T10:00:00Z')

    for (let seed = 0; seed < 12; seed += 1) {
      const res = drawBlindBox(snap, {
        duration: 'weekend',
        mood: 'culture',
        countryScope: 'GLOBAL',
        now,
        seed
      })
      expect(res.ok).toBe(true)
      if (res.ok) {
        drawnCountries.add(res.ticket.countryCode)
        const continent = COUNTRY_BY_CODE.get(res.ticket.countryCode)?.continent
        if (continent) drawnContinents.add(continent)
      }
    }

    // Must cover many distinct countries across multiple continents (never CN-only!)
    expect(drawnCountries.size).toBeGreaterThanOrEqual(8)
    expect(drawnContinents.size).toBeGreaterThanOrEqual(4)
    expect([...drawnCountries].filter((c) => c !== 'CN').length).toBeGreaterThanOrEqual(7)

    // Omitting countryScope behaves as GLOBAL and honors wishlist priority
    snap.mustVisit.wishlistIds = ['world-052']
    const wishRes = drawBlindBox(snap, {
      duration: 'short_3_5',
      mood: 'adventure',
      now,
      seed: 0
    })
    expect(wishRes.ok).toBe(true)
    if (wishRes.ok) {
      expect(wishRes.ticket.targetId).toBe('world-052')
    }
  })

  it('restricts draws strictly to specific countryScope (JP/KR/CN), synthesizes COUNTRY_CATALOG fallback, and lists available countries', () => {
    const snap = createEmptySnapshot()
    const now = new Date('2026-09-01T10:00:00Z')

    // Specific countries with rich catalog entries: JP, KR, CN
    for (const scope of ['JP', 'KR', 'CN'] as const) {
      for (let seed = 0; seed < 3; seed += 1) {
        const res = drawBlindBox(snap, {
          duration: 'short_3_5',
          mood: 'culture',
          countryScope: scope,
          now,
          seed
        })
        expect(res.ok).toBe(true)
        if (res.ok) {
          expect(res.ticket.countryCode).toBe(scope)
        }
      }
    }

    // Country with zero CITY_CATALOG / MUST_VISIT_CATALOG entries (LU: Luxembourg) synthesizes cleanly
    const luDraw1 = drawBlindBox(snap, {
      duration: 'weekend',
      mood: 'culture',
      countryScope: 'LU',
      now,
      seed: 0
    })
    expect(luDraw1.ok).toBe(true)
    if (luDraw1.ok) {
      expect(luDraw1.ticket.countryCode).toBe('LU')
      expect(luDraw1.ticket.targetId).toBe('country-lu')
      expect(luDraw1.ticket.titleZh).toBe('卢森堡')
      expect(luDraw1.ticket.titleEn).toBe('Luxembourg')
      snap.blindBox.tickets.push(luDraw1.ticket)
    }

    // Drawing LU a second time after already drawn returns NO_UNVISITED_CANDIDATES
    const luDraw2 = drawBlindBox(snap, {
      duration: 'weekend',
      mood: 'culture',
      countryScope: 'LU',
      now,
      seed: 1
    })
    expect(luDraw2.ok).toBe(false)
    if (!luDraw2.ok) {
      expect(luDraw2.reason).toBe('NO_UNVISITED_CANDIDATES')
    }

    // Visiting a 0-catalog country (MT: Malta) prevents synthesis and yields remainingCount === 0
    snap.visits.push({
      id: 'v-mt',
      countryCode: 'MT',
      cityName: 'Valletta',
      lat: 35.8989,
      lng: 14.5146,
      arrivedAt: '2026-01-10',
      source: 'manual',
      photoIds: []
    })
    const mtDraw = drawBlindBox(snap, {
      duration: 'weekend',
      mood: 'healing',
      countryScope: 'MT',
      now,
      seed: 0
    })
    expect(mtDraw.ok).toBe(false)
    if (!mtDraw.ok) {
      expect(mtDraw.reason).toBe('NO_UNVISITED_CANDIDATES')
    }

    // getBlindBoxAvailableCountries returns all 243 countries sorted by remainingCount desc, nameEn asc
    const available = getBlindBoxAvailableCountries(snap)
    expect(available).toHaveLength(243)
    for (let i = 1; i < available.length; i += 1) {
      const prev = available[i - 1]
      const curr = available[i]
      if (prev.remainingCount === curr.remainingCount) {
        expect(prev.nameEn.localeCompare(curr.nameEn)).toBeLessThanOrEqual(0)
      } else {
        expect(prev.remainingCount).toBeGreaterThan(curr.remainingCount)
      }
    }
    const krEntry = available.find((c) => c.code === 'KR')
    const jpEntry = available.find((c) => c.code === 'JP')
    const luEntry = available.find((c) => c.code === 'LU')
    const mtEntry = available.find((c) => c.code === 'MT')
    expect(krEntry?.remainingCount).toBeGreaterThanOrEqual(5)
    expect(jpEntry?.remainingCount).toBeGreaterThanOrEqual(10)
    expect(luEntry?.remainingCount).toBe(0)
    expect(mtEntry?.remainingCount).toBe(0)
  })
})
