[简体中文](RELEASE_NOTES.md) · **English**

# AtlasSeal v1.0.0 Release Notes

> **Charted by stars, sealed by every arrival.**

Welcome to the inaugural public release of **AtlasSeal** — a quiet, local-first, zero-account personal travel archive, digital passport stampbook, and encrypted visa wallet for **Windows (`.exe`)** and **Android (`.apk`)**, featuring full Chinese/English parity and effortless cross-device sync.

---

## Highlights

- **Borderless Travel Passport & Vector Seals**
  - 4 embossed leather covers with a clean, country-free passport layout; **click any bio field directly to edit inline**.
  - 100% procedural SVG/Canvas entry & exit stamps, 34-province cinnabar seal grid, 150+ city route stamps, Four Corners milestones, 14 combo sets, 4 interactive stamping ceremonies, and a custom stamp workshop.
- **Encrypted Visa Wallet & Source File Vault**
  - **Archive original Image and PDF e-Visa source files directly inside each visa card** (automatically encrypted at rest with Wrapped-DEK AES-256-GCM when PIN lock is enabled, with instant preview and export whenever you need them at check-in).
  - Offline ICAO 9303 MRZ photo/text OCR with check-digit repair, rolling Schengen 90/180-day calculator, expiry & 6-month passport alerts, and a 10-nationality visa-free world map including **South Korea (`KR`)** and **unified `EU`**.
- **3D Nocturnal Globe & Track Management**
  - Switch between an interactive orthographic 3D nocturnal globe and flat star map, record on-demand single-trip GPS sessions (zero background tracking), import GPX / CSV / photo EXIF libraries, and manage recorded data with **single-item deletion, multi-select partial cleanup, and one-click clear** (with automatic rollback snapshots).
- **Must-Visit 100 + 100, Parallel Footprints & Global Blind Box**
  - Bundles 200 CC0 / Public Domain / CC-BY 640px scenic photographs offline with full attributions; supports server-free `2.0 km` privacy-hardened Parallel Footprints (`.pfcard` + animated multi-frame QR exchange); Travel Blind Box supports **Global (worldwide) or any specific country scope**.
- **Windows ↔ Android Cross-Device Overwrite Sync**
  - Export self-contained `.sealpack` archives (Full with media or Lite metadata-only, with optional AES-256-GCM passphrase encryption) or transfer directly over same-Wi-Fi QR LAN sync. Every import requires a **side-by-side Overwrite Diff Confirmation Modal** and automatically saves a local `pre-import` rollback backup first.
- **Fast, Lean & Security Hardened**
  - Initial Web entry JS is just `124.2 KiB`, desktop renderer entry `105.0 KiB`, gzipped single-core offline OCR `3.38 MiB`, and the R8-shrunk Android release APK is `16.58 MiB` (`classes.dex` `1.33 MiB` raw). Packaged Windows executables lock all **5/5 Electron Fuses** with `connect-src 'none'`; Android enforces `allowBackup="false"` and 16 KB page alignment.

---

## Downloads & Checksums

| Artifact | Platform & Notes | Size | SHA-256 |
| :--- | :--- | ---: | :--- |
| `AtlasSeal-Setup-1.0.0.exe` | Windows x64 NSIS Installer (5/5 Fuses locked, unsigned local build) | `115.50 MiB` | `f6e307e223983f49c1a5e1af8ed631a28c6bcc9c1192edef0d9b22adaa6fcc2d` |
| `AtlasSeal-1.0.0-portable.exe` | Windows x64 Portable Executable (5/5 Fuses locked, unsigned local build) | `106.23 MiB` | `21d7136272c7ee221ae25acec2d64535cebeeddc801954555c51aa700488768f` |
| `AtlasSeal-1.0.0-release.apk` | Android Release APK (R8 shrunk, RSA-4096 v2+v3 signed, 16 KB aligned) | `16.58 MiB` | `8730891d23dffb12ff82f4e0aa7a5ee1ad11ab0255b0d700f853096993d6f229` |

- **Android Release Certificate SHA-256**: `563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a`
- **Build Commit**: `b64bec17f6f90681bc503bfbf47b7cd8ec976797`
- **Verification Files**: Attached `SHA256SUMS.txt` and machine-verifiable `receipt.json`.
