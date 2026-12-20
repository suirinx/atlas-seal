import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AlertTriangle,
  BarChart3,
  Compass,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  Gift,
  Globe,
  Languages,
  Moon,
  MoreHorizontal,
  PlayCircle,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  Stamp,
  Sun,
  Users,
  X
} from 'lucide-react'
import { t, type I18nKey } from '@atlas-seal/core'
import { useAtlas, type AppTabId } from '../context/AtlasContext'
import { ToastHost } from './ToastHost'

interface NavItemConfig {
  id: AppTabId
  labelKey: I18nKey
  icon: typeof Globe
}

const PRIMARY_NAV: readonly NavItemConfig[] = [
  { id: 'globe', labelKey: 'nav.globe', icon: Globe },
  { id: 'passport', labelKey: 'nav.passport', icon: Stamp },
  { id: 'visa', labelKey: 'nav.visa', icon: CreditCard },
  { id: 'mustVisit', labelKey: 'nav.mustVisit', icon: Sparkles },
  { id: 'parallel', labelKey: 'nav.parallel', icon: Users }
]

const SECONDARY_NAV: readonly NavItemConfig[] = [
  { id: 'trips', labelKey: 'nav.trips', icon: Compass },
  { id: 'blindbox', labelKey: 'nav.blindBox', icon: Gift },
  { id: 'stats', labelKey: 'nav.stats', icon: BarChart3 },
  { id: 'sync', labelKey: 'nav.sync', icon: RefreshCw },
  { id: 'settings', labelKey: 'nav.settings', icon: Settings }
]

/** Inline vector brand emblem evoking Milky Way cliff, starlight, and lantern traveler. */
function BrandLanternEmblem({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, borderRadius: 8 }}
    >
      <rect width="36" height="36" rx="9" fill="#0B1020" stroke="#E5B95C" strokeWidth="1.2" />
      <path
        d="M5 24C11 16 19 10 31 6"
        stroke="#E5B95C"
        strokeOpacity="0.4"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="26" cy="9" r="1.4" fill="#F6D78B" />
      <circle cx="19" cy="12" r="1" fill="#F3EFE6" />
      <circle cx="11" cy="11" r="0.9" fill="#E5B95C" />
      <path d="M4 33L14 21L21 26L27 23L32 33H4Z" fill="#172342" />
      <circle cx="20" cy="22" r="2.2" fill="#E5B95C" />
      <circle cx="20" cy="22" r="4.5" fill="#E5B95C" fillOpacity="0.22" />
    </svg>
  )
}

export interface AppShellProps {
  children: ReactNode
}

export function AppShell({ children }: AppShellProps) {
  const {
    locale,
    setLocale,
    theme,
    setTheme,
    privacyMode,
    setPrivacyMode,
    activeTab,
    setActiveTab,
    isDemoMode,
    toggleDemoMode,
    isReadOnly,
    storageHealth,
    corruptedRaw,
    quarantinePath,
    setIntakeModalOpen,
    bridge,
    toast
  } = useAtlas()

  const [moreOpen, setMoreOpen] = useState(false)
  const mainRef = useRef<HTMLElement | null>(null)

  const resetScrollTop = () => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
    }
    if (typeof document !== 'undefined') {
      document.documentElement.scrollTop = 0
      document.body.scrollTop = 0
    }
    mainRef.current?.scrollTo?.({ top: 0, left: 0, behavior: 'auto' })
  }

  useEffect(() => {
    resetScrollTop()
  }, [activeTab])

  const handleSelectTab = (tab: AppTabId) => {
    setActiveTab(tab)
    setMoreOpen(false)
    resetScrollTop()
  }

  const handleExportCorruptedRaw = async () => {
    const raw = corruptedRaw ?? JSON.stringify({ health: storageHealth, quarantinePath }, null, 2)
    const bytes = new TextEncoder().encode(raw)
    const ok = await bridge.saveBinaryFile(
      `atlasseal-corrupted-raw-${Date.now()}.txt`,
      bytes,
      'text/plain;charset=utf-8'
    )
    if (ok) {
      toast(
        locale === 'zh-CN' ? '已导出原始损坏备份文件' : 'Exported raw corrupted backup file',
        'success'
      )
    }
  }

  const isSecondaryActive = SECONDARY_NAV.some((item) => item.id === activeTab)

  return (
    <div className="as-root as-shell" data-theme={theme}>
      {/* Desktop Architectural Left Rail (>= 1024px) */}
      <aside className="as-rail" aria-label={locale === 'zh-CN' ? '主导航' : 'Primary Navigation'}>
        <div className="as-row" style={{ gap: 10, padding: '2px 6px 14px' }}>
          <BrandLanternEmblem size={34} />
          <div className="as-stack" style={{ gap: 1 }}>
            <span className="as-serif" style={{ fontWeight: 700, fontSize: '0.98rem' }}>
              {t(locale, 'app.brand')}
            </span>
            <span className="as-faint as-truncate" style={{ fontSize: '0.7rem' }}>
              {bridge.platform === 'windows'
                ? locale === 'zh-CN'
                  ? 'Windows 桌面端'
                  : 'Windows Desktop'
                : bridge.platform === 'macos'
                  ? locale === 'zh-CN'
                    ? 'macOS 桌面端'
                    : 'macOS Desktop'
                  : bridge.platform === 'android'
                    ? locale === 'zh-CN'
                      ? 'Android 移动端'
                      : 'Android Mobile'
                    : locale === 'zh-CN'
                      ? '本地旅行档案'
                      : 'Local Archive'}
            </span>
          </div>
        </div>

        <nav className="as-stack" style={{ gap: 3 }}>
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                className="as-rail-item"
                aria-current={active ? 'page' : undefined}
                data-testid={`rail-nav-${item.id}`}
                onClick={() => handleSelectTab(item.id)}
              >
                <Icon size={18} aria-hidden="true" />
                <span className="as-truncate">{t(locale, item.labelKey)}</span>
              </button>
            )
          })}

          <hr className="as-divider" />

          {SECONDARY_NAV.map((item) => {
            const Icon = item.icon
            const active = activeTab === item.id
            return (
              <button
                key={item.id}
                type="button"
                className="as-rail-item"
                aria-current={active ? 'page' : undefined}
                data-testid={`rail-nav-${item.id}`}
                onClick={() => handleSelectTab(item.id)}
              >
                <Icon size={18} aria-hidden="true" />
                <span className="as-truncate">{t(locale, item.labelKey)}</span>
              </button>
            )
          })}
        </nav>

        <div className="as-spacer" />

        <div className="as-stack" style={{ gap: 8, paddingTop: 12 }}>
          <button
            type="button"
            className="as-btn as-btn-primary"
            style={{ width: '100%' }}
            onClick={() => setIntakeModalOpen(true)}
            data-testid="rail-intake-btn"
          >
            <Plus size={16} aria-hidden="true" />
            <span>{t(locale, 'nav.intake')}</span>
          </button>
          <button
            type="button"
            className="as-btn as-btn-sm"
            style={{ width: '100%' }}
            onClick={() => void toggleDemoMode()}
            aria-pressed={isDemoMode}
          >
            <PlayCircle size={15} aria-hidden="true" />
            <span className="as-truncate">
              {isDemoMode ? t(locale, 'common.demoExit') : t(locale, 'common.demoLoad')}
            </span>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="as-main-col">
        {/* Sticky Top Utility Bar */}
        <header className="as-topbar">
          <div className="as-row" style={{ gap: 8, minWidth: 0 }}>
            <BrandLanternEmblem size={28} />
            <span
              className="as-serif as-truncate"
              style={{ fontWeight: 700, fontSize: '0.96rem' }}
            >
              <span className="sm:hidden">{locale === 'zh-CN' ? '星篆' : 'AtlasSeal'}</span>
              <span className="hidden sm:inline">{t(locale, 'app.brand')}</span>
            </span>
          </div>

          <div className="as-spacer" />

          <div className="as-row" style={{ gap: 4, flexShrink: 0 }}>
            <button
              type="button"
              className={`as-chip ${isDemoMode ? 'as-gold-text' : ''}`}
              aria-pressed={isDemoMode}
              data-testid="demo-mode-toggle"
              onClick={() => void toggleDemoMode()}
              title={isDemoMode ? t(locale, 'common.demoExit') : t(locale, 'common.demoLoad')}
              style={{ padding: '0 10px', minHeight: 38 }}
            >
              <PlayCircle size={15} aria-hidden="true" />
              <span className="hidden sm:inline">
                {isDemoMode
                  ? locale === 'zh-CN'
                    ? '退出示例'
                    : 'Exit Demo'
                  : locale === 'zh-CN'
                    ? '示例'
                    : 'Demo'}
              </span>
            </button>

            <button
              type="button"
              className="as-btn as-btn-primary as-btn-sm"
              data-testid="open-intake-btn"
              onClick={() => setIntakeModalOpen(true)}
              aria-label={t(locale, 'nav.intake')}
              style={{ minHeight: 38, padding: '0 10px' }}
            >
              <Plus size={16} aria-hidden="true" />
              <span className="hidden md:inline">{t(locale, 'nav.intake')}</span>
            </button>

            <button
              type="button"
              className="as-icon-btn"
              aria-pressed={privacyMode}
              data-testid="privacy-mode-toggle"
              aria-label={
                privacyMode ? t(locale, 'common.privacyOn') : t(locale, 'common.privacyOff')
              }
              title={privacyMode ? t(locale, 'common.privacyOn') : t(locale, 'common.privacyOff')}
              onClick={() => void setPrivacyMode(!privacyMode)}
            >
              {privacyMode ? (
                <EyeOff size={18} aria-hidden="true" />
              ) : (
                <Eye size={18} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className="as-icon-btn"
              data-testid="theme-toggle"
              aria-label={
                theme === 'nocturne'
                  ? t(locale, 'common.themeParchment')
                  : t(locale, 'common.themeNocturne')
              }
              title={
                theme === 'nocturne'
                  ? t(locale, 'common.themeParchment')
                  : t(locale, 'common.themeNocturne')
              }
              onClick={() => void setTheme(theme === 'nocturne' ? 'parchment' : 'nocturne')}
            >
              {theme === 'nocturne' ? (
                <Sun size={18} aria-hidden="true" />
              ) : (
                <Moon size={18} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className="as-chip"
              data-testid="locale-toggle"
              aria-label={
                locale === 'zh-CN' ? 'EN — Switch to English' : '中 — 切换为简体中文'
              }
              title={locale === 'zh-CN' ? 'Switch to English' : '切换为简体中文'}
              onClick={() => void setLocale(locale === 'zh-CN' ? 'en-US' : 'zh-CN')}
              style={{ minHeight: 38, padding: '0 10px' }}
            >
              <Languages size={15} aria-hidden="true" />
              <span>{locale === 'zh-CN' ? 'EN' : '中'}</span>
            </button>
          </div>
        </header>

        {/* Corrupted Storage Read-Only Recovery Banner */}
        {isReadOnly ? (
          <div style={{ padding: '12px 16px 0' }}>
            <div
              className="as-banner as-banner-danger"
              role="alert"
              data-testid="corrupted-storage-banner"
              style={{ flexWrap: 'wrap', alignItems: 'center' }}
            >
              <AlertTriangle size={18} className="as-cinnabar-text" aria-hidden="true" style={{ flexShrink: 0 }} />
              <div className="as-stack" style={{ gap: 2, flex: '1 1 240px' }}>
                <strong className="as-cinnabar-text">{t(locale, 'settings.corruptedBanner')}</strong>
                <span className="as-muted as-mono" style={{ fontSize: '0.76rem' }}>
                  {storageHealth}
                  {quarantinePath ? ` · ${quarantinePath}` : ''}
                </span>
              </div>
              <div className="as-row-wrap">
                <button
                  type="button"
                  className="as-btn as-btn-sm"
                  onClick={() => void handleExportCorruptedRaw()}
                >
                  <Download size={14} aria-hidden="true" />
                  <span>{locale === 'zh-CN' ? '导出原始文件' : 'Export Raw Backup'}</span>
                </button>
                <button
                  type="button"
                  className="as-btn as-btn-sm"
                  onClick={() => handleSelectTab('settings')}
                >
                  <span>{locale === 'zh-CN' ? '前往恢复诊断' : 'Recovery Tools'}</span>
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Demo Mode Active Banner */}
        {isDemoMode ? (
          <div style={{ padding: '10px 16px 0' }}>
            <div
              className="as-banner as-banner-gold"
              data-testid="demo-mode-banner"
              style={{ flexWrap: 'wrap', alignItems: 'center' }}
            >
              <PlayCircle size={17} className="as-gold-text" aria-hidden="true" style={{ flexShrink: 0 }} />
              <span style={{ flex: '1 1 220px' }}>{t(locale, 'common.demoActive')}</span>
              <button
                type="button"
                className="as-btn as-btn-sm"
                onClick={() => void toggleDemoMode()}
              >
                {t(locale, 'common.demoExit')}
              </button>
            </div>
          </div>
        ) : null}

        {/* Main Active View Content */}
        <main ref={mainRef} className="as-content">{children}</main>
      </div>

      {/* Mobile Edge-to-Edge 5-Tab + More Bottom Bar (< 1024px) */}
      <nav
        className="as-tabbar"
        aria-label={locale === 'zh-CN' ? '底部导航' : 'Bottom Navigation'}
      >
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon
          const active = activeTab === item.id
          return (
            <button
              key={item.id}
              type="button"
              className="as-tab"
              aria-current={active ? 'page' : undefined}
              data-testid={`nav-tab-${item.id}`}
              onClick={() => handleSelectTab(item.id)}
            >
              <Icon size={20} aria-hidden="true" />
              <span className="as-truncate" style={{ maxWidth: '100%' }}>
                {t(locale, item.labelKey)}
              </span>
            </button>
          )
        })}

        <button
          type="button"
          className="as-tab"
          aria-expanded={moreOpen}
          aria-current={isSecondaryActive ? 'page' : undefined}
          data-testid="nav-tab-more"
          onClick={() => setMoreOpen((v) => !v)}
        >
          <MoreHorizontal size={20} aria-hidden="true" />
          <span>{t(locale, 'nav.more')}</span>
        </button>
      </nav>

      {/* Mobile More Drawer */}
      {moreOpen ? (
        <>
          <div
            className="as-drawer-backdrop"
            role="presentation"
            onClick={() => setMoreOpen(false)}
          />
          <div
            className="as-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={t(locale, 'nav.more')}
            data-testid="more-nav-drawer"
          >
            <div className="as-row" style={{ marginBottom: 12 }}>
              <span className="as-section-title">{t(locale, 'nav.more')}</span>
              <div className="as-spacer" />
              <button
                type="button"
                className="as-icon-btn"
                onClick={() => setMoreOpen(false)}
                aria-label={t(locale, 'common.close')}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: 8
              }}
            >
              {SECONDARY_NAV.map((item) => {
                const Icon = item.icon
                const active = activeTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    className="as-card"
                    data-testid={`drawer-nav-${item.id}`}
                    onClick={() => handleSelectTab(item.id)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 6,
                      minHeight: 74,
                      padding: 10,
                      cursor: 'pointer',
                      borderColor: active ? 'var(--as-gold)' : 'var(--as-border)',
                      background: active ? 'var(--as-gold-soft)' : 'var(--as-elevated)',
                      color: active ? 'var(--as-gold-ink)' : 'var(--as-ink)'
                    }}
                  >
                    <Icon size={20} aria-hidden="true" />
                    <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>
                      {t(locale, item.labelKey)}
                    </span>
                  </button>
                )
              })}

              <button
                type="button"
                className="as-card"
                onClick={() => {
                  setMoreOpen(false)
                  setIntakeModalOpen(true)
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  minHeight: 74,
                  padding: 10,
                  cursor: 'pointer',
                  borderColor: 'var(--as-gold)',
                  background: 'var(--as-gold)',
                  color: 'var(--as-on-gold)'
                }}
              >
                <Plus size={20} aria-hidden="true" />
                <span style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                  {t(locale, 'nav.intake')}
                </span>
              </button>
            </div>
          </div>
        </>
      ) : null}

      <ToastHost />
    </div>
  )
}
