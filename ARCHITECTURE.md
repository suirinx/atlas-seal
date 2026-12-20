# 星篆 · AtlasSeal (`atlas-seal`) — Architecture Index

> **Reading Discipline (Token Budget Guardrail)**:
> 1. Search `docs/module-map.md` (or `docs/module-map.json`) first to locate exact files and targeted test commands.
> 2. Read only the relevant section below for your task instead of scanning unrelated directories.

## Section Index
- **§1 System Overview & Boundaries** — monorepo layout, runtime targets, and platform boundaries.
- **§2 Core Domain & State Model** — `AtlasSealSnapshot` v1, pure engines, persistence adapters, and media/rollback storage.
- **§3 Security, Privacy & Recovery Guarantees** — Electron hardening, Wrapped-DEK Visa Vault, `8362517` privacy canary, corrupted-storage state machine, and RFC1918 LAN sync.
- **§4 Build, Test & Release Pipeline** — L1–L3 verification commands and packaging gates.

---

## §1 System Overview & Boundaries
- **Product**: `星篆 · AtlasSeal` (`atlas-seal`)
- **Architecture**: `shared-ts-app` (npm workspaces sharing `packages/{core,storage,sync,ui}` across `apps/{web,desktop,mobile}`).
- **Identifiers**:
  - Windows Desktop AppID: `app.atlasseal.desktop` (executable `AtlasSeal.exe`)
  - Android Package ID: `app.atlasseal.travel` (`.debug`, `.lab`, and release channels)
  - Exchange formats: `.sealpack` (full/lite sync archive), `.pfcard` (desensitized Parallel Footprint card)
- **Bundled Offline Assets (`apps/web/public/`, mirrored into `apps/desktop/out/renderer/` and Android APK)**:
  - `assets/must-visit/*.webp` (200 photos) + `assets/must-visit/attribution.json`
  - `ocr/worker.min.js`, `ocr/tesseract-core-lstm.wasm.js.gz`, `ocr/eng.traineddata.gz` (gzipped single-core offline ICAO 9303 MRZ OCR; `world-atlas/countries-110m.json` is statically bundled in `vendor-geo`)

## §2 Core Domain & State Model
- **Single Source of Truth**: `AtlasSealSnapshot` (`schemaVersion: 1`, `appId: "app.atlasseal"`) validated by `isValidAtlasSealSnapshot()` in `packages/core/src/schema.ts`.
- **Pure Domain Engines (`packages/core/src/engines/`)**:
  - `passportEngine.ts` — entry/exit stamps, 34 Chinese province seals, 150+ city trajectory stamps, extreme points, 14 combo sets.
  - `visaEngine.ts` — Schengen 90/180 rolling window, ICAO 9303 MRZ Mod-10 & OCR confusion correction, visa/passport expiry alerts.
  - `parallelEngine.ts` — 20 km daily / 1 km hourly grid aggregation with hard 2.0 km privacy-zone exclusion and friend comparison.
  - `mustVisitEngine.ts` — radius auto-lighting, manual check-ins, wishlist, nearest next stop, completion tiers.
  - `intakeEngine.ts` — zero-dependency JPEG EXIF GPS/date extraction (metadata only), GPX/CSV parsing with drift filter, automatic trip discovery (`> 80 km`).
  - `blindBoxEngine.ts` — holiday-aware unvisited destination draws (max 3/day) and arrival verification.
  - `statsEngine.ts` — World/China exploration percentages, Earth laps, 24h light ring, virtual routes, 23 milestone medals.
- **Persistence (`packages/storage/` & `apps/desktop/src/main/sqliteStore.ts`)**:
  - Unified `AtlasSealDataStore` contract with optimistic revision checking (`expectedRevision`), media blob CRUD, and `pre-import` rollback slots.
  - **Windows Desktop**: `node:sqlite` (`WAL` + `synchronous = FULL`) at `<userData>/data/atlas-seal.db`, atomic media files under `<userData>/media/`, and up to 3 rollback slots under `<userData>/backups/pre-import/`.
  - **Web / Android**: Single-transaction atomic IndexedDB (`atlas_seal_db` with `snapshots`, `media_blobs`, `rollback_snapshots`).
  - **Bounded Media**: User-attached gallery photos are compressed client-side (`<= 1600px`, WebP/JPEG); EXIF batch scans never copy original photos.
- **UI Bridge (`packages/ui/src/platform/PlatformBridge.ts`)**:
  - Abstracts file save/open dialogs, bundled asset reading, haptics, on-demand GPS session recording (`ActiveSessionLocation` on Android), and LAN sync (`LanSyncServer` IPC on Windows, native `LanTransfer` plugin on Android).

## §3 Security, Privacy & Recovery Guarantees
- **Electron Hardening (`apps/desktop/src/main/index.ts`, `scripts/prune-locales.cjs`)**:
  - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, `allowRunningInsecureContent: false`, `navigateOnDragDrop: false`.
  - All IPC handlers are Zod-validated with `assertTrustedSender()` (`senderFrame.parent === null` and trusted `file:` / local dev origin) and registered **before** loading the renderer (`deferLoad`).
  - Packaged CSP enforces `connect-src 'none'` (`script-src 'self' 'wasm-unsafe-eval'; img-src 'self' data: blob:; worker-src 'self' blob:`). Local bundled assets that would otherwise require `fetch()` are read via path-sanitized `atlas:asset:read` IPC.
  - Windows 2D WARP software rendering enabled by default (`app.disableHardwareAcceleration()` unless `APP_ENABLE_GPU=1`).
  - `afterPack` prunes unused locale `.pak` files (keeping `zh-CN`, `en-US`) plus unused WebGPU/Vulkan shader DLLs (`dxcompiler.dll`, `vk_swiftshader.dll`, `vulkan-1.dll`) and locks 5/5 `@electron/fuses` (`RunAsNode=false`, `EnableCookieEncryption=true`, `EnableNodeOptionsEnvironmentVariable=false`, `EnableNodeCliInspectArguments=false`, `OnlyLoadAppFromAsar=true`).
- **Corrupted Storage Read-Only Recovery**:
  - Full `StorageHealth` state machine (`not_found_clean`, `healthy`, `truncated_zero_bytes`, `orphaned_wal_shm`, `corrupted_readonly`, `file_locked`, `permission_denied`, `disk_full`, `schema_too_new`).
  - Corrupted SQLite databases and sidecars are copied to `<userData>/backups/corrupted/` without modifying original bytes; writes stay blocked unless explicitly confirmed.
- **Visa Vault Wrapped-DEK Encryption (`packages/storage/src/visaVaultCrypto.ts`)**:
  - Sensitive visa fields are encrypted under a random 256-bit DEK (`AES-256-GCM`); the DEK is wrapped twice via `PBKDF2-SHA256` (210,000 iterations) with the user PIN and a one-time 24-character recovery key.
- **Global Privacy Mode (`8362517` Canary)**:
  - `redactSnapshotForDisplay()` and `maskSensitiveText()` scrub identifying fields across all views, modals, `<input>` elements, and PNG/GPX exports. Unencrypted `.sealpack` exports are blocked while Privacy Mode is active.
- **Ephemeral LAN Sync (`apps/desktop/src/main/lanSyncServer.ts`, `packages/sync/src/lanProtocol.ts`)**:
  - Started strictly on demand, binds an ephemeral port, authenticates via constant-time 256-bit single-use token, accepts only RFC1918/loopback peers, caps packages at 150 MB, and shuts down immediately on transfer completion, window close, or 5-minute idle timeout.
- **Android Hardening (`apps/mobile/`)**:
  - `android:allowBackup="false"`, `compileSdk 36` / `targetSdk 36`, 3-channel application IDs (`.debug`, `.lab`, production), on-demand `LocationForegroundService` (stops immediately on pause/stop), native `LanTransfer` enforcing RFC1918 IPv4 literals, and 16 KB ELF+ZIP alignment verification.

## §4 Build, Test & Release Pipeline
- **L1 Targeted**: `npm run typecheck` + targeted Vitest suite from `docs/module-map.md`.
- **L2 Feature**: `npm test`, `npm run build:web`, `npm run build:desktop`, `npm run test:e2e:web`, `npm run test:e2e:desktop`.
- **L3 Release**: `npm run pack:desktop:dir`, `npm run smoke:desktop:packaged`, `npm run dist:win`, Android `lintDebug testDebugUnitTest assembleDebug assembleRelease`, `scripts/check-apk-16kb.py`, `scripts/verify-icons.mjs`, `scripts/guard-sensitive-files.mjs --all-files`.
