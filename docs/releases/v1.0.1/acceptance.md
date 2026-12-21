# AtlasSeal — Acceptance Receipt (`v1.0.1`)

- **Release Version**: `v1.0.1` (`production`, `versionCode: 10001`)
- **Binary-Build Commit**: `1e1c2799aa1dd992d9c9a1171783f1dbd390d07e`
- **Monorepo CI Run (4/4 Green)**: https://github.com/suirinx/atlas-seal/actions/runs/50722009235
- **Common Guard Run (Green)**: https://github.com/suirinx/atlas-seal/actions/runs/50722009215
- **macOS `macos-latest` CI Run (Green)**: https://github.com/suirinx/atlas-seal/actions/runs/50722009068
- **Product IDs**: Android `app.atlasseal.travel` · Windows & macOS `app.atlasseal.desktop`
- **Android Release Cert SHA-256**: `563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a`
- **Desktop Signing**: Windows `Unsigned (local/dev)` · macOS `Ad-Hoc + Hardened Runtime Entitlements`
- **Companion Files**: [RELEASE_NOTES.md](./RELEASE_NOTES.md) · [RELEASE_NOTES_zh.md](./RELEASE_NOTES_zh.md) · [receipt.json](./receipt.json) · [SHA256SUMS.txt](./SHA256SUMS.txt)

## L3 Verification Matrix (All Gates PASS)

| Pillar | Status | Key Evidence |
| :--- | :---: | :--- |
| **Typecheck & Unit Tests** | **PASS** | `npm run typecheck` (6 workspaces, 0 errors); `npm test` (`8/8` files, **`70/70` Vitest PASS** incl. SemVer/SHA256SUMS/SSRF allowlist tests). |
| **Web E2E & WCAG 2.1 AA** | **PASS** | `npm run test:e2e:web` (**`7/7` Playwright PASS**, 0 serious/critical axe-core violations, verifies 0 background network calls before manual Check click). |
| **Windows Fused `.exe` & Live GUI** | **PASS** | **5/5 Electron Fuses locked**, `connect-src 'none'` preserved, `app.asar` **`16.31 MiB`**, Setup **`114.91 MiB`**, Portable **`105.71 MiB`**; `8/8` Desktop E2E + Step 0 probe + live `cua-driver` manual update check against GitHub Releases PASS; median cold launch **`326 ms`**, private RAM **`175.22 MiB`**, `0` orphans. |
| **macOS `arm64` + `x64` `.dmg` (`macos-latest` CI)** | **PASS** | Run `50722009068`: `.lproj` pruned (`en`/`zh_CN`), strict `codesign --verify --deep --strict` + Hardened Runtime + **5/5 Fuses locked** (`arm64` & `x64`), native Step 0 probe + Playwright Desktop E2E PASS, `ULMO` LZMA DMG verified & mounted (`arm64.dmg` **`103.05 MiB`**, `x64.dmg` **`114.39 MiB`**), `app.asar` **`16.31 MiB`**, `0` orphans. |
| **Android Release APK & JVM Tests** | **PASS** | `lintDebug` (0 errors, `[IconXmlAndPng]` and `[ObsoleteSdkInt]` resolved), JVM unit tests PASS (incl. `UpdateHostGuardAndClientTest`), R8 + `shrinkResources` + `resourceConfigurations=["en","zh-rCN"]` + lossless WebP icons (`app-release.apk` **`16.22 MiB`**, `classes.dex` **`1.35 MiB`** raw), `check-apk-16kb.py` PASS, `apksigner` v2+v3 RSA-4096 PASS. |
| **3-Round Independent Security & Code Audit** | **PASS** | 3-round independent read-only audit converged to **`0` CRITICAL / `0` HIGH / `0` MEDIUM / `0` LOW**; `guard-sensitive-files.mjs --all-files` (770 files), `check-clean-room.mjs` (767 files), `verify-icons.mjs` (Win+ICNS+Android), and `verify-release-identity.mjs` (`5/5` artifacts) all exit `0`. |

## Verified Release Artifacts (`v1.0.1`)

| Artifact | Bytes | Size | SHA-256 |
| :--- | ---: | ---: | :--- |
| `AtlasSeal-Setup-1.0.1.exe` | `120,487,091` | `114.91 MiB` | `41d1dcd0c99eaf0f1e064149ae55f0660c2ba4db8804fdf8ae8c695be24f375f` |
| `AtlasSeal-1.0.1-portable.exe` | `110,848,926` | `105.71 MiB` | `6fa43dbfccebafab90af60512c71b841c463018915212eb2eaabfcb834090c69` |
| `AtlasSeal-1.0.1-arm64.dmg` | `108,056,969` | `103.05 MiB` | `afb90b657cea0d7145e29f550b2a60ccc1be50af8abcc5f3a754af18fa8ffff1` |
| `AtlasSeal-1.0.1-x64.dmg` | `119,944,450` | `114.39 MiB` | `ae52ef42b6ce79a3c0d51c0ef444a305c04c66c99281b2c936d277306b7c3031` |
| `AtlasSeal-1.0.1-release.apk` | `17,006,396` | `16.22 MiB` | `380d4b4ffc899f805d7429e236323beb9578f560489b1118738e29392e00809d` |
