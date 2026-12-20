import fs from 'node:fs'
import path from 'node:path'
import { Worker } from 'node:worker_threads'

/**
 * Offline ICAO 9303 MRZ OCR executed in an isolated Node worker thread inside Electron's main process.
 *
 * Reads the bundled gzipped `tesseract-core-lstm.wasm.js.gz` (inline WASM) and `eng.traineddata.gz`
 * directly from `out/renderer/ocr/` (including transparently from packaged `app.asar`) with ZERO
 * network I/O and ZERO dependency on `node_modules` paths, keeping the renderer CSP strictly
 * `connect-src 'none'`. Both gzip payloads are inflated lazily inside the isolated Worker thread.
 */

export const MAX_OCR_IMAGE_BYTES = 25 * 1024 * 1024
export const DEFAULT_OCR_TIMEOUT_MS = 25_000
export const OCR_ASSET_CACHE_IDLE_TTL_MS = 90_000
const MRZ_WHITELIST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789<'

interface CachedOcrAssets {
  ocrDir: string
  coreVirtualPath: string
  coreGzipped: Uint8Array
  traineddataGzipped: Uint8Array
}

let cachedAssets: CachedOcrAssets | null = null
let cacheEvictionTimer: NodeJS.Timeout | null = null

export function clearCachedOcrAssets(): void {
  if (cacheEvictionTimer) {
    clearTimeout(cacheEvictionTimer)
    cacheEvictionTimer = null
  }
  cachedAssets = null
}

function scheduleAssetCacheEviction(): void {
  if (cacheEvictionTimer) {
    clearTimeout(cacheEvictionTimer)
    cacheEvictionTimer = null
  }
  cacheEvictionTimer = setTimeout(() => {
    cachedAssets = null
    cacheEvictionTimer = null
  }, OCR_ASSET_CACHE_IDLE_TTL_MS)
  cacheEvictionTimer.unref?.()
}

function loadBundledOcrAssets(ocrDir: string): CachedOcrAssets {
  const resolvedDir = path.resolve(ocrDir)
  if (cachedAssets && cachedAssets.ocrDir === resolvedDir) {
    scheduleAssetCacheEviction()
    return cachedAssets
  }
  const coreGzPath = path.join(resolvedDir, 'tesseract-core-lstm.wasm.js.gz')
  const langGzPath = path.join(resolvedDir, 'eng.traineddata.gz')
  if (!fs.existsSync(coreGzPath) || !fs.existsSync(langGzPath)) {
    throw new Error(`OCR_ASSETS_MISSING: ${resolvedDir}`)
  }
  const coreGzBuf = fs.readFileSync(coreGzPath)
  const langGzBuf = fs.readFileSync(langGzPath)
  const coreGzipped = new Uint8Array(coreGzBuf.buffer, coreGzBuf.byteOffset, coreGzBuf.byteLength)
  const traineddataGzipped = new Uint8Array(langGzBuf.buffer, langGzBuf.byteOffset, langGzBuf.byteLength)
  const coreVirtualPath = path.join(resolvedDir, 'tesseract-core-lstm.wasm.js')
  cachedAssets = { ocrDir: resolvedDir, coreVirtualPath, coreGzipped, traineddataGzipped }
  scheduleAssetCacheEviction()
  return cachedAssets
}

const OCR_WORKER_SCRIPT = `
'use strict';
const zlib = require('node:zlib');
const { parentPort, workerData } = require('node:worker_threads');

(async () => {
  const coreSource = zlib.gunzipSync(Buffer.from(workerData.coreGzipped)).toString('utf8');
  const rawTrained = zlib.gunzipSync(Buffer.from(workerData.traineddataGzipped));
  const traineddata = new Uint8Array(rawTrained.buffer, rawTrained.byteOffset, rawTrained.byteLength);

  const mod = { exports: {} };
  const loader = new Function('module', 'exports', 'require', '__dirname', '__filename', coreSource);
  loader(mod, mod.exports, require, workerData.ocrDir, workerData.coreVirtualPath);
  const createCore = typeof mod.exports === 'function' ? mod.exports : mod.exports && mod.exports.default;
  if (typeof createCore !== 'function') {
    throw new Error('OCR_CORE_LOAD_FAILED');
  }
  const TessModule = await createCore();
  TessModule.FS.writeFile('./eng.traineddata', traineddata);
  const api = new TessModule.TessBaseAPI();
  try {
    const initStatus = api.Init(null, 'eng', 1);
    if (initStatus !== 0) {
      throw new Error('OCR_INIT_FAILED');
    }
    api.SetVariable('tessedit_char_whitelist', workerData.whitelist);
    api.SetVariable('tessedit_pageseg_mode', '6');
    api.SetVariable('preserve_interword_spaces', '0');
    TessModule.FS.writeFile('/input', workerData.imageBytes);
    const setStatus = api.SetImageFile(1, 0);
    if (setStatus === 1) {
      throw new Error('OCR_IMAGE_DECODE_FAILED');
    }
    api.Recognize(null);
    const text = String(api.GetUTF8Text() || '');
    parentPort.postMessage({ ok: true, text });
  } finally {
    try { api.End(); } catch {}
    try { if (typeof TessModule.destroy === 'function') TessModule.destroy(api); } catch {}
  }
})().catch((err) => {
  parentPort.postMessage({
    ok: false,
    error: err && err.message ? String(err.message) : String(err)
  });
});
`

export async function recognizeMrzInWorker(
  imageBytes: Uint8Array,
  ocrDir: string,
  timeoutMs = DEFAULT_OCR_TIMEOUT_MS
): Promise<string> {
  if (!(imageBytes instanceof Uint8Array) || imageBytes.byteLength === 0) {
    throw new Error('OCR_EMPTY_IMAGE')
  }
  if (imageBytes.byteLength > MAX_OCR_IMAGE_BYTES) {
    throw new Error('OCR_IMAGE_TOO_LARGE')
  }

  const assets = loadBundledOcrAssets(ocrDir)
  const imageCopy = new Uint8Array(imageBytes.byteLength)
  imageCopy.set(imageBytes)
  const coreGzCopy = new Uint8Array(assets.coreGzipped.byteLength)
  coreGzCopy.set(assets.coreGzipped)
  const trainedGzCopy = new Uint8Array(assets.traineddataGzipped.byteLength)
  trainedGzCopy.set(assets.traineddataGzipped)

  const worker = new Worker(OCR_WORKER_SCRIPT, {
    eval: true,
    workerData: {
      ocrDir: assets.ocrDir,
      coreVirtualPath: assets.coreVirtualPath,
      coreGzipped: coreGzCopy,
      traineddataGzipped: trainedGzCopy,
      imageBytes: imageCopy,
      whitelist: MRZ_WHITELIST
    },
    transferList: [coreGzCopy.buffer, trainedGzCopy.buffer, imageCopy.buffer],
    resourceLimits: { maxOldGenerationSizeMb: 512 }
  })

  let timer: NodeJS.Timeout | null = null
  try {
    return await new Promise<string>((resolve, reject) => {
      let settled = false
      const settleResolve = (val: string) => {
        if (settled) return
        settled = true
        resolve(val)
      }
      const settleReject = (err: Error) => {
        if (settled) return
        settled = true
        reject(err)
      }

      timer = setTimeout(() => {
        settleReject(new Error('OCR_TIMEOUT'))
        void worker.terminate().catch(() => undefined)
      }, timeoutMs)
      timer.unref?.()

      worker.once('message', (msg: { ok?: boolean; text?: string; error?: string }) => {
        if (msg && msg.ok === true && typeof msg.text === 'string') {
          settleResolve(msg.text)
        } else {
          settleReject(new Error(msg?.error ?? 'OCR_FAILED'))
        }
      })
      worker.once('error', (err) => {
        settleReject(err instanceof Error ? err : new Error(String(err)))
      })
      worker.once('exit', (code) => {
        if (!settled) {
          settleReject(new Error(`OCR_WORKER_EXITED_${code}`))
        }
      })
    })
  } finally {
    if (timer) clearTimeout(timer)
    await worker.terminate().catch(() => undefined)
    if (cachedAssets) {
      scheduleAssetCacheEviction()
    }
  }
}
