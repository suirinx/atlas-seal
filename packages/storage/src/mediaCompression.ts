const textEncoder = new TextEncoder()

export interface CompressedImageResult {
  bytes: Uint8Array
  mimeType: string
  width: number
  height: number
  sha256: string
}

/**
 * Copies any Uint8Array view into an ArrayBuffer-backed Uint8Array so TypeScript 5.9+
 * and Web Crypto `BufferSource` checks always pass cleanly across Node, Electron, and WebView.
 */
function toArrayBufferView(input: Uint8Array | ArrayBuffer | string): Uint8Array<ArrayBuffer> {
  if (typeof input === 'string') {
    const encoded = textEncoder.encode(input)
    const copy = new Uint8Array(new ArrayBuffer(encoded.byteLength))
    copy.set(encoded)
    return copy
  }
  const view = input instanceof ArrayBuffer ? new Uint8Array(input) : input
  const copy = new Uint8Array(new ArrayBuffer(view.byteLength))
  copy.set(view)
  return copy
}

/**
 * Computes lowercase hex SHA-256 digest via Web Crypto API.
 */
export async function computeSha256Hex(input: Uint8Array | ArrayBuffer | string): Promise<string> {
  const bytes = toArrayBufferView(input)
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Best-effort binary header dimension & mimeType detector for environments without DOM canvas (e.g. Node/Vitest).
 */
function sniffImageMetadata(bytes: Uint8Array): { width: number; height: number; mimeType: string | null } {
  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width@16, height@20 (big-endian uint32)
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    return {
      width: view.getUint32(16, false),
      height: view.getUint32(20, false),
      mimeType: 'image/png'
    }
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15])
    if (chunk === 'VP8X' && bytes.length >= 30) {
      const width = 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16))
      const height = 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16))
      return { width, height, mimeType: 'image/webp' }
    }
    if (chunk === 'VP8 ' && bytes.length >= 30) {
      const width = (bytes[26] | (bytes[27] << 8)) & 0x3fff
      const height = (bytes[28] | (bytes[29] << 8)) & 0x3fff
      return { width, height, mimeType: 'image/webp' }
    }
    if (chunk === 'VP8L' && bytes.length >= 25) {
      const bits = bytes[21] | (bytes[22] << 8) | (bytes[23] << 16) | (bytes[24] << 24)
      const width = (bits & 0x3fff) + 1
      const height = ((bits >> 14) & 0x3fff) + 1
      return { width, height, mimeType: 'image/webp' }
    }
    return { width: 0, height: 0, mimeType: 'image/webp' }
  }

  // JPEG: FF D8 ... SOF0 (FF C0) / SOF2 (FF C2)
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2
    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1
        continue
      }
      const marker = bytes[offset + 1]
      if (marker === 0xd9 || marker === 0xda) break
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        offset += 2
        continue
      }
      const segmentLen = (bytes[offset + 2] << 8) | bytes[offset + 3]
      if (segmentLen < 2) break
      if (
        (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) &&
        offset + 9 <= bytes.length
      ) {
        const height = (bytes[offset + 5] << 8) | bytes[offset + 6]
        const width = (bytes[offset + 7] << 8) | bytes[offset + 8]
        return { width, height, mimeType: 'image/jpeg' }
      }
      offset += 2 + segmentLen
    }
    return { width: 0, height: 0, mimeType: 'image/jpeg' }
  }

  return { width: 0, height: 0, mimeType: null }
}

function computeBoundedDimensions(
  srcWidth: number,
  srcHeight: number,
  maxDim: number
): { width: number; height: number } {
  if (srcWidth <= 0 || srcHeight <= 0) return { width: 0, height: 0 }
  const safeMax = Math.max(64, Math.floor(maxDim))
  const longest = Math.max(srcWidth, srcHeight)
  if (longest <= safeMax) {
    return { width: srcWidth, height: srcHeight }
  }
  const scale = safeMax / longest
  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale))
  }
}

async function encodeWithOffscreenCanvas(
  source: ImageBitmap,
  width: number,
  height: number,
  quality: number
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  if (typeof OffscreenCanvas === 'undefined') return null
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(source, 0, 0, width, height)

  for (const candidateMime of ['image/webp', 'image/jpeg'] as const) {
    try {
      const blob = await canvas.convertToBlob({ type: candidateMime, quality })
      if (blob && blob.size > 0 && (blob.type === candidateMime || candidateMime === 'image/jpeg')) {
        const bytes = new Uint8Array(await blob.arrayBuffer())
        return { bytes, mimeType: blob.type || candidateMime }
      }
    } catch {
      // Try next codec
    }
  }
  return null
}

async function encodeWithDomCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  quality: number
): Promise<{ bytes: Uint8Array; mimeType: string } | null> {
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    return null
  }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(source, 0, 0, width, height)

  const toBlob = (type: string): Promise<Blob | null> =>
    new Promise((resolve) => {
      if (typeof canvas.toBlob !== 'function') {
        resolve(null)
        return
      }
      canvas.toBlob((blob) => resolve(blob), type, quality)
    })

  for (const candidateMime of ['image/webp', 'image/jpeg'] as const) {
    const blob = await toBlob(candidateMime)
    if (blob && blob.size > 0 && (blob.type === candidateMime || candidateMime === 'image/jpeg')) {
      const bytes = new Uint8Array(await blob.arrayBuffer())
      return { bytes, mimeType: blob.type || candidateMime }
    }
  }
  return null
}

async function loadHtmlImage(blob: Blob): Promise<HTMLImageElement | null> {
  if (
    typeof Image === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    return null
  }
  const objectUrl = URL.createObjectURL(blob)
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Failed to decode image via HTMLImageElement'))
      img.src = objectUrl
    })
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

/**
 * Compresses an attached user image file/blob to a bounded WebP/JPEG payload
 * (longest edge <= maxDim, default 1600px, quality 0.82) with EXIF orientation normalization
 * in browser/WebView/Electron environments, and safe pass-through fallback in headless/Node tests.
 */
export async function compressImageFile(
  file: Blob,
  maxDim = 1600,
  quality = 0.82
): Promise<CompressedImageResult> {
  const clampedQuality = Math.min(1, Math.max(0.1, quality))

  // Path 1: Modern createImageBitmap (auto EXIF orientation via imageOrientation: 'from-image')
  if (typeof createImageBitmap === 'function') {
    let bitmap: ImageBitmap | null = null
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
      const target = computeBoundedDimensions(bitmap.width, bitmap.height, maxDim)
      if (target.width > 0 && target.height > 0) {
        const encoded =
          (await encodeWithOffscreenCanvas(bitmap, target.width, target.height, clampedQuality)) ??
          (await encodeWithDomCanvas(bitmap, target.width, target.height, clampedQuality))
        if (encoded) {
          const sha256 = await computeSha256Hex(encoded.bytes)
          return {
            bytes: encoded.bytes,
            mimeType: encoded.mimeType,
            width: target.width,
            height: target.height,
            sha256
          }
        }
      }
    } catch {
      // Fall through to HTMLImageElement or pass-through fallback
    } finally {
      bitmap?.close()
    }
  }

  // Path 2: DOM HTMLImageElement + <canvas>
  const img = await loadHtmlImage(file)
  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    const target = computeBoundedDimensions(img.naturalWidth, img.naturalHeight, maxDim)
    const encoded = await encodeWithDomCanvas(img, target.width, target.height, clampedQuality)
    if (encoded) {
      const sha256 = await computeSha256Hex(encoded.bytes)
      return {
        bytes: encoded.bytes,
        mimeType: encoded.mimeType,
        width: target.width,
        height: target.height,
        sha256
      }
    }
  }

  // Path 3: Headless / Node / non-image fallback — preserve bytes intact with real SHA-256
  const rawBytes = new Uint8Array(await file.arrayBuffer())
  const sniffed = sniffImageMetadata(rawBytes)
  const sha256 = await computeSha256Hex(rawBytes)
  return {
    bytes: rawBytes,
    mimeType: file.type || sniffed.mimeType || 'application/octet-stream',
    width: sniffed.width,
    height: sniffed.height,
    sha256
  }
}

/**
 * Alias for `compressImageFile` matching implementation plan naming.
 */
export const compressImageBlob = compressImageFile
