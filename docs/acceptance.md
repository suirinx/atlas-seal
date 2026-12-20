# 星篆 · AtlasSeal — Acceptance Receipt (`v1.0.0`)

- **Latest Release**: `v1.0.0` (`production`, `versionCode: 10000`)
- **Binary-Build Commit**: `dbfbe3ea4b96390fb3620c95a94c8e21d546d771` (`v1.0.0^`)
- **macOS `macos-latest` CI Run**: https://github.com/suirinx/atlas-seal/actions/runs/50671760127
- **Product IDs**: Android `app.atlasseal.travel` · Windows & macOS `app.atlasseal.desktop`
- **Android Release Cert SHA-256**: `563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a`
- **Desktop Signing**: Windows `Unsigned (local/dev)` · macOS `Ad-Hoc + Hardened Runtime Entitlements`
- **Versioned Receipt Archive**: [v1.0.0 Full Acceptance Matrix](./releases/v1.0.0/acceptance.md) · [receipt.json](./releases/v1.0.0/receipt.json) · [SHA256SUMS.txt](./releases/v1.0.0/SHA256SUMS.txt) · [RELEASE_NOTES.md](./releases/v1.0.0/RELEASE_NOTES.md)

## L3 Verification Summary (All Gates PASS)

| Pillar | Status | Key Evidence |
| :--- | :---: | :--- |
| **Typecheck & Unit Tests** | **PASS** | `npm run typecheck` (6 workspaces, 0 errors); `npm test` (`8/8` files, **`68/68` Vitest PASS** incl. macOS `.sealpack`). |
| **Web E2E & WCAG 2.1 AA** | **PASS** | `npm run test:e2e:web` (**`7/7` Playwright PASS**, 0 axe-core issues). |
| **Windows Fused `.exe` & Live GUI** | **PASS** | **5/5 Electron Fuses locked**, LZMA2 max + unused locale/shader DLL prune (`app.asar` **`16.84 MiB`**, Setup **`115.50 MiB`**, Portable **`106.23 MiB`**); `7/7` Desktop E2E + Step 0 probe + live `cua-driver` GUI check PASS (`0` orphans). |
| **macOS `arm64` + `x64` `.dmg` (`macos-latest` CI)** | **PASS** | Run `50671760127`: `.lproj` pruned (`en`/`zh_CN`), strict `codesign --verify --deep --strict` + Hardened Runtime + **5/5 Fuses locked** (`arm64` & `x64`), native Step 0 probe + Playwright Desktop E2E PASS, `ULMO` LZMA DMG verified & mounted (`arm64.dmg` **`104.21 MiB`**, `x64.dmg` **`115.36 MiB`**), cold boot median **`454.4 ms`**, `0` orphans. |
| **Android Release APK & Live AVD** | **PASS** | `lintDebug` clean, **`7/7` JVM tests PASS**, R8 + `shrinkResources` (`app-release.apk` **`16.58 MiB`**, `classes.dex` **`1.33 MiB`**), `check-apk-16kb.py` PASS, `apksigner` v2+v3 RSA-4096 PASS; **Pixel 6 API 35 AVD** Cold 1 **`541 ms`**, Relaunch **`290 ms`**, `TOTAL PSS 65.7 MB`, 0 logcat errors. |
| **Security & Pre-Public Audit** | **PASS** | Independent audit closed with **`0` CRITICAL / `0` HIGH / `0` MEDIUM / `0` LOW**; `guard-sensitive-files.mjs --all-files`, `check-clean-room.mjs`, `verify-icons.mjs` (Win+ICNS+Android), and `verify-release-identity.mjs` (`5/5` artifacts) all exit `0`. |

## Published Artifacts (`v1.0.0`)

| Artifact | Bytes | SHA-256 |
| :--- | ---: | :--- |
| `AtlasSeal-Setup-1.0.0.exe` | `121,107,079` | `1d3bbe37af52badb505f0cdff27e30933af8e1de737d13beb5ec80681d369dcf` |
| `AtlasSeal-1.0.0-portable.exe` | `111,387,949` | `fc6b3f6210be7b70e4b8383900a78f0720211a98584bd48aff4848d96bbd38a6` |
| `AtlasSeal-1.0.0-arm64.dmg` | `109,269,488` | `ce8b02b70143903c06ace95f206e46a423eacfc3e6ee5583041fbaa9c0286590` |
| `AtlasSeal-1.0.0-x64.dmg` | `120,961,072` | `a5fa71fa633136100b04637ebe4ef9ebeb89b2c9b391aaf3c5cc9e407eeda4b5` |
| `AtlasSeal-1.0.0-release.apk` | `17,384,658` | `b01a04c2e9ddaf356ab1e554cb7db8bc81f2e866beb1092731d94f25fc13d751` |
