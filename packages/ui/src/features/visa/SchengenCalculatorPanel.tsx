import { useMemo, useState, type FormEvent } from 'react'
import {
  COUNTRY_BY_CODE,
  PRIVACY_MASK_TEXT,
  calculateSchengen90180,
  computeVisaAlerts,
  extractIsoDate,
  type AppLocale,
  type PlaceVisit,
  type VisaAlert,
  type VisaVaultItem
} from '@atlas-seal/core'
import { AlertTriangle, Calendar, CheckCircle2, Plus, ShieldAlert, Trash2 } from 'lucide-react'
import { tv } from './visaI18n'
import { daysBetweenIso, isIsoDate, isSchengenCountry, todayIso } from './visaTemplates'

export interface SchengenCalculatorPanelProps {
  visas: readonly VisaVaultItem[]
  visits: readonly PlaceVisit[]
  passportExpiryDate?: string
  locale: AppLocale
  privacyMode: boolean
  locked: boolean
}

interface CombinedStay {
  id: string
  entryDate: string
  exitDate: string
  countryCode: string
  source: 'visa' | 'visit' | 'plan'
}

export function VisaAlertBanner({
  alerts,
  locale,
  locked,
  privacyMode
}: {
  alerts: readonly VisaAlert[]
  locale: AppLocale
  locked: boolean
  privacyMode: boolean
}) {
  if (alerts.length === 0) return null

  return (
    <section className="asv-alerts-strip" aria-label={tv(locale, 'alerts.title')}>
      <div className="asv-alerts-head">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <AlertTriangle size={16} color="var(--asv-gold)" />
          {tv(locale, 'alerts.title')}
        </span>
        <span className="asv-pill asv-pill-warn asv-tnum">
          {locked ? tv(locale, 'alerts.lockedSummary', { n: alerts.length }) : alerts.length}
        </span>
      </div>

      {!locked && (
        <div className="asv-alert-list">
          {alerts.map((alert) => {
            const rawTitle = locale === 'zh-CN' ? alert.titleZh : alert.titleEn
            const rawMsg = locale === 'zh-CN' ? alert.messageZh : alert.messageEn
            const displayTitle =
              privacyMode && alert.targetType === 'visa'
                ? `${tv(locale, 'alerts.title')} · ${PRIVACY_MASK_TEXT}`
                : rawTitle
            const displayMsg =
              privacyMode && alert.targetType === 'visa'
                ? `${alert.expiryDate} (${alert.daysRemaining}d)`
                : rawMsg

            return (
              <div key={alert.id} className="asv-alert-item" data-severity={alert.severity}>
                <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div className="asv-alert-title">{displayTitle}</div>
                  <div className="asv-alert-msg asv-tnum">{displayMsg}</div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

export function SchengenCalculatorPanel({
  visas,
  visits,
  passportExpiryDate,
  locale,
  privacyMode,
  locked
}: SchengenCalculatorPanelProps) {
  const [asOfDate, setAsOfDate] = useState<string>(() => todayIso())
  const [planned, setPlanned] = useState<CombinedStay[]>([])
  const [planEntry, setPlanEntry] = useState<string>(() => todayIso())
  const [planExit, setPlanExit] = useState<string>(() => todayIso())
  const [planCountry, setPlanCountry] = useState<string>('FR')

  const detectedStays = useMemo<CombinedStay[]>(() => {
    const out: CombinedStay[] = []
    for (const visa of visas) {
      if (!visa.isSchengen && !isSchengenCountry(visa.countryCode)) continue
      for (const stay of visa.stays) {
        if (!isIsoDate(stay.entryDate) || !isIsoDate(stay.exitDate)) continue
        out.push({
          id: `visa-${visa.id}-${stay.id}`,
          entryDate: stay.entryDate,
          exitDate: stay.exitDate,
          countryCode: (stay.countryCode ?? visa.countryCode).toUpperCase(),
          source: 'visa'
        })
      }
    }
    for (const visit of visits) {
      const cc = visit.countryCode.toUpperCase()
      if (!isSchengenCountry(cc)) continue
      const entry = extractIsoDate(visit.arrivedAt)
      const exit = visit.departedAt ? extractIsoDate(visit.departedAt) : entry
      if (!isIsoDate(entry) || !isIsoDate(exit)) continue
      out.push({
        id: `visit-${visit.id}`,
        entryDate: entry,
        exitDate: exit >= entry ? exit : entry,
        countryCode: cc,
        source: 'visit'
      })
    }
    out.sort((a, b) => b.entryDate.localeCompare(a.entryDate))
    return out
  }, [visas, visits])

  const allStays = useMemo(() => [...detectedStays, ...planned], [detectedStays, planned])

  const calc = useMemo(() => {
    const safeAsOf = isIsoDate(asOfDate) ? asOfDate : todayIso()
    return calculateSchengen90180(allStays, safeAsOf)
  }, [allStays, asOfDate])

  const alerts = useMemo(
    () => computeVisaAlerts(visas, passportExpiryDate, isIsoDate(asOfDate) ? asOfDate : todayIso()),
    [visas, passportExpiryDate, asOfDate]
  )

  const handleAddPlanned = (e: FormEvent) => {
    e.preventDefault()
    if (!isIsoDate(planEntry) || !isIsoDate(planExit)) return
    const entryDate = planEntry <= planExit ? planEntry : planExit
    const exitDate = planEntry <= planExit ? planExit : planEntry
    setPlanned((prev) => [
      ...prev,
      {
        id: `plan-${Date.now()}-${prev.length}`,
        entryDate,
        exitDate,
        countryCode: planCountry.toUpperCase() || 'FR',
        source: 'plan'
      }
    ])
  }

  const pct = Math.min(100, Math.round((calc.usedDays / 90) * 100))
  const barState = !calc.compliant ? 'danger' : calc.usedDays >= 70 ? 'warn' : 'ok'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      <VisaAlertBanner alerts={alerts} locale={locale} locked={locked} privacyMode={privacyMode} />

      <section className="asv-panel">
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontFamily: 'var(--asv-serif)', fontSize: '1.1rem' }}>
              {tv(locale, 'schengen.title')}
            </h3>
            <p className="asv-subtitle" style={{ marginTop: 4 }}>
              {tv(locale, 'schengen.desc')}
            </p>
          </div>
          <label className="asv-field" style={{ minWidth: 160 }}>
            <span className="asv-label">{tv(locale, 'schengen.asOf')}</span>
            <input
              type="date"
              className="asv-input asv-tnum"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
            />
          </label>
        </div>

        <div className="asv-kpi-grid">
          <div className="asv-kpi">
            <span className="asv-kpi-label">{tv(locale, 'schengen.used')}</span>
            <span className="asv-kpi-value">{calc.usedDays} / 90</span>
          </div>
          <div className="asv-kpi">
            <span className="asv-kpi-label">{tv(locale, 'schengen.remaining')}</span>
            <span className="asv-kpi-value">{calc.remainingDays}</span>
          </div>
          <div className="asv-kpi">
            <span className="asv-kpi-label">{tv(locale, 'schengen.window')}</span>
            <span className="asv-tnum" style={{ fontWeight: 700, fontSize: '0.88rem' }}>
              {calc.windowStart} → {calc.windowEnd}
            </span>
          </div>
          <div className="asv-kpi">
            <span className="asv-kpi-label">{tv(locale, 'schengen.nextRelease')}</span>
            <span className="asv-tnum" style={{ fontWeight: 700, fontSize: '0.88rem' }}>
              {calc.nextReleaseDate
                ? `${calc.nextReleaseDate} (+${calc.nextReleaseDays}d)`
                : tv(locale, 'schengen.noRelease')}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.82rem' }}>
            <span className="asv-tnum">
              {calc.usedDays} / 90 ({pct}%)
            </span>
            {calc.compliant ? (
              <span className="asv-pill asv-pill-ok">
                <CheckCircle2 size={13} />
                {tv(locale, 'schengen.compliant')}
              </span>
            ) : (
              <span className="asv-pill asv-pill-danger">
                <AlertTriangle size={13} />
                {tv(locale, 'schengen.overstay', { n: calc.overstayDays })}
              </span>
            )}
          </div>
          <div className="asv-progress-bar" role="progressbar" aria-valuenow={calc.usedDays} aria-valuemin={0} aria-valuemax={90}>
            <div className="asv-progress-fill" data-state={barState} style={{ width: `${pct}%` }} />
          </div>
        </div>
      </section>

      {/* Simulate planned stays */}
      <section className="asv-panel">
        <div>
          <h4 style={{ margin: 0, fontSize: '0.95rem' }}>{tv(locale, 'schengen.planned')}</h4>
          <p className="asv-subtitle" style={{ marginTop: 4 }}>
            {tv(locale, 'schengen.plannedDesc')}
          </p>
        </div>

        <form onSubmit={handleAddPlanned} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'flex-end' }}>
          <label className="asv-field" style={{ flex: '1 1 130px' }}>
            <span className="asv-label">{tv(locale, 'schengen.entry')}</span>
            <input
              type="date"
              className="asv-input asv-tnum"
              value={planEntry}
              onChange={(e) => setPlanEntry(e.target.value)}
              required
            />
          </label>
          <label className="asv-field" style={{ flex: '1 1 130px' }}>
            <span className="asv-label">{tv(locale, 'schengen.exit')}</span>
            <input
              type="date"
              className="asv-input asv-tnum"
              value={planExit}
              onChange={(e) => setPlanExit(e.target.value)}
              required
            />
          </label>
          <label className="asv-field" style={{ width: 92 }}>
            <span className="asv-label">ISO</span>
            <input
              type="text"
              className="asv-input asv-mono"
              maxLength={2}
              value={planCountry}
              onChange={(e) => setPlanCountry(e.target.value.toUpperCase())}
            />
          </label>
          <button type="submit" className="asv-btn asv-btn-primary">
            <Plus size={16} />
            {tv(locale, 'schengen.addPlanned')}
          </button>
        </form>

        {/* Combined stay list */}
        <div>
          <h4 style={{ margin: '0.25rem 0 0.5rem', fontSize: '0.9rem' }}>
            {tv(locale, 'schengen.detected')} ({allStays.length})
          </h4>
          {allStays.length === 0 ? (
            <p className="asv-subtitle">{tv(locale, 'schengen.none')}</p>
          ) : (
            <div className="asv-list">
              {allStays.map((stay) => {
                const days = Math.max(1, daysBetweenIso(stay.entryDate, stay.exitDate) + 1)
                const country = COUNTRY_BY_CODE.get(stay.countryCode)
                const cLabel = country ? (locale === 'zh-CN' ? country.nameZh : country.nameEn) : stay.countryCode
                return (
                  <div key={stay.id} className="asv-list-row">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Calendar size={14} color="var(--asv-gold)" />
                      <strong className="asv-tnum">
                        {stay.entryDate} → {stay.exitDate}
                      </strong>
                      <span className="asv-pill">{cLabel}</span>
                      <span
                        className={`asv-pill ${
                          stay.source === 'plan' ? 'asv-pill-gold' : 'asv-pill-info'
                        }`}
                      >
                        {tv(locale, `schengen.source.${stay.source}` as 'schengen.source.visa')}
                      </span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="asv-tnum" style={{ fontWeight: 700 }}>
                        {tv(locale, 'schengen.days', { n: days })}
                      </span>
                      {stay.source === 'plan' && (
                        <button
                          type="button"
                          className="asv-btn asv-btn-sm asv-btn-ghost"
                          onClick={() => setPlanned((prev) => prev.filter((item) => item.id !== stay.id))}
                          aria-label={tv(locale, 'schengen.remove')}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
