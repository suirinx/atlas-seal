# 星篆 · AtlasSeal — Product Truth

## Product Identity
- **Name**: 星篆 · AtlasSeal (`atlas-seal`)
- **Tagline (zh-CN)**: 以星辰为经纬，以篆印封存每一次抵达
- **Tagline (en-US)**: Charted by stars, sealed by every arrival.
- **Platforms**: Windows Desktop (`.exe` via Electron 45) + Android Mobile (`.apk` via Capacitor 8) + Web preview
- **Languages**: Full bilingual parity — Simplified Chinese (`zh-CN`) and English (`en-US`), instant in-app switch
- **Icon**: Milky Way Cliff & Solitary Lantern Traveler (`assets-src/app-icon-master.jpg`) — evoking cosmic scale, human smallness, and the pull of an endless journey.

## Audience & Core Jobs
Personal travelers who want a private, offline-first, zero-server collector's archive across desktop and phone to:
1. Collect procedural **Passport & Stamps** (borderless 4-cover leather passports with direct click-to-edit bio page, localized country entry/exit stamps, China 34-province cinnabar seals + blind impressions, 150+ city track/landmark stamps, Four Corners + milestones, 14 themed combo stamp sets, 4 interactive stamping ceremonies, historical date backfill, custom commemorative stamps).
2. Manage a PIN-locked, Wrapped-DEK encrypted **Visa Wallet** (stacked tactile cards with tilt shimmer, non-counterfeit multi-country layouts, original Image/PDF e-Visa source archival encrypted with AES-256-GCM, offline ICAO 9303 MRZ OCR + paste + form, Schengen 90/180 rolling calculator, 90/30/7d & 6-month passport alerts, 10-nationality gilded Visa-Free world map including `KR` and unified `EU`).
3. Compare **Parallel Footprints** offline with friends via privacy-filtered `.pfcard` files, compressed text tokens, and face-to-face animated multi-part QR scanning (20km daily + 1km hourly grid, mandatory 2km Home/Work/School exclusion, Brushed Past / Same Day Same City / Same Place Different Time map).
4. Explore and illuminate **Must-Visit 100 + 100** (China 100 + World 100 + custom bucket list, 200 bundled CC0/CC-BY real scenic WebP photos with attribution, offline night-sky star map, 100-square illumination grid, auto-light + manual check-in + wishlist + nearest next stop).
5. Transfer and synchronize complete archives between Windows `.exe` and Android `.apk` via `.sealpack` (Full/Lite + optional AES-256-GCM password) and LAN Same-Wi-Fi QR direct transfer — ALWAYS gated by a side-by-side Overwrite Diff Confirmation Modal and automatic local `pre-import` rollback backup.
6. Enjoy supporting modules: 3D Nocturnal Globe & Footprints Overview with partial & one-click Track/Visit cleanup (with pre-clear rollback), Photo EXIF metadata scanner / GPX & CSV import / Manual check-in / Android on-demand single-trip GPS recorder, Trips & Postcards (with 1-year time capsule), Travel Blind Box (press-and-hold kraft parcel with Global or specific-country scope), Stats & Annual Story, and one-click Demo Traveler mode.

## Non-Negotiable Visual & Engineering Constraints
- Dual themes: **Nocturne Gold** (deep midnight indigo `#0B1020`, starlight gold `#E5B95C`, cinnabar `#C83E2B`, ivory `#F3EFE6`) and **Parchment Ledger** (archival warm paper `#F7F2E8`, ink slate `#1E2430`, antique bronze `#9A6D1F`, cinnabar `#B83322`), WCAG AA contrast `>= 4.5:1`.
- Zero system Emoji icons anywhere in UI chrome (`lucide-react` + bespoke SVG/Canvas only).
- Zero external brand/competitor names anywhere in code, UI, docs, commits, or release assets.
- Global Privacy Mode (`8362517` canary zero leaks across views, modals, inputs, PNG/GPX exports; forces encrypted `.sealpack` export).
- Corrupted SQLite & IndexedDB always lock read-only preserving raw bytes.
- Windows `.exe`: 5/5 Electron Fuses, `PACKAGED_CSP` (`connect-src 'none'`), Step 0 probe, NSIS + Portable `.exe`.
- Android `.apk`: Capacitor 8 (`compileSdk 36`), Edge-to-Edge `SystemBars`, `android:allowBackup="false"`, 16 KB ELF+ZIP alignment, 66dp Adaptive + Monochrome icons, release-signed outside Git.
