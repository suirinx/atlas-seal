<div align="center">

<img src="apps/desktop/resources/icon.png" alt="AtlasSeal" width="108" height="108" />

# AtlasSeal

### Charted by stars, sealed by every arrival.

**A quiet, local-first, zero-account travel archive, digital passport stampbook, and encrypted visa wallet for Windows, macOS & Android.**

[![Release](https://img.shields.io/github/v/release/suirinx/atlas-seal?style=flat-square&color=E5B95C&label=Release)](https://github.com/suirinx/atlas-seal/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%20.exe%20%7C%20macOS%20.dmg%20%7C%20Android%20.apk%20%7C%20Web-1B2A4A?style=flat-square)](#download--cross-device-sync)
[![Local-First](https://img.shields.io/badge/Local--First-Zero%20Cloud%20%7C%20Zero%20Tracking-2F8F6B?style=flat-square)](#privacy--security)
[![Language](https://img.shields.io/badge/Language-English%20%2F%20%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87-8A5F18?style=flat-square)](README_zh.md)
[![License](https://img.shields.io/badge/License-MIT-4A5568?style=flat-square)](LICENSE)

**English** · [简体中文](README_zh.md)

[Why AtlasSeal](#why-atlasseal) · [Screenshots](#screenshots) · [What's Inside](#whats-inside) · [Downloads & Sync](#download--cross-device-sync) · [Privacy & Security](#privacy--security) · [Development](#development)

</div>

---

## Why AtlasSeal

Journeys scatter too easily — boarding passes buried in drawers, e-Visa PDFs lost inside email threads, and unforgettable coordinates forgotten in camera rolls.

**AtlasSeal** is crafted to be a calm, enduring **personal travel keepsake** that belongs strictly to you:
- **Zero cloud, zero accounts, zero tracking**: every footprint, stamp, passport page, and encrypted visa document stays locally on your own Windows PC, Mac, and Android phone.
- **Tactile & poetic**: illuminate a 3D nocturnal star-globe, press cinnabar provincial seals into a borderless travel passport, archive original e-Visa PDFs and images behind AES-256-GCM encryption, and unseal a travel blind box anywhere on Earth.
- **Effortless Windows ↔ macOS ↔ Android sync**: move your entire archive via self-contained `.sealpack` bundles or ephemeral same-Wi-Fi QR direct transfer, always protected by a side-by-side overwrite diff confirmation modal and automatic pre-import rollback.

---

## Screenshots

<div align="center">
  <img src="docs/screenshots/en/01-globe-nocturne.png" alt="3D Nocturnal Globe and Global Footprints" width="100%" />
  <p><sub><b>3D Nocturnal Globe & Orbital Footprints</b> — Illuminated countries, orbital arcs, Earth-lap milestones, and full track management</sub></p>
</div>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/en/02-passport-bio.png" alt="Borderless Travel Passport Bio Page" width="100%" />
      <br/><sub><b>Borderless Travel Passport</b><br/>Country-free travel identity with click-to-edit inline bio fields</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/en/03-passport-seals.png" alt="34-Province Cinnabar Seal Atlas" width="100%" />
      <br/><sub><b>34-Province Cinnabar Seal Atlas</b><br/>Geographically arranged seals with blind-debossed paper impressions for unvisited regions</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/en/04-visa-wallet.png" alt="Encrypted Visa Wallet with PDF Source Archival" width="100%" />
      <br/><sub><b>Encrypted Visa Wallet & Source Vault</b><br/>Holographic stacked cards, PDF/Image e-Visa archival, offline MRZ OCR, and Schengen 90/180 calculator</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/en/05-must-visit-gallery.png" alt="Must-Visit 100+100 World Scenic Gallery" width="100%" />
      <br/><sub><b>Must-Visit 100 + 100 Gallery</b><br/>200 bundled free-license scenic photographs, night-sky star map, 100-grid matrix, and personal bucket list</sub>
    </td>
  </tr>
</table>

<div align="center">
  <img src="docs/screenshots/en/06-blindbox-parchment.png" alt="Warm Parchment Theme and Travel Blind Box" width="88%" />
  <p><sub><b>Warm Parchment Light Theme & Travel Blind Box</b> — Nocturne Gold / Parchment dual themes with Global or country-scoped destination draws</sub></p>
</div>

---

## What's Inside

| Module | Highlights |
| :--- | :--- |
| **3D Globe & Track Management** | Interactive orthographic 3D nocturnal globe and flat star map, World (243) and China (361) exploration progress, on-demand single-trip GPS recorder (zero background tracking), GPX / CSV / photo EXIF batch import, plus **single-item deletion, multi-select partial cleanup, and one-click clear** with automatic rollback safety. |
| **Borderless Passport & Vector Seals** | 4 embossed leather covers with a clean country-free passport design; **click any bio field directly to edit inline**; 100% procedural SVG/Canvas entry & exit stamps, 34-province cinnabar seal grid, 150+ city stamps with first-day routes, Four Corners milestones, 14 combo sets, 4 tactile stamping ceremonies, and a custom stamp workshop. |
| **Encrypted Visa Wallet & Source Vault** | Stacked holographic visa cards with tilt shimmer, offline ICAO 9303 MRZ camera/text OCR with check-digit repair, rolling Schengen 90/180-day calculator, expiry & 6-month passport alerts, 10-nationality visa-free map (including **South Korea `KR` and unified `EU`**), and **original Image/PDF e-Visa source archival** encrypted via Wrapped-DEK AES-256-GCM when PIN-locked. |
| **Must-Visit 100 + 100** | Curated China 100 + World 100 landmarks with all 200 640px free-license scenic photographs bundled offline (full attributions in [THIRD_PARTY_MEDIA_LICENSES.md](THIRD_PARTY_MEDIA_LICENSES.md)), offline night-sky star map, 100-square progress matrix, automatic lighting from visits/tracks, wishlist, and custom spots. |
| **Parallel Footprints** | Server-free privacy-hardened footprint comparison: exports only `20 km` daily and `1 km` hourly fuzzy grids while strictly stripping everything within `2.0 km` of home, work, and privacy zones. Exchange via `.pfcard` files, compressed text codes, or face-to-face animated multi-frame QR scanning. |
| **Travel Blind Box** | Tactile press-and-hold kraft parcel boarding pass supporting **Global (worldwide) or any specific country scope**, strictly excluding visited places, capped at 3 draws per day, with automatic arrival postmarks once you actually visit. |
| **Trips, Stats & Cross-Device Sync** | Automatic trip discovery, GPX export, postcard time capsules, 24-hour traveler persona ring, 23 tiered medals, and annual story posters; `.sealpack` full/lite offline archives plus same-Wi-Fi QR LAN transfer with mandatory side-by-side overwrite confirmation and automatic pre-import rollback. |

---

## Download & Cross-Device Sync

Grab the latest Windows, macOS, and Android builds from the **[Releases page](https://github.com/suirinx/atlas-seal/releases/latest)** (or read the standalone [v1.0.1 English Release Notes](docs/releases/v1.0.1/RELEASE_NOTES.md)):

| Platform | Artifact | Notes |
| :--- | :--- | :--- |
| **Windows (Installer)** | `AtlasSeal-Setup-1.0.1.exe` | x64 NSIS setup wizard, all 5/5 Electron Fuses locked |
| **Windows (Portable)** | `AtlasSeal-1.0.1-portable.exe` | Single-file portable executable, zero install required |
| **macOS (Apple Silicon)** | `AtlasSeal-1.0.1-arm64.dmg` | Apple Silicon (M1–M4) native build, Metal GPU acceleration, 5/5 Electron Fuses locked |
| **macOS (Intel)** | `AtlasSeal-1.0.1-x64.dmg` | Intel Mac native build, 5/5 Electron Fuses locked |
| **Android** | `AtlasSeal-1.0.1-release.apk` | Signed RSA-4096 v2+v3 release APK, R8-shrunk, 16 KB page aligned |
| **Verification** | `SHA256SUMS.txt` · `receipt.json` | SHA-256 checksums and machine-verifiable release receipt |

> **macOS First-Launch Guide**
>
> AtlasSeal is a `$0` open-source community release built natively on GitHub Actions with strict ad-hoc signing (without paid Apple Developer notarization). After verifying `SHA256SUMS.txt` and dragging `AtlasSeal.app` into `/Applications`, run the one-line command below once to clear macOS Gatekeeper quarantine if macOS warns that the app is damaged or from an unverified developer:
>
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```

> **Windows ↔ macOS ↔ Android Overwrite Sync Flow**
> 1. Open **Sync Center** on either device to export a `.sealpack` archive (Full with media or Lite metadata-only, with optional AES-256-GCM passphrase encryption) or start **Same-Wi-Fi QR Direct Transfer**.
> 2. Import the file or scan the QR code on the target device — AtlasSeal verifies integrity and presents a **side-by-side Overwrite Diff Confirmation Modal** comparing visits, stamps, visas, photos, and archived documents.
> 3. Before overwriting local data, AtlasSeal automatically creates a local `pre-import` rollback backup so you can revert in one click if needed.

---

## Privacy & Security

- **Zero Cloud & Hardened Offline Desktop**: The packaged Electron renderer enforces `connect-src 'none'`; offline vector maps, all 200 scenic photos, and the gzipped single-core offline OCR engine run 100% locally with zero background network traffic.
- **Manual, SHA-256-Verified In-App Updates**: Optional user-initiated **Check for Updates** in Settings queries GitHub Releases only when clicked (via the Electron main process on Desktop or strict HTTPS-only native client on Android), enforces host & redirect allowlists, and verifies constant-time SHA-256 against `SHA256SUMS.txt` before saving or handing off any downloaded `.exe`, `.dmg`, or `.apk` installer.
- **Independent PIN-Encrypted Visa Vault**: Built on a Wrapped-DEK design (PBKDF2-SHA256 210,000 iterations + 16-byte random salt + AES-256-GCM with domain-separated AAD) plus a one-time 24-character Recovery Key. Sensitive visa fields and uploaded PDF/Image source files are encrypted at rest with failed-attempt backoff and 5-minute idle auto-lock.
- **Global Privacy Mode**: One-click redaction across views, form inputs, modals, exported PNG cards, and attachment filenames; automatically blocks unencrypted `.sealpack` export while active.
- **Anti-Tamper & Corrupted Storage Recovery**: `.sealpack` archives enforce directory validation, entry/byte limits, and streaming ZIP-bomb protection before extraction; LAN transfer is restricted to RFC1918 subnets, single-use 256-bit header tokens, and 5-minute idle auto-shutdown; malformed local databases fail closed into read-only recovery while quarantining raw bytes untouched.

---

## Development

### Workspace Layout

```text
packages/
├── core/        # Pure TS schema, bilingual i18n, 200 Must-Visit & geo catalogs, domain engines, demo archive
├── storage/     # AtlasSealDataStore contract, Wrapped-DEK AES-256-GCM Visa Vault crypto, IndexedDB/Memory stores
├── sync/        # .sealpack anti-bomb ZIP/crypto codec, .pfcard + multi-frame QR codec, RFC1918 LAN protocol
└── ui/          # Shared React 19 UI, Nocturne Gold / Parchment Ledger themes, and lazy-loaded feature views
apps/
├── web/         # Vite 8 Web & Capacitor SPA shell, bundled offline assets, Playwright/axe-core WCAG AA E2E
├── desktop/     # Hardened Electron 45 Windows & macOS shell (node:sqlite WAL, LAN server, offline OCR worker, 5/5 Fuses)
└── mobile/      # Capacitor 8 Android shell (compileSdk 36, Edge-to-Edge, R8, on-demand GPS, 16 KB aligned)
```

### Commands

```powershell
npm install
npm run verify:l1               # Fast gate: guards + 6-workspace typecheck + Vitest unit suite
npm run verify:l2               # Feature gate: L1 + Web/Desktop builds + Playwright E2E + budget checks
npm run verify:l3               # Release gate: L2 + win-unpacked 5/5 Fuses + Step 0 probe + NSIS/Portable EXEs
npm run check:budgets           # Verify 20 automated bundle, OCR, ASAR, EXE, and APK size budgets
npm run perf:bench              # Run 3-iteration live cold-launch, RAM & JS heap benchmark
npm run sync:mobile             # Build Web SPA and sync Capacitor 8 Android assets
```

---

## License & Attributions

- Source code is released under the **[MIT License](LICENSE)**.
- All 200 bundled "Must-Visit" scenic photographs are licensed under CC0 / Public Domain / CC-BY; complete author and source attributions are listed in [THIRD_PARTY_MEDIA_LICENSES.md](THIRD_PARTY_MEDIA_LICENSES.md).
