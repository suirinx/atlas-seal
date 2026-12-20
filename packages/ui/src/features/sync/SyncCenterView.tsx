import { useCallback, useMemo, useState } from 'react'
import {
  Download,
  Eye,
  EyeOff,
  FolderArchive,
  History,
  Lock,
  RotateCcw,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Wifi
} from 'lucide-react'
import { maskSensitiveText, type AtlasSealSnapshot } from '@atlas-seal/core'
import {
  SealpackError,
  computeOverwriteDiff,
  decodeSealpack,
  exportSealpack,
  inspectSealpack,
  summarizeAtlasSealSnapshot,
  type OverwriteDiffResult,
  type SealpackDecodeResult,
  type SealpackInspectResult,
  type SealpackMediaMap,
  type SealpackMode
} from '@atlas-seal/sync'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'
import { LanSyncModal } from './LanSyncModal'
import { OverwriteConfirmModal } from './OverwriteConfirmModal'
import {
  FeatureRoot,
  StatTile,
  ThemeScope,
  errorMessage,
  formatBytes,
  formatDateTime,
  formatNumber,
  tr
} from './kit'

interface PendingImport {
  bytes: Uint8Array
  inspect: SealpackInspectResult
  sourceHint: string
}

/**
 * When importing a Lite `.sealpack` (which carries 0 media blobs and clears local media storage),
 * prune `mediaMeta` and dangling photo IDs so local photo counts accurately reflect 0.
 */
function normalizeImportedSnapshotForMode(
  incoming: AtlasSealSnapshot,
  mode: SealpackMode
): AtlasSealSnapshot {
  if (mode !== 'lite') return incoming
  const cleanedCheckins: AtlasSealSnapshot['mustVisit']['checkins'] = {}
  for (const [spotId, checkin] of Object.entries(incoming.mustVisit.checkins)) {
    cleanedCheckins[spotId] = { ...checkin, photoIds: [] }
  }
  return {
    ...incoming,
    mediaMeta: {},
    visits: incoming.visits.map((v) => ({ ...v, photoIds: [] })),
    trips: incoming.trips.map((t) => ({ ...t, coverPhotoId: undefined })),
    visaVault: {
      ...incoming.visaVault,
      records: incoming.visaVault.records.map((r) => ({
        ...r,
        photoId: undefined,
        attachment: undefined
      }))
    },
    mustVisit: {
      ...incoming.mustVisit,
      checkins: cleanedCheckins,
      customSpots: incoming.mustVisit.customSpots.map((s) => ({ ...s, photoId: undefined }))
    }
  }
}

export function SyncCenterView() {
  const {
    snapshot,
    locale,
    theme,
    privacyMode,
    isReadOnly,
    isDemoMode,
    toggleDemoMode,
    store,
    bridge,
    overwriteFromImport,
    latestRollback,
    restoreRollbackBackup,
    toast
  } = useAtlas()

  const [exportMode, setExportMode] = useState<SealpackMode>('full')
  const [exportPassword, setExportPassword] = useState('')
  const [showExportPassword, setShowExportPassword] = useState(false)
  const [exporting, setExporting] = useState(false)

  const [importing, setImporting] = useState(false)
  const [importError, setImportError] = useState<string | null>(null)
  const [pendingEncrypted, setPendingEncrypted] = useState<PendingImport | null>(null)
  const [unlockPassword, setUnlockPassword] = useState('')
  const [unlockError, setUnlockError] = useState<string | null>(null)

  const [decodedImport, setDecodedImport] = useState<{
    result: SealpackDecodeResult
    diff: OverwriteDiffResult
    sourceHint: string
  } | null>(null)
  const [committingOverwrite, setCommittingOverwrite] = useState(false)

  const [lanOpen, setLanOpen] = useState(false)
  const [rollbackConfirmOpen, setRollbackConfirmOpen] = useState(false)
  const [restoringRollback, setRestoringRollback] = useState(false)

  const localSummary = useMemo(() => summarizeAtlasSealSnapshot(snapshot), [snapshot])
  const rollbackSummary = useMemo(
    () => (latestRollback ? summarizeAtlasSealSnapshot(latestRollback.snapshot) : null),
    [latestRollback]
  )

  const collectLocalMedia = useCallback(async (): Promise<SealpackMediaMap> => {
    if (isDemoMode) return {}
    const ids = await store.listMediaIds()
    const out: SealpackMediaMap = {}
    for (const id of ids) {
      const rec = await store.getMedia(id)
      if (rec) out[id] = { mimeType: rec.mimeType, bytes: rec.bytes }
    }
    return out
  }, [store, isDemoMode])

  const formatSealpackError = useCallback(
    (err: unknown): string => {
      if (err instanceof SealpackError) {
        switch (err.code) {
          case 'PRIVACY_MODE_REQUIRES_PASSWORD':
            return tr(
              locale,
              '全局隐私模式已开启：必须输入导出加密密码（AES-256-GCM）后才能导出 .sealpack。',
              'Global Privacy Mode is enabled: an AES-256-GCM password is required to export .sealpack.'
            )
          case 'PASSWORD_REQUIRED':
            return tr(locale, '此同步包已加密，请输入解密密码。', 'This archive is encrypted; enter its password.')
          case 'INVALID_PASSWORD':
            return tr(locale, '解密密码不正确，请重新输入。本机数据未被修改。', 'Incorrect password. Your local archive was not modified.')
          case 'INTEGRITY_MISMATCH':
            return tr(
              locale,
              '同步包 SHA-256 完整性校验失败（文件已损坏或被篡改），已拒绝导入且未修改本机数据。',
              'SHA-256 integrity check failed (file corrupted or tampered). Import rejected; local data untouched.'
            )
          case 'UNSUPPORTED_FORMAT_VERSION':
            return tr(locale, '不支持的同步包格式版本，请更新星篆后再导入。', 'Unsupported .sealpack format version.')
          case 'INVALID_MANIFEST':
          case 'INVALID_SNAPSHOT':
            return tr(locale, '同步包结构无效，已拒绝导入。', 'Invalid .sealpack structure; import rejected.')
        }
      }
      return errorMessage(err)
    },
    [locale]
  )

  const handleExport = async (shareAfter: boolean) => {
    if (isDemoMode) {
      toast(
        tr(
          locale,
          '体验模式下已禁用同步包导出，请先退出体验模式再操作真实档案。',
          'Archive export is disabled in Demo Mode. Exit Demo Mode to export your real archive.'
        ),
        'warning'
      )
      return
    }
    if (privacyMode && exportPassword.trim().length === 0) {
      toast(
        tr(
          locale,
          '隐私模式已开启：请先设置导出加密密码！',
          'Privacy Mode is active: set an encryption password first!'
        ),
        'warning'
      )
      return
    }
    setExporting(true)
    try {
      const media = exportMode === 'full' ? await collectLocalMedia() : {}
      const bytes = await exportSealpack(snapshot, media, {
        mode: exportMode,
        password: exportPassword.trim() || undefined,
        sourcePlatform: bridge.platform,
        sourceDeviceName: bridge.deviceName
      })
      const stamp = new Date().toISOString().slice(0, 10)
      const filename = `atlasseal-${exportMode}-${stamp}.sealpack`
      const ok =
        shareAfter && bridge.shareBinaryFile
          ? await bridge.shareBinaryFile(
              filename,
              bytes,
              'application/octet-stream',
              tr(locale, '星篆跨端同步包', 'AtlasSeal Archive Package')
            )
          : await bridge.saveBinaryFile(filename, bytes, 'application/octet-stream')
      if (ok) {
        toast(
          tr(
            locale,
            `已导出 ${filename}（${formatBytes(bytes.byteLength)}）`,
            `Exported ${filename} (${formatBytes(bytes.byteLength)})`
          ),
          'success'
        )
      }
    } catch (err) {
      toast(formatSealpackError(err), 'danger')
    } finally {
      setExporting(false)
    }
  }

  const processIncomingSealpack = useCallback(
    async (bytes: Uint8Array, sourceHint: string) => {
      if (isDemoMode) {
        toast(
          tr(
            locale,
            '体验模式下已禁用导入覆盖，请先退出体验模式以确保与本机真实档案核对差异。',
            'Import is disabled in Demo Mode. Exit Demo Mode first so the diff compares against your real archive.'
          ),
          'warning'
        )
        return
      }
      setImportError(null)
      setUnlockError(null)
      setImporting(true)
      try {
        const inspect = await inspectSealpack(bytes)
        if (inspect.requiresPassword) {
          setPendingEncrypted({ bytes, inspect, sourceHint })
          setUnlockPassword('')
          return
        }
        const decoded = await decodeSealpack(bytes)
        const diff = computeOverwriteDiff(snapshot, decoded.snapshot, decoded.manifest)
        setDecodedImport({ result: decoded, diff, sourceHint })
      } catch (err) {
        const msg = formatSealpackError(err)
        setImportError(msg)
        toast(msg, 'danger')
      } finally {
        setImporting(false)
      }
    },
    [snapshot, isDemoMode, formatSealpackError, toast, locale]
  )

  const handleOpenImportFile = async () => {
    if (isDemoMode) return
    setImportError(null)
    const file = await bridge.openBinaryFile('.sealpack,application/zip,application/octet-stream')
    if (!file) return
    await processIncomingSealpack(file.bytes, file.name)
  }

  const handleUnlockEncryptedImport = async () => {
    if (!pendingEncrypted || isDemoMode) return
    setUnlockError(null)
    setImporting(true)
    try {
      const decoded = await decodeSealpack(pendingEncrypted.bytes, unlockPassword)
      const diff = computeOverwriteDiff(snapshot, decoded.snapshot, decoded.manifest)
      setDecodedImport({ result: decoded, diff, sourceHint: pendingEncrypted.sourceHint })
      setPendingEncrypted(null)
      setUnlockPassword('')
    } catch (err) {
      setUnlockError(formatSealpackError(err))
    } finally {
      setImporting(false)
    }
  }

  const handleConfirmOverwrite = async () => {
    if (!decodedImport || isDemoMode) return
    setCommittingOverwrite(true)
    try {
      const normalizedSnapshot = normalizeImportedSnapshotForMode(
        decodedImport.result.snapshot,
        decodedImport.result.manifest.mode
      )
      const ok = await overwriteFromImport(
        normalizedSnapshot,
        decodedImport.result.mediaMap,
        decodedImport.sourceHint
      )
      if (ok) {
        setDecodedImport(null)
      }
    } finally {
      setCommittingOverwrite(false)
    }
  }

  const handleRestoreRollback = async () => {
    if (isDemoMode) return
    setRestoringRollback(true)
    try {
      const ok = await restoreRollbackBackup()
      if (ok) setRollbackConfirmOpen(false)
    } finally {
      setRestoringRollback(false)
    }
  }

  const passwordMissingInPrivacy = privacyMode && exportPassword.trim().length === 0

  return (
    <FeatureRoot theme={theme} testId="sync-center-view" labelledBy="sync-view-title">
      <header className="asf-header">
        <div>
          <h1 id="sync-view-title" className="asf-title">
            {tr(locale, '跨端同步中心', 'Cross-Device Sync Center')}
          </h1>
          <p className="asf-subtitle">
            {tr(
              locale,
              '通过自包含 .sealpack 同步包或同局域网 Wi-Fi 扫码直传，在 Windows 与 Android 间安全覆盖迁移档案。',
              'Transfer your complete archive between Windows and Android via .sealpack packages or Same-Wi-Fi LAN QR transfer.'
            )}
          </p>
        </div>
        <button
          type="button"
          className="asf-btn asf-btn-primary"
          onClick={() => setLanOpen(true)}
          disabled={isReadOnly || isDemoMode}
          data-testid="open-lan-sync-btn"
        >
          <Wifi size={18} aria-hidden />
          {tr(locale, '局域网 Wi-Fi 扫码直传', 'LAN Wi-Fi QR Transfer')}
        </button>
      </header>

      {isDemoMode ? (
        <div
          className="asf-alert asf-alert-warn"
          role="status"
          data-testid="sync-demo-blocked-banner"
          style={{ borderWidth: 2 }}
        >
          <ShieldAlert size={22} aria-hidden />
          <div className="asf-stack" style={{ gap: 8, flex: 1 }}>
            <strong style={{ fontSize: 15 }}>
              {tr(
                locale,
                '体验模式已开启：为保护真实档案与私密照片，已暂停同步包导出与覆盖导入',
                'Demo Mode Active: Archive Export, Import & LAN Transfer Are Paused'
              )}
            </strong>
            <span className="asf-small">
              {tr(
                locale,
                '请先退出体验模式，确保导出不会混入真实照片，且导入覆盖对比始终以你本机真实的签证夹与足迹为准。',
                'Exit Demo Mode first so exports never mix demo data with real photos and overwrite diffs always protect your real PIN-locked Visa Vault.'
              )}
            </span>
            <div>
              <button
                type="button"
                className="asf-btn asf-btn-primary"
                onClick={() => void toggleDemoMode()}
                data-testid="sync-exit-demo-btn"
              >
                {tr(locale, '退出体验模式以同步真实档案', 'Exit Demo Mode to Sync Real Archive')}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div className="asf-grid asf-grid-2">
        {/* EXPORT CARD */}
        <div className="asf-card asf-stack" style={{ gap: 14 }} data-testid="sync-export-card">
          <h2 className="asf-card-title">
            <Upload size={18} aria-hidden />
            {tr(locale, '导出 .sealpack 同步包', 'Export .sealpack Archive')}
          </h2>

          <div className="asf-row" role="group" aria-label={tr(locale, '导出模式', 'Export Mode')}>
            <button
              type="button"
              className="asf-chip"
              aria-pressed={exportMode === 'full'}
              onClick={() => setExportMode('full')}
              data-testid="export-mode-full"
            >
              <FolderArchive size={16} aria-hidden />
              {tr(locale, `完整包（含 ${localSummary.photosCount} 张图）`, `Full (${localSummary.photosCount} photos)`)}
            </button>
            <button
              type="button"
              className="asf-chip"
              aria-pressed={exportMode === 'lite'}
              onClick={() => setExportMode('lite')}
              data-testid="export-mode-lite"
            >
              {tr(locale, '轻量包（仅结构化数据）', 'Lite (metadata only)')}
            </button>
          </div>

          <p className="asf-small asf-muted" style={{ margin: 0 }}>
            {exportMode === 'full'
              ? tr(
                  locale,
                  '包含全部足迹、护照印章、签证夹、必去清单、旅程、盲盒、平行好友，以及随行照片与电子签证留底原件。',
                  'Includes all visits, stamps, Visa Wallet, Must-Visit check-ins, trips, Blind Box tickets, friends, compressed photos, and archived e-Visa source files.'
                )
              : tr(
                  locale,
                  '仅包含结构化数据与元数据，体积小巧，适合快速跨端核对。目标设备若已有照片或签证原件，覆盖时会被提示。',
                  'Contains structured records only for compact transfer. Target devices with existing photos or visa attachments are warned before overwrite.'
                )}
          </p>

          {privacyMode ? (
            <div className="asf-alert asf-alert-warn" data-testid="privacy-export-required-alert">
              <Lock size={18} aria-hidden />
              <span className="asf-small">
                {tr(
                  locale,
                  '全局隐私模式已开启：禁止导出明文同步包，必须输入加密密码以 AES-256-GCM 密文导出。',
                  'Global Privacy Mode is active: unencrypted export is blocked. Enter an AES-256-GCM password to export.'
                )}
              </span>
            </div>
          ) : null}

          <label className="asf-label">
            <span>
              {privacyMode
                ? tr(locale, 'AES-256-GCM 导出加密密码（必填）', 'AES-256-GCM Export Password (Required)')
                : tr(locale, '可选 AES-256-GCM 导出加密密码', 'Optional AES-256-GCM Export Password')}
            </span>
            <div className="asf-row">
              <input
                type={showExportPassword ? 'text' : 'password'}
                className="asf-input"
                style={{ flex: 1 }}
                value={exportPassword}
                onChange={(e) => setExportPassword(e.target.value)}
                placeholder={
                  privacyMode
                    ? tr(locale, '请输入导出加密密码', 'Enter encryption password')
                    : tr(locale, '留空则导出未加密校验包', 'Leave empty for SHA-256 verified unencrypted package')
                }
                data-testid="export-password-input"
              />
              <button
                type="button"
                className="asf-icon-btn"
                onClick={() => setShowExportPassword((v) => !v)}
                aria-label={
                  showExportPassword
                    ? tr(locale, '隐藏密码', 'Hide password')
                    : tr(locale, '显示密码', 'Show password')
                }
              >
                {showExportPassword ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
              </button>
            </div>
          </label>

          <div className="asf-row">
            <button
              type="button"
              className="asf-btn asf-btn-primary"
              style={{ flex: 1 }}
              onClick={() => void handleExport(false)}
              disabled={exporting || passwordMissingInPrivacy || isDemoMode}
              data-testid="export-sealpack-btn"
            >
              <Download size={18} aria-hidden />
              {exporting
                ? tr(locale, '正在打包校验…', 'Packaging & hashing…')
                : tr(locale, '导出 .sealpack 文件', 'Export .sealpack File')}
            </button>
            {bridge.shareBinaryFile ? (
              <button
                type="button"
                className="asf-btn"
                onClick={() => void handleExport(true)}
                disabled={exporting || passwordMissingInPrivacy || isDemoMode}
              >
                <Share2 size={18} aria-hidden />
                {tr(locale, '分享', 'Share')}
              </button>
            ) : null}
          </div>
        </div>

        {/* IMPORT CARD */}
        <div className="asf-card asf-stack" style={{ gap: 14 }} data-testid="sync-import-card">
          <h2 className="asf-card-title">
            <Download size={18} aria-hidden />
            {tr(locale, '导入 .sealpack 并核对覆盖', 'Import .sealpack with Overwrite Diff')}
          </h2>

          <p className="asf-small asf-muted" style={{ margin: 0 }}>
            {tr(
              locale,
              '选择另一端导出的 .sealpack 同步包。系统先做 SHA-256 完整性验证与密码解密，随后展示本机与同步包的左右差异，仅在你明确确认后才执行覆盖。',
              'Choose a .sealpack exported from another device. AtlasSeal verifies SHA-256 integrity first, shows a side-by-side diff, and overwrites only after explicit confirmation.'
            )}
          </p>

          {importError ? (
            <div className="asf-alert asf-alert-danger" role="alert" data-testid="import-error-alert">
              <ShieldAlert size={18} aria-hidden />
              <span className="asf-small">{importError}</span>
            </div>
          ) : null}

          <div className="asf-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
            <StatTile value={formatNumber(locale, localSummary.visits)} label={tr(locale, '本机足迹', 'Local Visits')} />
            <StatTile value={formatNumber(locale, localSummary.visas)} label={tr(locale, '本机签证', 'Local Visas')} />
            <StatTile value={formatNumber(locale, localSummary.photosCount)} label={tr(locale, '本机照片', 'Local Photos')} />
          </div>

          <div className="asf-row">
            <button
              type="button"
              className="asf-btn asf-btn-primary"
              style={{ flex: 1 }}
              onClick={() => void handleOpenImportFile()}
              disabled={importing || isReadOnly || isDemoMode}
              data-testid="import-sealpack-btn"
            >
              <Upload size={18} aria-hidden />
              {importing
                ? tr(locale, '正在校验同步包…', 'Verifying package…')
                : tr(locale, '选择 .sealpack 文件导入', 'Select .sealpack to Import')}
            </button>
          </div>

          <div className="asf-alert asf-alert-info">
            <ShieldCheck size={18} aria-hidden />
            <span className="asf-small">
              {tr(
                locale,
                '若文件在传输中损坏或被篡改，导入会立刻中止并保留本机现有数据完好无损。',
                'Damaged or tampered archives are rejected immediately without touching local data.'
              )}
            </span>
          </div>
        </div>
      </div>

      {/* EMERGENCY ROLLBACK CARD */}
      <div className="asf-card asf-stack" style={{ gap: 12 }} data-testid="rollback-card">
        <div className="asf-row-between">
          <h2 className="asf-card-title" style={{ margin: 0 }}>
            <History size={18} aria-hidden />
            {tr(locale, '应急回滚恢复安全网', 'Emergency Pre-Import Rollback Snapshot')}
          </h2>
          {latestRollback ? (
            <span className="asf-badge asf-badge-success">
              {tr(locale, '有可恢复备份', 'Backup Ready')}
            </span>
          ) : (
            <span className="asf-badge">{tr(locale, '暂无覆盖前备份', 'No Backup Yet')}</span>
          )}
        </div>

        {latestRollback && rollbackSummary ? (
          <>
            <p className="asf-small asf-muted" style={{ margin: 0 }}>
              {tr(locale, '备份时间：', 'Saved at: ')}
              <strong>{formatDateTime(locale, latestRollback.createdAt)}</strong>
              {latestRollback.sourceLabel
                ? ` · ${maskSensitiveText(latestRollback.sourceLabel, privacyMode)}`
                : ''}
            </p>
            <div className="asf-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
              <StatTile value={formatNumber(locale, rollbackSummary.countries)} label={tr(locale, '国家', 'Countries')} />
              <StatTile value={formatNumber(locale, rollbackSummary.visits)} label={tr(locale, '足迹', 'Visits')} />
              <StatTile value={formatNumber(locale, rollbackSummary.trips)} label={tr(locale, '旅程', 'Trips')} />
              <StatTile value={formatNumber(locale, rollbackSummary.visas)} label={tr(locale, '签证', 'Visas')} />
              <StatTile value={formatNumber(locale, rollbackSummary.photosCount)} label={tr(locale, '照片', 'Photos')} />
            </div>
            <div>
              <button
                type="button"
                className="asf-btn"
                onClick={() => setRollbackConfirmOpen(true)}
                disabled={isReadOnly || isDemoMode}
                data-testid="restore-rollback-btn"
              >
                <RotateCcw size={18} aria-hidden />
                {tr(locale, '一键恢复覆盖前数据', 'Restore Previous Data')}
              </button>
            </div>
          </>
        ) : (
          <p className="asf-small asf-muted" style={{ margin: 0 }}>
            {tr(
              locale,
              '每次执行同步包覆盖前，系统都会自动将当前档案完整存为一份本地 pre-import 快照，以便随时一键撤回。',
              'Before every archive overwrite, AtlasSeal automatically saves a local pre-import snapshot here so you can roll back in one click.'
            )}
          </p>
        )}
      </div>

      {/* ENCRYPTED SEALPACK PASSWORD PROMPT MODAL */}
      <Modal
        open={Boolean(pendingEncrypted)}
        onClose={() => {
          setPendingEncrypted(null)
          setUnlockPassword('')
          setUnlockError(null)
        }}
        title={tr(locale, '输入同步包解密密码', 'Enter Archive Decryption Password')}
        subtitle={
          pendingEncrypted
            ? `${maskSensitiveText(pendingEncrypted.inspect.manifest.sourceDeviceName, privacyMode)} · ${formatBytes(pendingEncrypted.inspect.totalBytes)}`
            : undefined
        }
        size="sm"
        closeLabel={tr(locale, '取消', 'Cancel')}
        testId="sealpack-password-modal"
        footer={
          <ThemeScope theme={theme} className="asf-row-between">
            <button
              type="button"
              className="asf-btn"
              onClick={() => {
                setPendingEncrypted(null)
                setUnlockPassword('')
                setUnlockError(null)
              }}
            >
              {tr(locale, '取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="asf-btn asf-btn-primary"
              onClick={() => void handleUnlockEncryptedImport()}
              disabled={importing || unlockPassword.length === 0}
              data-testid="unlock-sealpack-btn"
            >
              <Lock size={16} aria-hidden />
              {importing
                ? tr(locale, '正在解密验证…', 'Decrypting…')
                : tr(locale, '解密并核对差异', 'Decrypt & Compare')}
            </button>
          </ThemeScope>
        }
      >
        <ThemeScope theme={theme} className="asf-stack">
          <p className="asf-small asf-muted" style={{ margin: 0 }}>
            {tr(
              locale,
              '该 .sealpack 使用 AES-256-GCM 加密。解密完成后将打开左右差异对比确认窗，不会立即写入本机。',
              'This .sealpack is encrypted with AES-256-GCM. After decryption you will still review the overwrite diff before any data changes.'
            )}
          </p>
          {unlockError ? (
            <div className="asf-alert asf-alert-danger" role="alert">
              <ShieldAlert size={18} aria-hidden />
              <span className="asf-small">{unlockError}</span>
            </div>
          ) : null}
          <label className="asf-label">
            <span>{tr(locale, '同步包密码', 'Archive Password')}</span>
            <input
              type="password"
              className="asf-input"
              value={unlockPassword}
              onChange={(e) => setUnlockPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && unlockPassword.length > 0 && !importing) {
                  void handleUnlockEncryptedImport()
                }
              }}
              data-testid="unlock-sealpack-input"
              autoFocus
            />
          </label>
        </ThemeScope>
      </Modal>

      {/* MANDATORY SIDE-BY-SIDE OVERWRITE CONFIRMATION MODAL */}
      <OverwriteConfirmModal
        open={Boolean(decodedImport)}
        diff={decodedImport?.diff ?? null}
        locale={locale}
        theme={theme}
        privacyMode={privacyMode}
        isSubmitting={committingOverwrite}
        onCancel={() => setDecodedImport(null)}
        onConfirm={() => void handleConfirmOverwrite()}
      />

      {/* ROLLBACK CONFIRMATION MODAL */}
      <Modal
        open={rollbackConfirmOpen}
        onClose={() => setRollbackConfirmOpen(false)}
        title={tr(locale, '确认回滚恢复至覆盖前备份', 'Confirm Rollback Restore')}
        size="sm"
        closeLabel={tr(locale, '取消', 'Cancel')}
        footer={
          <ThemeScope theme={theme} className="asf-row-between">
            <button type="button" className="asf-btn" onClick={() => setRollbackConfirmOpen(false)}>
              {tr(locale, '取消', 'Cancel')}
            </button>
            <button
              type="button"
              className="asf-btn asf-btn-danger"
              onClick={() => void handleRestoreRollback()}
              disabled={restoringRollback}
              data-testid="confirm-rollback-btn"
            >
              <RotateCcw size={16} aria-hidden />
              {restoringRollback ? tr(locale, '正在恢复…', 'Restoring…') : tr(locale, '确认恢复', 'Confirm Restore')}
            </button>
          </ThemeScope>
        }
      >
        <ThemeScope theme={theme} className="asf-stack">
          <p className="asf-small" style={{ margin: 0 }}>
            {tr(
              locale,
              '此操作将把本机档案恢复到最近一次导入覆盖前自动保存的快照（包含当时保存的照片）。是否继续？',
              'This restores your local archive and photos to the pre-import snapshot saved before your last overwrite. Continue?'
            )}
          </p>
        </ThemeScope>
      </Modal>

      {/* LAN SAME-WI-FI QR MODAL */}
      <LanSyncModal
        open={lanOpen}
        onClose={() => setLanOpen(false)}
        onReceivedSealpack={processIncomingSealpack}
        collectLocalMedia={collectLocalMedia}
      />
    </FeatureRoot>
  )
}
