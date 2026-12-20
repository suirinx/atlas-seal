import { useEffect, useRef, useState } from 'react'
import { Navigation, Pause, Play, Radio, Square } from 'lucide-react'
import {
  computePathDistanceKm,
  generateEntityId,
  maskCoordinates,
  t,
  type GeoPoint,
  type PlaceVisit,
  type TrackSegment
} from '@atlas-seal/core'
import { useAtlas } from '../../context/AtlasContext'

type RecorderPhase = 'idle' | 'recording' | 'paused'

function formatDuration(seconds: number): string {
  const hrs = Math.floor(seconds / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60
  return [hrs, mins, secs].map((n) => String(n).padStart(2, '0')).join(':')
}

export function GpsRecorderBar() {
  const { locale, privacyMode, bridge, updateSnapshot, toast } = useAtlas()
  const [phase, setPhase] = useState<RecorderPhase>('idle')
  const [points, setPoints] = useState<GeoPoint[]>([])
  const [elapsedSec, setElapsedSec] = useState(0)
  const startedAtRef = useRef<string | null>(null)
  const pointsRef = useRef<GeoPoint[]>([])
  pointsRef.current = points

  useEffect(() => {
    if (phase !== 'recording') return
    const timer = setInterval(() => setElapsedSec((s) => s + 1), 1000)
    return () => clearInterval(timer)
  }, [phase])

  const distanceKm = computePathDistanceKm(points)
  const latestPoint = points.length > 0 ? points[points.length - 1] : null
  const gpsSupported = Boolean(bridge.gps?.isSupported)

  const handleStart = async () => {
    if (!bridge.gps?.isSupported) {
      toast(
        locale === 'zh-CN' ? '当前设备暂不支持 GPS 定位记录' : 'GPS recording unavailable on this device',
        'warning'
      )
      return
    }
    try {
      startedAtRef.current = new Date().toISOString()
      setPoints([])
      setElapsedSec(0)
      await bridge.gps.startSession((pt) => {
        setPoints((prev) => [
          ...prev,
          {
            lat: pt.lat,
            lng: pt.lng,
            altitudeM: pt.alt,
            timestamp: new Date(pt.ts).toISOString()
          }
        ])
      })
      setPhase('recording')
      bridge.vibrate?.('light')
      toast(t(locale, 'intake.gpsActive'), 'info')
    } catch (err) {
      toast(
        err instanceof Error
          ? err.message
          : locale === 'zh-CN'
            ? '无法启动定位服务，请检查定位权限'
            : 'Unable to start GPS session. Please check location permissions.',
        'danger'
      )
    }
  }

  const handlePause = async () => {
    await bridge.gps?.pauseSession()
    setPhase('paused')
  }

  const handleResume = async () => {
    await bridge.gps?.resumeSession()
    setPhase('recording')
  }

  const handleStopAndSave = async () => {
    await bridge.gps?.stopSession()
    const collected = pointsRef.current
    const startedAt = startedAtRef.current ?? new Date().toISOString()
    const endedAt = new Date().toISOString()

    setPhase('idle')
    setPoints([])
    setElapsedSec(0)
    startedAtRef.current = null

    if (collected.length === 0) {
      toast(
        locale === 'zh-CN' ? '已停止记录（未采集到有效轨迹点）' : 'Recording stopped (no GPS points captured)',
        'info'
      )
      return
    }

    const { nearestCityAndCountry } = await import('@atlas-seal/core/intake')
    const firstLookup = nearestCityAndCountry(collected[0].lat, collected[0].lng)
    const lastLookup = nearestCityAndCountry(
      collected[collected.length - 1].lat,
      collected[collected.length - 1].lng
    )
    const dist = computePathDistanceKm(collected)

    const track: TrackSegment = {
      id: generateEntityId('track'),
      name:
        locale === 'zh-CN'
          ? `行程轨迹 · ${firstLookup.cityName}`
          : `Trip Track · ${firstLookup.cityName}`,
      startedAt,
      endedAt,
      source: 'gps_session',
      points: collected,
      distanceKm: dist,
      countryCodes: Array.from(new Set([firstLookup.countryCode, lastLookup.countryCode])),
      cityIds: Array.from(
        new Set([firstLookup.cityId, lastLookup.cityId].filter((x): x is string => Boolean(x)))
      )
    }

    const visit: PlaceVisit = {
      id: generateEntityId('visit'),
      countryCode: lastLookup.countryCode,
      provinceCode: lastLookup.provinceCode,
      cityId: lastLookup.cityId,
      cityName: lastLookup.cityName,
      lat: collected[collected.length - 1].lat,
      lng: collected[collected.length - 1].lng,
      altitudeM: collected[collected.length - 1].altitudeM,
      arrivedAt: startedAt,
      departedAt: endedAt,
      source: 'gps_session',
      photoIds: []
    }

    const ok = await updateSnapshot((prev) => ({
      ...prev,
      tracks: [track, ...prev.tracks],
      visits: [visit, ...prev.visits]
    }))

    if (ok) {
      bridge.vibrate?.('medium')
      toast(
        locale === 'zh-CN'
          ? `已保存轨迹（${collected.length} 点 · ${dist.toFixed(1)} km）`
          : `Saved track (${collected.length} pts · ${dist.toFixed(1)} km)`,
        'success'
      )
    }
  }

  return (
    <div
      className="as-card as-row-wrap"
      style={{
        padding: '12px 16px',
        justifyContent: 'space-between',
        gap: 12,
        borderColor: phase === 'recording' ? 'var(--as-gold)' : 'var(--as-border)'
      }}
      data-testid="gps-recorder-bar"
    >
      <div className="as-row" style={{ gap: 10, flex: '1 1 240px' }}>
        <span
          className={phase === 'recording' ? 'as-anim-pulse' : undefined}
          style={{
            width: 36,
            height: 36,
            borderRadius: 999,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: phase === 'recording' ? 'var(--as-gold-soft)' : 'var(--as-elevated)',
            color: phase === 'recording' ? 'var(--as-gold-ink)' : 'var(--as-ink-2)',
            flexShrink: 0
          }}
        >
          {phase === 'recording' ? (
            <Radio size={18} aria-hidden="true" />
          ) : (
            <Navigation size={17} aria-hidden="true" />
          )}
        </span>

        <div className="as-stack" style={{ gap: 2 }}>
          <strong style={{ fontSize: '0.9rem' }}>
            {phase === 'idle'
              ? locale === 'zh-CN'
                ? '按需单次行程记录（绝不后台常驻定位）'
                : 'On-Demand Single-Trip GPS Recorder (Zero Background Tracking)'
              : t(locale, 'intake.gpsActive')}
          </strong>
          <span className="as-muted as-tnum" style={{ fontSize: '0.78rem' }}>
            {phase === 'idle'
              ? locale === 'zh-CN'
                ? '点击开始后仅在本次行程期间采集轨迹，暂停或结束即刻彻底停止定位服务。'
                : 'Records only while active. Pausing or stopping destroys the location service immediately.'
              : `${formatDuration(elapsedSec)} · ${points.length} pts · ${distanceKm.toFixed(2)} km${
                  latestPoint ? ` · ${maskCoordinates(latestPoint.lat, latestPoint.lng, privacyMode)}` : ''
                }`}
          </span>
        </div>
      </div>

      <div className="as-row-wrap" style={{ gap: 8 }}>
        {phase === 'idle' ? (
          <button
            type="button"
            className="as-btn as-btn-sm"
            disabled={!gpsSupported}
            onClick={() => void handleStart()}
            data-testid="gps-start-btn"
          >
            <Play size={14} aria-hidden="true" />
            <span>{t(locale, 'intake.gpsStart')}</span>
          </button>
        ) : (
          <>
            {phase === 'recording' ? (
              <button type="button" className="as-btn as-btn-sm" onClick={() => void handlePause()}>
                <Pause size={14} aria-hidden="true" />
                <span>{locale === 'zh-CN' ? '暂停' : 'Pause'}</span>
              </button>
            ) : (
              <button type="button" className="as-btn as-btn-sm" onClick={() => void handleResume()}>
                <Play size={14} aria-hidden="true" />
                <span>{locale === 'zh-CN' ? '继续' : 'Resume'}</span>
              </button>
            )}
            <button
              type="button"
              className="as-btn as-btn-primary as-btn-sm"
              onClick={() => void handleStopAndSave()}
              data-testid="gps-stop-btn"
            >
              <Square size={14} aria-hidden="true" />
              <span>{t(locale, 'intake.gpsStop')}</span>
            </button>
          </>
        )}
      </div>
    </div>
  )
}
