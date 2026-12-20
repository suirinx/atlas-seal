import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  CHINA_PROVINCES,
  CHINA_PROVINCE_BY_CODE,
  CITY_BY_ID,
  CITY_CATALOG,
  COMBO_STAMP_SETS,
  COUNTRY_BY_CODE,
  COUNTRY_CATALOG,
  I18N_MESSAGES,
  MILESTONE_MEDALS,
  MUST_VISIT_CATALOG,
  MUST_VISIT_CHINA,
  MUST_VISIT_MANIFEST,
  MUST_VISIT_WORLD,
  SCHENGEN_COUNTRY_CODES,
  SUPPORTED_PASSPORT_NATIONALITIES,
  VISA_FREE_RULES,
  getAllI18nKeys,
  t
} from '../index'

describe('Curated bilingual datasets & i18n parity', () => {
  it('contains all 34 Chinese provinces with unique codes, seal chars, and valid coordinates', () => {
    expect(CHINA_PROVINCES).toHaveLength(34)
    expect(new Set(CHINA_PROVINCES.map((p) => p.code)).size).toBe(34)
    expect(new Set(CHINA_PROVINCES.map((p) => p.sealChar)).size).toBe(34)
    for (const prov of CHINA_PROVINCES) {
      expect(prov.sealChar.length).toBe(1)
      expect(prov.nameZh.length).toBeGreaterThan(0)
      expect(prov.nameEn.length).toBeGreaterThan(0)
      expect(prov.gridRow).toBeGreaterThanOrEqual(0)
      expect(prov.gridCol).toBeGreaterThanOrEqual(0)
    }
  })

  it('contains exact 243 countries/territories and 29 Schengen states', () => {
    expect(COUNTRY_CATALOG).toHaveLength(243)
    expect(new Set(COUNTRY_CATALOG.map((c) => c.code)).size).toBe(243)
    expect(SCHENGEN_COUNTRY_CODES.size).toBe(29)
    expect(COUNTRY_CATALOG.filter((c) => c.isSchengen)).toHaveLength(29)
    for (const c of COUNTRY_CATALOG) {
      expect(c.nameZh.length).toBeGreaterThan(0)
      expect(c.nameEn.length).toBeGreaterThan(0)
      expect(c.nativeStampName.length).toBeGreaterThan(0)
    }
  })

  it('contains 150+ China & World cities covering all 34 Chinese provinces', () => {
    expect(CITY_CATALOG.length).toBeGreaterThanOrEqual(150)
    expect(new Set(CITY_CATALOG.map((c) => c.id)).size).toBe(CITY_CATALOG.length)
    const coveredProvs = new Set(
      CITY_CATALOG.map((c) => c.provinceCode).filter((p): p is string => Boolean(p))
    )
    expect(coveredProvs.size).toBe(34)
    for (const city of CITY_CATALOG) {
      expect(COUNTRY_BY_CODE.has(city.countryCode)).toBe(true)
      expect(city.taglineZh.length).toBeGreaterThan(0)
      expect(city.taglineEn.length).toBeGreaterThan(0)
    }
  })

  it('contains 14 themed combo stamp sets across 3 styles with valid references', () => {
    expect(COMBO_STAMP_SETS).toHaveLength(14)
    const styles = new Set(COMBO_STAMP_SETS.map((s) => s.style))
    expect(styles).toEqual(new Set(['seal', 'route', 'tag']))
    for (const set of COMBO_STAMP_SETS) {
      expect(set.requiredIds.length).toBeGreaterThanOrEqual(set.minCountToUnlock)
      for (const reqId of set.requiredIds) {
        if (set.requiredType === 'city') {
          expect(CITY_BY_ID.has(reqId), `Missing city ${reqId} in ${set.id}`).toBe(true)
        } else if (set.requiredType === 'province') {
          expect(CHINA_PROVINCE_BY_CODE.has(reqId), `Missing province ${reqId}`).toBe(true)
        } else {
          expect(COUNTRY_BY_CODE.has(reqId), `Missing country ${reqId}`).toBe(true)
        }
      }
    }
  })

  it('contains complete 200 Must-Visit catalog (China 100 + World 100) synced 1:1 with mustVisitManifest.json', () => {
    expect(MUST_VISIT_CHINA).toHaveLength(100)
    expect(MUST_VISIT_WORLD).toHaveLength(100)
    expect(MUST_VISIT_CATALOG).toHaveLength(200)
    expect(new Set(MUST_VISIT_CATALOG.map((s) => s.id)).size).toBe(200)

    // Verify HK, MO, TW are included in China 100
    const chinaProvs = new Set(MUST_VISIT_CHINA.map((s) => s.provinceCode))
    expect(chinaProvs.has('HK')).toBe(true)
    expect(chinaProvs.has('MO')).toBe(true)
    expect(chinaProvs.has('TW')).toBe(true)

    // Verify all 6 inhabited continents are covered in World 100
    const worldContinents = new Set(MUST_VISIT_WORLD.map((s) => s.continent))
    expect(worldContinents).toEqual(new Set(['AS', 'EU', 'NA', 'SA', 'AF', 'OC']))

    for (const spot of MUST_VISIT_CATALOG) {
      expect(spot.lat).toBeGreaterThanOrEqual(-90)
      expect(spot.lat).toBeLessThanOrEqual(90)
      expect(spot.lng).toBeGreaterThanOrEqual(-180)
      expect(spot.lng).toBeLessThanOrEqual(180)
      expect(spot.radiusKm).toBeGreaterThan(0)
      expect(spot.descriptionZh.length).toBeGreaterThan(5)
      expect(spot.descriptionEn.length).toBeGreaterThan(10)
      expect(spot.wikiTitle.length).toBeGreaterThan(0)
      expect(spot.photoPath).toBe(`assets/must-visit/${spot.id}.webp`)
    }

    const manifestPath = resolve(__dirname, '../data/mustVisitManifest.json')
    const manifestJson = JSON.parse(readFileSync(manifestPath, 'utf8'))
    expect(manifestJson).toHaveLength(200)
    expect(manifestJson).toEqual(MUST_VISIT_MANIFEST)
  })

  it('contains 10 passport nationalities (incl. KR & EU) visa-free rules and 23 milestone medals', () => {
    expect(SUPPORTED_PASSPORT_NATIONALITIES).toHaveLength(10)
    expect(SUPPORTED_PASSPORT_NATIONALITIES).toEqual(
      expect.arrayContaining([
        { code: 'KR', nameZh: '韩国护照', nameEn: 'South Korea' },
        { code: 'EU', nameZh: '欧盟护照（统一）', nameEn: 'European Union (EU)' }
      ])
    )
    for (const nat of SUPPORTED_PASSPORT_NATIONALITIES) {
      const rules = VISA_FREE_RULES[nat.code]
      expect(rules.length).toBeGreaterThanOrEqual(40)
      const destCodes = new Set<string>()
      for (const rule of rules) {
        expect(COUNTRY_BY_CODE.has(rule.destinationCode)).toBe(true)
        expect(destCodes.has(rule.destinationCode), `Duplicate rule ${rule.destinationCode} in ${nat.code}`).toBe(false)
        destCodes.add(rule.destinationCode)
        expect(rule.maxDays).toBeGreaterThan(0)
        expect(rule.noteZh.length).toBeGreaterThan(0)
        expect(rule.noteEn.length).toBeGreaterThan(0)
      }
    }

    // Verify KR specific rules
    const krByDest = new Map(VISA_FREE_RULES.KR.map((r) => [r.destinationCode, r]))
    expect(krByDest.has('KR')).toBe(false)
    expect(krByDest.get('CN')).toMatchObject({ policy: 'visa_free', maxDays: 30 })
    expect(krByDest.get('US')).toMatchObject({ policy: 'eta', maxDays: 90 })
    expect(krByDest.get('CA')).toMatchObject({ policy: 'eta' })
    expect(krByDest.get('AU')).toMatchObject({ policy: 'eta' })
    expect(krByDest.get('NZ')).toMatchObject({ policy: 'eta' })
    expect(krByDest.get('GB')).toMatchObject({ policy: 'eta' })
    expect(krByDest.get('VN')).toMatchObject({ policy: 'visa_free', maxDays: 45 })

    // Verify EU unified passport rules (EU/Schengen freedom of movement + global mobility)
    const euByDest = new Map(VISA_FREE_RULES.EU.map((r) => [r.destinationCode, r]))
    for (const euState of ['FR', 'DE', 'IT', 'ES', 'CH', 'NO', 'CY', 'LI', 'SE', 'IE']) {
      expect(euByDest.get(euState)).toMatchObject({ policy: 'visa_free', maxDays: 365 })
    }
    expect(euByDest.get('CN')).toMatchObject({ policy: 'visa_free', maxDays: 30 })
    expect(euByDest.get('US')).toMatchObject({ policy: 'eta', maxDays: 90 })
    expect(euByDest.get('CA')).toMatchObject({ policy: 'eta' })
    expect(euByDest.get('AU')).toMatchObject({ policy: 'eta' })
    expect(euByDest.get('NZ')).toMatchObject({ policy: 'eta' })
    expect(euByDest.get('GB')).toMatchObject({ policy: 'eta' })
    expect(euByDest.get('VN')).toMatchObject({ policy: 'visa_free', maxDays: 45 })

    expect(MILESTONE_MEDALS).toHaveLength(23)
    for (const medal of MILESTONE_MEDALS) {
      const [b, s, g, p] = medal.thresholds
      expect(b).toBeLessThan(s)
      expect(s).toBeLessThan(g)
      expect(g).toBeLessThan(p)
    }
  })

  it('maintains 100% zh-CN and en-US i18n key parity and parameter interpolation', () => {
    const zhKeys = Object.keys(I18N_MESSAGES['zh-CN']).sort()
    const enKeys = Object.keys(I18N_MESSAGES['en-US']).sort()
    expect(zhKeys).toEqual(enKeys)
    expect(getAllI18nKeys().length).toBeGreaterThan(100)

    for (const key of getAllI18nKeys()) {
      expect(I18N_MESSAGES['zh-CN'][key].trim().length).toBeGreaterThan(0)
      expect(I18N_MESSAGES['en-US'][key].trim().length).toBeGreaterThan(0)
    }

    expect(t('zh-CN', 'visa.schengenUsed', { used: 42 })).toContain('42')
    expect(t('en-US', 'visa.schengenUsed', { used: 42 })).toContain('42')
  })
})
