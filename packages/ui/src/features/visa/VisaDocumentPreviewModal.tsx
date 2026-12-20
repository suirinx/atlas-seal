import { useCallback, useEffect, useRef, useState } from 'react'
import { PRIVACY_MASK_TEXT, type AppLocale, type VisaVaultItem } from '@atlas-seal/core'
import { decryptVisaAttachmentBytes, type MediaBlobRecord } from '@atlas-seal/storage'
import {
  AlertTriangle,
  Download,
  EyeOff,
  FileText,
  Image as ImageIcon,
  Loader2,
  Lock,
  Maximize2,
  Minimize2,
  Share2,
  ShieldCheck
} from 'lucide-react'
import { Modal } from '../../components/Modal'
import { toArrayBufferBytes, type PlatformBridge } from '../../platform/PlatformBridge'
import { tv } from './visaI18n'
import {
  formatAttachmentMimeBadge,
  formatAttachmentSize,
  formatVisaDate,
  sanitizeAttachmentFileName
} from './visaTemplates'

export interface VisaDocumentPreviewModalProps {
  open: boolean
  visa: VisaVaultItem | null
  locale: AppLocale
  privacyMode: boolean
  locked: boolean
  unlockedDek: CryptoKey | null
  bridge: PlatformBridge
  getRawMedia: (id: string) => Promise<MediaBlobRecord | null>
  onClose: () => void
  onToast: (msg: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void
}

export function VisaDocumentPreviewModal({
  open,
  visa,
  locale,
  privacyMode,
  locked,
  unlockedDek,
  bridge,
  getRawMedia,
  onClose,
  onToast
}: VisaDocumentPreviewModalProps) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [plainBytes, setPlainBytes] = useState<Uint8Array | null>(null)
  const [zoomActual, setZoomActual] = useState(false)
  const [exporting, setExporting] = useState(false)

  const objectUrlRef = useRef<string | null>(null)
  const decryptedBufferRef = useRef<Uint8Array | null>(null)

  const attachment = visa?.attachment
  const isBlockedByPrivacy = privacyMode
  const isBlockedByLock = locked || Boolean(attachment?.encrypted && !unlockedDek)
  const isBlocked = isBlockedByPrivacy || isBlockedByLock

  const releaseActiveDocument = useCallback(() => {
    if (objectUrlRef.current) {
      try {
        URL.revokeObjectURL(objectUrlRef.current)
      } catch {
        /* ignore cleanup errors */
      }
      objectUrlRef.current = null
    }
    if (decryptedBufferRef.current) {
      decryptedBufferRef.current.fill(0)
      decryptedBufferRef.current = null
    }
    setPreviewUrl(null)
    setPlainBytes(null)
    setZoomActual(false)
  }, [])

  useEffect(() => {
    releaseActiveDocument()
    if (!open || !visa || !attachment || isBlocked) {
      setLoading(false)
      setError(null)
      return () => {
        releaseActiveDocument()
      }
    }

    let cancelled = false
    setLoading(true)
    setError(null)

    void (async () => {
      try {
        const record = await getRawMedia(attachment.mediaId)
        if (cancelled) return
        if (!record) {
          setError(tv(locale, 'doc.notFound'))
          setLoading(false)
          return
        }

        let bytes: Uint8Array
        if (attachment.encrypted) {
          if (!unlockedDek) {
            setLoading(false)
            return
          }
          bytes = await decryptVisaAttachmentBytes(
            unlockedDek,
            visa.id,
            attachment.encrypted.ivBase64,
            record.bytes
          )
          if (cancelled) {
            bytes.fill(0)
            return
          }
          decryptedBufferRef.current = bytes
        } else {
          bytes = record.bytes
          if (cancelled) return
        }

        const isPdf = attachment.mimeType === 'application/pdf'
        // Electron packaged CSP enforces `object-src 'none'`; render inline `<object>` on Web only
        // and show the clean PDF export/open card on Windows Desktop & Android WebView.
        const useInlineObject = !isPdf || bridge.platform === 'web'
        if (useInlineObject) {
          const blob = new Blob([toArrayBufferBytes(bytes)], { type: attachment.mimeType })
          const url = URL.createObjectURL(blob)
          if (cancelled) {
            URL.revokeObjectURL(url)
            return
          }
          objectUrlRef.current = url
          setPreviewUrl(url)
        }

        setPlainBytes(bytes)
        setLoading(false)
      } catch {
        if (!cancelled) {
          setError(
            attachment.encrypted ? tv(locale, 'doc.decryptFailed') : tv(locale, 'doc.notFound')
          )
          setLoading(false)
        }
      }
    })()

    return () => {
      cancelled = true
      releaseActiveDocument()
    }
  }, [
    open,
    visa,
    attachment,
    isBlocked,
    unlockedDek,
    getRawMedia,
    locale,
    bridge.platform,
    releaseActiveDocument
  ])

  const handleExport = async () => {
    if (!attachment || !plainBytes || isBlocked || exporting) return
    setExporting(true)
    const safeExportName = sanitizeAttachmentFileName(attachment.fileName, attachment.mimeType)
    try {
      const ok = await bridge.saveBinaryFile(safeExportName, plainBytes, attachment.mimeType)
      if (ok) {
        onToast(tv(locale, 'doc.exported', { name: safeExportName }), 'success')
      }
    } catch {
      onToast(tv(locale, 'doc.exportFailed'), 'danger')
    } finally {
      setExporting(false)
    }
  }

  const handleShare = async () => {
    if (!bridge.shareBinaryFile || !attachment || !plainBytes || !visa || isBlocked || exporting) {
      return
    }
    setExporting(true)
    const safeShareName = sanitizeAttachmentFileName(attachment.fileName, attachment.mimeType)
    try {
      await bridge.shareBinaryFile(
        safeShareName,
        plainBytes,
        attachment.mimeType,
        visa.title
      )
    } catch {
      onToast(tv(locale, 'doc.exportFailed'), 'danger')
    } finally {
      setExporting(false)
    }
  }

  if (!open || !visa || !attachment) return null

  const isPdf = attachment.mimeType === 'application/pdf'
  const safeFileName = privacyMode ? PRIVACY_MASK_TEXT : attachment.fileName
  const safeVisaTitle = privacyMode
    ? `${visa.countryCode} · ${PRIVACY_MASK_TEXT}`
    : visa.title

  const footer = (
    <div className="asv-doc-footer-bar">
      <div>
        {!isPdf && previewUrl && !isBlocked && (
          <button
            type="button"
            className="asv-btn asv-btn-sm"
            onClick={() => setZoomActual((prev) => !prev)}
            data-testid="visa-doc-zoom-btn"
          >
            {zoomActual ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            {zoomActual ? tv(locale, 'doc.zoomFit') : tv(locale, 'doc.zoomActual')}
          </button>
        )}
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
        <button type="button" className="asv-btn" onClick={onClose}>
          {tv(locale, 'common.close')}
        </button>
        {bridge.shareBinaryFile && plainBytes && !isBlocked && (
          <button
            type="button"
            className="asv-btn"
            disabled={exporting}
            onClick={() => void handleShare()}
            data-testid="visa-doc-share-btn"
          >
            <Share2 size={16} />
            {tv(locale, 'doc.shareBtn')}
          </button>
        )}
        {plainBytes && !isBlocked && (
          <button
            type="button"
            className="asv-btn asv-btn-primary"
            disabled={exporting}
            onClick={() => void handleExport()}
            data-testid="visa-doc-export-btn"
          >
            <Download size={16} />
            {tv(locale, 'doc.exportBtn')}
          </button>
        )}
      </div>
    </div>
  )

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={tv(locale, 'doc.previewTitle')}
      subtitle={safeVisaTitle}
      size="xl"
      closeLabel={tv(locale, 'common.close')}
      footer={footer}
      testId="visa-doc-preview-modal"
    >
      <div className="asv-doc-preview-wrap">
        {/* File metadata header */}
        <div className="asv-doc-meta-bar">
          <div className="asv-doc-summary-main">
            <div className="asv-doc-icon-box" aria-hidden="true">
              {isPdf ? <FileText size={20} /> : <ImageIcon size={20} />}
            </div>
            <div className="asv-doc-meta">
              <span className="asv-doc-filename" title={privacyMode ? undefined : attachment.fileName}>
                {safeFileName}
              </span>
              <div className="asv-doc-pills">
                <span className="asv-pill asv-pill-gold asv-mono">
                  {formatAttachmentMimeBadge(attachment.mimeType)}
                </span>
                <span className="asv-pill asv-tnum">
                  {formatAttachmentSize(attachment.sizeBytes)}
                </span>
                <span className="asv-pill asv-tnum">
                  {tv(locale, 'doc.uploadedAt')}: {formatVisaDate(attachment.uploadedAt.slice(0, 10), locale)}
                </span>
                {attachment.encrypted ? (
                  <span className="asv-pill asv-pill-ok">
                    <ShieldCheck size={12} />
                    {tv(locale, 'doc.encryptedTag')}
                  </span>
                ) : (
                  <span className="asv-pill">
                    {tv(locale, 'doc.plainTag')}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Security / Loading / Error / Preview body */}
        {isBlockedByPrivacy ? (
          <div className="asv-banner asv-banner-warn" role="alert" data-testid="visa-doc-privacy-blocked">
            <EyeOff size={18} style={{ flexShrink: 0 }} />
            <span>{tv(locale, 'doc.blockedPrivacy')}</span>
          </div>
        ) : isBlockedByLock ? (
          <div className="asv-banner asv-banner-warn" role="alert" data-testid="visa-doc-lock-blocked">
            <Lock size={18} style={{ flexShrink: 0 }} />
            <span>{tv(locale, 'doc.blockedLocked')}</span>
          </div>
        ) : loading ? (
          <div className="asv-doc-stage" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Loader2 size={20} className="asv-spin" />
              <span>
                {attachment.encrypted ? tv(locale, 'doc.loading') : tv(locale, 'doc.loadingPlain')}
              </span>
            </div>
          </div>
        ) : error ? (
          <div className="asv-banner asv-banner-danger" role="alert" data-testid="visa-doc-error">
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        ) : isPdf ? (
          bridge.platform === 'web' && previewUrl ? (
            <object
              data={previewUrl}
              type="application/pdf"
              className="asv-doc-pdf-frame"
              aria-label={safeFileName}
              data-testid="visa-doc-pdf-object"
            >
              <div className="asv-doc-pdf-fallback">
                <FileText size={36} color="var(--asv-gold)" aria-hidden="true" />
                <strong>{tv(locale, 'doc.pdfFallbackTitle')}</strong>
                <p className="asv-subtitle" style={{ maxWidth: 440 }}>
                  {tv(locale, 'doc.pdfFallbackDesc')}
                </p>
                <button
                  type="button"
                  className="asv-btn asv-btn-primary"
                  disabled={exporting}
                  onClick={() => void handleExport()}
                >
                  <Download size={16} />
                  {tv(locale, 'doc.exportBtn')}
                </button>
              </div>
            </object>
          ) : (
            <div className="asv-doc-pdf-fallback" data-testid="visa-doc-pdf-card">
              <FileText size={40} color="var(--asv-gold)" aria-hidden="true" />
              <strong style={{ fontSize: '1rem' }}>{tv(locale, 'doc.pdfFallbackTitle')}</strong>
              <p className="asv-subtitle" style={{ maxWidth: 460 }}>
                {tv(locale, 'doc.pdfFallbackDesc')}
              </p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'center' }}>
                <button
                  type="button"
                  className="asv-btn asv-btn-primary"
                  disabled={exporting}
                  onClick={() => void handleExport()}
                >
                  <Download size={16} />
                  {tv(locale, 'doc.exportBtn')}
                </button>
                {bridge.shareBinaryFile && (
                  <button
                    type="button"
                    className="asv-btn"
                    disabled={exporting}
                    onClick={() => void handleShare()}
                  >
                    <Share2 size={16} />
                    {tv(locale, 'doc.shareBtn')}
                  </button>
                )}
              </div>
            </div>
          )
        ) : previewUrl ? (
          <div className="asv-doc-stage" data-zoom={zoomActual ? 'actual' : 'fit'}>
            <img
              src={previewUrl}
              alt={safeFileName}
              className="asv-doc-img"
              data-zoom={zoomActual ? 'actual' : 'fit'}
              data-testid="visa-doc-preview-img"
            />
          </div>
        ) : null}
      </div>
    </Modal>
  )
}
