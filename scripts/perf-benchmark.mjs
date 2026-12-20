#!/usr/bin/env node
/**
 * AtlasSeal Cross-Platform Performance & Size Benchmark Harness.
 *
 * Collects:
 *   1. Web & Desktop build chunk sizes (entry JS/CSS, vendors, lazy chunks, main/preload, OCR, Must-Visit)
 *   2. Packaged Windows artifacts (app.asar, NSIS Setup .exe, Portable .exe)
 *   3. Android R8 Release APK size + classes*.dex raw/compressed + OCR + 200 WebPs
 *   4. Live fused AtlasSeal.exe cold window launch ms & aggregate WorkingSet/Private RAM (3-run median,
 *      isolated temp APP_USER_DATA_DIR, graceful close, 0 orphan processes)
 *   5. Live Web Playwright cold-boot timing (DOMContentLoaded, FCP, Globe visible ms, JS heap on Globe
 *      and after navigating Must-Visit 200 gallery)
 *
 * Usage:
 *   node scripts/perf-benchmark.mjs [--runs 3] [--json] [--markdown] [--skip-live] [--skip-desktop-live] [--skip-web-live] [--out <report.json>]
 *   node scripts/perf-benchmark.mjs --self-test
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import url from 'node:url'
import { formatBytes, readZipArchive } from './check-perf-budgets.mjs'

const KIB = 1024
const MIB = 1024 * 1024

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip'
}

export function median(values) {
  const sorted = values.filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b)
  if (sorted.length === 0) return null
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(2))
}

function round2(n) {
  return typeof n === 'number' && Number.isFinite(n) ? Number(n.toFixed(2)) : null
}

function safeStat(filePath) {
  if (!fs.existsSync(filePath)) return null
  return fs.statSync(filePath).size
}

function inspectDirFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return null
  return fs
    .readdirSync(dirPath, { withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => {
      const full = path.join(dirPath, d.name)
      return { name: d.name, bytes: fs.statSync(full).size }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

function summarizeAssetBundle(assetsDir, ocrDir, mvDir) {
  const files = inspectDirFiles(assetsDir)
  if (!files) return null

  const jsFiles = files.filter((f) => f.name.endsWith('.js'))
  const cssFiles = files.filter((f) => f.name.endsWith('.css'))
  const entryJs = jsFiles.find((f) => /^index-[^/]+\.js$/i.test(f.name)) || null
  const entryCss = cssFiles.find((f) => /^index-[^/]+\.css$/i.test(f.name)) || null
  const vendorJs = jsFiles.filter((f) => /^vendor-/i.test(f.name))
  const lazyJs = jsFiles.filter((f) => f !== entryJs && !/^vendor-/i.test(f.name))
  const lazyCss = cssFiles.filter((f) => f !== entryCss)

  const ocrFiles = inspectDirFiles(ocrDir)
  const mvFiles = mvDir ? inspectDirFiles(mvDir) : null
  const mvWebps = mvFiles ? mvFiles.filter((f) => f.name.toLowerCase().endsWith('.webp')) : null

  return {
    entryJs: entryJs ? { name: entryJs.name, bytes: entryJs.bytes, kib: round2(entryJs.bytes / KIB) } : null,
    initialCss: entryCss ? { name: entryCss.name, bytes: entryCss.bytes, kib: round2(entryCss.bytes / KIB) } : null,
    vendorChunks: vendorJs.map((f) => ({ name: f.name, bytes: f.bytes, kib: round2(f.bytes / KIB) })),
    lazyJsCount: lazyJs.length,
    lazyJsTotalBytes: lazyJs.reduce((s, f) => s + f.bytes, 0),
    lazyCssCount: lazyCss.length,
    lazyCssTotalBytes: lazyCss.reduce((s, f) => s + f.bytes, 0),
    totalJsBytes: jsFiles.reduce((s, f) => s + f.bytes, 0),
    totalCssBytes: cssFiles.reduce((s, f) => s + f.bytes, 0),
    ocr: ocrFiles
      ? {
          fileCount: ocrFiles.length,
          totalBytes: ocrFiles.reduce((s, f) => s + f.bytes, 0),
          mib: round2(ocrFiles.reduce((s, f) => s + f.bytes, 0) / MIB),
          files: ocrFiles
        }
      : null,
    mustVisit: mvWebps
      ? {
          webpCount: mvWebps.length,
          webpBytes: mvWebps.reduce((s, f) => s + f.bytes, 0),
          webpMib: round2(mvWebps.reduce((s, f) => s + f.bytes, 0) / MIB)
        }
      : null
  }
}

export function collectSizeInventory(rootDir) {
  const desktopPkgPath = path.join(rootDir, 'apps', 'desktop', 'package.json')
  const version = fs.existsSync(desktopPkgPath)
    ? JSON.parse(fs.readFileSync(desktopPkgPath, 'utf8')).version
    : '1.0.0'

  const web = summarizeAssetBundle(
    path.join(rootDir, 'apps', 'web', 'dist', 'assets'),
    path.join(rootDir, 'apps', 'web', 'dist', 'ocr'),
    path.join(rootDir, 'apps', 'web', 'dist', 'assets', 'must-visit')
  )

  const desktopRenderer = summarizeAssetBundle(
    path.join(rootDir, 'apps', 'desktop', 'out', 'renderer', 'assets'),
    path.join(rootDir, 'apps', 'desktop', 'out', 'renderer', 'ocr'),
    path.join(rootDir, 'apps', 'desktop', 'out', 'renderer', 'assets', 'must-visit')
  )
  const mainJsBytes = safeStat(path.join(rootDir, 'apps', 'desktop', 'out', 'main', 'index.js'))
  const preloadJsBytes = safeStat(path.join(rootDir, 'apps', 'desktop', 'out', 'preload', 'index.js'))

  const releaseDir = path.join(rootDir, 'apps', 'desktop', 'release')
  const asarBytes = safeStat(path.join(releaseDir, 'win-unpacked', 'resources', 'app.asar'))
  const setupExeName = `AtlasSeal-Setup-${version}.exe`
  const portableExeName = `AtlasSeal-${version}-portable.exe`
  const setupExeBytes = safeStat(path.join(releaseDir, setupExeName))
  const portableExeBytes = safeStat(path.join(releaseDir, portableExeName))

  const apkPath = path.join(
    rootDir,
    'apps',
    'mobile',
    'android',
    'app',
    'build',
    'outputs',
    'apk',
    'release',
    'app-release.apk'
  )
  let android = null
  if (fs.existsSync(apkPath)) {
    const archive = readZipArchive(apkPath)
    const dexEntries = archive.entries.filter((e) => /^classes\d*\.dex$/i.test(e.name))
    const ocrEntries = archive.entries.filter((e) => e.name.startsWith('assets/public/ocr/') && !e.name.endsWith('/'))
    const mvWebps = archive.entries.filter(
      (e) => e.name.startsWith('assets/public/assets/must-visit/') && e.name.toLowerCase().endsWith('.webp')
    )
    const dexRaw = dexEntries.reduce((s, e) => s + e.uncompressedSize, 0)
    const dexComp = dexEntries.reduce((s, e) => s + e.compressedSize, 0)
    const ocrRaw = ocrEntries.reduce((s, e) => s + e.uncompressedSize, 0)
    const mvRaw = mvWebps.reduce((s, e) => s + e.uncompressedSize, 0)

    android = {
      apkBytes: archive.fileSize,
      apkMib: round2(archive.fileSize / MIB),
      dexCount: dexEntries.length,
      dexRawBytes: dexRaw,
      dexRawMib: round2(dexRaw / MIB),
      dexCompressedBytes: dexComp,
      dexCompressedMib: round2(dexComp / MIB),
      ocrFileCount: ocrEntries.length,
      ocrRawBytes: ocrRaw,
      ocrRawMib: round2(ocrRaw / MIB),
      mustVisitWebpCount: mvWebps.length,
      mustVisitRawBytes: mvRaw,
      mustVisitRawMib: round2(mvRaw / MIB)
    }
  }

  return {
    version,
    web,
    desktopOut:
      desktopRenderer || mainJsBytes !== null || preloadJsBytes !== null
        ? {
            renderer: desktopRenderer,
            mainJs: mainJsBytes !== null ? { bytes: mainJsBytes, kib: round2(mainJsBytes / KIB) } : null,
            preloadJs: preloadJsBytes !== null ? { bytes: preloadJsBytes, kib: round2(preloadJsBytes / KIB) } : null
          }
        : null,
    desktopPackaged:
      asarBytes !== null || setupExeBytes !== null || portableExeBytes !== null
        ? {
            asar: asarBytes !== null ? { bytes: asarBytes, mib: round2(asarBytes / MIB) } : null,
            setupExe: setupExeBytes !== null ? { name: setupExeName, bytes: setupExeBytes, mib: round2(setupExeBytes / MIB) } : null,
            portableExe: portableExeBytes !== null ? { name: portableExeName, bytes: portableExeBytes, mib: round2(portableExeBytes / MIB) } : null
          }
        : null,
    android
  }
}

function rmDirWithRetry(dirPath, attempts = 6) {
  for (let i = 0; i < attempts; i += 1) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true })
      return
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
    }
  }
}

function measureDesktopLiveWindows(rootDir, runs = 3) {
  if (process.platform !== 'win32') {
    return { skipped: true, reason: `Unsupported OS for Windows EXE live benchmark (${process.platform})` }
  }
  const exePath = path.join(rootDir, 'apps', 'desktop', 'release', 'win-unpacked', 'AtlasSeal.exe')
  if (!fs.existsSync(exePath)) {
    return { skipped: true, reason: `Packaged executable not found: ${exePath}` }
  }

  const psScript = `
$ErrorActionPreference = 'Stop'
$exe = $env:BENCH_EXE_PATH
$userData = $env:BENCH_USER_DATA_DIR
$settleMs = [int]$env:BENCH_SETTLE_MS
$timeoutMs = 30000
$env:APP_USER_DATA_DIR = $userData

function Get-ProcessTreeIds([int]$rootPid) {
  $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId
  $byParent = @{}
  foreach ($p in $all) {
    $ppid = [int]$p.ParentProcessId
    if (-not $byParent.ContainsKey($ppid)) { $byParent[$ppid] = New-Object System.Collections.Generic.List[int] }
    $byParent[$ppid].Add([int]$p.ProcessId)
  }
  $visited = New-Object System.Collections.Generic.HashSet[int]
  $queue = New-Object System.Collections.Generic.Queue[int]
  $null = $visited.Add($rootPid)
  $queue.Enqueue($rootPid)
  while ($queue.Count -gt 0) {
    $cur = $queue.Dequeue()
    if ($byParent.ContainsKey($cur)) {
      foreach ($child in $byParent[$cur]) {
        if ($visited.Add($child)) { $queue.Enqueue($child) }
      }
    }
  }
  return @($visited)
}

$sw = [System.Diagnostics.Stopwatch]::StartNew()
$proc = Start-Process -FilePath $exe -PassThru
$windowMs = -1
try {
  while ($sw.ElapsedMilliseconds -lt $timeoutMs) {
    $proc.Refresh()
    if ($proc.HasExited) {
      throw "AtlasSeal.exe exited prematurely with code $($proc.ExitCode)"
    }
    if ($proc.MainWindowHandle -ne [IntPtr]::Zero) {
      $windowMs = [int]$sw.ElapsedMilliseconds
      break
    }
    Start-Sleep -Milliseconds 15
  }
  if ($windowMs -lt 0) {
    throw "Timed out waiting for AtlasSeal.exe MainWindowHandle (\${timeoutMs}ms)"
  }

  Start-Sleep -Milliseconds $settleMs
  $treeIds = Get-ProcessTreeIds $proc.Id
  $procs = @(Get-Process -Id $treeIds -ErrorAction SilentlyContinue)
  $wsBytes = ($procs | Measure-Object -Property WorkingSet64 -Sum).Sum
  $privBytes = ($procs | Measure-Object -Property PrivateMemorySize64 -Sum).Sum
  $procCount = $procs.Count

  # Graceful close first
  $null = $proc.CloseMainWindow()
  $closeSw = [System.Diagnostics.Stopwatch]::StartNew()
  while ($closeSw.ElapsedMilliseconds -lt 6000) {
    $proc.Refresh()
    if ($proc.HasExited) { break }
    Start-Sleep -Milliseconds 50
  }

  # Wait briefly for Electron child processes to exit naturally after main process closes
  Start-Sleep -Milliseconds 300

  # Clean any remaining process from our spawned tree
  $allTrackedIds = @($treeIds + (Get-ProcessTreeIds $proc.Id) | Select-Object -Unique)
  $alive = @(Get-Process -Id $allTrackedIds -ErrorAction SilentlyContinue)
  if ($alive.Count -gt 0) {
    $alive | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 400
  }

  $orphans = @(Get-Process -Id $allTrackedIds -ErrorAction SilentlyContinue).Count
  $out = [ordered]@{
    windowMs = $windowMs
    workingSetMb = [Math]::Round($wsBytes / 1MB, 2)
    privateMb = [Math]::Round($privBytes / 1MB, 2)
    processCount = $procCount
    orphans = $orphans
  }
  $out | ConvertTo-Json -Compress
} catch {
  if ($proc -and -not $proc.HasExited) {
    $ids = Get-ProcessTreeIds $proc.Id
    Get-Process -Id $ids -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
  }
  throw
}
`

  const samples = []
  for (let i = 0; i < runs; i += 1) {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `atlas-seal-bench-win-${i + 1}-`))
    try {
      const res = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], {
        env: {
          ...process.env,
          BENCH_EXE_PATH: exePath,
          BENCH_USER_DATA_DIR: path.join(tmpDir, 'userData'),
          BENCH_SETTLE_MS: '1800'
        },
        timeout: 60_000,
        encoding: 'utf8'
      })
      if (res.error) throw res.error
      if (res.status !== 0) {
        throw new Error(`Desktop live run ${i + 1} failed (exit ${res.status}): ${(res.stderr || res.stdout || '').trim()}`)
      }
      const line = res.stdout.trim().split(/\r?\n/).filter(Boolean).pop()
      samples.push(JSON.parse(line))
    } finally {
      rmDirWithRetry(tmpDir)
    }
  }

  return {
    skipped: false,
    runs,
    medianWindowMs: median(samples.map((s) => s.windowMs)),
    medianWorkingSetMb: median(samples.map((s) => s.workingSetMb)),
    medianPrivateMb: median(samples.map((s) => s.privateMb)),
    maxOrphans: Math.max(...samples.map((s) => s.orphans)),
    samples
  }
}

function startStaticDistServer(distDir) {
  const rootDir = path.resolve(distDir)
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1')
      let relPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '')
      if (!relPath) relPath = 'index.html'
      const safePath = path.resolve(rootDir, relPath)
      const rel = path.relative(rootDir, safePath)
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        res.writeHead(403)
        res.end('Forbidden')
        return
      }
      let target = safePath
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        target = path.join(distDir, 'index.html')
      }
      const ext = path.extname(target).toLowerCase()
      const contentType = MIME_TYPES[ext] || 'application/octet-stream'
      try {
        const data = fs.readFileSync(target)
        res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': data.length })
        res.end(data)
      } catch {
        res.writeHead(404)
        res.end('Not found')
      }
    })
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` })
    })
  })
}

async function measureWebLivePlaywright(rootDir, runs = 3) {
  const distDir = path.join(rootDir, 'apps', 'web', 'dist')
  if (!fs.existsSync(path.join(distDir, 'index.html'))) {
    return { skipped: true, reason: `Web build not found: ${distDir}` }
  }

  let playwrightMod
  try {
    playwrightMod = await import('@playwright/test')
  } catch (err) {
    return { skipped: true, reason: `@playwright/test unavailable: ${err.message}` }
  }

  const { server, baseUrl } = await startStaticDistServer(distDir)
  const hasSystemChrome =
    !process.env.CI &&
    process.platform === 'win32' &&
    [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
    ].some((candidate) => fs.existsSync(candidate))

  let browser
  try {
    browser = await playwrightMod.chromium.launch({
      headless: true,
      ...(hasSystemChrome ? { channel: 'chrome' } : {}),
      args: ['--enable-precise-memory-info']
    })

    const samples = []
    for (let i = 0; i < runs; i += 1) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      const page = await context.newPage()
      try {
        const navStart = performance.now()
        await page.goto(baseUrl, { waitUntil: 'load', timeout: 30_000 })
        await page.getByTestId('globe-footprints-view').waitFor({ state: 'visible', timeout: 20_000 })
        await page.locator('[data-testid="globe-footprints-view"] canvas').first().waitFor({ state: 'visible', timeout: 20_000 })
        const globeVisibleMs = round2(performance.now() - navStart)

        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))

        const globeMetrics = await page.evaluate(() => {
          const nav = performance.getEntriesByType('navigation')[0]
          const fcp = performance.getEntriesByName('first-contentful-paint')[0]
          const mem = performance.memory
          return {
            domContentLoadedMs: nav ? Number((nav.domContentLoadedEventEnd - nav.startTime).toFixed(2)) : null,
            fcpMs: fcp ? Number(fcp.startTime.toFixed(2)) : null,
            usedJsHeapMb: mem ? Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null
          }
        })

        const mvStart = performance.now()
        await page.getByTestId('rail-nav-mustVisit').click()
        await page.getByTestId('must-visit-view').waitFor({ state: 'visible', timeout: 15_000 })
        await page.getByTestId('must-visit-mode-grid').click()
        const grid = page.getByTestId('must-visit-card-grid')
        await grid.waitFor({ state: 'visible', timeout: 15_000 })
        await page.waitForFunction(
          () => {
            const img = document.querySelector('[data-testid="must-visit-card-grid"] img')
            return Boolean(img && img.naturalWidth > 0)
          },
          { timeout: 15_000 }
        )
        // Scroll gently across the 200-gallery container to exercise lazy image decoding
        await page.evaluate(async () => {
          window.scrollTo(0, 1200)
          await new Promise((r) => setTimeout(r, 250))
          window.scrollTo(0, 0)
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
        })
        const mustVisitReadyMs = round2(performance.now() - mvStart)

        const mvMetrics = await page.evaluate(() => {
          const mem = performance.memory
          const imgs = Array.from(document.querySelectorAll('[data-testid="must-visit-card-grid"] img'))
          const loadedImgs = imgs.filter((img) => img.naturalWidth > 0).length
          return {
            usedJsHeapMb: mem ? Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null,
            renderedCards: imgs.length,
            decodedImages: loadedImgs
          }
        })

        samples.push({
          domContentLoadedMs: globeMetrics.domContentLoadedMs,
          fcpMs: globeMetrics.fcpMs,
          globeVisibleMs,
          globeHeapMb: globeMetrics.usedJsHeapMb,
          mustVisitReadyMs,
          mustVisitHeapMb: mvMetrics.usedJsHeapMb,
          mustVisitCards: mvMetrics.renderedCards,
          mustVisitDecodedImages: mvMetrics.decodedImages
        })
      } finally {
        await context.close()
      }
    }

    return {
      skipped: false,
      runs,
      medianDomContentLoadedMs: median(samples.map((s) => s.domContentLoadedMs)),
      medianFcpMs: median(samples.map((s) => s.fcpMs)),
      medianGlobeVisibleMs: median(samples.map((s) => s.globeVisibleMs)),
      medianGlobeHeapMb: median(samples.map((s) => s.globeHeapMb)),
      medianMustVisitReadyMs: median(samples.map((s) => s.mustVisitReadyMs)),
      medianMustVisitHeapMb: median(samples.map((s) => s.mustVisitHeapMb)),
      samples
    }
  } finally {
    if (browser) await browser.close()
    await new Promise((resolve) => server.close(() => resolve()))
  }
}

export function renderMarkdownReport(report) {
  const lines = []
  lines.push(`# AtlasSeal v${report.inventory.version} Performance & Size Benchmark`)
  lines.push('')
  lines.push(`- Timestamp: \`${report.timestamp}\``)
  lines.push(`- Platform: \`${report.host.platform}/${report.host.arch}\` (Node \`${report.host.node}\`)`)
  lines.push('')
  lines.push('## 1. Bundle & Artifact Sizes')
  lines.push('')
  lines.push('| Target | Metric | Value |')
  lines.push('| --- | --- | --- |')

  const inv = report.inventory
  if (inv.web) {
    if (inv.web.entryJs) lines.push(`| Web | Entry JS (\`${inv.web.entryJs.name}\`) | ${formatBytes(inv.web.entryJs.bytes)} (${inv.web.entryJs.bytes} B) |`)
    if (inv.web.initialCss) lines.push(`| Web | Initial CSS (\`${inv.web.initialCss.name}\`) | ${formatBytes(inv.web.initialCss.bytes)} |`)
    lines.push(`| Web | Lazy JS Chunks | ${inv.web.lazyJsCount} chunks (${formatBytes(inv.web.lazyJsTotalBytes)}) |`)
    if (inv.web.ocr) lines.push(`| Web | Offline OCR (\`dist/ocr\`) | ${formatBytes(inv.web.ocr.totalBytes)} (${inv.web.ocr.fileCount} files) |`)
    if (inv.web.mustVisit) lines.push(`| Web | Must-Visit Photos | ${formatBytes(inv.web.mustVisit.webpBytes)} (${inv.web.mustVisit.webpCount} WebPs) |`)
  } else {
    lines.push('| Web | `apps/web/dist` | *(not built)* |')
  }

  if (inv.desktopOut) {
    if (inv.desktopOut.renderer?.entryJs) {
      lines.push(`| Desktop Out | Renderer Entry JS (\`${inv.desktopOut.renderer.entryJs.name}\`) | ${formatBytes(inv.desktopOut.renderer.entryJs.bytes)} |`)
    }
    if (inv.desktopOut.mainJs) lines.push(`| Desktop Out | Main (\`out/main/index.js\`) | ${formatBytes(inv.desktopOut.mainJs.bytes)} |`)
    if (inv.desktopOut.preloadJs) lines.push(`| Desktop Out | Preload (\`out/preload/index.js\`) | ${formatBytes(inv.desktopOut.preloadJs.bytes)} |`)
    if (inv.desktopOut.renderer?.ocr) {
      lines.push(`| Desktop Out | Renderer OCR | ${formatBytes(inv.desktopOut.renderer.ocr.totalBytes)} (${inv.desktopOut.renderer.ocr.fileCount} files) |`)
    }
  } else {
    lines.push('| Desktop Out | `apps/desktop/out` | *(not built)* |')
  }

  if (inv.desktopPackaged) {
    if (inv.desktopPackaged.asar) lines.push(`| Desktop Packaged | \`app.asar\` | ${formatBytes(inv.desktopPackaged.asar.bytes)} |`)
    if (inv.desktopPackaged.setupExe) lines.push(`| Desktop Packaged | \`${inv.desktopPackaged.setupExe.name}\` | ${formatBytes(inv.desktopPackaged.setupExe.bytes)} |`)
    if (inv.desktopPackaged.portableExe) lines.push(`| Desktop Packaged | \`${inv.desktopPackaged.portableExe.name}\` | ${formatBytes(inv.desktopPackaged.portableExe.bytes)} |`)
  } else {
    lines.push('| Desktop Packaged | `apps/desktop/release` | *(not packaged)* |')
  }

  if (inv.android) {
    lines.push(`| Android Release | \`app-release.apk\` | ${formatBytes(inv.android.apkBytes)} |`)
    lines.push(`| Android Release | \`classes*.dex\` (${inv.android.dexCount} file) | ${formatBytes(inv.android.dexRawBytes)} raw / ${formatBytes(inv.android.dexCompressedBytes)} comp |`)
    lines.push(`| Android Release | \`assets/public/ocr\` | ${formatBytes(inv.android.ocrRawBytes)} (${inv.android.ocrFileCount} files) |`)
    lines.push(`| Android Release | Must-Visit Photos | ${formatBytes(inv.android.mustVisitRawBytes)} (${inv.android.mustVisitWebpCount} WebPs) |`)
  } else {
    lines.push('| Android Release | `app-release.apk` | *(not built)* |')
  }

  lines.push('')
  lines.push('## 2. Live Fused Desktop Benchmark (`AtlasSeal.exe`)')
  lines.push('')
  if (report.liveDesktop.skipped) {
    lines.push(`- Skipped: ${report.liveDesktop.reason}`)
  } else {
    lines.push(`| Metric | ${report.liveDesktop.runs}-Run Median | Individual Runs |`)
    lines.push('| --- | --- | --- |')
    lines.push(`| Cold Window Launch | **${report.liveDesktop.medianWindowMs} ms** | ${report.liveDesktop.samples.map((s) => `${s.windowMs} ms`).join(', ')} |`)
    lines.push(`| WorkingSet RAM (Tree) | **${report.liveDesktop.medianWorkingSetMb} MiB** | ${report.liveDesktop.samples.map((s) => `${s.workingSetMb} MiB`).join(', ')} |`)
    lines.push(`| Private RAM (Tree) | **${report.liveDesktop.medianPrivateMb} MiB** | ${report.liveDesktop.samples.map((s) => `${s.privateMb} MiB`).join(', ')} |`)
    lines.push(`| Orphan Processes After Close | **${report.liveDesktop.maxOrphans}** | ${report.liveDesktop.samples.map((s) => String(s.orphans)).join(', ')} |`)
  }

  lines.push('')
  lines.push('## 3. Live Web Cold-Boot & JS Heap Benchmark (Playwright Chromium)')
  lines.push('')
  if (report.liveWeb.skipped) {
    lines.push(`- Skipped: ${report.liveWeb.reason}`)
  } else {
    const fmtMs = (v) => (v === null || v === undefined ? 'N/A' : `${v} ms`)
    const fmtMb = (v) => (v === null || v === undefined ? 'N/A' : `${v} MiB`)
    lines.push(`| Metric | ${report.liveWeb.runs}-Run Median | Individual Runs |`)
    lines.push('| --- | --- | --- |')
    lines.push(`| DOMContentLoaded | **${fmtMs(report.liveWeb.medianDomContentLoadedMs)}** | ${report.liveWeb.samples.map((s) => fmtMs(s.domContentLoadedMs)).join(', ')} |`)
    lines.push(`| First Contentful Paint | **${fmtMs(report.liveWeb.medianFcpMs)}** | ${report.liveWeb.samples.map((s) => fmtMs(s.fcpMs)).join(', ')} |`)
    lines.push(`| Globe Visible (Cold Boot) | **${fmtMs(report.liveWeb.medianGlobeVisibleMs)}** | ${report.liveWeb.samples.map((s) => fmtMs(s.globeVisibleMs)).join(', ')} |`)
    lines.push(`| JS Heap (Globe View) | **${fmtMb(report.liveWeb.medianGlobeHeapMb)}** | ${report.liveWeb.samples.map((s) => fmtMb(s.globeHeapMb)).join(', ')} |`)
    lines.push(`| Must-Visit 200 Gallery Ready | **${fmtMs(report.liveWeb.medianMustVisitReadyMs)}** | ${report.liveWeb.samples.map((s) => fmtMs(s.mustVisitReadyMs)).join(', ')} |`)
    lines.push(`| JS Heap (Must-Visit 200 Gallery) | **${fmtMb(report.liveWeb.medianMustVisitHeapMb)}** | ${report.liveWeb.samples.map((s) => fmtMb(s.mustVisitHeapMb)).join(', ')} |`)
  }

  return lines.join('\n')
}

function runSelfTest() {
  if (median([500, 300, 400]) !== 400) throw new Error('Odd median failed')
  if (median([100, 200, 300, 400]) !== 250) throw new Error('Even median failed')
  if (median([]) !== null) throw new Error('Empty median failed')

  const sampleReport = {
    timestamp: '2026-12-20T00:00:00.000Z',
    host: { platform: 'win32', arch: 'x64', node: process.version },
    inventory: {
      version: '1.0.0',
      web: null,
      desktopOut: null,
      desktopPackaged: null,
      android: null
    },
    liveDesktop: { skipped: true, reason: 'self-test' },
    liveWeb: { skipped: true, reason: 'self-test' }
  }
  const md = renderMarkdownReport(sampleReport)
  if (!md.includes('# AtlasSeal v1.0.0 Performance & Size Benchmark')) {
    throw new Error('Markdown report header mismatch')
  }
  console.log('[perf-benchmark] SELF-TEST PASS (median + markdown renderer verified).')
}

async function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--self-test')) {
    runSelfTest()
    return
  }

  let rootDir = process.cwd()
  let runs = 3
  let outPath = null
  const jsonOnly = argv.includes('--json')
  const markdownOnly = argv.includes('--markdown')
  const skipLive = argv.includes('--skip-live')
  const skipDesktopLive = skipLive || argv.includes('--skip-desktop-live')
  const skipWebLive = skipLive || argv.includes('--skip-web-live')

  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root' && argv[i + 1]) rootDir = path.resolve(argv[++i])
    else if (argv[i] === '--runs' && argv[i + 1]) runs = Math.max(1, Number.parseInt(argv[++i], 10) || 3)
    else if (argv[i] === '--out' && argv[i + 1]) outPath = path.resolve(argv[++i])
  }

  const inventory = collectSizeInventory(rootDir)
  const liveDesktop = skipDesktopLive
    ? { skipped: true, reason: 'skipped via CLI flag' }
    : measureDesktopLiveWindows(rootDir, runs)
  const liveWeb = skipWebLive
    ? { skipped: true, reason: 'skipped via CLI flag' }
    : await measureWebLivePlaywright(rootDir, runs)

  const report = {
    timestamp: new Date().toISOString(),
    host: { platform: process.platform, arch: process.arch, node: process.version },
    inventory,
    liveDesktop,
    liveWeb
  }

  if (outPath) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true })
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  }

  if (jsonOnly) {
    console.log(JSON.stringify(report, null, 2))
  } else if (markdownOnly) {
    console.log(renderMarkdownReport(report))
  } else {
    console.log(renderMarkdownReport(report))
    console.log('\n```json\n' + JSON.stringify(report, null, 2) + '\n```')
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(url.fileURLToPath(import.meta.url))
if (isEntrypoint) {
  main().catch((err) => {
    console.error(`[perf-benchmark] FAILED: ${err.message}`)
    process.exit(1)
  })
}
