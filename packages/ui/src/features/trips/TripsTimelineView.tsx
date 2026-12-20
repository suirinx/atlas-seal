import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CalendarClock,
  Compass,
  Download,
  Edit3,
  Mail,
  MapPin,
  Plus,
  Route,
  Sparkles,
  Trash2,
  X
} from 'lucide-react'
import {
  COUNTRY_BY_CODE,
  PRIVACY_MASK_TEXT,
  discoverTrips,
  extractIsoDate,
  generateEntityId,
  maskCoordinates,
  maskSensitiveText,
  type PlaceVisit,
  type Trip
} from '@atlas-seal/core'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'
import { FeatureRoot, StatTile, ThemeScope, formatDate, formatNumber, tr } from '../sync/kit'
import { PostcardStudioModal } from './PostcardStudioModal'
import { RoutePlaybackCanvas, type RouteStop } from './RoutePlaybackCanvas'
import { buildTripGpx, safeFileStem, todayStamp } from './exportUtils'

interface TripFormState {
  id: string | null
  title: string
  startedAt: string
  endedAt: string
  notes: string
  visitIds: string[]
}

export function TripsTimelineView() {
  const {
    snapshot,
    displaySnapshot,
    locale,
    theme,
    privacyMode,
    isReadOnly,
    bridge,
    updateSnapshot,
    selectedVisitId,
    setSelectedVisitId,
    toast
  } = useAtlas()

  const [selectedTripId, setSelectedTripId] = useState<string | null>(null)
  const [postcardOpen, setPostcardOpen] = useState(false)
  const [editor, setEditor] = useState<TripFormState | null>(null)
  const [focusStopNonce, setFocusStopNonce] = useState(0)

  const routeSectionRef = useRef<HTMLDivElement | null>(null)
  const standaloneVisitRef = useRef<HTMLDivElement | null>(null)
  const visitRowRefs = useRef<Map<string, HTMLLIElement>>(new Map())

  const sortedDisplayTrips = useMemo(
    () => displaySnapshot.trips.slice().sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    [displaySnapshot.trips]
  )

  const selectedVisitDisplay = useMemo(
    () => (selectedVisitId ? displaySnapshot.visits.find((v) => v.id === selectedVisitId) ?? null : null),
    [selectedVisitId, displaySnapshot.visits]
  )

  const tripContainingSelectedVisit = useMemo(() => {
    if (!selectedVisitId) return null
    const visit = displaySnapshot.visits.find((v) => v.id === selectedVisitId)
    return (
      sortedDisplayTrips.find(
        (t) => t.visitIds.includes(selectedVisitId) || (visit?.tripId && visit.tripId === t.id)
      ) ?? null
    )
  }, [selectedVisitId, displaySnapshot.visits, sortedDisplayTrips])

  // Auto-select the trip containing `selectedVisitId` (from Must-Visit / Country "Back to That Day")
  // and scroll the highlighted visit (or standalone visit card) into view.
  useEffect(() => {
    if (!selectedVisitId) return
    if (tripContainingSelectedVisit) {
      setSelectedTripId(tripContainingSelectedVisit.id)
      setFocusStopNonce((n) => n + 1)
    }
    const raf = requestAnimationFrame(() => {
      const row = visitRowRefs.current.get(selectedVisitId)
      if (row && typeof row.scrollIntoView === 'function') {
        row.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (standaloneVisitRef.current && typeof standaloneVisitRef.current.scrollIntoView === 'function') {
        standaloneVisitRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
    })
    return () => cancelAnimationFrame(raf)
  }, [selectedVisitId, tripContainingSelectedVisit])

  const activeTripId =
    selectedTripId && sortedDisplayTrips.some((t) => t.id === selectedTripId)
      ? selectedTripId
      : tripContainingSelectedVisit?.id ?? sortedDisplayTrips[0]?.id ?? null

  const activeDisplayTrip = useMemo(
    () => sortedDisplayTrips.find((t) => t.id === activeTripId) ?? null,
    [sortedDisplayTrips, activeTripId]
  )
  const activeRawTrip = useMemo(
    () => snapshot.trips.find((t) => t.id === activeTripId) ?? null,
    [snapshot.trips, activeTripId]
  )

  // Auto-discover >80 km trips not yet collected
  const suggestedTrips = useMemo(() => {
    const existingVisitIds = new Set<string>()
    for (const trip of snapshot.trips) {
      for (const vid of trip.visitIds) existingVisitIds.add(vid)
    }
    const candidates = discoverTrips(snapshot.visits, snapshot.profile.homeCoords)
    return candidates.filter((cand) => {
      if (cand.visitIds.length === 0) return false
      const covered = cand.visitIds.filter((id) => existingVisitIds.has(id)).length
      return covered < cand.visitIds.length * 0.7
    })
  }, [snapshot.visits, snapshot.trips, snapshot.profile.homeCoords])

  const linkedDisplayVisits = useMemo(() => {
    if (!activeDisplayTrip) return [] as PlaceVisit[]
    const set = new Set(activeDisplayTrip.visitIds)
    return displaySnapshot.visits
      .filter((v) => set.has(v.id) || v.tripId === activeDisplayTrip.id)
      .sort((a, b) => a.arrivedAt.localeCompare(b.arrivedAt))
  }, [activeDisplayTrip, displaySnapshot.visits])

  const groupedByDay = useMemo(() => {
    const groups = new Map<string, PlaceVisit[]>()
    for (const v of linkedDisplayVisits) {
      const day = extractIsoDate(v.arrivedAt)
      const list = groups.get(day) ?? []
      list.push(v)
      groups.set(day, list)
    }
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]))
  }, [linkedDisplayVisits])

  const { routePath, routeStops } = useMemo(() => {
    if (!activeRawTrip || !activeDisplayTrip) {
      return { routePath: [] as Array<{ lat: number; lng: number }>, routeStops: [] as RouteStop[] }
    }
    const tracks = snapshot.tracks
      .filter((t) => activeRawTrip.trackIds.includes(t.id) || t.tripId === activeRawTrip.id)
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt))

    const pts: Array<{ lat: number; lng: number }> = []
    for (const trk of tracks) {
      for (const pt of trk.points) pts.push({ lat: pt.lat, lng: pt.lng })
    }
    if (pts.length < 2) {
      for (const v of linkedDisplayVisits) pts.push({ lat: v.lat, lng: v.lng })
    }
    const stops: RouteStop[] = linkedDisplayVisits.map((v) => ({
      id: v.id,
      lat: v.lat,
      lng: v.lng,
      label: privacyMode ? PRIVACY_MASK_TEXT : v.placeName || v.cityName,
      date: extractIsoDate(v.arrivedAt)
    }))
    return { routePath: pts, routeStops: stops }
  }, [activeRawTrip, activeDisplayTrip, snapshot.tracks, linkedDisplayVisits, privacyMode])

  const collectSuggestedTrips = async (toCollect: Trip[]) => {
    if (toCollect.length === 0 || isReadOnly) return
    const ok = await updateSnapshot((prev) => {
      const added = toCollect.map((cand) => ({
        ...cand,
        id: generateEntityId('trip')
      }))
      const visitToTrip = new Map<string, string>()
      for (const item of added) {
        for (const vid of item.visitIds) visitToTrip.set(vid, item.id)
      }
      return {
        ...prev,
        trips: [...added, ...prev.trips],
        visits: prev.visits.map((v) => {
          const tid = visitToTrip.get(v.id)
          return tid ? { ...v, tripId: tid } : v
        })
      }
    })
    if (ok) {
      toast(
        tr(locale, `已一键收录 ${toCollect.length} 趟远行旅程`, `Collected ${toCollect.length} discovered trip(s)`),
        'success'
      )
    }
  }

  const handleExportGpx = async () => {
    if (!activeRawTrip) return
    const xml = buildTripGpx(snapshot, activeRawTrip, privacyMode)
    const bytes = new TextEncoder().encode(xml)
    const stem = safeFileStem(privacyMode ? 'trip-masked' : activeRawTrip.title, 'trip')
    const filename = `atlasseal-${stem}.gpx`
    const ok = await bridge.saveBinaryFile(filename, bytes, 'application/gpx+xml')
    if (ok) {
      toast(
        tr(
          locale,
          privacyMode ? `已导出脱敏 GPX：${filename}` : `已导出 GPX 轨迹：${filename}`,
          privacyMode ? `Exported privacy-masked GPX: ${filename}` : `Exported GPX: ${filename}`
        ),
        'success'
      )
    }
  }

  const openCreateEditor = () => {
    setEditor({
      id: null,
      title: '',
      startedAt: todayStamp(),
      endedAt: todayStamp(),
      notes: '',
      visitIds: []
    })
  }

  const openEditEditor = () => {
    if (!activeRawTrip || privacyMode) return
    setEditor({
      id: activeRawTrip.id,
      title: activeRawTrip.title,
      startedAt: extractIsoDate(activeRawTrip.startedAt),
      endedAt: extractIsoDate(activeRawTrip.endedAt),
      notes: activeRawTrip.notes ?? '',
      visitIds: [...activeRawTrip.visitIds]
    })
  }

  const handleSaveEditor = async () => {
    if (!editor || isReadOnly || privacyMode) return
    const title = editor.title.trim()
    if (!title) {
      toast(tr(locale, '请输入旅程标题', 'Please enter a trip title'), 'warning')
      return
    }
    const chosenVisits = snapshot.visits.filter((v) => editor.visitIds.includes(v.id))
    const countries = Array.from(new Set(chosenVisits.map((v) => v.countryCode)))
    const cities = Array.from(new Set(chosenVisits.map((v) => v.cityId).filter(Boolean) as string[]))
    const ok = await updateSnapshot((prev) => {
      if (editor.id) {
        return {
          ...prev,
          trips: prev.trips.map((t) =>
            t.id === editor.id
              ? {
                  ...t,
                  title,
                  startedAt: editor.startedAt,
                  endedAt: editor.endedAt,
                  notes: editor.notes.trim() || undefined,
                  visitIds: editor.visitIds,
                  countryCodes: countries.length > 0 ? countries : t.countryCodes,
                  cityIds: cities.length > 0 ? cities : t.cityIds,
                  autoDiscovered: false
                }
              : t
          )
        }
      }
      const created: Trip = {
        id: generateEntityId('trip'),
        title,
        startedAt: editor.startedAt,
        endedAt: editor.endedAt,
        countryCodes: countries,
        cityIds: cities,
        visitIds: editor.visitIds,
        trackIds: [],
        distanceKm: 0,
        notes: editor.notes.trim() || undefined,
        autoDiscovered: false
      }
      setSelectedTripId(created.id)
      return { ...prev, trips: [created, ...prev.trips] }
    })
    if (ok) {
      setEditor(null)
      toast(tr(locale, '旅程已保存', 'Trip saved'), 'success')
    }
  }

  const handleDeleteTrip = async (tripId: string) => {
    if (isReadOnly) return
    const ok = await updateSnapshot((prev) => ({
      ...prev,
      trips: prev.trips.filter((t) => t.id !== tripId),
      visits: prev.visits.map((v) => (v.tripId === tripId ? { ...v, tripId: undefined } : v))
    }))
    if (ok) {
      if (selectedTripId === tripId) setSelectedTripId(null)
      toast(tr(locale, '已删除该旅程归档', 'Trip removed'), 'info')
    }
  }

  return (
    <FeatureRoot theme={theme} testId="trips-view" labelledBy="trips-view-title">
      <header className="asf-header">
        <div>
          <h1 id="trips-view-title" className="asf-title">
            {tr(locale, '山海旅程与时间轴', 'Trips & Route Timeline')}
          </h1>
          <p className="asf-subtitle">
            {tr(
              locale,
              '自动聚合同行 >80 km 远行，支持路线动画回放、GPX 导出与时空胶囊明信片。',
              'Auto-discover >80 km journeys with animated route playback, GPX export, and time-capsule postcards.'
            )}
          </p>
        </div>
        <button
          type="button"
          className="asf-btn asf-btn-primary"
          onClick={openCreateEditor}
          disabled={isReadOnly || privacyMode}
          data-testid="trips-create-btn"
        >
          <Plus size={18} aria-hidden />
          {tr(locale, '新建旅程', 'New Trip')}
        </button>
      </header>

      {/* AUTO-DISCOVERED >80 KM SUGGESTION BANNER */}
      {suggestedTrips.length > 0 ? (
        <div className="asf-card asf-stack" style={{ gap: 10, borderColor: 'var(--asf-accent)' }} data-testid="trips-discover-banner">
          <div className="asf-row-between">
            <div className="asf-row">
              <Sparkles size={18} aria-hidden style={{ color: 'var(--asf-accent)' }} />
              <strong>
                {tr(
                  locale,
                  `发现 ${suggestedTrips.length} 趟距常驻地 >80 km 的未收录远行`,
                  `Discovered ${suggestedTrips.length} uncollected trip(s) >80 km from home`
                )}
              </strong>
            </div>
            <button
              type="button"
              className="asf-btn asf-btn-primary"
              onClick={() => void collectSuggestedTrips(suggestedTrips)}
              disabled={isReadOnly}
              data-testid="trips-collect-all-btn"
            >
              {tr(locale, '一键全部收录', 'One-Click Collect All')}
            </button>
          </div>
          <div className="asf-row">
            {suggestedTrips.slice(0, 4).map((cand) => (
              <button
                key={cand.id}
                type="button"
                className="asf-chip"
                onClick={() => void collectSuggestedTrips([cand])}
                disabled={isReadOnly}
              >
                <Plus size={14} aria-hidden />
                {maskSensitiveText(cand.title, privacyMode)} ({cand.visitIds.length}
                {tr(locale, '站', ' stops')})
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="asf-grid asf-grid-side">
        {/* SELECTED TRIP DETAIL + PLAYBACK + TIMELINE */}
        <div className="asf-stack" style={{ gap: 16 }}>
          {/* STANDALONE FOCUSED VISIT CARD (when jumpToVisit targets a visit not yet in any trip) */}
          {selectedVisitDisplay && !tripContainingSelectedVisit ? (
            <div
              ref={standaloneVisitRef}
              className="asf-card asf-stack"
              style={{ gap: 10, borderColor: 'var(--asf-accent)', borderWidth: 2 }}
              data-testid="standalone-focused-visit"
            >
              <div className="asf-row-between">
                <div className="asf-row">
                  <span className="asf-badge asf-badge-accent">
                    <MapPin size={13} aria-hidden />
                    {tr(locale, '已定位到那一天（独立足迹）', 'Focused Visit (Unassigned)')}
                  </span>
                  <strong className="asf-small">{formatDate(locale, selectedVisitDisplay.arrivedAt)}</strong>
                </div>
                <button
                  type="button"
                  className="asf-icon-btn"
                  onClick={() => setSelectedVisitId(null)}
                  aria-label={tr(locale, '清除定位', 'Clear focus')}
                >
                  <X size={16} aria-hidden />
                </button>
              </div>
              <div className="asf-stack" style={{ gap: 4 }}>
                <strong style={{ fontSize: 17 }}>
                  {selectedVisitDisplay.placeName
                    ? `${selectedVisitDisplay.placeName} · ${selectedVisitDisplay.cityName}`
                    : selectedVisitDisplay.cityName}
                </strong>
                <span className="asf-small asf-muted">
                  {COUNTRY_BY_CODE.get(selectedVisitDisplay.countryCode)
                    ? locale === 'zh-CN'
                      ? COUNTRY_BY_CODE.get(selectedVisitDisplay.countryCode)!.nameZh
                      : COUNTRY_BY_CODE.get(selectedVisitDisplay.countryCode)!.nameEn
                    : selectedVisitDisplay.countryCode}
                  {' · '}
                  {maskCoordinates(selectedVisitDisplay.lat, selectedVisitDisplay.lng, privacyMode)}
                </span>
                {selectedVisitDisplay.notes ? (
                  <p className="asf-small" style={{ margin: '4px 0 0' }}>
                    {selectedVisitDisplay.notes}
                  </p>
                ) : null}
              </div>
              {!isReadOnly && !privacyMode ? (
                <div>
                  <button
                    type="button"
                    className="asf-btn asf-btn-primary"
                    onClick={() =>
                      setEditor({
                        id: null,
                        title: selectedVisitDisplay.cityName,
                        startedAt: extractIsoDate(selectedVisitDisplay.arrivedAt),
                        endedAt: extractIsoDate(selectedVisitDisplay.departedAt ?? selectedVisitDisplay.arrivedAt),
                        notes: selectedVisitDisplay.notes ?? '',
                        visitIds: [selectedVisitDisplay.id]
                      })
                    }
                  >
                    <Plus size={16} aria-hidden />
                    {tr(locale, '为此站点创建旅程', 'Create Trip from Visit')}
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {activeDisplayTrip && activeRawTrip ? (
            <>
              <div ref={routeSectionRef} className="asf-card asf-stack" style={{ gap: 14 }}>
                <div className="asf-row-between">
                  <div>
                    <h2 className="asf-card-title" style={{ margin: 0, fontSize: 20 }}>
                      <Route size={20} aria-hidden />
                      {activeDisplayTrip.title}
                    </h2>
                    <p className="asf-small asf-muted" style={{ margin: '4px 0 0' }}>
                      {formatDate(locale, activeDisplayTrip.startedAt)} — {formatDate(locale, activeDisplayTrip.endedAt)}
                      {' · '}
                      {formatNumber(locale, Math.round(activeDisplayTrip.distanceKm))} km
                    </p>
                  </div>
                  <div className="asf-row">
                    <button
                      type="button"
                      className="asf-btn asf-btn-primary"
                      onClick={() => setPostcardOpen(true)}
                      data-testid="trips-open-postcard-btn"
                    >
                      <Mail size={18} aria-hidden />
                      {tr(locale, '制作明信片', 'Postcard Studio')}
                    </button>
                    <button
                      type="button"
                      className="asf-btn"
                      onClick={() => void handleExportGpx()}
                      data-testid="trips-export-gpx-btn"
                    >
                      <Download size={18} aria-hidden />
                      {tr(locale, '导出 GPX', 'Export GPX')}
                    </button>
                    {!privacyMode && !isReadOnly ? (
                      <button
                        type="button"
                        className="asf-icon-btn"
                        onClick={openEditEditor}
                        aria-label={tr(locale, '编辑旅程', 'Edit trip')}
                      >
                        <Edit3 size={18} aria-hidden />
                      </button>
                    ) : null}
                    {!isReadOnly ? (
                      <button
                        type="button"
                        className="asf-icon-btn"
                        onClick={() => void handleDeleteTrip(activeRawTrip.id)}
                        aria-label={tr(locale, '删除旅程', 'Delete trip')}
                      >
                        <Trash2 size={18} aria-hidden />
                      </button>
                    ) : null}
                  </div>
                </div>

                <div className="asf-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
                  <StatTile value={activeDisplayTrip.countryCodes.length} label={tr(locale, '国家 / 地区', 'Countries')} />
                  <StatTile value={linkedDisplayVisits.length} label={tr(locale, '到访站点', 'Stops')} />
                  <StatTile value={`${formatNumber(locale, Math.round(activeDisplayTrip.distanceKm))} km`} label={tr(locale, '里程', 'Distance')} />
                  <StatTile
                    value={activeDisplayTrip.postcardCapsuleDate ? activeDisplayTrip.postcardCapsuleDate : '—'}
                    label={tr(locale, '胶囊开启日', 'Time Capsule')}
                  />
                </div>

                {activeDisplayTrip.notes ? (
                  <p className="asf-small" style={{ margin: 0 }}>{activeDisplayTrip.notes}</p>
                ) : null}

                <RoutePlaybackCanvas
                  path={routePath}
                  stops={routeStops}
                  theme={theme}
                  locale={locale}
                  focusStopId={selectedVisitId}
                  focusNonce={focusStopNonce}
                />
              </div>

              {/* DAY-BY-DAY TIMELINE */}
              <div className="asf-card asf-stack" style={{ gap: 12 }} data-testid="trips-day-timeline">
                <h3 className="asf-card-title" style={{ margin: 0 }}>
                  <Compass size={18} aria-hidden />
                  {tr(locale, '逐日行程时间轴', 'Day-by-Day Timeline')}
                </h3>
                {groupedByDay.length === 0 ? (
                  <p className="asf-small asf-muted" style={{ margin: 0 }}>
                    {tr(locale, '此旅程尚未关联具体站点，可在编辑中勾选关联足迹。', 'No stops linked yet; edit this trip to attach visits.')}
                  </p>
                ) : (
                  groupedByDay.map(([day, dayVisits], dayIdx) => (
                    <div key={day} className="asf-stack" style={{ gap: 6 }}>
                      <div className="asf-row">
                        <span className="asf-badge asf-badge-accent">
                          {tr(locale, `第 ${dayIdx + 1} 天`, `Day ${dayIdx + 1}`)}
                        </span>
                        <strong className="asf-small">{formatDate(locale, day)}</strong>
                      </div>
                      <ul className="asf-list">
                        {dayVisits.map((v) => {
                          const country = COUNTRY_BY_CODE.get(v.countryCode)
                          const isHighlighted = selectedVisitId === v.id
                          return (
                            <li
                              key={v.id}
                              ref={(el) => {
                                if (el) visitRowRefs.current.set(v.id, el)
                                else visitRowRefs.current.delete(v.id)
                              }}
                              className="asf-list-item"
                              aria-current={isHighlighted ? 'true' : undefined}
                              data-testid={isHighlighted ? 'highlighted-visit' : `timeline-visit-${v.id}`}
                              style={
                                isHighlighted
                                  ? { borderColor: 'var(--asf-accent)', borderWidth: 2 }
                                  : undefined
                              }
                            >
                              <MapPin
                                size={16}
                                aria-hidden
                                style={{ color: isHighlighted ? 'var(--asf-accent)' : 'var(--asf-cyan)', flexShrink: 0 }}
                              />
                              <div className="asf-stack" style={{ gap: 2, flex: 1 }}>
                                <div className="asf-row" style={{ gap: 6 }}>
                                  <strong className="asf-small">
                                    {v.placeName ? `${v.placeName} · ${v.cityName}` : v.cityName}
                                  </strong>
                                  {isHighlighted ? (
                                    <span className="asf-badge asf-badge-accent">
                                      {tr(locale, '当前定位', 'Focused')}
                                    </span>
                                  ) : null}
                                </div>
                                <span className="asf-small asf-muted">
                                  {country ? (locale === 'zh-CN' ? country.nameZh : country.nameEn) : v.countryCode}
                                  {v.notes ? ` · ${v.notes}` : ''}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="asf-btn asf-btn-ghost"
                                onClick={() => {
                                  setSelectedVisitId(v.id)
                                  setFocusStopNonce((n) => n + 1)
                                  routeSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                                }}
                              >
                                {tr(locale, '路线定位', 'Locate on Route')}
                              </button>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <div className="asf-card asf-empty">
              <Route size={32} aria-hidden />
              <p style={{ margin: 0 }}>
                {tr(locale, '暂无旅程记录。导入照片 EXIF / GPX 或点击右上角「新建旅程」开始归档。', 'No trips yet. Collect an auto-discovered trip or create one above.')}
              </p>
            </div>
          )}
        </div>

        {/* TRIP LIST SIDEBAR */}
        <div className="asf-card asf-stack" style={{ gap: 12 }} data-testid="trips-list">
          <div className="asf-row-between">
            <h2 className="asf-card-title" style={{ margin: 0 }}>
              {tr(locale, '全部旅程档案', 'All Trips')}
            </h2>
            <span className="asf-badge">{sortedDisplayTrips.length}</span>
          </div>
          <ul className="asf-list">
            {sortedDisplayTrips.map((trip) => (
              <li
                key={trip.id}
                className="asf-list-item"
                aria-current={trip.id === activeTripId ? 'true' : undefined}
                style={{ cursor: 'pointer' }}
                onClick={() => setSelectedTripId(trip.id)}
              >
                <div className="asf-stack" style={{ gap: 4, flex: 1 }}>
                  <strong className="asf-small asf-truncate">{trip.title}</strong>
                  <span className="asf-small asf-muted">
                    {extractIsoDate(trip.startedAt)} → {extractIsoDate(trip.endedAt)}
                  </span>
                  <div className="asf-row">
                    <span className="asf-badge">{Math.round(trip.distanceKm)} km</span>
                    {trip.postcardCapsuleDate ? (
                      <span className="asf-badge asf-badge-accent">
                        <CalendarClock size={12} aria-hidden />
                        {trip.postcardCapsuleDate}
                      </span>
                    ) : null}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* MANUAL TRIP CREATE / EDIT MODAL */}
      <Modal
        open={Boolean(editor)}
        onClose={() => setEditor(null)}
        title={editor?.id ? tr(locale, '编辑旅程', 'Edit Trip') : tr(locale, '新建旅程', 'Create Trip')}
        size="md"
        closeLabel={tr(locale, '取消', 'Cancel')}
        footer={
          <ThemeScope theme={theme} className="asf-row-between">
            <button type="button" className="asf-btn" onClick={() => setEditor(null)}>
              {tr(locale, '取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="asf-btn asf-btn-primary"
              onClick={() => void handleSaveEditor()}
              disabled={privacyMode || isReadOnly}
            >
              {tr(locale, '保存旅程', 'Save Trip')}
            </button>
          </ThemeScope>
        }
      >
        {editor ? (
          <ThemeScope theme={theme} className="asf-stack">
            <label className="asf-label">
              <span>{tr(locale, '旅程名称', 'Trip Title')}</span>
              <input
                type="text"
                className="asf-input"
                value={privacyMode ? PRIVACY_MASK_TEXT : editor.title}
                disabled={privacyMode || isReadOnly}
                onChange={(e) => setEditor({ ...editor, title: e.target.value })}
                placeholder={privacyMode ? PRIVACY_MASK_TEXT : tr(locale, '例如：京都秋枫行', 'e.g. Autumn in Kyoto')}
              />
            </label>
            <div className="asf-grid asf-grid-2">
              <label className="asf-label">
                <span>{tr(locale, '出发日期', 'Start Date')}</span>
                <input
                  type="date"
                  className="asf-input"
                  value={editor.startedAt}
                  disabled={privacyMode || isReadOnly}
                  onChange={(e) => setEditor({ ...editor, startedAt: e.target.value })}
                />
              </label>
              <label className="asf-label">
                <span>{tr(locale, '返程日期', 'End Date')}</span>
                <input
                  type="date"
                  className="asf-input"
                  value={editor.endedAt}
                  disabled={privacyMode || isReadOnly}
                  onChange={(e) => setEditor({ ...editor, endedAt: e.target.value })}
                />
              </label>
            </div>
            <label className="asf-label">
              <span>{tr(locale, '旅途随记', 'Notes')}</span>
              <textarea
                className="asf-textarea"
                value={privacyMode ? PRIVACY_MASK_TEXT : editor.notes}
                disabled={privacyMode || isReadOnly}
                onChange={(e) => setEditor({ ...editor, notes: e.target.value })}
              />
            </label>
            {displaySnapshot.visits.length > 0 ? (
              <div className="asf-stack" style={{ gap: 6 }}>
                <span className="asf-small" style={{ fontWeight: 600 }}>
                  {tr(locale, '关联到访站点', 'Attach Visits')}
                </span>
                <div style={{ maxHeight: 180, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {displaySnapshot.visits.slice(0, 30).map((v) => {
                    const checked = editor.visitIds.includes(v.id)
                    return (
                      <label key={v.id} className="asf-row" style={{ cursor: privacyMode ? 'not-allowed' : 'pointer', minHeight: 40 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={privacyMode || isReadOnly}
                          onChange={(e) =>
                            setEditor({
                              ...editor,
                              visitIds: e.target.checked
                                ? [...editor.visitIds, v.id]
                                : editor.visitIds.filter((id) => id !== v.id)
                            })
                          }
                          style={{ width: 18, height: 18, accentColor: 'var(--asf-accent)' }}
                        />
                        <span className="asf-small">
                          {extractIsoDate(v.arrivedAt)} · {privacyMode ? PRIVACY_MASK_TEXT : v.cityName}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </ThemeScope>
        ) : null}
      </Modal>

      <PostcardStudioModal
        open={postcardOpen}
        onClose={() => setPostcardOpen(false)}
        trip={activeRawTrip}
        displayTrip={activeDisplayTrip}
        visits={linkedDisplayVisits}
      />
    </FeatureRoot>
  )
}
