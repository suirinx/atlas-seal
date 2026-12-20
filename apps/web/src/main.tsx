import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { IndexedDbAtlasStore } from '@atlas-seal/storage'
import { AtlasSealApp } from '@atlas-seal/ui'
import { createCapacitorAwarePlatformBridge } from './platformBridge'
import './styles.css'

const store = new IndexedDbAtlasStore()
const bridge = createCapacitorAwarePlatformBridge()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AtlasSealApp store={store} bridge={bridge} />
  </StrictMode>
)
