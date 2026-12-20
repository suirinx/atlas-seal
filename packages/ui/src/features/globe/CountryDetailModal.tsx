import { useMemo, useState } from 'react'
import { Calendar, Compass, MapPin, Plus, Stamp } from 'lucide-react'
import {
  CITY_CATALOG,
  COUNTRY_BY_CODE,
  PRIVACY_MASK_TEXT,
  generateEntityId,
  t,
  type PlaceVisit
} from '@atlas-seal/core'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'

export interface CountryDetailModalProps {
  countryCode: string | null
  onClose: () => void
}

export function CountryDetailModal({ countryCode, onClose }: CountryDetailModalProps) {
  const {
    displaySnapshot,
    snapshot,
    locale,
    privacyMode,
    updateSnapshot,
    jumpToVisit,
    triggerCeremony,
    toast
  } = useAtlas()

  const country = countryCode ? COUNTRY_BY_CODE.get(countryCode) : undefined
  const [adding, setAdding] = useState(false)
  const [selectedCityId, setSelectedCityId] = useState('')
  const [customCityName, setCustomCityName] = useState('')
  const [arrivedDate, setArrivedDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [notes, setNotes] = useState('')

  const countryCities = useMemo(
    () => (countryCode ? CITY_CATALOG.filter((c) => c.countryCode === countryCode) : []),
    [countryCode]
  )

  const visits = useMemo(() => {
    if (!countryCode) return []
    return displaySnapshot.visits
      .filter((v) => v.countryCode === countryCode)
      .slice()
      .sort((a, b) => b.arrivedAt.localeCompare(a.arrivedAt))
  }, [displaySnapshot.visits, countryCode])

  if (!countryCode || !country) return null

  const firstVisit = visits.length > 0 ? visits[visits.length - 1] : null
  const uniqueCities = new Set(visits.map((v) => v.cityId ?? v.cityName)).size
  const isHomeCountry = snapshot.profile.homeCountryCode === country.code

  const handleAddCheckin = async () => {
    const pickedCity = countryCities.find((c) => c.id === selectedCityId) ?? countryCities[0]
    const cityName = customCityName.trim() || (pickedCity ? (locale === 'zh-CN' ? pickedCity.nameZh : pickedCity.nameEn) : (locale === 'zh-CN' ? country.nameZh : country.nameEn))
    const hadCountryBefore = snapshot.visits.some((v) => v.countryCode === country.code)

    const newVisit: PlaceVisit = {
      id: generateEntityId('visit'),
      countryCode: country.code,
      provinceCode: pickedCity?.provinceCode,
      cityId: pickedCity?.id,
      cityName,
      lat: pickedCity?.lat ?? country.lat,
      lng: pickedCity?.lng ?? country.lng,
      arrivedAt: arrivedDate,
      source: 'manual',
      notes: notes.trim() || undefined,
      photoIds: []
    }

    const ok = await updateSnapshot((prev) => ({
      ...prev,
      visits: [newVisit, ...prev.visits]
    }))

    if (ok) {
      setAdding(false)
      setCustomCityName('')
      setNotes('')
      toast(
        locale === 'zh-CN'
          ? `已记录到访：${country.nameZh}`
          : `Checked in at ${country.nameEn}`,
        'success'
      )
      if (!hadCountryBefore && !isHomeCountry) {
        triggerCeremony({
          kind: 'entry',
          id: `country-${country.code}`,
          title: country.nativeStampName,
          subtitle: locale === 'zh-CN' ? country.nameZh : country.nameEn,
          date: arrivedDate,
          color: country.stampColor
        })
      }
    }
  }

  return (
    <Modal
      open={Boolean(countryCode)}
      onClose={() => {
        setAdding(false)
        onClose()
      }}
      title={locale === 'zh-CN' ? `${country.nameZh} · ${country.nameEn}` : `${country.nameEn} · ${country.nameZh}`}
      subtitle={`${country.nativeStampName} · ${country.code}`}
      size="md"
      closeLabel={t(locale, 'common.close')}
      testId="country-detail-modal"
    >
      <div className="as-stack" style={{ gap: 16 }}>
        <div className="as-row-wrap">
          <span className="as-badge">{country.continent}</span>
          {country.isSchengen ? (
            <span className="as-badge as-badge-jade">
              {locale === 'zh-CN' ? '申根区' : 'Schengen Area'}
            </span>
          ) : null}
          {isHomeCountry ? (
            <span className="as-badge as-badge-muted">
              {locale === 'zh-CN' ? '护照签发国' : 'Passport Issuer'}
            </span>
          ) : null}
        </div>

        <div className="as-grid as-grid-3">
          <div className="as-elevated" style={{ padding: 12 }}>
            <span className="as-muted" style={{ fontSize: '0.78rem' }}>
              {locale === 'zh-CN' ? '到访次数' : 'Visits'}
            </span>
            <div className="as-stat-value">{visits.length}</div>
          </div>
          <div className="as-elevated" style={{ padding: 12 }}>
            <span className="as-muted" style={{ fontSize: '0.78rem' }}>
              {locale === 'zh-CN' ? '已点亮城市' : 'Cities'}
            </span>
            <div className="as-stat-value">{uniqueCities}</div>
          </div>
          <div className="as-elevated" style={{ padding: 12 }}>
            <span className="as-muted" style={{ fontSize: '0.78rem' }}>
              {t(locale, 'globe.firstVisit')}
            </span>
            <div className="as-tnum" style={{ fontWeight: 700, marginTop: 6 }}>
              {firstVisit ? firstVisit.arrivedAt.slice(0, 10) : '—'}
            </div>
          </div>
        </div>

        {/* Quick Check-in Form */}
        {adding ? (
          <div className="as-elevated as-stack" style={{ padding: 14, gap: 12 }}>
            <strong className="as-serif">{t(locale, 'globe.addCheckin')}</strong>
            {countryCities.length > 0 ? (
              <label className="as-field">
                <span className="as-label">{locale === 'zh-CN' ? '选择城市' : 'Select City'}</span>
                <select
                  className="as-select"
                  value={selectedCityId || countryCities[0]?.id || ''}
                  onChange={(e) => setSelectedCityId(e.target.value)}
                >
                  {countryCities.map((city) => (
                    <option key={city.id} value={city.id}>
                      {locale === 'zh-CN' ? `${city.nameZh} (${city.nameEn})` : `${city.nameEn} (${city.nameZh})`}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <div className="as-grid as-grid-2">
              <label className="as-field">
                <span className="as-label">
                  {locale === 'zh-CN' ? '自定义城市 / 地点（可选）' : 'Custom City / Place (optional)'}
                </span>
                <input
                  className="as-input"
                  value={privacyMode ? PRIVACY_MASK_TEXT : customCityName}
                  readOnly={privacyMode}
                  disabled={privacyMode}
                  onChange={(e) => setCustomCityName(e.target.value)}
                  placeholder={locale === 'zh-CN' ? country.nameZh : country.nameEn}
                />
              </label>
              <label className="as-field">
                <span className="as-label">{locale === 'zh-CN' ? '抵达日期' : 'Arrival Date'}</span>
                <input
                  type="date"
                  className="as-input as-tnum"
                  value={arrivedDate}
                  onChange={(e) => setArrivedDate(e.target.value)}
                />
              </label>
            </div>

            <label className="as-field">
              <span className="as-label">{locale === 'zh-CN' ? '旅途随记（可选）' : 'Notes (optional)'}</span>
              <input
                className="as-input"
                value={privacyMode ? PRIVACY_MASK_TEXT : notes}
                readOnly={privacyMode}
                disabled={privacyMode}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={locale === 'zh-CN' ? '记录难忘的一刻...' : 'Capture a memory...'}
              />
            </label>

            <div className="as-row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="as-btn as-btn-sm" onClick={() => setAdding(false)}>
                {t(locale, 'common.cancel')}
              </button>
              <button
                type="button"
                className="as-btn as-btn-primary as-btn-sm"
                onClick={() => void handleAddCheckin()}
              >
                <Stamp size={14} aria-hidden="true" />
                <span>{t(locale, 'common.confirm')}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="as-row">
            <button
              type="button"
              className="as-btn as-btn-primary as-btn-sm"
              onClick={() => setAdding(true)}
            >
              <Plus size={15} aria-hidden="true" />
              <span>{t(locale, 'globe.addCheckin')}</span>
            </button>
          </div>
        )}

        {/* Visit History List (redacted via displaySnapshot) */}
        <div className="as-stack" style={{ gap: 8 }}>
          <h3 className="as-section-title" style={{ fontSize: '0.94rem' }}>
            {locale === 'zh-CN' ? '到访足迹记录' : 'Recorded Visits'}
          </h3>

          {visits.length === 0 ? (
            <div className="as-empty">
              <Compass size={22} aria-hidden="true" />
              <span>
                {locale === 'zh-CN'
                  ? '尚未点亮此国家，点击上方“快速打卡”盖下首枚足迹印记。'
                  : 'Not yet illuminated. Tap Quick Check-in above to log your first arrival.'}
              </span>
            </div>
          ) : (
            visits.map((visit) => (
              <div
                key={visit.id}
                className="as-elevated as-row"
                style={{ padding: 12, alignItems: 'flex-start', gap: 10 }}
              >
                <MapPin size={16} className="as-gold-text" aria-hidden="true" style={{ marginTop: 3, flexShrink: 0 }} />
                <div className="as-stack" style={{ gap: 2, flex: 1 }}>
                  <div className="as-row-wrap" style={{ gap: 6 }}>
                    <strong>{visit.cityName}</strong>
                    {visit.placeName ? (
                      <span className="as-muted" style={{ fontSize: '0.84rem' }}>
                        · {visit.placeName}
                      </span>
                    ) : null}
                    <span className="as-badge as-badge-muted">{visit.source}</span>
                  </div>
                  <div className="as-row as-faint as-tnum" style={{ fontSize: '0.78rem', gap: 6 }}>
                    <Calendar size={12} aria-hidden="true" />
                    <span>{visit.arrivedAt.slice(0, 10)}</span>
                    {visit.portOfEntry ? <span>· {visit.portOfEntry}</span> : null}
                  </div>
                  {visit.notes ? (
                    <p className="as-muted" style={{ margin: '4px 0 0', fontSize: '0.84rem' }}>
                      {visit.notes}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  className="as-btn as-btn-sm as-btn-ghost"
                  onClick={() => {
                    onClose()
                    jumpToVisit(visit.id)
                  }}
                >
                  {t(locale, 'mustVisit.backToThatDay')}
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </Modal>
  )
}
