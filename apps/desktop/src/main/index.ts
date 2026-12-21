import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  shell,
  type FileFilter,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions
} from 'electron'
import { z } from 'zod'
import { isValidAtlasSealSnapshot } from '@atlas-seal/core/schema'
import {
  isCanonicalInstallerAssetName,
  isTrustedGitHubInitialDownloadUrl,
  isTrustedGitHubReleaseUrl,
  isValidSha256Hex
} from '@atlas-seal/core/updater'
import {
  LAN_SYNC_MAX_PACKAGE_BYTES,
  LanSyncServer,
  pullSealpackFromUri,
  pushSealpackToUri
} from './lanSyncServer'
import { MAX_OCR_IMAGE_BYTES, clearCachedOcrAssets, recognizeMrzInWorker } from './offlineMrzOcr'
import { MAX_MEDIA_BYTES, SqliteAtlasStore, runStep0DatabaseProbe } from './sqliteStore'
import {
  assertTrustedUpdateUrl,
  cancelActiveDesktopUpdateDownload,
  checkForDesktopUpdates,
  downloadAndVerifyFile
} from './updateChecker'

const APP_WINDOW_TITLE = '星篆 · AtlasSeal'
const APP_PRODUCT_NAME = 'AtlasSeal'
const MAX_BUNDLED_ASSET_BYTES = 50 * 1024 * 1024
const ALLOWED_ASSET_PREFIX_RE = /^(assets|geo|ocr)\//
const isStep0Probe = process.env.APP_STEP0_PROBE === '1'

if (isStep0Probe) {
  process.on('uncaughtException', (err) => {
    process.stderr.write(
      `[step0-probe uncaughtException] ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`
    )
    app.exit(1)
  })
  process.on('unhandledRejection', (err) => {
    process.stderr.write(
      `[step0-probe unhandledRejection] ${err instanceof Error ? err.stack ?? err.message : String(err)}\n`
    )
    app.exit(1)
  })
}

// Packaged CSP: zero outbound network connections (`connect-src 'none'`), while permitting
// bundled photos/PNG previews (`img-src 'self' data: blob:`) and local offline WASM OCR
// (`script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:`).
const PACKAGED_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"

if (process.env.APP_USER_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.APP_USER_DATA_DIR))
}
const userDataDir = app.getPath('userData')

// Windows 2D WARP software safe-mode default (macOS uses native Metal GPU acceleration)
if (
  process.platform === 'win32' &&
  process.env.APP_ENABLE_GPU !== '1' &&
  !process.argv.includes('--enable-gpu')
) {
  app.disableHardwareAcceleration()
}

let mainWindow: BrowserWindow | null = null
let store: SqliteAtlasStore | null = null
let lanServer: LanSyncServer | null = null
let updaterDownloadPending = false

const REGISTERED_IPC_CHANNELS = [
  'atlas:load',
  'atlas:save',
  'atlas:media:put',
  'atlas:media:get',
  'atlas:media:delete',
  'atlas:media:list',
  'atlas:media:clear',
  'atlas:rollback:save',
  'atlas:rollback:getLatest',
  'atlas:rollback:clear',
  'atlas:rollback:restore',
  'atlas:asset:read',
  'atlas:dialog:saveBinary',
  'atlas:dialog:openBinary',
  'atlas:lanSync:start',
  'atlas:lanSync:stop',
  'atlas:lanSync:pullFromUri',
  'atlas:lanSync:pushToUri',
  'atlas:ocr:recognizeMrz',
  'atlas:updater:check',
  'atlas:updater:download',
  'atlas:updater:cancel',
  'atlas:updater:openRelease',
  'atlas:system:info'
] as const

function clearIpcHandlers(): void {
  for (const channel of REGISTERED_IPC_CHANNELS) {
    ipcMain.removeHandler(channel)
  }
}

function isTrustedOrigin(urlString: string, rendererRoot: string, devOrigin: string | null): boolean {
  if (!urlString) return false
  let parsed: URL
  try {
    parsed = new URL(urlString)
  } catch {
    return false
  }
  if (!app.isPackaged && devOrigin) {
    try {
      const dev = new URL(devOrigin)
      if (
        parsed.origin === dev.origin &&
        ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname.toLowerCase())
      ) {
        return true
      }
    } catch {
      // fall through
    }
  }
  if (parsed.protocol === 'file:') {
    try {
      const target = path.resolve(fileURLToPath(parsed))
      const root = path.resolve(rendererRoot)
      const normT = process.platform === 'win32' ? target.toLowerCase() : target
      const normR = process.platform === 'win32' ? root.toLowerCase() : root
      const rel = path.relative(normR, normT)
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
    } catch {
      return false
    }
  }
  return false
}

function assertTrustedSender(
  event: IpcMainInvokeEvent,
  rendererRoot: string,
  devOrigin: string | null
): void {
  const frame = event.senderFrame
  if (!frame || frame.parent !== null || !isTrustedOrigin(frame.url, rendererRoot, devOrigin)) {
    throw new Error('UNTRUSTED_IPC_SENDER')
  }
}

// -----------------------------------------------------------------------------
// Zod IPC schemas
// -----------------------------------------------------------------------------

const Uint8ArraySchema = z.custom<Uint8Array>(
  (val) => val instanceof Uint8Array,
  { message: 'EXPECTED_UINT8ARRAY' }
)

const SavePayloadSchema = z.object({
  snapshot: z.unknown(),
  options: z
    .object({
      expectedRevision: z.number().int().min(0).optional(),
      allowOverwriteCorrupted: z.boolean().optional(),
      confirmedCorruptedRaw: z.string().nullable().optional()
    })
    .optional()
})

const MediaIdSchema = z.object({
  id: z.string().min(1).max(160)
})

const MediaBlobSchema = z.object({
  mimeType: z.string().min(1).max(120),
  bytes: Uint8ArraySchema.refine((b) => b.byteLength <= MAX_MEDIA_BYTES, 'MEDIA_TOO_LARGE'),
  sha256: z.string().max(128).optional(),
  updatedAt: z.string().max(64).optional()
})

const MediaPutSchema = z.object({
  id: z.string().min(1).max(160),
  blob: MediaBlobSchema
})

const RollbackSaveSchema = z.object({
  id: z.string().min(1).max(160),
  createdAt: z.string().min(1).max(64),
  reason: z.string().min(1).max(200),
  sourceLabel: z.string().max(240).optional(),
  snapshot: z.unknown(),
  media: z.record(z.string().min(1).max(160), MediaBlobSchema).optional()
})

const ReadAssetSchema = z.object({
  relPath: z.string().min(1).max(260)
})

const SaveBinarySchema = z.object({
  filename: z.string().min(1).max(200),
  bytes: Uint8ArraySchema.refine((b) => b.byteLength <= LAN_SYNC_MAX_PACKAGE_BYTES, 'FILE_TOO_LARGE'),
  mimeType: z.string().max(120).optional()
})

const OpenBinarySchema = z.object({
  accept: z.string().max(400).optional()
})

const LanStartSchema = z.object({
  direction: z.enum(['pull', 'push']),
  payloadBytes: Uint8ArraySchema.refine((b) => b.byteLength <= LAN_SYNC_MAX_PACKAGE_BYTES, 'PAYLOAD_TOO_LARGE').optional(),
  deviceName: z.string().max(120)
})

const LanPullSchema = z.object({
  qrUri: z.string().min(1).max(2048)
})

const LanPushSchema = z.object({
  qrUri: z.string().min(1).max(2048),
  bytes: Uint8ArraySchema.refine((b) => b.byteLength > 0 && b.byteLength <= LAN_SYNC_MAX_PACKAGE_BYTES, 'PAYLOAD_SIZE_INVALID')
})

const OcrRecognizeMrzSchema = z.object({
  bytes: Uint8ArraySchema.refine((b) => b.byteLength > 0 && b.byteLength <= MAX_OCR_IMAGE_BYTES, 'OCR_IMAGE_SIZE_INVALID')
})

const UpdaterDownloadSchema = z.object({
  assetName: z.string().min(1).max(128).refine(isCanonicalInstallerAssetName, 'INVALID_ASSET_NAME'),
  downloadUrl: z
    .string()
    .min(1)
    .max(2048)
    .refine(isTrustedGitHubInitialDownloadUrl, 'UNTRUSTED_DOWNLOAD_URL'),
  expectedSha256: z.string().refine(isValidSha256Hex, 'INVALID_SHA256')
})

const UpdaterOpenReleaseSchema = z.object({
  url: z.string().min(1).max(2048).refine(isTrustedGitHubReleaseUrl, 'UNTRUSTED_RELEASE_URL')
})

function buildFiltersForFilename(filename: string, mimeType?: string): FileFilter[] {
  const ext = path.extname(filename).replace(/^\./, '').toLowerCase()
  const filters: FileFilter[] = []
  if (ext === 'sealpack') {
    filters.push({ name: 'AtlasSeal Sync Package (*.sealpack)', extensions: ['sealpack'] })
  } else if (ext === 'pfcard') {
    filters.push({ name: 'AtlasSeal Parallel Card (*.pfcard)', extensions: ['pfcard'] })
  } else if (ext === 'gpx') {
    filters.push({ name: 'GPS Exchange Track (*.gpx)', extensions: ['gpx'] })
  } else if (ext === 'csv') {
    filters.push({ name: 'Footprint CSV (*.csv)', extensions: ['csv'] })
  } else if (ext === 'png' || mimeType === 'image/png') {
    filters.push({ name: 'PNG Image (*.png)', extensions: ['png'] })
  } else if (ext === 'jpg' || ext === 'jpeg' || mimeType === 'image/jpeg') {
    filters.push({ name: 'JPEG Image (*.jpg, *.jpeg)', extensions: ['jpg', 'jpeg'] })
  } else if (ext === 'webp' || mimeType === 'image/webp') {
    filters.push({ name: 'WebP Image (*.webp)', extensions: ['webp'] })
  } else if (ext === 'json') {
    filters.push({ name: 'JSON File (*.json)', extensions: ['json'] })
  } else if (ext.length > 0 && /^[a-z0-9]{1,12}$/.test(ext)) {
    filters.push({ name: `${ext.toUpperCase()} File (*.${ext})`, extensions: [ext] })
  }
  filters.push({ name: 'All Files', extensions: ['*'] })
  return filters
}

function buildFiltersForAccept(accept?: string): FileFilter[] {
  if (!accept || accept.trim().length === 0) {
    return [{ name: 'All Supported Files', extensions: ['sealpack', 'pfcard', 'gpx', 'csv', 'png', 'jpg', 'jpeg', 'webp'] }, { name: 'All Files', extensions: ['*'] }]
  }
  const exts = new Set<string>()
  for (const raw of accept.split(',')) {
    const token = raw.trim().toLowerCase()
    if (!token) continue
    if (token === 'image/*') {
      for (const e of ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif']) exts.add(e)
    } else if (token.startsWith('image/')) {
      const sub = token.slice('image/'.length)
      if (sub === 'jpeg') {
        exts.add('jpg')
        exts.add('jpeg')
      } else if (/^[a-z0-9]{1,10}$/.test(sub)) {
        exts.add(sub)
      }
    } else if (token.startsWith('.')) {
      const clean = token.slice(1)
      if (/^[a-z0-9]{1,12}$/.test(clean)) exts.add(clean)
    }
  }
  const list = Array.from(exts)
  const filters: FileFilter[] = []
  if (list.length > 0) {
    filters.push({ name: `Supported (${list.map((e) => `*.${e}`).join(', ')})`, extensions: list })
  }
  filters.push({ name: 'All Files', extensions: ['*'] })
  return filters
}

function sanitizeDialogFilename(name: string): string {
  const base = path.basename(name).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
  return base.length > 0 ? base : 'atlas-seal-export.bin'
}

function resolveWindowIconPath(): string | undefined {
  // On macOS, the .app bundle's icon.icns supplies the native Dock and window icon.
  if (process.platform === 'darwin') return undefined
  const candidates = [
    path.resolve(__dirname, '../../resources/icon.png'),
    path.join(app.getAppPath(), 'resources', 'icon.png')
  ]
  return candidates.find((p) => fs.existsSync(p))
}

function installMacApplicationMenu(): void {
  if (process.platform !== 'darwin') return
  const viewSubmenu: MenuItemConstructorOptions[] = [
    ...(!app.isPackaged
      ? ([
          { role: 'reload' },
          { role: 'forceReload' },
          { role: 'toggleDevTools' },
          { type: 'separator' }
        ] as MenuItemConstructorOptions[])
      : []),
    { role: 'resetZoom' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
    { type: 'separator' },
    { role: 'togglefullscreen' }
  ]

  const template: MenuItemConstructorOptions[] = [
    {
      label: APP_PRODUCT_NAME,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle' },
        { role: 'delete' },
        { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: viewSubmenu
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        { type: 'separator' },
        { role: 'front' },
        { type: 'separator' },
        { role: 'close' }
      ]
    }
  ]

  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function ensureCoreServices(): void {
  if (!store) {
    store = new SqliteAtlasStore(userDataDir)
  }
}

function getLanServer(): LanSyncServer {
  if (!lanServer) {
    lanServer = new LanSyncServer({
      onIncomingPush: (bytes) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('atlas:lanSync:incomingPush', bytes)
        }
      },
      onStopped: (reason) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('atlas:lanSync:stopped', reason)
        }
      }
    })
  }
  return lanServer
}

function executeStep0ProbeAndExit(): void {
  const dbRes = runStep0DatabaseProbe(path.join(userDataDir, 'step0-probe'))
  const report = {
    ...dbRes,
    ok: dbRes.ok && app.isPackaged,
    appName: APP_PRODUCT_NAME,
    version: app.getVersion(),
    isPackaged: app.isPackaged,
    platform: process.platform,
    nodeVersion: process.versions.node,
    electronVersion: process.versions.electron
  }
  const outPath = process.env.APP_STEP0_OUT
  if (outPath) {
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true })
    fs.writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
  } else {
    process.stdout.write(`${JSON.stringify(report)}\n`)
  }
  app.exit(report.ok ? 0 : 1)
}

function bootWindow(): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
    return
  }

  ensureCoreServices()

  const preloadPath = path.join(__dirname, '../preload/index.js')
  const rendererHtmlPath = path.join(__dirname, '../renderer/index.html')
  const rendererErrorHtmlPath = path.join(__dirname, '../renderer/error.html')
  const rendererRoot = path.dirname(rendererHtmlPath)
  const devOrigin = process.env.ELECTRON_RENDERER_URL ?? null
  const iconPath = resolveWindowIconPath()

  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: APP_WINDOW_TITLE,
    backgroundColor: '#0B1020',
    autoHideMenuBar: true,
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      navigateOnDragDrop: false
    }
  })

  const ses = mainWindow.webContents.session
  const resolvePermissionUrl = (
    candidate: string | undefined,
    fallbackUrl: string | undefined
  ): string => {
    if (candidate && candidate !== 'null' && candidate !== 'file://') {
      return candidate
    }
    return fallbackUrl ?? ''
  }

  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const originUrl = resolvePermissionUrl(details.requestingUrl, webContents.getURL())
    const allowed = permission === 'media' && isTrustedOrigin(originUrl, rendererRoot, devOrigin)
    callback(allowed)
  })
  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    const originUrl = resolvePermissionUrl(
      details.securityOrigin || requestingOrigin,
      webContents?.getURL()
    )
    return permission === 'media' && isTrustedOrigin(originUrl, rendererRoot, devOrigin)
  })

  ses.webRequest.onHeadersReceived((details, callback) => {
    const nextHeaders: Record<string, string[]> = { ...(details.responseHeaders ?? {}) }
    if (app.isPackaged || !devOrigin) {
      nextHeaders['Content-Security-Policy'] = [PACKAGED_CSP]
    }
    callback({ responseHeaders: nextHeaders })
  })

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedOrigin(url, rendererRoot, devOrigin)) event.preventDefault()
  })
  mainWindow.webContents.on('will-redirect', (event, url) => {
    if (!isTrustedOrigin(url, rendererRoot, devOrigin)) event.preventDefault()
  })
  mainWindow.webContents.on('did-fail-load', (_e, code, _d, _u, isMainFrame) => {
    if (code === -3 || !isMainFrame || !mainWindow || mainWindow.isDestroyed()) return
    if (fs.existsSync(rendererErrorHtmlPath)) {
      void mainWindow.loadFile(rendererErrorHtmlPath)
    }
  })

  // Register ALL Zod-validated IPC handlers BEFORE loading renderer (deferLoad redline)
  clearIpcHandlers()

  // Storage — snapshot
  ipcMain.handle('atlas:load', (event) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    return store!.load()
  })
  ipcMain.handle('atlas:save', (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = SavePayloadSchema.safeParse(rawPayload)
    if (!parsed.success || !isValidAtlasSealSnapshot(parsed.data.snapshot)) {
      throw new Error('INVALID_IPC_PAYLOAD')
    }
    return store!.save(parsed.data.snapshot, parsed.data.options)
  })

  // Storage — media blobs
  ipcMain.handle('atlas:media:put', (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = MediaPutSchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    store!.putMedia(parsed.data.id, parsed.data.blob)
  })
  ipcMain.handle('atlas:media:get', (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = MediaIdSchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    return store!.getMedia(parsed.data.id)
  })
  ipcMain.handle('atlas:media:delete', (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = MediaIdSchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    store!.deleteMedia(parsed.data.id)
  })
  ipcMain.handle('atlas:media:list', (event) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    return store!.listMediaIds()
  })
  ipcMain.handle('atlas:media:clear', (event) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    store!.clearAllMedia()
  })

  // Storage — pre-import rollback
  ipcMain.handle('atlas:rollback:save', (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = RollbackSaveSchema.safeParse(rawPayload)
    if (!parsed.success || !isValidAtlasSealSnapshot(parsed.data.snapshot)) {
      throw new Error('INVALID_IPC_PAYLOAD')
    }
    store!.saveRollbackBackup({
      id: parsed.data.id,
      createdAt: parsed.data.createdAt,
      reason: parsed.data.reason,
      ...(parsed.data.sourceLabel ? { sourceLabel: parsed.data.sourceLabel } : {}),
      snapshot: parsed.data.snapshot,
      ...(parsed.data.media ? { media: parsed.data.media } : {})
    })
  })
  ipcMain.handle('atlas:rollback:getLatest', (event) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    return store!.getLatestRollbackBackup()
  })
  ipcMain.handle('atlas:rollback:clear', (event) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    store!.clearRollbackBackup()
  })
  ipcMain.handle('atlas:rollback:restore', (event) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    return store!.restoreRollbackBackup()
  })

  // Bundled local renderer asset reader (keeps renderer `connect-src 'none'`)
  ipcMain.handle('atlas:asset:read', (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = ReadAssetSchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    const relNormalized = parsed.data.relPath.replace(/\\/g, '/').replace(/^\.?\/+/, '')
    if (
      relNormalized.length === 0 ||
      relNormalized.includes('\0') ||
      relNormalized.split('/').includes('..') ||
      !ALLOWED_ASSET_PREFIX_RE.test(relNormalized)
    ) {
      throw new Error('INVALID_ASSET_PATH')
    }
    const baseRoot =
      !app.isPackaged && devOrigin
        ? path.resolve(__dirname, '../../../web/public')
        : rendererRoot
    const resolvedBase = path.resolve(baseRoot)
    const candidate = path.resolve(resolvedBase, relNormalized)
    const relCheck = path.relative(resolvedBase, candidate)
    if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
      throw new Error('INVALID_ASSET_PATH')
    }
    if (!fs.existsSync(candidate)) {
      throw new Error('ASSET_NOT_FOUND')
    }
    const isInsideAsar = resolvedBase.toLowerCase().includes('.asar')
    if (!isInsideAsar) {
      const realBase = fs.realpathSync(resolvedBase)
      const realCandidate = fs.realpathSync(candidate)
      const normBase = process.platform === 'win32' ? realBase.toLowerCase() : realBase
      const normCandidate = process.platform === 'win32' ? realCandidate.toLowerCase() : realCandidate
      const realRel = path.relative(normBase, normCandidate)
      if (!realRel || realRel.startsWith('..') || path.isAbsolute(realRel)) {
        throw new Error('INVALID_ASSET_PATH')
      }
    }
    const stat = fs.statSync(candidate)
    if (!stat.isFile() || stat.size > MAX_BUNDLED_ASSET_BYTES) {
      throw new Error('ASSET_UNREADABLE')
    }
    const buf = fs.readFileSync(candidate)
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
  })

  // Native file dialogs
  ipcMain.handle('atlas:dialog:saveBinary', async (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = SaveBinarySchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    const safeName = sanitizeDialogFilename(parsed.data.filename)
    const parentWindow = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
    const dialogOpts = {
      defaultPath: path.join(app.getPath('downloads'), safeName),
      filters: buildFiltersForFilename(safeName, parsed.data.mimeType)
    }
    const result = parentWindow
      ? await dialog.showSaveDialog(parentWindow, dialogOpts)
      : await dialog.showSaveDialog(dialogOpts)
    if (result.canceled || !result.filePath) return false
    fs.writeFileSync(result.filePath, Buffer.from(parsed.data.bytes.buffer, parsed.data.bytes.byteOffset, parsed.data.bytes.byteLength))
    return true
  })

  ipcMain.handle('atlas:dialog:openBinary', async (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = OpenBinarySchema.safeParse(rawPayload ?? {})
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    const parentWindow = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
    const dialogOpts = {
      properties: ['openFile'] as Array<'openFile'>,
      filters: buildFiltersForAccept(parsed.data.accept)
    }
    const result = parentWindow
      ? await dialog.showOpenDialog(parentWindow, dialogOpts)
      : await dialog.showOpenDialog(dialogOpts)
    if (result.canceled || result.filePaths.length === 0) return null
    const filePath = result.filePaths[0]!
    const stat = fs.statSync(filePath)
    if (!stat.isFile() || stat.size > LAN_SYNC_MAX_PACKAGE_BYTES) {
      throw new Error('FILE_TOO_LARGE')
    }
    const buf = fs.readFileSync(filePath)
    return {
      name: path.basename(filePath),
      bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength)
    }
  })

  // LAN Same-Wi-Fi direct transfer (lazy server initialization on explicit start)
  ipcMain.handle('atlas:lanSync:start', async (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = LanStartSchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    return getLanServer().start(parsed.data)
  })
  ipcMain.handle('atlas:lanSync:stop', async (event) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    if (lanServer) {
      await lanServer.stop('explicit')
    }
  })
  ipcMain.handle('atlas:lanSync:pullFromUri', async (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = LanPullSchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    return pullSealpackFromUri(parsed.data.qrUri)
  })
  ipcMain.handle('atlas:lanSync:pushToUri', async (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = LanPushSchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    await pushSealpackToUri(parsed.data.qrUri, parsed.data.bytes)
  })

  // Offline ICAO 9303 MRZ OCR in isolated Node worker (keeps renderer `connect-src 'none'`)
  ipcMain.handle('atlas:ocr:recognizeMrz', async (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = OcrRecognizeMrzSchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    const baseRoot =
      !app.isPackaged && devOrigin
        ? path.resolve(__dirname, '../../../web/public')
        : rendererRoot
    const ocrDir = path.join(baseRoot, 'ocr')
    return recognizeMrzInWorker(parsed.data.bytes, ocrDir)
  })

  // Manual GitHub Release update checker & SHA-256-verified installer download (keeps renderer `connect-src 'none'`)
  ipcMain.handle('atlas:updater:check', async (event) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const platform = process.platform === 'darwin' ? ('macos' as const) : ('windows' as const)
    const arch = process.arch === 'arm64' ? ('arm64' as const) : ('x64' as const)
    const windowsVariant =
      platform === 'windows' && Boolean(process.env.PORTABLE_EXECUTABLE_FILE)
        ? ('portable' as const)
        : ('setup' as const)
    return checkForDesktopUpdates({
      currentVersion: app.getVersion(),
      platform,
      arch,
      windowsVariant
    })
  })

  ipcMain.handle('atlas:updater:download', async (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = UpdaterDownloadSchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    if (updaterDownloadPending) {
      throw new Error('UPDATE_DOWNLOAD_IN_PROGRESS')
    }
    updaterDownloadPending = true
    try {
      const safeName = sanitizeDialogFilename(parsed.data.assetName)
      const parentWindow = BrowserWindow.fromWebContents(event.sender) ?? mainWindow
      const dialogOpts = {
        defaultPath: path.join(app.getPath('downloads'), safeName),
        filters: buildFiltersForFilename(safeName)
      }
      const saveChoice = parentWindow
        ? await dialog.showSaveDialog(parentWindow, dialogOpts)
        : await dialog.showSaveDialog(dialogOpts)
      if (saveChoice.canceled || !saveChoice.filePath) {
        return {
          canceled: true,
          assetName: parsed.data.assetName,
          bytes: 0,
          sha256: '',
          verified: false
        }
      }

      const result = await downloadAndVerifyFile({
        assetName: parsed.data.assetName,
        downloadUrl: parsed.data.downloadUrl,
        expectedSha256: parsed.data.expectedSha256,
        destPath: saveChoice.filePath,
        userAgent: `AtlasSeal/${app.getVersion()} (${process.platform}; ${process.arch})`,
        onProgress: (progress) => {
          if (!event.sender.isDestroyed()) {
            event.sender.send('atlas:updater:progress', progress)
          }
        }
      })
      if (result.verified && result.savedPath) {
        shell.showItemInFolder(result.savedPath)
      }
      return result
    } finally {
      updaterDownloadPending = false
    }
  })

  ipcMain.handle('atlas:updater:cancel', (event) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    return cancelActiveDesktopUpdateDownload()
  })

  ipcMain.handle('atlas:updater:openRelease', async (event, rawPayload: unknown) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const parsed = UpdaterOpenReleaseSchema.safeParse(rawPayload)
    if (!parsed.success) throw new Error('INVALID_IPC_PAYLOAD')
    const safeUrl = assertTrustedUpdateUrl(parsed.data.url, 'release')
    await shell.openExternal(safeUrl)
  })

  // System metadata
  ipcMain.handle('atlas:system:info', (event) => {
    assertTrustedSender(event, rendererRoot, devOrigin)
    const platform = process.platform === 'darwin' ? ('macos' as const) : ('windows' as const)
    return {
      platform,
      arch: process.arch === 'arm64' ? ('arm64' as const) : ('x64' as const),
      windowsVariant:
        platform === 'windows' && Boolean(process.env.PORTABLE_EXECUTABLE_FILE)
          ? ('portable' as const)
          : ('setup' as const),
      deviceName: os.hostname() || APP_PRODUCT_NAME,
      appVersion: app.getVersion()
    }
  })

  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('closed', () => {
    cancelActiveDesktopUpdateDownload()
    void lanServer?.stop('window_closed')
    mainWindow = null
  })

  if (!app.isPackaged && devOrigin) {
    void mainWindow.loadURL(devOrigin)
  } else {
    void mainWindow.loadFile(rendererHtmlPath)
  }
}

app.whenReady().then(() => {
  if (isStep0Probe) {
    executeStep0ProbeAndExit()
    return
  }
  installMacApplicationMenu()
  bootWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      bootWindow()
    }
  })
})

app.on('before-quit', () => {
  cancelActiveDesktopUpdateDownload()
  clearIpcHandlers()
  clearCachedOcrAssets()
  void lanServer?.stop('window_closed')
  lanServer = null
  store?.close()
  store = null
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
