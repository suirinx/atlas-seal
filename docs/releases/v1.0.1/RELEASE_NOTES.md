**English** · [简体中文](https://github.com/suirinx/atlas-seal/blob/main/docs/releases/v1.0.1/RELEASE_NOTES_zh.md)

> **Charted by stars, sealed by every arrival.**

**AtlasSeal v1.0.1** introduces an opt-in, privacy-preserving **Manual Update Checker with mandatory SHA-256 verification** across Windows, macOS, Android, and Web, plus further lossless size, cold-boot speed, and memory optimizations across every shipping binary.

---

### What's New in v1.0.1

- **Manual In-App Update Checker & SHA-256 Verification (All Platforms)**
  - **Offline by default, zero background polling**: AtlasSeal never phones home at startup — GitHub Releases is contacted *only* when you explicitly click **Check for Updates** in Settings.
  - **Mandatory SHA-256 Integrity Gate**: Fetches `SHA256SUMS.txt` from the matching release, enforces strict HTTPS host & redirect allowlists (`api.github.com`, `github.com/suirinx/atlas-seal/releases/download/`, `objects.githubusercontent.com`, `release-assets.githubusercontent.com`), streams downloads into temporary `.part` files, verifies constant-time SHA-256 before committing, and immediately deletes tampered or interrupted partial files.
  - **Optional Direct Installer Download**:
    - **Windows**: Runs strictly inside the Electron Main Process (preserving `PACKAGED_CSP` `connect-src 'none'` on the renderer), lets you choose between Setup `.exe` and Portable `.exe`, verifies SHA-256, and reveals the verified installer in File Explorer.
    - **macOS**: Matches Apple Silicon (`arm64.dmg`) or Intel (`x64.dmg`) automatically, verifies SHA-256 in the Electron Main Process, reveals the DMG in Finder, and provides the one-click copyable `xattr -cr /Applications/AtlasSeal.app` helper.
    - **Android**: Uses a native HTTPS-only client (bypassing WebView CORS without weakening `network_security_config.xml`), verifies SHA-256 on stream, and hands off the verified APK directly to Android's package installer via `FileProvider`.
    - **Web**: Manual release check with 15 s timeout and verified GitHub Release link.
- **Lossless Size, Speed & Memory Optimizations (Every Platform Smaller & Faster)**
  - **Windows**: Eliminated blocking cold-boot IPC roundtrip before initial React mount, lazy-initialized the LAN sync server, narrowed Electron Main imports to `@atlas-seal/core/schema`, removed build-only `icon.ico` from `app.asar`, and losslessly optimized desktop icons (`app.asar`: `16.84 MiB` → **`16.31 MiB`**, Setup `.exe`: `115.50 MiB` → **`114.91 MiB`**, Portable `.exe`: `106.23 MiB` → **`105.71 MiB`**, median cold launch **`326 ms`**, private RAM `187.47 MiB` → **`175.22 MiB`**).
  - **macOS**: Deduplicated and losslessly optimized `icon.icns` (`2.33 MiB` → **`1.74 MiB`**, `-25.4%`) while preserving crisp 16px–1024px Finder & Retina slots (`arm64.dmg`: `104.21 MiB` → **`103.05 MiB`**, `x64.dmg`: `115.36 MiB` → **`114.39 MiB`**).
  - **Android**: Restricted `resourceConfigurations` to `en` & `zh-rCN`, converted launcher icons to bit-exact lossless WebP, resolved adaptive foreground resource collision, and removed unused default splash PNGs (`release.apk`: `16.58 MiB` → **`16.22 MiB`** with all 200 original 640px scenic WebPs untouched).
  - **Code Hygiene & CI**: Removed obsolete Wave-1 scaffold files, hardened release workflow triggers so GitHub Actions stays 100% green across `main`, `macos-latest`, and release tags, and completed 3 rounds of independent security & code audits (**0 CRITICAL / 0 HIGH / 0 MEDIUM / 0 LOW**).

---

### Downloads & Checksums

| Artifact | Platform & Notes | Size | SHA-256 |
| :--- | :--- | ---: | :--- |
| `AtlasSeal-Setup-1.0.1.exe` | Windows x64 NSIS Installer (5/5 Fuses locked, unsigned local build) | `114.91 MiB` | `41d1dcd0c99eaf0f1e064149ae55f0660c2ba4db8804fdf8ae8c695be24f375f` |
| `AtlasSeal-1.0.1-portable.exe` | Windows x64 Portable Executable (5/5 Fuses locked, unsigned local build) | `105.71 MiB` | `6fa43dbfccebafab90af60512c71b841c463018915212eb2eaabfcb834090c69` |
| `AtlasSeal-1.0.1-arm64.dmg` | macOS Apple Silicon (M1–M4) `ULMO` DMG (5/5 Fuses locked, open-source ad-hoc signed) | `103.05 MiB` | `afb90b657cea0d7145e29f550b2a60ccc1be50af8abcc5f3a754af18fa8ffff1` |
| `AtlasSeal-1.0.1-x64.dmg` | macOS Intel (x86_64) `ULMO` DMG (5/5 Fuses locked, open-source ad-hoc signed) | `114.39 MiB` | `ae52ef42b6ce79a3c0d51c0ef444a305c04c66c99281b2c936d277306b7c3031` |
| `AtlasSeal-1.0.1-release.apk` | Android Release APK (R8 shrunk, RSA-4096 v2+v3 signed, 16 KB aligned) | `16.22 MiB` | `380d4b4ffc899f805d7429e236323beb9578f560489b1118738e29392e00809d` |

> **macOS First-Launch Guide**
>
> AtlasSeal's macOS builds are `$0` open-source community releases built natively on GitHub Actions with Hardened Runtime entitlements and 5/5 Electron Fuses locked (without paid Apple Developer notarization). After verifying `SHA256SUMS.txt` and dragging `AtlasSeal.app` into `/Applications`, run the command below once in Terminal if macOS Gatekeeper warns about an unverified developer:
>
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```

- **Android Release Certificate SHA-256**: `563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a`
- **Build Commit**: `1e1c2799aa1dd992d9c9a1171783f1dbd390d07e`
- **Monorepo CI Run**: https://github.com/suirinx/atlas-seal/actions/runs/50722009235
- **macOS CI Run**: https://github.com/suirinx/atlas-seal/actions/runs/50722009068
- **Verification Files**: Attached `SHA256SUMS.txt` and machine-verifiable `receipt.json`.
