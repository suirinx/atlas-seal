import { CheckCircle2, Compass, ListChecks, MapPin, Plane, Sparkles, Stamp } from 'lucide-react'
import { extractIsoDate, type AppLocale, type BlindBoxTicket } from '@atlas-seal/core'
import { tr } from '../sync/kit'

export interface BoardingPassCardProps {
  ticket: BlindBoxTicket
  locale: AppLocale
  highlight?: boolean
  onMarkArrived?: (ticketId: string) => void
  isReadOnly?: boolean
}

const DURATION_LABELS: Record<BlindBoxTicket['duration'], { zh: string; en: string }> = {
  weekend: { zh: '短途 / 周末', en: 'Weekend / Day' },
  short_3_5: { zh: '小长假 3-5 天', en: 'Short Holiday (3-5d)' },
  long_7_plus: { zh: '长假 7 天+', en: 'Long Holiday (7d+)' }
}

const MOOD_LABELS: Record<BlindBoxTicket['mood'], { zh: string; en: string }> = {
  healing: { zh: '松弛疗愈', en: 'Relax & Healing' },
  adventure: { zh: '活力探索', en: 'Active Adventure' },
  culture: { zh: '人文遗迹', en: 'Heritage & Culture' },
  food: { zh: '市井烟火', en: 'Local Vibe & Food' },
  nature: { zh: '山海自然', en: 'Wild Nature' }
}

export function BoardingPassCard({
  ticket,
  locale,
  highlight = false,
  onMarkArrived,
  isReadOnly = false
}: BoardingPassCardProps) {
  const title = locale === 'zh-CN' ? ticket.titleZh : ticket.titleEn
  const region = locale === 'zh-CN' ? ticket.regionZh : ticket.regionEn
  const reason = locale === 'zh-CN' ? ticket.reasonZh : ticket.reasonEn
  const itinerary = locale === 'zh-CN' ? ticket.itineraryZh : ticket.itineraryEn
  const activities = locale === 'zh-CN' ? ticket.activitiesZh : ticket.activitiesEn
  const miniTask = locale === 'zh-CN' ? ticket.miniTaskZh : ticket.miniTaskEn
  const arrived = ticket.status === 'arrived'

  return (
    <article
      className={`asf-card asf-stack ${highlight ? 'asf-rise' : ''}`}
      data-testid={`boarding-pass-${ticket.id}`}
      style={{
        position: 'relative',
        overflow: 'hidden',
        borderColor: arrived ? 'var(--asf-success)' : highlight ? 'var(--asf-accent)' : 'var(--asf-border-strong)',
        borderWidth: highlight ? 2 : 1,
        gap: 14
      }}
    >
      {/* Top boarding pass stub banner */}
      <div
        className="asf-row-between"
        style={{
          paddingBottom: 12,
          borderBottom: '2px dashed var(--asf-border-strong)'
        }}
      >
        <div className="asf-row">
          <Plane size={18} aria-hidden style={{ color: 'var(--asf-accent)' }} />
          <strong style={{ letterSpacing: '0.08em', fontSize: 13 }}>
            ATLASSEAL · {ticket.countryCode}
          </strong>
          <span className="asf-badge asf-badge-accent">
            {locale === 'zh-CN' ? DURATION_LABELS[ticket.duration].zh : DURATION_LABELS[ticket.duration].en}
          </span>
          <span className="asf-badge asf-badge-cyan">
            {locale === 'zh-CN' ? MOOD_LABELS[ticket.mood].zh : MOOD_LABELS[ticket.mood].en}
          </span>
        </div>
        <span className="asf-small asf-muted">{extractIsoDate(ticket.drawnAt)}</span>
      </div>

      {/* Destination Headline + Arrival Postmark SVG */}
      <div className="asf-row-between" style={{ alignItems: 'flex-start' }}>
        <div className="asf-stack" style={{ gap: 4, flex: 1 }}>
          <h3 className="asf-title" style={{ fontSize: 22, margin: 0 }}>
            {title}
          </h3>
          <span className="asf-small asf-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <MapPin size={14} aria-hidden />
            {region}
          </span>
          <p className="asf-small" style={{ margin: '6px 0 0', lineHeight: 1.6 }}>
            {reason}
          </p>
        </div>

        {arrived ? (
          <svg
            width="92"
            height="92"
            viewBox="-46 -46 92 92"
            role="img"
            aria-label={tr(locale, `已抵达邮戳 ${ticket.arrivedAt ?? ''}`, `Arrived postmark ${ticket.arrivedAt ?? ''}`)}
            style={{ flexShrink: 0, transform: 'rotate(-10deg)' }}
            data-testid="boarding-pass-arrival-postmark"
          >
            <circle r="42" fill="none" stroke="var(--asf-danger)" strokeWidth="3" />
            <circle r="35" fill="none" stroke="var(--asf-danger)" strokeWidth="1.2" strokeDasharray="3 2" />
            <text
              x="0"
              y="-6"
              textAnchor="middle"
              fill="var(--asf-danger)"
              fontSize="12"
              fontWeight="800"
            >
              {tr(locale, '已抵达', 'ARRIVED')}
            </text>
            <text x="0" y="12" textAnchor="middle" fill="var(--asf-danger)" fontSize="9.5" fontWeight="700">
              {extractIsoDate(ticket.arrivedAt ?? ticket.drawnAt)}
            </text>
            <text x="0" y="25" textAnchor="middle" fill="var(--asf-danger)" fontSize="8" fontWeight="700">
              POSTMARK
            </text>
          </svg>
        ) : null}
      </div>

      {/* Suggested Multi-Day Itinerary */}
      <div className="asf-stack" style={{ gap: 6 }}>
        <strong className="asf-small" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <Compass size={15} aria-hidden style={{ color: 'var(--asf-accent)' }} />
          {tr(locale, '推荐行程建议', 'Suggested Itinerary')}
        </strong>
        <ul className="asf-list">
          {itinerary.map((step, i) => (
            <li key={i} className="asf-list-item" style={{ padding: '8px 12px' }}>
              <span className="asf-badge asf-badge-accent">D{i + 1}</span>
              <span className="asf-small">{step}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* 2 Activities + 1 Mini-Task */}
      <div className="asf-grid asf-grid-2">
        <div className="asf-stat" style={{ gap: 6 }}>
          <span className="asf-stat-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Sparkles size={14} aria-hidden style={{ color: 'var(--asf-accent)' }} />
            {tr(locale, '两件必体验小事', '2 Curated Activities')}
          </span>
          {activities.map((act, i) => (
            <span key={i} className="asf-small">
              {i + 1}. {act}
            </span>
          ))}
        </div>

        <div className="asf-stat" style={{ gap: 6 }}>
          <span className="asf-stat-label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ListChecks size={14} aria-hidden style={{ color: 'var(--asf-cyan)' }} />
            {tr(locale, '旅途微任务', '1 Mini-Task')}
          </span>
          <span className="asf-small" style={{ fontWeight: 600 }}>
            {miniTask}
          </span>
        </div>
      </div>

      {/* Footer status / manual arrival stamp */}
      <div className="asf-row-between" style={{ paddingTop: 4 }}>
        {arrived ? (
          <span className="asf-badge asf-badge-success">
            <CheckCircle2 size={14} aria-hidden />
            {tr(
              locale,
              `已兑现抵达 · ${extractIsoDate(ticket.arrivedAt ?? ticket.drawnAt)}`,
              `Arrived · ${extractIsoDate(ticket.arrivedAt ?? ticket.drawnAt)}`
            )}
          </span>
        ) : (
          <span className="asf-badge asf-badge-accent">
            <Stamp size={14} aria-hidden />
            {tr(locale, '在远方等你 · 抵达后自动加盖邮戳', 'Waiting for You · Auto-postmarks on arrival')}
          </span>
        )}
        {!arrived && onMarkArrived && !isReadOnly ? (
          <button
            type="button"
            className="asf-btn"
            onClick={() => onMarkArrived(ticket.id)}
          >
            <Stamp size={16} aria-hidden />
            {tr(locale, '手动盖到达邮戳', 'Stamp Arrived')}
          </button>
        ) : null}
      </div>
    </article>
  )
}
