#!/usr/bin/env node
/**
 * AtlasSeal Zero-Dependency Performance & Artifact Size Budget Guard.
 *
 * Enforces strict regression ceilings across Web, Desktop build output,
 * Packaged Windows installers/ASAR, Packaged macOS DMGs/ASAR, and Android R8 Release APK.
 *
 * Usage:
 *   node scripts/check-perf-budgets.mjs [--web] [--desktop-out] [--desktop-packaged] [--macos] [--android] [--all] [--json]
 *   node scripts/check-perf-budgets.mjs --apk <path/to/app-release.apk> --android
 *   node scripts/check-perf-budgets.mjs --self-test
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import url from 'node:url'
import zlib from 'node:zlib'

const KIB = 1024
const MIB = 1024 * 1024

export const BUDGETS = {
  web: {
    entryJsBytes: 350 * KIB,
    initialCssBytes: 40 * KIB,
    ocrTotalBytes: 3.5 * MIB,
    ocrExpectedFiles: ['eng.traineddata.gz', 'tesseract-core-lstm.wasm.js.gz', 'worker.min.js'],
    mustVisitWebpCount: 200,
    mustVisitAttributionCount: 200
  },
  desktopOut: {
    rendererEntryJsBytes: 350 * KIB,
    mainJsBytes: 300 * KIB,
    preloadJsBytes: 16 * KIB,
    ocrTotalBytes: 3.5 * MIB,
    ocrExpectedFiles: ['eng.traineddata.gz', 'tesseract-core-lstm.wasm.js.gz', 'worker.min.js']
  },
  desktopPackaged: {
    asarBytes: 17.5 * MIB,
    setupExeBytes: 118.0 * MIB,
    portableExeBytes: 109.0 * MIB
  },
  macos: {
    asarBytes: 17.5 * MIB,
    arm64DmgBytes: 118.0 * MIB,
    x64DmgBytes: 122.0 * MIB
  },
  android: {
    apkBytes: 19.5 * MIB,
    dexUncompressedBytes: 4.0 * MIB,
    ocrUncompressedBytes: 3.5 * MIB,
    ocrExpectedFiles: ['eng.traineddata.gz', 'tesseract-core-lstm.wasm.js.gz', 'worker.min.js'],
    mustVisitWebpCount: 200,
    mustVisitAttributionCount: 200
  }
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return 'N/A'
  if (bytes >= MIB) return `${(bytes / MIB).toFixed(2)} MiB`
  if (bytes >= KIB) return `${(bytes / KIB).toFixed(1)} KiB`
  return `${bytes} B`
}

export function isValidWebpHeader(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  )
}

function readHeadBytes(filePath, maxLen = 16) {
  const fd = fs.openSync(filePath, 'r')
  try {
    const buf = Buffer.alloc(maxLen)
    const n = fs.readSync(fd, buf, 0, maxLen, 0)
    return buf.subarray(0, n)
  } finally {
    fs.closeSync(fd)
  }
}

/**
 * Pure Node.js ZIP Central Directory reader (zero external dependencies).
 * Returns metadata plus lazy entry content reader supporting STORED (0) and DEFLATED (8).
 */
export function readZipArchive(zipPath) {
  const buf = fs.readFileSync(zipPath)
  const fileSize = buf.length
  if (fileSize < 22) {
    throw new Error(`File too small to be a valid ZIP/APK archive: ${zipPath}`)
  }

  const minSearch = Math.max(0, fileSize - 65557)
  let eocdOffset = -1
  for (let off = fileSize - 22; off >= minSearch; off -= 1) {
    if (buf.readUInt32LE(off) === 0x06054b50) {
      const commentLen = buf.readUInt16LE(off + 20)
      if (off + 22 + commentLen === fileSize) {
        eocdOffset = off
        break
      }
    }
  }
  if (eocdOffset < 0) {
    throw new Error(`ZIP End of Central Directory not found: ${zipPath}`)
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10)
  const cdSize = buf.readUInt32LE(eocdOffset + 12)
  const cdOffset = buf.readUInt32LE(eocdOffset + 16)
  if (cdOffset + cdSize > fileSize) {
    throw new Error(`ZIP Central Directory out of bounds: ${zipPath}`)
  }

  const entries = []
  let ptr = cdOffset
  for (let i = 0; i < totalEntries; i += 1) {
    if (ptr + 46 > fileSize || buf.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error(`Corrupt ZIP Central Directory header at entry ${i} in ${zipPath}`)
    }
    const compressionMethod = buf.readUInt16LE(ptr + 10)
    const compressedSize = buf.readUInt32LE(ptr + 20)
    const uncompressedSize = buf.readUInt32LE(ptr + 24)
    const nameLen = buf.readUInt16LE(ptr + 28)
    const extraLen = buf.readUInt16LE(ptr + 30)
    const commentLen = buf.readUInt16LE(ptr + 32)
    const localHeaderOffset = buf.readUInt32LE(ptr + 42)
    const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen)

    entries.push({
      name,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset
    })
    ptr += 46 + nameLen + extraLen + commentLen
  }

  function extractEntry(entry) {
    const lh = entry.localHeaderOffset
    if (lh + 30 > fileSize || buf.readUInt32LE(lh) !== 0x04034b50) {
      throw new Error(`Invalid ZIP local file header for '${entry.name}'`)
    }
    const localNameLen = buf.readUInt16LE(lh + 26)
    const localExtraLen = buf.readUInt16LE(lh + 28)
    const dataStart = lh + 30 + localNameLen + localExtraLen
    const dataEnd = dataStart + entry.compressedSize
    if (dataEnd > fileSize) {
      throw new Error(`ZIP entry data out of bounds for '${entry.name}'`)
    }
    const raw = buf.subarray(dataStart, dataEnd)
    if (entry.compressionMethod === 0) return raw
    if (entry.compressionMethod === 8) return zlib.inflateRawSync(raw)
    throw new Error(`Unsupported ZIP compression method ${entry.compressionMethod} for '${entry.name}'`)
  }

  return { fileSize, entries, extractEntry }
}

function listFilesFlat(dirPath) {
  if (!fs.existsSync(dirPath)) return null
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => {
      const full = path.join(dirPath, d.name)
      return { name: d.name, full, size: fs.statSync(full).size }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

function makeCheck(scope, id, label, ok, actualDisplay, budgetDisplay, detail = '') {
  return { scope, id, label, ok, actualDisplay, budgetDisplay, detail }
}

function checkOcrDirectory(scope, ocrDir, maxBytes, expectedFiles) {
  const checks = []
  const files = listFilesFlat(ocrDir)
  if (!files) {
    checks.push(
      makeCheck(scope, 'ocr-dir', 'OCR assets directory', false, 'MISSING', `<= ${formatBytes(maxBytes)} (${expectedFiles.length} files)`, `Missing ${ocrDir}`)
    )
    return checks
  }

  const totalBytes = files.reduce((sum, f) => sum + f.size, 0)
  const names = files.map((f) => f.name)
  const expectedSorted = [...expectedFiles].sort()
  const exactSet =
    names.length === expectedSorted.length &&
    names.every((n, idx) => n === expectedSorted[idx]) &&
    files.every((f) => f.size > 0)

  checks.push(
    makeCheck(
      scope,
      'ocr-size',
      'OCR directory total size',
      totalBytes <= maxBytes,
      formatBytes(totalBytes),
      `<= ${formatBytes(maxBytes)}`,
      `${totalBytes} B`
    )
  )
  checks.push(
    makeCheck(
      scope,
      'ocr-files',
      'OCR exact single-core file set',
      exactSet,
      `${names.length} file(s): [${names.join(', ')}]`,
      `exact ${expectedSorted.length}: [${expectedSorted.join(', ')}]`,
      exactSet ? 'deduplicated single-core verified' : 'unexpected/missing/empty OCR files'
    )
  )
  return checks
}

export function checkWebBudget(rootDir) {
  const scope = 'web'
  const checks = []
  const distDir = path.join(rootDir, 'apps', 'web', 'dist')
  const assetsDir = path.join(distDir, 'assets')

  const assetFiles = listFilesFlat(assetsDir)
  if (!assetFiles) {
    checks.push(makeCheck(scope, 'dist-assets', 'Web dist/assets directory', false, 'MISSING', 'present', `Run npm run build:web first (${assetsDir})`))
    return checks
  }

  // 1. Entry JS chunk (index-*.js)
  const entryJsFiles = assetFiles.filter((f) => /^index-[^/]+\.js$/i.test(f.name))
  if (entryJsFiles.length !== 1) {
    checks.push(
      makeCheck(
        scope,
        'entry-js',
        'Web initial entry JS (index-*.js)',
        false,
        `${entryJsFiles.length} match(es)`,
        `exact 1 file <= ${formatBytes(BUDGETS.web.entryJsBytes)}`,
        entryJsFiles.map((f) => f.name).join(', ') || 'none'
      )
    )
  } else {
    const f = entryJsFiles[0]
    checks.push(
      makeCheck(
        scope,
        'entry-js',
        `Web initial entry JS (${f.name})`,
        f.size <= BUDGETS.web.entryJsBytes,
        formatBytes(f.size),
        `<= ${formatBytes(BUDGETS.web.entryJsBytes)}`,
        `${f.size} B`
      )
    )
  }

  // 2. Initial CSS (index-*.css)
  const entryCssFiles = assetFiles.filter((f) => /^index-[^/]+\.css$/i.test(f.name))
  if (entryCssFiles.length !== 1) {
    checks.push(
      makeCheck(
        scope,
        'initial-css',
        'Web initial CSS (index-*.css)',
        false,
        `${entryCssFiles.length} match(es)`,
        `exact 1 file <= ${formatBytes(BUDGETS.web.initialCssBytes)}`,
        entryCssFiles.map((f) => f.name).join(', ') || 'none'
      )
    )
  } else {
    const f = entryCssFiles[0]
    checks.push(
      makeCheck(
        scope,
        'initial-css',
        `Web initial CSS (${f.name})`,
        f.size <= BUDGETS.web.initialCssBytes,
        formatBytes(f.size),
        `<= ${formatBytes(BUDGETS.web.initialCssBytes)}`,
        `${f.size} B`
      )
    )
  }

  // 3. OCR directory
  checks.push(...checkOcrDirectory(scope, path.join(distDir, 'ocr'), BUDGETS.web.ocrTotalBytes, BUDGETS.web.ocrExpectedFiles))

  // 4. Must-Visit 200 WebPs + attribution.json
  const mvDir = path.join(assetsDir, 'must-visit')
  const mvFiles = listFilesFlat(mvDir)
  if (!mvFiles) {
    checks.push(
      makeCheck(scope, 'must-visit-webp', 'Web Must-Visit 200 WebPs', false, 'MISSING', '200 valid RIFF/WEBP', `Missing ${mvDir}`)
    )
    checks.push(
      makeCheck(scope, 'must-visit-attribution', 'Web Must-Visit attribution.json', false, 'MISSING', '200 entries', `Missing ${mvDir}`)
    )
    return checks
  }

  const webpFiles = mvFiles.filter((f) => f.name.toLowerCase().endsWith('.webp'))
  const invalidWebps = []
  let webpBytes = 0
  for (const f of webpFiles) {
    webpBytes += f.size
    const head = readHeadBytes(f.full, 12)
    if (f.size <= 0 || !isValidWebpHeader(head)) {
      invalidWebps.push(f.name)
    }
  }
  const webpOk = webpFiles.length === BUDGETS.web.mustVisitWebpCount && invalidWebps.length === 0
  checks.push(
    makeCheck(
      scope,
      'must-visit-webp',
      'Web Must-Visit WebP photos',
      webpOk,
      `${webpFiles.length} file(s), ${invalidWebps.length} invalid (${formatBytes(webpBytes)})`,
      `exact ${BUDGETS.web.mustVisitWebpCount} valid RIFF....WEBP`,
      invalidWebps.length > 0 ? `Invalid: ${invalidWebps.slice(0, 5).join(', ')}` : 'all RIFF....WEBP headers valid'
    )
  )

  const attrPath = path.join(mvDir, 'attribution.json')
  if (!fs.existsSync(attrPath)) {
    checks.push(makeCheck(scope, 'must-visit-attribution', 'Web Must-Visit attribution.json', false, 'MISSING', '200 entries', attrPath))
  } else {
    try {
      const parsed = JSON.parse(fs.readFileSync(attrPath, 'utf8'))
      const keys = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? Object.keys(parsed) : []
      const webpSet = new Set(webpFiles.map((f) => f.name))
      const missingRefs = keys.filter((k) => {
        const entry = parsed[k]
        const base = entry && typeof entry.file === 'string' ? path.basename(entry.file) : ''
        return !base || !webpSet.has(base)
      })
      const ok = keys.length === BUDGETS.web.mustVisitAttributionCount && missingRefs.length === 0
      checks.push(
        makeCheck(
          scope,
          'must-visit-attribution',
          'Web Must-Visit attribution.json',
          ok,
          `${keys.length} entries (${missingRefs.length} broken refs)`,
          `exact ${BUDGETS.web.mustVisitAttributionCount} valid entries`,
          missingRefs.length > 0 ? `Missing refs: ${missingRefs.slice(0, 5).join(', ')}` : '200/200 entries match .webp files'
        )
      )
    } catch (err) {
      checks.push(makeCheck(scope, 'must-visit-attribution', 'Web Must-Visit attribution.json', false, 'INVALID JSON', '200 entries', err.message))
    }
  }

  return checks
}

export function checkDesktopOutBudget(rootDir) {
  const scope = 'desktop-out'
  const checks = []
  const outDir = path.join(rootDir, 'apps', 'desktop', 'out')
  const rendererAssetsDir = path.join(outDir, 'renderer', 'assets')

  const rendererFiles = listFilesFlat(rendererAssetsDir)
  if (!rendererFiles) {
    checks.push(
      makeCheck(scope, 'renderer-entry-js', 'Desktop renderer entry JS', false, 'MISSING', `<= ${formatBytes(BUDGETS.desktopOut.rendererEntryJsBytes)}`, `Missing ${rendererAssetsDir}`)
    )
  } else {
    const entryJsFiles = rendererFiles.filter((f) => /^index-[^/]+\.js$/i.test(f.name))
    if (entryJsFiles.length !== 1) {
      checks.push(
        makeCheck(
          scope,
          'renderer-entry-js',
          'Desktop renderer entry JS (index-*.js)',
          false,
          `${entryJsFiles.length} match(es)`,
          `exact 1 file <= ${formatBytes(BUDGETS.desktopOut.rendererEntryJsBytes)}`,
          entryJsFiles.map((f) => f.name).join(', ') || 'none'
        )
      )
    } else {
      const f = entryJsFiles[0]
      checks.push(
        makeCheck(
          scope,
          'renderer-entry-js',
          `Desktop renderer entry JS (${f.name})`,
          f.size <= BUDGETS.desktopOut.rendererEntryJsBytes,
          formatBytes(f.size),
          `<= ${formatBytes(BUDGETS.desktopOut.rendererEntryJsBytes)}`,
          `${f.size} B`
        )
      )
    }
  }

  const mainJsPath = path.join(outDir, 'main', 'index.js')
  if (!fs.existsSync(mainJsPath)) {
    checks.push(makeCheck(scope, 'main-js', 'Desktop main bundle (out/main/index.js)', false, 'MISSING', `<= ${formatBytes(BUDGETS.desktopOut.mainJsBytes)}`, mainJsPath))
  } else {
    const size = fs.statSync(mainJsPath).size
    checks.push(
      makeCheck(
        scope,
        'main-js',
        'Desktop main bundle (out/main/index.js)',
        size <= BUDGETS.desktopOut.mainJsBytes,
        formatBytes(size),
        `<= ${formatBytes(BUDGETS.desktopOut.mainJsBytes)}`,
        `${size} B`
      )
    )
  }

  const preloadJsPath = path.join(outDir, 'preload', 'index.js')
  if (!fs.existsSync(preloadJsPath)) {
    checks.push(makeCheck(scope, 'preload-js', 'Desktop preload bundle (out/preload/index.js)', false, 'MISSING', `<= ${formatBytes(BUDGETS.desktopOut.preloadJsBytes)}`, preloadJsPath))
  } else {
    const size = fs.statSync(preloadJsPath).size
    checks.push(
      makeCheck(
        scope,
        'preload-js',
        'Desktop preload bundle (out/preload/index.js)',
        size <= BUDGETS.desktopOut.preloadJsBytes,
        formatBytes(size),
        `<= ${formatBytes(BUDGETS.desktopOut.preloadJsBytes)}`,
        `${size} B`
      )
    )
  }

  checks.push(
    ...checkOcrDirectory(
      scope,
      path.join(outDir, 'renderer', 'ocr'),
      BUDGETS.desktopOut.ocrTotalBytes,
      BUDGETS.desktopOut.ocrExpectedFiles
    )
  )

  return checks
}

export function checkDesktopPackagedBudget(rootDir) {
  const scope = 'desktop-packaged'
  const checks = []
  const desktopPkgPath = path.join(rootDir, 'apps', 'desktop', 'package.json')
  if (!fs.existsSync(desktopPkgPath)) {
    checks.push(makeCheck(scope, 'desktop-pkg', 'apps/desktop/package.json', false, 'MISSING', 'present', desktopPkgPath))
    return checks
  }
  const version = JSON.parse(fs.readFileSync(desktopPkgPath, 'utf8')).version
  const releaseDir = path.join(rootDir, 'apps', 'desktop', 'release')

  const targets = [
    {
      id: 'app-asar',
      label: 'Packaged app.asar',
      filePath: path.join(releaseDir, 'win-unpacked', 'resources', 'app.asar'),
      maxBytes: BUDGETS.desktopPackaged.asarBytes
    },
    {
      id: 'nsis-exe',
      label: `NSIS Installer (AtlasSeal-Setup-${version}.exe)`,
      filePath: path.join(releaseDir, `AtlasSeal-Setup-${version}.exe`),
      maxBytes: BUDGETS.desktopPackaged.setupExeBytes
    },
    {
      id: 'portable-exe',
      label: `Portable EXE (AtlasSeal-${version}-portable.exe)`,
      filePath: path.join(releaseDir, `AtlasSeal-${version}-portable.exe`),
      maxBytes: BUDGETS.desktopPackaged.portableExeBytes
    }
  ]

  for (const t of targets) {
    if (!fs.existsSync(t.filePath)) {
      checks.push(makeCheck(scope, t.id, t.label, false, 'MISSING', `<= ${formatBytes(t.maxBytes)}`, t.filePath))
    } else {
      const size = fs.statSync(t.filePath).size
      checks.push(
        makeCheck(
          scope,
          t.id,
          t.label,
          size <= t.maxBytes,
          formatBytes(size),
          `<= ${formatBytes(t.maxBytes)}`,
          `${size} B`
        )
      )
    }
  }

  return checks
}

export function checkMacosBudget(rootDir) {
  const scope = 'macos'
  const checks = []
  const desktopPkgPath = path.join(rootDir, 'apps', 'desktop', 'package.json')
  if (!fs.existsSync(desktopPkgPath)) {
    checks.push(makeCheck(scope, 'desktop-pkg', 'apps/desktop/package.json', false, 'MISSING', 'present', desktopPkgPath))
    return checks
  }
  const version = JSON.parse(fs.readFileSync(desktopPkgPath, 'utf8')).version
  const releaseDir = path.join(rootDir, 'apps', 'desktop', 'release')

  const targets = [
    {
      id: 'macos-app-asar',
      label: 'Packaged macOS app.asar (arm64)',
      filePath: path.join(releaseDir, 'mac-arm64', 'AtlasSeal.app', 'Contents', 'Resources', 'app.asar'),
      maxBytes: BUDGETS.macos.asarBytes
    },
    {
      id: 'macos-arm64-dmg',
      label: `macOS Apple Silicon DMG (AtlasSeal-${version}-arm64.dmg)`,
      filePath: path.join(releaseDir, `AtlasSeal-${version}-arm64.dmg`),
      maxBytes: BUDGETS.macos.arm64DmgBytes
    },
    {
      id: 'macos-x64-dmg',
      label: `macOS Intel DMG (AtlasSeal-${version}-x64.dmg)`,
      filePath: path.join(releaseDir, `AtlasSeal-${version}-x64.dmg`),
      maxBytes: BUDGETS.macos.x64DmgBytes
    }
  ]

  for (const t of targets) {
    if (!fs.existsSync(t.filePath)) {
      checks.push(makeCheck(scope, t.id, t.label, false, 'MISSING', `<= ${formatBytes(t.maxBytes)}`, t.filePath))
    } else {
      const size = fs.statSync(t.filePath).size
      checks.push(
        makeCheck(
          scope,
          t.id,
          t.label,
          size <= t.maxBytes,
          formatBytes(size),
          `<= ${formatBytes(t.maxBytes)}`,
          `${size} B`
        )
      )
    }
  }

  return checks
}

export function checkAndroidBudget(rootDir, explicitApkPath = null) {
  const scope = 'android'
  const checks = []
  const apkPath = explicitApkPath
    ? path.resolve(explicitApkPath)
    : path.join(rootDir, 'apps', 'mobile', 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk')

  if (!fs.existsSync(apkPath)) {
    checks.push(
      makeCheck(
        scope,
        'apk-size',
        'Android Release APK',
        false,
        'MISSING',
        `<= ${formatBytes(BUDGETS.android.apkBytes)}`,
        apkPath
      )
    )
    return checks
  }

  let archive
  try {
    archive = readZipArchive(apkPath)
  } catch (err) {
    checks.push(makeCheck(scope, 'apk-zip', 'Android Release APK ZIP integrity', false, 'INVALID', 'valid APK ZIP', err.message))
    return checks
  }

  // 1. Total APK size
  checks.push(
    makeCheck(
      scope,
      'apk-size',
      `Android Release APK (${path.basename(apkPath)})`,
      archive.fileSize <= BUDGETS.android.apkBytes,
      formatBytes(archive.fileSize),
      `<= ${formatBytes(BUDGETS.android.apkBytes)}`,
      `${archive.fileSize} B`
    )
  )

  // 2. Uncompressed classes*.dex (R8 active proof)
  const dexEntries = archive.entries.filter((e) => /^classes\d*\.dex$/i.test(e.name))
  const dexRawBytes = dexEntries.reduce((sum, e) => sum + e.uncompressedSize, 0)
  const dexCompBytes = dexEntries.reduce((sum, e) => sum + e.compressedSize, 0)
  const dexOk = dexEntries.length > 0 && dexRawBytes <= BUDGETS.android.dexUncompressedBytes
  checks.push(
    makeCheck(
      scope,
      'classes-dex',
      'Android classes*.dex uncompressed (R8 proof)',
      dexOk,
      dexEntries.length > 0 ? `${formatBytes(dexRawBytes)} raw / ${formatBytes(dexCompBytes)} comp (${dexEntries.length} dex)` : 'MISSING',
      `<= ${formatBytes(BUDGETS.android.dexUncompressedBytes)} raw`,
      `${dexRawBytes} B uncompressed`
    )
  )

  // 3. APK assets/public/ocr/
  const ocrPrefix = 'assets/public/ocr/'
  const ocrEntries = archive.entries.filter((e) => e.name.startsWith(ocrPrefix) && !e.name.endsWith('/'))
  const ocrRawBytes = ocrEntries.reduce((sum, e) => sum + e.uncompressedSize, 0)
  const ocrNames = ocrEntries.map((e) => e.name.slice(ocrPrefix.length)).sort()
  const expectedOcr = [...BUDGETS.android.ocrExpectedFiles].sort()
  const ocrSetOk =
    ocrNames.length === expectedOcr.length &&
    ocrNames.every((n, idx) => n === expectedOcr[idx]) &&
    ocrEntries.every((e) => e.uncompressedSize > 0)

  checks.push(
    makeCheck(
      scope,
      'apk-ocr-size',
      'Android APK assets/public/ocr total size',
      ocrEntries.length > 0 && ocrRawBytes <= BUDGETS.android.ocrUncompressedBytes,
      formatBytes(ocrRawBytes),
      `<= ${formatBytes(BUDGETS.android.ocrUncompressedBytes)}`,
      `${ocrRawBytes} B uncompressed`
    )
  )
  checks.push(
    makeCheck(
      scope,
      'apk-ocr-files',
      'Android APK assets/public/ocr single-core files',
      ocrSetOk,
      `${ocrNames.length} file(s): [${ocrNames.join(', ')}]`,
      `exact ${expectedOcr.length}: [${expectedOcr.join(', ')}]`,
      ocrSetOk ? 'deduplicated single-core verified' : 'unexpected/missing OCR files inside APK'
    )
  )

  // 4. APK assets/public/assets/must-visit/ (200 valid WebPs + attribution.json)
  const mvPrefix = 'assets/public/assets/must-visit/'
  const mvEntries = archive.entries.filter((e) => e.name.startsWith(mvPrefix) && !e.name.endsWith('/'))
  const mvWebps = mvEntries.filter((e) => e.name.toLowerCase().endsWith('.webp'))
  const invalidWebps = []
  let mvWebpRawBytes = 0
  for (const entry of mvWebps) {
    mvWebpRawBytes += entry.uncompressedSize
    try {
      const content = archive.extractEntry(entry)
      if (!isValidWebpHeader(content)) {
        invalidWebps.push(entry.name.slice(mvPrefix.length))
      }
    } catch {
      invalidWebps.push(entry.name.slice(mvPrefix.length))
    }
  }
  const webpOk = mvWebps.length === BUDGETS.android.mustVisitWebpCount && invalidWebps.length === 0
  checks.push(
    makeCheck(
      scope,
      'apk-must-visit-webp',
      'Android APK Must-Visit WebP photos',
      webpOk,
      `${mvWebps.length} file(s), ${invalidWebps.length} invalid (${formatBytes(mvWebpRawBytes)})`,
      `exact ${BUDGETS.android.mustVisitWebpCount} valid RIFF....WEBP`,
      invalidWebps.length > 0 ? `Invalid: ${invalidWebps.slice(0, 5).join(', ')}` : 'all APK WebPs verified'
    )
  )

  const attrEntry = mvEntries.find((e) => e.name === `${mvPrefix}attribution.json`)
  if (!attrEntry) {
    checks.push(makeCheck(scope, 'apk-must-visit-attribution', 'Android APK attribution.json', false, 'MISSING', '200 entries', `${mvPrefix}attribution.json`))
  } else {
    try {
      const parsed = JSON.parse(archive.extractEntry(attrEntry).toString('utf8'))
      const keys = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? Object.keys(parsed) : []
      const ok = keys.length === BUDGETS.android.mustVisitAttributionCount
      checks.push(
        makeCheck(
          scope,
          'apk-must-visit-attribution',
          'Android APK attribution.json',
          ok,
          `${keys.length} entries`,
          `exact ${BUDGETS.android.mustVisitAttributionCount} entries`,
          ok ? 'verified inside APK' : 'entry count mismatch'
        )
      )
    } catch (err) {
      checks.push(makeCheck(scope, 'apk-must-visit-attribution', 'Android APK attribution.json', false, 'INVALID JSON', '200 entries', err.message))
    }
  }

  return checks
}

export function runBudgetChecks({ rootDir, scopes, apkPath = null }) {
  const allChecks = []
  for (const s of scopes) {
    if (s === 'web') allChecks.push(...checkWebBudget(rootDir))
    else if (s === 'desktop-out') allChecks.push(...checkDesktopOutBudget(rootDir))
    else if (s === 'desktop-packaged') allChecks.push(...checkDesktopPackagedBudget(rootDir))
    else if (s === 'macos') allChecks.push(...checkMacosBudget(rootDir))
    else if (s === 'android') allChecks.push(...checkAndroidBudget(rootDir, apkPath))
  }
  const passed = allChecks.filter((c) => c.ok).length
  const failed = allChecks.length - passed
  return {
    ok: failed === 0 && allChecks.length > 0,
    scopes,
    summary: { total: allChecks.length, passed, failed },
    checks: allChecks
  }
}

// --- Synthetic ZIP builder used exclusively by --self-test ---
function crc32(buf) {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
  }
  return (crc ^ 0xffffffff) >>> 0
}

function createSyntheticZip(entries) {
  const localParts = []
  const centralParts = []
  let offset = 0

  for (const { name, data, deflate = false } of entries) {
    const nameBuf = Buffer.from(name, 'utf8')
    const rawBuf = Buffer.isBuffer(data) ? data : Buffer.from(data)
    const method = deflate ? 8 : 0
    const compBuf = deflate ? zlib.deflateRawSync(rawBuf) : rawBuf
    const crc = crc32(rawBuf)

    const lh = Buffer.alloc(30)
    lh.writeUInt32LE(0x04034b50, 0)
    lh.writeUInt16LE(20, 4)
    lh.writeUInt16LE(0, 6)
    lh.writeUInt16LE(method, 8)
    lh.writeUInt32LE(crc, 14)
    lh.writeUInt32LE(compBuf.length, 18)
    lh.writeUInt32LE(rawBuf.length, 22)
    lh.writeUInt16LE(nameBuf.length, 26)
    lh.writeUInt16LE(0, 28)

    localParts.push(lh, nameBuf, compBuf)

    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0, 8)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(compBuf.length, 20)
    cd.writeUInt32LE(rawBuf.length, 24)
    cd.writeUInt16LE(nameBuf.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt32LE(offset, 42)

    centralParts.push(cd, nameBuf)
    offset += lh.length + nameBuf.length + compBuf.length
  }

  const cdBuf = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cdBuf.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, cdBuf, eocd])
}

function makeFakeWebpBuffer() {
  const b = Buffer.alloc(24)
  b.write('RIFF', 0, 'ascii')
  b.writeUInt32LE(16, 4)
  b.write('WEBP', 8, 'ascii')
  b.write('VP8 ', 12, 'ascii')
  return b
}

function runSelfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-seal-budgets-test-'))
  try {
    const webpBuf = makeFakeWebpBuffer()
    const attribution = {}
    for (let i = 1; i <= 200; i += 1) {
      const id = i <= 100 ? `cn-${String(i).padStart(3, '0')}` : `world-${String(i - 100).padStart(3, '0')}`
      attribution[id] = { file: `assets/must-visit/${id}.webp` }
    }
    const attrBuf = Buffer.from(JSON.stringify(attribution), 'utf8')

    // 1. Valid Web fixture
    const webAssets = path.join(tmp, 'apps', 'web', 'dist', 'assets')
    const webMv = path.join(webAssets, 'must-visit')
    const webOcr = path.join(tmp, 'apps', 'web', 'dist', 'ocr')
    fs.mkdirSync(webMv, { recursive: true })
    fs.mkdirSync(webOcr, { recursive: true })
    fs.writeFileSync(path.join(webAssets, 'index-abc123.js'), Buffer.alloc(300 * KIB))
    fs.writeFileSync(path.join(webAssets, 'index-abc123.css'), Buffer.alloc(28 * KIB))
    for (const f of BUDGETS.web.ocrExpectedFiles) {
      fs.writeFileSync(path.join(webOcr, f), Buffer.alloc(1024))
    }
    for (const id of Object.keys(attribution)) {
      fs.writeFileSync(path.join(webMv, `${id}.webp`), webpBuf)
    }
    fs.writeFileSync(path.join(webMv, 'attribution.json'), attrBuf)

    // 2. Valid Desktop-out fixture
    const dOut = path.join(tmp, 'apps', 'desktop', 'out')
    fs.mkdirSync(path.join(dOut, 'renderer', 'assets'), { recursive: true })
    fs.mkdirSync(path.join(dOut, 'renderer', 'ocr'), { recursive: true })
    fs.mkdirSync(path.join(dOut, 'main'), { recursive: true })
    fs.mkdirSync(path.join(dOut, 'preload'), { recursive: true })
    fs.writeFileSync(path.join(dOut, 'renderer', 'assets', 'index-def456.js'), Buffer.alloc(310 * KIB))
    fs.writeFileSync(path.join(dOut, 'main', 'index.js'), Buffer.alloc(260 * KIB))
    fs.writeFileSync(path.join(dOut, 'preload', 'index.js'), Buffer.alloc(2 * KIB))
    for (const f of BUDGETS.desktopOut.ocrExpectedFiles) {
      fs.writeFileSync(path.join(dOut, 'renderer', 'ocr', f), Buffer.alloc(1024))
    }

    // 3. Valid Desktop-packaged fixture
    fs.writeFileSync(path.join(tmp, 'apps', 'desktop', 'package.json'), JSON.stringify({ name: '@atlas-seal/desktop', version: '1.0.0' }))
    const relDir = path.join(tmp, 'apps', 'desktop', 'release')
    fs.mkdirSync(path.join(relDir, 'win-unpacked', 'resources'), { recursive: true })
    fs.writeFileSync(path.join(relDir, 'win-unpacked', 'resources', 'app.asar'), Buffer.alloc(1024))
    fs.writeFileSync(path.join(relDir, 'AtlasSeal-Setup-1.0.0.exe'), Buffer.alloc(1024))
    fs.writeFileSync(path.join(relDir, 'AtlasSeal-1.0.0-portable.exe'), Buffer.alloc(1024))

    // 3b. Valid macOS-packaged fixture
    const macAsarDir = path.join(relDir, 'mac-arm64', 'AtlasSeal.app', 'Contents', 'Resources')
    fs.mkdirSync(macAsarDir, { recursive: true })
    fs.writeFileSync(path.join(macAsarDir, 'app.asar'), Buffer.alloc(1024))
    fs.writeFileSync(path.join(relDir, 'AtlasSeal-1.0.0-arm64.dmg'), Buffer.alloc(1024))
    fs.writeFileSync(path.join(relDir, 'AtlasSeal-1.0.0-x64.dmg'), Buffer.alloc(1024))

    // 4. Valid Android APK fixture
    const apkDir = path.join(tmp, 'apps', 'mobile', 'android', 'app', 'build', 'outputs', 'apk', 'release')
    fs.mkdirSync(apkDir, { recursive: true })
    const zipEntries = [
      { name: 'classes.dex', data: Buffer.alloc(128 * KIB), deflate: true },
      ...BUDGETS.android.ocrExpectedFiles.map((f) => ({ name: `assets/public/ocr/${f}`, data: Buffer.alloc(1024), deflate: false })),
      ...Object.keys(attribution).map((id) => ({ name: `assets/public/assets/must-visit/${id}.webp`, data: webpBuf, deflate: false })),
      { name: 'assets/public/assets/must-visit/attribution.json', data: attrBuf, deflate: true }
    ]
    const apkPath = path.join(apkDir, 'app-release.apk')
    fs.writeFileSync(apkPath, createSyntheticZip(zipEntries))

    // Assert ALL 5 scopes pass on valid fixtures
    const passAll = runBudgetChecks({
      rootDir: tmp,
      scopes: ['web', 'desktop-out', 'desktop-packaged', 'macos', 'android']
    })
    if (!passAll.ok) {
      const fails = passAll.checks.filter((c) => !c.ok).map((c) => `${c.scope}:${c.id} (${c.actualDisplay})`)
      throw new Error(`Expected all-pass on valid fixtures, got failures: ${fails.join('; ')}`)
    }

    // Negative test 1: Web entry JS exceeds 350 KiB
    fs.writeFileSync(path.join(webAssets, 'index-abc123.js'), Buffer.alloc(351 * KIB))
    const failWebJs = runBudgetChecks({ rootDir: tmp, scopes: ['web'] })
    if (failWebJs.ok) throw new Error('Expected Web entry JS > 350 KiB to FAIL')
    fs.writeFileSync(path.join(webAssets, 'index-abc123.js'), Buffer.alloc(300 * KIB))

    // Negative test 2: Extra 4th / uncompressed OCR file
    fs.writeFileSync(path.join(webOcr, 'tesseract-core-lstm.wasm.js'), Buffer.alloc(1024))
    const failOcr = runBudgetChecks({ rootDir: tmp, scopes: ['web'] })
    if (failOcr.ok) throw new Error('Expected uncompressed 4th OCR file to FAIL')
    fs.rmSync(path.join(webOcr, 'tesseract-core-lstm.wasm.js'))

    // Negative test 2b: OCR dir exceeds 3.5 MiB ceiling
    fs.writeFileSync(path.join(webOcr, 'tesseract-core-lstm.wasm.js.gz'), Buffer.alloc(3.6 * MIB))
    const failOcrSize = runBudgetChecks({ rootDir: tmp, scopes: ['web'] })
    if (failOcrSize.ok) throw new Error('Expected OCR dir > 3.5 MiB to FAIL')
    fs.writeFileSync(path.join(webOcr, 'tesseract-core-lstm.wasm.js.gz'), Buffer.alloc(1024))

    // Negative test 3: Corrupted WebP header
    fs.writeFileSync(path.join(webMv, 'cn-001.webp'), Buffer.from('NOT_A_WEBP_HEADER'))
    const failWebp = runBudgetChecks({ rootDir: tmp, scopes: ['web'] })
    if (failWebp.ok) throw new Error('Expected corrupted WebP header to FAIL')
    fs.writeFileSync(path.join(webMv, 'cn-001.webp'), webpBuf)

    // Negative test 4: Desktop preload > 16 KiB
    fs.writeFileSync(path.join(dOut, 'preload', 'index.js'), Buffer.alloc(17 * KIB))
    const failPreload = runBudgetChecks({ rootDir: tmp, scopes: ['desktop-out'] })
    if (failPreload.ok) throw new Error('Expected Desktop preload > 16 KiB to FAIL')
    fs.writeFileSync(path.join(dOut, 'preload', 'index.js'), Buffer.alloc(2 * KIB))

    // Negative test 5: Android classes.dex uncompressed > 4.0 MiB (R8 disabled regression!)
    const bloatedDexZip = createSyntheticZip([
      { name: 'classes.dex', data: Buffer.alloc(4.1 * MIB), deflate: true },
      ...zipEntries.slice(1)
    ])
    fs.writeFileSync(apkPath, bloatedDexZip)
    const failDex = runBudgetChecks({ rootDir: tmp, scopes: ['android'] })
    if (failDex.ok) throw new Error('Expected Android classes.dex > 4.0 MiB to FAIL')

    // Negative test 6: macOS arm64 DMG exceeds 118 MiB ceiling
    const macArm64Dmg = path.join(relDir, 'AtlasSeal-1.0.0-arm64.dmg')
    fs.truncateSync(macArm64Dmg, 119 * MIB)
    const failMacDmg = runBudgetChecks({ rootDir: tmp, scopes: ['macos'] })
    if (failMacDmg.ok) throw new Error('Expected macOS arm64 DMG > 118 MiB to FAIL')
    fs.writeFileSync(macArm64Dmg, Buffer.alloc(1024))

    // Negative test 7: macOS x64 DMG missing
    const macX64Dmg = path.join(relDir, 'AtlasSeal-1.0.0-x64.dmg')
    fs.rmSync(macX64Dmg)
    const failMacMissing = runBudgetChecks({ rootDir: tmp, scopes: ['macos'] })
    if (failMacMissing.ok) throw new Error('Expected missing macOS x64 DMG to FAIL')

    console.log(
      `[check-perf-budgets] SELF-TEST PASS (${passAll.summary.passed}/${passAll.summary.total} positive checks passed; 8 negative regression checks rejected).`
    )
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

function printHumanReport(result) {
  console.log(`\n[check-perf-budgets] Scopes: ${result.scopes.join(', ')}`)
  console.log('-'.repeat(96))
  for (const c of result.checks) {
    const status = c.ok ? 'PASS' : 'FAIL'
    console.log(`[${status}] [${c.scope}] ${c.label}: ${c.actualDisplay} (budget: ${c.budgetDisplay})${c.detail ? ` — ${c.detail}` : ''}`)
  }
  console.log('-'.repeat(96))
  console.log(
    `[check-perf-budgets] ${result.ok ? 'PASS' : 'FAILED'} (${result.summary.passed}/${result.summary.total} checks passed, ${result.summary.failed} failed).`
  )
}

function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--self-test')) {
    runSelfTest()
    return
  }

  let rootDir = process.cwd()
  let apkPath = null
  const jsonMode = argv.includes('--json')
  const scopes = []

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--web') scopes.push('web')
    else if (arg === '--desktop-out') scopes.push('desktop-out')
    else if (arg === '--desktop-packaged') scopes.push('desktop-packaged')
    else if (arg === '--macos') scopes.push('macos')
    else if (arg === '--android') scopes.push('android')
    else if (arg === '--all') {
      scopes.push('web', 'desktop-out', 'desktop-packaged', 'android')
    } else if (arg === '--root' && argv[i + 1]) {
      rootDir = path.resolve(argv[++i])
    } else if (arg === '--apk' && argv[i + 1]) {
      apkPath = argv[++i]
    } else if (arg === '--json') {
      // handled above
    } else {
      console.error(`[check-perf-budgets] Unknown argument: ${arg}`)
      process.exit(2)
    }
  }

  const uniqueScopes = scopes.length > 0 ? [...new Set(scopes)] : ['web', 'desktop-out', 'desktop-packaged', 'android']
  const result = runBudgetChecks({ rootDir, scopes: uniqueScopes, apkPath })

  if (jsonMode) {
    console.log(JSON.stringify(result, null, 2))
  } else {
    printHumanReport(result)
  }

  process.exit(result.ok ? 0 : 1)
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(url.fileURLToPath(import.meta.url))
if (isEntrypoint) {
  main()
}
