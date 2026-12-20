import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Calendar,
  CheckSquare,
  EyeOff,
  Lock,
  MapPin,
  Route,
  Search,
  Square,
  Trash2,
  X
} from 'lucide-react'
import {
  COUNTRY_BY_CODE,
  clearAllTracksAndVisitsFromSnapshot,
  clearAllTracksFromSnapshot,
  generateEntityId,
  removeTracksFromSnapshot,
  removeVisitsFromSnapshot,
  t,
  type AppLocale,
  type PlaceVisit,
  type TrackSegment
} from '@atlas-seal/core'
import type { MediaBlobRecord } from '@atlas-seal/storage'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'

export interface TrackManagerModalProps {
  open: boolean
  onClose: () => void
  initialTab?: 'tracks' | 'visits'
}

type ManagerTab = 'tracks' | 'visits'

type PendingBatchConfirm =
  | { kind: 'delete_tracks'; ids: string[] }
  | { kind: 'clear_all_tracks'; count: number }
  | { kind: 'delete_visits'; ids: string[] }
  | { kind: 'clear_all_tracks_and_visits'; trackCount: number; visitCount: number; tripCount: number }
  | null

function formatSourceLabel(
  source: TrackSegment['source'] | PlaceVisit['source'],
  locale: AppLocale
): string {
  switch (source) {
    case 'gps_session':
      return 'GPS'
    case 'gpx':
      return 'GPX'
    case 'csv':
      return 'CSV'
    case 'exif':
      return 'EXIF'
    case 'manual':
      return locale === 'zh-CN' ? '手动' : 'Manual'
    case 'demo':
      return locale === 'zh-CN' ? '示例' : 'Demo'
  }
}

function sourceBadgeClass(source: TrackSegment['source'] | PlaceVisit['source']): string {
  if (source === 'gps_session') return 'as-badge as-badge-jade'
  if (source === 'gpx' || source === 'csv') return 'as-badge'
  return 'as-badge as-badge-muted'
}

export function TrackManagerModal({
  open,
  onClose,
  initialTab = 'tracks'
}: TrackManagerModalProps) {
  const {
    snapshot,
    displaySnapshot,
    locale,
    privacyMode,
    isReadOnly,
    isDemoMode,
    store,
    updateSnapshot,
    refreshRollback,
    toast
  } = useAtlas()

  const [tab, setTab] = useState<ManagerTab>(initialTab)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<string>>(() => new Set())
  const [selectedVisitIds, setSelectedVisitIds] = useState<Set<string>>(() => new Set())
  const [inlineDeleteRowId, setInlineDeleteRowId] = useState<string | null>(null)
  const [pendingConfirm, setPendingConfirm] = useState<PendingBatchConfirm>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (open) {
      setTab(initialTab)
      setSearchQuery('')
      setSelectedTrackIds(new Set())
      setSelectedVisitIds(new Set())
      setInlineDeleteRowId(null)
      setPendingConfirm(null)
    }
  }, [open, initialTab])

  const sortedTracks = useMemo(
    () =>
      displaySnapshot.tracks
        .slice()
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
    [displaySnapshot.tracks]
  )

  const sortedVisits = useMemo(
    () =>
      displaySnapshot.visits
        .slice()
        .sort((a, b) => b.arrivedAt.localeCompare(a.arrivedAt)),
    [displaySnapshot.visits]
  )

  const totalTrackKm = useMemo(
    () => sortedTracks.reduce((sum, item) => sum + item.distanceKm, 0),
    [sortedTracks]
  )

  const filteredTracks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return sortedTracks
    return sortedTracks.filter((tr) => {
      const src = formatSourceLabel(tr.source, locale).toLowerCase()
      return (
        tr.name.toLowerCase().includes(q) ||
        tr.startedAt.slice(0, 10).includes(q) ||
        src.includes(q) ||
        tr.countryCodes.some((c) => c.toLowerCase().includes(q))
      )
    })
  }, [sortedTracks, searchQuery, locale])

  const filteredVisits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return sortedVisits
    return sortedVisits.filter((v) => {
      const country = COUNTRY_BY_CODE.get(v.countryCode)
      const countryZh = country?.nameZh.toLowerCase() ?? ''
      const countryEn = country?.nameEn.toLowerCase() ?? ''
      const src = formatSourceLabel(v.source, locale).toLowerCase()
      return (
        v.cityName.toLowerCase().includes(q) ||
        (v.placeName?.toLowerCase().includes(q) ?? false) ||
        v.countryCode.toLowerCase().includes(q) ||
        countryZh.includes(q) ||
        countryEn.includes(q) ||
        v.arrivedAt.slice(0, 10).includes(q) ||
        src.includes(q)
      )
    })
  }, [sortedVisits, searchQuery, locale])

  const visibleTrackIds = useMemo(() => filteredTracks.map((tr) => tr.id), [filteredTracks])
  const visibleVisitIds = useMemo(() => filteredVisits.map((v) => v.id), [filteredVisits])

  const allVisibleTracksSelected =
    visibleTrackIds.length > 0 && visibleTrackIds.every((id) => selectedTrackIds.has(id))
  const allVisibleVisitsSelected =
    visibleVisitIds.length > 0 && visibleVisitIds.every((id) => selectedVisitIds.has(id))

  const toggleTrackSelection = (id: string) => {
    if (isReadOnly) return
    setSelectedTrackIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleVisitSelection = (id: string) => {
    if (isReadOnly) return
    setSelectedVisitIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleSelectAllTracks = () => {
    if (isReadOnly) return
    setSelectedTrackIds((prev) => {
      const next = new Set(prev)
      if (allVisibleTracksSelected) {
        for (const id of visibleTrackIds) next.delete(id)
      } else {
        for (const id of visibleTrackIds) next.add(id)
      }
      return next
    })
  }

  const toggleSelectAllVisits = () => {
    if (isReadOnly) return
    setSelectedVisitIds((prev) => {
      const next = new Set(prev)
      if (allVisibleVisitsSelected) {
        for (const id of visibleVisitIds) next.delete(id)
      } else {
        for (const id of visibleVisitIds) next.add(id)
      }
      return next
    })
  }

  const savePreClearRollback = async (sourceLabel: string): Promise<boolean> => {
    if (isDemoMode || isReadOnly) return false
    try {
      const persisted = await store.load()
      const existingMediaIds = await store.listMediaIds()
      const backupMedia: Record<string, MediaBlobRecord> = {}
      for (const mediaId of existingMediaIds) {
        const blob = await store.getMedia(mediaId)
        if (blob) {
          backupMedia[mediaId] = blob
        }
      }
      await store.saveRollbackBackup({
        id: generateEntityId('rollback'),
        createdAt: new Date().toISOString(),
        reason: 'pre-clear-tracks',
        sourceLabel,
        snapshot: persisted.health === 'healthy' ? persisted.snapshot : snapshot,
        media: backupMedia
      })
      await refreshRollback()
      return true
    } catch {
      return false
    }
  }

  const handleDeleteSingleTrack = async (trackId: string) => {
    if (isReadOnly || submitting) return
    setSubmitting(true)
    try {
      const ok = await updateSnapshot((prev) => removeTracksFromSnapshot(prev, [trackId]))
      if (ok) {
        setInlineDeleteRowId(null)
        setSelectedTrackIds((prev) => {
          const next = new Set(prev)
          next.delete(trackId)
          return next
        })
        toast(locale === 'zh-CN' ? '已删除该条轨迹' : 'Track deleted', 'info')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteSingleVisit = async (visitId: string) => {
    if (isReadOnly || submitting) return
    setSubmitting(true)
    try {
      const ok = await updateSnapshot((prev) => removeVisitsFromSnapshot(prev, [visitId]))
      if (ok) {
        setInlineDeleteRowId(null)
        setSelectedVisitIds((prev) => {
          const next = new Set(prev)
          next.delete(visitId)
          return next
        })
        toast(locale === 'zh-CN' ? '已删除该条足迹' : 'Visit deleted', 'info')
      }
    } finally {
      setSubmitting(false)
    }
  }

  const executePendingBatch = async () => {
    if (!pendingConfirm || isReadOnly || submitting) return
    setSubmitting(true)
    try {
      if (pendingConfirm.kind === 'delete_tracks') {
        const ids = pendingConfirm.ids
        const ok = await updateSnapshot((prev) => removeTracksFromSnapshot(prev, ids))
        if (ok) {
          setSelectedTrackIds(new Set())
          setPendingConfirm(null)
          toast(
            locale === 'zh-CN'
              ? `已删除选中的 ${ids.length} 条轨迹`
              : `Deleted ${ids.length} selected track(s)`,
            'success'
          )
        }
      } else if (pendingConfirm.kind === 'clear_all_tracks') {
        const count = pendingConfirm.count
        const savedBackup = await savePreClearRollback('pre-clear-tracks')
        const ok = await updateSnapshot((prev) => clearAllTracksFromSnapshot(prev))
        if (ok) {
          setSelectedTrackIds(new Set())
          setPendingConfirm(null)
          toast(
            locale === 'zh-CN'
              ? savedBackup
                ? `已清空全部 ${count} 条轨迹（已自动保存恢复快照，可在同步中心撤回）`
                : `已清空全部 ${count} 条轨迹`
              : savedBackup
                ? `Cleared all ${count} tracks (rollback snapshot saved in Sync Center)`
                : `Cleared all ${count} tracks`,
            'success'
          )
        }
      } else if (pendingConfirm.kind === 'delete_visits') {
        const ids = pendingConfirm.ids
        const ok = await updateSnapshot((prev) => removeVisitsFromSnapshot(prev, ids))
        if (ok) {
          setSelectedVisitIds(new Set())
          setPendingConfirm(null)
          toast(
            locale === 'zh-CN'
              ? `已删除选中的 ${ids.length} 条足迹`
              : `Deleted ${ids.length} selected visit(s)`,
            'success'
          )
        }
      } else if (pendingConfirm.kind === 'clear_all_tracks_and_visits') {
        const { trackCount, visitCount } = pendingConfirm
        const savedBackup = await savePreClearRollback('pre-clear-tracks-and-visits')
        const ok = await updateSnapshot((prev) => clearAllTracksAndVisitsFromSnapshot(prev))
        if (ok) {
          setSelectedTrackIds(new Set())
          setSelectedVisitIds(new Set())
          setPendingConfirm(null)
          toast(
            locale === 'zh-CN'
              ? savedBackup
                ? `已清空全部 ${trackCount} 条轨迹与 ${visitCount} 条足迹（已自动保存恢复快照，可在同步中心撤回）`
                : `已清空全部 ${trackCount} 条轨迹与 ${visitCount} 条足迹`
              : savedBackup
                ? `Cleared all ${trackCount} tracks and ${visitCount} visits (rollback snapshot saved in Sync Center)`
                : `Cleared all ${trackCount} tracks and ${visitCount} visits`,
            'success'
          )
        }
      }
    } finally {
      setSubmitting(false)
    }
  }

  const handleTabSwitch = (nextTab: ManagerTab) => {
    setTab(nextTab)
    setInlineDeleteRowId(null)
    setPendingConfirm(null)
  }

  const subtitle =
    locale === 'zh-CN'
      ? `${sortedTracks.length} 条轨迹 · ${sortedVisits.length} 条足迹 · 轨迹里程 ${totalTrackKm.toFixed(1)} km`
      : `${sortedTracks.length} tracks · ${sortedVisits.length} visits · ${totalTrackKm.toFixed(1)} km tracked`

  const confirmText = (() => {
    if (!pendingConfirm) return null
    switch (pendingConfirm.kind) {
      case 'delete_tracks':
        return locale === 'zh-CN'
          ? `确认删除选中的 ${pendingConfirm.ids.length} 条轨迹吗？对应旅程中的轨迹关联也会一并解除。`
          : `Delete ${pendingConfirm.ids.length} selected track(s)? References in linked trips will also be removed.`
      case 'clear_all_tracks':
        return locale === 'zh-CN'
          ? `确认一键清空全部 ${pendingConfirm.count} 条轨迹吗？足迹地点、护照与签证将保留；清空前将自动保存一份可恢复快照。`
          : `Clear all ${pendingConfirm.count} tracks? Visits, passport, and visas stay intact; an automatic rollback backup will be saved first.`
      case 'delete_visits':
        return locale === 'zh-CN'
          ? `确认删除选中的 ${pendingConfirm.ids.length} 条足迹记录吗？空旅程会自动清理。`
          : `Delete ${pendingConfirm.ids.length} selected visit(s)? Any trip left completely empty will be cleaned up.`
      case 'clear_all_tracks_and_visits':
        return locale === 'zh-CN'
          ? `确认一键清空全部 ${pendingConfirm.trackCount} 条轨迹、${pendingConfirm.visitCount} 条足迹与 ${pendingConfirm.tripCount} 段旅程吗？个人档案、护照自定义章、签证与隐私区将保留；清空前将自动保存一份可恢复快照。`
          : `Clear all ${pendingConfirm.trackCount} tracks, ${pendingConfirm.visitCount} visits, and ${pendingConfirm.tripCount} trips? Your profile, custom stamps, visas, and privacy zones stay intact; an automatic rollback backup will be saved first.`
    }
  })()

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={locale === 'zh-CN' ? '轨迹与足迹管理' : 'Tracks & Footprints Manager'}
      subtitle={subtitle}
      size="lg"
      closeLabel={t(locale, 'common.close')}
      disableBackdropClose={submitting}
      testId="track-manager-modal"
      footer={
        <div className="as-stack" style={{ gap: 10, width: '100%' }}>
          {pendingConfirm && confirmText ? (
            <div
              className="as-banner as-banner-danger as-stack"
              role="alert"
              style={{ gap: 10 }}
              data-testid="track-manager-confirm-banner"
            >
              <div className="as-row" style={{ gap: 8, alignItems: 'flex-start' }}>
                <AlertTriangle size={18} className="as-cinnabar-text" aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
                <span style={{ fontSize: '0.86rem', fontWeight: 600 }}>{confirmText}</span>
              </div>
              <div className="as-row-wrap" style={{ justifyContent: 'flex-end', gap: 8 }}>
                <button
                  type="button"
                  className="as-btn as-btn-sm"
                  disabled={submitting}
                  onClick={() => setPendingConfirm(null)}
                  data-testid="track-manager-confirm-cancel-btn"
                >
                  <X size={14} aria-hidden="true" />
                  <span>{t(locale, 'common.cancel')}</span>
                </button>
                <button
                  type="button"
                  className="as-btn as-btn-danger as-btn-sm"
                  disabled={submitting}
                  onClick={() => void executePendingBatch()}
                  data-testid="track-manager-confirm-btn"
                >
                  <Trash2 size={14} aria-hidden="true" />
                  <span>
                    {submitting
                      ? locale === 'zh-CN'
                        ? '正在清理…'
                        : 'Clearing…'
                      : locale === 'zh-CN'
                        ? '确认清理'
                        : 'Confirm'}
                  </span>
                </button>
              </div>
            </div>
          ) : null}

          <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
            <div className="as-row-wrap" style={{ gap: 8 }}>
              {tab === 'tracks' ? (
                <>
                  <button
                    type="button"
                    className="as-btn as-btn-sm"
                    disabled={isReadOnly || submitting || selectedTrackIds.size === 0}
                    onClick={() =>
                      setPendingConfirm({
                        kind: 'delete_tracks',
                        ids: Array.from(selectedTrackIds)
                      })
                    }
                    data-testid="track-manager-delete-selected-tracks-btn"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span className="as-tnum">
                      {locale === 'zh-CN'
                        ? `删除选中轨迹 (${selectedTrackIds.size})`
                        : `Delete Selected Tracks (${selectedTrackIds.size})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="as-btn as-btn-danger as-btn-sm"
                    disabled={isReadOnly || submitting || sortedTracks.length === 0}
                    onClick={() =>
                      setPendingConfirm({
                        kind: 'clear_all_tracks',
                        count: sortedTracks.length
                      })
                    }
                    data-testid="track-manager-clear-all-tracks-btn"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>{locale === 'zh-CN' ? '一键清空全部轨迹' : 'Clear All Tracks'}</span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="as-btn as-btn-sm"
                    disabled={isReadOnly || submitting || selectedVisitIds.size === 0}
                    onClick={() =>
                      setPendingConfirm({
                        kind: 'delete_visits',
                        ids: Array.from(selectedVisitIds)
                      })
                    }
                    data-testid="track-manager-delete-selected-visits-btn"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span className="as-tnum">
                      {locale === 'zh-CN'
                        ? `删除选中足迹 (${selectedVisitIds.size})`
                        : `Delete Selected Visits (${selectedVisitIds.size})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="as-btn as-btn-danger as-btn-sm"
                    disabled={
                      isReadOnly ||
                      submitting ||
                      (sortedTracks.length === 0 && sortedVisits.length === 0)
                    }
                    onClick={() =>
                      setPendingConfirm({
                        kind: 'clear_all_tracks_and_visits',
                        trackCount: sortedTracks.length,
                        visitCount: sortedVisits.length,
                        tripCount: displaySnapshot.trips.length
                      })
                    }
                    data-testid="track-manager-clear-all-btn"
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>
                      {locale === 'zh-CN'
                        ? '一键清空全部轨迹与足迹'
                        : 'Clear All Tracks & Visits'}
                    </span>
                  </button>
                </>
              )}
            </div>

            <button
              type="button"
              className="as-btn as-btn-sm as-btn-ghost"
              disabled={submitting}
              onClick={onClose}
            >
              {t(locale, 'common.close')}
            </button>
          </div>
        </div>
      }
    >
      <div className="as-stack" style={{ gap: 14 }}>
        {isReadOnly ? (
          <div className="as-banner as-banner-danger" role="status">
            <Lock size={16} className="as-cinnabar-text" aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              {locale === 'zh-CN'
                ? '当前存储处于只读恢复模式，已禁用删除与清空操作。'
                : 'Storage is in read-only recovery mode; delete and clear actions are disabled.'}
            </span>
          </div>
        ) : null}

        {privacyMode ? (
          <div className="as-banner" role="status">
            <EyeOff size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              {locale === 'zh-CN'
                ? '隐私模式已开启：轨迹名称与自定义地点已自动脱敏显示。'
                : 'Privacy Mode is ON: track titles and custom place names are redacted.'}
            </span>
          </div>
        ) : null}

        {/* Tab Switcher + Select All Controls */}
        <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 10 }}>
          <div
            className="as-segmented"
            role="tablist"
            aria-label={locale === 'zh-CN' ? '记录分类' : 'Record category'}
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'tracks'}
              onClick={() => handleTabSwitch('tracks')}
              data-testid="track-manager-tab-tracks"
            >
              <Route size={15} aria-hidden="true" />
              <span className="as-tnum">
                {locale === 'zh-CN'
                  ? `轨迹记录 (${sortedTracks.length})`
                  : `Tracks (${sortedTracks.length})`}
              </span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'visits'}
              onClick={() => handleTabSwitch('visits')}
              data-testid="track-manager-tab-visits"
            >
              <MapPin size={15} aria-hidden="true" />
              <span className="as-tnum">
                {locale === 'zh-CN'
                  ? `足迹地点 (${sortedVisits.length})`
                  : `Visits (${sortedVisits.length})`}
              </span>
            </button>
          </div>

          <button
            type="button"
            className="as-chip"
            disabled={
              isReadOnly ||
              (tab === 'tracks' ? visibleTrackIds.length === 0 : visibleVisitIds.length === 0)
            }
            onClick={tab === 'tracks' ? toggleSelectAllTracks : toggleSelectAllVisits}
            data-testid="track-manager-select-all-btn"
          >
            {(tab === 'tracks' ? allVisibleTracksSelected : allVisibleVisitsSelected) ? (
              <CheckSquare size={15} aria-hidden="true" />
            ) : (
              <Square size={15} aria-hidden="true" />
            )}
            <span>
              {(tab === 'tracks' ? allVisibleTracksSelected : allVisibleVisitsSelected)
                ? locale === 'zh-CN'
                  ? '取消全选'
                  : 'Clear Selection'
                : locale === 'zh-CN'
                  ? '全选当前列表'
                  : 'Select All'}
            </span>
          </button>
        </div>

        {/* Search Filter */}
        <div style={{ position: 'relative' }}>
          <Search
            size={16}
            className="as-faint"
            aria-hidden="true"
            style={{ position: 'absolute', left: 12, top: '50%', transform: 'translateY(-50%)' }}
          />
          <input
            type="search"
            className="as-input"
            style={{ paddingLeft: 36 }}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              tab === 'tracks'
                ? locale === 'zh-CN'
                  ? '搜索轨迹名称、日期或来源（如 GPS / GPX / 2025）...'
                  : 'Filter tracks by name, date, or source (GPS / GPX / CSV)...'
                : locale === 'zh-CN'
                  ? '搜索城市、国家、日期或来源...'
                  : 'Filter visits by city, country, date, or source...'
            }
            aria-label={t(locale, 'common.search')}
            data-testid="track-manager-search-input"
          />
        </div>

        {/* List Content */}
        {tab === 'tracks' ? (
          filteredTracks.length === 0 ? (
            <div className="as-empty">
              <Route size={24} aria-hidden="true" />
              <span>
                {sortedTracks.length === 0
                  ? locale === 'zh-CN'
                    ? '当前没有已保存的轨迹记录。'
                    : 'No saved track segments yet.'
                  : locale === 'zh-CN'
                    ? '没有符合筛选条件的轨迹。'
                    : 'No tracks match your filter.'}
              </span>
            </div>
          ) : (
            <div
              className="as-stack"
              style={{ gap: 8, maxHeight: 360, overflowY: 'auto', paddingRight: 2 }}
              data-testid="track-manager-tracks-list"
            >
              {filteredTracks.map((track) => {
                const checked = selectedTrackIds.has(track.id)
                const confirmingRow = inlineDeleteRowId === track.id
                return (
                  <div
                    key={track.id}
                    className="as-elevated as-row-wrap"
                    style={{
                      padding: '10px 12px',
                      justifyContent: 'space-between',
                      gap: 10,
                      borderColor: checked ? 'var(--as-gold)' : 'var(--as-border)',
                      background: checked ? 'var(--as-gold-soft)' : 'var(--as-elevated)'
                    }}
                    data-testid={`track-row-${track.id}`}
                  >
                    <label
                      className="as-row"
                      style={{
                        gap: 10,
                        flex: '1 1 220px',
                        minWidth: 0,
                        cursor: isReadOnly ? 'not-allowed' : 'pointer'
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isReadOnly}
                        onChange={() => toggleTrackSelection(track.id)}
                        style={{
                          width: 18,
                          height: 18,
                          accentColor: 'var(--as-gold)',
                          flexShrink: 0
                        }}
                        aria-label={
                          locale === 'zh-CN'
                            ? `选择轨迹 ${track.name}`
                            : `Select track ${track.name}`
                        }
                      />
                      <div className="as-stack" style={{ gap: 3, minWidth: 0, flex: 1 }}>
                        <div className="as-row-wrap" style={{ gap: 6 }}>
                          <strong className="as-truncate" style={{ fontSize: '0.92rem' }}>
                            {track.name}
                          </strong>
                          <span className={sourceBadgeClass(track.source)}>
                            {formatSourceLabel(track.source, locale)}
                          </span>
                        </div>
                        <div
                          className="as-row-wrap as-muted as-tnum"
                          style={{ gap: 10, fontSize: '0.78rem' }}
                        >
                          <span className="as-row" style={{ gap: 4 }}>
                            <Calendar size={12} aria-hidden="true" />
                            <span>{track.startedAt.slice(0, 10)}</span>
                          </span>
                          <span>{track.distanceKm.toFixed(1)} km</span>
                          <span>
                            {locale === 'zh-CN'
                              ? `${track.points.length} 个点`
                              : `${track.points.length} pts`}
                          </span>
                        </div>
                      </div>
                    </label>

                    <div className="as-row" style={{ gap: 6, flexShrink: 0 }}>
                      {confirmingRow ? (
                        <>
                          <button
                            type="button"
                            className="as-btn as-btn-sm"
                            disabled={submitting}
                            onClick={() => setInlineDeleteRowId(null)}
                          >
                            {t(locale, 'common.cancel')}
                          </button>
                          <button
                            type="button"
                            className="as-btn as-btn-danger as-btn-sm"
                            disabled={submitting}
                            onClick={() => void handleDeleteSingleTrack(track.id)}
                            data-testid={`track-row-confirm-delete-${track.id}`}
                          >
                            {locale === 'zh-CN' ? '确认删除' : 'Delete'}
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          className="as-icon-btn"
                          disabled={isReadOnly || submitting}
                          onClick={() => {
                            setPendingConfirm(null)
                            setInlineDeleteRowId(track.id)
                          }}
                          aria-label={
                            locale === 'zh-CN'
                              ? `删除轨迹 ${track.name}`
                              : `Delete track ${track.name}`
                          }
                          data-testid={`track-row-delete-${track.id}`}
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )
        ) : filteredVisits.length === 0 ? (
          <div className="as-empty">
            <MapPin size={24} aria-hidden="true" />
            <span>
              {sortedVisits.length === 0
                ? locale === 'zh-CN'
                  ? '当前没有已记录的足迹地点。'
                  : 'No recorded visits yet.'
                : locale === 'zh-CN'
                  ? '没有符合筛选条件的足迹。'
                  : 'No visits match your filter.'}
            </span>
          </div>
        ) : (
          <div
            className="as-stack"
            style={{ gap: 8, maxHeight: 360, overflowY: 'auto', paddingRight: 2 }}
            data-testid="track-manager-visits-list"
          >
            {filteredVisits.map((visit) => {
              const checked = selectedVisitIds.has(visit.id)
              const confirmingRow = inlineDeleteRowId === visit.id
              const country = COUNTRY_BY_CODE.get(visit.countryCode)
              const countryLabel = country
                ? locale === 'zh-CN'
                  ? country.nameZh
                  : country.nameEn
                : visit.countryCode
              return (
                <div
                  key={visit.id}
                  className="as-elevated as-row-wrap"
                  style={{
                    padding: '10px 12px',
                    justifyContent: 'space-between',
                    gap: 10,
                    borderColor: checked ? 'var(--as-gold)' : 'var(--as-border)',
                    background: checked ? 'var(--as-gold-soft)' : 'var(--as-elevated)'
                  }}
                  data-testid={`visit-row-${visit.id}`}
                >
                  <label
                    className="as-row"
                    style={{
                      gap: 10,
                      flex: '1 1 220px',
                      minWidth: 0,
                      cursor: isReadOnly ? 'not-allowed' : 'pointer'
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isReadOnly}
                      onChange={() => toggleVisitSelection(visit.id)}
                      style={{
                        width: 18,
                        height: 18,
                        accentColor: 'var(--as-gold)',
                        flexShrink: 0
                      }}
                      aria-label={
                        locale === 'zh-CN'
                          ? `选择足迹 ${visit.cityName}`
                          : `Select visit ${visit.cityName}`
                      }
                    />
                    <div className="as-stack" style={{ gap: 3, minWidth: 0, flex: 1 }}>
                      <div className="as-row-wrap" style={{ gap: 6 }}>
                        <strong className="as-truncate" style={{ fontSize: '0.92rem' }}>
                          {visit.cityName}
                        </strong>
                        <span className="as-muted" style={{ fontSize: '0.82rem' }}>
                          {countryLabel} ({visit.countryCode})
                        </span>
                        <span className={sourceBadgeClass(visit.source)}>
                          {formatSourceLabel(visit.source, locale)}
                        </span>
                      </div>
                      <div
                        className="as-row-wrap as-muted as-tnum"
                        style={{ gap: 8, fontSize: '0.78rem' }}
                      >
                        <span className="as-row" style={{ gap: 4 }}>
                          <Calendar size={12} aria-hidden="true" />
                          <span>{visit.arrivedAt.slice(0, 10)}</span>
                        </span>
                        {visit.placeName ? (
                          <span className="as-truncate">· {visit.placeName}</span>
                        ) : null}
                      </div>
                    </div>
                  </label>

                  <div className="as-row" style={{ gap: 6, flexShrink: 0 }}>
                    {confirmingRow ? (
                      <>
                        <button
                          type="button"
                          className="as-btn as-btn-sm"
                          disabled={submitting}
                          onClick={() => setInlineDeleteRowId(null)}
                        >
                          {t(locale, 'common.cancel')}
                        </button>
                        <button
                          type="button"
                          className="as-btn as-btn-danger as-btn-sm"
                          disabled={submitting}
                          onClick={() => void handleDeleteSingleVisit(visit.id)}
                          data-testid={`visit-row-confirm-delete-${visit.id}`}
                        >
                          {locale === 'zh-CN' ? '确认删除' : 'Delete'}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="as-icon-btn"
                        disabled={isReadOnly || submitting}
                        onClick={() => {
                          setPendingConfirm(null)
                          setInlineDeleteRowId(visit.id)
                        }}
                        aria-label={
                          locale === 'zh-CN'
                            ? `删除足迹 ${visit.cityName}`
                            : `Delete visit ${visit.cityName}`
                        }
                        data-testid={`visit-row-delete-${visit.id}`}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </Modal>
  )
}
