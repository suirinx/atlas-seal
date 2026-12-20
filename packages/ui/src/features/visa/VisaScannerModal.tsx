import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import {
  COUNTRY_CATALOG,
  PRIVACY_MASK_TEXT,
  generateEntityId,
  parseAndValidateMrz,
  type AppLocale,
  type MrzParseResult,
  type VisaAttachmentMimeType,
  type VisaCardStyle,
  type VisaCategory,
  type VisaEntryType,
  type VisaSensitivePayload,
  type VisaVaultItem
} from '@atlas-seal/core'
import { MAX_VISA_ATTACHMENT_BYTES, validateVisaAttachmentMagicBytes } from '@atlas-seal/storage'
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  Image as ImageIcon,
  Loader2,
  Paperclip,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  XCircle
} from 'lucide-react'
import { Modal } from '../../components/Modal'
import type { PlatformBridge } from '../../platform/PlatformBridge'
import { recognizeMrzFromImage, type OfflineOcrProgress } from './offlineOcr'
import { tv } from './visaI18n'
import {
  DEFAULT_COUNTRY_BY_STYLE,
  VISA_CARD_STYLES,
  VISA_CATEGORIES,
  VISA_ENTRY_TYPES,
  alpha3ToAlpha2,
  buildMrzDiagnostics,
  formatAttachmentMimeBadge,
  formatAttachmentSize,
  inferCardStyle,
  isIsoDate,
  isSchengenCountry,
  sanitizeAttachmentFileName,
  todayIso
} from './visaTemplates'

export type VisaAttachmentAction =
  | { kind: 'keep' }
  | {
      kind: 'replace'
      bytes: Uint8Array
      fileName: string
      mimeType: VisaAttachmentMimeType
    }
  | { kind: 'remove' }

export interface VisaScannerModalProps {
  open: boolean
  editingVisa?: VisaVaultItem | null
  editingSensitive?: VisaSensitivePayload
  focusAttachment?: boolean
  locale: AppLocale
  privacyMode: boolean
  bridge: PlatformBridge
  onClose: () => void
  onSave: (
    item: VisaVaultItem,
    sensitive: VisaSensitivePayload,
    attachmentAction: VisaAttachmentAction
  ) => Promise<boolean | void>
}

type ScannerTab = 'photo' | 'paste' | 'manual'

function MrzDiagnosticsPanel({
  parsed,
  locale,
  privacyMode
}: {
  parsed: MrzParseResult
  locale: AppLocale
  privacyMode: boolean
}) {
  const diags = useMemo(() => buildMrzDiagnostics(parsed), [parsed])
  const labelMap = {
    visaNumber: tv(locale, 'scan.checkVisa'),
    birthDate: tv(locale, 'scan.checkBirth'),
    expiryDate: tv(locale, 'scan.checkExpiry')
  }

  return (
    <div className="asv-panel" style={{ padding: '0.85rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <strong style={{ fontSize: '0.86rem' }}>{tv(locale, 'scan.diagnostics')}</strong>
        <span className={`asv-pill ${parsed.valid ? 'asv-pill-ok' : 'asv-pill-danger'}`}>
          {parsed.valid ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
          {parsed.format} · {parsed.valid ? tv(locale, 'scan.valid') : tv(locale, 'scan.invalid')}
        </span>
      </div>

      {parsed.correctionsApplied.length > 0 && (
        <div className="asv-pill asv-pill-gold" style={{ alignSelf: 'flex-start' }}>
          <Sparkles size={13} />
          {tv(locale, 'scan.corrections', { n: parsed.correctionsApplied.length })}
        </div>
      )}

      <div className="asv-diag-grid">
        {diags.map((d) => (
          <span key={d.key} className={`asv-pill asv-mono ${d.valid ? 'asv-pill-ok' : 'asv-pill-danger'}`}>
            {d.valid ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
            {labelMap[d.key]} ({d.found}/{d.expected})
          </span>
        ))}
      </div>

      <div className="asv-field-grid" style={{ fontSize: '0.8rem' }}>
        <div>
          <span className="asv-back-k">{tv(locale, 'scan.issuingState')}: </span>
          <strong className="asv-mono">{parsed.issuingState || '—'}</strong>
        </div>
        <div>
          <span className="asv-back-k">{tv(locale, 'card.visaNo')}: </span>
          <strong className="asv-mono">
            {privacyMode ? PRIVACY_MASK_TEXT : parsed.visaNumber || '—'}
          </strong>
        </div>
        <div>
          <span className="asv-back-k">{tv(locale, 'card.holder')}: </span>
          <strong>{privacyMode ? PRIVACY_MASK_TEXT : parsed.holderName || '—'}</strong>
        </div>
        <div>
          <span className="asv-back-k">{tv(locale, 'scan.expiryDate')}: </span>
          <strong className="asv-tnum">{parsed.expiryDate || '—'}</strong>
        </div>
      </div>

      {parsed.errors.length > 0 && (
        <div className="asv-subtitle" style={{ color: 'var(--asv-cinnabar)', fontSize: '0.78rem' }}>
          {parsed.errors.join(' · ')}
        </div>
      )}
    </div>
  )
}

export function VisaScannerModal({
  open,
  editingVisa,
  editingSensitive,
  focusAttachment = false,
  locale,
  privacyMode,
  bridge,
  onClose,
  onSave
}: VisaScannerModalProps) {
  const [tab, setTab] = useState<ScannerTab>(editingVisa ? 'manual' : 'paste')

  // OCR state
  const [ocrProgress, setOcrProgress] = useState<OfflineOcrProgress | null>(null)
  const [ocrRunning, setOcrRunning] = useState(false)
  const [ocrError, setOcrError] = useState<string | null>(null)
  const [ocrText, setOcrText] = useState('')
  const [keepOcrPhotoAsAttachment, setKeepOcrPhotoAsAttachment] = useState(true)
  const [ocrPhotoCandidate, setOcrPhotoCandidate] = useState<{
    bytes: Uint8Array
    fileName: string
    mimeType: VisaAttachmentMimeType
  } | null>(null)
  const [ocrArchiveNote, setOcrArchiveNote] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)

  // Original source attachment state (PDF or verbatim full-resolution image)
  const [attachmentAction, setAttachmentAction] = useState<VisaAttachmentAction>({ kind: 'keep' })
  const [attachmentFromOcr, setAttachmentFromOcr] = useState(false)
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const attachmentInputRef = useRef<HTMLInputElement | null>(null)
  const attachmentSectionRef = useRef<HTMLDivElement | null>(null)

  // Direct MRZ paste state
  const [pasteText, setPasteText] = useState('')

  // Form fields
  const [cardStyle, setCardStyle] = useState<VisaCardStyle>('schengen')
  const [countryCode, setCountryCode] = useState('FR')
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<VisaCategory>('tourist')
  const [entryType, setEntryType] = useState<VisaEntryType>('multiple')
  const [issueDate, setIssueDate] = useState(() => todayIso())
  const [expiryDate, setExpiryDate] = useState(() => {
    const d = new Date()
    d.setFullYear(d.getFullYear() + 1)
    return d.toISOString().slice(0, 10)
  })
  const [maxStayDays, setMaxStayDays] = useState('90')
  const [isSchengen, setIsSchengen] = useState(true)
  const [entriesUsed, setEntriesUsed] = useState('0')

  // Sensitive fields (never bound to raw plaintext while privacyMode === true)
  const [visaNumber, setVisaNumber] = useState('')
  const [passportNumber, setPassportNumber] = useState('')
  const [controlNumber, setControlNumber] = useState('')
  const [holderName, setHolderName] = useState('')
  const [issuingPost, setIssuingPost] = useState('')
  const [mrzLine1, setMrzLine1] = useState('')
  const [mrzLine2, setMrzLine2] = useState('')
  const [notes, setNotes] = useState('')

  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Hydrate when modal opens or editing target changes
  useEffect(() => {
    if (!open) return
    setFormError(null)
    setOcrError(null)
    setOcrProgress(null)
    setOcrRunning(false)
    setOcrText('')
    setPasteText('')
    setKeepOcrPhotoAsAttachment(true)
    setOcrPhotoCandidate(null)
    setOcrArchiveNote(null)
    setAttachmentAction({ kind: 'keep' })
    setAttachmentFromOcr(false)
    setAttachmentError(null)

    if (editingVisa) {
      setTab('manual')
      setCardStyle(editingVisa.cardStyle)
      setCountryCode(editingVisa.countryCode)
      setTitle(privacyMode ? PRIVACY_MASK_TEXT : editingVisa.title)
      setCategory(editingVisa.category)
      setEntryType(editingVisa.entryType)
      setIssueDate(editingVisa.issueDate)
      setExpiryDate(editingVisa.expiryDate)
      setMaxStayDays(editingVisa.maxStayDays ? String(editingVisa.maxStayDays) : '')
      setIsSchengen(editingVisa.isSchengen)
      setEntriesUsed(String(editingVisa.entriesUsed))
      if (privacyMode) {
        setVisaNumber('')
        setPassportNumber('')
        setControlNumber('')
        setHolderName('')
        setIssuingPost('')
        setMrzLine1('')
        setMrzLine2('')
        setNotes('')
      } else {
        setVisaNumber(editingSensitive?.visaNumber ?? '')
        setPassportNumber(editingSensitive?.passportNumber ?? '')
        setControlNumber(editingSensitive?.controlNumber ?? '')
        setHolderName(editingSensitive?.holderName ?? '')
        setIssuingPost(editingSensitive?.issuingPost ?? '')
        setMrzLine1(editingSensitive?.mrzLine1 ?? '')
        setMrzLine2(editingSensitive?.mrzLine2 ?? '')
        setNotes(editingSensitive?.notes ?? '')
      }
    } else {
      setTab(focusAttachment ? 'manual' : 'paste')
      setCardStyle('schengen')
      setCountryCode('FR')
      setTitle('')
      setCategory('tourist')
      setEntryType('multiple')
      const today = todayIso()
      const nextYear = `${Number(today.slice(0, 4)) + 1}${today.slice(4)}`
      setIssueDate(today)
      setExpiryDate(nextYear)
      setMaxStayDays('90')
      setIsSchengen(true)
      setEntriesUsed('0')
      setVisaNumber('')
      setPassportNumber('')
      setControlNumber('')
      setHolderName('')
      setIssuingPost('')
      setMrzLine1('')
      setMrzLine2('')
      setNotes('')
    }

    if (focusAttachment && typeof requestAnimationFrame === 'function') {
      const raf = requestAnimationFrame(() => {
        attachmentSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
      return () => cancelAnimationFrame(raf)
    }
  }, [open, editingVisa, editingSensitive, privacyMode, focusAttachment])

  const parsedPaste = useMemo(
    () => (pasteText.trim().length > 0 ? parseAndValidateMrz(pasteText) : null),
    [pasteText]
  )
  const parsedOcr = useMemo(
    () => (ocrText.trim().length > 0 ? parseAndValidateMrz(ocrText) : null),
    [ocrText]
  )

  const applyParsedMrz = (parsed: MrzParseResult) => {
    const iso2 = alpha3ToAlpha2(parsed.issuingState)
    if (iso2) {
      setCountryCode(iso2)
      setCardStyle(inferCardStyle(iso2))
      setIsSchengen(isSchengenCountry(iso2))
      if (!title) {
        const c = COUNTRY_CATALOG.find((item) => item.code === iso2)
        if (c) {
          setTitle(locale === 'zh-CN' ? `${c.nameZh}签证` : `${c.nameEn} Visa`)
        }
      }
    }
    if (parsed.visaNumber) setVisaNumber(parsed.visaNumber)
    if (parsed.holderName) setHolderName(parsed.holderName)
    if (parsed.expiryDate && isIsoDate(parsed.expiryDate)) setExpiryDate(parsed.expiryDate)
    setMrzLine1(parsed.correctedLine1)
    setMrzLine2(parsed.correctedLine2)
    setTab('manual')
  }

  const handleImageSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setOcrRunning(true)
    setOcrError(null)
    setOcrArchiveNote(null)
    setOcrProgress({ stage: 'engine', percent: 0 })

    // Smart Photo OCR bonus: capture verbatim original bytes for archival retention if supported
    try {
      const rawBytes = new Uint8Array(await file.arrayBuffer())
      const detectedMime =
        rawBytes.byteLength > 0 && rawBytes.byteLength <= MAX_VISA_ATTACHMENT_BYTES
          ? validateVisaAttachmentMagicBytes(file.type, rawBytes)
          : null
      if (detectedMime) {
        const candidate = {
          bytes: rawBytes,
          fileName: sanitizeAttachmentFileName(file.name, detectedMime),
          mimeType: detectedMime
        }
        setOcrPhotoCandidate(candidate)
        if (keepOcrPhotoAsAttachment) {
          setAttachmentAction({ kind: 'replace', ...candidate })
          setAttachmentFromOcr(true)
          setAttachmentError(null)
        }
      } else {
        setOcrPhotoCandidate(null)
        if (keepOcrPhotoAsAttachment) {
          setOcrArchiveNote(tv(locale, 'scan.ocrPhotoUnsupported'))
        }
      }
    } catch {
      setOcrPhotoCandidate(null)
    }

    try {
      const res = await recognizeMrzFromImage(file, bridge, setOcrProgress)
      const text = res.mrzText || res.rawText
      setOcrText(text)
      if (res.errorCode === 'timeout') {
        setOcrError(tv(locale, 'scan.ocrTimeout'))
      } else if (res.errorCode === 'engine') {
        setOcrError(tv(locale, 'scan.ocrEngineError'))
      } else if (!res.parsed) {
        setOcrError(tv(locale, 'scan.ocrFailed'))
      }
    } catch {
      setOcrError(tv(locale, 'scan.ocrFailed'))
    } finally {
      setOcrRunning(false)
    }
  }

  const handleAttachmentSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    if (file.size === 0 || file.size > MAX_VISA_ATTACHMENT_BYTES) {
      setAttachmentError(tv(locale, 'doc.errTooLarge'))
      return
    }

    try {
      // Read verbatim original bytes WITHOUT re-compressing/degrading PDFs or original e-Visa images.
      const bytes = new Uint8Array(await file.arrayBuffer())
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_VISA_ATTACHMENT_BYTES) {
        setAttachmentError(tv(locale, 'doc.errTooLarge'))
        return
      }
      const canonicalMime = validateVisaAttachmentMagicBytes(file.type, bytes)
      if (!canonicalMime) {
        setAttachmentError(tv(locale, 'doc.errUnsupported'))
        return
      }
      setAttachmentError(null)
      setAttachmentFromOcr(false)
      setAttachmentAction({
        kind: 'replace',
        bytes,
        fileName: sanitizeAttachmentFileName(file.name, canonicalMime),
        mimeType: canonicalMime
      })
    } catch {
      setAttachmentError(tv(locale, 'doc.errUnsupported'))
    }
  }

  const handleRemoveAttachment = () => {
    setAttachmentError(null)
    setAttachmentFromOcr(false)
    if (editingVisa?.attachment) {
      setAttachmentAction({ kind: 'remove' })
    } else {
      setAttachmentAction({ kind: 'keep' })
    }
  }

  const effectiveAttachment = useMemo(() => {
    if (attachmentAction.kind === 'replace') {
      return {
        fileName: attachmentAction.fileName,
        mimeType: attachmentAction.mimeType,
        sizeBytes: attachmentAction.bytes.byteLength,
        pending: true,
        encrypted: false
      }
    }
    if (attachmentAction.kind === 'keep' && editingVisa?.attachment) {
      return {
        fileName: editingVisa.attachment.fileName,
        mimeType: editingVisa.attachment.mimeType,
        sizeBytes: editingVisa.attachment.sizeBytes,
        pending: false,
        encrypted: Boolean(editingVisa.attachment.encrypted)
      }
    }
    return null
  }, [attachmentAction, editingVisa])

  const handleStyleChange = (nextStyle: VisaCardStyle) => {
    setCardStyle(nextStyle)
    if (!editingVisa) {
      const cc = DEFAULT_COUNTRY_BY_STYLE[nextStyle]
      setCountryCode(cc)
      setIsSchengen(nextStyle === 'schengen' || isSchengenCountry(cc))
      if (nextStyle === 'au_nz') setCategory('evisa')
    }
  }

  const handleCountryChange = (raw: string) => {
    const cc = raw.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2)
    setCountryCode(cc)
    if (cc.length === 2) {
      setCardStyle(inferCardStyle(cc))
      setIsSchengen(isSchengenCountry(cc))
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (privacyMode) {
      setFormError(tv(locale, 'scan.privacyMasked'))
      return
    }
    const cleanTitle = title.trim()
    const cleanCountry = countryCode.trim().toUpperCase()
    if (!cleanTitle || cleanCountry.length !== 2 || !isIsoDate(issueDate) || !isIsoDate(expiryDate)) {
      setFormError(tv(locale, 'scan.required'))
      return
    }
    if (expiryDate < issueDate) {
      setFormError(tv(locale, 'scan.dateOrder'))
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      const now = new Date().toISOString()
      const maxStayNum = Number.parseInt(maxStayDays, 10)
      const entriesNum = Number.parseInt(entriesUsed, 10)
      const item: VisaVaultItem = {
        id: editingVisa?.id ?? generateEntityId('visa'),
        countryCode: cleanCountry,
        cardStyle,
        title: cleanTitle,
        category,
        entryType,
        issueDate,
        expiryDate,
        maxStayDays: Number.isFinite(maxStayNum) && maxStayNum > 0 ? maxStayNum : undefined,
        isSchengen,
        entriesUsed: Number.isFinite(entriesNum) && entriesNum >= 0 ? entriesNum : 0,
        stays: editingVisa?.stays ?? [],
        photoId: editingVisa?.photoId,
        attachment: editingVisa?.attachment,
        createdAt: editingVisa?.createdAt ?? now,
        updatedAt: now
      }
      const sensitive: VisaSensitivePayload = {
        visaNumber: visaNumber.trim() || '—',
        passportNumber: passportNumber.trim() || '—',
        controlNumber: controlNumber.trim() || undefined,
        holderName: holderName.trim() || '—',
        issuingPost: issuingPost.trim() || undefined,
        mrzLine1: mrzLine1.trim() || undefined,
        mrzLine2: mrzLine2.trim() || undefined,
        notes: notes.trim() || undefined
      }
      const saved = await onSave(item, sensitive, attachmentAction)
      if (saved !== false) {
        onClose()
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editingVisa ? tv(locale, 'wallet.edit') : tv(locale, 'scan.title')}
      size="lg"
      closeLabel={tv(locale, 'common.close')}
      testId="visa-scanner-modal"
    >
      <div className="asv-form">
        {privacyMode && (
          <div className="asv-banner asv-banner-warn">
            <AlertTriangle size={16} style={{ flexShrink: 0 }} />
            <span>{tv(locale, 'scan.privacyMasked')}</span>
          </div>
        )}

        {/* 3 input paths */}
        <div className="asv-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            className="asv-tab"
            aria-selected={tab === 'photo'}
            onClick={() => setTab('photo')}
          >
            <ScanLine size={16} />
            {tv(locale, 'scan.tabPhoto')}
          </button>
          <button
            type="button"
            role="tab"
            className="asv-tab"
            aria-selected={tab === 'paste'}
            onClick={() => setTab('paste')}
          >
            <ClipboardPaste size={16} />
            {tv(locale, 'scan.tabPaste')}
          </button>
          <button
            type="button"
            role="tab"
            className="asv-tab"
            aria-selected={tab === 'manual'}
            onClick={() => setTab('manual')}
          >
            <FileText size={16} />
            {tv(locale, 'scan.tabManual')}
          </button>
        </div>

        {/* PATH 1: Offline Photo/Camera MRZ OCR */}
        {tab === 'photo' && (
          <div className="asv-form">
            <p className="asv-subtitle">{tv(locale, 'scan.photoDesc')}</p>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={handleImageSelected}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              style={{ display: 'none' }}
              onChange={handleImageSelected}
            />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
              <button
                type="button"
                className="asv-btn asv-btn-primary"
                disabled={ocrRunning || privacyMode}
                onClick={() => fileInputRef.current?.click()}
              >
                <ImageIcon size={16} />
                {tv(locale, 'scan.pickImage')}
              </button>
              <button
                type="button"
                className="asv-btn"
                disabled={ocrRunning || privacyMode}
                onClick={() => cameraInputRef.current?.click()}
              >
                <Camera size={16} />
                {tv(locale, 'scan.camera')}
              </button>
            </div>

            <div className="asv-panel" style={{ padding: '0.65rem 0.85rem', gap: '0.35rem' }}>
              <label className="asv-checkbox-row" style={{ minHeight: 36 }}>
                <input
                  type="checkbox"
                  checked={keepOcrPhotoAsAttachment}
                  disabled={privacyMode}
                  onChange={(e) => {
                    const checked = e.target.checked
                    setKeepOcrPhotoAsAttachment(checked)
                    if (checked && ocrPhotoCandidate) {
                      setAttachmentAction({ kind: 'replace', ...ocrPhotoCandidate })
                      setAttachmentFromOcr(true)
                      setAttachmentError(null)
                      setOcrArchiveNote(null)
                    } else if (!checked && attachmentFromOcr) {
                      setAttachmentAction({ kind: 'keep' })
                      setAttachmentFromOcr(false)
                    }
                  }}
                  data-testid="visa-ocr-keep-photo-checkbox"
                />
                <span>{tv(locale, 'scan.keepOcrPhoto')}</span>
              </label>
              <span className="asv-subtitle" style={{ fontSize: '0.78rem' }}>
                {tv(locale, 'scan.keepOcrPhotoHint')}
              </span>
              {attachmentFromOcr && attachmentAction.kind === 'replace' && (
                <div className="asv-pill asv-pill-ok" style={{ alignSelf: 'flex-start' }} data-testid="visa-ocr-staged-badge">
                  <CheckCircle2 size={13} />
                  {tv(locale, 'scan.ocrPhotoArchived', {
                    name: privacyMode ? PRIVACY_MASK_TEXT : attachmentAction.fileName,
                    size: formatAttachmentSize(attachmentAction.bytes.byteLength)
                  })}
                </div>
              )}
              {ocrArchiveNote && (
                <span className="asv-subtitle" style={{ color: 'var(--asv-warn)', fontSize: '0.78rem' }}>
                  {ocrArchiveNote}
                </span>
              )}
            </div>

            {ocrRunning && ocrProgress && (
              <div className="asv-panel" style={{ padding: '0.75rem' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem' }}>
                  <Loader2 size={16} className="asv-spin" />
                  <span>
                    {ocrProgress.stage === 'engine'
                      ? tv(locale, 'scan.loadingEngine')
                      : tv(locale, 'scan.running', { p: ocrProgress.percent })}
                  </span>
                </div>
                <div className="asv-progress-bar">
                  <div className="asv-progress-fill" style={{ width: `${ocrProgress.percent}%` }} />
                </div>
              </div>
            )}

            {ocrError && (
              <div className="asv-banner asv-banner-warn">
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>{ocrError}</span>
              </div>
            )}

            {ocrText && (
              <>
                <label className="asv-field">
                  <span className="asv-label">{tv(locale, 'scan.ocrResult')}</span>
                  <textarea
                    className="asv-textarea asv-mono"
                    rows={3}
                    value={privacyMode ? PRIVACY_MASK_TEXT : ocrText}
                    readOnly={privacyMode}
                    onChange={(e) => setOcrText(e.target.value)}
                  />
                </label>
                {parsedOcr && !privacyMode && (
                  <MrzDiagnosticsPanel
                    parsed={parsedOcr}
                    locale={locale}
                    privacyMode={privacyMode}
                  />
                )}
                {parsedOcr && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="asv-btn asv-btn-primary"
                      disabled={privacyMode}
                      onClick={() => applyParsedMrz(parsedOcr)}
                    >
                      <CheckCircle2 size={16} />
                      {tv(locale, 'scan.useResult')}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* PATH 2: Direct 2-line MRZ Paste Parser */}
        {tab === 'paste' && (
          <div className="asv-form">
            <p className="asv-subtitle">{tv(locale, 'scan.pasteDesc')}</p>
            <label className="asv-field">
              <span className="asv-label">{tv(locale, 'scan.mrzLinesLabel')}</span>
              <textarea
                className="asv-textarea asv-mono"
                rows={3}
                placeholder={tv(locale, 'scan.pastePlaceholder')}
                value={privacyMode ? PRIVACY_MASK_TEXT : pasteText}
                readOnly={privacyMode}
                onChange={(e) => setPasteText(e.target.value)}
                data-testid="visa-mrz-paste-input"
              />
            </label>

            {parsedPaste && !privacyMode && (
              <MrzDiagnosticsPanel
                parsed={parsedPaste}
                locale={locale}
                privacyMode={privacyMode}
              />
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="asv-btn" onClick={() => setTab('manual')}>
                {tv(locale, 'scan.tabManual')}
              </button>
              <button
                type="button"
                className="asv-btn asv-btn-primary"
                disabled={!parsedPaste || privacyMode}
                onClick={() => parsedPaste && applyParsedMrz(parsedPaste)}
                data-testid="visa-mrz-apply-btn"
              >
                <CheckCircle2 size={16} />
                {tv(locale, 'scan.useResult')}
              </button>
            </div>
          </div>
        )}

        {/* PATH 3: Guided Manual Entry Form */}
        {tab === 'manual' && (
          <form onSubmit={handleSubmit} className="asv-form">
            <div className="asv-field-grid">
              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'scan.template')}</span>
                <select
                  className="asv-select"
                  value={cardStyle}
                  onChange={(e) => handleStyleChange(e.target.value as VisaCardStyle)}
                >
                  {VISA_CARD_STYLES.map((st) => (
                    <option key={st} value={st}>
                      {tv(locale, `style.${st}` as 'style.us')}
                    </option>
                  ))}
                </select>
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'scan.country')}</span>
                <input
                  type="text"
                  list="asv-country-datalist"
                  className="asv-input asv-mono"
                  maxLength={2}
                  value={countryCode}
                  onChange={(e) => handleCountryChange(e.target.value)}
                  required
                />
                <datalist id="asv-country-datalist">
                  {COUNTRY_CATALOG.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {locale === 'zh-CN' ? c.nameZh : c.nameEn}
                    </option>
                  ))}
                </datalist>
              </label>

              <label className="asv-field asv-field-full">
                <span className="asv-label">{tv(locale, 'scan.titleField')}</span>
                <input
                  type="text"
                  className="asv-input"
                  value={privacyMode ? PRIVACY_MASK_TEXT : title}
                  readOnly={privacyMode}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={locale === 'zh-CN' ? '例如：法国申根旅游签 / 美国 B1/B2 十年签' : 'e.g. France Schengen Tourist / US B1/B2'}
                  required
                />
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'scan.category')}</span>
                <select
                  className="asv-select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as VisaCategory)}
                >
                  {VISA_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {tv(locale, `cat.${cat}` as 'cat.tourist')}
                    </option>
                  ))}
                </select>
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'scan.entryType')}</span>
                <select
                  className="asv-select"
                  value={entryType}
                  onChange={(e) => setEntryType(e.target.value as VisaEntryType)}
                >
                  {VISA_ENTRY_TYPES.map((et) => (
                    <option key={et} value={et}>
                      {tv(locale, `card.${et}` as 'card.single')}
                    </option>
                  ))}
                </select>
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'scan.issueDate')}</span>
                <input
                  type="date"
                  className="asv-input asv-tnum"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  required
                />
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'scan.expiry')}</span>
                <input
                  type="date"
                  className="asv-input asv-tnum"
                  value={expiryDate}
                  onChange={(e) => setExpiryDate(e.target.value)}
                  required
                />
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'scan.maxStay')}</span>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  className="asv-input asv-tnum"
                  value={maxStayDays}
                  onChange={(e) => setMaxStayDays(e.target.value)}
                />
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'scan.entriesUsed')}</span>
                <input
                  type="number"
                  min={0}
                  max={999}
                  className="asv-input asv-tnum"
                  value={entriesUsed}
                  onChange={(e) => setEntriesUsed(e.target.value)}
                />
              </label>

              <label className="asv-checkbox-row asv-field-full">
                <input
                  type="checkbox"
                  checked={isSchengen}
                  onChange={(e) => setIsSchengen(e.target.checked)}
                />
                <span>{tv(locale, 'scan.isSchengen')}</span>
              </label>

              {/* Sensitive Credential Fields (strictly masked when privacyMode === true) */}
              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'card.visaNo')}</span>
                <input
                  type="text"
                  className="asv-input asv-mono"
                  value={privacyMode ? PRIVACY_MASK_TEXT : visaNumber}
                  readOnly={privacyMode}
                  onChange={(e) => setVisaNumber(e.target.value)}
                />
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'card.passportNo')}</span>
                <input
                  type="text"
                  className="asv-input asv-mono"
                  value={privacyMode ? PRIVACY_MASK_TEXT : passportNumber}
                  readOnly={privacyMode}
                  onChange={(e) => setPassportNumber(e.target.value)}
                />
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'card.holder')}</span>
                <input
                  type="text"
                  className="asv-input"
                  value={privacyMode ? PRIVACY_MASK_TEXT : holderName}
                  readOnly={privacyMode}
                  onChange={(e) => setHolderName(e.target.value)}
                />
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'card.issuingPost')}</span>
                <input
                  type="text"
                  className="asv-input"
                  value={privacyMode ? PRIVACY_MASK_TEXT : issuingPost}
                  readOnly={privacyMode}
                  onChange={(e) => setIssuingPost(e.target.value)}
                />
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'card.controlNo')}</span>
                <input
                  type="text"
                  className="asv-input asv-mono"
                  value={privacyMode ? PRIVACY_MASK_TEXT : controlNumber}
                  readOnly={privacyMode}
                  onChange={(e) => setControlNumber(e.target.value)}
                />
              </label>

              <label className="asv-field">
                <span className="asv-label">{tv(locale, 'card.notes')}</span>
                <input
                  type="text"
                  className="asv-input"
                  value={privacyMode ? PRIVACY_MASK_TEXT : notes}
                  readOnly={privacyMode}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>
            </div>

            {/* Original e-Visa / Visa Source File Archival (PDF or lossless original image, <= 20 MiB) */}
            <div
              ref={attachmentSectionRef}
              className="asv-doc-section"
              data-testid="visa-attachment-section"
            >
              <div className="asv-doc-section-head">
                <span className="asv-doc-section-title">
                  <Paperclip size={16} color="var(--asv-gold)" aria-hidden="true" />
                  {tv(locale, 'doc.sectionTitle')}
                </span>
                <span className="asv-pill asv-mono">PDF / JPEG / PNG / WEBP · ≤ 20 MiB</span>
              </div>

              <p className="asv-subtitle" style={{ fontSize: '0.8rem' }}>
                {tv(locale, 'doc.sectionDesc')}
              </p>

              <input
                ref={attachmentInputRef}
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp"
                style={{ display: 'none' }}
                onChange={handleAttachmentSelected}
                data-testid="visa-attachment-file-input"
              />

              {effectiveAttachment ? (
                <div className="asv-doc-summary" data-testid="visa-attachment-summary">
                  <div className="asv-doc-summary-main">
                    <div className="asv-doc-icon-box" aria-hidden="true">
                      {effectiveAttachment.mimeType === 'application/pdf' ? (
                        <FileText size={20} />
                      ) : (
                        <ImageIcon size={20} />
                      )}
                    </div>
                    <div className="asv-doc-meta">
                      <span
                        className="asv-doc-filename"
                        title={privacyMode ? undefined : effectiveAttachment.fileName}
                      >
                        {privacyMode ? PRIVACY_MASK_TEXT : effectiveAttachment.fileName}
                      </span>
                      <div className="asv-doc-pills">
                        <span className="asv-pill asv-pill-gold asv-mono">
                          {formatAttachmentMimeBadge(effectiveAttachment.mimeType)}
                        </span>
                        <span className="asv-pill asv-tnum">
                          {formatAttachmentSize(effectiveAttachment.sizeBytes)}
                        </span>
                        {effectiveAttachment.pending ? (
                          <span className="asv-pill asv-pill-info">
                            {tv(locale, 'doc.pendingSave')}
                          </span>
                        ) : effectiveAttachment.encrypted ? (
                          <span className="asv-pill asv-pill-ok">
                            <ShieldCheck size={12} />
                            {tv(locale, 'doc.encryptedTag')}
                          </span>
                        ) : (
                          <span className="asv-pill">{tv(locale, 'doc.plainTag')}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="asv-doc-actions">
                    <button
                      type="button"
                      className="asv-btn asv-btn-sm"
                      disabled={privacyMode || saving}
                      onClick={() => attachmentInputRef.current?.click()}
                      data-testid="visa-attachment-replace-btn"
                    >
                      <Upload size={14} />
                      {tv(locale, 'doc.replaceBtn')}
                    </button>
                    <button
                      type="button"
                      className="asv-btn asv-btn-sm asv-btn-danger"
                      disabled={privacyMode || saving}
                      onClick={handleRemoveAttachment}
                      data-testid="visa-attachment-remove-btn"
                    >
                      <Trash2 size={14} />
                      {tv(locale, 'doc.removeBtn')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="asv-doc-dropzone">
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="asv-btn"
                      disabled={privacyMode || saving}
                      onClick={() => attachmentInputRef.current?.click()}
                      data-testid="visa-attachment-upload-btn"
                    >
                      <Upload size={16} />
                      {tv(locale, 'doc.uploadBtn')}
                    </button>
                    {attachmentAction.kind === 'remove' && editingVisa?.attachment && (
                      <button
                        type="button"
                        className="asv-btn asv-btn-sm asv-btn-ghost"
                        disabled={privacyMode || saving}
                        onClick={() => setAttachmentAction({ kind: 'keep' })}
                        data-testid="visa-attachment-undo-btn"
                      >
                        <RotateCcw size={14} />
                        {tv(locale, 'doc.undoRemove')}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {attachmentError && (
                <div
                  className="asv-banner asv-banner-danger"
                  role="alert"
                  data-testid="visa-attachment-error"
                >
                  <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                  <span>{attachmentError}</span>
                </div>
              )}
            </div>

            {formError && (
              <div className="asv-banner asv-banner-danger" role="alert">
                <AlertTriangle size={16} style={{ flexShrink: 0 }} />
                <span>{formError}</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="asv-btn" onClick={onClose}>
                {tv(locale, 'scan.cancel')}
              </button>
              <button type="submit" className="asv-btn asv-btn-primary" disabled={saving || privacyMode}>
                <CheckCircle2 size={16} />
                {tv(locale, 'scan.save')}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  )
}
