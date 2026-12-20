import './visa.css'
import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import {
  PRIVACY_MASK_TEXT,
  calculateSchengen90180,
  computeVisaAlerts,
  extractIsoDate,
  generateEntityId,
  type PassportNationalityCode,
  type VisaAttachmentMeta,
  type VisaSensitivePayload,
  type VisaVaultItem,
  type VisaVaultState
} from '@atlas-seal/core'
import {
  decryptVisaAttachmentBytes,
  decryptVisaVaultRecords,
  encryptVisaAttachmentBytes,
  encryptVisaSensitivePayload
} from '@atlas-seal/storage'
import {
  AlertTriangle,
  CalendarClock,
  CreditCard,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  Plus,
  Shield,
  ShieldCheck,
  ShieldOff,
  Trash2,
  Unlock
} from 'lucide-react'
import { Modal } from '../../components/Modal'
import { useAtlas } from '../../context/AtlasContext'
import { SchengenCalculatorPanel, VisaAlertBanner } from './SchengenCalculatorPanel'
import { VisaCardStack } from './VisaCardStack'
import { VisaFreeMapContent, VisaFreeMapModal } from './VisaFreeMapModal'
import { VisaPinLockScreen, VisaPinSecurityModal, type PinSecurityMode } from './VisaPinLockScreen'
import { VisaScannerModal, type VisaAttachmentAction } from './VisaScannerModal'
import { tv } from './visaI18n'
import { isIsoDate, isSchengenCountry, todayIso } from './visaTemplates'

const VisaDocumentPreviewModal = lazy(() =>
  import('./VisaDocumentPreviewModal').then((m) => ({ default: m.VisaDocumentPreviewModal }))
)

type WalletTab = 'cards' | 'schengen' | 'visafree'

export function VisaWalletView() {
  const {
    snapshot,
    displaySnapshot,
    locale,
    theme,
    privacyMode,
    isReadOnly,
    bridge,
    updateSnapshot,
    putRawMedia,
    getRawMedia,
    deleteRawMedia,
    unlockedVisaDek,
    setUnlockedVisaDek,
    toast
  } = useAtlas()

  const [tab, setTab] = useState<WalletTab>('cards')
  const [decryptedById, setDecryptedById] = useState<Record<string, VisaSensitivePayload>>({})
  const [scannerOpen, setScannerOpen] = useState(false)
  const [focusAttachment, setFocusAttachment] = useState(false)
  const [editingVisa, setEditingVisa] = useState<VisaVaultItem | null>(null)
  const [previewVisaId, setPreviewVisaId] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<VisaVaultItem | null>(null)
  const [pinModal, setPinModal] = useState<{ open: boolean; mode: PinSecurityMode }>({
    open: false,
    mode: 'enable'
  })
  const [vfModalOpen, setVfModalOpen] = useState(false)

  const vault = snapshot.visaVault
  const displayVault = displaySnapshot.visaVault
  const isLocked = vault.pinEnabled && unlockedVisaDek === null

  // Decrypt encrypted records into memory when unlocked; wipe immediately on lock or privacy mode.
  useEffect(() => {
    let cancelled = false
    if (!vault.pinEnabled || !unlockedVisaDek || privacyMode) {
      setDecryptedById({})
      return
    }
    void decryptVisaVaultRecords(vault, unlockedVisaDek)
      .then((map) => {
        if (!cancelled) setDecryptedById(map)
      })
      .catch(() => {
        if (!cancelled) setDecryptedById({})
      })
    return () => {
      cancelled = true
    }
  }, [vault, unlockedVisaDek, privacyMode])

  // Immediately close document preview when vault locks or Privacy Mode turns ON.
  useEffect(() => {
    if (isLocked || privacyMode) {
      setPreviewVisaId(null)
    }
  }, [isLocked, privacyMode])

  const visasForDisplay = privacyMode ? displayVault.records : vault.records
  const visitsForDisplay = privacyMode ? displaySnapshot.visits : snapshot.visits

  const today = todayIso()

  const alerts = useMemo(
    () => computeVisaAlerts(visasForDisplay, snapshot.profile.passportExpiryDate, today),
    [visasForDisplay, snapshot.profile.passportExpiryDate, today]
  )

  const schengenUsedDays = useMemo(() => {
    const stays: Array<{ entryDate: string; exitDate: string }> = []
    for (const v of visasForDisplay) {
      if (!v.isSchengen && !isSchengenCountry(v.countryCode)) continue
      for (const s of v.stays) {
        if (isIsoDate(s.entryDate) && isIsoDate(s.exitDate)) stays.push(s)
      }
    }
    for (const visit of visitsForDisplay) {
      if (!isSchengenCountry(visit.countryCode)) continue
      const entryDate = extractIsoDate(visit.arrivedAt)
      const exitDate = visit.departedAt ? extractIsoDate(visit.departedAt) : entryDate
      if (isIsoDate(entryDate) && isIsoDate(exitDate)) {
        stays.push({ entryDate, exitDate: exitDate >= entryDate ? exitDate : entryDate })
      }
    }
    return calculateSchengen90180(stays, today).usedDays
  }, [visasForDisplay, visitsForDisplay, today])

  const handleUpdateVault = async (nextVault: VisaVaultState): Promise<boolean> => {
    return updateSnapshot((prev) => ({
      ...prev,
      visaVault: nextVault
    }))
  }

  const handleCommitSecurityVault = async (
    nextVault: VisaVaultState,
    nextDek: CryptoKey | null,
    transition: PinSecurityMode
  ): Promise<boolean> => {
    const now = new Date().toISOString()
    const createdMediaIds: string[] = []
    const oldMediaIdsToDelete: string[] = []
    let finalVault = nextVault

    try {
      if (transition === 'enable') {
        if (!nextDek) return false
        const migratedRecords: VisaVaultItem[] = []
        for (const rec of nextVault.records) {
          if (rec.attachment && !rec.attachment.encrypted) {
            const existingBlob = await getRawMedia(rec.attachment.mediaId)
            if (existingBlob) {
              const { ivBase64, cipherBytes } = await encryptVisaAttachmentBytes(
                nextDek,
                rec.id,
                existingBlob.bytes
              )
              const encryptedMediaId = `visa-doc-${generateEntityId('doc')}`
              await putRawMedia(encryptedMediaId, {
                mimeType: 'application/octet-stream',
                bytes: cipherBytes,
                updatedAt: now
              })
              createdMediaIds.push(encryptedMediaId)
              oldMediaIdsToDelete.push(rec.attachment.mediaId)
              migratedRecords.push({
                ...rec,
                attachment: {
                  ...rec.attachment,
                  mediaId: encryptedMediaId,
                  encrypted: {
                    alg: 'AES-256-GCM',
                    ivBase64
                  }
                }
              })
              continue
            }
          }
          migratedRecords.push(rec)
        }
        finalVault = { ...nextVault, records: migratedRecords }
      } else if (transition === 'disable') {
        if (!unlockedVisaDek) return false
        const migratedRecords: VisaVaultItem[] = []
        for (const rec of nextVault.records) {
          if (rec.attachment?.encrypted) {
            const existingBlob = await getRawMedia(rec.attachment.mediaId)
            if (existingBlob) {
              const plainBytes = await decryptVisaAttachmentBytes(
                unlockedVisaDek,
                rec.id,
                rec.attachment.encrypted.ivBase64,
                existingBlob.bytes
              )
              const plainMediaId = `visa-doc-${generateEntityId('doc')}`
              await putRawMedia(plainMediaId, {
                mimeType: rec.attachment.mimeType,
                bytes: plainBytes,
                updatedAt: now
              })
              createdMediaIds.push(plainMediaId)
              oldMediaIdsToDelete.push(rec.attachment.mediaId)
              const { encrypted: _stripped, ...plainMeta } = rec.attachment
              migratedRecords.push({
                ...rec,
                attachment: {
                  ...plainMeta,
                  mediaId: plainMediaId
                }
              })
              continue
            }
          }
          migratedRecords.push(rec)
        }
        finalVault = { ...nextVault, records: migratedRecords }
      }
      // On 'rotate', DEK is unchanged so encrypted visa attachments require zero re-encryption.
    } catch {
      for (const id of createdMediaIds) {
        await deleteRawMedia(id).catch(() => {})
      }
      toast(tv(locale, 'doc.errMigrateFailed'), 'danger')
      return false
    }

    const ok = await handleUpdateVault(finalVault)
    if (ok) {
      for (const id of oldMediaIdsToDelete) {
        await deleteRawMedia(id).catch(() => {})
      }
      setUnlockedVisaDek(nextDek)
    } else {
      for (const id of createdMediaIds) {
        await deleteRawMedia(id).catch(() => {})
      }
    }
    return ok
  }

  const handleResetVault = async (): Promise<boolean> => {
    const mediaIdsToPurge: string[] = []
    for (const rec of vault.records) {
      if (rec.attachment?.mediaId) mediaIdsToPurge.push(rec.attachment.mediaId)
      if (rec.photoId) mediaIdsToPurge.push(rec.photoId)
    }
    const ok = await handleUpdateVault({ pinEnabled: false, records: [] })
    if (ok) {
      setUnlockedVisaDek(null)
      setDecryptedById({})
      setPreviewVisaId(null)
      for (const id of mediaIdsToPurge) {
        await deleteRawMedia(id).catch(() => {})
      }
    }
    return ok
  }

  const handleSaveVisa = async (
    item: VisaVaultItem,
    sensitive: VisaSensitivePayload,
    attachmentAction: VisaAttachmentAction
  ): Promise<boolean> => {
    if (isReadOnly) return false
    if (vault.pinEnabled && !unlockedVisaDek) return false

    const existingRecord = vault.records.find((r) => r.id === item.id)
    const oldMediaId = existingRecord?.attachment?.mediaId
    let createdMediaId: string | null = null
    let nextAttachment: VisaAttachmentMeta | undefined = existingRecord?.attachment

    try {
      if (attachmentAction.kind === 'replace') {
        const now = new Date().toISOString()
        const mediaId = `visa-doc-${generateEntityId('doc')}`
        if (vault.pinEnabled && unlockedVisaDek) {
          const { ivBase64, cipherBytes } = await encryptVisaAttachmentBytes(
            unlockedVisaDek,
            item.id,
            attachmentAction.bytes
          )
          await putRawMedia(mediaId, {
            mimeType: 'application/octet-stream',
            bytes: cipherBytes,
            updatedAt: now
          })
          createdMediaId = mediaId
          nextAttachment = {
            mediaId,
            fileName: attachmentAction.fileName,
            mimeType: attachmentAction.mimeType,
            sizeBytes: attachmentAction.bytes.byteLength,
            uploadedAt: now,
            encrypted: {
              alg: 'AES-256-GCM',
              ivBase64
            }
          }
        } else {
          await putRawMedia(mediaId, {
            mimeType: attachmentAction.mimeType,
            bytes: attachmentAction.bytes,
            updatedAt: now
          })
          createdMediaId = mediaId
          nextAttachment = {
            mediaId,
            fileName: attachmentAction.fileName,
            mimeType: attachmentAction.mimeType,
            sizeBytes: attachmentAction.bytes.byteLength,
            uploadedAt: now
          }
        }
      } else if (attachmentAction.kind === 'remove') {
        nextAttachment = undefined
      }
    } catch {
      if (createdMediaId) {
        await deleteRawMedia(createdMediaId).catch(() => {})
      }
      toast(tv(locale, 'doc.errSaveFailed'), 'danger')
      return false
    }

    let recordToStore: VisaVaultItem
    if (vault.pinEnabled) {
      if (!unlockedVisaDek) {
        if (createdMediaId) {
          await deleteRawMedia(createdMediaId).catch(() => {})
        }
        return false
      }
      const encryptedSensitive = await encryptVisaSensitivePayload(unlockedVisaDek, sensitive)
      const { sensitive: _omit, ...rest } = item
      recordToStore = { ...rest, attachment: nextAttachment, encryptedSensitive }
    } else {
      const { encryptedSensitive: _omit, ...rest } = item
      recordToStore = { ...rest, attachment: nextAttachment, sensitive }
    }

    const ok = await updateSnapshot((prev) => {
      const exists = prev.visaVault.records.some((r) => r.id === recordToStore.id)
      const records = exists
        ? prev.visaVault.records.map((r) => (r.id === recordToStore.id ? recordToStore : r))
        : [recordToStore, ...prev.visaVault.records]
      return {
        ...prev,
        visaVault: {
          ...prev.visaVault,
          records
        }
      }
    })

    if (ok) {
      if (
        oldMediaId &&
        ((attachmentAction.kind === 'replace' && oldMediaId !== createdMediaId) ||
          attachmentAction.kind === 'remove')
      ) {
        await deleteRawMedia(oldMediaId).catch(() => {})
      }
      if (vault.pinEnabled && !privacyMode) {
        setDecryptedById((prev) => ({ ...prev, [recordToStore.id]: sensitive }))
      }
      toast(tv(locale, 'wallet.saved'), 'success')
      return true
    }

    if (createdMediaId) {
      await deleteRawMedia(createdMediaId).catch(() => {})
    }
    return false
  }

  const handleDeleteConfirmed = async () => {
    if (!deleteTarget || isReadOnly) return
    const targetId = deleteTarget.id
    const realTarget = vault.records.find((r) => r.id === targetId) ?? deleteTarget
    const mediaIdsToDelete: string[] = []
    if (realTarget.attachment?.mediaId) mediaIdsToDelete.push(realTarget.attachment.mediaId)
    if (realTarget.photoId) mediaIdsToDelete.push(realTarget.photoId)

    const ok = await updateSnapshot((prev) => ({
      ...prev,
      visaVault: {
        ...prev.visaVault,
        records: prev.visaVault.records.filter((r) => r.id !== targetId)
      }
    }))
    if (ok) {
      if (previewVisaId === targetId) {
        setPreviewVisaId(null)
      }
      setDecryptedById((prev) => {
        const next = { ...prev }
        delete next[targetId]
        return next
      })
      for (const id of mediaIdsToDelete) {
        await deleteRawMedia(id).catch(() => {})
      }
      toast(tv(locale, 'wallet.deleted'), 'info')
    }
    setDeleteTarget(null)
  }

  const handleIncrementEntry = async (visa: VisaVaultItem) => {
    if (isReadOnly || isLocked) return
    await updateSnapshot((prev) => ({
      ...prev,
      visaVault: {
        ...prev.visaVault,
        records: prev.visaVault.records.map((r) =>
          r.id === visa.id
            ? { ...r, entriesUsed: r.entriesUsed + 1, updatedAt: new Date().toISOString() }
            : r
        )
      }
    }))
  }

  const handleNationalityChange = (code: PassportNationalityCode) => {
    if (isReadOnly) return
    void updateSnapshot((prev) => ({
      ...prev,
      profile: {
        ...prev.profile,
        passportNationality: code,
        updatedAt: new Date().toISOString()
      }
    }))
  }

  const editingSensitive = editingVisa
    ? privacyMode
      ? undefined
      : (decryptedById[editingVisa.id] ?? editingVisa.sensitive)
    : undefined

  const previewVisa = previewVisaId
    ? (vault.records.find((r) => r.id === previewVisaId) ?? null)
    : null

  return (
    <div className="asv-root" data-as-theme={theme} data-testid="visa-wallet-view">
      {/* Header */}
      <header className="asv-header">
        <div className="asv-header-title-wrap">
          <div className="asv-title-row">
            <h2 className="asv-title">{tv(locale, 'wallet.title')}</h2>
            <span className="asv-pill asv-tnum">
              {tv(locale, 'wallet.count', { n: vault.records.length })}
            </span>
            {vault.pinEnabled ? (
              isLocked ? (
                <span className="asv-pill asv-pill-gold">
                  <Lock size={12} />
                  {tv(locale, 'wallet.locked')}
                </span>
              ) : (
                <span className="asv-pill asv-pill-ok">
                  <Unlock size={12} />
                  {tv(locale, 'wallet.unlocked')}
                </span>
              )
            ) : (
              <span className="asv-pill">
                <Shield size={12} />
                {tv(locale, 'wallet.pinOff')}
              </span>
            )}
          </div>
          <p className="asv-subtitle">{tv(locale, 'wallet.subtitle')}</p>
        </div>

        <div className="asv-header-actions">
          <button type="button" className="asv-btn" onClick={() => setVfModalOpen(true)}>
            <Globe size={16} />
            {tv(locale, 'vf.open')}
          </button>

          {!vault.pinEnabled && !isReadOnly && (
            <button
              type="button"
              className="asv-btn"
              onClick={() => setPinModal({ open: true, mode: 'enable' })}
            >
              <ShieldCheck size={16} />
              {tv(locale, 'wallet.enablePin')}
            </button>
          )}

          {vault.pinEnabled && !isLocked && (
            <>
              <button
                type="button"
                className="asv-btn"
                onClick={() => setUnlockedVisaDek(null)}
              >
                <Lock size={16} />
                {tv(locale, 'wallet.lock')}
              </button>
              {!isReadOnly && (
                <>
                  <button
                    type="button"
                    className="asv-btn"
                    onClick={() => setPinModal({ open: true, mode: 'rotate' })}
                  >
                    <KeyRound size={16} />
                    {tv(locale, 'wallet.rotatePin')}
                  </button>
                  <button
                    type="button"
                    className="asv-btn asv-btn-ghost"
                    onClick={() => setPinModal({ open: true, mode: 'disable' })}
                    aria-label={tv(locale, 'wallet.disablePin')}
                    title={tv(locale, 'wallet.disablePin')}
                  >
                    <ShieldOff size={16} />
                  </button>
                </>
              )}
            </>
          )}

          <button
            type="button"
            className="asv-btn asv-btn-primary"
            disabled={isLocked || isReadOnly}
            onClick={() => {
              setEditingVisa(null)
              setFocusAttachment(false)
              setScannerOpen(true)
            }}
            data-testid="visa-add-btn"
          >
            <Plus size={16} />
            {tv(locale, 'wallet.add')}
          </button>
        </div>
      </header>

      {/* Banners */}
      {isReadOnly && (
        <div className="asv-banner asv-banner-danger" role="status">
          <AlertTriangle size={16} style={{ flexShrink: 0 }} />
          <span>{tv(locale, 'wallet.readOnly')}</span>
        </div>
      )}

      {privacyMode && (
        <div className="asv-banner asv-banner-warn" role="status">
          <EyeOff size={16} style={{ flexShrink: 0 }} />
          <span>{tv(locale, 'wallet.privacyOn')}</span>
        </div>
      )}

      {/* Sub-navigation */}
      <nav className="asv-tabs" role="tablist" aria-label={tv(locale, 'wallet.title')}>
        <button
          type="button"
          role="tab"
          className="asv-tab"
          aria-selected={tab === 'cards'}
          onClick={() => setTab('cards')}
        >
          <CreditCard size={16} />
          {tv(locale, 'wallet.tabCards')}
        </button>
        <button
          type="button"
          role="tab"
          className="asv-tab"
          aria-selected={tab === 'schengen'}
          onClick={() => setTab('schengen')}
        >
          <CalendarClock size={16} />
          {tv(locale, 'wallet.tabSchengen')}
        </button>
        <button
          type="button"
          role="tab"
          className="asv-tab"
          aria-selected={tab === 'visafree'}
          onClick={() => setTab('visafree')}
        >
          <Globe size={16} />
          {tv(locale, 'wallet.tabVisaFree')}
        </button>
      </nav>

      {/* TAB 1: Cards (or PIN Lock Screen when locked) */}
      {tab === 'cards' && (
        <>
          {isLocked ? (
            <VisaPinLockScreen
              vault={vault}
              alerts={alerts}
              locale={locale}
              privacyMode={privacyMode}
              readOnly={isReadOnly}
              onUnlocked={(dek) => setUnlockedVisaDek(dek)}
              onUpdateVault={handleUpdateVault}
              onResetVault={handleResetVault}
              onToast={toast}
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <VisaAlertBanner
                alerts={alerts}
                locale={locale}
                locked={false}
                privacyMode={privacyMode}
              />

              {visasForDisplay.length === 0 ? (
                <div className="asv-empty">
                  <CreditCard size={36} color="var(--asv-gold)" />
                  <p style={{ margin: 0, maxWidth: 420 }}>{tv(locale, 'wallet.empty')}</p>
                  <button
                    type="button"
                    className="asv-btn asv-btn-primary"
                    disabled={isReadOnly}
                    onClick={() => {
                      setEditingVisa(null)
                      setFocusAttachment(false)
                      setScannerOpen(true)
                    }}
                  >
                    <Plus size={16} />
                    {tv(locale, 'wallet.add')}
                  </button>
                </div>
              ) : (
                <VisaCardStack
                  visas={visasForDisplay}
                  decryptedById={privacyMode ? {} : decryptedById}
                  locale={locale}
                  locked={false}
                  privacyMode={privacyMode}
                  schengenUsedDays={schengenUsedDays}
                  readOnly={isReadOnly}
                  onEdit={(visa) => {
                    const realVisa = vault.records.find((r) => r.id === visa.id) ?? visa
                    setEditingVisa(realVisa)
                    setFocusAttachment(false)
                    setScannerOpen(true)
                  }}
                  onUploadDocument={(visa) => {
                    const realVisa = vault.records.find((r) => r.id === visa.id) ?? visa
                    setEditingVisa(realVisa)
                    setFocusAttachment(true)
                    setScannerOpen(true)
                  }}
                  onViewDocument={(visa) => {
                    if (isLocked || privacyMode) return
                    setPreviewVisaId(visa.id)
                  }}
                  onDelete={(visa) => setDeleteTarget(visa)}
                  onIncrementEntry={handleIncrementEntry}
                />
              )}
            </div>
          )}
        </>
      )}

      {/* TAB 2: Schengen 90/180 Rolling Window Calculator */}
      {tab === 'schengen' && (
        <SchengenCalculatorPanel
          visas={visasForDisplay}
          visits={visitsForDisplay}
          passportExpiryDate={snapshot.profile.passportExpiryDate}
          locale={locale}
          privacyMode={privacyMode}
          locked={isLocked}
        />
      )}

      {/* TAB 3: Visa-Free World Map (inline) */}
      {tab === 'visafree' && (
        <VisaFreeMapContent
          initialNationality={snapshot.profile.passportNationality}
          locale={locale}
          onNationalityChange={handleNationalityChange}
        />
      )}

      {/* Modals */}
      <VisaScannerModal
        open={scannerOpen}
        editingVisa={editingVisa}
        editingSensitive={editingSensitive}
        focusAttachment={focusAttachment}
        locale={locale}
        privacyMode={privacyMode}
        bridge={bridge}
        onClose={() => {
          setScannerOpen(false)
          setFocusAttachment(false)
          setEditingVisa(null)
        }}
        onSave={handleSaveVisa}
      />

      {previewVisa && (
        <Suspense fallback={null}>
          <VisaDocumentPreviewModal
            open={Boolean(previewVisa)}
            visa={previewVisa}
            locale={locale}
            privacyMode={privacyMode}
            locked={isLocked}
            unlockedDek={unlockedVisaDek}
            bridge={bridge}
            getRawMedia={getRawMedia}
            onClose={() => setPreviewVisaId(null)}
            onToast={toast}
          />
        </Suspense>
      )}

      <VisaPinSecurityModal
        open={pinModal.open}
        mode={pinModal.mode}
        vault={vault}
        unlockedDek={unlockedVisaDek}
        locale={locale}
        readOnly={isReadOnly}
        onClose={() => setPinModal((prev) => ({ ...prev, open: false }))}
        onCommitVault={handleCommitSecurityVault}
        onToast={toast}
      />

      <VisaFreeMapModal
        open={vfModalOpen}
        initialNationality={snapshot.profile.passportNationality}
        locale={locale}
        onNationalityChange={handleNationalityChange}
        onClose={() => setVfModalOpen(false)}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={tv(locale, 'wallet.delete')}
        size="sm"
        closeLabel={tv(locale, 'common.close')}
      >
        <div className="asv-form">
          <p className="asv-subtitle" style={{ margin: 0 }}>
            {tv(locale, 'wallet.deleteConfirm')}
          </p>
          {deleteTarget && (
            <div className="asv-list-row">
              <strong>
                {privacyMode
                  ? `${deleteTarget.countryCode} · ${PRIVACY_MASK_TEXT}`
                  : deleteTarget.title}
              </strong>
              <span className="asv-tnum">{deleteTarget.expiryDate}</span>
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <button type="button" className="asv-btn" onClick={() => setDeleteTarget(null)}>
              {tv(locale, 'common.cancel')}
            </button>
            <button type="button" className="asv-btn asv-btn-danger" onClick={handleDeleteConfirmed}>
              <Trash2 size={16} />
              {tv(locale, 'common.confirm')}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
