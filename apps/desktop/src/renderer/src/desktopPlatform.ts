import type {
  AtlasSealSnapshot,
  UpdateArch,
  UpdateCheckResult,
  UpdateDownloadProgress,
  UpdateDownloadResult,
  WindowsInstallVariant
} from '@atlas-seal/core'
import type {
  AtlasSealDataStore,
  DataStoreLoadResult,
  DataStoreSaveOptions,
  DataStoreSaveResult,
  MediaBlobRecord,
  RollbackBackupRecord
} from '@atlas-seal/storage'
import type { LanSyncDirection, LanSyncSessionInfo } from '@atlas-seal/sync'
import { defaultResolveAssetUrl, type PlatformBridge } from '@atlas-seal/ui'

export type DesktopPlatform = 'windows' | 'macos'

export interface DesktopSystemInfo {
  platform: DesktopPlatform
  arch: UpdateArch
  windowsVariant: WindowsInstallVariant
  deviceName: string
  appVersion: string
}

export interface AtlasDesktopApi {
  platform: DesktopPlatform
  load: () => Promise<DataStoreLoadResult>
  save: (snapshot: AtlasSealSnapshot, options?: DataStoreSaveOptions) => Promise<DataStoreSaveResult>
  putMedia: (id: string, blob: MediaBlobRecord) => Promise<void>
  getMedia: (id: string) => Promise<MediaBlobRecord | null>
  deleteMedia: (id: string) => Promise<void>
  listMediaIds: () => Promise<string[]>
  clearAllMedia: () => Promise<void>
  saveRollbackBackup: (backup: RollbackBackupRecord) => Promise<void>
  getLatestRollbackBackup: () => Promise<RollbackBackupRecord | null>
  clearRollbackBackup: () => Promise<void>
  restoreRollbackBackup: () => Promise<DataStoreSaveResult>
  readBundledAsset: (relPath: string) => Promise<Uint8Array>
  recognizeMrz: (bytes: Uint8Array) => Promise<string>
  saveBinaryFile: (filename: string, bytes: Uint8Array, mimeType?: string) => Promise<boolean>
  openBinaryFile: (accept?: string) => Promise<{ name: string; bytes: Uint8Array } | null>
  getSystemInfo: () => Promise<DesktopSystemInfo>
  updater: {
    check: () => Promise<UpdateCheckResult>
    download: (opts: {
      assetName: string
      downloadUrl: string
      expectedSha256: string
    }) => Promise<UpdateDownloadResult>
    cancel: () => Promise<boolean>
    openRelease: (url: string) => Promise<void>
    onProgress: (cb: (progress: UpdateDownloadProgress) => void) => () => void
  }
  lanSync: {
    start: (opts: {
      direction: LanSyncDirection
      payloadBytes?: Uint8Array
      deviceName: string
    }) => Promise<{ session: LanSyncSessionInfo; qrUri: string }>
    stop: () => Promise<void>
    pullFromUri: (qrUri: string) => Promise<Uint8Array>
    pushToUri: (qrUri: string, bytes: Uint8Array) => Promise<void>
    onIncomingPush: (cb: (bytes: Uint8Array) => void) => () => void
    onStopped: (cb: (reason: string) => void) => () => void
  }
}

declare global {
  interface Window {
    atlasDesktopApi?: AtlasDesktopApi
  }
}

function getApi(): AtlasDesktopApi {
  if (!window.atlasDesktopApi) {
    throw new Error('Desktop preload bridge (window.atlasDesktopApi) unavailable')
  }
  return window.atlasDesktopApi
}

export function createDesktopDataStore(): AtlasSealDataStore {
  return {
    backend: 'sqlite',
    load: () => getApi().load(),
    save: (next, options) => getApi().save(next, options),
    putMedia: (id, blob) => getApi().putMedia(id, blob),
    getMedia: (id) => getApi().getMedia(id),
    deleteMedia: (id) => getApi().deleteMedia(id),
    listMediaIds: () => getApi().listMediaIds(),
    clearAllMedia: () => getApi().clearAllMedia(),
    saveRollbackBackup: (backup) => getApi().saveRollbackBackup(backup),
    getLatestRollbackBackup: () => getApi().getLatestRollbackBackup(),
    clearRollbackBackup: () => getApi().clearRollbackBackup(),
    restoreRollbackBackup: () => getApi().restoreRollbackBackup()
  }
}

export function createDesktopPlatformBridge(
  deviceName = 'AtlasSeal Desktop',
  appVersion = '1.0.1'
): PlatformBridge {
  return {
    platform: getApi().platform,
    deviceName,
    appVersion,
    resolveAssetUrl: defaultResolveAssetUrl,
    readAssetBytes: (relPath) => getApi().readBundledAsset(relPath),
    ocrRecognizeMrz: (imageBytes) => getApi().recognizeMrz(imageBytes),
    saveBinaryFile: (filename, bytes, mimeType) => getApi().saveBinaryFile(filename, bytes, mimeType),
    openBinaryFile: (accept) => getApi().openBinaryFile(accept),
    updater: {
      canDirectDownload: true,
      canDirectInstall: false,
      checkForUpdates: () => getApi().updater.check(),
      async downloadVerifiedAsset(asset, onProgress) {
        if (!asset.sha256) {
          throw new Error('UPDATE_SHA256_REQUIRED')
        }
        const unsubscribe = onProgress ? getApi().updater.onProgress(onProgress) : null
        try {
          return await getApi().updater.download({
            assetName: asset.name,
            downloadUrl: asset.downloadUrl,
            expectedSha256: asset.sha256
          })
        } finally {
          unsubscribe?.()
        }
      },
      async cancelDownload() {
        await getApi().updater.cancel()
      },
      openReleasePage: (url) => getApi().updater.openRelease(url)
    },
    lanSync: {
      isServerSupported: true,
      startServer: (opts) => getApi().lanSync.start(opts),
      stopServer: () => getApi().lanSync.stop(),
      onIncomingPush: (cb) => getApi().lanSync.onIncomingPush(cb),
      onStopped: (cb) => getApi().lanSync.onStopped(() => cb()),
      pullFromUri: (qrUri) => getApi().lanSync.pullFromUri(qrUri),
      pushToUri: (qrUri, bytes) => getApi().lanSync.pushToUri(qrUri, bytes)
    }
  }
}
