import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react'
import { useAtlas, type ToastTone } from '../context/AtlasContext'

function toneIcon(tone: ToastTone) {
  switch (tone) {
    case 'success':
      return <CheckCircle2 size={18} className="as-jade-text" aria-hidden="true" />
    case 'warning':
      return <AlertTriangle size={18} style={{ color: 'var(--as-warn-ink)' }} aria-hidden="true" />
    case 'danger':
      return <ShieldAlert size={18} className="as-cinnabar-text" aria-hidden="true" />
    default:
      return <Info size={18} className="as-gold-text" aria-hidden="true" />
  }
}

export function ToastHost() {
  const { toasts, dismissToast, locale } = useAtlas()
  if (toasts.length === 0) return null

  return (
    <div
      className="as-toast-host"
      role="region"
      aria-live="polite"
      aria-label={locale === 'zh-CN' ? '通知提醒' : 'Notifications'}
    >
      {toasts.map((item) => (
        <div
          key={item.id}
          className="as-toast"
          role={item.tone === 'danger' ? 'alert' : 'status'}
          data-tone={item.tone}
        >
          <span style={{ flexShrink: 0, paddingTop: 1 }}>{toneIcon(item.tone)}</span>
          <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>{item.message}</span>
          <button
            type="button"
            className="as-icon-btn"
            style={{ width: 28, height: 28, minWidth: 28 }}
            onClick={() => dismissToast(item.id)}
            aria-label={locale === 'zh-CN' ? '关闭通知' : 'Dismiss notification'}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  )
}
