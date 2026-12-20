# 星篆 · AtlasSeal `v1.0.0` — Full L3 Acceptance & Security Audit Receipt

- **Release**: `v1.0.0` (`production`, `versionCode: 10000`, `versionName: "1.0.0"`)
- **Binary-Build Commit**: `b64bec17f6f90681bc503bfbf47b7cd8ec976797`
- **Product IDs**: Android `app.atlasseal.travel` · Windows `app.atlasseal.desktop`
- **Android Release Cert SHA-256**: `563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a` (RSA-4096, v1=false, v2=true, v3=true)
- **Windows Signing**: `Unsigned (local/dev)` · **Electron Fuses**: `5/5 locked`

## 1. Automated Verification Matrix (All Gates PASS)

| Gate | Command / Scope | Result | Evidence |
| :--- | :--- | :---: | :--- |
| Typecheck | `npm run typecheck` | **PASS** | 6 workspaces, 0 TypeScript errors |
| Unit Tests | `npm test` | **PASS** | `8/8` test files, **`67/67` Vitest PASS** (incl. `KR`/`EU` visa-free rules, Visa attachment AES-256-GCM & magic-byte validation, `.sealpack` anti-ZIP-bomb, Track partial/clear-all, Blind Box global/country scope) |
| Web E2E & WCAG 2.1 AA | `npm run test:e2e:web` | **PASS** | **`7/7` Playwright PASS**, 0 serious/critical axe-core violations (`1440×900` & `390×844`, Nocturne/Parchment, `zh-CN`/`en-US`, gzipped offline MRZ OCR, `8362517` canary, `.sealpack` overwrite + rollback, borderless click-to-edit Passport, Visa PDF source archival, Track Manager, Blind Box country/global scope) |
| Desktop Electron E2E | `npm run test:e2e:desktop` | **PASS** | **`7/7` PASS** (hardened `LanSyncServer`, SQLite WAL + PDF/encrypted Visa attachments + corrupted DB recovery, `.wasm.js.gz` main-process offline OCR under `connect-src 'none'`, `prune-locales.cjs` verification) |
| Fused Desktop Step 0 | `npm run smoke:desktop:packaged` | **PASS** | `version: "1.0.0"`, `isPackaged: true`, `nodeSqliteAvailable/walOk/vacuumIntoOk/integrityOk/storeOk: true`, `asarEntriesVerified: 7`, **5/5 Fuses locked** |
| Live Fused `.exe` GUI | Background `cua-driver` visual check on pruned fused `AtlasSeal.exe` | **PASS** | Clean cold launch (`1568×993`), 3D Nocturnal Globe, Track Manager, zero GPU/render artifacts after pruning unused WebGPU/Vulkan shader DLLs, `0` orphans |
| Android Build & JVM | `gradlew lintDebug testDebugUnitTest assembleDebug assembleRelease` | **PASS** | **`7/7` JVM unit tests PASS**, `lintDebug` + `lintVitalRelease` clean, R8 + `shrinkResources` active, both `.gz` OCR assets preserved verbatim |
| Android 16 KB & Icons | `check-apk-16kb.py`, `verify-icons.mjs --desktop --android --require-monochrome` | **PASS** | `0` native `.so` libs, ZIP aligned, desktop + Android adaptive/monochrome icons verified |
| Live Android AVD | Pixel 6 API 35 AVD (`app-release.apk`) | **PASS** | Cold Start 1: **`541 ms`**, Clean Cold Relaunch: **`290 ms`**, `TOTAL PSS: 65.7 MB` (`73.0 MB` post-all-flows), Demo/Borderless Passport/Visa/Must-Visit/Blind Box/Parchment & Nocturne system bars verified, **0 FATAL / 0 WebView errors**, `0` stray emulators |
| Performance Budgets | `check-perf-budgets.mjs --all`, `--self-test`, `perf-benchmark.mjs --self-test` | **PASS** | **`20/20` size/integrity budgets PASS** (`6/6` negative checks rejected) |
| Security & Clean-Room | `verify:guards`, `guard-sensitive-files.mjs --all-files`, `verify-release-identity.mjs` | **PASS** | `0` sensitive-file hits, `0` clean-room hits, `verify-release-identity.mjs` `3/3` artifacts PASS |

## 2. Final Performance & Size Inventory (`v1.0.0`)

| Target | Metric | Value | Budget |
| :--- | :--- | ---: | :--- |
| Web | Initial Entry JS (`index-*.js`) | **`124.2 KiB`** | `<= 350.0 KiB` |
| Web | Initial CSS (`index-*.css`) | **`28.6 KiB`** | `<= 40.0 KiB` |
| Desktop Out | Renderer Entry JS / Main / Preload | **`105.0 KiB` / `131.8 KiB` / `1.8 KiB`** | `<= 350 / 300 / 16 KiB` |
| Web / Desktop / APK | Bundled Offline OCR (3 files w/ `.wasm.js.gz`) | **`3.38 MiB`** (`3,549,150 B`) | `<= 3.50 MiB` |
| Web / Desktop / APK | Must-Visit Scenic Photos (200 × 640px WebP) | **`11.11 MiB`** (`11,653,930 B`) | 200/200 `RIFF....WEBP` |
| Desktop Packaged | `app.asar` | **`16.83 MiB`** (`17,651,462 B`) | `<= 17.50 MiB` |
| Desktop Packaged | `AtlasSeal-Setup-1.0.0.exe` | **`115.50 MiB`** (`121,106,936 B`) | `<= 118.00 MiB` |
| Desktop Packaged | `AtlasSeal-1.0.0-portable.exe` | **`106.23 MiB`** (`111,387,312 B`) | `<= 109.00 MiB` |
| Android Release | `AtlasSeal-1.0.0-release.apk` (`10000` / `1.0.0`) | **`16.58 MiB`** (`17,384,606 B`) | `<= 19.50 MiB` |
| Android Release | `classes.dex` (Single R8 DEX) | **`1.33 MiB` raw / `621.9 KiB` comp** | `<= 4.00 MiB` raw |
| Live Fused Desktop | Cold Window Launch / Private RAM (3-run med) | **`419 ms`** (`334 ms` best) / **`187.47 MiB`** | `0` orphans |
| Live Web Chromium | DCL / FCP / Globe Visible / JS Heap (3-run med) | **`29.3 ms` / `118 ms` / `133.1 ms` / `8.26 MiB`** | Must-Visit 200 **`9.27 MiB`** |
| Live Android AVD | Cold Start 1 / Relaunch / `TOTAL PSS` | **`541 ms` / `290 ms` / `65.7 MB`** | `0` logcat errors |

## 3. Pre-Public Security & Hygiene Convergence

- Independent pre-public audit verified **0 CRITICAL / 0 HIGH / 0 MEDIUM / 0 LOW** open findings across source code, workflows, `README.md`, `README_en.md`, 12 `docs/screenshots/{zh,en}/*.png` (pure `[IHDR, IDAT, IEND]`, 0 EXIF/text metadata), `app.asar`, fused `AtlasSeal.exe`, `app-release.apk`, and the clean `v1.0.0` Git history.
