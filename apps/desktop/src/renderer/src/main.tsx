import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AtlasSealApp } from '@atlas-seal/ui'
import { createDesktopDataStore, createDesktopPlatformBridge } from './desktopPlatform'
import './styles.css'

declare const __ATLAS_APP_VERSION__: string | undefined

const COMPILED_APP_VERSION =
  typeof __ATLAS_APP_VERSION__ === 'string' && __ATLAS_APP_VERSION__.length > 0
    ? __ATLAS_APP_VERSION__
    : '1.0.1'

const store = createDesktopDataStore()
const bridge = createDesktopPlatformBridge('AtlasSeal Desktop', COMPILED_APP_VERSION)

// Hydrate host deviceName & live Electron appVersion asynchronously so first paint never
// blocks behind an IPC roundtrip during cold boot.
void window.atlasDesktopApi
  ?.getSystemInfo()
  .then((info) => {
    if (info?.deviceName) bridge.deviceName = info.deviceName
    if (info?.appVersion) bridge.appVersion = info.appVersion
  })
  .catch(() => undefined)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AtlasSealApp store={store} bridge={bridge} />
  </StrictMode>
)
