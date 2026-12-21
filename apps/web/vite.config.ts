import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const UI_SRC_ROOT = fileURLToPath(new URL('../../packages/ui/src', import.meta.url))
const ROOT_PKG_VERSION: string = (
  JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8')) as {
    version?: string
  }
).version ?? '1.0.1'

/**
 * Routes bare `@atlas-seal/ui` imports directly to the eager shell & bridge exports
 * so barrel re-exports in `packages/ui/src/index.ts` do not pull `React.lazy()` tabs
 * back into the initial entry chunk.
 */
function leanUiEntryPlugin(): Plugin {
  const virtualId = '\0atlas-seal-ui-lean-entry'
  const appPath = resolve(UI_SRC_ROOT, 'AtlasSealApp.tsx').replace(/\\/g, '/')
  const bridgePath = resolve(UI_SRC_ROOT, 'platform/PlatformBridge.ts').replace(/\\/g, '/')
  return {
    name: 'atlas-seal-lean-ui-entry',
    enforce: 'pre',
    resolveId(id) {
      return id === '@atlas-seal/ui' ? virtualId : null
    },
    load(id) {
      if (id !== virtualId) return null
      return [
        `export { AtlasSealApp } from ${JSON.stringify(appPath)}`,
        `export { createWebPlatformBridge, defaultResolveAssetUrl, toArrayBufferBytes } from ${JSON.stringify(bridgePath)}`
      ].join('\n')
    }
  }
}

export default defineConfig({
  base: './',
  define: {
    __ATLAS_APP_VERSION__: JSON.stringify(ROOT_PKG_VERSION)
  },
  plugins: [leanUiEntryPlugin(), react(), tailwindcss()],
  build: {
    target: 'es2022',
    minify: 'oxc',
    sourcemap: false,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-react',
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30
            },
            {
              name: 'vendor-geo',
              test: /[\\/]node_modules[\\/](world-atlas|topojson-client)[\\/]/,
              priority: 20
            },
            {
              name: 'vendor-capacitor',
              test: /[\\/]node_modules[\\/]@capacitor[\\/]/,
              priority: 15
            },
            {
              name: 'vendor-icons',
              test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
              priority: 10
            }
          ]
        }
      }
    }
  }
})
