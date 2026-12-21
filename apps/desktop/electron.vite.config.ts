import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const UI_SRC_ROOT = fileURLToPath(new URL('../../packages/ui/src', import.meta.url))
const DESKTOP_PKG_VERSION: string = (
  JSON.parse(readFileSync(fileURLToPath(new URL('./package.json', import.meta.url)), 'utf8')) as {
    version?: string
  }
).version ?? '1.0.1'

/**
 * Routes bare `@atlas-seal/ui` imports directly to the eager shell & bridge exports
 * so barrel re-exports in `packages/ui/src/index.ts` do not pull `React.lazy()` tabs
 * back into the initial renderer chunk.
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
  main: {
    build: {
      // Bundle workspace TS packages + zod into out/main/index.js so hoisted npm workspaces
      // never fail resolution inside packaged app.asar; keep only electron & node:* external.
      externalizeDeps: false,
      minify: 'oxc',
      sourcemap: false,
      rolldownOptions: {
        external: ['electron', /^node:/]
      }
    }
  },
  preload: {
    build: {
      externalizeDeps: false,
      minify: 'oxc',
      sourcemap: false,
      rolldownOptions: {
        external: ['electron', /^node:/],
        output: {
          format: 'cjs',
          entryFileNames: '[name].js'
        }
      }
    }
  },
  renderer: {
    base: './',
    publicDir: resolve('../web/public'),
    define: {
      __ATLAS_APP_VERSION__: JSON.stringify(DESKTOP_PKG_VERSION)
    },
    build: {
      target: 'es2022',
      minify: 'oxc',
      sourcemap: false,
      rolldownOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          error: resolve('src/renderer/error.html')
        },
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
                name: 'vendor-icons',
                test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
                priority: 10
              }
            ]
          }
        }
      }
    },
    plugins: [leanUiEntryPlugin(), react(), tailwindcss()]
  }
})
