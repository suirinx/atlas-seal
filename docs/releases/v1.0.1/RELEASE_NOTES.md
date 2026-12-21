> **Charted by stars, sealed by every arrival.**
> **以星辰为经纬，以篆印封存每一次抵达。**

[English](#whats-new) · [简体中文](#更新亮点) · [Downloads & Checksums](#downloads--checksums)

---

### What's New

**AtlasSeal v1.0.1** brings an opt-in, privacy-preserving **Manual Update Checker with mandatory SHA-256 verification** to Windows, macOS, Android, and Web, alongside lossless size, cold-boot speed, and memory optimizations across every shipping build.

- **Manual In-App Updates & Mandatory SHA-256 Verification (All Platforms)**
  - **Offline by default, zero background traffic**: AtlasSeal never phones home on startup — GitHub Releases is contacted *only* when you click **Check for Updates** in Settings.
  - **Hardened integrity pipeline**: Fetches `SHA256SUMS.txt` from the matching release, enforces strict HTTPS host & redirect allowlists, streams downloads into temporary `.part` files, verifies constant-time SHA-256 before committing, and deletes tampered or interrupted files automatically.
  - **Optional direct installer download**:
    - **Windows**: Runs strictly inside the Electron Main Process (keeping renderer `connect-src 'none'`), lets you pick Setup `.exe` or Portable `.exe`, verifies SHA-256, and reveals the installer in File Explorer.
    - **macOS**: Auto-matches Apple Silicon (`arm64.dmg`) or Intel (`x64.dmg`), verifies SHA-256 in the Electron Main Process, reveals the DMG in Finder, and offers a one-click copyable `xattr -cr` helper.
    - **Android**: Downloads via a native HTTPS-only client (preserving global `network_security_config.xml`), verifies SHA-256 on stream, and launches Android's package installer via `FileProvider`.
    - **Web**: Manual check with 15 s timeout and direct GitHub Release link.
- **Lossless Size, Speed & Memory Optimizations (Every Platform Smaller & Faster)**
  - **Windows**: Removed blocking cold-boot IPC before initial React mount, lazy-initialized LAN sync, narrowed Electron Main imports, stripped build-only `icon.ico` from `app.asar`, and losslessly compressed desktop icons (`app.asar` `16.84 → 16.31 MiB`, Setup `115.50 → 114.91 MiB`, Portable `106.23 → 105.71 MiB`, cold launch **`326 ms`**, private RAM `187.47 → 175.22 MiB`).
  - **macOS**: Deduplicated and losslessly compressed `icon.icns` (`2.33 → 1.74 MiB`, `-25.4%`) while preserving 16px–1024px Finder & Retina icons (`arm64.dmg` `104.21 → 103.05 MiB`, `x64.dmg` `115.36 → 114.39 MiB`).
  - **Android**: Restricted `resourceConfigurations` to `en` & `zh-rCN`, converted launcher icons to bit-exact lossless WebP, resolved adaptive foreground resource collision, and removed unused splash PNGs (`release.apk` `16.58 → 16.22 MiB`; all 200 original 640px scenic WebPs untouched).
  - **Code & CI Hardening**: Removed legacy scaffold dead code, hardened release CI triggers, and completed 3 rounds of independent security & code audits (**0 CRITICAL / 0 HIGH / 0 MEDIUM / 0 LOW**).

---

### 更新亮点

**星篆 · AtlasSeal v1.0.1** 新增全端零静默联网的**手动检查更新与强制 SHA-256 校验（支持 Windows / macOS / Android 可选直下安装包）**，并在不影响任何功能与 200 张高清摄影原图画质的前提下，对全平台体积、冷启动速度与内存占用进行了新一轮无损优化。

- **全端手动检查更新与强制 SHA-256 校验**
  - **默认 100% 离线，绝无后台静默联网**：启动期间零外部请求，仅在设置页主动点击**「检查更新」**时按需访问 GitHub Releases。
  - **端到端完整性校验**：自动获取对应版本的 `SHA256SUMS.txt`，对初始请求与每一跳重定向严格限制官方 GitHub HTTPS 域名白名单，先写入 `.part` 临时文件并完成恒定时间 SHA-256 校验后才原子落盘，校验失败或断流立即自动清理。
  - **多端原生直下体验**：
    - **Windows**：全部网络与校验在 Electron 主进程执行（渲染进程继续保持 `connect-src 'none'`），支持安装版 Setup `.exe` 与便携版 Portable `.exe` 自由切换，校验通过后自动在资源管理器定位。
    - **macOS**：自动匹配 Apple Silicon (`arm64.dmg`) 或 Intel (`x64.dmg`)，校验通过后在 Finder 定位，并内置一键复制 `xattr -cr` 放行命令。
    - **Android**：使用独立原生 HTTPS 客户端直下（不削弱全局 `network_security_config.xml`），流式校验 SHA-256 通过后通过 `FileProvider` 直接拉起系统安装器覆盖升级（完整保留本地数据）。
    - **Web**：支持 15 秒超时保护的手动版本查询与官方发布页跳转。
- **全平台无损瘦身、冷启动提速与内存优化**
  - **Windows**：移除首屏挂载前的阻塞 IPC 往返、懒初始化局域网同步、收窄主进程导入并清理 `app.asar` 中仅构建期使用的图标资源（`app.asar` `16.84 → 16.31 MiB`，安装版 `115.50 → 114.91 MiB`，便携版 `106.23 → 105.71 MiB`，中位冷启动 **`326 ms`**，独占内存 `187.47 → 175.22 MiB`）。
  - **macOS**：去重并无损压缩 `icon.icns`（`2.33 → 1.74 MiB`，`-25.4%`），完整保留 16px–1024px 清晰图标（`arm64.dmg` `104.21 → 103.05 MiB`，`x64.dmg` `115.36 → 114.39 MiB`）。
  - **Android**：启用 `resourceConfigurations=["en","zh-rCN"]` 裁剪 70+ 冗余语言表、启动图标转为像素级无损 WebP、消除前景资源冲突并移除无用默认启动图（`release.apk` `16.58 → 16.22 MiB`，200 张 640px 实景原图零损保留）。
  - **代码净化与全绿 CI**：清理历史遗留脚手架代码，完善 CI 工作流触发策略，历经 3 轮独立安全与代码审计收敛至 **0 CRITICAL / 0 HIGH / 0 MEDIUM / 0 LOW**。

---

### Downloads & Checksums

| Artifact | Platform & Notes · 平台与说明 | Size | SHA-256 |
| :--- | :--- | ---: | :--- |
| `AtlasSeal-Setup-1.0.1.exe` | Windows x64 NSIS Installer · 安装版（5/5 Fuses） | `114.91 MiB` | `41d1dcd0c99eaf0f1e064149ae55f0660c2ba4db8804fdf8ae8c695be24f375f` |
| `AtlasSeal-1.0.1-portable.exe` | Windows x64 Portable · 绿色便携版（5/5 Fuses） | `105.71 MiB` | `6fa43dbfccebafab90af60512c71b841c463018915212eb2eaabfcb834090c69` |
| `AtlasSeal-1.0.1-arm64.dmg` | macOS Apple Silicon (M1–M4) `ULMO` DMG（5/5 Fuses, ad-hoc signed） | `103.05 MiB` | `afb90b657cea0d7145e29f550b2a60ccc1be50af8abcc5f3a754af18fa8ffff1` |
| `AtlasSeal-1.0.1-x64.dmg` | macOS Intel (x86_64) `ULMO` DMG（5/5 Fuses, ad-hoc signed） | `114.39 MiB` | `ae52ef42b6ce79a3c0d51c0ef444a305c04c66c99281b2c936d277306b7c3031` |
| `AtlasSeal-1.0.1-release.apk` | Android R8 Signed Release APK · 正式签名包（RSA-4096 v2+v3, 16 KB aligned） | `16.22 MiB` | `380d4b4ffc899f805d7429e236323beb9578f560489b1118738e29392e00809d` |

> **macOS First-Launch Guide · macOS 首次启动放行说明**
>
> Community `$0` open-source macOS builds are natively compiled on GitHub Actions with Hardened Runtime & 5/5 Fuses (without paid Apple notarization). After dragging `AtlasSeal.app` into `/Applications`, run once in Terminal if Gatekeeper prompts:
>
> 本版本 macOS 安装包为开源免费自签名构建（未购买 Apple 公证，已锁定 5/5 Electron Fuses）。将 `AtlasSeal.app` 拖入「应用程序」后，如遇系统提示“已损坏 / 无法验证开发者”，在「终端」执行一次即可正常启动：
>
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```

- **Android Cert SHA-256**: `563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a`
- **Build Commit**: `1e1c2799aa1dd992d9c9a1171783f1dbd390d07e`
- **CI Verification**: [Monorepo CI](https://github.com/suirinx/atlas-seal/actions/runs/50722009235) · [macOS CI](https://github.com/suirinx/atlas-seal/actions/runs/50722009068) · Attached `SHA256SUMS.txt` & `receipt.json`
