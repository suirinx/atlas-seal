import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play, ShieldCheck } from 'lucide-react'
import { buildParallelFootprintCard } from '@atlas-seal/core'
import { encodePfCardToQrFrames } from '@atlas-seal/sync'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'
import { ProgressBar, QrCanvas, ThemeScope, tr } from '../sync/kit'

export type ParallelRangeKey = '90d' | '1y' | 'all'

export interface QrChunkPlayerModalProps {
  open: boolean
  onClose: () => void
  alias: string
  rangeKey: ParallelRangeKey
  onRangeChange: (next: ParallelRangeKey) => void
}

const RANGE_TO_DAYS: Record<ParallelRangeKey, number | null> = {
  '90d': 90,
  '1y': 365,
  all: null
}

export function QrChunkPlayerModal({
  open,
  onClose,
  alias,
  rangeKey,
  onRangeChange
}: QrChunkPlayerModalProps) {
  const { snapshot, locale, theme } = useAtlas()
  const [fps, setFps] = useState<2 | 4 | 6>(4)
  const [playing, setPlaying] = useState(true)
  const [frameIdx, setFrameIdx] = useState(0)

  const { card, frames, error } = useMemo(() => {
    try {
      const built = buildParallelFootprintCard(snapshot, {
        alias,
        rangeDays: RANGE_TO_DAYS[rangeKey]
      })
      const encoded = encodePfCardToQrFrames(built, 200)
      return { card: built, frames: encoded, error: null as string | null }
    } catch (err) {
      return {
        card: null,
        frames: [] as string[],
        error: err instanceof Error ? err.message : String(err)
      }
    }
  }, [snapshot, alias, rangeKey])

  useEffect(() => {
    setFrameIdx(0)
    if (open) setPlaying(true)
  }, [open, rangeKey, frames.length])

  useEffect(() => {
    if (!open || !playing || frames.length <= 1) return
    const timer = setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % frames.length)
    }, Math.round(1000 / fps))
    return () => clearInterval(timer)
  }, [open, playing, fps, frames.length])

  const safeIdx = frames.length > 0 ? frameIdx % frames.length : 0
  const activeFrame = frames[safeIdx] ?? ''
  const total = frames.length

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tr(locale, '面对面动态二维码播放', 'Face-to-Face Animated QR Player')}
      subtitle={tr(
        locale,
        '好友使用「扫码接收」对准屏幕，无需网络即可分片重组你的脱敏平行足迹卡',
        'Ask your friend to scan this screen with Receive QR — completely offline multi-part transfer'
      )}
      size="md"
      closeLabel={tr(locale, '关闭', 'Close')}
      testId="qr-player-modal"
    >
      <ThemeScope theme={theme} className="asf-stack" >
        <div className="asf-row-between">
          <div className="asf-row" role="group" aria-label={tr(locale, '时间范围', 'Time Range')}>
            {(['90d', '1y', 'all'] as const).map((k) => (
              <button
                key={k}
                type="button"
                className="asf-chip"
                aria-pressed={rangeKey === k}
                onClick={() => onRangeChange(k)}
              >
                {k === '90d'
                  ? tr(locale, '近 90 天', '90d')
                  : k === '1y'
                    ? tr(locale, '近 1 年', '1y')
                    : tr(locale, '全部', 'All')}
              </button>
            ))}
          </div>
          <div className="asf-row" role="group" aria-label={tr(locale, '播放帧率', 'Playback Speed')}>
            {([2, 4, 6] as const).map((rate) => (
              <button
                key={rate}
                type="button"
                className="asf-chip"
                aria-pressed={fps === rate}
                onClick={() => setFps(rate)}
              >
                {rate} fps
              </button>
            ))}
          </div>
        </div>

        {error ? (
          <div className="asf-alert asf-alert-danger" role="alert">
            <span className="asf-small">{error}</span>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'center', padding: '4px 0' }}>
              <QrCanvas
                text={activeFrame}
                size={300}
                label={tr(locale, `动态二维码第 ${safeIdx + 1}/${total} 帧`, `Animated QR frame ${safeIdx + 1} of ${total}`)}
              />
            </div>

            <div className="asf-stack" style={{ gap: 6 }}>
              <div className="asf-row-between">
                <span className="asf-badge asf-badge-accent" data-testid="qr-player-counter">
                  {safeIdx + 1} / {total}
                </span>
                <span className="asf-small asf-muted">
                  {card
                    ? tr(
                        locale,
                        `${card.privacyAudit.dailyCellCount} 日网格 · ${card.privacyAudit.hourlyCellCount} 时网格`,
                        `${card.privacyAudit.dailyCellCount} daily cells · ${card.privacyAudit.hourlyCellCount} hourly cells`
                      )
                    : ''}
                </span>
              </div>
              <ProgressBar
                percent={total > 0 ? ((safeIdx + 1) / total) * 100 : 0}
                label={tr(locale, '当前帧进度', 'Frame progress')}
              />
            </div>

            <div className="asf-row" style={{ justifyContent: 'center' }}>
              <button
                type="button"
                className="asf-icon-btn"
                onClick={() => {
                  setPlaying(false)
                  setFrameIdx((prev) => (prev - 1 + total) % Math.max(1, total))
                }}
                disabled={total <= 1}
                aria-label={tr(locale, '上一帧', 'Previous frame')}
              >
                <ChevronLeft size={20} aria-hidden />
              </button>
              <button
                type="button"
                className="asf-btn asf-btn-primary"
                onClick={() => setPlaying((v) => !v)}
                disabled={total <= 1}
                data-testid="qr-player-toggle"
              >
                {playing ? <Pause size={18} aria-hidden /> : <Play size={18} aria-hidden />}
                {playing ? tr(locale, '暂停轮播', 'Pause') : tr(locale, '继续轮播', 'Play')}
              </button>
              <button
                type="button"
                className="asf-icon-btn"
                onClick={() => {
                  setPlaying(false)
                  setFrameIdx((prev) => (prev + 1) % Math.max(1, total))
                }}
                disabled={total <= 1}
                aria-label={tr(locale, '下一帧', 'Next frame')}
              >
                <ChevronRight size={20} aria-hidden />
              </button>
            </div>

            <div className="asf-alert asf-alert-info">
              <ShieldCheck size={18} aria-hidden />
              <span className="asf-small">
                {tr(
                  locale,
                  `已剔除隐私区 2km 内 ${card?.privacyAudit.excludedPrivacyZonePoints ?? 0} 个点位 · 0 精确坐标 · 0 地名 · 0 照片`,
                  `Excluded ${card?.privacyAudit.excludedPrivacyZonePoints ?? 0} privacy-zone points (2.0 km) · 0 exact coordinates · 0 place names · 0 photos`
                )}
              </span>
            </div>
          </>
        )}
      </ThemeScope>
    </Modal>
  )
}
