import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, CheckCircle2, ClipboardPaste, RotateCcw, ShieldAlert } from 'lucide-react'
import type { ParallelFootprintCard } from '@atlas-seal/core'
import {
  PFCARD_QR_PREFIX,
  PFCARD_TEXT_PREFIX,
  QrFrameAssembler,
  decodePfCardFromText,
  type QrFrameAssemblerState
} from '@atlas-seal/sync'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'
import { ProgressBar, ThemeScope, errorMessage, tr } from '../sync/kit'
import { isCameraScanSupported, useCameraQrScanner } from './useCameraQrScanner'

export interface QrChunkScannerModalProps {
  open: boolean
  onClose: () => void
  onCardAssembled: (card: ParallelFootprintCard) => void
}

export function QrChunkScannerModal({ open, onClose, onCardAssembled }: QrChunkScannerModalProps) {
  const { locale, theme, bridge } = useAtlas()
  const assemblerRef = useRef(new QrFrameAssembler())
  const completedRef = useRef(false)

  const [state, setState] = useState<QrFrameAssemblerState>(() => assemblerRef.current.getState())
  const [pasteText, setPasteText] = useState('')
  const [lastNote, setLastNote] = useState<string | null>(null)
  const [pasteError, setPasteError] = useState<string | null>(null)

  const finishCard = useCallback(
    (card: ParallelFootprintCard) => {
      if (completedRef.current) return
      completedRef.current = true
      bridge.vibrate?.('heavy')
      onCardAssembled(card)
      onClose()
    },
    [bridge, onCardAssembled, onClose]
  )

  const ingestString = useCallback(
    (raw: string): boolean => {
      const trimmed = raw.trim()
      if (!trimmed) return false
      if (trimmed.startsWith(PFCARD_TEXT_PREFIX)) {
        try {
          const card = decodePfCardFromText(trimmed)
          finishCard(card)
          return true
        } catch (err) {
          setPasteError(errorMessage(err))
          return false
        }
      }
      const res = assemblerRef.current.ingest(trimmed)
      setState(res)
      if (res.status === 'accepted') {
        bridge.vibrate?.('light')
        setLastNote(
          tr(
            locale,
            `已接收 ${res.receivedCount} / ${res.totalCount} 分片`,
            `Received ${res.receivedCount} / ${res.totalCount} chunks`
          )
        )
        setPasteError(null)
      } else if (res.status === 'corrupt') {
        setLastNote(tr(locale, '检测到分片校验异常，已自动忽略该帧', 'Corrupt frame CRC rejected — keep scanning'))
      }
      if (res.complete && res.card) {
        finishCard(res.card)
        return true
      }
      return false
    },
    [bridge, finishCard, locale]
  )

  const {
    videoRef: scannerVideoRef,
    status: scannerStatus,
    engine: scannerEngine,
    start: startScanner,
    stop: stopScanner
  } = useCameraQrScanner({
    onDecode: (text) => ingestString(text)
  })

  const resetSession = useCallback(() => {
    assemblerRef.current.reset()
    completedRef.current = false
    setState(assemblerRef.current.getState())
    setLastNote(null)
    setPasteError(null)
  }, [])

  useEffect(() => {
    if (open) {
      resetSession()
      setPasteText('')
    }
  }, [open, resetSession])

  useEffect(() => {
    if (!open) {
      stopScanner()
    }
  }, [open, stopScanner])

  const handlePasteSubmit = () => {
    setPasteError(null)
    const raw = pasteText.trim()
    if (!raw) return
    if (raw.startsWith(PFCARD_TEXT_PREFIX)) {
      ingestString(raw)
      return
    }
    const lines = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    let acceptedAny = false
    for (const line of lines) {
      if (line.startsWith(`${PFCARD_QR_PREFIX}|`)) {
        const prevCount = assemblerRef.current.getState().receivedCount
        const done = ingestString(line)
        if (done) return
        if (assemblerRef.current.getState().receivedCount > prevCount) acceptedAny = true
      }
    }
    if (!acceptedAny && !assemblerRef.current.getState().complete) {
      setPasteError(
        tr(
          locale,
          '未能识别有效的 ASEAL-PF1: 口令或 PF1|... 二维码分片，请检查粘贴内容。',
          'Could not parse a valid ASEAL-PF1: token or PF1|... QR chunk frame.'
        )
      )
    } else {
      setPasteText('')
    }
  }

  const cameraSupported = isCameraScanSupported()

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(locale, '扫描或粘贴好友平行足迹卡', 'Scan or Paste Friend Parallel Card')}
      subtitle={tr(
        locale,
        '对准好友屏幕上的动态二维码自动重组分片，完成后自动导入；桌面端可直接粘贴分片或口令',
        'Point at your friend’s animated QR code to assemble all chunks automatically, or paste frames/tokens below'
      )}
      size="md"
      closeLabel={tr(locale, '关闭', 'Close')}
      testId="qr-scanner-modal"
    >
      <ThemeScope theme={theme} className="asf-stack">
        {cameraSupported ? (
          <div className="asf-stack">
            {scannerStatus === 'scanning' || scannerStatus === 'starting' ? (
              <div className="asf-scan-frame">
                <video ref={scannerVideoRef} className="asf-video" playsInline muted />
              </div>
            ) : null}
            <div className="asf-row-between">
              <div className="asf-row">
                {scannerStatus === 'scanning' ? (
                  <button type="button" className="asf-btn" onClick={stopScanner}>
                    <CameraOff size={18} aria-hidden />
                    {tr(locale, '暂停摄像头', 'Stop Camera')}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="asf-btn asf-btn-primary"
                    onClick={() => void startScanner()}
                    data-testid="qr-start-camera-btn"
                  >
                    <Camera size={18} aria-hidden />
                    {tr(locale, '开启摄像头扫码', 'Start Camera Scanner')}
                  </button>
                )}
                {state.totalCount > 0 ? (
                  <button type="button" className="asf-icon-btn" onClick={resetSession} aria-label={tr(locale, '重置分片进度', 'Reset progress')}>
                    <RotateCcw size={18} aria-hidden />
                  </button>
                ) : null}
              </div>
              {scannerEngine ? (
                <span className="asf-badge">
                  {scannerEngine === 'native' ? 'BarcodeDetector' : 'jsQR (offline)'}
                </span>
              ) : null}
            </div>
            {scannerStatus === 'denied' || scannerStatus === 'error' ? (
              <div className="asf-alert asf-alert-warn">
                <ShieldAlert size={18} aria-hidden />
                <span className="asf-small">
                  {tr(
                    locale,
                    '摄像头不可用或未授权，请在下方直接粘贴 ASEAL-PF1: 口令或二维码分片文本。',
                    'Camera unavailable or permission denied. Paste an ASEAL-PF1: token or QR frame text below.'
                  )}
                </span>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="asf-alert asf-alert-info">
            <ClipboardPaste size={18} aria-hidden />
            <span className="asf-small">
              {tr(
                locale,
                '当前设备未检测到可用摄像头，可直接粘贴 ASEAL-PF1: 压缩口令或 PF1|... 分片。',
                'No camera detected on this device — paste an ASEAL-PF1: token or PF1|... frames below.'
              )}
            </span>
          </div>
        )}

        {/* Visual Chunk Completion Matrix */}
        {state.totalCount > 0 ? (
          <div className="asf-card asf-stack" style={{ gap: 10 }} data-testid="qr-chunk-matrix">
            <div className="asf-row-between">
              <strong className="asf-small">
                {tr(locale, '分片重组矩阵', 'Chunk Assembly Matrix')}
                {state.sessionId ? ` (#${state.sessionId})` : ''}
              </strong>
              <span className="asf-badge asf-badge-accent">
                {state.receivedCount} / {state.totalCount} ({state.percent}%)
              </span>
            </div>
            <ProgressBar percent={state.percent} label={tr(locale, '分片接收进度', 'Chunk receive progress')} />
            <div className="asf-qr-grid" aria-label={tr(locale, '已接收分片格阵', 'Received chunk grid')}>
              {state.receivedMask.map((received, idx) => (
                <span
                  key={idx}
                  className="asf-qr-cell"
                  data-on={received ? 'true' : 'false'}
                  title={`${idx + 1}/${state.totalCount}`}
                >
                  {idx + 1}
                </span>
              ))}
            </div>
          </div>
        ) : null}

        {lastNote ? (
          <div className="asf-row asf-small asf-muted">
            <CheckCircle2 size={16} aria-hidden />
            <span>{lastNote}</span>
          </div>
        ) : null}

        <hr className="asf-divider" />

        {/* Desktop / Offline Fallback Paste Box */}
        <label className="asf-label">
          <span>
            {tr(
              locale,
              '粘贴 .pfcard 压缩口令（ASEAL-PF1:...）或 QR 分片帧（PF1|...）',
              'Paste .pfcard token (ASEAL-PF1:...) or QR chunk frame(s) (PF1|...)'
            )}
          </span>
          <textarea
            className="asf-textarea"
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder="ASEAL-PF1:...  /  PF1|..."
            data-testid="qr-paste-input"
          />
        </label>

        {pasteError ? (
          <div className="asf-alert asf-alert-danger" role="alert">
            <ShieldAlert size={18} aria-hidden />
            <span className="asf-small">{pasteError}</span>
          </div>
        ) : null}

        <button
          type="button"
          className="asf-btn asf-btn-primary"
          onClick={handlePasteSubmit}
          disabled={pasteText.trim().length === 0}
          data-testid="qr-paste-submit-btn"
        >
          <ClipboardPaste size={18} aria-hidden />
          {tr(locale, '解析并导入好友足迹', 'Parse & Import Friend')}
        </button>
      </ThemeScope>
    </Modal>
  )
}
