# 星篆 · AtlasSeal — Acceptance Receipt (`v1.0.0`)

- **Latest Release**: `v1.0.0` (`production`, `versionCode: 10000`)
- **Binary-Build Commit**: `b64bec17f6f90681bc503bfbf47b7cd8ec976797` (`v1.0.0^`)
- **Product IDs**: Android `app.atlasseal.travel` · Windows `app.atlasseal.desktop`
- **Android Release Cert SHA-256**: `563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a`
- **Windows Signing**: `Unsigned (local/dev)`
- **Versioned Receipt Archive**: [v1.0.0 Full Acceptance Matrix](./releases/v1.0.0/acceptance.md) · [receipt.json](./releases/v1.0.0/receipt.json) · [SHA256SUMS.txt](./releases/v1.0.0/SHA256SUMS.txt) · [RELEASE_NOTES.md](./releases/v1.0.0/RELEASE_NOTES.md) · [RELEASE_NOTES_en.md](./releases/v1.0.0/RELEASE_NOTES_en.md)

## L3 Verification Summary (All Gates PASS)

| Pillar | Status | Key Evidence |
| :--- | :---: | :--- |
| **Typecheck & Unit Tests** | **PASS** | `npm run typecheck` (6 workspaces, 0 errors); `npm test` (`8/8` files, **`67/67` Vitest PASS**). |
| **Web E2E & WCAG 2.1 AA** | **PASS** | `npm run test:e2e:web` (**`7/7` Playwright PASS**, 0 axe-core issues, borderless click-to-edit Passport, `KR`/`EU` nationalities, Visa PDF source archival, Track Manager, Global/Country Blind Box, gzipped OCR, `8362517` canary, `.sealpack` Overwrite Diff + Rollback). |
| **Desktop Electron E2E** | **PASS** | `npm run test:e2e:desktop` (**`7/7` PASS** — hardened `LanSyncServer`, PDF/encrypted Visa attachments in SQLite WAL, `.wasm.js.gz` main-process offline OCR under `connect-src 'none'`, corrupted DB recovery). |
| **Fused Desktop `.exe` & Live GUI** | **PASS** | **5/5 Electron Fuses locked**, LZMA2 max + unused locale/shader DLL prune (`app.asar` **`16.83 MiB`**, Setup **`115.50 MiB`**, Portable **`106.23 MiB`**); Step 0 probe PASS; live `cua-driver` check PASS (`0` orphans). |
| **Android Release APK & Live AVD** | **PASS** | `lintDebug` clean, **`7/7` JVM tests PASS**, R8 + `shrinkResources` (`app-release.apk` **`16.58 MiB`**, `classes.dex` **`1.33 MiB`**), `check-apk-16kb.py` PASS, `apksigner` v2+v3 RSA-4096 PASS; **Pixel 6 API 35 AVD** Cold 1 **`541 ms`**, Relaunch **`290 ms`**, `TOTAL PSS 65.7 MB`, 0 logcat errors. |
| **Offline Media & Budgets** | **PASS** | **200/200 original 640px scenic WebPs** (`11.11 MiB`, 0% loss) + 3-file gzipped OCR (`3.38 MiB`); `check-perf-budgets.mjs --all` **`20/20` PASS**; `verify-icons.mjs` PASS. |
| **Security & Pre-Public Audit** | **PASS** | Independent pre-public audit closed with **`0` CRITICAL / `0` HIGH / `0` MEDIUM / `0` LOW**; `guard-sensitive-files.mjs --all-files`, `check-clean-room.mjs`, and `verify-release-identity.mjs` (`3/3` artifacts) all exit `0`. |

## Published Artifacts (`v1.0.0`)

| Artifact | Bytes | SHA-256 |
| :--- | ---: | :--- |
| `AtlasSeal-Setup-1.0.0.exe` | `121,106,936` | `f6e307e223983f49c1a5e1af8ed631a28c6bcc9c1192edef0d9b22adaa6fcc2d` |
| `AtlasSeal-1.0.0-portable.exe` | `111,387,312` | `21d7136272c7ee221ae25acec2d64535cebeeddc801954555c51aa700488768f` |
| `AtlasSeal-1.0.0-release.apk` | `17,384,606` | `8730891d23dffb12ff82f4e0aa7a5ee1ad11ab0255b0d700f853096993d6f229` |
