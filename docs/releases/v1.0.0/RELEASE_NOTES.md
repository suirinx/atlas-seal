**简体中文** · [English](https://github.com/suirinx/atlas-seal/blob/main/docs/releases/v1.0.0/RELEASE_NOTES_en.md)

> **以星辰为经纬，以篆印封存每一次抵达 · Charted by stars, sealed by every arrival.**

欢迎来到 **星篆 · AtlasSeal** 首个正式公开版本。这是一本完全属于你自己的零云端、零账号私人旅行手账、数字护照印章馆与加密签证夹，全面提供 **Windows (`.exe`)**、**macOS (`arm64` / `x64` `.dmg`)** 与 **Android (`.apk`)** 三端离线成品，支持中英双语一键切换与全端安全覆盖同步。

Welcome to the inaugural public release of **AtlasSeal (星篆)** — a quiet, local-first, zero-account personal travel archive, digital passport stampbook, and encrypted visa wallet for **Windows (`.exe`)**, **macOS (`arm64` / `x64` `.dmg`)**, and **Android (`.apk`)**, featuring full Chinese/English parity and effortless cross-device sync.

---

### 核心亮点 · Highlights

- **无国别旅途护照与矢量印章 · Borderless Travel Passport & Seals**
  - 4 款皮革烫金封面，护照页面保持纯粹无国别风格；**资料页支持直接点击任意字段内联修改**。
  - 内置出入境矢量章、华夏 34 省方位朱砂印、150+ 城市轨迹章、四至里程碑、14 组联合套章、4 种盖章仪式动画与自定义印章工坊。
- **加密签证夹与原件留底 · Encrypted Visa Wallet & Source File Vault**
  - **支持上传图片与 PDF 电子签证源文件留底**（启用 PIN 后由 Wrapped-DEK AES-256-GCM 自动加密落盘，随时预览或导出原文件，出行值机不怕忘带）。
  - 离线 ICAO 9303 MRZ 拍照/文本识别与校验位纠错、申根 90/180 滚动天数计算器、到期与护照 6 个月预警，以及包含 **韩国 (`KR`)** 与 **欧盟 (`EU`)** 在内的 10 类护照免签地图。
- **3D 暗夜地球与轨迹清理 · 3D Nocturnal Globe & Track Management**
  - 正射投影 3D 暗夜地球与平面星图切换、按需单次 GPS 记录（绝不后台常驻）、GPX/CSV/EXIF 导入，并内置**轨迹管理（单条删除、多选批量删除部分轨迹、一键清空并自动留存回滚点）**。
- **此生必去 100+100、平行足迹与全球盲盒 · Must-Visit 200, Parallel Footprints & Global Blind Box**
  - 内置 200 张 CC0/PD/CC-BY 640px 实景摄影与完整开源署名；支持无服务器 2.0 km 隐私脱敏平行足迹（`.pfcard` + 动态多帧二维码）；旅行盲盒支持**「全球（不限国家）」或限定任意指定国家**自由抽取。
- **Windows ↔ macOS ↔ Android 全端同步 · Cross-Device Sync**
  - 支持 `.sealpack`（全量/轻量 + 可选 AES-256-GCM 口令加密）及同 Wi-Fi 局域网扫码直传，每次导入强制弹出**并排覆盖差异确认窗**并自动保存本地 `pre-import` 回滚快照。
- **极致轻量化与安全加固 · Fast, Lean & Hardened**
  - Web 首屏 JS 仅 `124.3 KiB`、桌面渲染入口仅 `105.0 KiB`、单核 gzip 离线 OCR 仅 `3.38 MiB`、macOS Apple Silicon `ULMO` 压缩镜像仅 **`104.21 MiB`**、Android R8 正式签名包仅 **`16.58 MiB`**（`classes.dex` `1.33 MiB` 原始）；Windows 与 macOS 桌面端均锁定全部 **5/5 Electron Fuses** 与 `connect-src 'none'`，Android 强制 `allowBackup="false"` 与 16 KB 页对齐。

---

### 下载与完整性校验 · Downloads & Checksums

| 产物 / Artifact | 平台与说明 / Platform | 大小 / Size | SHA-256 |
| :--- | :--- | ---: | :--- |
| `AtlasSeal-Setup-1.0.0.exe` | Windows x64 NSIS 安装版（5/5 Fuses，本地未签名） | `115.50 MiB` | `1d3bbe37af52badb505f0cdff27e30933af8e1de737d13beb5ec80681d369dcf` |
| `AtlasSeal-1.0.0-portable.exe` | Windows x64 免安装便携版（5/5 Fuses，本地未签名） | `106.23 MiB` | `fc6b3f6210be7b70e4b8383900a78f0720211a98584bd48aff4848d96bbd38a6` |
| `AtlasSeal-1.0.0-arm64.dmg` | macOS Apple Silicon (M1–M4) `ULMO` 轻量镜像（5/5 Fuses，开源自签名） | `104.21 MiB` | `ce8b02b70143903c06ace95f206e46a423eacfc3e6ee5583041fbaa9c0286590` |
| `AtlasSeal-1.0.0-x64.dmg` | macOS Intel (x86_64) `ULMO` 轻量镜像（5/5 Fuses，开源自签名） | `115.36 MiB` | `a5fa71fa633136100b04637ebe4ef9ebeb89b2c9b391aaf3c5cc9e407eeda4b5` |
| `AtlasSeal-1.0.0-release.apk` | Android 正式包（R8 裁剪，RSA-4096 v2+v3 签名，16 KB 对齐） | `16.58 MiB` | `b01a04c2e9ddaf356ab1e554cb7db8bc81f2e866beb1092731d94f25fc13d751` |

> **macOS 首次启动放行说明 · macOS First-Launch Note**
> 本版本 macOS 安装包为开源免费自签名构建（未购买 Apple Developer 公证，已启用 Hardened Runtime 并锁定 5/5 Electron Fuses）。将 `AtlasSeal.app` 拖入「应用程序 / Applications」后，若 macOS 提示“Apple 无法验证 / 已损坏”，只需在「终端 / Terminal」执行一次以下命令即可正常启动：
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```

- **Android 正式签名证书 SHA-256**：`563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a`
- **构建提交 / Build Commit**：`dbfbe3ea4b96390fb3620c95a94c8e21d546d771`
- **macOS 云端构建与验收记录 / macOS CI Run**：https://github.com/suirinx/atlas-seal/actions/runs/50671760127
- **校验文件**：随附 `SHA256SUMS.txt` 与机器可验证回执 `receipt.json`。
