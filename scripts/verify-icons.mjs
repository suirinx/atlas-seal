#!/usr/bin/env node
/**
 * Config-driven multi-platform icon asset verifier (Windows ICO/PNG + macOS ICNS + Android Adaptive/Mipmaps).
 * Zero external dependencies.
 *
 * Usage:
 *   node scripts/verify-icons.mjs [--root <dir>] [--desktop] [--android] [--require-monochrome]
 *   node scripts/verify-icons.mjs --self-test
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const REQUIRED_ICO_SIZES = [16, 24, 32, 48, 64, 128, 256]
const REQUIRED_ICNS_CHUNKS = ['ic07', 'ic08', 'ic09', 'ic10']
const ICNS_PNG_CHUNK_SIZES = {
  icp4: 16,
  icp5: 32,
  ic11: 32,
  ic12: 64,
  ic07: 128,
  ic13: 256,
  ic08: 256,
  ic14: 512,
  ic09: 512,
  ic10: 1024
}
const ICNS_MAGIC = Buffer.from('icns', 'ascii')
const EXPECTED_MIPMAPS = [
  { dir: 'mipmap-mdpi', size: 48 },
  { dir: 'mipmap-hdpi', size: 72 },
  { dir: 'mipmap-xhdpi', size: 96 },
  { dir: 'mipmap-xxhdpi', size: 144 },
  { dir: 'mipmap-xxxhdpi', size: 192 }
]
const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

export function parsePngHeader(buf, label, errors) {
  if (buf.length < 29 || !buf.subarray(0, 8).equals(PNG_SIG)) {
    errors.push(`${label}: invalid PNG signature`)
    return null
  }
  if (buf.subarray(12, 16).toString('ascii') !== 'IHDR') {
    errors.push(`${label}: missing IHDR chunk`)
    return null
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25]
  }
}

export function parseWebpDimensions(buf, label, errors) {
  if (
    buf.length < 30 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    errors.push(`${label}: invalid RIFF/WEBP header`)
    return null
  }
  const chunk = buf.subarray(12, 16).toString('ascii')
  if (chunk === 'VP8X') {
    return {
      width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
      height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16))
    }
  }
  if (chunk === 'VP8L') {
    const b0 = buf[21]
    const b1 = buf[22]
    const b2 = buf[23]
    const b3 = buf[24]
    return {
      width: 1 + (((b1 & 0x3f) << 8) | b0),
      height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6))
    }
  }
  if (chunk === 'VP8 ') {
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff
    }
  }
  errors.push(`${label}: unsupported WEBP chunk '${chunk}'`)
  return null
}

export function computePathDataBounds(d) {
  const tokens = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []
  let i = 0
  let cmd = ''
  let cx = 0
  let cy = 0
  let sx = 0
  let sy = 0
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  const touch = (x, y) => {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const num = () => Number.parseFloat(tokens[i++])

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++]
      if (cmd === 'Z' || cmd === 'z') {
        cx = sx
        cy = sy
        continue
      }
    }
    switch (cmd) {
      case 'M':
        cx = num(); cy = num(); sx = cx; sy = cy; touch(cx, cy); cmd = 'L'; break
      case 'm':
        cx += num(); cy += num(); sx = cx; sy = cy; touch(cx, cy); cmd = 'l'; break
      case 'L':
        cx = num(); cy = num(); touch(cx, cy); break
      case 'l':
        cx += num(); cy += num(); touch(cx, cy); break
      case 'H':
        cx = num(); touch(cx, cy); break
      case 'h':
        cx += num(); touch(cx, cy); break
      case 'V':
        cy = num(); touch(cx, cy); break
      case 'v':
        cy += num(); touch(cx, cy); break
      case 'C': {
        const x1 = num(); const y1 = num()
        const x2 = num(); const y2 = num()
        cx = num(); cy = num()
        touch(x1, y1); touch(x2, y2); touch(cx, cy); break
      }
      case 'c': {
        const x1 = cx + num(); const y1 = cy + num()
        const x2 = cx + num(); const y2 = cy + num()
        cx += num(); cy += num()
        touch(x1, y1); touch(x2, y2); touch(cx, cy); break
      }
      case 'Q': {
        const x1 = num(); const y1 = num()
        cx = num(); cy = num(); touch(x1, y1); touch(cx, cy); break
      }
      case 'q': {
        const x1 = cx + num(); const y1 = cy + num()
        cx += num(); cy += num(); touch(x1, y1); touch(cx, cy); break
      }
      case 'S': {
        const x2 = num(); const y2 = num()
        cx = num(); cy = num(); touch(x2, y2); touch(cx, cy); break
      }
      case 's': {
        const x2 = cx + num(); const y2 = cy + num()
        cx += num(); cy += num(); touch(x2, y2); touch(cx, cy); break
      }
      case 'T':
        cx = num(); cy = num(); touch(cx, cy); break
      case 't':
        cx += num(); cy += num(); touch(cx, cy); break
      case 'A': {
        const rx = num(); const ry = num()
        num(); num(); num()
        const nx = num(); const ny = num()
        touch(nx, ny)
        if (rx > 0 && ry > 0) touch((cx + nx) / 2, (cy + ny) / 2)
        cx = nx; cy = ny; break
      }
      case 'a': {
        num(); num(); num(); num(); num()
        cx += num(); cy += num(); touch(cx, cy); break
      }
      default:
        i += 1
        break
    }
  }
  return { minX, minY, maxX, maxY }
}

export function verifyDesktopIcons(resourcesDir, errors) {
  const icoPath = path.join(resourcesDir, 'icon.ico')
  const pngPath = path.join(resourcesDir, 'icon.png')

  if (!fs.existsSync(icoPath)) {
    errors.push(`Missing desktop icon: ${icoPath}`)
  } else {
    const ico = fs.readFileSync(icoPath)
    if (ico.length < 22) {
      errors.push('icon.ico is too small')
    } else {
      const reserved = ico.readUInt16LE(0)
      const type = ico.readUInt16LE(2)
      const count = ico.readUInt16LE(4)
      if (reserved !== 0 || type !== 1) {
        errors.push(`icon.ico invalid header (reserved=${reserved}, type=${type})`)
      }
      const foundSizes = new Set()
      for (let idx = 0; idx < count; idx += 1) {
        const off = 6 + idx * 16
        if (off + 16 > ico.length) {
          errors.push(`icon.ico truncated directory entry #${idx}`)
          break
        }
        const w = ico[off] === 0 ? 256 : ico[off]
        const h = ico[off + 1] === 0 ? 256 : ico[off + 1]
        const byteSize = ico.readUInt32LE(off + 8)
        const imgOffset = ico.readUInt32LE(off + 12)
        if (w !== h) errors.push(`icon.ico entry #${idx} is non-square (${w}x${h})`)
        if (imgOffset + byteSize > ico.length) {
          errors.push(`icon.ico entry #${idx} extends past EOF`)
          continue
        }
        foundSizes.add(w)
        const slice = ico.subarray(imgOffset, imgOffset + byteSize)
        if (slice.length >= 8 && slice.subarray(0, 8).equals(PNG_SIG)) {
          const hdr = parsePngHeader(slice, `icon.ico[${w}px]`, errors)
          if (hdr) {
            if (hdr.width !== w || hdr.height !== h) {
              errors.push(`icon.ico[${w}px] PNG IHDR mismatch (${hdr.width}x${hdr.height})`)
            }
            if (hdr.colorType !== 6 || hdr.bitDepth !== 8) {
              errors.push(`icon.ico[${w}px] PNG must be 8-bit RGBA (got colorType=${hdr.colorType}, bitDepth=${hdr.bitDepth})`)
            }
          }
        }
      }
      const missing = REQUIRED_ICO_SIZES.filter((s) => !foundSizes.has(s))
      if (missing.length > 0) {
        errors.push(`icon.ico missing required sizes: [${missing.join(', ')}] (found: [${[...foundSizes].sort((a, b) => a - b).join(', ')}])`)
      }
    }
  }

  if (!fs.existsSync(pngPath)) {
    errors.push(`Missing desktop PNG icon: ${pngPath}`)
  } else {
    const hdr = parsePngHeader(fs.readFileSync(pngPath), 'resources/icon.png', errors)
    if (hdr) {
      if (hdr.width !== hdr.height || hdr.width < 256) {
        errors.push(`resources/icon.png must be square >= 256px (got ${hdr.width}x${hdr.height})`)
      }
      if (hdr.colorType !== 6 || hdr.bitDepth !== 8) {
        errors.push(`resources/icon.png must be 8-bit RGBA`)
      }
    }
  }

  const icnsPath = path.join(resourcesDir, 'icon.icns')
  if (!fs.existsSync(icnsPath)) {
    errors.push(`Missing macOS ICNS icon: ${icnsPath}`)
  } else {
    verifyIcnsBuffer(fs.readFileSync(icnsPath), 'resources/icon.icns', errors)
  }
}

export function verifyIcnsBuffer(buf, label, errors) {
  if (buf.length < 16 || !buf.subarray(0, 4).equals(ICNS_MAGIC)) {
    errors.push(`${label}: invalid ICNS magic header`)
    return
  }
  const declaredLen = buf.readUInt32BE(4)
  if (declaredLen !== buf.length) {
    errors.push(`${label}: header length (${declaredLen}) does not match file size (${buf.length})`)
    return
  }

  const foundChunks = new Set()
  let off = 8
  while (off + 8 <= buf.length) {
    const chunkType = buf.subarray(off, off + 4).toString('ascii')
    const chunkLen = buf.readUInt32BE(off + 4)
    if (chunkLen < 8 || off + chunkLen > buf.length) {
      errors.push(`${label}: truncated or invalid chunk '${chunkType}' (len=${chunkLen} at offset=${off})`)
      break
    }
    foundChunks.add(chunkType)
    const expectedDim = ICNS_PNG_CHUNK_SIZES[chunkType]
    if (expectedDim) {
      const payload = buf.subarray(off + 8, off + chunkLen)
      const hdr = parsePngHeader(payload, `${label}[${chunkType}]`, errors)
      if (hdr) {
        if (hdr.width !== expectedDim || hdr.height !== expectedDim) {
          errors.push(
            `${label}[${chunkType}] expected ${expectedDim}x${expectedDim} PNG, got ${hdr.width}x${hdr.height}`
          )
        }
        if (hdr.colorType !== 6 || hdr.bitDepth !== 8) {
          errors.push(
            `${label}[${chunkType}] PNG must be 8-bit RGBA (got colorType=${hdr.colorType}, bitDepth=${hdr.bitDepth})`
          )
        }
      }
    }
    off += chunkLen
  }

  if (off !== buf.length) {
    errors.push(`${label}: trailing bytes after last ICNS chunk (offset=${off}, length=${buf.length})`)
  }

  const missingChunks = REQUIRED_ICNS_CHUNKS.filter((c) => !foundChunks.has(c))
  if (missingChunks.length > 0) {
    errors.push(
      `${label}: missing required PNG chunk(s): [${missingChunks.join(', ')}] (found: [${[...foundChunks].sort().join(', ')}])`
    )
  }
}

export function verifyAndroidIcons(resDir, errors, { requireMonochrome = false } = {}) {
  const checkVector = (rel, { requireSafeZone = false, checkMono = false } = {}) => {
    const full = path.join(resDir, ...rel.split('/'))
    if (!fs.existsSync(full)) {
      errors.push(`Missing Android vector drawable: ${rel}`)
      return
    }
    const xml = fs.readFileSync(full, 'utf8')
    if (!/android:width="108dp"/.test(xml) || !/android:height="108dp"/.test(xml)) {
      errors.push(`${rel} must be 108dp x 108dp`)
    }
    if (!/android:viewportWidth="108"/.test(xml) || !/android:viewportHeight="108"/.test(xml)) {
      errors.push(`${rel} must use 108x108 viewport`)
    }
    if (requireSafeZone) {
      const pathMatches = [...xml.matchAll(/android:pathData="([^"]+)"/g)]
      if (pathMatches.length === 0) {
        errors.push(`${rel} has no pathData elements`)
      }
      for (const m of pathMatches) {
        const b = computePathDataBounds(m[1])
        if (b.minX < 21 || b.maxX > 87 || b.minY < 21 || b.maxY > 87) {
          errors.push(
            `${rel} path exceeds 66dp safe zone [21,87]: (${b.minX.toFixed(1)},${b.minY.toFixed(1)})..(${b.maxX.toFixed(1)},${b.maxY.toFixed(1)})`
          )
        }
      }
    }
    if (checkMono) {
      const colors = [
        ...[...xml.matchAll(/android:fillColor="([^"]+)"/g)].map((m) => m[1].toUpperCase()),
        ...[...xml.matchAll(/android:strokeColor="([^"]+)"/g)].map((m) => m[1].toUpperCase())
      ]
      for (const c of colors) {
        if (c !== '#FFFFFF' && c !== '#FFFFFFFF' && c !== '#00000000') {
          errors.push(`${rel} monochrome color must be #FFFFFF or transparent, got ${c}`)
        }
      }
    }
  }

  checkVector('drawable/ic_launcher_background.xml')
  checkVector('drawable/ic_launcher_foreground.xml', { requireSafeZone: true })
  const monoPath = path.join(resDir, 'drawable', 'ic_launcher_monochrome.xml')
  if (requireMonochrome || fs.existsSync(monoPath)) {
    checkVector('drawable/ic_launcher_monochrome.xml', { requireSafeZone: true, checkMono: true })
  }

  for (const anydpi of ['ic_launcher.xml', 'ic_launcher_round.xml']) {
    const p = path.join(resDir, 'mipmap-anydpi-v26', anydpi)
    if (!fs.existsSync(p)) {
      errors.push(`Missing mipmap-anydpi-v26/${anydpi}`)
    } else {
      const text = fs.readFileSync(p, 'utf8')
      if (!text.includes('@drawable/ic_launcher_background') || !text.includes('@drawable/ic_launcher_foreground')) {
        errors.push(`mipmap-anydpi-v26/${anydpi} missing background/foreground references`)
      }
    }
  }

  for (const { dir, size } of EXPECTED_MIPMAPS) {
    for (const baseName of ['ic_launcher', 'ic_launcher_round']) {
      const webpPath = path.join(resDir, dir, `${baseName}.webp`)
      const pngPath = path.join(resDir, dir, `${baseName}.png`)
      const foundPath = fs.existsSync(webpPath) ? webpPath : fs.existsSync(pngPath) ? pngPath : null
      if (!foundPath) {
        errors.push(`Missing Android mipmap: ${dir}/${baseName}.(webp|png)`)
        continue
      }
      const buf = fs.readFileSync(foundPath)
      const label = `${dir}/${path.basename(foundPath)}`
      const dims = foundPath.endsWith('.webp')
        ? parseWebpDimensions(buf, label, errors)
        : parsePngHeader(buf, label, errors)
      if (dims && (dims.width !== size || dims.height !== size)) {
        errors.push(`${label} expected ${size}x${size}, got ${dims.width}x${dims.height}`)
      }
    }
  }
}

function runSelfTest() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-icons-test-'))
  try {
    // Test safe-zone bounds detection
    const safe = computePathDataBounds('M30,30 L78,30 L78,78 L30,78 Z')
    const unsafe = computePathDataBounds('M10,10 L98,98 Z')
    if (safe.minX < 21 || safe.maxX > 87 || unsafe.minX >= 21) {
      throw new Error('computePathDataBounds self-test failed')
    }

    // Test invalid ICO & ICNS rejection
    const badRes = path.join(tmp, 'desktop', 'resources')
    fs.mkdirSync(badRes, { recursive: true })
    fs.writeFileSync(path.join(badRes, 'icon.ico'), Buffer.from('not-an-ico'))
    fs.writeFileSync(path.join(badRes, 'icon.icns'), Buffer.from('not-an-icns'))
    const errs = []
    verifyDesktopIcons(badRes, errs)
    if (errs.length === 0) {
      throw new Error('verifyDesktopIcons failed to reject invalid ICO/ICNS')
    }
    if (!errs.some((e) => e.includes('icon.icns'))) {
      throw new Error('verifyDesktopIcons failed to reject invalid ICNS')
    }

    // Test valid synthetic ICNS acceptance
    const makeFakePng = (dim) => {
      const b = Buffer.alloc(33)
      PNG_SIG.copy(b, 0)
      b.writeUInt32BE(13, 8)
      b.write('IHDR', 12, 'ascii')
      b.writeUInt32BE(dim, 16)
      b.writeUInt32BE(dim, 20)
      b[24] = 8
      b[25] = 6
      return b
    }
    const icnsParts = []
    for (const chunkType of REQUIRED_ICNS_CHUNKS) {
      const png = makeFakePng(ICNS_PNG_CHUNK_SIZES[chunkType])
      const hdr = Buffer.alloc(8)
      hdr.write(chunkType, 0, 'ascii')
      hdr.writeUInt32BE(8 + png.length, 4)
      icnsParts.push(hdr, png)
    }
    const body = Buffer.concat(icnsParts)
    const fileHdr = Buffer.alloc(8)
    fileHdr.write('icns', 0, 'ascii')
    fileHdr.writeUInt32BE(8 + body.length, 4)
    const goodIcnsErrs = []
    verifyIcnsBuffer(Buffer.concat([fileHdr, body]), 'synthetic.icns', goodIcnsErrs)
    if (goodIcnsErrs.length > 0) {
      throw new Error(`verifyIcnsBuffer rejected valid synthetic ICNS: ${goodIcnsErrs.join('; ')}`)
    }

    console.log('[verify-icons] SELF-TEST PASS (safe-zone math + ICO & ICNS validation verified).')
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--self-test')) {
    runSelfTest()
    return
  }

  let rootDir = process.cwd()
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--root' && argv[i + 1]) {
      rootDir = path.resolve(argv[i + 1])
      i += 1
    }
  }

  const explicitDesktop = argv.includes('--desktop')
  const explicitAndroid = argv.includes('--android')
  const requireMonochrome = argv.includes('--require-monochrome')

  const desktopCandidates = [
    path.join(rootDir, 'desktop', 'resources'),
    path.join(rootDir, 'apps', 'desktop', 'resources')
  ]
  const androidCandidates = [
    path.join(rootDir, 'android', 'app', 'src', 'main', 'res'),
    path.join(rootDir, 'apps', 'mobile', 'android', 'app', 'src', 'main', 'res')
  ]

  const desktopDir = desktopCandidates.find((d) => fs.existsSync(d))
  const androidDir = androidCandidates.find((d) => fs.existsSync(d))

  const errors = []
  const checked = []

  if (explicitDesktop || (!explicitAndroid && desktopDir)) {
    if (!desktopDir) {
      errors.push('Desktop resources directory not found')
    } else {
      verifyDesktopIcons(desktopDir, errors)
      checked.push(`desktop(${path.relative(rootDir, desktopDir) || '.'})`)
    }
  }

  if (explicitAndroid || (!explicitDesktop && androidDir)) {
    if (!androidDir) {
      errors.push('Android res directory not found')
    } else {
      verifyAndroidIcons(androidDir, errors, { requireMonochrome })
      checked.push(`android(${path.relative(rootDir, androidDir) || '.'})`)
    }
  }

  if (checked.length === 0 && errors.length === 0) {
    errors.push(`No desktop/android icon resource directories found under ${rootDir}`)
  }

  if (errors.length > 0) {
    console.error(`[verify-icons] FAILED (${errors.length} error(s)):`)
    for (const err of errors) console.error(`  - ${err}`)
    process.exit(1)
  }

  console.log(`[verify-icons] PASS (${checked.join(', ')}).`)
}

main()
