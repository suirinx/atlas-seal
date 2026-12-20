import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Camera,
  CameraOff,
  Clock,
  Download,
  Lock,
  Radio,
  Send,
  ShieldAlert,
  Square,
  Upload,
  Wifi
} from 'lucide-react'
import {
  LAN_SYNC_MAX_IDLE_MS,
  LanSyncProtocolError,
  exportSealpack,
  parseLanSyncQrUri,
  type LanSyncDirection,
  type LanSyncSessionInfo,
  type ParsedLanSyncQrUri,
  type SealpackMediaMap,
  type SealpackMode
} from '@atlas-seal/sync'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'
import { isCameraScanSupported, useCameraQrScanner } from '../parallel/useCameraQrScanner'
import { QrCanvas, ThemeScope, errorMessage, formatBytes, tr } from './kit'

export interface LanSyncModalProps {
  open: boolean
  onClose: () => void
  /** Called whenever a `.sealpack` is received (via desktop push server or mobile pull client). */
  onReceivedSealpack: (bytes: Uint8Array, sourceHint: string) => Promise<void>
  /** Collects media blobs from local store when exporting Full `.sealpack`. */
  collectLocalMedia: () => Promise<SealpackMediaMap>
}

export function LanSyncModal({
  open,
  onClose,
  onReceivedSealpack,
  collectLocalMedia
}: LanSyncModalProps) {
  const { snapshot, locale, theme, privacyMode, isDemoMode, toggleDemoMode, bridge, toast } = useAtlas()
  const lan = bridge.lanSync
  const canHost = Boolean(lan?.isServerSupported)

  const [roleTab, setRoleTab] = useState<'host' | 'client'>(canHost ? 'host' : 'client')
  const [direction, setDirection] = useState<LanSyncDirection>('pull')
  const [mode, setMode] = useState<SealpackMode>('full')
  const [password, setPassword] = useState('')
  const [session, setSession] = useState<LanSyncSessionInfo | null>(null)
  const [qrUri, setQrUri] = useState('')
  const [payloadSize, setPayloadSize] = useState<number | null>(null)
  const [remainingSec, setRemainingSec] = useState(0)
  const [busy, setBusy] = useState(false)
  const [statusError, setStatusError] = useState<string | null>(null)

  const [manualUri, setManualUri] = useState('')
  const [parsedUri, setParsedUri] = useState<ParsedLanSyncQrUri | null>(null)
  const unsubPushRef = useRef<(() => void) | null>(null)
  const unsubStoppedRef = useRef<(() => void) | null>(null)
  const stoppingLocallyRef = useRef(false)

  const clearServerUi = useCallback(() => {
    unsubPushRef.current?.()
    unsubPushRef.current = null
    unsubStoppedRef.current?.()
    unsubStoppedRef.current = null
    setSession(null)
    setQrUri('')
    setPayloadSize(null)
    setRemainingSec(0)
  }, [])

  const stopHostServer = useCallback(async () => {
    stoppingLocallyRef.current = true
    clearServerUi()
    if (lan?.isServerSupported) {
      await lan.stopServer().catch(() => undefined)
    }
    stoppingLocallyRef.current = false
  }, [lan, clearServerUi])

  const handleClose = useCallback(() => {
    void stopHostServer()
    onClose()
  }, [onClose, stopHostServer])

  useEffect(() => {
    if (!open) {
      void stopHostServer()
      setStatusError(null)
      setParsedUri(null)
      setManualUri('')
    } else {
      setRoleTab(canHost ? 'host' : 'client')
    }
  }, [open, canHost, stopHostServer])

  useEffect(() => () => {
    unsubPushRef.current?.()
    unsubPushRef.current = null
    unsubStoppedRef.current?.()
    unsubStoppedRef.current = null
    if (lan?.isServerSupported) {
      void lan.stopServer().catch(() => undefined)
    }
  }, [lan])

  // 5-minute countdown for active LAN server
  useEffect(() => {
    if (!session) return
    const expiresAtMs = session.expiresAt
      ? new Date(session.expiresAt).getTime()
      : Date.now() + LAN_SYNC_MAX_IDLE_MS
    const tick = () => {
      const left = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000))
      setRemainingSec(left)
      if (left <= 0) {
        void stopHostServer()
        toast(tr(locale, '局域网临时服务已超时自动关闭', 'LAN transfer session timed out and closed'), 'info')
      }
    }
    tick()
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [session, stopHostServer, toast, locale])

  const handleParseUri = useCallback(
    (raw: string) => {
      setStatusError(null)
      try {
        const parsed = parseLanSyncQrUri(raw)
        setManualUri(raw.trim())
        setParsedUri(parsed)
        return true
      } catch (err) {
        if (err instanceof LanSyncProtocolError) {
          setStatusError(
            tr(
              locale,
              `无效或不安全的局域网地址（${err.code}）：仅允许局域网私有 IP 与有效一次性令牌。`,
              `Invalid or unsafe LAN URI (${err.code}): only private RFC1918 LAN hosts and valid one-time tokens are permitted.`
            )
          )
        } else {
          setStatusError(errorMessage(err))
        }
        return false
      }
    },
    [locale]
  )

  const {
    videoRef: scannerVideoRef,
    status: scannerStatus,
    start: startScanner,
    stop: stopScanner
  } = useCameraQrScanner({
    onDecode: (text) => {
      if (!text.trim().toLowerCase().startsWith('atlasseal-lan://')) return false
      const ok = handleParseUri(text)
      if (ok) {
        bridge.vibrate?.('medium')
        toast(tr(locale, '已识别局域网同步二维码', 'LAN transfer QR recognized'), 'success')
      }
      return ok
    }
  })

  useEffect(() => {
    if (!open || roleTab !== 'client') stopScanner()
  }, [open, roleTab, stopScanner])

  const handleStartHost = async () => {
    if (!lan?.isServerSupported || isDemoMode) return
    setStatusError(null)
    if (direction === 'pull' && privacyMode && password.trim().length === 0) {
      setStatusError(
        tr(
          locale,
          '隐私模式已开启：发送到手机必须先设置 AES-256-GCM 导出密码。',
          'Global Privacy Mode is active: an AES-256-GCM password is required before sending.'
        )
      )
      return
    }
    setBusy(true)
    try {
      await stopHostServer()
      let payloadBytes: Uint8Array | undefined
      if (direction === 'pull') {
        const media = mode === 'full' ? await collectLocalMedia() : {}
        payloadBytes = await exportSealpack(snapshot, media, {
          mode,
          password: password.trim() || undefined,
          sourcePlatform: bridge.platform,
          sourceDeviceName: bridge.deviceName
        })
        setPayloadSize(payloadBytes.byteLength)
      }

      if (direction === 'push' && lan.onIncomingPush) {
        unsubPushRef.current = lan.onIncomingPush((incomingBytes) => {
          void (async () => {
            await stopHostServer()
            onClose()
            await onReceivedSealpack(
              incomingBytes,
              tr(locale, '局域网手机推送', 'LAN Phone Push')
            )
          })()
        })
      }

      if (lan.onStopped) {
        unsubStoppedRef.current = lan.onStopped(() => {
          if (stoppingLocallyRef.current) return
          clearServerUi()
          toast(
            tr(
              locale,
              '局域网单次传输已完成，临时服务已自动关闭',
              'LAN transfer completed — temporary server closed automatically'
            ),
            'success'
          )
        })
      }

      const started = await lan.startServer({
        direction,
        payloadBytes,
        deviceName: bridge.deviceName
      })
      setSession(started.session)
      setQrUri(started.qrUri)
    } catch (err) {
      clearServerUi()
      setStatusError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const handleExecuteClient = async () => {
    if (!parsedUri || isDemoMode) return
    if (!lan) {
      setStatusError(
        tr(
          locale,
          '当前浏览器预览环境不支持直接访问局域网设备，请在 Android 客户端或 Windows 桌面端使用。',
          'Browser preview cannot directly connect to a local LAN transfer server. Use the Android app or Windows desktop app.'
        )
      )
      return
    }
    setStatusError(null)
    if (parsedUri.direction === 'push' && privacyMode && password.trim().length === 0) {
      setStatusError(
        tr(
          locale,
          '隐私模式已开启：推送同步包到电脑前必须设置 AES-256-GCM 导出密码。',
          'Global Privacy Mode is active: set an AES-256-GCM password before pushing your archive.'
        )
      )
      return
    }

    setBusy(true)
    try {
      if (parsedUri.direction === 'pull') {
        const bytes = await lan.pullFromUri(manualUri)
        onClose()
        await onReceivedSealpack(bytes, `${parsedUri.deviceName} (${parsedUri.host})`)
      } else {
        const media = mode === 'full' ? await collectLocalMedia() : {}
        const bytes = await exportSealpack(snapshot, media, {
          mode,
          password: password.trim() || undefined,
          sourcePlatform: bridge.platform,
          sourceDeviceName: bridge.deviceName
        })
        await lan.pushToUri(manualUri, bytes)
        toast(
          tr(
            locale,
            '已推送至电脑，请在电脑端确认覆盖弹窗！',
            'Archive pushed! Confirm the overwrite dialog on your desktop.'
          ),
          'success'
        )
        onClose()
      }
    } catch (err) {
      setStatusError(errorMessage(err))
    } finally {
      setBusy(false)
    }
  }

  const mins = Math.floor(remainingSec / 60)
  const secs = String(remainingSec % 60).padStart(2, '0')

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={tr(locale, '同局域网 Wi-Fi 扫码直传', 'Same-Wi-Fi LAN QR Direct Transfer')}
      subtitle={tr(
        locale,
        '零云端服务器，仅在当前私有局域网使用一次性 256-bit 随机令牌点对点传输',
        'Zero cloud servers — peer-to-peer transfer over your local Wi-Fi with a one-time 256-bit token'
      )}
      size="lg"
      closeLabel={tr(locale, '关闭', 'Close')}
      testId="lan-sync-modal"
    >
      <ThemeScope theme={theme} className="asf-stack">
        {isDemoMode ? (
          <div className="asf-alert asf-alert-warn" data-testid="lan-demo-blocked-banner">
            <ShieldAlert size={20} aria-hidden />
            <div className="asf-stack" style={{ gap: 8, flex: 1 }}>
              <strong>
                {tr(locale, '体验模式已暂停局域网直传', 'LAN Transfer Paused in Demo Mode')}
              </strong>
              <span className="asf-small">
                {tr(
                  locale,
                  '为防止体验数据与真实私密照片混淆，请先退出体验模式再进行跨端局域网同步。',
                  'Exit Demo Mode first so LAN transfers operate exclusively on your real archive and media.'
                )}
              </span>
              <div>
                <button
                  type="button"
                  className="asf-btn asf-btn-primary"
                  onClick={() => void toggleDemoMode()}
                >
                  {tr(locale, '退出体验模式', 'Exit Demo Mode')}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {!isDemoMode && canHost ? (
          <div className="asf-row" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'host'}
              aria-pressed={roleTab === 'host'}
              className="asf-chip"
              onClick={() => setRoleTab('host')}
            >
              <Radio size={16} aria-hidden />
              {tr(locale, '电脑开服生成二维码', 'Host on Desktop (QR)')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={roleTab === 'client'}
              aria-pressed={roleTab === 'client'}
              className="asf-chip"
              onClick={() => setRoleTab('client')}
            >
              <Wifi size={16} aria-hidden />
              {tr(locale, '连接另一台设备', 'Connect as Client')}
            </button>
          </div>
        ) : null}

        {statusError ? (
          <div className="asf-alert asf-alert-danger" role="alert">
            <ShieldAlert size={18} aria-hidden />
            <span className="asf-small">{statusError}</span>
          </div>
        ) : null}

        {!isDemoMode && roleTab === 'host' && canHost ? (
          <div className="asf-stack" style={{ gap: 14 }}>
            {!session ? (
              <>
                <div className="asf-row">
                  <button
                    type="button"
                    className="asf-chip"
                    aria-pressed={direction === 'pull'}
                    onClick={() => setDirection('pull')}
                  >
                    <Send size={16} aria-hidden />
                    {tr(locale, '发送到手机 (手机拉取)', 'Send to Phone (Pull)')}
                  </button>
                  <button
                    type="button"
                    className="asf-chip"
                    aria-pressed={direction === 'push'}
                    onClick={() => setDirection('push')}
                  >
                    <Download size={16} aria-hidden />
                    {tr(locale, '从手机接收 (手机推送)', 'Receive from Phone (Push)')}
                  </button>
                </div>

                {direction === 'pull' ? (
                  <div className="asf-stack" style={{ gap: 10 }}>
                    <div className="asf-row">
                      <button
                        type="button"
                        className="asf-chip"
                        aria-pressed={mode === 'full'}
                        onClick={() => setMode('full')}
                      >
                        {tr(locale, '完整包 (含随行照片)', 'Full (with photos)')}
                      </button>
                      <button
                        type="button"
                        className="asf-chip"
                        aria-pressed={mode === 'lite'}
                        onClick={() => setMode('lite')}
                      >
                        {tr(locale, '轻量包 (仅结构化数据)', 'Lite (metadata only)')}
                      </button>
                    </div>
                    <label className="asf-label">
                      <span>
                        {privacyMode
                          ? tr(locale, '导出加密密码（隐私模式必填）', 'Export Password (Required in Privacy Mode)')
                          : tr(locale, '可选 AES-256-GCM 传输加密密码', 'Optional AES-256-GCM Export Password')}
                      </span>
                      <input
                        type="password"
                        className="asf-input"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={tr(locale, '留空则明文校验传输；隐私模式须填密码', 'Leave empty for unencrypted; required in Privacy Mode')}
                      />
                    </label>
                  </div>
                ) : (
                  <div className="asf-alert asf-alert-info">
                    <Wifi size={18} aria-hidden />
                    <span className="asf-small">
                      {tr(
                        locale,
                        '启动后请用手机端扫描二维码推送 .sealpack；电脑收到后会自动弹出左右差异确认窗，绝不静默覆盖。',
                        'Start the server and scan the QR code from your phone. Incoming archives automatically open the side-by-side Overwrite Confirmation Modal.'
                      )}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  className="asf-btn asf-btn-primary"
                  onClick={() => void handleStartHost()}
                  disabled={busy || (direction === 'pull' && privacyMode && password.trim().length === 0)}
                  data-testid="lan-start-server-btn"
                >
                  <Radio size={18} aria-hidden />
                  {busy
                    ? tr(locale, '正在打包并启动临时局域网服务…', 'Preparing & starting LAN server…')
                    : tr(locale, '启动临时局域网服务并生成二维码', 'Start LAN Server & Show QR')}
                </button>
              </>
            ) : (
              <div className="asf-stack" style={{ alignItems: 'center', gap: 12 }}>
                <QrCanvas
                  text={qrUri}
                  size={280}
                  label={tr(locale, '局域网直传二维码', 'LAN transfer QR code')}
                />
                <div className="asf-row" style={{ justifyContent: 'center' }}>
                  <span className="asf-badge asf-badge-accent">
                    <Clock size={14} aria-hidden />
                    {tr(locale, `剩余 ${mins}:${secs}`, `${mins}:${secs} left`)}
                  </span>
                  <span className="asf-badge asf-badge-cyan">
                    {session.httpBaseUrl}
                  </span>
                  {payloadSize !== null ? (
                    <span className="asf-badge">{formatBytes(payloadSize)}</span>
                  ) : null}
                </div>
                <p className="asf-small asf-muted" style={{ textAlign: 'center', margin: 0 }}>
                  {session.direction === 'pull'
                    ? tr(
                        locale,
                        '请确保手机与电脑连在同一 Wi-Fi，用手机端「同步中心 → 局域网直传」扫描此二维码拉取覆盖。',
                        'Ensure phone and desktop are on the same Wi-Fi, then scan this QR from Sync Center → LAN Transfer on your phone.'
                      )
                    : tr(
                        locale,
                        '正在等待手机扫码推送… 收到同步包后将自动打开差异覆盖确认窗。',
                        'Waiting for phone to push a .sealpack… The Overwrite Confirmation Modal opens automatically on receipt.'
                      )}
                </p>
                <button
                  type="button"
                  className="asf-btn asf-btn-danger"
                  onClick={() => void stopHostServer()}
                >
                  <Square size={16} aria-hidden />
                  {tr(locale, '停止局域网服务', 'Stop LAN Server')}
                </button>
              </div>
            )}
          </div>
        ) : !isDemoMode ? (
          <div className="asf-stack" style={{ gap: 12 }}>
            {isCameraScanSupported() ? (
              <div className="asf-stack">
                {scannerStatus === 'scanning' || scannerStatus === 'starting' ? (
                  <div className="asf-scan-frame">
                    <video ref={scannerVideoRef} className="asf-video" playsInline muted />
                  </div>
                ) : null}
                <div className="asf-row">
                  {scannerStatus === 'scanning' ? (
                    <button type="button" className="asf-btn" onClick={stopScanner}>
                      <CameraOff size={18} aria-hidden />
                      {tr(locale, '关闭摄像头', 'Stop Camera')}
                    </button>
                  ) : (
                    <button type="button" className="asf-btn asf-btn-primary" onClick={() => void startScanner()}>
                      <Camera size={18} aria-hidden />
                      {tr(locale, '扫码连接电脑端', 'Scan Desktop QR')}
                    </button>
                  )}
                  {scannerStatus === 'denied' ? (
                    <span className="asf-small asf-muted">
                      {tr(locale, '未授予摄像头权限，可在下方粘贴局域网口令链接。', 'Camera permission denied; paste the LAN URI below.')}
                    </span>
                  ) : null}
                </div>
              </div>
            ) : null}

            <label className="asf-label">
              <span>{tr(locale, '或手动输入 atlasseal-lan:// 链接', 'Or paste atlasseal-lan:// URI')}</span>
              <div className="asf-row">
                <input
                  type="text"
                  className="asf-input"
                  style={{ flex: 1 }}
                  value={manualUri}
                  onChange={(e) => setManualUri(e.target.value)}
                  placeholder="atlasseal-lan://192.168.1.10:49152?token=...&dir=pull"
                  data-testid="lan-uri-input"
                />
                <button
                  type="button"
                  className="asf-btn"
                  onClick={() => handleParseUri(manualUri)}
                >
                  {tr(locale, '解析', 'Parse')}
                </button>
              </div>
            </label>

            {parsedUri ? (
              <div className="asf-card asf-stack" style={{ gap: 10 }}>
                <div className="asf-row-between">
                  <strong>{parsedUri.deviceName}</strong>
                  <span className="asf-badge asf-badge-cyan">
                    {parsedUri.host}:{parsedUri.port}
                  </span>
                </div>
                <p className="asf-small asf-muted" style={{ margin: 0 }}>
                  {parsedUri.direction === 'pull'
                    ? tr(locale, '方向：从电脑拉取 .sealpack 并在本机打开覆盖确认窗', 'Direction: Pull .sealpack from desktop and review overwrite diff')
                    : tr(locale, '方向：打包本机档案并推送至电脑端', 'Direction: Export local archive and push to desktop')}
                </p>

                {parsedUri.direction === 'push' ? (
                  <div className="asf-stack" style={{ gap: 8 }}>
                    <div className="asf-row">
                      <button
                        type="button"
                        className="asf-chip"
                        aria-pressed={mode === 'full'}
                        onClick={() => setMode('full')}
                      >
                        {tr(locale, '完整包 (含图)', 'Full (with photos)')}
                      </button>
                      <button
                        type="button"
                        className="asf-chip"
                        aria-pressed={mode === 'lite'}
                        onClick={() => setMode('lite')}
                      >
                        {tr(locale, '轻量包', 'Lite')}
                      </button>
                    </div>
                    <label className="asf-label">
                      <span>
                        <Lock size={13} aria-hidden style={{ verticalAlign: '-2px', marginRight: 4 }} />
                        {privacyMode
                          ? tr(locale, '加密密码（隐私模式必填）', 'Encryption Password (Required)')
                          : tr(locale, '可选加密密码', 'Optional Encryption Password')}
                      </span>
                      <input
                        type="password"
                        className="asf-input"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </label>
                  </div>
                ) : null}

                <button
                  type="button"
                  className="asf-btn asf-btn-primary"
                  onClick={() => void handleExecuteClient()}
                  disabled={busy}
                  data-testid="lan-execute-btn"
                >
                  {parsedUri.direction === 'pull' ? <Download size={18} aria-hidden /> : <Upload size={18} aria-hidden />}
                  {busy
                    ? tr(locale, '传输中…', 'Transferring…')
                    : parsedUri.direction === 'pull'
                      ? tr(locale, '拉取同步包并核对差异', 'Pull Archive & Review Diff')
                      : tr(locale, '推送本机档案到电脑', 'Push Local Archive to Desktop')}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </ThemeScope>
    </Modal>
  )
}
