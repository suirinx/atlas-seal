import type { CapacitorConfig } from '@capacitor/cli'

/**
 * Capacitor 8 mobile shell wrapping the shared `apps/web/dist` bundle.
 * - Android: true edge-to-edge behind transparent status/navigation bars is managed
 *   by `MainActivity` + `SystemAppearancePlugin` (injecting exact `--safe-top`/`--safe-bottom`
 *   insets across all WebView versions without DecorView letterboxing), so built-in
 *   `SystemBars` insets handling is disabled while keeping default dark-theme bar icons.
 * - iOS: uses Swift Package Manager (SwiftPM) by default; compile on `macos-latest` CI.
 * - Tailwind CSS v4 requires Android System WebView >= 111.
 * - Any added native SQLite/encryption plugin `.so` MUST pass `scripts/check-apk-16kb.py`.
 */
const config: CapacitorConfig = {
  appId: 'app.atlasseal.travel',
  appName: 'AtlasSeal',
  webDir: '../web/dist',
  server: {
    androidScheme: 'https'
  },
  plugins: {
    SystemBars: {
      insetsHandling: 'disable',
      style: 'DARK'
    }
  }
}

export default config
