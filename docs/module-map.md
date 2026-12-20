# 星篆 · AtlasSeal (`atlas-seal`) — Module Map

> Search this table (or `docs/module-map.json`) first before reading source files or running L1 targeted tests.

| Module | Path | Key Entrypoints | Targeted Test Command |
| :--- | :--- | :--- | :--- |
| Core Types, Schema & Datasets | `packages/core/src/` | `types.ts`, `schema.ts`, `i18n.ts`, `data/*`, `demoData.ts` | `npx vitest run packages/core/src/__tests__/catalogsAndI18n.test.ts` |
| Passport, Must-Visit & Blind Box Engines | `packages/core/src/engines/` | `passportEngine.ts`, `mustVisitEngine.ts`, `blindBoxEngine.ts` | `npx vitest run packages/core/src/__tests__/passportMustVisitBlindBox.test.ts` |
| Visa & Schengen MRZ Engine | `packages/core/src/engines/` | `visaEngine.ts` | `npx vitest run packages/core/src/__tests__/visaEngine.test.ts` |
| Parallel Footprints Privacy Engine | `packages/core/src/engines/` | `parallelEngine.ts` | `npx vitest run packages/core/src/__tests__/parallelEngine.test.ts` |
| Intake, Stats & Privacy Canary | `packages/core/src/` | `engines/intakeEngine.ts`, `engines/statsEngine.ts`, `privacy.ts` | `npx vitest run packages/core/src/__tests__/intakeStatsPrivacyDemo.test.ts` |
| Wrapped-DEK Crypto & Storage Adapters | `packages/storage/src/` | `visaVaultCrypto.ts`, `indexedDbStore.ts`, `memoryStore.ts`, `mediaCompression.ts` | `npx vitest run packages/storage/src/storage.test.ts` |
| Sealpack, PfCard QR & LAN Protocol | `packages/sync/src/` | `sealpack.ts`, `sealpackCrypto.ts`, `pfcardCodec.ts`, `lanProtocol.ts` | `npx vitest run packages/sync/src/sync.test.ts` |
| Shared UI Shell, Globe, Must-Visit, Intake & Settings | `packages/ui/src/` | `AtlasSealApp.tsx`, `context/AtlasContext.tsx`, `platform/PlatformBridge.ts`, `features/{globe,mustVisit,intake,settings}/` | `npm run typecheck && npm run build:web` |
| Passport & Visa Wallet UI | `packages/ui/src/features/` | `passport/index.ts`, `visa/index.ts` | `npm run typecheck && npm run test:e2e:web` |
| Parallel, Trips, Blind Box, Stats & Sync UI | `packages/ui/src/features/` | `parallel/index.ts`, `trips/index.ts`, `blindbox/index.ts`, `stats/index.ts`, `sync/index.ts` | `npm run typecheck && npm run test:e2e:web` |
| Web & Capacitor Entry + E2E Suite | `apps/web/` | `index.html`, `src/main.tsx`, `e2e/smoke.spec.ts` | `npm run build:web && npm run test:e2e:web` |
| Windows Electron Shell (SQLite, LAN, IPC, Fuses) | `apps/desktop/` | `src/main/index.ts`, `src/main/sqliteStore.ts`, `src/main/lanSyncServer.ts`, `src/preload/index.ts`, `src/renderer/src/main.tsx` | `npm run build:desktop && npm run test:e2e:desktop` |
| Packaged Desktop Step 0 & Installers | `apps/desktop/` | `electron-builder.yml`, `scripts/prune-locales.cjs`, `scripts/run-step0-probe.cjs` | `npm run pack:desktop:dir && npm run smoke:desktop:packaged` |
| Capacitor 8 Android Shell & Native Plugins | `apps/mobile/` | `capacitor.config.ts`, `android/app/build.gradle`, `ActiveSessionLocationPlugin`, `LanTransferPlugin` | `npm run sync:mobile` |
| Security, Icon & 16 KB Guards | `scripts/` | `guard-sensitive-files.mjs`, `verify-icons.mjs`, `check-apk-16kb.py` | `npm run verify:guards` |
