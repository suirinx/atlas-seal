'use strict'

const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

function resolvePackagedPaths() {
  const releaseRoot = path.resolve(__dirname, '..', 'release')
  if (process.platform === 'darwin') {
    let appBundlePath = process.env.APP_APP_BUNDLE_PATH || ''
    if (!appBundlePath && process.env.APP_UNPACKED_DIR) {
      appBundlePath = process.env.APP_UNPACKED_DIR.endsWith('.app')
        ? process.env.APP_UNPACKED_DIR
        : path.join(process.env.APP_UNPACKED_DIR, 'AtlasSeal.app')
    }
    if (!appBundlePath) {
      const candidates =
        process.arch === 'x64'
          ? [
              path.join(releaseRoot, 'mac', 'AtlasSeal.app'),
              path.join(releaseRoot, 'mac-arm64', 'AtlasSeal.app')
            ]
          : [
              path.join(releaseRoot, 'mac-arm64', 'AtlasSeal.app'),
              path.join(releaseRoot, 'mac', 'AtlasSeal.app')
            ]
      appBundlePath = candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0]
    }
    return {
      exePath:
        process.env.APP_EXE_PATH || path.join(appBundlePath, 'Contents', 'MacOS', 'AtlasSeal'),
      asarPath: path.join(appBundlePath, 'Contents', 'Resources', 'app.asar'),
      packHint: 'npm --workspace apps/desktop run pack:mac:dir` (or `dist:mac`)'
    }
  }

  const unpackedDir =
    process.env.APP_UNPACKED_DIR || path.join(releaseRoot, 'win-unpacked')
  return {
    exePath: process.env.APP_EXE_PATH || path.join(unpackedDir, 'AtlasSeal.exe'),
    asarPath: path.join(unpackedDir, 'resources', 'app.asar'),
    packHint: 'npm run pack:dir'
  }
}

const { exePath, asarPath, packHint } = resolvePackagedPaths()

const REQUIRED_ASAR_ENTRIES = [
  'out/main/index.js',
  'out/preload/index.js',
  'out/renderer/index.html',
  'out/renderer/error.html',
  'out/renderer/assets/must-visit/attribution.json',
  'out/renderer/ocr/eng.traineddata.gz',
  'out/renderer/ocr/tesseract-core-lstm.wasm.js.gz'
]
const MAX_ASAR_HEADER_BYTES = 64 * 1024 * 1024

function readAsarHeaderSync(filePath) {
  const fd = fs.openSync(filePath, 'r')
  try {
    const stat = fs.fstatSync(fd)
    if (!stat.isFile() || stat.size < 16) {
      throw new Error(`Invalid or truncated ASAR archive: ${filePath}`)
    }
    const sizeBuf = Buffer.alloc(8)
    if (fs.readSync(fd, sizeBuf, 0, 8, 0) !== 8 || sizeBuf.readUInt32LE(0) !== 4) {
      throw new Error(`Malformed ASAR header prefix: ${filePath}`)
    }
    const headerPickleSize = sizeBuf.readUInt32LE(4)
    if (headerPickleSize < 8 || headerPickleSize > MAX_ASAR_HEADER_BYTES || 8 + headerPickleSize > stat.size) {
      throw new Error(`Invalid ASAR header size (${headerPickleSize}): ${filePath}`)
    }
    const headerBuf = Buffer.alloc(headerPickleSize)
    if (fs.readSync(fd, headerBuf, 0, headerPickleSize, 8) !== headerPickleSize) {
      throw new Error(`Unable to read full ASAR header: ${filePath}`)
    }
    const payloadSize = headerBuf.readUInt32LE(0)
    const pickleHeaderSize = headerBuf.length - payloadSize
    const jsonByteLen = headerBuf.readInt32LE(pickleHeaderSize)
    const jsonStart = pickleHeaderSize + 4
    const header = JSON.parse(headerBuf.toString('utf8', jsonStart, jsonStart + jsonByteLen))
    if (!header || typeof header !== 'object' || !header.files) {
      throw new Error(`ASAR header missing root files map: ${filePath}`)
    }
    return { header, dataOffset: 8 + headerPickleSize, archiveBytes: stat.size }
  } finally {
    fs.closeSync(fd)
  }
}

function verifyAsarEntries(filePath, requiredEntries) {
  const { header, dataOffset, archiveBytes } = readAsarHeaderSync(filePath)
  for (const rel of requiredEntries) {
    let node = header
    for (const seg of rel.split('/')) {
      if (!node || !node.files || !Object.prototype.hasOwnProperty.call(node.files, seg)) {
        throw new Error(`Required ASAR entry missing: ${rel}`)
      }
      node = node.files[seg]
    }
    if (typeof node.size !== 'number' || node.size <= 0) {
      throw new Error(`Required ASAR entry empty: ${rel}`)
    }
    if (node.unpacked !== true) {
      const off = Number(node.offset)
      if (!Number.isInteger(off) || off < 0 || dataOffset + off + node.size > archiveBytes) {
        throw new Error(`Required ASAR entry out of bounds: ${rel}`)
      }
    }
  }
  return archiveBytes
}

if (!fs.existsSync(exePath)) {
  console.error(`[smoke-packaged] Packaged executable not found: ${exePath}`)
  console.error(`[smoke-packaged] Run \`${packHint}\` first.`)
  process.exit(1)
}
if (!fs.existsSync(asarPath)) {
  console.error(`[smoke-packaged] Packaged ASAR archive not found: ${asarPath}`)
  process.exit(1)
}

const asarBytes = verifyAsarEntries(asarPath, REQUIRED_ASAR_ENTRIES)

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-seal-step0-'))
const outPath = path.join(tempDir, 'step0-probe.json')
const userDataDir = path.join(tempDir, 'userData')

try {
  const result = spawnSync(exePath, [], {
    env: {
      ...process.env,
      APP_STEP0_PROBE: '1',
      APP_STEP0_OUT: outPath,
      APP_USER_DATA_DIR: userDataDir
    },
    timeout: 60000,
    encoding: 'utf-8'
  })

  if (result.error) {
    throw result.error
  }
  if (result.status !== 0) {
    throw new Error(
      `Packaged Step 0 probe exited with code ${result.status}\nstderr: ${result.stderr || ''}`
    )
  }
  if (!fs.existsSync(outPath)) {
    throw new Error(`Step 0 probe did not produce output file: ${outPath}`)
  }

  const report = JSON.parse(fs.readFileSync(outPath, 'utf-8'))
  console.log(JSON.stringify({ ...report, asarBytes, asarEntriesVerified: REQUIRED_ASAR_ENTRIES.length }, null, 2))

  const requiredFlags = ['ok', 'isPackaged', 'nodeSqliteAvailable', 'walOk', 'vacuumIntoOk', 'integrityOk', 'storeOk']
  for (const key of requiredFlags) {
    if (report[key] !== true) {
      throw new Error(`Step 0 probe assertion failed: ${key}=${String(report[key])}`)
    }
  }
} finally {
  fs.rmSync(tempDir, { recursive: true, force: true })
}
