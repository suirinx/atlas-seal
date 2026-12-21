import type {
  ReleaseAssetInfo,
  UpdateCheckResult,
  UpdateDownloadProgress,
  UpdateDownloadResult
} from '@atlas-seal/core'
import type { LanSyncSessionInfo } from '@atlas-seal/sync'

export type PlatformKind = 'windows' | 'macos' | 'android' | 'web'

export type HapticStyle = 'light' | 'medium' | 'heavy'

export interface GpsPoint {
  lat: number
  lng: number
  alt?: number
  ts: number
  accuracy?: number
}

/** On-demand, user-initiated single-trip location recorder. Never runs in the background on its own. */
export interface PlatformGpsRecorder {
  isSupported: boolean
  startSession(onPoint: (pt: GpsPoint) => void): Promise<void>
  pauseSession(): Promise<void>
  resumeSession(): Promise<void>
  stopSession(): Promise<void>
}

export interface LanServerStartOptions {
  direction: 'pull' | 'push'
  payloadBytes?: Uint8Array
  deviceName: string
}

/** Same-Wi-Fi direct transfer. Desktop hosts a temporary one-shot server; phones act as clients. */
export interface PlatformLanSync {
  isServerSupported: boolean
  startServer(opts: LanServerStartOptions): Promise<{ session: LanSyncSessionInfo; qrUri: string }>
  stopServer(): Promise<void>
  onIncomingPush?(cb: (bytes: Uint8Array) => void): () => void
  onStopped?(cb: () => void): () => void
  pullFromUri(qrUri: string): Promise<Uint8Array>
  pushToUri(qrUri: string, bytes: Uint8Array): Promise<void>
}

/** Manual, user-initiated GitHub Release update checker & SHA-256 verified installer downloader. */
export interface PlatformUpdater {
  canDirectDownload: boolean
  canDirectInstall?: boolean
  checkForUpdates(): Promise<UpdateCheckResult>
  downloadVerifiedAsset?(
    asset: ReleaseAssetInfo,
    onProgress?: (progress: UpdateDownloadProgress) => void
  ): Promise<UpdateDownloadResult>
  cancelDownload?(): Promise<void>
  installDownloadedAsset?(
    assetName: string
  ): Promise<{ status: 'launched' | 'needs_permission' | 'shared' }>
  openReleasePage(url: string): Promise<void>
}

export interface PlatformBridge {
  platform: PlatformKind
  deviceName: string
  appVersion?: string
  saveBinaryFile(filename: string, bytes: Uint8Array, mimeType: string): Promise<boolean>
  openBinaryFile(accept: string): Promise<{ name: string; bytes: Uint8Array } | null>
  shareBinaryFile?(filename: string, bytes: Uint8Array, mimeType: string, title?: string): Promise<boolean>
  vibrate?(style: HapticStyle): void
  gps?: PlatformGpsRecorder
  lanSync?: PlatformLanSync
  updater?: PlatformUpdater
  /** Resolves a bundled offline asset (e.g. `assets/must-visit/cn-001.webp`, `geo/world-110m.json`). */
  resolveAssetUrl(relPath: string): string
  /**
   * Reads raw bytes of a bundled offline asset without violating Electron's `connect-src 'none'` CSP.
   * Desktop implements this over sanitized IPC; Web/Android falls back to same-origin `fetch`.
   */
  readAssetBytes?(relPath: string): Promise<Uint8Array>
  /**
   * Optional host-native offline MRZ OCR engine (used by Electron main process so renderer stays
   * strictly `connect-src 'none'` with zero `file://` Worker restrictions).
   */
  ocrRecognizeMrz?(imageBytes: Uint8Array): Promise<string>
  /** Syncs native system status/navigation bar icon contrast with Nocturne (dark) or Parchment (light). */
  setStatusBarStyle?(theme: 'nocturne' | 'parchment'): void
}

export function defaultResolveAssetUrl(relPath: string): string {
  return './' + relPath.replace(/^\.?\//, '')
}

/** Copies any byte view into a fresh ArrayBuffer-backed array (safe for Blob / File constructors). */
export function toArrayBufferBytes(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength))
  copy.set(bytes)
  return copy
}

function detectWebDeviceName(): string {
  if (typeof navigator === 'undefined') return 'AtlasSeal Web'
  const ua = navigator.userAgent || ''
  if (/Android/i.test(ua)) return 'Android Browser'
  if (/iPhone|iPad/i.test(ua)) return 'iOS Browser'
  if (/Windows/i.test(ua)) return 'Windows Browser'
  if (/Mac OS X/i.test(ua)) return 'macOS Browser'
  if (/Linux/i.test(ua)) return 'Linux Browser'
  return 'AtlasSeal Web'
}

function createWebGpsRecorder(): PlatformGpsRecorder {
  const supported = typeof navigator !== 'undefined' && 'geolocation' in navigator
  let watchId: number | null = null
  let callback: ((pt: GpsPoint) => void) | null = null

  const clearWatch = () => {
    if (watchId !== null && supported) {
      navigator.geolocation.clearWatch(watchId)
    }
    watchId = null
  }

  const beginWatch = () => {
    if (!supported || !callback) return
    clearWatch()
    const cb = callback
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        cb({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          alt: pos.coords.altitude ?? undefined,
          ts: pos.timestamp || Date.now(),
          accuracy: pos.coords.accuracy
        })
      },
      () => {
        /* Permission denied or signal lost: the recorder bar surfaces the idle state. */
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }
    )
  }

  return {
    isSupported: supported,
    async startSession(onPoint) {
      if (!supported) throw new Error('Geolocation is not available on this device.')
      callback = onPoint
      beginWatch()
    },
    async pauseSession() {
      clearWatch()
    },
    async resumeSession() {
      beginWatch()
    },
    async stopSession() {
      clearWatch()
      callback = null
    }
  }
}

export interface WebPlatformBridgeOptions {
  platform?: PlatformKind
  deviceName?: string
  appVersion?: string
  resolveAssetUrl?: (relPath: string) => string
}

function createWebManualUpdater(appVersion: string): PlatformUpdater {
  return {
    canDirectDownload: false,
    async checkForUpdates() {
      const { GITHUB_LATEST_RELEASE_API_URL, parseGitHubReleasePayload } = await import(
        '@atlas-seal/core/updater'
      )
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
      const timer = controller ? setTimeout(() => controller.abort(), 15_000) : null
      let rawJson: unknown
      try {
        const res = await fetch(GITHUB_LATEST_RELEASE_API_URL, {
          method: 'GET',
          headers: {
            Accept: 'application/vnd.github+json'
          },
          ...(controller ? { signal: controller.signal } : {})
        })
        if (res.status === 403 || res.status === 429) {
          throw new Error(`UPDATE_RATE_LIMITED:${res.status}`)
        }
        if (!res.ok) {
          throw new Error(`UPDATE_HTTP_${res.status}`)
        }
        rawJson = await res.json()
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new Error('UPDATE_TIMEOUT')
        }
        throw err
      } finally {
        if (timer) clearTimeout(timer)
      }
      // Web browsers cannot fetch SHA256SUMS.txt cross-origin from objects.githubusercontent.com due to CORS;
      // direct download is disabled on Web, so users inspect the verified GitHub Release page directly.
      return parseGitHubReleasePayload(rawJson, null, {
        currentVersion: appVersion,
        platform: 'web',
        arch: 'universal'
      })
    },
    async openReleasePage(url: string) {
      const { isTrustedGitHubReleaseUrl } = await import('@atlas-seal/core/updater')
      if (!isTrustedGitHubReleaseUrl(url)) {
        throw new Error('UPDATE_URL_REJECTED')
      }
      if (typeof window !== 'undefined') {
        window.open(url, '_blank', 'noopener,noreferrer')
      }
    }
  }
}

/**
 * Browser implementation used by the Web preview and as the base for the Android WebView shell.
 * Uses download anchors for saving, a hidden file input for opening, Web Share Level 2 for sharing,
 * and the foreground-only Geolocation API for on-demand trip recording. LAN server hosting is not
 * available in a browser sandbox, so `lanSync` is omitted.
 */
export function createWebPlatformBridge(options: WebPlatformBridgeOptions = {}): PlatformBridge {
  const resolveAssetUrl = options.resolveAssetUrl ?? defaultResolveAssetUrl
  const appVersion = options.appVersion ?? '1.0.1'

  return {
    platform: options.platform ?? 'web',
    deviceName: options.deviceName ?? detectWebDeviceName(),
    appVersion,
    resolveAssetUrl,
    updater: createWebManualUpdater(appVersion),

    async readAssetBytes(relPath) {
      const url = resolveAssetUrl(relPath)
      const res = await fetch(url)
      if (!res.ok) {
        throw new Error(`Failed to read asset ${relPath}: HTTP ${res.status}`)
      }
      const buf = await res.arrayBuffer()
      return new Uint8Array(buf)
    },

    async saveBinaryFile(filename, bytes, mimeType) {
      if (typeof document === 'undefined') return false
      try {
        const blob = new Blob([toArrayBufferBytes(bytes)], { type: mimeType || 'application/octet-stream' })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = filename
        anchor.rel = 'noopener'
        anchor.style.display = 'none'
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
        setTimeout(() => URL.revokeObjectURL(url), 4000)
        return true
      } catch {
        return false
      }
    },

    openBinaryFile(accept) {
      return new Promise((resolve) => {
        if (typeof document === 'undefined') {
          resolve(null)
          return
        }
        const input = document.createElement('input')
        input.type = 'file'
        input.accept = accept
        input.style.display = 'none'
        let settled = false
        const finish = (value: { name: string; bytes: Uint8Array } | null) => {
          if (settled) return
          settled = true
          input.remove()
          resolve(value)
        }
        input.addEventListener('change', async () => {
          const file = input.files?.[0]
          if (!file) {
            finish(null)
            return
          }
          try {
            const buffer = await file.arrayBuffer()
            finish({ name: file.name, bytes: new Uint8Array(buffer) })
          } catch {
            finish(null)
          }
        })
        input.addEventListener('cancel', () => finish(null))
        document.body.appendChild(input)
        input.click()
      })
    },

    async shareBinaryFile(filename, bytes, mimeType, title) {
      if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false
      try {
        const file = new File([toArrayBufferBytes(bytes)], filename, { type: mimeType })
        const data: ShareData = { files: [file], title: title ?? filename }
        if (typeof navigator.canShare === 'function' && !navigator.canShare(data)) return false
        await navigator.share(data)
        return true
      } catch {
        return false
      }
    },

    vibrate(style) {
      if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return
      const pattern = style === 'heavy' ? [30, 40, 60] : style === 'medium' ? 28 : 12
      try {
        navigator.vibrate(pattern)
      } catch {
        /* ignore unsupported haptics */
      }
    },

    gps: createWebGpsRecorder()
  }
}
