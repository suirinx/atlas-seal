import { useEffect, useId, type ReactNode } from 'react'
import { X } from 'lucide-react'

export interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
  footer?: ReactNode
  closeLabel?: string
  /** Prevent backdrop / Escape dismissal for high-stakes confirmation flows. */
  disableBackdropClose?: boolean
  testId?: string
  children: ReactNode
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  size = 'md',
  footer,
  closeLabel = 'Close',
  disableBackdropClose = false,
  testId,
  children
}: ModalProps) {
  const titleId = useId()

  useEffect(() => {
    if (!open || typeof window === 'undefined') return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !disableBackdropClose) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose, disableBackdropClose])

  if (!open) return null

  return (
    <div
      className="as-modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (!disableBackdropClose && event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        className="as-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-size={size}
        data-testid={testId}
      >
        <div className="as-modal-head">
          <div className="as-stack" style={{ gap: 2, flex: 1 }}>
            <h2 id={titleId} className="as-section-title">
              {title}
            </h2>
            {subtitle ? (
              <p className="as-muted" style={{ margin: 0, fontSize: '0.84rem' }}>
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            className="as-icon-btn"
            onClick={onClose}
            aria-label={closeLabel}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="as-modal-body">{children}</div>

        {footer ? <div className="as-modal-foot">{footer}</div> : null}
      </div>
    </div>
  )
}
