import { useMemo, useState } from 'react'
import {
  Check,
  Clock,
  Compass,
  Copy,
  Download,
  Edit3,
  QrCode,
  ScanLine,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users
} from 'lucide-react'
import {
  PRIVACY_MASK_TEXT,
  buildParallelFootprintCard,
  compareParallelFootprints,
  generateEntityId,
  maskSensitiveText,
  type FriendFootprintProfile,
  type ParallelFootprintCard,
  type ParallelOverlapItem
} from '@atlas-seal/core'
import {
  decodePfCardFromJsonBytes,
  decodePfCardFromText,
  encodePfCardToJsonBytes,
  encodePfCardToText
} from '@atlas-seal/sync'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'
import { FeatureRoot, StatTile, ThemeScope, errorMessage, formatDate, formatNumber, tr } from '../sync/kit'
import { OverlapMapCanvas } from './OverlapMapCanvas'
import { QrChunkPlayerModal, type ParallelRangeKey } from './QrChunkPlayerModal'
import { QrChunkScannerModal } from './QrChunkScannerModal'

const FRIEND_ACCENTS = ['#5FD3E0', '#E5B95C', '#F08A78', '#8FA8FF', '#6FD49A']
const RANGE_DAYS: Record<ParallelRangeKey, number | null> = {
  '90d': 90,
  '1y': 365,
  all: null
}

export function ParallelFootprintsView() {
  const {
    snapshot,
    displaySnapshot,
    locale,
    theme,
    privacyMode,
    isReadOnly,
    bridge,
    updateSnapshot,
    toast
  } = useAtlas()

  const [rangeKey, setRangeKey] = useState<ParallelRangeKey>('all')
  const [customAlias, setCustomAlias] = useState('')
  const [selectedFriendId, setSelectedFriendId] = useState<string | null>(null)
  const [selectedOverlapId, setSelectedOverlapId] = useState<string | null>(null)

  const [qrPlayerOpen, setQrPlayerOpen] = useState(false)
  const [qrScannerOpen, setQrScannerOpen] = useState(false)
  const [tokenModalOpen, setTokenModalOpen] = useState(false)
  const [tokenInput, setTokenInput] = useState('')
  const [copiedToken, setCopiedToken] = useState(false)

  const [renamingFriend, setRenamingFriend] = useState<{ id: string; value: string } | null>(null)

  // Always avoid leaking user-authored displayName / canary when Privacy Mode is ON
  const effectiveExportAlias = privacyMode
    ? tr(locale, '星篆旅人', 'Atlas Traveler')
    : customAlias.trim() || snapshot.profile.displayName || tr(locale, '星篆旅人', 'Atlas Traveler')

  const myCard = useMemo(
    () =>
      buildParallelFootprintCard(snapshot, {
        alias: effectiveExportAlias,
        rangeDays: RANGE_DAYS[rangeKey]
      }),
    [snapshot, effectiveExportAlias, rangeKey]
  )

  const friends = displaySnapshot.friends
  const activeFriendId =
    selectedFriendId && friends.some((f) => f.id === selectedFriendId)
      ? selectedFriendId
      : friends[0]?.id ?? null

  const activeFriendDisplay = useMemo(
    () => friends.find((f) => f.id === activeFriendId) ?? null,
    [friends, activeFriendId]
  )
  const activeFriendRaw = useMemo(
    () => snapshot.friends.find((f) => f.id === activeFriendId) ?? null,
    [snapshot.friends, activeFriendId]
  )

  const compareResult = useMemo(() => {
    if (!activeFriendRaw) return null
    return compareParallelFootprints(myCard, activeFriendRaw.card)
  }, [myCard, activeFriendRaw])

  const encodedTextToken = useMemo(() => encodePfCardToText(myCard), [myCard])

  const importFriendCard = async (card: ParallelFootprintCard) => {
    const accent = FRIEND_ACCENTS[snapshot.friends.length % FRIEND_ACCENTS.length]
    const nextFriend: FriendFootprintProfile = {
      id: generateEntityId('friend'),
      alias: card.alias.trim() || tr(locale, '匿名旅伴', 'Travel Friend'),
      accentColor: accent,
      importedAt: new Date().toISOString(),
      card
    }
    const ok = await updateSnapshot((prev) => ({
      ...prev,
      friends: [nextFriend, ...prev.friends]
    }))
    if (ok) {
      setSelectedFriendId(nextFriend.id)
      const aliasShown = maskSensitiveText(nextFriend.alias, privacyMode)
      toast(
        tr(locale, `已导入好友「${aliasShown}」的平行足迹卡`, `Imported parallel card for "${aliasShown}"`),
        'success'
      )
    }
  }

  const handleExportPfCardFile = async (share: boolean) => {
    const bytes = encodePfCardToJsonBytes(myCard)
    const filename = `atlasseal-parallel-${rangeKey}-${new Date().toISOString().slice(0, 10)}.pfcard`
    const ok =
      share && bridge.shareBinaryFile
        ? await bridge.shareBinaryFile(
            filename,
            bytes,
            'application/json',
            tr(locale, '星篆平行足迹脱敏卡', 'AtlasSeal Parallel Footprint Card')
          )
        : await bridge.saveBinaryFile(filename, bytes, 'application/json')
    if (ok) {
      toast(tr(locale, `已导出 ${filename}`, `Exported ${filename}`), 'success')
    }
  }

  const handleImportPfCardFile = async () => {
    const file = await bridge.openBinaryFile('.pfcard,application/json,.txt')
    if (!file) return
    try {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(file.bytes).trim()
      const card = text.startsWith('ASEAL-PF1:')
        ? decodePfCardFromText(text)
        : decodePfCardFromJsonBytes(file.bytes)
      await importFriendCard(card)
    } catch (err) {
      toast(
        tr(locale, `无法解析 .pfcard 文件：${errorMessage(err)}`, `Invalid .pfcard file: ${errorMessage(err)}`),
        'danger'
      )
    }
  }

  const handleCopyToken = async () => {
    try {
      await navigator.clipboard.writeText(encodedTextToken)
      setCopiedToken(true)
      setTimeout(() => setCopiedToken(false), 2000)
      toast(tr(locale, '已复制 ASEAL-PF1 脱敏口令', 'Copied ASEAL-PF1 token'), 'success')
    } catch {
      toast(tr(locale, '请手动全选下方文本框复制', 'Please copy from the text box below'), 'info')
    }
  }

  const handleImportTokenText = async () => {
    try {
      const card = decodePfCardFromText(tokenInput)
      await importFriendCard(card)
      setTokenInput('')
      setTokenModalOpen(false)
    } catch (err) {
      toast(
        tr(locale, `口令解析失败：${errorMessage(err)}`, `Token decode failed: ${errorMessage(err)}`),
        'danger'
      )
    }
  }

  const handleDeleteFriend = async (id: string) => {
    const ok = await updateSnapshot((prev) => ({
      ...prev,
      friends: prev.friends.filter((f) => f.id !== id)
    }))
    if (ok) {
      if (selectedFriendId === id) setSelectedFriendId(null)
      toast(tr(locale, '已删除该好友足迹卡', 'Friend footprint card removed'), 'info')
    }
  }

  const handleSaveRename = async () => {
    if (!renamingFriend || privacyMode) return
    const nextAlias = renamingFriend.value.trim()
    if (!nextAlias) return
    const ok = await updateSnapshot((prev) => ({
      ...prev,
      friends: prev.friends.map((f) => (f.id === renamingFriend.id ? { ...f, alias: nextAlias } : f))
    }))
    if (ok) {
      setRenamingFriend(null)
      toast(tr(locale, '好友备注名已更新', 'Friend alias updated'), 'success')
    }
  }

  const renderOverlapSection = (
    title: string,
    badgeClass: string,
    items: ParallelOverlapItem[],
    emptyText: string
  ) => (
    <div className="asf-card asf-stack" style={{ gap: 10 }}>
      <div className="asf-row-between">
        <h3 className="asf-card-title" style={{ margin: 0, fontSize: 15 }}>
          {title}
        </h3>
        <span className={`asf-badge ${badgeClass}`}>{items.length}</span>
      </div>
      {items.length === 0 ? (
        <p className="asf-small asf-muted" style={{ margin: 0 }}>{emptyText}</p>
      ) : (
        <ul className="asf-list">
          {items.slice(0, 12).map((item) => (
            <li
              key={item.id}
              className="asf-list-item"
              aria-current={selectedOverlapId === item.id ? 'true' : undefined}
              style={{ cursor: 'pointer' }}
              onClick={() => setSelectedOverlapId(item.id)}
            >
              <div className="asf-stack" style={{ gap: 2, flex: 1 }}>
                <strong className="asf-small asf-truncate">
                  {locale === 'zh-CN' ? item.labelZh : item.labelEn}
                </strong>
                <span className="asf-small asf-muted">
                  {item.hourKey
                    ? `${item.hourKey}:00`
                    : item.dateA === item.dateB
                      ? item.dateA
                      : `${item.dateA} ↔ ${item.dateB}`}
                  {' · '}
                  {tr(locale, `约 ${item.distanceKm.toFixed(1)} km`, `~${item.distanceKm.toFixed(1)} km`)}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )

  return (
    <FeatureRoot theme={theme} testId="parallel-view" labelledBy="parallel-view-title">
      <header className="asf-header">
        <div>
          <h1 id="parallel-view-title" className="asf-title">
            {tr(locale, '平行足迹', 'Parallel Footprints')}
          </h1>
          <p className="asf-subtitle">
            {tr(
              locale,
              '零服务器离线脱敏比对，发现与好友的同小时擦肩、同天同城与跨时空同地共振。',
              'Zero-server offline footprint comparison — uncover brushed-past hours, same-day cities, and cross-time overlaps.'
            )}
          </p>
        </div>
        <div className="asf-row">
          <button
            type="button"
            className="asf-btn asf-btn-primary"
            onClick={() => setQrPlayerOpen(true)}
            data-testid="parallel-open-qr-player"
          >
            <QrCode size={18} aria-hidden />
            {tr(locale, '面对面出示动态码', 'Show Animated QR')}
          </button>
          <button
            type="button"
            className="asf-btn"
            onClick={() => setQrScannerOpen(true)}
            disabled={isReadOnly}
            data-testid="parallel-open-qr-scanner"
          >
            <ScanLine size={18} aria-hidden />
            {tr(locale, '扫码 / 粘贴接收', 'Scan / Paste Receive')}
          </button>
        </div>
      </header>

      {/* PRE-EXPORT PRIVACY AUDIT PANEL */}
      <div className="asf-card asf-stack" style={{ gap: 14 }} data-testid="parallel-privacy-audit">
        <div className="asf-row-between">
          <h2 className="asf-card-title" style={{ margin: 0 }}>
            <ShieldCheck size={18} aria-hidden />
            {tr(locale, '导出前隐私脱敏自检面板', 'Pre-Export Privacy Audit')}
          </h2>
          <div className="asf-row" role="group" aria-label={tr(locale, '导出时间范围', 'Export Range')}>
            {(['90d', '1y', 'all'] as const).map((k) => (
              <button
                key={k}
                type="button"
                className="asf-chip"
                aria-pressed={rangeKey === k}
                onClick={() => setRangeKey(k)}
              >
                {k === '90d'
                  ? tr(locale, '近 90 天', '90d')
                  : k === '1y'
                    ? tr(locale, '近 1 年', '1y')
                    : tr(locale, '全部', 'All')}
              </button>
            ))}
          </div>
        </div>

        <div className="asf-row">
          <span className="asf-badge asf-badge-success">
            <Check size={13} aria-hidden />
            {tr(locale, '0 精确坐标', '0 exact coordinates')}
          </span>
          <span className="asf-badge asf-badge-success">
            <Check size={13} aria-hidden />
            {tr(locale, '0 地名与备注', '0 place names')}
          </span>
          <span className="asf-badge asf-badge-success">
            <Check size={13} aria-hidden />
            {tr(locale, '0 照片与证件', '0 photos')}
          </span>
          <span className="asf-badge asf-badge-accent">
            {tr(
              locale,
              `隐私区强制剔除半径 ≥ ${myCard.privacyAudit.exclusionRadiusKm.toFixed(1)} km`,
              `Hard privacy-zone exclusion ≥ ${myCard.privacyAudit.exclusionRadiusKm.toFixed(1)} km`
            )}
          </span>
        </div>

        <div className="asf-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          <StatTile
            value={formatNumber(locale, myCard.privacyAudit.excludedPrivacyZonePoints)}
            label={tr(
              locale,
              `已剔除隐私区 2km 内点位（${myCard.privacyAudit.excludedZoneCount} 个隐私区）`,
              `Excluded within 2.0 km (${myCard.privacyAudit.excludedZoneCount} zones)`
            )}
          />
          <StatTile
            value={formatNumber(locale, myCard.privacyAudit.dailyCellCount)}
            label={tr(locale, '保留 ~20 km 日级网格', 'Retained ~20 km daily cells')}
          />
          <StatTile
            value={formatNumber(locale, myCard.privacyAudit.hourlyCellCount)}
            label={tr(locale, '保留 ~1 km 时级网格', 'Retained ~1 km hourly cells')}
          />
          <StatTile
            value={formatNumber(locale, myCard.privacyAudit.totalSourcePoints)}
            label={tr(locale, '扫描原始足迹点', 'Source points audited')}
          />
        </div>

        <div className="asf-row" style={{ alignItems: 'flex-end' }}>
          <label className="asf-label" style={{ flex: 1, minWidth: 200 }}>
            <span>{tr(locale, '对外卡片昵称', 'Card Display Alias')}</span>
            <input
              type="text"
              className="asf-input"
              value={privacyMode ? PRIVACY_MASK_TEXT : customAlias}
              disabled={privacyMode}
              onChange={(e) => setCustomAlias(e.target.value)}
              placeholder={
                privacyMode
                  ? PRIVACY_MASK_TEXT
                  : snapshot.profile.displayName || tr(locale, '星篆旅人', 'Atlas Traveler')
              }
            />
          </label>
          <button type="button" className="asf-btn" onClick={() => void handleExportPfCardFile(false)} data-testid="parallel-export-file">
            <Download size={18} aria-hidden />
            {tr(locale, '导出 .pfcard', 'Export .pfcard')}
          </button>
          {bridge.shareBinaryFile ? (
            <button type="button" className="asf-btn" onClick={() => void handleExportPfCardFile(true)}>
              <Share2 size={18} aria-hidden />
              {tr(locale, '分享', 'Share')}
            </button>
          ) : null}
          <button type="button" className="asf-btn" onClick={() => setTokenModalOpen(true)} data-testid="parallel-open-token-modal">
            <Copy size={18} aria-hidden />
            {tr(locale, '口令复制 / 粘贴', 'Text Token')}
          </button>
          <button
            type="button"
            className="asf-btn"
            onClick={() => void handleImportPfCardFile()}
            disabled={isReadOnly}
            data-testid="parallel-import-file"
          >
            <Upload size={18} aria-hidden />
            {tr(locale, '导入 .pfcard', 'Import .pfcard')}
          </button>
        </div>
      </div>

      {/* FRIEND ROSTER + RESONANCE COMPARISON */}
      <div className="asf-grid asf-grid-side">
        <div className="asf-card asf-stack" style={{ gap: 14 }}>
          <div className="asf-row-between">
            <h2 className="asf-card-title" style={{ margin: 0 }}>
              <Compass size={18} aria-hidden />
              {activeFriendDisplay
                ? tr(
                    locale,
                    `与「${activeFriendDisplay.alias}」的时空共振`,
                    `Resonance with "${activeFriendDisplay.alias}"`
                  )
                : tr(locale, '平行足迹共振地图', 'Parallel Resonance Map')}
            </h2>
            {compareResult ? (
              <span className="asf-badge asf-badge-accent">
                <Sparkles size={13} aria-hidden />
                {tr(locale, `共振指数 ${compareResult.resonanceScore}`, `Resonance ${compareResult.resonanceScore}`)}
              </span>
            ) : null}
          </div>

          <OverlapMapCanvas
            myCard={myCard}
            friendCard={activeFriendRaw?.card ?? null}
            friendAlias={activeFriendDisplay?.alias ?? ''}
            compareResult={compareResult}
            selectedOverlapId={selectedOverlapId}
            onSelectOverlap={(ov) => setSelectedOverlapId(ov.id)}
            locale={locale}
          />
        </div>

        {/* MULTI-FRIEND ROSTER */}
        <div className="asf-card asf-stack" style={{ gap: 12 }} data-testid="parallel-friend-roster">
          <div className="asf-row-between">
            <h2 className="asf-card-title" style={{ margin: 0 }}>
              <Users size={18} aria-hidden />
              {tr(locale, '好友平行名册', 'Friend Roster')}
            </h2>
            <span className="asf-badge">{friends.length}</span>
          </div>

          {friends.length === 0 ? (
            <div className="asf-empty">
              <Users size={28} aria-hidden />
              <p style={{ margin: 0 }}>
                {tr(
                  locale,
                  '还没有导入好友的平行足迹卡。点击上方「扫码 / 粘贴接收」或「导入 .pfcard」开始比对。',
                  'No friend cards yet. Use Scan / Paste Receive or Import .pfcard above to compare.'
                )}
              </p>
            </div>
          ) : (
            <ul className="asf-list">
              {friends.map((fr) => {
                const rawFr = snapshot.friends.find((x) => x.id === fr.id)
                const cmp = rawFr ? compareParallelFootprints(myCard, rawFr.card) : null
                const isActive = fr.id === activeFriendId
                return (
                  <li
                    key={fr.id}
                    className="asf-list-item"
                    aria-current={isActive ? 'true' : undefined}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFriendId(fr.id)
                        setSelectedOverlapId(null)
                      }}
                      style={{
                        flex: 1,
                        minWidth: 0,
                        background: 'transparent',
                        border: 0,
                        padding: 0,
                        textAlign: 'left',
                        color: 'inherit',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2
                      }}
                    >
                      <strong className="asf-small asf-truncate">{fr.alias}</strong>
                      <span className="asf-small asf-muted">
                        {tr(
                          locale,
                          `${cmp?.totalOverlaps ?? 0} 处交集 · 导入于 ${formatDate(locale, fr.importedAt)}`,
                          `${cmp?.totalOverlaps ?? 0} overlaps · ${formatDate(locale, fr.importedAt)}`
                        )}
                      </span>
                    </button>
                    {!privacyMode && !isReadOnly ? (
                      <button
                        type="button"
                        className="asf-icon-btn"
                        onClick={() => setRenamingFriend({ id: fr.id, value: rawFr?.alias ?? fr.alias })}
                        aria-label={tr(locale, `重命名 ${fr.alias}`, `Rename ${fr.alias}`)}
                      >
                        <Edit3 size={16} aria-hidden />
                      </button>
                    ) : null}
                    {!isReadOnly ? (
                      <button
                        type="button"
                        className="asf-icon-btn"
                        onClick={() => void handleDeleteFriend(fr.id)}
                        aria-label={tr(locale, `删除 ${fr.alias}`, `Delete ${fr.alias}`)}
                      >
                        <Trash2 size={16} aria-hidden />
                      </button>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      {/* 3 MATCH CATEGORY LISTS */}
      {compareResult ? (
        <div className="asf-grid asf-grid-3" data-testid="parallel-overlap-categories">
          {renderOverlapSection(
            tr(locale, '同小时擦肩而过', 'Brushed Past'),
            'asf-badge-danger',
            compareResult.brushedPast,
            tr(locale, '暂未发现同小时 1.5 km 内的擦肩瞬间', 'No same-hour overlaps within 1.5 km yet')
          )}
          {renderOverlapSection(
            tr(locale, '同天同城', 'Same Day Same City'),
            'asf-badge-accent',
            compareResult.sameDayCity,
            tr(locale, '暂未发现同一天在同一城市的交集', 'No same-day city overlaps yet')
          )}
          {renderOverlapSection(
            tr(locale, '跨时空同地', 'Same Place Different Time'),
            'asf-badge-cyan',
            compareResult.crossTimeSamePlace,
            tr(locale, '暂未发现不同时间的同城交集', 'No cross-time overlaps yet')
          )}
        </div>
      ) : null}

      {/* TEXT TOKEN MODAL */}
      <Modal
        open={tokenModalOpen}
        onClose={() => setTokenModalOpen(false)}
        title={tr(locale, 'ASEAL-PF1 压缩口令互换', 'ASEAL-PF1 Text Token Exchange')}
        subtitle={tr(
          locale,
          '一键复制发给好友，或粘贴好友发来的 ASEAL-PF1:... 口令直接导入',
          'Copy your token to share over any chat app, or paste a friend’s ASEAL-PF1:... token to import'
        )}
        size="md"
        closeLabel={tr(locale, '关闭', 'Close')}
        testId="parallel-token-modal"
      >
        <ThemeScope theme={theme} className="asf-stack">
          <label className="asf-label">
            <span>{tr(locale, '我的脱敏平行足迹口令', 'My Desensitized Token')}</span>
            <textarea className="asf-textarea" readOnly value={encodedTextToken} rows={3} />
          </label>
          <button type="button" className="asf-btn asf-btn-primary" onClick={() => void handleCopyToken()}>
            {copiedToken ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
            {copiedToken ? tr(locale, '已复制到剪贴板', 'Copied!') : tr(locale, '一键复制我的口令', 'Copy My Token')}
          </button>

          <hr className="asf-divider" />

          <label className="asf-label">
            <span>{tr(locale, '粘贴好友的 ASEAL-PF1:... 口令', 'Paste Friend’s ASEAL-PF1:... Token')}</span>
            <textarea
              className="asf-textarea"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
              placeholder="ASEAL-PF1:..."
              data-testid="parallel-token-paste"
            />
          </label>
          <button
            type="button"
            className="asf-btn"
            onClick={() => void handleImportTokenText()}
            disabled={isReadOnly || tokenInput.trim().length === 0}
            data-testid="parallel-token-import-btn"
          >
            <Clock size={18} aria-hidden />
            {tr(locale, '导入好友口令', 'Import Friend Token')}
          </button>
        </ThemeScope>
      </Modal>

      {/* RENAME MODAL */}
      <Modal
        open={Boolean(renamingFriend)}
        onClose={() => setRenamingFriend(null)}
        title={tr(locale, '修改好友备注名', 'Rename Friend')}
        size="sm"
        closeLabel={tr(locale, '取消', 'Cancel')}
        footer={
          <ThemeScope theme={theme} className="asf-row-between">
            <button type="button" className="asf-btn" onClick={() => setRenamingFriend(null)}>
              {tr(locale, '取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="asf-btn asf-btn-primary"
              onClick={() => void handleSaveRename()}
              disabled={privacyMode}
            >
              {tr(locale, '保存', 'Save')}
            </button>
          </ThemeScope>
        }
      >
        <ThemeScope theme={theme} className="asf-stack">
          <label className="asf-label">
            <span>{tr(locale, '好友备注名', 'Friend Alias')}</span>
            <input
              type="text"
              className="asf-input"
              value={privacyMode ? PRIVACY_MASK_TEXT : renamingFriend?.value ?? ''}
              disabled={privacyMode}
              onChange={(e) =>
                setRenamingFriend((prev) => (prev ? { ...prev, value: e.target.value } : null))
              }
              autoFocus
            />
          </label>
        </ThemeScope>
      </Modal>

      <QrChunkPlayerModal
        open={qrPlayerOpen}
        onClose={() => setQrPlayerOpen(false)}
        alias={effectiveExportAlias}
        rangeKey={rangeKey}
        onRangeChange={setRangeKey}
      />

      <QrChunkScannerModal
        open={qrScannerOpen}
        onClose={() => setQrScannerOpen(false)}
        onCardAssembled={(card) => void importFriendCard(card)}
      />
    </FeatureRoot>
  )
}
