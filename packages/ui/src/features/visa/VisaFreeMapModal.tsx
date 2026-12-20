import { useEffect, useMemo, useState } from 'react'
import {
  COUNTRY_BY_CODE,
  SUPPORTED_PASSPORT_NATIONALITIES,
  VISA_FREE_RULES,
  type AppLocale,
  type ContinentCode,
  type PassportNationalityCode,
  type VisaFreePolicy
} from '@atlas-seal/core'
import { Compass, Globe, Search } from 'lucide-react'
import { Modal } from '../../components/Modal'
import { WorldVectorMap } from '../../components/WorldVectorMap'
import { tv } from './visaI18n'

const PASSPORT_COVER_COLORS: Record<PassportNationalityCode, { bg: string; label: string }> = {
  CN: { bg: 'linear-gradient(155deg, #6b1d28 0%, #4a1019 100%)', label: 'CHINA' },
  HK: { bg: 'linear-gradient(155deg, #1b3158 0%, #101e3a 100%)', label: 'HONG KONG SAR' },
  MO: { bg: 'linear-gradient(155deg, #184a39 0%, #0e2e23 100%)', label: 'MACAO SAR' },
  TW: { bg: 'linear-gradient(155deg, #194737 0%, #0f2c22 100%)', label: 'TAIWAN' },
  US: { bg: 'linear-gradient(155deg, #16264a 0%, #0d1730 100%)', label: 'UNITED STATES' },
  JP: { bg: 'linear-gradient(155deg, #7c1f2c 0%, #52111a 100%)', label: 'JAPAN' },
  KR: { bg: 'linear-gradient(155deg, #163060 0%, #0d1d3d 100%)', label: 'REPUBLIC OF KOREA' },
  EU: { bg: 'linear-gradient(155deg, #631b2c 0%, #3d0f1b 100%)', label: 'EUROPEAN UNION' },
  SG: { bg: 'linear-gradient(155deg, #8b2025 0%, #5d1216 100%)', label: 'SINGAPORE' },
  MY: { bg: 'linear-gradient(155deg, #7d1d24 0%, #531116 100%)', label: 'MALAYSIA' }
}

const DEFAULT_PASSPORT_COVER = {
  bg: 'linear-gradient(155deg, #1b2844 0%, #0f172a 100%)',
  label: 'PASSPORT'
}

const POLICY_COLORS: Record<VisaFreePolicy, string> = {
  visa_free: '#2F8F6B',
  voa: '#D9A33E',
  eta: '#3E82C4',
  evisa: '#8B5FBF'
}

const CONTINENTS: readonly ContinentCode[] = ['AS', 'EU', 'NA', 'SA', 'AF', 'OC']
const POLICIES: readonly VisaFreePolicy[] = ['visa_free', 'voa', 'eta', 'evisa']

export interface VisaFreeMapContentProps {
  initialNationality: PassportNationalityCode
  locale: AppLocale
  onNationalityChange?: (code: PassportNationalityCode) => void
}

export function VisaFreeMapContent({
  initialNationality,
  locale,
  onNationalityChange
}: VisaFreeMapContentProps) {
  const [nationality, setNationality] = useState<PassportNationalityCode>(initialNationality)
  useEffect(() => {
    setNationality(initialNationality)
  }, [initialNationality])
  const [policyFilter, setPolicyFilter] = useState<VisaFreePolicy | 'all'>('all')
  const [continentFilter, setContinentFilter] = useState<ContinentCode | 'all'>('all')
  const [search, setSearch] = useState('')
  const [selectedCode, setSelectedCode] = useState<string | null>(null)

  const rules = useMemo(() => VISA_FREE_RULES[nationality] ?? [], [nationality])

  const counts = useMemo(() => {
    const out: Record<VisaFreePolicy, number> = { visa_free: 0, voa: 0, eta: 0, evisa: 0 }
    for (const r of rules) out[r.policy] += 1
    return out
  }, [rules])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rules.filter((rule) => {
      if (policyFilter !== 'all' && rule.policy !== policyFilter) return false
      const country = COUNTRY_BY_CODE.get(rule.destinationCode)
      if (continentFilter !== 'all' && country?.continent !== continentFilter) return false
      if (q) {
        const hay = `${rule.destinationCode} ${country?.nameZh ?? ''} ${country?.nameEn ?? ''} ${rule.noteZh} ${rule.noteEn}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [rules, policyFilter, continentFilter, search])

  const countryFills = useMemo(() => {
    const map: Record<string, string> = {}
    for (const rule of filtered) {
      map[rule.destinationCode] = POLICY_COLORS[rule.policy]
    }
    if (COUNTRY_BY_CODE.has(nationality)) {
      map[nationality] = '#F6D78B'
    }
    return map
  }, [filtered, nationality])

  const activeNationalityInfo = SUPPORTED_PASSPORT_NATIONALITIES.find((n) => n.code === nationality)
  const coverStyle = PASSPORT_COVER_COLORS[nationality] ?? {
    ...DEFAULT_PASSPORT_COVER,
    label: activeNationalityInfo?.nameEn.toUpperCase() ?? nationality
  }

  const handleSelectNationality = (code: PassportNationalityCode) => {
    setNationality(code)
    setSelectedCode(null)
    onNationalityChange?.(code)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
      {/* Passport-cover styled header card */}
      <div className="asv-vf-header-card">
        <div className="asv-passport-mini" style={{ background: coverStyle.bg }}>
          <span style={{ fontSize: '0.62rem', letterSpacing: '0.18em', opacity: 0.9 }}>PASSPORT</span>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <Compass size={32} color="#F6D78B" strokeWidth={1.5} />
            <strong style={{ fontFamily: 'var(--asv-serif)', fontSize: '0.78rem', letterSpacing: '0.08em' }}>
              {coverStyle.label}
            </strong>
          </div>
          <span className="asv-tnum" style={{ fontSize: '0.7rem', opacity: 0.9 }}>
            {rules.length} {tv(locale, 'vf.all')}
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', minWidth: 0 }}>
          <div>
            <h3 style={{ margin: 0, fontFamily: 'var(--asv-serif)', fontSize: '1.15rem' }}>
              {tv(locale, 'vf.title')}
            </h3>
            <p className="asv-subtitle" style={{ marginTop: 4 }}>
              {activeNationalityInfo
                ? locale === 'zh-CN'
                  ? activeNationalityInfo.nameZh
                  : activeNationalityInfo.nameEn
                : nationality}{' '}
              · {tv(locale, 'vf.subtitle')}
            </p>
          </div>

          {/* Passport Nationality selector */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
            {SUPPORTED_PASSPORT_NATIONALITIES.map((nat) => (
              <button
                key={nat.code}
                type="button"
                className={`asv-btn asv-btn-sm ${nat.code === nationality ? 'asv-btn-primary' : ''}`}
                onClick={() => handleSelectNationality(nat.code)}
              >
                {nat.code} · {locale === 'zh-CN' ? nat.nameZh.replace(/护照|特区/g, '') : nat.nameEn}
              </button>
            ))}
          </div>

          {/* Policy summary pills */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
            {POLICIES.map((pol) => (
              <span key={pol} className="asv-pill asv-tnum">
                <span
                  style={{
                    width: 9,
                    height: 9,
                    borderRadius: 99,
                    background: POLICY_COLORS[pol],
                    display: 'inline-block'
                  }}
                />
                {tv(locale, `vf.${pol}` as 'vf.visa_free')}: {counts[pol]}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Gilded World Vector Map */}
      <div className="asv-vf-map-wrap">
        <WorldVectorMap
          countryFills={countryFills}
          selectedCountryCode={selectedCode}
          onCountryClick={(cc) => {
            setSelectedCode((prev) => (prev === cc ? null : cc))
            const c = COUNTRY_BY_CODE.get(cc)
            if (rules.some((r) => r.destinationCode === cc) && c) {
              setSearch(locale === 'zh-CN' ? c.nameZh : c.nameEn)
            }
          }}
          height={280}
          ariaLabel={tv(locale, 'vf.title')}
        />
      </div>

      {/* Filters & Search */}
      <div className="asv-vf-filters">
        <div style={{ position: 'relative', flex: '1 1 200px', minWidth: 160 }}>
          <Search
            size={15}
            style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--asv-ink-muted)' }}
          />
          <input
            type="search"
            className="asv-input"
            style={{ paddingLeft: 34 }}
            placeholder={tv(locale, 'vf.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <select
          className="asv-select"
          style={{ width: 'auto', minWidth: 130 }}
          value={policyFilter}
          onChange={(e) => setPolicyFilter(e.target.value as VisaFreePolicy | 'all')}
          aria-label={tv(locale, 'vf.policyFilter')}
        >
          <option value="all">{tv(locale, 'vf.all')}</option>
          {POLICIES.map((pol) => (
            <option key={pol} value={pol}>
              {tv(locale, `vf.${pol}` as 'vf.visa_free')}
            </option>
          ))}
        </select>

        <select
          className="asv-select"
          style={{ width: 'auto', minWidth: 130 }}
          value={continentFilter}
          onChange={(e) => setContinentFilter(e.target.value as ContinentCode | 'all')}
          aria-label={tv(locale, 'vf.continentFilter')}
        >
          <option value="all">{tv(locale, 'vf.all')}</option>
          {CONTINENTS.map((cont) => (
            <option key={cont} value={cont}>
              {tv(locale, `cont.${cont}` as 'cont.AS')}
            </option>
          ))}
        </select>

        <span className="asv-pill asv-pill-gold asv-tnum">
          <Globe size={13} />
          {tv(locale, 'vf.count', { n: filtered.length })}
        </span>
      </div>

      {/* Destination cards */}
      {filtered.length === 0 ? (
        <div className="asv-empty">
          <span>{tv(locale, 'vf.noResult')}</span>
        </div>
      ) : (
        <div className="asv-vf-grid">
          {filtered.map((rule) => {
            const country = COUNTRY_BY_CODE.get(rule.destinationCode)
            const name = country
              ? locale === 'zh-CN'
                ? `${country.nameZh} (${country.nameEn})`
                : country.nameEn
              : rule.destinationCode
            const pillClass =
              rule.policy === 'visa_free'
                ? 'asv-pill-ok'
                : rule.policy === 'voa'
                  ? 'asv-pill-warn'
                  : 'asv-pill-info'

            return (
              <div
                key={rule.destinationCode}
                className="asv-vf-dest"
                style={
                  selectedCode === rule.destinationCode
                    ? { borderColor: 'var(--asv-gold)', boxShadow: '0 0 0 1px var(--asv-gold)' }
                    : undefined
                }
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                  <strong style={{ fontSize: '0.86rem' }}>{name}</strong>
                  <span className="asv-mono" style={{ fontSize: '0.72rem', color: 'var(--asv-ink-muted)' }}>
                    {rule.destinationCode}
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span className={`asv-pill ${pillClass}`}>
                    {tv(locale, `vf.${rule.policy}` as 'vf.visa_free')}
                  </span>
                  <span className="asv-pill asv-tnum">{tv(locale, 'vf.maxDays', { n: rule.maxDays })}</span>
                </div>
                <span className="asv-subtitle" style={{ fontSize: '0.76rem' }}>
                  {locale === 'zh-CN' ? rule.noteZh : rule.noteEn}
                </span>
              </div>
            )
          })}
        </div>
      )}

      <p className="asv-subtitle" style={{ fontSize: '0.75rem', margin: 0 }}>
        {tv(locale, 'vf.disclaimer')}
      </p>
    </div>
  )
}

export interface VisaFreeMapModalProps {
  open: boolean
  initialNationality: PassportNationalityCode
  locale: AppLocale
  onNationalityChange?: (code: PassportNationalityCode) => void
  onClose: () => void
}

export function VisaFreeMapModal({
  open,
  initialNationality,
  locale,
  onNationalityChange,
  onClose
}: VisaFreeMapModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tv(locale, 'vf.title')}
      subtitle={tv(locale, 'vf.subtitle')}
      size="xl"
      closeLabel={tv(locale, 'vf.close')}
      testId="visa-free-map-modal"
    >
      <VisaFreeMapContent
        initialNationality={initialNationality}
        locale={locale}
        onNationalityChange={onNationalityChange}
      />
    </Modal>
  )
}
