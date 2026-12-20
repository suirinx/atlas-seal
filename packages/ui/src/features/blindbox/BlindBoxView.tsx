import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Gift, Globe2, PackageOpen, Sparkles, Ticket } from 'lucide-react'
import {
  BLIND_BOX_DAILY_LIMIT,
  checkBlindBoxArrivals,
  drawBlindBox,
  extractIsoDate,
  getBlindBoxAvailableCountries,
  getHolidayContextGreeting,
  type BlindBoxDuration,
  type BlindBoxMood,
  type BlindBoxTicket
} from '@atlas-seal/core'
import { useAtlas } from '../../context/AtlasContext'
import { FeatureRoot, tr } from '../sync/kit'
import { BoardingPassCard } from './BoardingPassCard'

type DurationChipKey = 'day' | 'weekend' | 'short' | 'long'
type MoodChipKey = 'any' | 'relax' | 'active' | 'heritage' | 'local'

const DURATION_CHIPS: Array<{ key: DurationChipKey; engine: BlindBoxDuration; zh: string; en: string }> = [
  { key: 'day', engine: 'weekend', zh: '一日短逃', en: 'Day Trip' },
  { key: 'weekend', engine: 'weekend', zh: '周末两日', en: 'Weekend' },
  { key: 'short', engine: 'short_3_5', zh: '小长假 3-5 天', en: 'Short Holiday' },
  { key: 'long', engine: 'long_7_plus', zh: '长假远行', en: 'Long Holiday' }
]

const MOOD_CHIPS: Array<{ key: MoodChipKey; engine: BlindBoxMood | null; zh: string; en: string }> = [
  { key: 'any', engine: null, zh: '随缘盲抽', en: 'Any Mood' },
  { key: 'relax', engine: 'healing', zh: '松弛放空', en: 'Relax' },
  { key: 'active', engine: 'adventure', zh: '活力徒步', en: 'Active' },
  { key: 'heritage', engine: 'culture', zh: '人文古迹', en: 'Heritage' },
  { key: 'local', engine: 'food', zh: '市井烟火', en: 'Local Vibe' }
]

const POPULAR_COUNTRY_CHIPS: ReadonlyArray<{ code: string; zh: string; en: string }> = [
  { code: 'JP', zh: '日本', en: 'Japan' },
  { code: 'KR', zh: '韩国', en: 'South Korea' },
  { code: 'CN', zh: '中国', en: 'China' },
  { code: 'FR', zh: '法国', en: 'France' },
  { code: 'IT', zh: '意大利', en: 'Italy' },
  { code: 'TH', zh: '泰国', en: 'Thailand' },
  { code: 'US', zh: '美国', en: 'United States' }
]

const ALL_MOODS: BlindBoxMood[] = ['healing', 'adventure', 'culture', 'food', 'nature']
const HOLD_DURATION_MS = 1050

export function BlindBoxView() {
  const { snapshot, locale, theme, isReadOnly, bridge, updateSnapshot, toast } = useAtlas()

  const [countryScope, setCountryScope] = useState<string>('GLOBAL')
  const [durationKey, setDurationKey] = useState<DurationChipKey>('weekend')
  const [moodKey, setMoodKey] = useState<MoodChipKey>('any')
  const [collectionTab, setCollectionTab] = useState<'waiting' | 'arrived'>('waiting')
  const [revealedTicket, setRevealedTicket] = useState<BlindBoxTicket | null>(null)

  const [holdProgress, setHoldProgress] = useState(0)
  const [bursting, setBursting] = useState(false)
  const holdRafRef = useRef<number | null>(null)
  const holdStartRef = useRef<number | null>(null)
  const lastHapticStageRef = useRef(0)

  const todayKey = extractIsoDate(new Date().toISOString())
  const usedToday = snapshot.blindBox.drawsByDate[todayKey] ?? 0
  const remainingToday = Math.max(0, BLIND_BOX_DAILY_LIMIT - usedToday)

  const greeting = useMemo(() => getHolidayContextGreeting(new Date(), locale), [locale])
  const availableCountries = useMemo(() => getBlindBoxAvailableCountries(snapshot), [snapshot])
  const countryInfoByCode = useMemo(
    () => new Map(availableCountries.map((c) => [c.code, c])),
    [availableCountries]
  )
  const totalRemainingGlobal = useMemo(
    () => availableCountries.reduce((sum, c) => sum + c.remainingCount, 0),
    [availableCountries]
  )
  const selectedCountryInfo =
    countryScope !== 'GLOBAL' ? countryInfoByCode.get(countryScope) ?? null : null
  const selectedScopeExhausted =
    countryScope !== 'GLOBAL'
      ? (selectedCountryInfo?.remainingCount ?? 0) === 0
      : totalRemainingGlobal === 0

  // Auto-stamp arrival postmarks whenever user has visited within 35 km of any active ticket
  useEffect(() => {
    if (isReadOnly) return
    const matches = checkBlindBoxArrivals(snapshot)
    if (matches.length === 0) return
    const matchMap = new Map(matches.map((m) => [m.ticketId, m.arrivedAt]))
    void updateSnapshot((prev) => ({
      ...prev,
      blindBox: {
        ...prev.blindBox,
        tickets: prev.blindBox.tickets.map((t) => {
          const arrivedAt = matchMap.get(t.id)
          return arrivedAt ? { ...t, status: 'arrived', arrivedAt } : t
        })
      }
    }))
    toast(
      tr(
        locale,
        `太棒了！${matches.length} 张盲盒登机牌已自动加盖到达邮戳！`,
        `Arrived! ${matches.length} Blind Box boarding pass(es) automatically postmarked!`
      ),
      'success'
    )
  }, [snapshot, isReadOnly, updateSnapshot, toast, locale])

  const executeDraw = useCallback(async () => {
    if (isReadOnly) return
    const dur = DURATION_CHIPS.find((c) => c.key === durationKey)?.engine ?? 'weekend'
    const moodCfg = MOOD_CHIPS.find((c) => c.key === moodKey)?.engine ?? null
    const chosenMood: BlindBoxMood =
      moodCfg ?? ALL_MOODS[(snapshot.blindBox.tickets.length + usedToday) % ALL_MOODS.length]

    const result = drawBlindBox(snapshot, {
      duration: dur,
      mood: chosenMood,
      countryScope: countryScope === 'GLOBAL' ? 'GLOBAL' : countryScope,
      now: new Date()
    })
    if (!result.ok) {
      toast(
        result.reason === 'DAILY_LIMIT_REACHED'
          ? tr(locale, '今日 3 次拆盲盒机会已用完，明天再开启新的远方吧。', 'Daily limit of 3 draws reached. Come back tomorrow!')
          : countryScope !== 'GLOBAL'
            ? tr(
                locale,
                '所选国家/地区的候选目的地均已到访或抽取，请切换为「全球」或其他国家继续拆盲盒！',
                'All candidates in this country have been visited or drawn. Switch to Global or another country!'
              )
            : tr(locale, '所有候选目的地均已到访，恭喜你走遍山河！', 'No unvisited candidate destinations remain!'),
        'warning'
      )
      return
    }
    bridge.vibrate?.('heavy')
    setBursting(true)
    setTimeout(() => setBursting(false), 600)
    const ok = await updateSnapshot((prev) => ({
      ...prev,
      blindBox: {
        tickets: [result.ticket, ...prev.blindBox.tickets],
        drawsByDate: result.updatedDrawsByDate
      }
    }))
    if (ok) {
      setRevealedTicket(result.ticket)
      setCollectionTab('waiting')
    }
  }, [isReadOnly, durationKey, moodKey, countryScope, snapshot, usedToday, bridge, updateSnapshot, toast, locale])

  const cancelHold = useCallback(() => {
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current)
      holdRafRef.current = null
    }
    holdStartRef.current = null
    lastHapticStageRef.current = 0
    setHoldProgress(0)
  }, [])

  const startHold = useCallback(() => {
    if (isReadOnly || remainingToday <= 0 || bursting) return
    cancelHold()
    holdStartRef.current = performance.now()
    bridge.vibrate?.('light')
    lastHapticStageRef.current = 1

    const tick = (now: number) => {
      const start = holdStartRef.current
      if (start === null) return
      const pct = Math.min(1, (now - start) / HOLD_DURATION_MS)
      setHoldProgress(pct)
      if (pct >= 0.45 && lastHapticStageRef.current < 2) {
        bridge.vibrate?.('medium')
        lastHapticStageRef.current = 2
      }
      if (pct >= 0.8 && lastHapticStageRef.current < 3) {
        bridge.vibrate?.('medium')
        lastHapticStageRef.current = 3
      }
      if (pct >= 1) {
        cancelHold()
        void executeDraw()
        return
      }
      holdRafRef.current = requestAnimationFrame(tick)
    }
    holdRafRef.current = requestAnimationFrame(tick)
  }, [isReadOnly, remainingToday, bursting, cancelHold, bridge, executeDraw])

  useEffect(() => () => cancelHold(), [cancelHold])

  const handleManualArrive = async (ticketId: string) => {
    if (isReadOnly) return
    const arrivedAt = extractIsoDate(new Date().toISOString())
    const ok = await updateSnapshot((prev) => ({
      ...prev,
      blindBox: {
        ...prev.blindBox,
        tickets: prev.blindBox.tickets.map((t) =>
          t.id === ticketId ? { ...t, status: 'arrived', arrivedAt } : t
        )
      }
    }))
    if (ok) {
      if (revealedTicket?.id === ticketId) {
        setRevealedTicket({ ...revealedTicket, status: 'arrived', arrivedAt })
      }
      toast(tr(locale, '已加盖抵达邮戳！', 'Arrival postmark stamped!'), 'success')
    }
  }

  const waitingTickets = useMemo(
    () => snapshot.blindBox.tickets.filter((t) => t.status === 'active'),
    [snapshot.blindBox.tickets]
  )
  const arrivedTickets = useMemo(
    () => snapshot.blindBox.tickets.filter((t) => t.status === 'arrived'),
    [snapshot.blindBox.tickets]
  )
  const shownTickets = collectionTab === 'waiting' ? waitingTickets : arrivedTickets

  const shakeStage =
    holdProgress > 0.72 ? 3 : holdProgress > 0.36 ? 2 : holdProgress > 0.04 ? 1 : 0
  const shakeAnimation =
    shakeStage === 3
      ? 'asf-shake-3 0.14s infinite'
      : shakeStage === 2
        ? 'asf-shake-2 0.2s infinite'
        : shakeStage === 1
          ? 'asf-shake-1 0.28s infinite'
          : undefined

  return (
    <FeatureRoot theme={theme} testId="blindbox-view" labelledBy="blindbox-view-title">
      <header className="asf-header">
        <div>
          <h1 id="blindbox-view-title" className="asf-title">
            {tr(locale, '下一站旅行盲盒', 'Travel Blind Box')}
          </h1>
          <p className="asf-subtitle" data-testid="blindbox-greeting">
            {greeting}
          </p>
        </div>
        <span className="asf-badge asf-badge-accent" data-testid="blindbox-remaining">
          <Ticket size={14} aria-hidden />
          {tr(
            locale,
            `今日剩余 ${remainingToday} / ${BLIND_BOX_DAILY_LIMIT} 次`,
            `${remainingToday} / ${BLIND_BOX_DAILY_LIMIT} draws left today`
          )}
        </span>
      </header>

      <div className="asf-grid asf-grid-2">
        {/* PREFERENCES & KRAFT PARCEL INTERACTION */}
        <div className="asf-card asf-stack" style={{ gap: 16 }}>
          <div className="asf-stack" style={{ gap: 8 }}>
            <strong className="asf-small">{tr(locale, '目的地范围', 'Destination Scope')}</strong>
            <div className="asf-row" role="group" aria-label={tr(locale, '选择目的地范围', 'Choose destination scope')}>
              <button
                type="button"
                className="asf-chip"
                aria-pressed={countryScope === 'GLOBAL'}
                onClick={() => setCountryScope('GLOBAL')}
                data-testid="blindbox-scope-chip-GLOBAL"
              >
                <Globe2 size={15} aria-hidden />
                {tr(locale, '全球', 'Global')}
              </button>
              {POPULAR_COUNTRY_CHIPS.map((chip) => {
                const info = countryInfoByCode.get(chip.code)
                const label =
                  locale === 'zh-CN' ? info?.nameZh ?? chip.zh : info?.nameEn ?? chip.en
                return (
                  <button
                    key={chip.code}
                    type="button"
                    className="asf-chip"
                    aria-pressed={countryScope === chip.code}
                    onClick={() => setCountryScope(chip.code)}
                    data-testid={`blindbox-scope-chip-${chip.code}`}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
            <select
              className="asf-select"
              value={countryScope}
              onChange={(e) => setCountryScope(e.target.value)}
              aria-label={tr(locale, '选择国家或全球范围', 'Select country or global scope')}
              data-testid="blindbox-scope-select"
            >
              <option value="GLOBAL">
                {tr(
                  locale,
                  `全球（不限国家） · 剩余 ${totalRemainingGlobal} 个候选`,
                  `Global (Worldwide) · ${totalRemainingGlobal} available`
                )}
              </option>
              {availableCountries.map((country) => (
                <option key={country.code} value={country.code}>
                  {locale === 'zh-CN'
                    ? `${country.nameZh} (${country.code}) · 剩余 ${country.remainingCount}`
                    : `${country.nameEn} (${country.code}) · ${country.remainingCount} left`}
                </option>
              ))}
            </select>
            {selectedScopeExhausted && countryScope !== 'GLOBAL' ? (
              <div
                className="asf-alert asf-alert-warn"
                role="status"
                data-testid="blindbox-scope-exhausted"
                style={{ alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}
              >
                <div className="asf-row" style={{ flex: '1 1 200px', gap: 8 }}>
                  <AlertCircle size={16} aria-hidden />
                  <span className="asf-small">
                    {tr(
                      locale,
                      `${selectedCountryInfo?.nameZh ?? countryScope} 的候选目的地均已到访或已抽取，建议切换回「全球」或其他国家继续探索。`,
                      `All candidates in ${selectedCountryInfo?.nameEn ?? countryScope} have already been visited or drawn. Switch to Global or another country to keep unboxing.`
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  className="asf-btn"
                  style={{ minHeight: 36, padding: '0 12px', fontSize: 13 }}
                  onClick={() => setCountryScope('GLOBAL')}
                >
                  {tr(locale, '切换全球', 'Switch to Global')}
                </button>
              </div>
            ) : null}
          </div>

          <div className="asf-stack" style={{ gap: 8 }}>
            <strong className="asf-small">{tr(locale, '假期时长', 'Trip Duration')}</strong>
            <div className="asf-row" role="group" aria-label={tr(locale, '选择时长', 'Choose duration')}>
              {DURATION_CHIPS.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className="asf-chip"
                  aria-pressed={durationKey === chip.key}
                  onClick={() => setDurationKey(chip.key)}
                >
                  {locale === 'zh-CN' ? chip.zh : chip.en}
                </button>
              ))}
            </div>
          </div>

          <div className="asf-stack" style={{ gap: 8 }}>
            <strong className="asf-small">{tr(locale, '此刻心境', 'Travel Mood')}</strong>
            <div className="asf-row" role="group" aria-label={tr(locale, '选择心境', 'Choose mood')}>
              {MOOD_CHIPS.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  className="asf-chip"
                  aria-pressed={moodKey === chip.key}
                  onClick={() => setMoodKey(chip.key)}
                >
                  {locale === 'zh-CN' ? chip.zh : chip.en}
                </button>
              ))}
            </div>
          </div>

          {/* TACTILE KRAFT-PAPER PARCEL WITH TWINE & ? LUGGAGE TAG */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
              padding: '16px 8px'
            }}
          >
            <button
              type="button"
              disabled={isReadOnly || remainingToday <= 0}
              onPointerDown={startHold}
              onPointerUp={cancelHold}
              onPointerLeave={cancelHold}
              onPointerCancel={cancelHold}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  void executeDraw()
                }
              }}
              aria-label={tr(
                locale,
                '长按拆开旅行盲盒牛皮纸包裹（键盘按回车直接抽取）',
                'Press and hold to unbox the travel kraft parcel (press Enter on keyboard to draw)'
              )}
              data-testid="blindbox-parcel-btn"
              style={{
                background: 'transparent',
                border: 0,
                padding: 8,
                cursor: remainingToday > 0 && !isReadOnly ? 'pointer' : 'not-allowed',
                touchAction: 'none',
                userSelect: 'none',
                position: 'relative'
              }}
            >
              <svg
                width="240"
                height="210"
                viewBox="0 0 240 210"
                data-shake={shakeStage}
                style={{
                  display: 'block',
                  animation: shakeAnimation,
                  filter: 'drop-shadow(0 14px 24px rgba(0,0,0,0.35))'
                }}
              >
                <defs>
                  <linearGradient id="asf-kraft-body" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#CFA068" />
                    <stop offset="100%" stopColor="#9A6D3B" />
                  </linearGradient>
                  <linearGradient id="asf-kraft-lid" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#DFB47E" />
                    <stop offset="100%" stopColor="#B5834B" />
                  </linearGradient>
                </defs>

                {/* Parcel Base */}
                <rect x="34" y="76" width="172" height="114" rx="10" fill="url(#asf-kraft-body)" stroke="#6F4C24" strokeWidth="2.5" />
                {/* Parcel Lid (bursts upward on open) */}
                <g style={bursting ? { animation: 'asf-lid-burst 0.55s ease-out forwards' } : undefined}>
                  <rect x="26" y="48" width="188" height="36" rx="8" fill="url(#asf-kraft-lid)" stroke="#6F4C24" strokeWidth="2.5" />
                  {/* Twine horizontal on lid */}
                  <line x1="26" y1="66" x2="214" y2="66" stroke="#F3E5C8" strokeWidth="4" strokeDasharray="7 3" />
                </g>

                {/* Crossed hemp twine */}
                <line x1="120" y1="48" x2="120" y2="190" stroke="#F3E5C8" strokeWidth="5" />
                <line x1="34" y1="132" x2="206" y2="132" stroke="#F3E5C8" strokeWidth="5" />

                {/* Hanging '?' Luggage Tag */}
                <g transform="translate(154, 108) rotate(12)">
                  <path d="M0,-12 L24,-12 L34,0 L34,54 L-10,54 L-10,0 Z" fill="#F6ECD8" stroke="#6F4C24" strokeWidth="2" />
                  <circle cx="12" cy="-2" r="4" fill="#9A6D3B" />
                  <text x="12" y="34" textAnchor="middle" fill="#B83322" fontSize="28" fontWeight="800" fontFamily="Georgia, serif">
                    ?
                  </text>
                </g>

                {/* Cinnabar Wax Seal + Hold Progress Ring */}
                <circle cx="120" cy="132" r="26" fill="#B83322" stroke="#7A1D12" strokeWidth="2.5" />
                <circle cx="120" cy="132" r="20" fill="none" stroke="#F6ECD8" strokeOpacity="0.6" strokeWidth="1.5" />
                {holdProgress > 0 ? (
                  <circle
                    cx="120"
                    cy="132"
                    r="33"
                    fill="none"
                    stroke="#E5B95C"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={`${holdProgress * 2 * Math.PI * 33} ${2 * Math.PI * 33}`}
                    transform="rotate(-90 120 132)"
                  />
                ) : null}
                <text x="120" y="138" textAnchor="middle" fill="#F6ECD8" fontSize="14" fontWeight="800">
                  {holdProgress > 0 ? `${Math.round(holdProgress * 100)}%` : 'SEAL'}
                </text>
              </svg>
            </button>

            <p className="asf-small asf-muted" style={{ margin: 0, textAlign: 'center' }}>
              {remainingToday > 0
                ? tr(
                    locale,
                    '按住牛皮纸包裹不放，伴随震动拆开下一张未到访目的地登机牌',
                    'Press & hold the kraft parcel to shake and burst open an unvisited boarding pass'
                  )
                : tr(
                    locale,
                    '今天的 3 张盲盒登机牌已全部拆完，明日零点刷新。',
                    'All 3 daily draws used — fresh draws arrive tomorrow.'
                  )}
            </p>

            <button
              type="button"
              className="asf-btn asf-btn-primary"
              onClick={() => void executeDraw()}
              disabled={isReadOnly || remainingToday <= 0}
              data-testid="blindbox-quick-draw-btn"
            >
              <PackageOpen size={18} aria-hidden />
              {tr(locale, '立即拆开一份盲盒', 'Unbox Now')}
            </button>
          </div>
        </div>

        {/* FRESHLY REVEALED BOARDING PASS */}
        <div className="asf-stack" style={{ gap: 12 }}>
          {revealedTicket ? (
            <BoardingPassCard
              ticket={revealedTicket}
              locale={locale}
              highlight
              isReadOnly={isReadOnly}
              onMarkArrived={(id) => void handleManualArrive(id)}
            />
          ) : (
            <div className="asf-card asf-empty" style={{ flex: 1, justifyContent: 'center' }}>
              <Gift size={36} aria-hidden style={{ color: 'var(--asf-accent)' }} />
              <strong style={{ color: 'var(--asf-ink)' }}>
                {tr(locale, '下一张登机牌正在等待拆封', 'Your Next Boarding Pass Awaits')}
              </strong>
              <p style={{ margin: 0, maxWidth: 340 }}>
                {tr(
                  locale,
                  '盲盒严格避开你已经去过的地点，优先结合你的心愿单与有效签证推荐真正可出发的灵感目的地。',
                  'Strictly excludes places you have already visited, boosting your wishlist and valid-visa destinations.'
                )}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* WAITING FOR YOU vs ARRIVED COLLECTION */}
      <div className="asf-card asf-stack" style={{ gap: 14 }} data-testid="blindbox-collection">
        <div className="asf-row-between">
          <div className="asf-row" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={collectionTab === 'waiting'}
              aria-pressed={collectionTab === 'waiting'}
              className="asf-chip"
              onClick={() => setCollectionTab('waiting')}
            >
              <Sparkles size={16} aria-hidden />
              {tr(locale, `在远方等你 (${waitingTickets.length})`, `Waiting for You (${waitingTickets.length})`)}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={collectionTab === 'arrived'}
              aria-pressed={collectionTab === 'arrived'}
              className="asf-chip"
              onClick={() => setCollectionTab('arrived')}
            >
              <CheckCircle2 size={16} aria-hidden />
              {tr(locale, `已抵达邮戳 (${arrivedTickets.length})`, `Arrived (${arrivedTickets.length})`)}
            </button>
          </div>
        </div>

        {shownTickets.length === 0 ? (
          <div className="asf-empty">
            <Ticket size={28} aria-hidden />
            <p style={{ margin: 0 }}>
              {collectionTab === 'waiting'
                ? tr(locale, '当前还没有待启程的盲盒登机牌，拆开上方牛皮纸包裹吧！', 'No active boarding passes yet — unbox the parcel above!')
                : tr(locale, '尚无已兑现抵达的盲盒。当你去到盲盒目的地 35 km 内，将自动加盖到达邮戳！', 'No arrived tickets yet. Visit within 35 km of a ticket to auto-stamp its arrival postmark!')}
            </p>
          </div>
        ) : (
          <div className="asf-grid asf-grid-2">
            {shownTickets.map((ticket) => (
              <BoardingPassCard
                key={ticket.id}
                ticket={ticket}
                locale={locale}
                isReadOnly={isReadOnly}
                onMarkArrived={(id) => void handleManualArrive(id)}
              />
            ))}
          </div>
        )}
      </div>
    </FeatureRoot>
  )
}
