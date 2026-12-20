# 星篆 · AtlasSeal — Design System (`DESIGN.md`)

> **Tagline**: 以星辰为经纬，以篆印封存每一次抵达 · *Charted by stars, sealed by every arrival.*
>
> Distilled directly from `packages/ui/src/tokens.css`, `packages/ui/src/components/AppShell.tsx`, `packages/ui/src/features/passport/passport.css`, `packages/ui/src/features/visa/visa.css`, and the Option E Milky Way Cliff master icon (`assets-src/app-icon-master.jpg`).

---

## 1. Visual Philosophy & Identity

AtlasSeal pairs **celestial cartography** with **tactile archival craft**. Every view balances calm negative space, warm archival typography, and procedural SVG/Canvas artifacts (stamps, cinnabar seals, guilloché passport spreads, holographic visa cards, orthographic night globes) without relying on remote CDNs, raster clipart, or system emoji icons.

### App Icon — Option E: Milky Way Cliff & Solitary Lantern Traveler
- **Master Artwork**: `assets-src/app-icon-master.jpg` depicting a lone lantern-bearing traveler overlooking a ridge beneath a sweeping Milky Way arc — evoking cosmic scale, solitude, and an ongoing journey.
- **Windows Desktop (`apps/desktop/resources/`)**: Generated via `scripts/build-icons.py` as `icon.png` and a 9-frame RGBA PNG `.ico` (`16, 20, 24, 32, 40, 48, 64, 128, 256 px`) with 4× supersampled rounded corners, subtle Nocturne Gold inner hairline rim (`rgba(229, 185, 92, 0.31)`), and micro-contrast boost at `<= 48 px` taskbar sizes.
- **Android Adaptive & Monochrome (`apps/mobile/android/app/src/main/res/`)**:
  - `mipmap-anydpi-v26/ic_launcher.xml` & `ic_launcher_round.xml` on `#07101E` (`ic_launcher_background`) backdrop.
  - `drawable/ic_launcher_foreground.xml` & `drawable/ic_launcher_monochrome.xml` (`#FFFFFF`) strictly bounded inside the `66 dp` safe zone (`[21, 87]` on a `108 dp` canvas) for themed Material You launchers.
- **In-App Mark (`BrandLanternEmblem` in `AppShell.tsx`)**: Bespoke inline SVG (`36×36` viewBox) echoing the `#0B1020` midnight frame, `#E5B95C` star arc, cliff silhouette, and warm lantern glow.

---

## 2. Dual Themes & Color Tokens (WCAG 2.1 AA >= 4.5:1)

AtlasSeal ships two first-class themes controlled via `[data-theme='nocturne']` (default dark) and `[data-theme='parchment']` (archival light) in `packages/ui/src/tokens.css`, bridged to Tailwind v4 via `@theme inline`.

Every text foreground/background pair is engineered to meet **WCAG 2.1 AA (`>= 4.5:1`)** and verified via `@axe-core/playwright`. Semantic tokens separate **text ink** (`--as-*-ink`) from **decorative / solid fills** (`--as-gold`, `--as-cinnabar`, `--as-jade`, always paired with `--as-on-*` text).

### Theme Token Matrix

| Semantic Role | CSS Token | Nocturne Gold (`nocturne`) | Parchment Ledger (`parchment`) |
| :--- | :--- | :--- | :--- |
| Primary Canvas | `--as-bg` | `#0b1020` | `#f7f2e8` |
| Deep Canvas | `--as-bg-deep` | `#070b17` | `#efe7d6` |
| Card Surface | `--as-surface` | `#131c33` | `#fbf7ef` |
| Elevated Surface | `--as-elevated` | `#1b2744` | `#efe7d6` |
| Subtle Border | `--as-border` | `#2a3757` | `#d9ccb4` |
| Strong Border | `--as-border-strong` | `#3b4b72` | `#bba984` |
| Primary Ink | `--as-ink` | `#f3efe6` | `#1e2430` |
| Secondary Ink | `--as-ink-2` | `#a6b1c9` | `#535e70` |
| Muted Ink | `--as-ink-3` | `#8f9bb6` | `#576173` |
| Brand Gold Fill / On-Gold | `--as-gold` / `--as-on-gold` | `#e5b95c` / `#0b1020` | `#8a5f18` / `#fffdf8` |
| Brand Gold Text Ink | `--as-gold-ink` | `#e5b95c` | `#6e4a0f` |
| Cinnabar Fill / On-Cinnabar | `--as-cinnabar` / `--as-on-cinnabar` | `#c83e2b` / `#fff8f0` | `#b83322` / `#fffdf8` |
| Cinnabar Text Ink | `--as-cinnabar-ink` | `#f08a76` | `#a02c1d` |
| Jade Fill / Text Ink | `--as-jade` / `--as-jade-ink` | `#2f8f6b` / `#5ccb9d` | `#1f6b4f` / `#1d6449` |
| Warning Text Ink | `--as-warn-ink` | `#f2c46d` | `#7a4a0c` |
| Focus Ring | `--as-focus` | `#f6d78b` | `#8a5f18` |
| Map Ocean / Land / Lit | `--as-map-ocean` / `--as-map-land` / `--as-map-lit` | `#0a1226` / `#1a2643` / `#e5b95c` | `#f1e9d8` / `#e2d5bb` / `#b83322` |
| Archival Paper / Ink | `--as-paper` / `--as-paper-ink` | `#efe7d6` / `#1e2430` | `#fbf7ef` / `#1e2430` |

### Feature-Scoped Surfaces
- **Passport Spreads (`.asp-*` in `passport.css`)**: Warm archival rag paper (`linear-gradient(180deg, #f7f0e1 0%, #f1e6cf 100%)`) with `#1e2430` primary ink, `#8c2316` cinnabar badges, `#7c5412` active pills (`#fffdf8` ink), and central binding spine crease at `>= 960 px`.
- **Visa Wallet (`.asv-*` in `visa.css`)**: Theme-aware `.asv-root[data-as-theme='parchment']` tokens plus **8 distinct non-counterfeit archive card palettes** (`.asv-style-us`, `.asv-style-schengen`, `.asv-style-jp`, `.asv-style-uk`, `.asv-style-ca`, `.asv-style-au_nz`, `.asv-style-kr`, `.asv-style-generic`), each contrasting `>= 4.5:1` with subtle `"ARCHIVE COPY"` watermark and dashed ICAO 9303 MRZ strip.

---

## 3. Typography & Numeric Discipline

All fonts use local system/CJK-aware stacks (zero external font CDN requests):

- **Editorial Serif (`--as-serif`)**: `'Noto Serif SC', 'Source Han Serif SC', 'Songti SC', 'STSong', 'SimSun', Georgia, 'Times New Roman', serif` — used for brand wordmark, page titles (`.as-page-title`: `clamp(1.3rem, 2.4vw, 1.75rem)`), section headers, passport cover embossing, and hero statistics (`.as-stat-value`: `clamp(1.4rem, 3vw, 2rem)`).
- **Interface Sans (`--as-sans`)**: `system-ui, -apple-system, 'Segoe UI', 'Noto Sans SC', 'PingFang SC', 'Microsoft YaHei', Roboto, sans-serif` — base `15px`, `line-height: 1.55`.
- **Archival Monospace (`--as-mono`)**: `ui-monospace, 'Cascadia Mono', 'SFMono-Regular', Consolas, 'Liberation Mono', monospace` — used for ICAO 9303 MRZ lines, coordinates, recovery keys, SHA-256 checksums, and diagnostics.
- **Tabular Figures (`.as-tnum`, `.tnum`, `.asv-tnum`, `.as-stat-value`, `.as-mono`)**: `font-variant-numeric: tabular-nums` enforced on all counters, dates, percentages, distances, Schengen rolling day counts, and LAN transfer countdowns to prevent horizontal jitter.

---

## 4. Iconography & Zero-Emoji Policy

- **Zero System Emoji**: No Unicode emoji glyphs are permitted anywhere in UI chrome, navigation, badges, empty states, modals, or notifications.
- **UI Chrome Icons**: Strictly crisp vector icons from `lucide-react` (`aria-hidden="true"` on decorative glyphs, `flex-shrink: 0` inside wrapping rows/tabs to prevent squishing under large `font_scale`).
- **Domain Emblems & Seals**: Hand-crafted procedural inline SVG and HTML5 Canvas artwork (passport crests, leather grain overlays, guilloché security patterns, 34 provincial cinnabar seals, entry/exit stamps, 14 combo medallions, globe graticule, compass markers).

---

## 5. Responsive Layout & Edge-to-Edge Architecture

### Breakpoints & Navigation Shell (`AppShell.tsx` & `tokens.css`)
- **Desktop Architectural Left Rail (`>= 1024px`)**:
  - Sticky `232px` left rail (`--as-rail-width`) separating **5 Primary Views** (Globe & Footprints, Passport & Stamps, Visa Wallet, Must-Visit 100+100, Parallel Footprints) and **5 Secondary Views** (Trips, Travel Blind Box, Stats, Sync Center, Settings), plus persistent primary intake and Demo Traveler triggers.
  - Active state highlighted via `--as-gold-soft` fill and `inset 3px 0 0 var(--as-gold)` indicator bar.
  - Page container max-width `1280px` with `24px 28px 40px` breathing room.
- **Mobile 5-Tab + More Edge-to-Edge Shell (`< 1024px`, verified at `390×844` Web & `1080×2400` Android Pixel 6 at `font_scale=1.0` & `1.3`)**:
  - Fixed 6-column bottom bar (`.as-tabbar`: 5 primary tabs + More sheet drawer) with `clamp(9.5px, 0.66rem, 11.2px)` labels, `line-height: 1.15`, `gap: 2px`, and `56px` touch height.
  - Compact top utility bar (`--as-topbar-height: 60px`) rendering concise brand (`星篆` / `AtlasSeal` below `sm`, full `星篆 · AtlasSeal` at `>= sm`) alongside Demo toggle, Quick Intake, Privacy Mode, Theme Switch, and `EN`/`中` Bilingual Switch.
  - Automatic scroll-to-top reset (`window`, `documentElement`, `body`, `<main>`) on every tab transition.
- **True Android Edge-to-Edge & Safe Areas**:
  - CSS variables `--safe-top`, `--safe-bottom`, `--safe-left`, `--safe-right` (defaulting to `env(safe-area-inset-*)` and synced natively by `MainActivity.java` `WindowInsetsCompat` on Android so full-bleed `WebView` extends cleanly behind transparent status and gesture navigation bars).
  - Native `SystemAppearance` plugin switches Android status/navigation bar icon brightness and window backdrop (`#0B1020` vs `#F7F2E8`) in lockstep with Nocturne/Parchment theme toggles.
  - `android:configChanges` includes `fontScale` so dynamic accessibility font-size changes preserve live session state without activity recreation.

### Touch Targets, Wrapping & Accessibility
- Interactive controls maintain `>= 44px` minimum height on desktop (`.as-btn`, `.as-icon-btn`, `.as-input`) and `>= 48px` on mobile touch tabs/pills/swatches (`.asp-chapter-pill`, `.asp-page-turn-btn`, `.asv-tab`, `.asv-index-item`).
- Multi-pill strips (`.asp-chapter-rail`, `.asv-tabs`, `.as-row-wrap`) wrap cleanly (`flex-wrap: wrap`) to prevent mid-word clipping at `390px` and Android `font_scale=1.3`.
- High-visibility keyboard focus rings (`2px solid var(--as-focus)` with `2px` offset) and full `@media (prefers-reduced-motion: reduce)` motion suppression.

---

## 6. Procedural SVG / Canvas Craft & Micro-Motion

- **3D Nocturnal Globe & Antimeridian-Clean 2D Maps**: Offline Natural Earth `world-110m.json` rendered via interactive orthographic projection and a 2-pass Sutherland-Hodgman `[-180, 180]` antimeridian-clipped SVG path generator (`WorldVectorMap.tsx`) with zero cross-map polygon streaks.
- **Tactile Passport & Stamp Engine**: 4 leather covers (Burgundy, Navy, Emerald, Obsidian) with SVG grain textures, gold foil embossing, guilloché paper spreads, 34-province 8×7 compass-framed cinnabar seal matrix, 4 stamping ceremony animations (`.as-anim-stamp`, `cubic-bezier(0.22, 1, 0.36, 1)`), and crisp high-DPI PNG passport page export.
- **Stacked Holographic Visa Deck**: ISO/IEC 7810 ID-1 (`1.586:1`) 3D flip cards (`.asv-card-flip-scene`) with pointer-reactive holographic foil shimmer (`.asv-card-shimmer` radial + angled soft-light sheen), progress-ring card backs, and PIN/Recovery Key lock screen.
- **Trips, Postcards & Travel Blind Box**: Animated Canvas route replay (`RoutePlaybackCanvas.tsx`), high-DPI bilingual postcard renderer with 1-year time capsule stamp, press-and-hold kraft-paper blind box parcel, and 24-hour traveler persona light ring.
- **Print Readiness**: `@media print` strips navigation chrome and forces crisp high-contrast ink-on-white cards with `break-inside: avoid`.
