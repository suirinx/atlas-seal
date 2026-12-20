import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import jsQR from 'jsqr'

/**
 * Offline camera QR scanner hook.
 * - Opens the rear camera via `getUserMedia({ video: { facingMode: 'environment' } })`.
 * - Prefers the native `BarcodeDetector` when available, falling back to bundled `jsQR`.
 * - Never uploads frames anywhere; every decode happens locally on the device.
 */

export type CameraScannerStatus = 'idle' | 'starting' | 'scanning' | 'unsupported' | 'denied' | 'error'

interface DetectedBarcodeLike {
  rawValue: string
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcodeLike[]>
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike
}

function getBarcodeDetector(): BarcodeDetectorLike | null {
  const ctor = (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector
  if (!ctor) return null
  try {
    return new ctor({ formats: ['qr_code'] })
  } catch {
    return null
  }
}

export function isCameraScanSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function'
  )
}

export interface UseCameraQrScannerOptions {
  /** Called for every successfully decoded QR text. Return true to stop scanning. */
  onDecode: (text: string) => boolean | void
  /** Minimum interval between decode attempts (ms). */
  intervalMs?: number
}

export function useCameraQrScanner({ onDecode, intervalMs = 120 }: UseCameraQrScannerOptions) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const rafRef = useRef<number | null>(null)
  const lastTickRef = useRef(0)
  const busyRef = useRef(false)
  const detectorRef = useRef<BarcodeDetectorLike | null>(null)
  const onDecodeRef = useRef(onDecode)
  const [status, setStatus] = useState<CameraScannerStatus>('idle')
  const [engine, setEngine] = useState<'native' | 'jsqr' | null>(null)

  useEffect(() => {
    onDecodeRef.current = onDecode
  }, [onDecode])

  const stop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setStatus((prev) => (prev === 'scanning' || prev === 'starting' ? 'idle' : prev))
  }, [])

  const decodeWithJsQr = useCallback((video: HTMLVideoElement): string | null => {
    const w = video.videoWidth
    const h = video.videoHeight
    if (!w || !h) return null
    let canvas = canvasRef.current
    if (!canvas) {
      canvas = document.createElement('canvas')
      canvasRef.current = canvas
    }
    const scale = Math.min(1, 720 / Math.max(w, h))
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const result = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' })
    return result?.data ?? null
  }, [])

  const tick = useCallback(
    (now: number) => {
      rafRef.current = requestAnimationFrame(tick)
      const video = videoRef.current
      if (!video || video.readyState < 2 || busyRef.current) return
      if (now - lastTickRef.current < intervalMs) return
      lastTickRef.current = now
      busyRef.current = true

      const finish = (text: string | null) => {
        busyRef.current = false
        if (text) {
          const shouldStop = onDecodeRef.current(text)
          if (shouldStop) stop()
        }
      }

      const detector = detectorRef.current
      if (detector) {
        detector
          .detect(video)
          .then((codes) => finish(codes[0]?.rawValue ?? decodeWithJsQr(video)))
          .catch(() => {
            detectorRef.current = null
            setEngine('jsqr')
            finish(decodeWithJsQr(video))
          })
      } else {
        finish(decodeWithJsQr(video))
      }
    },
    [decodeWithJsQr, intervalMs, stop]
  )

  const start = useCallback(async () => {
    if (!isCameraScanSupported()) {
      setStatus('unsupported')
      return
    }
    setStatus('starting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false
      })
      streamRef.current = stream
      detectorRef.current = getBarcodeDetector()
      setEngine(detectorRef.current ? 'native' : 'jsqr')
      setStatus('scanning')
      rafRef.current = requestAnimationFrame(tick)
    } catch (err) {
      const name = (err as { name?: string })?.name
      setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'error')
    }
  }, [tick])

  // Attach the active MediaStream once <video> mounts (fixes conditional render race -> black preview)
  useEffect(() => {
    if (status !== 'starting' && status !== 'scanning') return
    const video = videoRef.current
    const stream = streamRef.current
    if (!video || !stream) return
    if (video.srcObject !== stream) {
      video.srcObject = stream
    }
    video.setAttribute('playsinline', 'true')
    video.muted = true
    void video.play().catch(() => undefined)
  }, [status])

  useEffect(() => () => stop(), [stop])

  return useMemo(
    () => ({ videoRef, status, engine, start, stop }),
    [status, engine, start, stop]
  )
}
