import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  X
} from 'lucide-react'
import {
  GITHUB_RELEASES_PAGE_URL,
  t,
  type ReleaseAssetInfo,
  type UpdateCheckResult,
  type UpdateDownloadProgress,
  type UpdateDownloadResult
} from '@atlas-seal/core'
import { useAtlas } from '../../context/AtlasContext'

interface UpdaterViewState {
  checking: boolean
  result: UpdateCheckResult | null
  selectedAssetName: string | null
  downloading: boolean
  progress: UpdateDownloadProgress | null
  downloadResult: UpdateDownloadResult | null
  installNotice: string | null
  errorMsg: string | null
}

// Lightweight module-scoped session store (loaded lazily with SettingsView — 0 KiB cold-boot impact).
// Keeps in-flight download progress and verified APK install state intact when switching tabs.
let sharedState: UpdaterViewState = {
  checking: false,
  result: null,
  selectedAssetName: null,
  downloading: false,
  progress: null,
  downloadResult: null,
  installNotice: null,
  errorMsg: null
}
const listeners = new Set<() => void>()

function patchSharedState(patch: Partial<UpdaterViewState>): void {
  sharedState = { ...sharedState, ...patch }
  for (const listener of listeners) {
    listener()
  }
}

function formatMiB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '—'
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`
  }
  return `${(bytes / 1024).toFixed(1)} KiB`
}

function formatShortSha(hex: string): string {
  if (hex.length <= 28) return hex
  return `${hex.slice(0, 16)}…${hex.slice(-12)}`
}

function formatAssetLabel(asset: ReleaseAssetInfo, locale: 'zh-CN' | 'en-US'): string {
  const lower = asset.name.toLowerCase()
  if (/setup.*\.exe$/.test(lower)) {
    return locale === 'zh-CN' ? 'Windows 安装版 (Setup .exe)' : 'Windows Installer (Setup .exe)'
  }
  if (/portable\.exe$/.test(lower)) {
    return locale === 'zh-CN' ? 'Windows 绿色便携版 (Portable .exe)' : 'Windows Portable (.exe)'
  }
  if (lower.endsWith('-arm64.dmg')) {
    return locale === 'zh-CN' ? 'macOS Apple Silicon (M1–M4 arm64.dmg)' : 'macOS Apple Silicon (arm64.dmg)'
  }
  if (lower.endsWith('-x64.dmg')) {
    return locale === 'zh-CN' ? 'macOS Intel (x64.dmg)' : 'macOS Intel (x64.dmg)'
  }
  if (lower.endsWith('.apk')) {
    return locale === 'zh-CN' ? 'Android 安装包 (.apk)' : 'Android Release (.apk)'
  }
  return asset.name
}

function formatUpdateError(rawMessage: string, locale: 'zh-CN' | 'en-US'): string {
  if (rawMessage.includes('UPDATE_SHA256_MISMATCH')) {
    return locale === 'zh-CN'
      ? 'SHA-256 校验不匹配！已自动拒绝并删除损坏或被篡改的临时文件，请重试或前往 GitHub 发布页核验。'
      : 'SHA-256 checksum mismatch! The temporary download was rejected and deleted automatically.'
  }
  if (rawMessage.includes('UPDATE_INCOMPLETE_STREAM')) {
    return locale === 'zh-CN'
      ? '下载中途连接中断，文件传输不完整，已自动清理临时文件，请重试。'
      : 'Connection dropped before the download completed. The partial file was cleaned up — please retry.'
  }
  if (rawMessage.includes('UPDATE_RATE_LIMITED')) {
    return locale === 'zh-CN'
      ? 'GitHub API 暂时触发频率限制，请稍后再试，或直接打开 GitHub 发布页查看。'
      : 'GitHub API rate limit reached. Please retry shortly or open the GitHub Releases page directly.'
  }
  if (rawMessage.includes('UPDATE_TIMEOUT')) {
    return locale === 'zh-CN'
      ? '连接 GitHub 超时，请检查网络或代理设置后重试。'
      : 'Connection to GitHub timed out. Please check your network and try again.'
  }
  if (rawMessage.includes('UPDATE_DOWNLOAD_IN_PROGRESS')) {
    return locale === 'zh-CN'
      ? '已有安装包正在下载中，请等待完成或先取消当前任务。'
      : 'An installer download is already in progress. Wait for completion or cancel it first.'
  }
  if (rawMessage.includes('UPDATE_INSTALLER_TOO_LARGE')) {
    return locale === 'zh-CN'
      ? '安装包体积超出安全上限，已中止下载，请前往 GitHub 发布页手动核验。'
      : 'Installer size exceeded the safety ceiling. Download aborted — please inspect the GitHub Release page.'
  }
  if (rawMessage.includes('UPDATE_APK_NOT_FOUND')) {
    return locale === 'zh-CN'
      ? '缓存中的已校验 APK 已被系统清理，请重新点击下载并校验。'
      : 'The cached verified APK was cleared by the system. Please download and verify it again.'
  }
  if (rawMessage.includes('UPDATE_URL_REJECTED')) {
    return locale === 'zh-CN'
      ? '目标下载链接未通过 GitHub 官方域名安全白名单校验，已拦截。'
      : 'Target URL failed the official GitHub domain allowlist check and was blocked.'
  }
  if (rawMessage.includes('UPDATE_SHA256_REQUIRED')) {
    return locale === 'zh-CN'
      ? '当前发布页缺少 SHA256SUMS.txt 校验信息，为保证安全已禁用直下，请前往 GitHub 发布页手动核验。'
      : 'SHA256SUMS.txt is unavailable for this asset. Direct download is disabled for safety; please inspect the GitHub Release page.'
  }
  return locale === 'zh-CN'
    ? `检查或下载更新失败（${rawMessage}），请确认当前网络可访问 GitHub。`
    : `Update request failed (${rawMessage}). Confirm network access to GitHub and try again.`
}

function platformBadgeLabel(platform: string, locale: 'zh-CN' | 'en-US'): string {
  switch (platform) {
    case 'windows':
      return 'Windows'
    case 'macos':
      return 'macOS'
    case 'android':
      return 'Android'
    default:
      return locale === 'zh-CN' ? 'Web 预览' : 'Web'
  }
}

export function UpdateCheckerCard() {
  const { locale, bridge, toast } = useAtlas()
  const updater = bridge.updater
  const currentVersion = bridge.appVersion ?? '1.0.1'

  const [state, setState] = useState<UpdaterViewState>(() => sharedState)
  useEffect(() => {
    const sync = () => setState(sharedState)
    listeners.add(sync)
    sync()
    return () => {
      listeners.delete(sync)
    }
  }, [])

  const {
    checking,
    result,
    selectedAssetName,
    downloading,
    progress,
    downloadResult,
    installNotice,
    errorMsg
  } = state

  const selectableAssets = useMemo(() => {
    if (!result) return []
    const list: ReleaseAssetInfo[] = []
    if (result.recommendedAsset) list.push(result.recommendedAsset)
    for (const alt of result.alternateAssets) {
      if (!list.some((item) => item.name === alt.name)) {
        list.push(alt)
      }
    }
    return list
  }, [result])

  const selectedAsset = useMemo(() => {
    if (selectableAssets.length === 0) return null
    if (selectedAssetName) {
      const matched = selectableAssets.find((a) => a.name === selectedAssetName)
      if (matched) return matched
    }
    return selectableAssets[0] ?? null
  }, [selectableAssets, selectedAssetName])

  const handleCheckUpdates = async () => {
    if (!updater || sharedState.checking || sharedState.downloading) return
    patchSharedState({
      checking: true,
      errorMsg: null,
      downloadResult: null,
      installNotice: null
    })
    try {
      const next = await updater.checkForUpdates()
      patchSharedState({
        result: next,
        selectedAssetName: next.recommendedAsset?.name ?? next.alternateAssets[0]?.name ?? null
      })
      if (next.updateAvailable) {
        toast(t(locale, 'settings.updatesAvailable', { version: next.tagName }), 'info')
      } else {
        toast(`${t(locale, 'settings.updatesUpToDate')} (v${next.currentVersion})`, 'success')
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      patchSharedState({ errorMsg: formatUpdateError(raw, locale) })
    } finally {
      patchSharedState({ checking: false })
    }
  }

  const handleOpenRelease = async (url?: string) => {
    if (!updater) return
    try {
      await updater.openReleasePage(url ?? result?.releaseUrl ?? GITHUB_RELEASES_PAGE_URL)
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      patchSharedState({ errorMsg: formatUpdateError(raw, locale) })
    }
  }

  const handleDownloadSelected = async () => {
    if (!updater?.downloadVerifiedAsset || !selectedAsset || sharedState.downloading) return
    if (!selectedAsset.sha256) {
      patchSharedState({ errorMsg: formatUpdateError('UPDATE_SHA256_REQUIRED', locale) })
      return
    }
    const targetName = selectedAsset.name
    patchSharedState({
      downloading: true,
      errorMsg: null,
      downloadResult: null,
      installNotice: null,
      progress: {
        assetName: targetName,
        receivedBytes: 0,
        totalBytes: selectedAsset.size,
        percent: 0,
        phase: 'downloading'
      }
    })
    try {
      const dl = await updater.downloadVerifiedAsset(selectedAsset, (p) => {
        if (p.assetName === targetName) {
          patchSharedState({ progress: p })
        }
      })
      if (dl.canceled) {
        patchSharedState({ progress: null })
        return
      }
      patchSharedState({ downloadResult: dl })
      toast(t(locale, 'settings.updatesVerified'), 'success')
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      if (raw.includes('UPDATE_CANCELED')) {
        patchSharedState({ progress: null, errorMsg: null })
        toast(
          locale === 'zh-CN' ? '已取消安装包下载' : 'Installer download canceled',
          'info'
        )
      } else {
        patchSharedState({ errorMsg: formatUpdateError(raw, locale) })
      }
    } finally {
      patchSharedState({ downloading: false })
    }
  }

  const handleCancelDownload = async () => {
    if (!updater?.cancelDownload || !sharedState.downloading) return
    try {
      await updater.cancelDownload()
    } catch {
      /* ignore */
    }
  }

  const handleInstallApk = async () => {
    if (!updater?.installDownloadedAsset || !downloadResult?.assetName) return
    patchSharedState({ errorMsg: null })
    try {
      const res = await updater.installDownloadedAsset(downloadResult.assetName)
      if (res.status === 'needs_permission') {
        patchSharedState({
          installNotice:
            locale === 'zh-CN'
              ? '已为您打开系统“安装未知应用”授权页，请允许 AtlasSeal 后返回再次点击“安装已校验 APK”。'
              : 'Opened Android "Install unknown apps" permission settings. Allow AtlasSeal, then return and tap "Install Verified APK" again.'
        })
      } else if (res.status === 'shared') {
        patchSharedState({
          installNotice:
            locale === 'zh-CN'
              ? '已调起系统分享/文件应用，您可在其中直接打开或保存该已校验 APK。'
              : 'Opened the Android share sheet for the verified APK.'
        })
      } else {
        patchSharedState({
          installNotice:
            locale === 'zh-CN'
              ? '已拉起 Android 系统安装器，请按系统提示完成覆盖升级（本地数据将保留）。'
              : 'Launched Android package installer. Follow the system prompt to upgrade in place (your local archive is preserved).'
        })
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err)
      patchSharedState({ errorMsg: formatUpdateError(raw, locale) })
    }
  }

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast(`${t(locale, 'common.copied')}: ${label}`, 'success')
    } catch {
      toast(locale === 'zh-CN' ? '复制失败，请手动选中复制' : 'Clipboard copy unavailable', 'warning')
    }
  }

  const canDirectDownloadAsset = Boolean(
    updater?.canDirectDownload && updater.downloadVerifiedAsset && selectedAsset?.sha256
  )

  return (
    <section
      className="as-card as-card-pad as-stack"
      style={{ gap: 12 }}
      data-testid="settings-updates-card"
    >
      <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 10 }}>
        <div className="as-row" style={{ gap: 8 }}>
          <PackageCheck size={18} className="as-gold-text" aria-hidden="true" />
          <h2 className="as-section-title">{t(locale, 'settings.updatesTitle')}</h2>
        </div>
        <div className="as-row" style={{ gap: 6 }}>
          <span className="as-badge as-mono" data-testid="settings-current-version">
            v{currentVersion}
          </span>
          <span className="as-badge">
            {platformBadgeLabel(bridge.platform, locale)}
          </span>
        </div>
      </div>

      <p className="as-muted" style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.5 }}>
        {t(locale, 'settings.updatesPrivacyHint')}
      </p>

      <div className="as-row-wrap" style={{ gap: 8 }}>
        <button
          type="button"
          className="as-btn as-btn-primary as-btn-sm"
          disabled={!updater || checking || downloading}
          onClick={() => void handleCheckUpdates()}
          data-testid="settings-check-updates-btn"
        >
          <RefreshCw
            size={14}
            aria-hidden="true"
            className={checking ? 'as-anim-spin' : undefined}
          />
          <span>
            {checking
              ? t(locale, 'settings.updatesChecking')
              : t(locale, 'settings.updatesCheck')}
          </span>
        </button>

        <button
          type="button"
          className="as-btn as-btn-sm"
          disabled={!updater}
          onClick={() => void handleOpenRelease()}
          data-testid="settings-open-release-btn"
        >
          <ExternalLink size={14} aria-hidden="true" />
          <span>{t(locale, 'settings.updatesOpenRelease')}</span>
        </button>
      </div>

      {errorMsg ? (
        <div
          className="as-banner as-banner-danger"
          role="alert"
          data-testid="settings-updates-error"
        >
          <AlertTriangle size={16} className="as-cinnabar-text" aria-hidden="true" style={{ flexShrink: 0 }} />
          <span style={{ fontSize: '0.84rem' }}>{errorMsg}</span>
        </div>
      ) : null}

      {result && !result.updateAvailable ? (
        <div
          className="as-elevated as-row-wrap"
          style={{ padding: 12, justifyContent: 'space-between', gap: 10 }}
          data-testid="settings-updates-uptodate"
        >
          <div className="as-row" style={{ gap: 8 }}>
            <CheckCircle2 size={17} className="as-jade-text" aria-hidden="true" style={{ flexShrink: 0 }} />
            <div className="as-stack" style={{ gap: 2 }}>
              <strong className="as-jade-text">{t(locale, 'settings.updatesUpToDate')}</strong>
              <span className="as-muted as-mono" style={{ fontSize: '0.78rem' }}>
                {locale === 'zh-CN'
                  ? `本机 v${result.currentVersion} · 最新 ${result.tagName}`
                  : `Installed v${result.currentVersion} · Latest ${result.tagName}`}
              </span>
            </div>
          </div>
          {result.publishedAt ? (
            <span className="as-faint as-mono" style={{ fontSize: '0.76rem' }}>
              {result.publishedAt.slice(0, 10)}
            </span>
          ) : null}
        </div>
      ) : null}

      {result && result.updateAvailable ? (
        <div
          className="as-elevated as-stack"
          style={{
            padding: 14,
            gap: 12,
            border: '1px solid color-mix(in srgb, var(--as-gold) 45%, transparent)'
          }}
          data-testid="settings-updates-available"
        >
          <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
            <div className="as-stack" style={{ gap: 2 }}>
              <strong className="as-gold-text" style={{ fontSize: '0.95rem' }}>
                {t(locale, 'settings.updatesAvailable', { version: result.tagName })}
              </strong>
              <span className="as-muted as-mono" style={{ fontSize: '0.78rem' }}>
                v{result.currentVersion} → {result.tagName}
                {result.publishedAt ? ` · ${result.publishedAt.slice(0, 10)}` : ''}
              </span>
            </div>
            <span className="as-badge as-gold-text">
              {result.sha256Available ? 'SHA-256' : 'GitHub Release'}
            </span>
          </div>

          {result.highlights.length > 0 ? (
            <ul
              className="as-muted"
              style={{
                margin: 0,
                paddingLeft: 18,
                fontSize: '0.82rem',
                lineHeight: 1.55,
                display: 'flex',
                flexDirection: 'column',
                gap: 3
              }}
            >
              {result.highlights.slice(0, 5).map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          ) : null}

          {selectableAssets.length > 1 ? (
            <div className="as-stack" style={{ gap: 6 }}>
              <span className="as-faint" style={{ fontSize: '0.76rem' }}>
                {locale === 'zh-CN' ? '选择安装包形态' : 'Select Installer Package'}
              </span>
              <div className="as-row-wrap" style={{ gap: 6 }}>
                {selectableAssets.map((asset) => {
                  const active = selectedAsset?.name === asset.name
                  return (
                    <button
                      key={asset.name}
                      type="button"
                      aria-pressed={active}
                      className={active ? 'as-btn as-btn-primary as-btn-sm' : 'as-btn as-btn-sm'}
                      disabled={downloading}
                      onClick={() =>
                        patchSharedState({
                          selectedAssetName: asset.name,
                          downloadResult: null,
                          installNotice: null
                        })
                      }
                    >
                      {formatAssetLabel(asset, locale)}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          {selectedAsset ? (
            <div className="as-stack" style={{ gap: 6, fontSize: '0.8rem' }}>
              <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
                <span className="as-mono" style={{ fontWeight: 600 }}>
                  {selectedAsset.name}
                </span>
                <span className="as-faint as-tnum">{formatMiB(selectedAsset.size)}</span>
              </div>
              {selectedAsset.sha256 ? (
                <div className="as-row-wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
                  <span className="as-mono as-faint" style={{ fontSize: '0.74rem' }}>
                    SHA-256: {formatShortSha(selectedAsset.sha256)}
                  </span>
                  <button
                    type="button"
                    className="as-btn as-btn-sm"
                    style={{ padding: '2px 8px', fontSize: '0.74rem' }}
                    onClick={() => void handleCopyText(selectedAsset.sha256!, 'SHA-256')}
                  >
                    <Copy size={12} aria-hidden="true" />
                    <span>{t(locale, 'common.copy')}</span>
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {downloading && progress ? (
            <div className="as-stack" style={{ gap: 6 }} data-testid="settings-updates-progress">
              <div className="as-row-wrap" style={{ justifyContent: 'space-between', fontSize: '0.8rem' }}>
                <span>
                  {progress.phase === 'verifying'
                    ? locale === 'zh-CN'
                      ? '正在计算并比对 SHA-256 摘要...'
                      : 'Verifying SHA-256 digest...'
                    : t(locale, 'settings.updatesDownloading', { percent: progress.percent })}
                </span>
                <span className="as-mono as-tnum as-faint">
                  {formatMiB(progress.receivedBytes)}
                  {progress.totalBytes > 0 ? ` / ${formatMiB(progress.totalBytes)}` : ''}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={t(locale, 'settings.updatesDownload')}
                aria-valuenow={progress.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                style={{
                  height: 6,
                  borderRadius: 999,
                  background: 'var(--as-border, rgba(255,255,255,0.12))',
                  overflow: 'hidden'
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${Math.max(4, progress.percent)}%`,
                    background: 'var(--as-gold, #E5B95C)',
                    transition: 'width 120ms ease-out'
                  }}
                />
              </div>
            </div>
          ) : null}

          <div className="as-row-wrap" style={{ gap: 8 }}>
            {canDirectDownloadAsset ? (
              downloading ? (
                <button
                  type="button"
                  className="as-btn as-btn-sm"
                  onClick={() => void handleCancelDownload()}
                  data-testid="settings-cancel-download-btn"
                >
                  <X size={14} aria-hidden="true" />
                  <span>{t(locale, 'common.cancel')}</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="as-btn as-btn-primary as-btn-sm"
                  onClick={() => void handleDownloadSelected()}
                  data-testid="settings-download-update-btn"
                >
                  <Download size={14} aria-hidden="true" />
                  <span>{t(locale, 'settings.updatesDownload')}</span>
                </button>
              )
            ) : null}

            <button
              type="button"
              className="as-btn as-btn-sm"
              onClick={() => void handleOpenRelease(result.releaseUrl)}
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>{t(locale, 'settings.updatesOpenRelease')}</span>
            </button>
          </div>

          {downloadResult?.verified ? (
            <div
              className="as-banner as-stack"
              style={{ gap: 8 }}
              data-testid="settings-updates-verified"
            >
              <div className="as-row" style={{ gap: 8 }}>
                <ShieldCheck size={17} className="as-jade-text" aria-hidden="true" style={{ flexShrink: 0 }} />
                <strong className="as-jade-text" style={{ fontSize: '0.86rem' }}>
                  {t(locale, 'settings.updatesVerified')}
                </strong>
              </div>
              <span className="as-mono as-muted" style={{ fontSize: '0.75rem', wordBreak: 'break-all' }}>
                {downloadResult.assetName} ({formatMiB(downloadResult.bytes)}) · SHA-256:{' '}
                {formatShortSha(downloadResult.sha256)}
              </span>

              {bridge.platform === 'windows' ? (
                <span className="as-muted" style={{ fontSize: '0.8rem' }}>
                  {locale === 'zh-CN'
                    ? '已在文件资源管理器中定位该安装包。关闭本应用后运行安装包即可原地升级（本地数据完整保留）。'
                    : 'Revealed in File Explorer. Close AtlasSeal and run the verified installer to upgrade in place (your local archive is preserved).'}
                </span>
              ) : null}

              {bridge.platform === 'macos' ? (
                <div className="as-stack" style={{ gap: 4 }}>
                  <span className="as-muted" style={{ fontSize: '0.8rem' }}>
                    {locale === 'zh-CN'
                      ? '已在 Finder 中定位 DMG。拖入 /Applications 替换后，如遇未公证提示可执行一次：'
                      : 'Revealed in Finder. After dragging AtlasSeal.app into /Applications, run once if Gatekeeper prompts:'}
                  </span>
                  <div className="as-row-wrap" style={{ gap: 6 }}>
                    <code className="as-mono" style={{ fontSize: '0.76rem' }}>
                      xattr -cr /Applications/AtlasSeal.app
                    </code>
                    <button
                      type="button"
                      className="as-btn as-btn-sm"
                      style={{ padding: '2px 8px', fontSize: '0.74rem' }}
                      onClick={() =>
                        void handleCopyText('xattr -cr /Applications/AtlasSeal.app', 'xattr')
                      }
                    >
                      <Copy size={12} aria-hidden="true" />
                      <span>{t(locale, 'common.copy')}</span>
                    </button>
                  </div>
                </div>
              ) : null}

              {bridge.platform === 'android' && updater?.installDownloadedAsset ? (
                <div className="as-stack" style={{ gap: 6 }}>
                  <div className="as-row-wrap" style={{ gap: 8 }}>
                    <button
                      type="button"
                      className="as-btn as-btn-primary as-btn-sm"
                      onClick={() => void handleInstallApk()}
                      data-testid="settings-install-apk-btn"
                    >
                      <PackageCheck size={14} aria-hidden="true" />
                      <span>{t(locale, 'settings.updatesInstallApk')}</span>
                    </button>
                  </div>
                  {installNotice ? (
                    <span className="as-muted" style={{ fontSize: '0.8rem' }}>
                      {installNotice}
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
