<div align="center">

<img src="apps/desktop/resources/icon.png" alt="星篆 · AtlasSeal" width="108" height="108" />

# 星篆 · AtlasSeal

### 以星辰为经纬，以篆印封存每一次抵达<br/>Charted by stars, sealed by every arrival.

**一款零云端、零账号、跨 Windows、macOS 与 Android 的私人旅行手账、护照印章馆与加密签证夹**<br/>
**A quiet, local-first, zero-account travel archive, digital passport stampbook, and encrypted visa wallet for Windows, macOS & Android.**

[![Release](https://img.shields.io/github/v/release/suirinx/atlas-seal?style=flat-square&color=E5B95C&label=Release)](https://github.com/suirinx/atlas-seal/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-Windows%20.exe%20%7C%20macOS%20.dmg%20%7C%20Android%20.apk%20%7C%20Web-1B2A4A?style=flat-square)](#-快速下载与跨端同步--download--cross-device-sync)
[![Privacy](https://img.shields.io/badge/Local--First-Zero%20Cloud%20%7C%20Zero%20Tracking-2F8F6B?style=flat-square)](#-隐私与安全设计--privacy--security)
[![Bilingual](https://img.shields.io/badge/Language-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%2F%20English-8A5F18?style=flat-square)](#-核心体验--whats-inside)
[![License](https://img.shields.io/badge/License-MIT-4A5568?style=flat-square)](LICENSE)

[中文简介](#-为什么做星篆) · [English Overview](#-why-atlasseal) · [界面预览](#-界面预览--screenshots) · [下载与同步](#-快速下载与跨端同步--download--cross-device-sync) · [本地开发](#-本地构建与验证--development)

</div>

---

## ✨ 为什么做「星篆」

我们走过很多山海，却常常把登机牌塞进抽屉深处，把电子签证散落在聊天记录与邮箱附件里，把某一年独自看过的日出遗忘在手机相册的角落。

**星篆 · AtlasSeal** 想做一本真正只属于你自己的**私人旅途档案册**：
- **不需要注册账号，不上传任何服务器**——你的足迹、印章、护照资料与加密签证源文件永远安静地躺在自己的电脑与手机里；
- **有温度、有仪式感**——点亮暗夜地球上的星轨，在无国别旅途护照上亲手按下一枚朱砂省印，把电子签证 PDF 原件加密留底，出门值机前再也不会手忙脚乱；
- **随时在电脑与手机之间自由流转**——通过自包含的 `.sealpack` 档案包或局域网面对面扫码直传，每次覆盖导入都有并排差异确认弹窗与自动回滚兜底。

---

## ✨ Why AtlasSeal

Journeys scatter too easily — boarding passes buried in drawers, e-Visa PDFs lost inside email threads, and unforgettable coordinates forgotten in camera rolls.

**AtlasSeal (星篆)** is crafted to be a calm, enduring **personal travel keepsake** that belongs strictly to you:
- **Zero cloud, zero accounts, zero tracking** — every footprint, stamp, passport page, and encrypted visa document lives locally on your own Windows PC, Mac, and Android phone.
- **Tactile & poetic** — illuminate a 3D nocturnal star-globe, press cinnabar provincial seals into a borderless travel passport, archive original e-Visa PDFs/images behind AES-256-GCM encryption, and unseal a travel blind box anywhere on Earth.
- **Effortless Windows ↔ macOS ↔ Android sync** — move your entire archive via self-contained `.sealpack` bundles or ephemeral same-Wi-Fi QR direct transfer, always protected by a side-by-side overwrite diff confirmation modal and automatic pre-import rollback.

---

## 🖼️ 界面预览 · Screenshots

<div align="center">
  <img src="docs/screenshots/01-globe-nocturne.png" alt="3D Nocturnal Globe & Global Footprints" width="100%" />
  <p><sub><b>3D 暗夜地球与全球足迹 · 3D Nocturnal Globe & Orbital Footprints</b> — 点亮到访国家、星轨连线、绕地球圈数与轨迹管理</sub></p>
</div>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/02-passport-bio.png" alt="Borderless Travel Passport Data Page" width="100%" />
      <br/><sub><b>无国别旅途护照 · Borderless Travel Passport</b><br/>不含任何国家标识，资料页支持直接点击内联编辑</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/03-passport-seals.png" alt="34-Province Cinnabar Seal Grid" width="100%" />
      <br/><sub><b>华夏 34 省朱砂印谱 · 34-Province Cinnabar Seals</b><br/>按真实地理方位排布，未到访呈同纸色盲压浮雕</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/04-visa-wallet.png" alt="Encrypted Visa Wallet with PDF Source Archival" width="100%" />
      <br/><sub><b>全息签证夹 · Encrypted Visa Wallet</b><br/>支持图片 / PDF 源文件留底、PIN 加密托管、离线 MRZ OCR 与申根 90/180 天</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/05-must-visit-gallery.png" alt="Must-Visit 100+100 Scenic Gallery" width="100%" />
      <br/><sub><b>此生必去 100 + 100 · Must-Visit 200 Gallery</b><br/>内置 200 张开源实景摄影、暗夜星图、百格矩阵与私人清单</sub>
    </td>
  </tr>
</table>

<div align="center">
  <img src="docs/screenshots/06-blindbox-parchment.png" alt="Warm Parchment Theme & Global/Country Travel Blind Box" width="88%" />
  <p><sub><b>暖羊皮纸日间主题 · 旅行盲盒（全球 / 任意国家）</b> — 支持「暗夜星金 / 暖羊皮纸」双主题与全球或指定国家自由抽取</sub></p>
</div>

---

## 🧭 核心体验 · What's Inside

| 模块 / Module | 中文特性 | English Highlights |
| :--- | :--- | :--- |
| **3D 暗夜地球与足迹管理**<br/>*3D Globe & Tracks* | 正射投影 3D 星空地球与平面星图切换、世界 243 / 中国 361 探索度、按需单次 GPS 记录（绝不后台常驻）、GPX/CSV/EXIF 导入，并支持**单条删除、勾选批量删除部分轨迹及一键清空**（清空前自动留存回滚备份）。 | Interactive 3D nocturnal globe & flat star map, World (243) & China (361) progress, on-demand single-trip GPS recorder, GPX/CSV/EXIF import, plus **partial multi-select track/visit deletion & one-click clear** with automatic rollback safety. |
| **无国别护照与矢量印章**<br/>*Passport & Seals* | 4 款皮革烫金封面，页面不展示任何国别限制；**资料页支持直接点击任意字段修改**；内置出入境矢量章、华夏 34 省方位朱砂印、150+ 城市印、四至里程碑、14 组联合套章、4 种盖章仪式动画与自定义印章工坊。 | 4 embossed leather covers with a clean borderless identity; **click any bio field directly to edit inline**; vector entry/exit stamps, 34-province cinnabar seal grid, 150+ city stamps, 14 combo sets, 4 stamping ceremonies, and custom stamp workshop. |
| **加密签证夹与原件留底**<br/>*Visa Wallet & Source Vault* | 堆叠式全息签证卡、离线 ICAO 9303 MRZ 拍照/文本识别、申根 90/180 滚动天数计算、到期与护照 6 个月提醒、支持含**韩国 (`KR`) 与欧盟 (`EU`)** 在内的 10 类护照免签地图；**支持上传图片与 PDF 电子签证源文件留底**（启用 PIN 后由 Wrapped-DEK AES-256-GCM 自动加密，随时预览或导出原件，出行不怕忘带）。 | Stacked holographic visa cards, offline ICAO 9303 MRZ OCR & check-digit repair, Schengen 90/180 calculator, expiry alerts, 10-nationality visa-free map (incl. **South Korea `KR` & unified `EU`**), and **original Image/PDF e-Visa source archival** encrypted with Wrapped-DEK AES-256-GCM when PIN-locked. |
| **此生必去 100 + 100**<br/>*Must-Visit 100 + 100* | 精选中国 100 + 世界 100 地标，全部 200 张 640px 开源摄影本地内置（完整署名见 [THIRD_PARTY_MEDIA_LICENSES.md](THIRD_PARTY_MEDIA_LICENSES.md)），支持根据足迹/轨迹自动点亮、手动打卡、想去清单与新增私人地标。 | Curated China 100 + World 100 landmarks with 200 bundled free-license 640px scenic photos, offline night-sky star map, 100-square illumination matrix, automatic lighting from visits/tracks, wishlist, and custom spots. |
| **平行足迹**<br/>*Parallel Footprints* | 无服务器隐私足迹对比：仅输出 20 km 日级 / 1 km 小时级脱敏网格，强制剔除家庭/工作地及常驻点周边 2.0 km 敏感区域，通过 `.pfcard` 文件、压缩口令或动态多帧二维码交换对比。 | Server-free privacy-hardened footprint comparison (`20 km` daily / `1 km` hourly grids, mandatory `2.0 km` exclusion around home & privacy zones) shared via `.pfcard`, text code, or animated multi-frame QR. |
| **下一站旅行盲盒**<br/>*Travel Blind Box* | 牛皮纸包裹长按撕封登机牌，**支持选择「全球（不限国家）」或限定任意指定国家**，严格排除已到访地点，每日限抽 3 次，抵达后自动加盖到达邮戳。 | Tactile press-and-hold kraft parcel boarding pass supporting **Global (worldwide) or any specific country scope**, strictly excluding visited places, capped at 3 draws/day, with automatic arrival postmarks. |
| **旅程、统计与双端同步**<br/>*Trips, Stats & Sync* | 自动聚类旅程、GPX 导出、明信片时间胶囊、24h 旅人画像光环、23 枚分级勋章与年度报告；`.sealpack` 全量/轻量离线包 + 同 Wi-Fi 扫码直传，导入前强制弹出并排覆盖确认窗并自动保存本地回滚点。 | Automatic trip discovery, GPX export, postcard capsules, 24h persona ring, 23 tiered medals, annual story posters, plus `.sealpack` full/lite archives and same-Wi-Fi QR LAN transfer with mandatory overwrite diff confirmation & pre-import rollback. |

---

## 📦 快速下载与跨端同步 · Download & Cross-Device Sync

前往 **[Releases 页面](https://github.com/suirinx/atlas-seal/releases/latest)** 获取最新多端成品：

| 平台 / Platform | 安装包 / Artifact | 说明 / Notes |
| :--- | :--- | :--- |
| **Windows (安装版)** | `AtlasSeal-Setup-1.0.0.exe` | x64 NSIS 向导安装包，锁定全部 5/5 Electron Fuses |
| **Windows (便携版)** | `AtlasSeal-1.0.0-portable.exe` | 免安装单文件便携版，解压即用 |
| **macOS (Apple Silicon)** | `AtlasSeal-1.0.0-arm64.dmg` | Apple Silicon (M1–M4) 原生包，Metal GPU 加速，锁定 5/5 Electron Fuses |
| **macOS (Intel)** | `AtlasSeal-1.0.0-x64.dmg` | Intel Mac 原生包，锁定 5/5 Electron Fuses |
| **Android** | `AtlasSeal-1.0.0-release.apk` | Android 正式 RSA-4096 v2+v3 签名包，R8 裁剪，16 KB 页对齐 |
| **完整性校验** | `SHA256SUMS.txt` · `receipt.json` | 全产物 SHA-256 校验与机器可验证构建回执 |

> **macOS 首次安装放行指南 / macOS First-Launch Guide**
>
> 星篆是零成本（`$0`）纯开源项目，macOS 安装包采用透明的 GitHub Actions 原生构建与严格 Ad-Hoc 签名，未购买付费 Apple Developer ID 商业公证证书。打开 `.dmg` 并将 `AtlasSeal.app` 拖入「应用程序 / Applications」后，如系统提示“已损坏”或“无法验证开发者”，先按 `SHA256SUMS.txt` 校验哈希，然后在终端执行一行命令清除下载隔离标记即可正常启动：
>
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```
>
> *AtlasSeal is a `$0` open-source community release built natively on GitHub Actions with strict ad-hoc signing (without paid Apple Developer notarization). After verifying `SHA256SUMS.txt` and dragging `AtlasSeal.app` into `/Applications`, run the one-line command above once to clear macOS Gatekeeper quarantine.*

> **跨端覆盖同步流程 / Windows ↔ macOS ↔ Android Sync**
> 1. 在任意一端打开 **同步中心 / Sync Center**，导出 `.sealpack`（可选 AES-256-GCM 加密口令）或点击 **同 Wi-Fi 扫码直传**；
> 2. 在另一端导入文件或扫码，系统会弹出**并排覆盖差异确认窗**，明确列出双方足迹、印章、签证、照片及源文件的增减对比；
> 3. 确认前系统会自动保存一份本地 `pre-import` 回滚快照，万一导入错误可一键完整还原。

---

## 🔐 隐私与安全设计 · Privacy & Security

- **零云端与桌面零外连**：Electron 正式包渲染进程强制 `connect-src 'none'`，内置地图、200 张高清摄影与 gzip 压缩单核离线 OCR 全部 100% 本地离线运行。
- **独立 PIN 加密签证金库**：采用 Wrapped-DEK 架构（PBKDF2-SHA256 210,000 次迭代 + 16B 随机盐 + AES-256-GCM 域隔离 AAD）与 24 位一次性恢复密钥；签证敏感字段与上传的 PDF/图片原件均密文落盘，支持连续输错退避与 5 分钟闲置自动上锁。
- **全局隐私模式**：一键遮罩视图、输入框、弹窗、截图导出与存档文件名；开启期间自动拦截未加密的 `.sealpack` 导出。
- **抗攻击与损坏兜底**：`.sealpack` 解压前校验 ZIP 目录与体积/条目上限并流式防解压炸弹；局域网直传严格限制 RFC1918 内网、单次 256-bit 请求头令牌与 5 分钟空闲自动停机；本地数据库损坏时自动切换只读并原样隔离原始字节，绝不静默覆盖用户数据。

---

## 🛠️ 本地构建与验证 · Development

### 项目结构 / Workspace Layout

```text
packages/
├── core/        # Pure TS schema, bilingual i18n, 200 Must-Visit & geo catalogs, domain engines, demo archive
├── storage/     # AtlasSealDataStore contract, Wrapped-DEK AES-256-GCM Visa Vault crypto, IndexedDB/Memory stores
├── sync/        # .sealpack anti-bomb ZIP/crypto codec, .pfcard + multi-frame QR codec, RFC1918 LAN protocol
└── ui/          # Shared React 19 + Nocturne Gold / Parchment Ledger UI components & lazy-loaded feature views
apps/
├── web/         # Vite 8 Web & Capacitor SPA shell + bundled offline assets + Playwright/axe-core WCAG AA E2E
├── desktop/     # Hardened Electron 45 Windows & macOS shell (node:sqlite WAL, LAN server, offline OCR worker, 5/5 Fuses)
└── mobile/      # Capacitor 8 Android shell (compileSdk 36, Edge-to-Edge, R8, on-demand GPS, 16 KB aligned)
```

### 常用命令 / Commands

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

## 📄 许可与开源致谢 · License & Attributions

- 源代码采用 **[MIT License](LICENSE)** 开源发布。
- 内置 200 张「此生必去」实景摄影均遵循 CC0 / Public Domain / CC-BY 开源协议，逐条署名详见 [THIRD_PARTY_MEDIA_LICENSES.md](THIRD_PARTY_MEDIA_LICENSES.md)。
