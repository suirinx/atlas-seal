'use strict'

const fs = require('node:fs')
const path = require('node:path')

const KEEP_LOCALE_PAKS = new Set(['zh-CN.pak', 'en-US.pak'])

/**
 * Confirmed non-imported Windows WebGPU / Vulkan SwiftShader runtime files safe to prune:
 * - PE64 import table inspection of AtlasSeal.exe (and kept DLLs) confirms ZERO static or
 *   delay-load imports on any of these files.
 * - AtlasSeal uses 2D Canvas exclusively (zero WebGL / zero WebGPU) and enables Windows
 *   CPU 2D safe-mode (`app.disableHardwareAcceleration()`) by default.
 * - Mandatory runtime & license files (d3dcompiler_47.dll, ffmpeg.dll, icudtl.dat,
 *   resources.pak, LICENSES.chromium.html, LICENSE.electron.txt, electron_wer.dll) are
 *   explicitly preserved and NEVER pruned.
 */
const PRUNE_WIN32_RUNTIME_FILES = Object.freeze([
  'dxcompiler.dll',
  'vk_swiftshader.dll',
  'vulkan-1.dll',
  'vk_swiftshader_icd.json'
])

const PROTECTED_WIN32_RUNTIME_FILES = new Set([
  'd3dcompiler_47.dll',
  'ffmpeg.dll',
  'icudtl.dat',
  'resources.pak',
  'chrome_100_percent.pak',
  'chrome_200_percent.pak',
  'v8_context_snapshot.bin',
  'snapshot_blob.bin',
  'LICENSES.chromium.html',
  'LICENSE.electron.txt',
  'electron_wer.dll'
])

/**
 * Unconditional Electron security fuse hardening applied to every packaged executable.
 * NEVER weaken EnableNodeCliInspectArguments in release builds:
 * - Packaged binary verification runs via `npm run smoke:packaged` (`APP_STEP0_PROBE=1`).
 * - Playwright business E2E runs against the exact built bundle (`out/`) via `npm run test:e2e`.
 */
const DESIRED_FUSES = Object.freeze({
  RunAsNode: false,
  EnableCookieEncryption: true,
  EnableNodeOptionsEnvironmentVariable: false,
  EnableNodeCliInspectArguments: false,
  OnlyLoadAppFromAsar: true
})

function pruneLocales(appOutDir) {
  const localesDir = path.join(appOutDir, 'locales')
  if (!fs.existsSync(localesDir)) {
    console.log('[prune-locales] Skipped: locales directory not found')
    return
  }

  const entries = fs.readdirSync(localesDir, { withFileTypes: true })
  let removedCount = 0
  let removedBytes = 0
  const keptFiles = []

  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.pak')) {
      continue
    }
    const fullPath = path.join(localesDir, entry.name)
    if (KEEP_LOCALE_PAKS.has(entry.name)) {
      keptFiles.push(entry.name)
      continue
    }
    const stat = fs.statSync(fullPath)
    fs.unlinkSync(fullPath)
    removedCount += 1
    removedBytes += stat.size
  }

  for (const required of KEEP_LOCALE_PAKS) {
    if (!keptFiles.includes(required)) {
      throw new Error(`[prune-locales] Expected locale pack missing after prune: ${required}`)
    }
  }

  const savedMiB = (removedBytes / (1024 * 1024)).toFixed(2)
  console.log(
    `[prune-locales] Removed ${removedCount} unused locale packs (${savedMiB} MiB saved); kept: ${keptFiles.sort().join(', ')}`
  )
}

function pruneUnusedRuntimeFiles(appOutDir, platform) {
  if (platform !== 'win32') {
    return
  }
  if (process.env.ATLAS_SKIP_PRUNE_RUNTIME_FILES === '1') {
    console.log('[prune-runtime] Skipped via ATLAS_SKIP_PRUNE_RUNTIME_FILES=1')
    return
  }

  let removedBytes = 0
  const removedFiles = []

  for (const fileName of PRUNE_WIN32_RUNTIME_FILES) {
    if (PROTECTED_WIN32_RUNTIME_FILES.has(fileName)) {
      throw new Error(`[prune-runtime] Refusing to prune protected runtime file: ${fileName}`)
    }
    const fullPath = path.join(appOutDir, fileName)
    if (!fs.existsSync(fullPath)) {
      continue
    }
    const stat = fs.statSync(fullPath)
    if (!stat.isFile()) {
      continue
    }
    fs.unlinkSync(fullPath)
    removedBytes += stat.size
    removedFiles.push(fileName)
  }

  const savedMiB = (removedBytes / (1024 * 1024)).toFixed(2)
  console.log(
    `[prune-runtime] Removed ${removedFiles.length} unused win32 shader/Vulkan runtime file(s) (${savedMiB} MiB saved): ${removedFiles.join(', ') || 'none'}`
  )
}

function loadFusesModule() {
  try {
    return require('@electron/fuses')
  } catch {
    return null
  }
}

function resolveElectronBinaryPath(context) {
  const appOutDir = context.appOutDir
  const platform = context.electronPlatformName || process.platform
  const packager = context.packager || {}
  const appInfo = packager.appInfo || {}
  const productFilename = appInfo.productFilename || 'AtlasSeal'
  const executableName =
    (packager.platformSpecificBuildOptions && packager.platformSpecificBuildOptions.executableName) ||
    (packager.config && packager.config.executableName) ||
    productFilename

  const candidates =
    platform === 'darwin' || platform === 'mas'
      ? [path.join(appOutDir, `${productFilename}.app`)]
      : platform === 'win32'
        ? [path.join(appOutDir, `${executableName}.exe`), path.join(appOutDir, `${productFilename}.exe`)]
        : [path.join(appOutDir, executableName), path.join(appOutDir, productFilename.toLowerCase())]

  return candidates.find((candidate) => fs.existsSync(candidate)) || null
}

async function applyElectronFuses(context) {
  const fusesModule = loadFusesModule()
  if (!fusesModule || typeof fusesModule.flipFuses !== 'function') {
    throw new Error(
      '[electron-fuses] @electron/fuses is mandatory; refusing to package an unhardened binary.'
    )
  }

  const binaryPath = resolveElectronBinaryPath(context)
  if (!binaryPath) {
    throw new Error('[electron-fuses] Packaged Electron executable not found in appOutDir')
  }

  const { flipFuses, getCurrentFuseWire, FuseVersion, FuseV1Options } = fusesModule
  if (typeof getCurrentFuseWire !== 'function') {
    throw new Error('[electron-fuses] getCurrentFuseWire is unavailable; cannot verify applied fuses')
  }

  const platform = context.electronPlatformName || process.platform
  const fuseConfig = {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: platform === 'darwin' && context.arch === 3
  }
  for (const [name, value] of Object.entries(DESIRED_FUSES)) {
    fuseConfig[FuseV1Options[name]] = value
  }

  await flipFuses(binaryPath, fuseConfig)

  const wire = await getCurrentFuseWire(binaryPath)
  const ENABLE = 49
  const DISABLE = 48
  const mismatched = []
  for (const [name, value] of Object.entries(DESIRED_FUSES)) {
    const state = wire[FuseV1Options[name]]
    if (state !== (value ? ENABLE : DISABLE)) {
      mismatched.push(name)
    }
  }
  if (mismatched.length > 0) {
    throw new Error(`[electron-fuses] Fuse verification failed for: ${mismatched.join(', ')}`)
  }

  console.log(
    `[electron-fuses] Locked 5/5 fuses on ${path.basename(binaryPath)}: ${Object.entries(DESIRED_FUSES)
      .map(([name, value]) => `${name}=${value}`)
      .join(', ')}`
  )
}

module.exports = async function afterPack(context) {
  const appOutDir = context && context.appOutDir
  if (!appOutDir || typeof appOutDir !== 'string') {
    throw new Error('[prune-locales] Missing context.appOutDir')
  }

  const platform = context.electronPlatformName || process.platform
  pruneLocales(appOutDir)
  pruneUnusedRuntimeFiles(appOutDir, platform)
  await applyElectronFuses(context)
}

module.exports.KEEP_LOCALE_PAKS = KEEP_LOCALE_PAKS
module.exports.PRUNE_WIN32_RUNTIME_FILES = PRUNE_WIN32_RUNTIME_FILES
module.exports.PROTECTED_WIN32_RUNTIME_FILES = PROTECTED_WIN32_RUNTIME_FILES
module.exports.DESIRED_FUSES = DESIRED_FUSES
module.exports.pruneUnusedRuntimeFiles = pruneUnusedRuntimeFiles
module.exports.resolveElectronBinaryPath = resolveElectronBinaryPath
