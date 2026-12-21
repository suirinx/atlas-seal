import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  AtlasSealSnapshot,
  UpdateArch,
  UpdateCheckResult,
  UpdateDownloadProgress,
  UpdateDownloadResult,
  WindowsInstallVariant
} from '@atlas-seal/core'
import type {
  DataStoreLoadResult,
  DataStoreSaveOptions,
  DataStoreSaveResult,
  MediaBlobRecord,
  RollbackBackupRecord
} from '@atlas-seal/storage'
import type { LanSyncDirection, LanSyncSessionInfo } from '@atlas-seal/sync'

export type DesktopPlatform = 'windows' | 'macos'

export interface DesktopSystemInfo {
  platform: DesktopPlatform
  arch: UpdateArch
  windowsVariant: WindowsInstallVariant
  deviceName: string
  appVersion: string
}

export interface DesktopLanStartOptions {
  direction: LanSyncDirection
  payloadBytes?: Uint8Array
  deviceName: string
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
    start: (opts: DesktopLanStartOptions) => Promise<{ session: LanSyncSessionInfo; qrUri: string }>
    stop: () => Promise<void>
    pullFromUri: (qrUri: string) => Promise<Uint8Array>
    pushToUri: (qrUri: string, bytes: Uint8Array) => Promise<void>
    onIncomingPush: (cb: (bytes: Uint8Array) => void) => () => void
    onStopped: (cb: (reason: string) => void) => () => void
  }
}

const lanSyncApi: AtlasDesktopApi['lanSync'] = Object.freeze({
  start: (opts: DesktopLanStartOptions) => ipcRenderer.invoke('atlas:lanSync:start', opts),
  stop: () => ipcRenderer.invoke('atlas:lanSync:stop'),
  pullFromUri: (qrUri: string) => ipcRenderer.invoke('atlas:lanSync:pullFromUri', { qrUri }),
  pushToUri: (qrUri: string, bytes: Uint8Array) =>
    ipcRenderer.invoke('atlas:lanSync:pushToUri', { qrUri, bytes }),
  onIncomingPush: (cb: (bytes: Uint8Array) => void) => {
    const listener = (_event: IpcRendererEvent, bytes: Uint8Array) => {
      cb(bytes)
    }
    ipcRenderer.on('atlas:lanSync:incomingPush', listener)
    return () => {
      ipcRenderer.removeListener('atlas:lanSync:incomingPush', listener)
    }
  },
  onStopped: (cb: (reason: string) => void) => {
    const listener = (_event: IpcRendererEvent, reason: string) => {
      cb(reason)
    }
    ipcRenderer.on('atlas:lanSync:stopped', listener)
    return () => {
      ipcRenderer.removeListener('atlas:lanSync:stopped', listener)
    }
  }
})

const updaterApi: AtlasDesktopApi['updater'] = Object.freeze({
  check: () => ipcRenderer.invoke('atlas:updater:check'),
  download: (opts: { assetName: string; downloadUrl: string; expectedSha256: string }) =>
    ipcRenderer.invoke('atlas:updater:download', opts),
  cancel: () => ipcRenderer.invoke('atlas:updater:cancel'),
  openRelease: (url: string) => ipcRenderer.invoke('atlas:updater:openRelease', { url }),
  onProgress: (cb: (progress: UpdateDownloadProgress) => void) => {
    const listener = (_event: IpcRendererEvent, progress: UpdateDownloadProgress) => {
      cb(progress)
    }
    ipcRenderer.on('atlas:updater:progress', listener)
    return () => {
      ipcRenderer.removeListener('atlas:updater:progress', listener)
    }
  }
})

const platform: DesktopPlatform = process.platform === 'darwin' ? 'macos' : 'windows'

const atlasDesktopApi: AtlasDesktopApi = Object.freeze({
  platform,
  load: () => ipcRenderer.invoke('atlas:load'),
  save: (snapshot: AtlasSealSnapshot, options?: DataStoreSaveOptions) =>
    ipcRenderer.invoke('atlas:save', { snapshot, options }),

  putMedia: (id: string, blob: MediaBlobRecord) => ipcRenderer.invoke('atlas:media:put', { id, blob }),
  getMedia: (id: string) => ipcRenderer.invoke('atlas:media:get', { id }),
  deleteMedia: (id: string) => ipcRenderer.invoke('atlas:media:delete', { id }),
  listMediaIds: () => ipcRenderer.invoke('atlas:media:list'),
  clearAllMedia: () => ipcRenderer.invoke('atlas:media:clear'),

  saveRollbackBackup: (backup: RollbackBackupRecord) => ipcRenderer.invoke('atlas:rollback:save', backup),
  getLatestRollbackBackup: () => ipcRenderer.invoke('atlas:rollback:getLatest'),
  clearRollbackBackup: () => ipcRenderer.invoke('atlas:rollback:clear'),
  restoreRollbackBackup: () => ipcRenderer.invoke('atlas:rollback:restore'),

  readBundledAsset: (relPath: string) => ipcRenderer.invoke('atlas:asset:read', { relPath }),
  recognizeMrz: (bytes: Uint8Array) => ipcRenderer.invoke('atlas:ocr:recognizeMrz', { bytes }),

  saveBinaryFile: (filename: string, bytes: Uint8Array, mimeType?: string) =>
    ipcRenderer.invoke('atlas:dialog:saveBinary', { filename, bytes, mimeType }),
  openBinaryFile: (accept?: string) => ipcRenderer.invoke('atlas:dialog:openBinary', { accept }),

  getSystemInfo: () => ipcRenderer.invoke('atlas:system:info'),

  updater: updaterApi,
  lanSync: lanSyncApi
})

contextBridge.exposeInMainWorld('atlasDesktopApi', atlasDesktopApi)
