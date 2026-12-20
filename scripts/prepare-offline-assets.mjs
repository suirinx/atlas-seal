#!/usr/bin/env node
/**
 * Prepares offline Tesseract.js WASM/OCR assets under apps/web/public/ocr/
 * so Web, Electron (via publicDir: ../web/public), and Capacitor Android run 100% offline
 * with ZERO runtime network requests.
 *
 * Note: World TopoJSON (`world-atlas/countries-110m.json`) is statically bundled into Vite's
 * `vendor-geo` chunk by `WorldVectorMap.tsx`, so duplicating it under `public/geo/` is skipped.
 *
 * Usage:
 *   node scripts/prepare-offline-assets.mjs
 */

import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')
const WEB_PUBLIC = path.join(REPO_ROOT, 'apps', 'web', 'public')
const GEO_DIR = path.join(WEB_PUBLIC, 'geo')
const OCR_DIR = path.join(WEB_PUBLIC, 'ocr')

const TRAINEDDATA_URLS = [
  'https://github.com/naptha/tessdata/raw/gh-pages/4.0.0_fast/eng.traineddata.gz',
  'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_fast/eng.traineddata.gz',
  'https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main/eng.traineddata'
]

function copyAsset(src, dst) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required node_modules asset: ${src}`)
  }
  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.copyFileSync(src, dst)
  const size = fs.statSync(dst).size
  console.log(`[prepare-offline-assets] Copied ${path.relative(REPO_ROOT, dst)} (${size.toLocaleString()} B)`)
  return size
}

function gzipAssetDeterministic(src, dst) {
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required node_modules asset: ${src}`)
  }
  const raw = fs.readFileSync(src)
  const gz = zlib.gzipSync(raw, { level: 9 })
  // Normalize gzip header MTIME (bytes 4..7 = 0) and OS byte (byte 9 = 0x03 Unix) for reproducible builds
  gz[4] = 0
  gz[5] = 0
  gz[6] = 0
  gz[7] = 0
  gz[9] = 0x03

  const verified = zlib.gunzipSync(gz)
  if (!verified.equals(raw)) {
    throw new Error(`Deterministic gzip round-trip verification failed for ${path.basename(src)}`)
  }

  fs.mkdirSync(path.dirname(dst), { recursive: true })
  fs.writeFileSync(dst, gz)
  console.log(
    `[prepare-offline-assets] Gzipped ${path.relative(REPO_ROOT, dst)} (${gz.length.toLocaleString()} B, raw ${raw.length.toLocaleString()} B)`
  )
  return gz.length
}

function isValidGzip(buf) {
  return buf.length > 100_000 && buf[0] === 0x1f && buf[1] === 0x8b
}

async function ensureEngTraineddataGz(destPath) {
  if (fs.existsSync(destPath)) {
    const existing = fs.readFileSync(destPath)
    if (isValidGzip(existing)) {
      try {
        const inflated = zlib.gunzipSync(existing)
        if (inflated.length > 1_000_000) {
          console.log(
            `[prepare-offline-assets] Reusing existing ${path.relative(REPO_ROOT, destPath)} (${existing.length.toLocaleString()} B, inflated ${inflated.length.toLocaleString()} B)`
          )
          return existing.length
        }
      } catch {
        // Re-download corrupted gzip
      }
    }
  }

  let lastErr = null
  for (const url of TRAINEDDATA_URLS) {
    try {
      console.log(`[prepare-offline-assets] Downloading eng.traineddata from ${url} ...`)
      const res = await fetch(url, {
        headers: { 'User-Agent': 'AtlasSealAssetBuilder/1.0 (+https://github.com/suirinx/atlas-seal)' },
        redirect: 'follow'
      })
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`)
      }
      const raw = Buffer.from(await res.arrayBuffer())
      let gzBuf
      if (raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b) {
        // Already gzipped — verify it decompresses cleanly
        const inflated = zlib.gunzipSync(raw)
        if (inflated.length < 1_000_000) {
          throw new Error(`Inflated eng.traineddata too small (${inflated.length} B)`)
        }
        gzBuf = raw
      } else {
        // Raw traineddata — gzip it cleanly for tesseract.js default gzip:true
        if (raw.length < 1_000_000) {
          throw new Error(`Raw eng.traineddata too small (${raw.length} B)`)
        }
        gzBuf = zlib.gzipSync(raw, { level: 9 })
      }
      fs.mkdirSync(path.dirname(destPath), { recursive: true })
      fs.writeFileSync(destPath, gzBuf)
      console.log(
        `[prepare-offline-assets] Saved ${path.relative(REPO_ROOT, destPath)} (${gzBuf.length.toLocaleString()} B)`
      )
      return gzBuf.length
    } catch (err) {
      lastErr = err
      console.warn(`[prepare-offline-assets] Source failed (${url}): ${err.message}`)
    }
  }

  throw new Error(`Failed to download eng.traineddata.gz from all sources: ${lastErr?.message || 'unknown'}`)
}

async function main() {
  fs.mkdirSync(OCR_DIR, { recursive: true })

  // 1. Prune unused duplicate public/geo/world-110m.json (WorldVectorMap statically bundles
  //    world-atlas/countries-110m.json into the Vite vendor-geo chunk; saves ~105 KiB per target)
  const legacyGeoFile = path.join(GEO_DIR, 'world-110m.json')
  if (fs.existsSync(legacyGeoFile)) {
    fs.rmSync(legacyGeoFile, { force: true })
    console.log(`[prepare-offline-assets] Removed unused duplicate ${path.relative(REPO_ROOT, legacyGeoFile)}`)
  }
  if (fs.existsSync(GEO_DIR) && fs.readdirSync(GEO_DIR).length === 0) {
    fs.rmdirSync(GEO_DIR)
  }

  // 2. Offline Tesseract.js v7 worker + single gzipped universal LSTM WASM-JS core bundle
  const tessWorkerSrc = path.join(REPO_ROOT, 'node_modules', 'tesseract.js', 'dist', 'worker.min.js')
  const tessCoreDir = path.join(REPO_ROOT, 'node_modules', 'tesseract.js-core')

  copyAsset(tessWorkerSrc, path.join(OCR_DIR, 'worker.min.js'))
  gzipAssetDeterministic(
    path.join(tessCoreDir, 'tesseract-core-lstm.wasm.js'),
    path.join(OCR_DIR, 'tesseract-core-lstm.wasm.js.gz')
  )

  // Remove redundant / uncompressed OCR core variants so only the 3 required offline files remain:
  //   worker.min.js, tesseract-core-lstm.wasm.js.gz, eng.traineddata.gz
  const redundantCoreFiles = [
    'tesseract-core-lstm.wasm.js',
    'tesseract-core-simd-lstm.wasm.js',
    'tesseract-core-relaxedsimd-lstm.wasm.js',
    'tesseract-core-lstm.wasm',
    'tesseract-core-lstm.js'
  ]
  for (const fname of redundantCoreFiles) {
    const stalePath = path.join(OCR_DIR, fname)
    if (fs.existsSync(stalePath)) {
      fs.rmSync(stalePath, { force: true })
      console.log(`[prepare-offline-assets] Removed redundant ${path.relative(REPO_ROOT, stalePath)}`)
    }
  }

  // 3. Official Apache-2.0 fast English traineddata (gzipped)
  await ensureEngTraineddataGz(path.join(OCR_DIR, 'eng.traineddata.gz'))

  // Sanity check JSON validity of world-atlas countries-110m.json bundled via Vite
  const worldAtlasSrc = path.join(REPO_ROOT, 'node_modules', 'world-atlas', 'countries-110m.json')
  const topo = JSON.parse(fs.readFileSync(worldAtlasSrc, 'utf8'))
  if (topo.type !== 'Topology' || !topo.objects?.countries) {
    throw new Error('Invalid world-atlas countries-110m.json TopoJSON structure')
  }
  console.log(
    `[prepare-offline-assets] Verified bundled world-atlas countries-110m.json (${topo.objects.countries.geometries.length} country geometries).`
  )
  console.log('[prepare-offline-assets] DONE.')
}

main().catch((err) => {
  console.error('[prepare-offline-assets] ERROR:', err)
  process.exit(1)
})
