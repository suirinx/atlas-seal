# 星篆 · AtlasSeal `v1.0.0` — Full L3 Acceptance & Security Audit Receipt

- **Release**: `v1.0.0` (`production`, `versionCode: 10000`, `versionName: "1.0.0"`)
- **Binary-Build Commit**: `dbfbe3ea4b96390fb3620c95a94c8e21d546d771`
- **macOS `macos-latest` CI Run**: https://github.com/suirinx/atlas-seal/actions/runs/50671760127
- **Product IDs**: Android `app.atlasseal.travel` · Windows & macOS `app.atlasseal.desktop`
- **Android Release Cert SHA-256**: `563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a` (RSA-4096, v1=false, v2=true, v3=true)
- **Windows Signing**: `Unsigned (local/dev)` · **macOS Signing**: `Ad-Hoc + Hardened Runtime Entitlements` · **Electron Fuses**: `5/5 locked` (Windows + macOS `arm64` + macOS `x64`)

## 1. Automated & Live Verification Matrix (All Gates PASS)

| Gate | Command / Scope | Result | Evidence |
| :--- | :--- | :---: | :--- |
| Typecheck | `npm run typecheck` | **PASS** | 6 workspaces, 0 TypeScript errors |
| Unit Tests | `npm test` | **PASS** | `8/8` test files, **`68/68` Vitest PASS** (incl. `'macos'` `.sealpack` round-trip, `KR`/`EU` visa-free rules, Visa attachment AES-256-GCM & magic-byte validation, `.sealpack` anti-ZIP-bomb, Track partial/clear-all, Blind Box global/country scope) |
| Web E2E & WCAG 2.1 AA | `npm run test:e2e:web` | **PASS** | **`7/7` Playwright PASS**, 0 serious/critical axe-core violations |
| Windows Desktop E2E & Step 0 | `npm run test:e2e:desktop`, `npm run smoke:desktop:packaged` | **PASS** | **`7/7` PASS**; Step 0 probe PASS (`version: "1.0.0"`, `asarEntriesVerified: 7`, **5/5 Fuses locked**); live `cua-driver` GUI check PASS (`0` orphans) |
| macOS CI (`macos-latest`, `arm64` + `x64`) | `.github/workflows/build-macos.yml` (`50671760127`) | **PASS** | `dist:mac` (`arm64` + `x64`), `.lproj` pruned (`en.lproj` + `zh_CN.lproj`), strict `codesign --verify --deep --strict` + Hardened Runtime entitlements + **5/5 Fuses locked** on BOTH `arm64` & `x64`, native `arm64` **Step 0 probe PASS**, **Playwright Desktop E2E PASS**, `ULMO` DMG `hdiutil verify` + readonly mount check PASS, 3-run cold boot median **`454.4 ms`** (`422.2 ms` best), **`0` orphans** |
| Android Build, 16 KB & Live AVD | `gradlew lintDebug testDebugUnitTest assembleDebug assembleRelease`, Pixel 6 API 35 AVD | **PASS** | **`7/7` JVM tests PASS**, R8 + `shrinkResources`, `check-apk-16kb.py` PASS, `apksigner` v2+v3 RSA-4096 PASS; Pixel 6 AVD Cold 1 **`541 ms`**, Relaunch **`290 ms`**, `TOTAL PSS 65.7 MB`, **0 logcat errors** |
| Performance Budgets & Guards | `check-perf-budgets.mjs --all`, `--macos`, `verify:guards`, `verify-release-identity.mjs` | **PASS** | **`20/20` local budgets PASS** + macOS budgets PASS; `0` sensitive-file / clean-room / icon (Windows + ICNS + Android) violations; `verify-release-identity.mjs` **`5/5` artifacts PASS** |

## 2. Final Cross-Platform Performance & Size Inventory (`v1.0.0`)

| Target | Metric | Value | Budget |
| :--- | :--- | ---: | :--- |
| Web | Initial Entry JS / CSS | **`124.3 KiB` / `28.6 KiB`** | `<= 350 / 40 KiB` |
| Desktop Out | Renderer Entry / Main / Preload | **`105.0 KiB` / `133.0 KiB` / `1.8 KiB`** | `<= 350 / 300 / 16 KiB` |
| Bundled Assets | Offline OCR (3 files `.wasm.js.gz`) / 200 Scenic WebPs | **`3.38 MiB` / `11.11 MiB`** | `<= 3.50 MiB` / 200 valid WebPs |
| Windows Packaged | `app.asar` / Setup `.exe` / Portable `.exe` | **`16.84 MiB` / `115.50 MiB` / `106.23 MiB`** | `<= 17.5 / 118 / 109 MiB` |
| macOS Packaged (`ULMO`) | `app.asar` / `arm64.dmg` / `x64.dmg` | **`16.83 MiB` / `104.21 MiB` / `115.36 MiB`** | `<= 17.5 / 118 / 122 MiB` |
| Android Release (R8) | `app-release.apk` / `classes.dex` | **`16.58 MiB` / `1.33 MiB` raw (`621.9 KiB` comp)** | `<= 19.5 MiB` / `<= 4.0 MiB` |
| Live Cold Launch | Windows EXE / macOS Apple Silicon / Android AVD | **`334–419 ms` / `422–454 ms` / `290–541 ms`** | `0` orphan processes |

## 3. Published Artifacts (`v1.0.0`)

| Artifact | Platform | Bytes | SHA-256 |
| :--- | :--- | ---: | :--- |
| `AtlasSeal-Setup-1.0.0.exe` | Windows x64 | `121,107,079` | `1d3bbe37af52badb505f0cdff27e30933af8e1de737d13beb5ec80681d369dcf` |
| `AtlasSeal-1.0.0-portable.exe` | Windows x64 | `111,387,949` | `fc6b3f6210be7b70e4b8383900a78f0720211a98584bd48aff4848d96bbd38a6` |
| `AtlasSeal-1.0.0-arm64.dmg` | macOS Apple Silicon | `109,269,488` | `ce8b02b70143903c06ace95f206e46a423eacfc3e6ee5583041fbaa9c0286590` |
| `AtlasSeal-1.0.0-x64.dmg` | macOS Intel | `120,961,072` | `a5fa71fa633136100b04637ebe4ef9ebeb89b2c9b391aaf3c5cc9e407eeda4b5` |
| `AtlasSeal-1.0.0-release.apk` | Android | `17,384,658` | `b01a04c2e9ddaf356ab1e554cb7db8bc81f2e866beb1092731d94f25fc13d751` |
