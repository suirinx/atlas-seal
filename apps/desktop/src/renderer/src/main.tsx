import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AtlasSealApp } from '@atlas-seal/ui'
import { createDesktopDataStore, createDesktopPlatformBridge } from './desktopPlatform'
import './styles.css'

async function mountDesktopApp(): Promise<void> {
  let deviceName = 'AtlasSeal Desktop'
  try {
    const info = await window.atlasDesktopApi?.getSystemInfo()
    if (info?.deviceName) deviceName = info.deviceName
  } catch {
    // Fallback to default display name if system info is unavailable
  }

  const store = createDesktopDataStore()
  const bridge = createDesktopPlatformBridge(deviceName)

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AtlasSealApp store={store} bridge={bridge} />
    </StrictMode>
  )
}

void mountDesktopApp()
