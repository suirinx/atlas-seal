import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react'
import {
  createEmptySnapshot,
  generateEntityId,
  redactSnapshotForDisplay,
  t,
  type AppLocale,
  type AppTheme,
  type AtlasSealSnapshot,
  type MediaAssetMeta
} from '@atlas-seal/core'
import {
  compressImageFile,
  isReadOnlyStorageHealth,
  type AtlasSealDataStore,
  type MediaBlobRecord,
  type RollbackBackupRecord,
  type StorageHealth
} from '@atlas-seal/storage'
import {
  createWebPlatformBridge,
  toArrayBufferBytes,
  type PlatformBridge
} from '../platform/PlatformBridge'

export type AppTabId =
  | 'globe'
  | 'passport'
  | 'visa'
  | 'mustVisit'
  | 'parallel'
  | 'trips'
  | 'blindbox'
  | 'stats'
  | 'sync'
  | 'settings'

export type CeremonyKind = 'entry' | 'province' | 'city' | 'milestone' | 'combo'

export interface CeremonyItem {
  kind: CeremonyKind
  id: string
  title: string
  subtitle: string
  date?: string
  color?: string
}

export type ToastTone = 'info' | 'success' | 'warning' | 'danger'

export interface ToastItem {
  id: string
  message: string
  tone: ToastTone
}

export interface AtlasContextValue {
  /** Real unredacted snapshot. When `privacyMode === true`, UI MUST render `displaySnapshot` or mask sensitive text. */
  snapshot: AtlasSealSnapshot
  /** Display-safe snapshot redacted via `redactSnapshotForDisplay` whenever `privacyMode === true`. */
  displaySnapshot: AtlasSealSnapshot
  revision: number
  storageHealth: StorageHealth
  storageReason: string | null
  corruptedRaw: string | null
  quarantinePath: string | null
  isReadOnly: boolean
  isLoading: boolean
  isDemoMode: boolean

  locale: AppLocale
  setLocale: (next: AppLocale) => Promise<void>
  theme: AppTheme
  setTheme: (next: AppTheme) => Promise<void>
  privacyMode: boolean
  setPrivacyMode: (enabled: boolean) => Promise<void>

  activeTab: AppTabId
  setActiveTab: (tab: AppTabId) => void
  selectedVisitId: string | null
  setSelectedVisitId: (visitId: string | null) => void
  jumpToVisit: (visitId: string) => void
  intakeModalOpen: boolean
  setIntakeModalOpen: (open: boolean) => void

  store: AtlasSealDataStore
  bridge: PlatformBridge

  updateSnapshot: (updater: (prev: AtlasSealSnapshot) => AtlasSealSnapshot) => Promise<boolean>
  overwriteFromImport: (
    nextSnapshot: AtlasSealSnapshot,
    nextMedia: Record<string, { mimeType: string; bytes: Uint8Array }>,
    label?: string
  ) => Promise<boolean>
  restoreRollbackBackup: () => Promise<boolean>
  latestRollback: RollbackBackupRecord | null
  refreshRollback: () => Promise<void>
  resetCorruptedStorage: () => Promise<boolean>
  reloadFromStore: () => Promise<void>
  toggleDemoMode: () => Promise<void>

  unlockedVisaDek: CryptoKey | null
  setUnlockedVisaDek: (dek: CryptoKey | null) => void

  pendingCeremonies: CeremonyItem[]
  triggerCeremony: (item: CeremonyItem) => void
  dismissCeremony: () => void

  getMediaObjectUrl: (id: string) => Promise<string | null>
  saveCompressedPhoto: (file: File) => Promise<{ id: string; meta: MediaAssetMeta }>
  putRawMedia: (id: string, blob: MediaBlobRecord) => Promise<void>
  getRawMedia: (id: string) => Promise<MediaBlobRecord | null>
  deleteRawMedia: (id: string) => Promise<void>

  toasts: ToastItem[]
  toast: (message: string, tone?: ToastTone) => void
  dismissToast: (id: string) => void
}

const AtlasContext = createContext<AtlasContextValue | null>(null)

const VISA_DEK_IDLE_LOCK_MS = 5 * 60 * 1000
const TOAST_TTL_MS = 4500
const MAX_CACHED_MEDIA_URLS = 36

function revokeObjectUrlSafely(url: string): void {
  try {
    URL.revokeObjectURL(url)
  } catch {
    /* ignore */
  }
}

export interface AtlasProviderProps {
  store: AtlasSealDataStore
  bridge?: PlatformBridge
  initialTab?: AppTabId
  children: ReactNode
}

export function AtlasProvider({
  store,
  bridge: providedBridge,
  initialTab = 'globe',
  children
}: AtlasProviderProps) {
  const bridge = useMemo(() => providedBridge ?? createWebPlatformBridge(), [providedBridge])

  const [snapshot, setSnapshot] = useState<AtlasSealSnapshot>(() => createEmptySnapshot())
  const [revision, setRevision] = useState(0)
  const [storageHealth, setStorageHealth] = useState<StorageHealth>('not_found_clean')
  const [storageReason, setStorageReason] = useState<string | null>(null)
  const [corruptedRaw, setCorruptedRaw] = useState<string | null>(null)
  const [quarantinePath, setQuarantinePath] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isDemoMode, setIsDemoMode] = useState(false)

  const [activeTab, setActiveTab] = useState<AppTabId>(initialTab)
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null)
  const [intakeModalOpen, setIntakeModalOpen] = useState(false)
  const [latestRollback, setLatestRollback] = useState<RollbackBackupRecord | null>(null)
  const [unlockedVisaDek, setUnlockedVisaDekState] = useState<CryptoKey | null>(null)
  const [pendingCeremonies, setPendingCeremonies] = useState<CeremonyItem[]>([])
  const [toasts, setToasts] = useState<ToastItem[]>([])

  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot
  const revisionRef = useRef(revision)
  revisionRef.current = revision
  const isDemoModeRef = useRef(isDemoMode)
  isDemoModeRef.current = isDemoMode
  const storageHealthRef = useRef(storageHealth)
  storageHealthRef.current = storageHealth
  const demoRealSnapshotRef = useRef<AtlasSealSnapshot | null>(null)
  const demoMediaRef = useRef<Map<string, MediaBlobRecord>>(new Map())
  const mediaUrlCacheRef = useRef<Map<string, string>>(new Map())
  const writeQueueRef = useRef<Promise<unknown>>(Promise.resolve())
  const dekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const toastTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const isReadOnly = isReadOnlyStorageHealth(storageHealth)
  const locale: AppLocale = snapshot.profile.locale
  const theme: AppTheme = snapshot.profile.theme
  const privacyMode: boolean = snapshot.profile.privacyMode

  const displaySnapshot = useMemo(
    () => redactSnapshotForDisplay(snapshot, privacyMode),
    [snapshot, privacyMode]
  )

  const clearMediaUrlCache = useCallback(() => {
    for (const url of mediaUrlCacheRef.current.values()) {
      revokeObjectUrlSafely(url)
    }
    mediaUrlCacheRef.current.clear()
  }, [])

  const revokeCachedMediaUrl = useCallback((id: string) => {
    const existing = mediaUrlCacheRef.current.get(id)
    if (existing !== undefined) {
      revokeObjectUrlSafely(existing)
      mediaUrlCacheRef.current.delete(id)
    }
  }, [])

  const cacheMediaObjectUrl = useCallback((id: string, url: string) => {
    const cache = mediaUrlCacheRef.current
    const existing = cache.get(id)
    if (existing !== undefined) {
      if (existing !== url) {
        revokeObjectUrlSafely(existing)
      }
      cache.delete(id)
    }
    cache.set(id, url)
    while (cache.size > MAX_CACHED_MEDIA_URLS) {
      const oldestKey = cache.keys().next().value
      if (oldestKey === undefined) break
      const oldestUrl = cache.get(oldestKey)
      cache.delete(oldestKey)
      if (oldestUrl !== undefined) {
        revokeObjectUrlSafely(oldestUrl)
      }
    }
  }, [])

  const dismissToast = useCallback((id: string) => {
    const timer = toastTimersRef.current.get(id)
    if (timer) {
      clearTimeout(timer)
      toastTimersRef.current.delete(id)
    }
    setToasts((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const toast = useCallback(
    (message: string, tone: ToastTone = 'info') => {
      const id = generateEntityId('toast')
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }])
      const timer = setTimeout(() => {
        toastTimersRef.current.delete(id)
        setToasts((prev) => prev.filter((item) => item.id !== id))
      }, TOAST_TTL_MS)
      toastTimersRef.current.set(id, timer)
    },
    []
  )

  const refreshRollback = useCallback(async () => {
    try {
      const latest = await store.getLatestRollbackBackup()
      setLatestRollback(latest)
    } catch {
      setLatestRollback(null)
    }
  }, [store])

  const reloadFromStore = useCallback(async () => {
    setIsLoading(true)
    try {
      const res = await store.load()
      setSnapshot(res.snapshot)
      snapshotRef.current = res.snapshot
      setRevision(res.revision)
      revisionRef.current = res.revision
      setStorageHealth(res.health)
      storageHealthRef.current = res.health
      setStorageReason(res.reason)
      setCorruptedRaw(res.corruptedRaw)
      setQuarantinePath(res.quarantinePath)
      await refreshRollback()
    } finally {
      setIsLoading(false)
    }
  }, [store, refreshRollback])

  useEffect(() => {
    void reloadFromStore()
    const unsubscribe = store.subscribe?.(() => {
      if (!isDemoModeRef.current) {
        void reloadFromStore()
      }
    })
    return () => {
      unsubscribe?.()
      clearMediaUrlCache()
      if (dekTimerRef.current) clearTimeout(dekTimerRef.current)
      for (const timer of toastTimersRef.current.values()) {
        clearTimeout(timer)
      }
      toastTimersRef.current.clear()
    }
  }, [store, reloadFromStore, clearMediaUrlCache])

  // Synchronize document theme, native system bar icons, and language attributes
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = theme
      document.documentElement.lang = locale
    }
    try {
      bridge.setStatusBarStyle?.(theme)
    } catch {
      /* non-fatal */
    }
  }, [theme, locale, bridge])

  // Clear unlocked Visa Vault DEK whenever Privacy Mode turns ON
  useEffect(() => {
    if (privacyMode && unlockedVisaDek !== null) {
      setUnlockedVisaDekState(null)
    }
  }, [privacyMode, unlockedVisaDek])

  // 5-minute idle auto-lock for unlocked Visa Vault DEK
  useEffect(() => {
    if (!unlockedVisaDek) {
      if (dekTimerRef.current) {
        clearTimeout(dekTimerRef.current)
        dekTimerRef.current = null
      }
      return
    }

    const resetIdleTimer = () => {
      if (dekTimerRef.current) clearTimeout(dekTimerRef.current)
      dekTimerRef.current = setTimeout(() => {
        setUnlockedVisaDekState(null)
        dekTimerRef.current = null
      }, VISA_DEK_IDLE_LOCK_MS)
    }

    resetIdleTimer()
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', resetIdleTimer, { passive: true })
      window.addEventListener('keydown', resetIdleTimer, { passive: true })
    }
    return () => {
      if (dekTimerRef.current) {
        clearTimeout(dekTimerRef.current)
        dekTimerRef.current = null
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pointerdown', resetIdleTimer)
        window.removeEventListener('keydown', resetIdleTimer)
      }
    }
  }, [unlockedVisaDek])

  const setUnlockedVisaDek = useCallback((dek: CryptoKey | null) => {
    setUnlockedVisaDekState(dek)
  }, [])

  const updateSnapshot = useCallback(
    async (updater: (prev: AtlasSealSnapshot) => AtlasSealSnapshot): Promise<boolean> => {
      const run = async (): Promise<boolean> => {
        const now = new Date().toISOString()

        // In Demo Mode, mutate only the isolated in-memory demo snapshot so real user storage stays untouched.
        if (isDemoModeRef.current) {
          const next = updater(snapshotRef.current)
          const stamped: AtlasSealSnapshot = { ...next, updatedAt: now }
          snapshotRef.current = stamped
          setSnapshot(stamped)
          return true
        }

        if (isReadOnlyStorageHealth(storageHealthRef.current)) {
          toast(t(snapshotRef.current.profile.locale, 'settings.corruptedBanner'), 'danger')
          return false
        }

        const current = snapshotRef.current
        const nextRaw = updater(current)
        const stamped: AtlasSealSnapshot = { ...nextRaw, updatedAt: now }
        let res = await store.save(stamped, { expectedRevision: revisionRef.current })

        // Single optimistic retry if another tab bumped the revision concurrently
        if (!res.ok && res.snapshot && res.revision !== undefined && !isReadOnlyStorageHealth(res.health ?? 'healthy')) {
          const rebased: AtlasSealSnapshot = { ...updater(res.snapshot), updatedAt: now }
          res = await store.save(rebased, { expectedRevision: res.revision })
          if (res.ok) {
            snapshotRef.current = rebased
            setSnapshot(rebased)
            if (res.revision !== undefined) {
              revisionRef.current = res.revision
              setRevision(res.revision)
            }
            if (res.health) {
              storageHealthRef.current = res.health
              setStorageHealth(res.health)
            }
            return true
          }
        }

        if (!res.ok) {
          if (res.health) {
            storageHealthRef.current = res.health
            setStorageHealth(res.health)
          }
          if (res.corruptedRaw !== undefined) {
            setCorruptedRaw(res.corruptedRaw)
          }
          toast(res.error ?? 'Failed to persist changes.', 'danger')
          return false
        }

        snapshotRef.current = stamped
        setSnapshot(stamped)
        if (res.revision !== undefined) {
          revisionRef.current = res.revision
          setRevision(res.revision)
        }
        if (res.health) {
          storageHealthRef.current = res.health
          setStorageHealth(res.health)
        }
        return true
      }

      const queued = writeQueueRef.current.then(run, run)
      writeQueueRef.current = queued.then(
        () => undefined,
        () => undefined
      )
      return queued
    },
    [store, toast]
  )

  const updateUiProfilePreference = useCallback(
    async (patch: Partial<AtlasSealSnapshot['profile']>) => {
      if (isReadOnlyStorageHealth(storageHealthRef.current) && !isDemoModeRef.current) {
        const next: AtlasSealSnapshot = {
          ...snapshotRef.current,
          profile: {
            ...snapshotRef.current.profile,
            ...patch
          }
        }
        snapshotRef.current = next
        setSnapshot(next)
        return
      }
      await updateSnapshot((prev) => ({
        ...prev,
        profile: {
          ...prev.profile,
          ...patch,
          updatedAt: new Date().toISOString()
        }
      }))
    },
    [updateSnapshot]
  )

  const setLocale = useCallback(
    async (next: AppLocale) => {
      await updateUiProfilePreference({ locale: next })
    },
    [updateUiProfilePreference]
  )

  const setTheme = useCallback(
    async (next: AppTheme) => {
      await updateUiProfilePreference({ theme: next })
    },
    [updateUiProfilePreference]
  )

  const clearAllToasts = useCallback(() => {
    for (const timer of toastTimersRef.current.values()) {
      clearTimeout(timer)
    }
    toastTimersRef.current.clear()
    setToasts([])
  }, [])

  const setPrivacyMode = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        setUnlockedVisaDekState(null)
        clearAllToasts()
      }
      await updateUiProfilePreference({ privacyMode: enabled })
    },
    [updateUiProfilePreference, clearAllToasts]
  )

  const overwriteFromImport = useCallback(
    async (
      nextSnapshot: AtlasSealSnapshot,
      nextMedia: Record<string, { mimeType: string; bytes: Uint8Array }>,
      label?: string
    ): Promise<boolean> => {
      const run = async (): Promise<boolean> => {
        if (isReadOnlyStorageHealth(storageHealthRef.current)) {
          toast(t(snapshotRef.current.profile.locale, 'settings.corruptedBanner'), 'danger')
          return false
        }

        try {
          // 1. Always capture the real persisted archive + media BEFORE overwriting.
          const persisted = await store.load()
          const existingMediaIds = await store.listMediaIds()
          const backupMedia: Record<string, MediaBlobRecord> = {}
          for (const mediaId of existingMediaIds) {
            const blob = await store.getMedia(mediaId)
            if (blob) {
              backupMedia[mediaId] = blob
            }
          }

          const backup: RollbackBackupRecord = {
            id: generateEntityId('rollback'),
            createdAt: new Date().toISOString(),
            reason: 'pre-import',
            sourceLabel: label,
            snapshot: persisted.snapshot,
            media: backupMedia
          }
          await store.saveRollbackBackup(backup)

          // 2. Persist incoming snapshot and replace media blobs atomically.
          const stamped: AtlasSealSnapshot = {
            ...nextSnapshot,
            updatedAt: new Date().toISOString()
          }
          const saveRes = await store.save(stamped)
          if (!saveRes.ok) {
            toast(saveRes.error ?? 'Failed to overwrite archive.', 'danger')
            return false
          }

          await store.clearAllMedia()
          for (const [mediaId, entry] of Object.entries(nextMedia)) {
            await store.putMedia(mediaId, {
              mimeType: entry.mimeType,
              bytes: entry.bytes,
              updatedAt: stamped.updatedAt
            })
          }

          clearMediaUrlCache()
          demoMediaRef.current.clear()
          demoRealSnapshotRef.current = null
          setIsDemoMode(false)
          isDemoModeRef.current = false
          setUnlockedVisaDekState(null)

          snapshotRef.current = stamped
          setSnapshot(stamped)
          if (saveRes.revision !== undefined) {
            revisionRef.current = saveRes.revision
            setRevision(saveRes.revision)
          }
          if (saveRes.health) {
            storageHealthRef.current = saveRes.health
            setStorageHealth(saveRes.health)
          }
          await refreshRollback()
          return true
        } catch (err) {
          toast(err instanceof Error ? err.message : 'Import overwrite failed.', 'danger')
          return false
        }
      }

      const queued = writeQueueRef.current.then(run, run)
      writeQueueRef.current = queued.then(
        () => undefined,
        () => undefined
      )
      return queued
    },
    [store, clearMediaUrlCache, refreshRollback, toast]
  )

  const restoreRollbackBackup = useCallback(async (): Promise<boolean> => {
    const run = async (): Promise<boolean> => {
      try {
        let ok = false
        if (typeof store.restoreRollbackBackup === 'function') {
          const res = await store.restoreRollbackBackup()
          ok = res.ok
          if (!res.ok) {
            toast(res.error ?? 'Rollback restore failed.', 'danger')
            return false
          }
        } else {
          const backup = await store.getLatestRollbackBackup()
          if (!backup) {
            toast('No rollback backup available.', 'warning')
            return false
          }
          const res = await store.save(backup.snapshot)
          if (!res.ok) {
            toast(res.error ?? 'Rollback restore failed.', 'danger')
            return false
          }
          if (backup.media) {
            await store.clearAllMedia()
            for (const [mediaId, blob] of Object.entries(backup.media)) {
              await store.putMedia(mediaId, blob)
            }
          }
          ok = true
        }

        if (ok) {
          clearMediaUrlCache()
          demoMediaRef.current.clear()
          demoRealSnapshotRef.current = null
          setIsDemoMode(false)
          isDemoModeRef.current = false
          setUnlockedVisaDekState(null)
          await reloadFromStore()
        }
        return ok
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Rollback restore failed.', 'danger')
        return false
      }
    }

    const queued = writeQueueRef.current.then(run, run)
    writeQueueRef.current = queued.then(
      () => undefined,
      () => undefined
    )
    return queued
  }, [store, clearMediaUrlCache, reloadFromStore, toast])

  const resetCorruptedStorage = useCallback(async (): Promise<boolean> => {
    if (!isReadOnlyStorageHealth(storageHealthRef.current)) return false
    const empty = createEmptySnapshot({
      locale: snapshotRef.current.profile.locale,
      theme: snapshotRef.current.profile.theme,
      privacyMode: snapshotRef.current.profile.privacyMode
    })
    const res = await store.save(empty, {
      allowOverwriteCorrupted: true,
      confirmedCorruptedRaw: corruptedRaw
    })
    if (!res.ok) {
      toast(res.error ?? 'Storage reset refused.', 'danger')
      return false
    }
    clearMediaUrlCache()
    setUnlockedVisaDekState(null)
    await reloadFromStore()
    return true
  }, [store, corruptedRaw, clearMediaUrlCache, reloadFromStore, toast])

  const toggleDemoMode = useCallback(async () => {
    if (!isDemoModeRef.current) {
      const { createDemoTravelerSnapshot } = await import('@atlas-seal/core/demo')
      if (isDemoModeRef.current) return
      setUnlockedVisaDekState(null)
      clearMediaUrlCache()
      const current = snapshotRef.current
      demoRealSnapshotRef.current = current
      demoMediaRef.current.clear()
      const demo = createDemoTravelerSnapshot()
      // Preserve current user locale, theme, and privacy mode when entering demo mode.
      const adaptedDemo: AtlasSealSnapshot = {
        ...demo,
        profile: {
          ...demo.profile,
          locale: current.profile.locale,
          theme: current.profile.theme,
          privacyMode: current.profile.privacyMode
        }
      }
      isDemoModeRef.current = true
      setIsDemoMode(true)
      snapshotRef.current = adaptedDemo
      setSnapshot(adaptedDemo)
      toast(t(current.profile.locale, 'common.demoActive'), 'info')
    } else {
      setUnlockedVisaDekState(null)
      clearMediaUrlCache()
      const currentLocale = snapshotRef.current.profile.locale
      const currentTheme = snapshotRef.current.profile.theme
      const currentPrivacy = snapshotRef.current.profile.privacyMode
      isDemoModeRef.current = false
      setIsDemoMode(false)
      demoMediaRef.current.clear()

      if (demoRealSnapshotRef.current) {
        const realPrev = demoRealSnapshotRef.current
        const prefsChanged =
          realPrev.profile.locale !== currentLocale ||
          realPrev.profile.theme !== currentTheme ||
          realPrev.profile.privacyMode !== currentPrivacy
        const restored: AtlasSealSnapshot = {
          ...realPrev,
          profile: {
            ...realPrev.profile,
            locale: currentLocale,
            theme: currentTheme,
            privacyMode: currentPrivacy,
            updatedAt: prefsChanged ? new Date().toISOString() : realPrev.profile.updatedAt
          }
        }
        demoRealSnapshotRef.current = null
        snapshotRef.current = restored
        setSnapshot(restored)

        // Persist any locale/theme/privacy preference changes made while browsing Demo Mode
        if (prefsChanged && !isReadOnlyStorageHealth(storageHealthRef.current)) {
          await updateSnapshot((prev) => ({
            ...prev,
            profile: {
              ...prev.profile,
              locale: currentLocale,
              theme: currentTheme,
              privacyMode: currentPrivacy,
              updatedAt: new Date().toISOString()
            }
          }))
        }
      } else {
        await reloadFromStore()
      }
    }
  }, [clearMediaUrlCache, reloadFromStore, toast, updateSnapshot])

  const jumpToVisit = useCallback((visitId: string) => {
    setSelectedVisitId(visitId)
    setActiveTab('trips')
  }, [])

  const triggerCeremony = useCallback((item: CeremonyItem) => {
    setPendingCeremonies((prev) => [...prev, item])
  }, [])

  const dismissCeremony = useCallback(() => {
    setPendingCeremonies((prev) => prev.slice(1))
  }, [])

  const getMediaObjectUrl = useCallback(
    async (id: string): Promise<string | null> => {
      const cache = mediaUrlCacheRef.current
      const cached = cache.get(id)
      if (cached) {
        // Refresh LRU recency on hit
        cache.delete(id)
        cache.set(id, cached)
        return cached
      }

      // In Demo Mode, strictly isolate from real persisted user media blobs.
      if (isDemoModeRef.current) {
        const demoBlob = demoMediaRef.current.get(id)
        if (!demoBlob) return null
        const url = URL.createObjectURL(
          new Blob([toArrayBufferBytes(demoBlob.bytes)], {
            type: demoBlob.mimeType || 'image/webp'
          })
        )
        cacheMediaObjectUrl(id, url)
        return url
      }

      const record = await store.getMedia(id)
      if (!record || isDemoModeRef.current) return null

      const raceCached = cache.get(id)
      if (raceCached) {
        cache.delete(id)
        cache.set(id, raceCached)
        return raceCached
      }

      const blob = new Blob([toArrayBufferBytes(record.bytes)], {
        type: record.mimeType || 'image/webp'
      })
      const url = URL.createObjectURL(blob)
      cacheMediaObjectUrl(id, url)
      return url
    },
    [store, cacheMediaObjectUrl]
  )

  const saveCompressedPhoto = useCallback(
    async (file: File): Promise<{ id: string; meta: MediaAssetMeta }> => {
      const compressed = await compressImageFile(file, 1600, 0.82)
      const now = new Date().toISOString()
      const safeId = `med_${compressed.sha256.slice(0, 16)}_${Date.now().toString(36)}`
      const blobRecord: MediaBlobRecord = {
        mimeType: compressed.mimeType,
        bytes: compressed.bytes,
        sha256: compressed.sha256,
        updatedAt: now
      }

      if (isDemoModeRef.current) {
        demoMediaRef.current.set(safeId, blobRecord)
      } else {
        await store.putMedia(safeId, blobRecord)
      }

      const meta: MediaAssetMeta = {
        id: safeId,
        sha256: compressed.sha256,
        mimeType: compressed.mimeType,
        byteLength: compressed.bytes.byteLength,
        width: compressed.width,
        height: compressed.height,
        createdAt: now
      }
      return { id: safeId, meta }
    },
    [store]
  )

  const putRawMedia = useCallback(
    async (id: string, blob: MediaBlobRecord): Promise<void> => {
      if (!isDemoModeRef.current && isReadOnlyStorageHealth(storageHealthRef.current)) {
        throw new Error('Storage is in read-only recovery mode.')
      }
      revokeCachedMediaUrl(id)
      if (isDemoModeRef.current) {
        demoMediaRef.current.set(id, blob)
      } else {
        await store.putMedia(id, blob)
      }
    },
    [store, revokeCachedMediaUrl]
  )

  const getRawMedia = useCallback(
    async (id: string): Promise<MediaBlobRecord | null> => {
      if (isDemoModeRef.current) {
        return demoMediaRef.current.get(id) ?? null
      }
      const record = await store.getMedia(id)
      if (!record || isDemoModeRef.current) return null
      return record
    },
    [store]
  )

  const deleteRawMedia = useCallback(
    async (id: string): Promise<void> => {
      if (!isDemoModeRef.current && isReadOnlyStorageHealth(storageHealthRef.current)) {
        throw new Error('Storage is in read-only recovery mode.')
      }
      revokeCachedMediaUrl(id)
      if (isDemoModeRef.current) {
        demoMediaRef.current.delete(id)
      } else {
        await store.deleteMedia(id)
      }
    },
    [store, revokeCachedMediaUrl]
  )

  const value: AtlasContextValue = useMemo(
    () => ({
      snapshot,
      displaySnapshot,
      revision,
      storageHealth,
      storageReason,
      corruptedRaw,
      quarantinePath,
      isReadOnly,
      isLoading,
      isDemoMode,
      locale,
      setLocale,
      theme,
      setTheme,
      privacyMode,
      setPrivacyMode,
      activeTab,
      setActiveTab,
      selectedVisitId,
      setSelectedVisitId,
      jumpToVisit,
      intakeModalOpen,
      setIntakeModalOpen,
      store,
      bridge,
      updateSnapshot,
      overwriteFromImport,
      restoreRollbackBackup,
      latestRollback,
      refreshRollback,
      resetCorruptedStorage,
      reloadFromStore,
      toggleDemoMode,
      unlockedVisaDek,
      setUnlockedVisaDek,
      pendingCeremonies,
      triggerCeremony,
      dismissCeremony,
      getMediaObjectUrl,
      saveCompressedPhoto,
      putRawMedia,
      getRawMedia,
      deleteRawMedia,
      toasts,
      toast,
      dismissToast
    }),
    [
      snapshot,
      displaySnapshot,
      revision,
      storageHealth,
      storageReason,
      corruptedRaw,
      quarantinePath,
      isReadOnly,
      isLoading,
      isDemoMode,
      locale,
      setLocale,
      theme,
      setTheme,
      privacyMode,
      setPrivacyMode,
      activeTab,
      selectedVisitId,
      jumpToVisit,
      intakeModalOpen,
      store,
      bridge,
      updateSnapshot,
      overwriteFromImport,
      restoreRollbackBackup,
      latestRollback,
      refreshRollback,
      resetCorruptedStorage,
      reloadFromStore,
      toggleDemoMode,
      unlockedVisaDek,
      setUnlockedVisaDek,
      pendingCeremonies,
      triggerCeremony,
      dismissCeremony,
      getMediaObjectUrl,
      saveCompressedPhoto,
      putRawMedia,
      getRawMedia,
      deleteRawMedia,
      toasts,
      toast,
      dismissToast
    ]
  )

  return <AtlasContext.Provider value={value}>{children}</AtlasContext.Provider>
}

export function useAtlas(): AtlasContextValue {
  const ctx = useContext(AtlasContext)
  if (!ctx) {
    throw new Error('useAtlas() must be called inside <AtlasProvider>.')
  }
  return ctx
}
