import type { AtlasSealDataStore } from '@atlas-seal/storage'
import { AtlasSealApp } from './AtlasSealApp'
import type { AppTabId } from './context/AtlasContext'
import type { PlatformBridge } from './platform/PlatformBridge'

/**
 * @deprecated Kept as a thin transition alias until all host entrypoints migrate to `AtlasSealApp`.
 */
export interface WorkbenchAppProps {
  store: AtlasSealDataStore
  bridge?: PlatformBridge
  initialTab?: AppTabId
  appName?: string
  platformLabel?: string
  syncMode?: 'companion' | 'peer'
}

/**
 * @deprecated Use `AtlasSealApp` instead.
 */
export function WorkbenchApp({ store, bridge, initialTab }: WorkbenchAppProps) {
  return <AtlasSealApp store={store} bridge={bridge} initialTab={initialTab} />
}
