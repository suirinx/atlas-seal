import { Suspense, lazy, type ReactElement } from 'react'
import type { AtlasSealDataStore } from '@atlas-seal/storage'
import { AppShell } from './components/AppShell'
import { AtlasProvider, useAtlas, type AppTabId } from './context/AtlasContext'
import { GlobeFootprintsView } from './features/globe/GlobeFootprintsView'
import type { PlatformBridge } from './platform/PlatformBridge'

const PassportView = lazy(() =>
  import('./features/passport/PassportView').then((m) => ({ default: m.PassportView }))
)
const VisaWalletView = lazy(() =>
  import('./features/visa/VisaWalletView').then((m) => ({ default: m.VisaWalletView }))
)
const MustVisitView = lazy(() =>
  import('./features/mustVisit/MustVisitView').then((m) => ({ default: m.MustVisitView }))
)
const ParallelFootprintsView = lazy(() =>
  import('./features/parallel/ParallelFootprintsView').then((m) => ({
    default: m.ParallelFootprintsView
  }))
)
const TripsTimelineView = lazy(() =>
  import('./features/trips/TripsTimelineView').then((m) => ({ default: m.TripsTimelineView }))
)
const BlindBoxView = lazy(() =>
  import('./features/blindbox/BlindBoxView').then((m) => ({ default: m.BlindBoxView }))
)
const StatsStoryView = lazy(() =>
  import('./features/stats/StatsStoryView').then((m) => ({ default: m.StatsStoryView }))
)
const SyncCenterView = lazy(() =>
  import('./features/sync/SyncCenterView').then((m) => ({ default: m.SyncCenterView }))
)
const SettingsView = lazy(() =>
  import('./features/settings/SettingsView').then((m) => ({ default: m.SettingsView }))
)

const DataIntakeModal = lazy(() =>
  import('./features/intake/DataIntakeModal').then((m) => ({ default: m.DataIntakeModal }))
)
const StampingCeremonyModal = lazy(() =>
  import('./features/passport/StampingCeremonyModal').then((m) => ({
    default: m.StampingCeremonyModal
  }))
)

export interface AtlasSealAppProps {
  store: AtlasSealDataStore
  bridge?: PlatformBridge
  initialTab?: AppTabId
}

function LazyViewFallback() {
  const { locale } = useAtlas()
  return (
    <div className="as-page as-empty" role="status" aria-live="polite" style={{ minHeight: 280 }}>
      <span className="as-muted" style={{ fontSize: '0.88rem' }}>
        {locale === 'zh-CN' ? '正在加载视图...' : 'Loading view...'}
      </span>
    </div>
  )
}

function ActiveViewRouter() {
  const { activeTab } = useAtlas()

  if (activeTab === 'globe') {
    return <GlobeFootprintsView />
  }

  let view: ReactElement
  switch (activeTab) {
    case 'passport':
      view = <PassportView />
      break
    case 'visa':
      view = <VisaWalletView />
      break
    case 'mustVisit':
      view = <MustVisitView />
      break
    case 'parallel':
      view = <ParallelFootprintsView />
      break
    case 'trips':
      view = <TripsTimelineView />
      break
    case 'blindbox':
      view = <BlindBoxView />
      break
    case 'stats':
      view = <StatsStoryView />
      break
    case 'sync':
      view = <SyncCenterView />
      break
    case 'settings':
      view = <SettingsView />
      break
    default:
      return <GlobeFootprintsView />
  }

  return <Suspense fallback={<LazyViewFallback />}>{view}</Suspense>
}

function LazyModals() {
  const { intakeModalOpen, pendingCeremonies } = useAtlas()

  return (
    <>
      {intakeModalOpen ? (
        <Suspense fallback={null}>
          <DataIntakeModal />
        </Suspense>
      ) : null}
      {pendingCeremonies.length > 0 ? (
        <Suspense fallback={null}>
          <StampingCeremonyModal />
        </Suspense>
      ) : null}
    </>
  )
}

export function AtlasSealApp({ store, bridge, initialTab = 'globe' }: AtlasSealAppProps) {
  return (
    <AtlasProvider store={store} bridge={bridge} initialTab={initialTab}>
      <AppShell>
        <ActiveViewRouter />
      </AppShell>
      <LazyModals />
    </AtlasProvider>
  )
}
