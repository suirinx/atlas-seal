# AtlasSeal — Capacitor 8 Mobile Shell (`apps/mobile`)

Wraps the shared `apps/web/dist` React + TypeScript bundle into native Android (`compileSdk 36`) and iOS (`SwiftPM` on `macos-latest` CI) shells using your existing Node 22+ + JDK 21 + Android SDK toolchain (**zero Rust/Flutter installs**).

## Quick Start (Android on Windows Host)

```powershell
# 1. Build shared web bundle from monorepo root
npm run build:web

# 2. Generate Android project once (creates apps/mobile/android/)
npm --workspace apps/mobile run cap:add:android

# 3. Sync built web assets + plugins into Android shell
npm --workspace apps/mobile run cap:sync:android

# 4. Build & verify Android APK + 16 KB alignment
cd apps\mobile\android
.\gradlew.bat lintDebug testDebugUnitTest assembleDebug --max-workers=2
python ..\..\..\scripts\check-apk-16kb.py --allow-no-so app\build\outputs\apk\debug\app-debug.apk
```

## Notes & Redlines
- **Edge-to-Edge**: Capacitor 8 configures native `SystemBars` (`insetsHandling: 'css'`). Keep `viewport-fit=cover` in `apps/web/index.html`.
- **Tailwind CSS v4 WebView Floor**: Requires Android System WebView `>= 111`.
- **Native SQLite Plugins**: If adding `@capacitor-community/sqlite` or SQLCipher, run `python scripts/check-apk-16kb.py` on every APK/AAB to verify 16 KB ELF64 `PT_LOAD` and uncompressed ZIP offset alignment.
- **iOS Boundary**: NEVER run `xcodebuild`/`pod install` locally on Windows — use GitHub Actions `macos-latest` CI (`docs/platform-guides/apple-ci.md`).
