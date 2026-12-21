**English** · [简体中文](https://github.com/suirinx/atlas-seal/blob/main/docs/releases/v1.0.0/RELEASE_NOTES_zh.md)

> **Charted by stars, sealed by every arrival.**

Welcome to the inaugural public release of **AtlasSeal** — a quiet, local-first, zero-account personal travel archive, digital passport stampbook, and encrypted visa wallet for **Windows (`.exe`)**, **macOS (`arm64` / `x64` `.dmg`)**, and **Android (`.apk`)**, featuring full Chinese/English parity and effortless cross-device sync.

---

### Highlights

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
- **Windows ↔ macOS ↔ Android Cross-Device Overwrite Sync**
  - Export self-contained `.sealpack` archives (Full with media or Lite metadata-only, with optional AES-256-GCM passphrase encryption) or transfer directly over same-Wi-Fi QR LAN sync. Every import requires a **side-by-side Overwrite Diff Confirmation Modal** and automatically saves a local `pre-import` rollback backup first.
- **Fast, Lean & Security Hardened**
  - Initial Web entry JS is just `124.3 KiB`, desktop renderer entry `105.0 KiB`, gzipped single-core offline OCR `3.38 MiB`, macOS Apple Silicon `ULMO` DMG `104.21 MiB`, and the R8-shrunk Android release APK is `16.58 MiB` (`classes.dex` `1.33 MiB` raw). Packaged Windows & macOS apps lock all **5/5 Electron Fuses** with `connect-src 'none'`; Android enforces `allowBackup="false"` and 16 KB page alignment.

---

### Downloads & Checksums

| Artifact | Platform & Notes | Size | SHA-256 |
| :--- | :--- | ---: | :--- |
| `AtlasSeal-Setup-1.0.0.exe` | Windows x64 NSIS Installer (5/5 Fuses locked, unsigned local build) | `115.50 MiB` | `1d3bbe37af52badb505f0cdff27e30933af8e1de737d13beb5ec80681d369dcf` |
| `AtlasSeal-1.0.0-portable.exe` | Windows x64 Portable Executable (5/5 Fuses locked, unsigned local build) | `106.23 MiB` | `fc6b3f6210be7b70e4b8383900a78f0720211a98584bd48aff4848d96bbd38a6` |
| `AtlasSeal-1.0.0-arm64.dmg` | macOS Apple Silicon (M1–M4) `ULMO` DMG (5/5 Fuses locked, open-source ad-hoc signed) | `104.21 MiB` | `ce8b02b70143903c06ace95f206e46a423eacfc3e6ee5583041fbaa9c0286590` |
| `AtlasSeal-1.0.0-x64.dmg` | macOS Intel (x86_64) `ULMO` DMG (5/5 Fuses locked, open-source ad-hoc signed) | `115.36 MiB` | `a5fa71fa633136100b04637ebe4ef9ebeb89b2c9b391aaf3c5cc9e407eeda4b5` |
| `AtlasSeal-1.0.0-release.apk` | Android Release APK (R8 shrunk, RSA-4096 v2+v3 signed, 16 KB aligned) | `16.58 MiB` | `b01a04c2e9ddaf356ab1e554cb7db8bc81f2e866beb1092731d94f25fc13d751` |

> **macOS First-Launch Guide**
>
> AtlasSeal's macOS builds are `$0` open-source community releases built natively on GitHub Actions with Hardened Runtime entitlements and 5/5 Electron Fuses locked (without paid Apple Developer notarization). After verifying `SHA256SUMS.txt` and dragging `AtlasSeal.app` into `/Applications`, run the command below once in Terminal if macOS Gatekeeper warns about an unverified developer:
>
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```

- **Android Release Certificate SHA-256**: `563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a`
- **Build Commit**: `dbfbe3ea4b96390fb3620c95a94c8e21d546d771`
- **macOS CI Run**: https://github.com/suirinx/atlas-seal/actions/runs/50671760127
- **Verification Files**: Attached `SHA256SUMS.txt` and machine-verifiable `receipt.json`.
