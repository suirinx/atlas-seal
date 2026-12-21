import {
  Capacitor,
  SystemBars,
  SystemBarsStyle,
  registerPlugin,
  type PluginListenerHandle
} from '@capacitor/core'
import {
  createWebPlatformBridge,
  toArrayBufferBytes,
  type GpsPoint,
  type HapticStyle,
  type PlatformBridge,
  type PlatformGpsRecorder,
  type PlatformLanSync,
  type PlatformUpdater
} from '@atlas-seal/ui'
import type { UpdateDownloadProgress } from '@atlas-seal/core'

declare const __ATLAS_APP_VERSION__: string | undefined

const COMPILED_APP_VERSION =
  typeof __ATLAS_APP_VERSION__ === 'string' && __ATLAS_APP_VERSION__.length > 0
    ? __ATLAS_APP_VERSION__
    : '1.0.1'

interface ActiveSessionLocationPlugin {
  startSession(options?: { sessionId?: string }): Promise<{ phase: string; sessionId: string; pointCount: number }>
  pauseSession(): Promise<{ phase: string; sessionId: string; pointCount: number }>
  resumeSession(): Promise<{ phase: string; sessionId: string; pointCount: number }>
  stopSession(): Promise<{ phase: string; sessionId: string; pointCount: number }>
  getState(): Promise<{ phase: string; sessionId: string; pointCount: number }>
  addListener(
    eventName: 'locationPoint',
    listenerFunc: (pt: {
      lat: number
      lng: number
      alt?: number
      accuracy?: number
      ts: number
    }) => void
  ): Promise<PluginListenerHandle>
}

interface LanTransferPlugin {
  request(options: {
    url: string
    method: 'GET' | 'POST' | 'PUT'
    headers?: Record<string, string>
    dataBase64?: string
    timeoutMs?: number
  }): Promise<{
    status: number
    headers: Record<string, string>
    dataBase64: string
  }>
}

interface SystemAppearancePlugin {
  setStyle(options: { theme: 'nocturne' | 'parchment' }): Promise<void>
}

interface AppUpdaterPlugin {
  getAppVersion(): Promise<{ versionName: string; versionCode: number }>
  checkLatestRelease(): Promise<{ versionName: string; releaseJson: string; sha256SumsText: string }>
  downloadVerifiedApk(options: {
    assetName: string
    downloadUrl: string
    expectedSha256: string
  }): Promise<{
    assetName: string
    bytes: number
    sha256: string
    verified: boolean
    canInstallDirectly?: boolean
  }>
  cancelDownload(): Promise<{ canceled: boolean }>
  installDownloadedApk(options: {
    assetName: string
  }): Promise<{ status: 'launched' | 'needs_permission' | 'shared' }>
  openReleasePage(options: { url: string }): Promise<void>
  addListener(
    eventName: 'updateProgress',
    listenerFunc: (progress: UpdateDownloadProgress) => void
  ): Promise<PluginListenerHandle>
}

const ActiveSessionLocation = registerPlugin<ActiveSessionLocationPlugin>('ActiveSessionLocation')
const AppUpdater = registerPlugin<AppUpdaterPlugin>('AppUpdater')
const LanTransfer = registerPlugin<LanTransferPlugin>('LanTransfer')
const SystemAppearance = registerPlugin<SystemAppearancePlugin>('SystemAppearance')

function applyStatusBarStyle(theme: 'nocturne' | 'parchment'): void {
  if (typeof document !== 'undefined') {
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) {
      meta.setAttribute('content', theme === 'parchment' ? '#F7F2E8' : '#0B1020')
    }
  }
  if (!Capacitor.isNativePlatform()) return
  if (Capacitor.isPluginAvailable('SystemAppearance')) {
    void SystemAppearance.setStyle({ theme }).catch(() => undefined)
    return
  }
  if (Capacitor.isPluginAvailable('SystemBars')) {
    void SystemBars.setStyle({
      style: theme === 'parchment' ? SystemBarsStyle.Light : SystemBarsStyle.Dark
    }).catch(() => undefined)
  }
}

function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'atlas-seal-export.bin'
  const clean = base.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
  return clean.length > 0 ? clean : 'atlas-seal-export.bin'
}

/** Chunked Uint8Array -> base64 encoder safe for large binary packages without call-stack overflow. */
function encodeBase64Chunked(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  const parts: string[] = []
  for (let i = 0; i < bytes.byteLength; i += CHUNK) {
    const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.byteLength))
    parts.push(String.fromCharCode(...slice))
  }
  return btoa(parts.join(''))
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64.replace(/\s+/g, ''))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i)
  }
  return out
}

function createCapacitorGpsRecorder(fallback?: PlatformGpsRecorder): PlatformGpsRecorder {
  const hasActiveSessionPlugin =
    Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('ActiveSessionLocation')

  if (hasActiveSessionPlugin) {
    let listener: PluginListenerHandle | null = null
    return {
      isSupported: true,
      async startSession(onPoint: (pt: GpsPoint) => void) {
        if (listener) {
          await listener.remove().catch(() => undefined)
          listener = null
        }
        listener = await ActiveSessionLocation.addListener('locationPoint', (pt) => {
          onPoint({
            lat: pt.lat,
            lng: pt.lng,
            ...(typeof pt.alt === 'number' ? { alt: pt.alt } : {}),
            ...(typeof pt.accuracy === 'number' ? { accuracy: pt.accuracy } : {}),
            ts: typeof pt.ts === 'number' ? pt.ts : Date.now()
          })
        })
        await ActiveSessionLocation.startSession({})
      },
      async pauseSession() {
        await ActiveSessionLocation.pauseSession()
      },
      async resumeSession() {
        await ActiveSessionLocation.resumeSession()
      },
      async stopSession() {
        try {
          await ActiveSessionLocation.stopSession()
        } finally {
          if (listener) {
            await listener.remove().catch(() => undefined)
            listener = null
          }
        }
      }
    }
  }

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Geolocation')) {
    let watchId: string | null = null
    let activeCb: ((pt: GpsPoint) => void) | null = null
    const startWatch = async () => {
      if (!activeCb) return
      const { Geolocation } = await import('@capacitor/geolocation')
      await Geolocation.requestPermissions()
      if (watchId !== null) {
        await Geolocation.clearWatch({ id: watchId }).catch(() => undefined)
        watchId = null
      }
      const cb = activeCb
      watchId = await Geolocation.watchPosition(
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 },
        (pos) => {
          if (!pos) return
          cb({
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            alt: pos.coords.altitude ?? undefined,
            ts: pos.timestamp || Date.now(),
            accuracy: pos.coords.accuracy
          })
        }
      )
    }
    const stopWatch = async () => {
      if (watchId === null) return
      const { Geolocation } = await import('@capacitor/geolocation')
      await Geolocation.clearWatch({ id: watchId }).catch(() => undefined)
      watchId = null
    }
    return {
      isSupported: true,
      async startSession(onPoint) {
        activeCb = onPoint
        await startWatch()
      },
      async pauseSession() {
        await stopWatch()
      },
      async resumeSession() {
        await startWatch()
      },
      async stopSession() {
        await stopWatch()
        activeCb = null
      }
    }
  }

  return (
    fallback ?? {
      isSupported: false,
      async startSession() {
        throw new Error('Geolocation unsupported')
      },
      async pauseSession() {},
      async resumeSession() {},
      async stopSession() {}
    }
  )
}

function createClientLanSync(): PlatformLanSync {
  const hasNativeLanPlugin =
    Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LanTransfer')

  return {
    isServerSupported: false,
    async startServer() {
      throw new Error('LAN_SERVER_DESKTOP_ONLY')
    },
    async stopServer() {},

    async pullFromUri(qrUri: string): Promise<Uint8Array> {
      const { LAN_SYNC_ENDPOINTS, LAN_SYNC_HEADER_TOKEN, parseLanSyncQrUri } = await import(
        '@atlas-seal/sync'
      )
      const parsed = parseLanSyncQrUri(qrUri)
      if (parsed.direction !== 'pull') {
        throw new Error('LAN_DIRECTION_MISMATCH')
      }
      const url = `${parsed.httpBaseUrl}${LAN_SYNC_ENDPOINTS.SEALPACK}`
      if (hasNativeLanPlugin) {
        const resp = await LanTransfer.request({
          url,
          method: 'GET',
          headers: { [LAN_SYNC_HEADER_TOKEN]: parsed.token },
          timeoutMs: 120_000
        })
        if (resp.status < 200 || resp.status >= 300) {
          throw new Error(`LAN_HTTP_${resp.status}`)
        }
        const bytes = decodeBase64ToBytes(resp.dataBase64)
        if (bytes.byteLength === 0) throw new Error('LAN_EMPTY_PAYLOAD')
        return bytes
      }
      const res = await fetch(url, {
        method: 'GET',
        headers: { [LAN_SYNC_HEADER_TOKEN]: parsed.token }
      })
      if (!res.ok) throw new Error(`LAN_HTTP_${res.status}`)
      const buf = await res.arrayBuffer()
      if (buf.byteLength === 0) throw new Error('LAN_EMPTY_PAYLOAD')
      return new Uint8Array(buf)
    },

    async pushToUri(qrUri: string, bytes: Uint8Array): Promise<void> {
      const { LAN_SYNC_ENDPOINTS, LAN_SYNC_HEADER_TOKEN, parseLanSyncQrUri } = await import(
        '@atlas-seal/sync'
      )
      const parsed = parseLanSyncQrUri(qrUri)
      if (parsed.direction !== 'push') {
        throw new Error('LAN_DIRECTION_MISMATCH')
      }
      const url = `${parsed.httpBaseUrl}${LAN_SYNC_ENDPOINTS.SEALPACK}`
      if (hasNativeLanPlugin) {
        const resp = await LanTransfer.request({
          url,
          method: 'POST',
          headers: {
            [LAN_SYNC_HEADER_TOKEN]: parsed.token,
            'Content-Type': 'application/octet-stream'
          },
          dataBase64: encodeBase64Chunked(bytes),
          timeoutMs: 120_000
        })
        if (resp.status < 200 || resp.status >= 300) {
          throw new Error(`LAN_HTTP_${resp.status}`)
        }
        return
      }
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          [LAN_SYNC_HEADER_TOKEN]: parsed.token,
          'Content-Type': 'application/octet-stream'
        },
        body: toArrayBufferBytes(bytes)
      })
      if (!res.ok) throw new Error(`LAN_HTTP_${res.status}`)
    }
  }
}

const CACHE_EXPORT_CLEANUP_DELAY_MS = 60_000
const CACHE_EXPORT_DIRS = ['AtlasSeal', 'AtlasSeal/share'] as const

type CapacitorFsModule = typeof import('@capacitor/filesystem')

async function pruneStaleCacheExports(
  Filesystem: CapacitorFsModule['Filesystem'],
  Directory: CapacitorFsModule['Directory']
): Promise<void> {
  for (const dir of CACHE_EXPORT_DIRS) {
    try {
      const listing = await Filesystem.readdir({
        path: dir,
        directory: Directory.Cache
      })
      for (const entry of listing.files) {
        if (entry.type === 'directory') continue
        await Filesystem.deleteFile({
          path: `${dir}/${entry.name}`,
          directory: Directory.Cache
        }).catch(() => undefined)
      }
    } catch {
      // Directory may not exist yet on first export.
    }
  }
}

function scheduleCacheExportCleanup(
  Filesystem: CapacitorFsModule['Filesystem'],
  Directory: CapacitorFsModule['Directory'],
  cachePath: string
): void {
  if (typeof setTimeout !== 'function') return
  setTimeout(() => {
    void Filesystem.deleteFile({
      path: cachePath,
      directory: Directory.Cache
    }).catch(() => undefined)
  }, CACHE_EXPORT_CLEANUP_DELAY_MS)
}

function createNativeAndroidUpdater(fallback?: PlatformUpdater): PlatformUpdater | undefined {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('AppUpdater')) {
    return fallback
  }

  return {
    canDirectDownload: true,
    canDirectInstall: true,
    async checkForUpdates() {
      const [{ parseGitHubReleasePayload }, raw] = await Promise.all([
        import('@atlas-seal/core/updater'),
        AppUpdater.checkLatestRelease()
      ])
      const parsedJson: unknown = JSON.parse(raw.releaseJson)
      return parseGitHubReleasePayload(parsedJson, raw.sha256SumsText || null, {
        currentVersion: raw.versionName || COMPILED_APP_VERSION,
        platform: 'android',
        arch: 'arm64'
      })
    },
    async downloadVerifiedAsset(asset, onProgress) {
      if (!asset.sha256) {
        throw new Error('UPDATE_SHA256_REQUIRED')
      }
      let listener: PluginListenerHandle | null = null
      if (onProgress) {
        listener = await AppUpdater.addListener('updateProgress', onProgress)
      }
      try {
        return await AppUpdater.downloadVerifiedApk({
          assetName: asset.name,
          downloadUrl: asset.downloadUrl,
          expectedSha256: asset.sha256
        })
      } finally {
        if (listener) {
          await listener.remove().catch(() => undefined)
        }
      }
    },
    async cancelDownload() {
      await AppUpdater.cancelDownload()
    },
    async installDownloadedAsset(assetName: string) {
      return AppUpdater.installDownloadedApk({ assetName })
    },
    async openReleasePage(url: string) {
      await AppUpdater.openReleasePage({ url })
    }
  }
}

export function createCapacitorAwarePlatformBridge(): PlatformBridge {
  const isNative = Capacitor.isNativePlatform()
  const capPlatform = Capacitor.getPlatform()
  const platform = isNative && capPlatform === 'android' ? 'android' : 'web'
  const base = createWebPlatformBridge({
    platform,
    appVersion: COMPILED_APP_VERSION,
    deviceName: platform === 'android' ? 'AtlasSeal Android' : undefined
  })

  const lanSync = createClientLanSync()
  if (!isNative) {
    return { ...base, lanSync, setStatusBarStyle: applyStatusBarStyle }
  }

  return {
    ...base,
    platform,
    deviceName: 'AtlasSeal Android',
    appVersion: COMPILED_APP_VERSION,
    lanSync,
    updater: createNativeAndroidUpdater(base.updater),
    setStatusBarStyle: applyStatusBarStyle,
    gps: createCapacitorGpsRecorder(base.gps),

    async saveBinaryFile(filename: string, bytes: Uint8Array, mimeType: string): Promise<boolean> {
      const safeName = sanitizeFileName(filename)
      try {
        const { Filesystem, Directory } = await import('@capacitor/filesystem')
        const cachePath = `AtlasSeal/${safeName}`
        await pruneStaleCacheExports(Filesystem, Directory)
        const data = encodeBase64Chunked(bytes)
        const cached = await Filesystem.writeFile({
          path: cachePath,
          data,
          directory: Directory.Cache,
          recursive: true
        })
        await Filesystem.writeFile({
          path: `AtlasSeal/${safeName}`,
          data,
          directory: Directory.Documents,
          recursive: true
        }).catch(() => undefined)

        let shared = false
        if (Capacitor.isPluginAvailable('Share')) {
          const { Share } = await import('@capacitor/share')
          const can = await Share.canShare().catch(() => ({ value: false }))
          if (can.value) {
            shared = true
            await Share.share({
              title: safeName,
              dialogTitle: safeName,
              files: [cached.uri]
            }).catch(() => undefined)
          }
        }
        if (shared) {
          scheduleCacheExportCleanup(Filesystem, Directory, cachePath)
        } else {
          await Filesystem.deleteFile({ path: cachePath, directory: Directory.Cache }).catch(
            () => undefined
          )
        }
        return true
      } catch {
        return base.saveBinaryFile(safeName, bytes, mimeType)
      }
    },

    async shareBinaryFile(
      filename: string,
      bytes: Uint8Array,
      mimeType: string,
      title?: string
    ): Promise<boolean> {
      const safeName = sanitizeFileName(filename)
      try {
        const [{ Filesystem, Directory }, { Share }] = await Promise.all([
          import('@capacitor/filesystem'),
          import('@capacitor/share')
        ])
        const cachePath = `AtlasSeal/share/${safeName}`
        await pruneStaleCacheExports(Filesystem, Directory)
        const cached = await Filesystem.writeFile({
          path: cachePath,
          data: encodeBase64Chunked(bytes),
          directory: Directory.Cache,
          recursive: true
        })
        try {
          await Share.share({
            title: title ?? safeName,
            dialogTitle: title ?? safeName,
            files: [cached.uri]
          })
        } finally {
          scheduleCacheExportCleanup(Filesystem, Directory, cachePath)
        }
        return true
      } catch {
        return base.shareBinaryFile ? base.shareBinaryFile(safeName, bytes, mimeType, title) : false
      }
    },

    vibrate(style: HapticStyle): void {
      if (Capacitor.isPluginAvailable('Haptics')) {
        void import('@capacitor/haptics')
          .then(({ Haptics, ImpactStyle }) => {
            const impact =
              style === 'heavy'
                ? ImpactStyle.Heavy
                : style === 'medium'
                  ? ImpactStyle.Medium
                  : ImpactStyle.Light
            return Haptics.impact({ style: impact })
          })
          .catch(() => base.vibrate?.(style))
        return
      }
      base.vibrate?.(style)
    }
  }
}
