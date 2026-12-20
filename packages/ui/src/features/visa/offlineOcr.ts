import { parseAndValidateMrz, type MrzParseResult } from '@atlas-seal/core'
import { toArrayBufferBytes } from '../../platform/PlatformBridge'

/**
 * Minimal structural slice of the PlatformBridge used by the offline OCR helper.
 * All OCR assets are bundled locally under `ocr/` — ZERO CDN / remote URLs.
 */
export interface OcrAssetBridge {
  resolveAssetUrl(relPath: string): string
  /** Optional: desktop reads bundled bytes via IPC instead of fetch. */
  readAssetBytes?(relPath: string): Promise<Uint8Array>
  /** Optional: Electron Desktop main-process offline OCR (keeps renderer `connect-src 'none'` strict). */
  ocrRecognizeMrz?(imageBytes: Uint8Array): Promise<string>
}

export interface OfflineOcrProgress {
  stage: 'engine' | 'recognize'
  /** 0..100 */
  percent: number
}

export type OfflineOcrErrorCode = 'timeout' | 'engine' | 'no_mrz'

export interface OfflineMrzOcrResult {
  rawText: string
  mrzText: string
  parsed: MrzParseResult | null
  errorCode?: OfflineOcrErrorCode
  errorDetail?: string
}

export const OCR_TIMEOUT_MS = 25_000

const MRZ_WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<'

class OcrTimeoutError extends Error {
  constructor() {
    super('OCR_TIMEOUT')
    this.name = 'OcrTimeoutError'
  }
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  const safeMs = Math.max(1000, timeoutMs)
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new OcrTimeoutError())
    }, safeMs)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err) => {
        clearTimeout(timer)
        reject(err)
      }
    )
  })
}

const GZIP_CORE_ASSET_PATH = 'ocr/tesseract-core-lstm.wasm.js.gz'
const RAW_CORE_ASSET_PATH = 'ocr/tesseract-core-lstm.wasm.js'
const CORE_BLOB_JS_HINT = '#tesseract-core-lstm.wasm.js'

function isGzipBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
}

async function gunzipBytes(compressed: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  if (typeof DecompressionStream === 'function') {
    const ds = new DecompressionStream('gzip')
    const stream = new Blob([toArrayBufferBytes(compressed)]).stream().pipeThrough(ds)
    const ab = await new Response(stream).arrayBuffer()
    return new Uint8Array(ab)
  }
  const { gunzipSync } = await import('fflate')
  return toArrayBufferBytes(gunzipSync(compressed))
}

function createCoreBlobUrl(jsBytes: Uint8Array<ArrayBuffer>): { corePath: string; revoke: () => void } {
  const blob = new Blob([jsBytes], { type: 'text/javascript' })
  const blobUrl = URL.createObjectURL(blob)
  let revoked = false
  return {
    // Fragment ends in `.js` so tesseract.js `getCore` treats the blob URL as a direct JS core file.
    corePath: `${blobUrl}${CORE_BLOB_JS_HINT}`,
    revoke: () => {
      if (revoked) return
      revoked = true
      try {
        URL.revokeObjectURL(blobUrl)
      } catch {
        /* ignore cleanup errors */
      }
    }
  }
}

async function resolveLocalCorePath(
  bridge: OcrAssetBridge
): Promise<{ corePath: string; revoke: () => void }> {
  const gzUrl = bridge.resolveAssetUrl(GZIP_CORE_ASSET_PATH)

  if (typeof fetch === 'function') {
    try {
      const res = await fetch(gzUrl)
      if (res.ok) {
        const raw = new Uint8Array(await res.arrayBuffer())
        const jsBytes = isGzipBytes(raw) ? await gunzipBytes(raw) : toArrayBufferBytes(raw)
        return createCoreBlobUrl(jsBytes)
      }
      if (res.status === 404) {
        // Fallback ONLY when a custom test harness serves uncompressed `.wasm.js`
        return { corePath: bridge.resolveAssetUrl(RAW_CORE_ASSET_PATH), revoke: () => {} }
      }
    } catch {
      // Fall through to optional bridge.readAssetBytes or raw fallback
    }
  }

  if (typeof bridge.readAssetBytes === 'function') {
    try {
      const raw = await bridge.readAssetBytes(GZIP_CORE_ASSET_PATH)
      const jsBytes = isGzipBytes(raw) ? await gunzipBytes(raw) : toArrayBufferBytes(raw)
      return createCoreBlobUrl(jsBytes)
    } catch {
      // Fall through to raw fallback
    }
  }

  return { corePath: bridge.resolveAssetUrl(RAW_CORE_ASSET_PATH), revoke: () => {} }
}

/** Local-only tesseract.js worker options (never points to any CDN). */
export function buildLocalOcrWorkerOptions(bridge: OcrAssetBridge, corePathOverride?: string) {
  return {
    workerPath: bridge.resolveAssetUrl('ocr/worker.min.js'),
    corePath: corePathOverride ?? bridge.resolveAssetUrl(GZIP_CORE_ASSET_PATH),
    langPath: bridge.resolveAssetUrl('ocr/'),
    gzip: true,
    workerBlobURL: false,
    cacheMethod: 'none'
  }
}

/** Normalizes an OCR line into strict MRZ alphabet (A-Z, 0-9, '<'). */
export function normalizeMrzLine(line: string): string {
  return line
    .toUpperCase()
    .replace(/[«‹＜]/g, '<')
    .replace(/[\s|]+/g, '')
    .replace(/[^A-Z0-9<]/g, '')
}

/**
 * Picks the two most MRZ-like consecutive lines from free OCR text.
 * Prefers lines >= 28 chars that contain filler '<' characters or match MRV line-2 patterns.
 */
export function extractMrzCandidate(rawText: string): string {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(normalizeMrzLine)
    .filter((line) => line.length >= 28)

  if (lines.length < 2) return lines.join('\n')

  let bestIndex = -1
  let bestScore = -Infinity
  for (let i = 0; i < lines.length - 1; i += 1) {
    const a = lines[i]
    const b = lines[i + 1]
    let score = 0
    if (a.startsWith('V')) score += 6
    if (/^[A-Z0-9<]{9}\d[A-Z<]{3}\d{6}\d[MFX<]\d{6}\d/.test(b)) score += 12
    score += Math.min(a.length, 44) / 4 + Math.min(b.length, 44) / 4
    score += (a.match(/</g)?.length ?? 0) > 3 ? 4 : 0
    score -= Math.abs(a.length - b.length) / 2
    score += i / 100 // MRZ usually sits at the bottom
    if (score > bestScore) {
      bestScore = score
      bestIndex = i
    }
  }
  return bestIndex >= 0 ? `${lines[bestIndex]}\n${lines[bestIndex + 1]}` : lines.slice(-2).join('\n')
}

async function loadBitmap(file: Blob): Promise<{
  width: number
  height: number
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
  release: () => void
}> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(file)
    return {
      width: bmp.width,
      height: bmp.height,
      draw: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h),
      release: () => bmp.close()
    }
  }
  const url = URL.createObjectURL(file)
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('IMAGE_DECODE_FAILED'))
    el.src = url
  })
  return {
    width: img.naturalWidth,
    height: img.naturalHeight,
    draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
    release: () => URL.revokeObjectURL(url)
  }
}

/**
 * Grayscale + contrast stretch + quiet white border + optional bottom crop so the MRZ band dominates OCR input.
 */
export async function preprocessForMrz(file: Blob, cropBottomRatio = 1): Promise<HTMLCanvasElement> {
  const source = await loadBitmap(file)
  try {
    const targetWidth = Math.min(1800, Math.max(1200, source.width))
    const scale = targetWidth / source.width
    const fullH = Math.max(1, Math.round(source.height * scale))
    const full = document.createElement('canvas')
    full.width = targetWidth
    full.height = fullH
    const fctx = full.getContext('2d', { willReadFrequently: true })
    if (!fctx) throw new Error('CANVAS_UNAVAILABLE')
    fctx.fillStyle = '#FFFFFF'
    fctx.fillRect(0, 0, targetWidth, fullH)
    source.draw(fctx, targetWidth, fullH)

    const cropH = Math.max(1, Math.round(fullH * cropBottomRatio))
    const pad = 24
    const out = document.createElement('canvas')
    out.width = targetWidth + pad * 2
    out.height = cropH + pad * 2
    const octx = out.getContext('2d', { willReadFrequently: true })
    if (!octx) throw new Error('CANVAS_UNAVAILABLE')
    octx.fillStyle = '#FFFFFF'
    octx.fillRect(0, 0, out.width, out.height)
    octx.drawImage(full, 0, fullH - cropH, targetWidth, cropH, pad, pad, targetWidth, cropH)

    const imageData = octx.getImageData(pad, pad, targetWidth, cropH)
    const px = imageData.data
    let min = 255
    let max = 0
    let sum = 0
    const count = px.length / 4
    for (let i = 0; i < px.length; i += 4) {
      const g = Math.round(px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114)
      px[i] = g
      sum += g
      if (g < min) min = g
      if (g > max) max = g
    }
    const invert = count > 0 && sum / count < 105
    const range = Math.max(1, max - min)
    for (let i = 0; i < px.length; i += 4) {
      let stretched = ((px[i] - min) * 255) / range
      if (invert) stretched = 255 - stretched
      const v = stretched > 165 ? 255 : stretched < 75 ? 0 : stretched
      px[i] = v
      px[i + 1] = v
      px[i + 2] = v
      px[i + 3] = 255
    }
    octx.putImageData(imageData, pad, pad)
    return out
  } finally {
    source.release()
  }
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), 'image/png')
  })
  if (!blob) throw new Error('CANVAS_ENCODE_FAILED')
  return new Uint8Array(await blob.arrayBuffer())
}

type TesseractWorker = {
  setParameters(params: Record<string, string>): Promise<unknown>
  recognize(image: HTMLCanvasElement): Promise<{ data: { text: string } }>
  terminate(): Promise<unknown>
}

interface ManagedLocalWorker {
  worker: TesseractWorker
  errorPromise: Promise<never>
  terminate: () => Promise<void>
}

/**
 * Spawns a local-only `tesseract.js@7` worker on Web / Android origins.
 * Strictly passes `'eng'` (string — NEVER `{ code, data }` objects which trigger a v7 bug)
 * and wires `errorHandler` + timeout race so initialization failures NEVER hang.
 */
async function createLocalWorker(
  bridge: OcrAssetBridge,
  timeoutMs: number,
  onProgress?: (p: OfflineOcrProgress) => void
): Promise<ManagedLocalWorker> {
  const mod = await import('tesseract.js')
  const api = ((mod as unknown as { default?: typeof mod }).default ?? mod) as typeof mod

  let rejectOnWorkerError: ((err: Error) => void) | null = null
  const errorPromise = new Promise<never>((_, reject) => {
    rejectOnWorkerError = reject
  })
  // Prevent unhandled rejection if worker error fires after caller already moved on
  errorPromise.catch(() => {})

  let abandoned = false

  const resolvedCore = await withTimeout(resolveLocalCorePath(bridge), Math.min(12_000, timeoutMs))

  const options = {
    ...buildLocalOcrWorkerOptions(bridge, resolvedCore.corePath),
    logger: (m: { status: string; progress: number }) => {
      if (abandoned || !onProgress) return
      const stage = m.status.includes('recogniz') ? 'recognize' : 'engine'
      onProgress({ stage, percent: Math.round((m.progress ?? 0) * 100) })
    },
    errorHandler: (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err ?? 'OCR_WORKER_ERROR')
      rejectOnWorkerError?.(new Error(msg))
    }
  }

  const workerPromise = api.createWorker(
    'eng',
    1 /* OEM.LSTM_ONLY */,
    options as never
  ) as unknown as Promise<TesseractWorker>

  // If caller times out or errorHandler rejects before createWorker settles, clean up any late worker
  const safeTerminateLate = () => {
    abandoned = true
    workerPromise
      .then((lateWorker) => lateWorker?.terminate?.().catch(() => {}))
      .catch(() => {})
      .finally(() => {
        resolvedCore.revoke()
      })
  }

  let worker: TesseractWorker
  try {
    worker = await withTimeout(Promise.race([workerPromise, errorPromise]), timeoutMs)
  } catch (err) {
    safeTerminateLate()
    throw err
  }

  try {
    await withTimeout(
      Promise.race([
        worker.setParameters({
          tessedit_char_whitelist: MRZ_WHITELIST,
          tessedit_pageseg_mode: '6',
          preserve_interword_spaces: '0'
        }),
        errorPromise
      ]),
      Math.min(8000, timeoutMs)
    )
  } catch (err) {
    await worker.terminate().catch(() => {})
    resolvedCore.revoke()
    throw err
  }

  return {
    worker,
    errorPromise,
    terminate: async () => {
      abandoned = true
      try {
        await worker.terminate()
      } catch {
        // ignore cleanup failures
      } finally {
        resolvedCore.revoke()
      }
    }
  }
}

async function recognizeViaDesktopBridge(
  file: Blob,
  ocrRecognizeMrz: (imageBytes: Uint8Array) => Promise<string>,
  onProgress?: (p: OfflineOcrProgress) => void
): Promise<OfflineMrzOcrResult> {
  const startedAt = Date.now()
  const remainingMs = () => OCR_TIMEOUT_MS - (Date.now() - startedAt)

  onProgress?.({ stage: 'engine', percent: 25 })
  let best: OfflineMrzOcrResult = { rawText: '', mrzText: '', parsed: null, errorCode: 'no_mrz' }

  const passes = [1, 0.42]
  for (let i = 0; i < passes.length; i += 1) {
    const rem = remainingMs()
    if (rem <= 500) {
      return { ...best, errorCode: 'timeout' }
    }

    let bytes: Uint8Array
    try {
      const canvas = await preprocessForMrz(file, passes[i])
      bytes = await canvasToPngBytes(canvas)
    } catch {
      if (i > 0) break
      bytes = new Uint8Array(await file.arrayBuffer())
    }

    onProgress?.({ stage: 'recognize', percent: i === 0 ? 55 : 85 })
    const rawText = await withTimeout(ocrRecognizeMrz(bytes), rem)
    const mrzText = extractMrzCandidate(rawText)
    const parsed = mrzText.split('\n').length >= 2 ? parseAndValidateMrz(mrzText) : null
    const candidate: OfflineMrzOcrResult = {
      rawText,
      mrzText,
      parsed,
      errorCode: parsed ? undefined : 'no_mrz'
    }
    if (parsed?.valid) {
      onProgress?.({ stage: 'recognize', percent: 100 })
      return candidate
    }
    if (!best.parsed || (parsed && parsed.errors.length < best.parsed.errors.length)) {
      best = candidate
    }
  }

  onProgress?.({ stage: 'recognize', percent: 100 })
  return best
}

/**
 * Runs fully offline MRZ OCR on a visa page photo and validates through ICAO 9303 parser.
 * - Electron Desktop: delegates to `bridge.ocrRecognizeMrz` (main-process local OCR under strict `connect-src 'none'`).
 * - Web & Android Capacitor: runs local `tesseract.js` (`langs = 'eng'`) with `errorHandler` + 25s timeout.
 * Never throws and never hangs: returns a structured result with optional `errorCode`.
 */
export async function recognizeMrzFromImage(
  file: Blob,
  bridge: OcrAssetBridge,
  onProgress?: (p: OfflineOcrProgress) => void
): Promise<OfflineMrzOcrResult> {
  if (typeof bridge.ocrRecognizeMrz === 'function') {
    try {
      return await recognizeViaDesktopBridge(file, bridge.ocrRecognizeMrz, onProgress)
    } catch (err) {
      if (err instanceof OcrTimeoutError) {
        return { rawText: '', mrzText: '', parsed: null, errorCode: 'timeout' }
      }
      return {
        rawText: '',
        mrzText: '',
        parsed: null,
        errorCode: 'engine',
        errorDetail: err instanceof Error ? err.message : String(err)
      }
    }
  }

  const startedAt = Date.now()
  const remainingMs = () => OCR_TIMEOUT_MS - (Date.now() - startedAt)
  let managed: ManagedLocalWorker | null = null

  try {
    onProgress?.({ stage: 'engine', percent: 0 })
    managed = await createLocalWorker(bridge, remainingMs(), onProgress)
    let best: OfflineMrzOcrResult = { rawText: '', mrzText: '', parsed: null, errorCode: 'no_mrz' }

    // Try full preprocessed image first (fast 1-pass hit on MRZ crops / synthetic PNGs),
    // then bottom 42% strip if full-page photo noise obscured the MRZ.
    for (const crop of [1, 0.42]) {
      const rem = remainingMs()
      if (rem <= 500) {
        return { ...best, errorCode: 'timeout' }
      }
      const canvas = await preprocessForMrz(file, crop)
      const { data } = await withTimeout(
        Promise.race([managed.worker.recognize(canvas), managed.errorPromise]),
        rem
      )
      const rawText = data.text ?? ''
      const mrzText = extractMrzCandidate(rawText)
      const parsed = mrzText.split('\n').length >= 2 ? parseAndValidateMrz(mrzText) : null
      const candidate: OfflineMrzOcrResult = {
        rawText,
        mrzText,
        parsed,
        errorCode: parsed ? undefined : 'no_mrz'
      }
      if (parsed?.valid) {
        onProgress?.({ stage: 'recognize', percent: 100 })
        return candidate
      }
      if (!best.parsed || (parsed && parsed.errors.length < best.parsed.errors.length)) {
        best = candidate
      }
    }
    return best
  } catch (err) {
    if (err instanceof OcrTimeoutError) {
      return { rawText: '', mrzText: '', parsed: null, errorCode: 'timeout' }
    }
    return {
      rawText: '',
      mrzText: '',
      parsed: null,
      errorCode: 'engine',
      errorDetail: err instanceof Error ? err.message : String(err)
    }
  } finally {
    if (managed) {
      await managed.terminate()
    }
  }
}
