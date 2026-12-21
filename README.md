<div align="center">

<img src="./apps/desktop/resources/icon.png" alt="AtlasSeal" width="84" height="84" />

# AtlasSeal

Charted by stars, sealed by every arrival.

[![Release](https://img.shields.io/github/v/release/suirinx/atlas-seal?style=flat-square&color=E5B95C&label=Release)](https://github.com/suirinx/atlas-seal/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/suirinx/atlas-seal/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/suirinx/atlas-seal/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-2F8F6B?style=flat-square)](./LICENSE)
[![Local-First](https://img.shields.io/badge/Privacy-Local--First-1B2A4A?style=flat-square)](#open-source-and-privacy)

**[Downloads](#downloads-and-updates) · [Releases](https://github.com/suirinx/atlas-seal/releases) · [简体中文](./README_zh.md)**

<img src="./docs/screenshots/en/01-globe-nocturne.png" alt="AtlasSeal 3D nocturnal globe and global footprints" width="100%" />

</div>

## Where did all your journeys go?

Boarding passes end up in a drawer, e-Visa PDFs get buried in email threads, and quiet places you loved vanish inside a crowded camera roll. **AtlasSeal** brings your footprints, passport stamps, visas, and travel bucket list together in one calm keepsake that lives strictly on your own devices — no accounts, no cloud, and no tracking.

### Start in a minute — or explore Demo Mode first

1. **Try Demo Mode** in one click to spin the 3D nocturnal globe, flip through stamped passport pages, and browse 200 scenic landmarks before adding any of your own trips.
2. **Bring your travels in** by dropping in travel photos, GPX/CSV tracks, or quick check-ins, tapping any line on your borderless passport to edit it inline, and keeping original e-Visa PDFs or images safely behind an optional PIN lock.
3. **Carry it across Windows, macOS, and Android** whenever you like: export a `.sealpack` file or scan a QR code over the same Wi-Fi. Before anything is overwritten, AtlasSeal shows a side-by-side preview of what will change and saves an automatic local rollback backup first.

### Inside AtlasSeal

<table>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en/02-passport-bio.png" alt="Borderless travel passport bio page" />
      <br /><sub>Borderless travel passport with click-to-edit details</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en/03-passport-seals.png" alt="34-province cinnabar seal atlas" />
      <br /><sub>34-province cinnabar seal atlas</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en/04-visa-wallet.png" alt="Encrypted visa wallet and e-Visa file archive" />
      <br /><sub>Encrypted visa wallet &amp; original e-Visa PDF/image archive</sub>
    </td>
    <td align="center" width="50%">
      <img src="./docs/screenshots/en/05-must-visit-gallery.png" alt="Must-Visit 100 plus 100 scenic gallery" />
      <br /><sub>Must-Visit 100 + 100 offline scenic gallery</sub>
    </td>
  </tr>
</table>

<div align="center">
  <img src="./docs/screenshots/en/06-blindbox-parchment.png" alt="Warm Parchment theme and travel blind box" width="90%" />
  <br /><sub>Warm Parchment light theme &amp; global or country-scoped travel blind box</sub>
</div>

## What you can keep here

- **3D Globe & Footprints**: Light up visited countries and cities on a 3D nocturnal globe or flat star map, record a single trip on demand without background GPS tracking, or delete selected tracks and clear everything anytime with automatic rollback.
- **Borderless Passport & Stamps**: Pick from four leather covers, edit passport bio fields directly on the page, and collect entry/exit stamps, 34 provincial cinnabar seals, city stamps, milestones, and custom stamp designs.
- **Encrypted Visa Wallet**: Store visas as stacked cards with original e-Visa PDFs or images archived right inside so you never search through emails at check-in; scan MRZ codes offline, track Schengen 90/180 days, and browse visa-free maps for 10 passports (including South Korea and the EU).
- **Must-Visit 200**: Curated China 100 + World 100 landmarks with 200 bundled scenic photographs that light up automatically as you travel, alongside your own wishlist and custom places.
- **Parallel Footprints**: Compare blurred travel paths with a friend via QR code or `.pfcard` file with no server involved — home, work, and custom privacy zones are stripped out automatically.
- **Travel Blind Box**: Tear open a parcel boarding pass for an unvisited place anywhere on Earth or inside one chosen country, then stamp it automatically once you arrive.

## Downloads and updates

Grab the latest Windows, macOS, and Android builds from the **[Releases page](https://github.com/suirinx/atlas-seal/releases/latest)**:

| Package | Platform | Notes |
| :--- | :--- | :--- |
| `AtlasSeal-Setup-1.0.1.exe` | Windows 10 / 11 (x64) | Standard installer |
| `AtlasSeal-1.0.1-portable.exe` | Windows 10 / 11 (x64) | Single-file portable app, no install needed |
| `AtlasSeal-1.0.1-arm64.dmg` | macOS Apple Silicon (M1–M4) | Native build for Apple Silicon Macs |
| `AtlasSeal-1.0.1-x64.dmg` | macOS Intel (x64) | Native build for Intel Macs |
| `AtlasSeal-1.0.1-release.apk` | Android 8.0+ | Standalone offline release APK |

AtlasSeal stays completely offline by default. Whenever you want to check for a new version, open **Settings -> Check for Updates** — Windows, macOS, and Android can download the matching installer directly and verify its `SHA256SUMS.txt` checksum automatically before saving or opening it.

> **macOS first launch**: Because AtlasSeal is an independent open-source release without paid Apple notarization, macOS may warn that the app cannot be verified. Drag `AtlasSeal.app` into **Applications**, then run once in **Terminal**:
>
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```

## Open source and privacy

AtlasSeal is released under the [MIT License](./LICENSE). Every trip, stamp, photo, and visa file stays locally on your device — there is no account system, no cloud sync server, and no analytics. You can add an independent PIN lock for your Visa Wallet (with a one-time recovery key) and toggle **Privacy Mode** in one click to hide sensitive details whenever someone looks over your shoulder.

All 200 bundled scenic photographs are freely licensed (CC0 / Public Domain / CC-BY); complete author and source credits are listed in [THIRD_PARTY_MEDIA_LICENSES.md](./THIRD_PARTY_MEDIA_LICENSES.md).

<details>
<summary>Build from source</summary>

```powershell
npm install
npm run verify:l1               # Guards + workspace typecheck + unit tests
npm run verify:l2               # Full builds + Playwright E2E + budget checks
npm run sync:mobile             # Build web assets and sync Android project
```

</details>
