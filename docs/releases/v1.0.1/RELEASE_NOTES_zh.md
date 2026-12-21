[English](RELEASE_NOTES.md) · **简体中文**

> **以星辰为经纬，以篆印封存每一次抵达 · Charted by stars, sealed by every arrival.**

**星篆 · AtlasSeal v1.0.1** 新增全端零静默联网的**手动检查更新 + 强制 SHA-256 校验（支持 Windows / macOS / Android 直下安装包）**，并在不影响任何功能与 200 张高清摄影原图画质的前提下，对全平台体积、冷启动速度与内存占用进行了新一轮无损深度优化。

---

### v1.0.1 更新亮点

- **全端手动检查更新与强制 SHA-256 校验**
  - **默认 100% 离线，绝无后台静默联网**：启动期间零外部请求，仅在设置页主动点击**「检查更新」**时按需访问 GitHub Releases。
  - **严格域名白名单 + 流式 SHA-256 校验**：自动拉取对应版本的 `SHA256SUMS.txt`，对初始请求与每一跳重定向严格校验官方 GitHub 域名（`api.github.com`、`github.com/suirinx/atlas-seal/releases/download/`、`objects.githubusercontent.com`、`release-assets.githubusercontent.com`）；先写入临时 `.part` 文件并做恒定时间 SHA-256 校验，匹配后才原子落盘，校验失败或连接中断立即自动删除临时文件。
  - **各端可选直下与原生交互**：
    - **Windows**：全部网络与校验在 Electron 主进程完成（渲染进程继续严格保持 `connect-src 'none'`），支持在安装版 Setup `.exe` 与便携版 Portable `.exe` 间自由切换下载，校验通过后自动在资源管理器中定位文件。
    - **macOS**：自动匹配 Apple Silicon (`arm64.dmg`) 或 Intel (`x64.dmg`)，校验通过后在 Finder 中定位，并提供一键复制 `xattr -cr /Applications/AtlasSeal.app` 放行命令。
    - **Android**：使用独立原生 HTTPS 客户端直下（绕过 WebView CORS 且不削弱全局 `network_security_config.xml`），流式校验 SHA-256 通过后通过 `FileProvider` 直接拉起系统安装器覆盖升级（保留全部本地数据）。
    - **Web**：支持 15 秒超时保护的手动版本查询与官方发布页跳转。
- **全平台无损体积瘦身、冷启动提速与内存优化**
  - **Windows**：移除首屏挂载前的阻塞 IPC 往返（同步首帧渲染）、懒初始化局域网同步服务、收窄 Electron 主进程 `@atlas-seal/core/schema` 依赖、从 `app.asar` 移除仅构建期使用的 `icon.ico` 并无损压缩桌面图标（`app.asar` `16.84 MiB` → **`16.31 MiB`**，安装版 `115.50 MiB` → **`114.91 MiB`**，便携版 `106.23 MiB` → **`105.71 MiB`**，中位冷启动 **`326 ms`**，独占内存由 `187.47 MiB` 降至 **`175.22 MiB`**）。
  - **macOS**：去重并无损压缩 `icon.icns`（`2.33 MiB` → **`1.74 MiB`**，减少 `25.4%`），保留 16px–1024px 全套清晰 Finder 与 Retina 图标（`arm64.dmg` `104.21 MiB` → **`103.05 MiB`**，`x64.dmg` `115.36 MiB` → **`114.39 MiB`**）。
  - **Android**：启用 `resourceConfigurations += ["en", "zh-rCN"]` 裁剪 70+ 冗余系统语言表、将启动图标转为 100% 像素级无损 WebP、消除自适应前景资源冲突并清理未使用的默认启动图（正式签名 APK `16.58 MiB` → **`16.22 MiB`**，200 张 640px 实景原图零损保留）。
  - **代码净化与全绿 CI 保障**：清理历史遗留脚手架死代码，完善工作流触发策略确保 `main` 分支、`macos-latest` 与 Release Tag 全程绿灯；历经 3 轮独立安全与代码审计收敛至 **0 CRITICAL / 0 HIGH / 0 MEDIUM / 0 LOW**。

---

### 下载与完整性校验

| 产物文件名 | 平台与说明 | 大小 | SHA-256 |
| :--- | :--- | ---: | :--- |
| `AtlasSeal-Setup-1.0.1.exe` | Windows x64 NSIS 安装版（5/5 Fuses，本地未签名） | `114.91 MiB` | `41d1dcd0c99eaf0f1e064149ae55f0660c2ba4db8804fdf8ae8c695be24f375f` |
| `AtlasSeal-1.0.1-portable.exe` | Windows x64 免安装便携版（5/5 Fuses，本地未签名） | `105.71 MiB` | `6fa43dbfccebafab90af60512c71b841c463018915212eb2eaabfcb834090c69` |
| `AtlasSeal-1.0.1-arm64.dmg` | macOS Apple Silicon (M1–M4) `ULMO` 轻量镜像（5/5 Fuses，开源自签名） | `103.05 MiB` | `afb90b657cea0d7145e29f550b2a60ccc1be50af8abcc5f3a754af18fa8ffff1` |
| `AtlasSeal-1.0.1-x64.dmg` | macOS Intel (x86_64) `ULMO` 轻量镜像（5/5 Fuses，开源自签名） | `114.39 MiB` | `ae52ef42b6ce79a3c0d51c0ef444a305c04c66c99281b2c936d277306b7c3031` |
| `AtlasSeal-1.0.1-release.apk` | Android 正式包（R8 裁剪，RSA-4096 v2+v3 签名，16 KB 对齐） | `16.22 MiB` | `380d4b4ffc899f805d7429e236323beb9578f560489b1118738e29392e00809d` |

> **macOS 首次启动放行说明**
>
> 本版本 macOS 安装包为开源免费自签名构建（未购买 Apple Developer 公证，已启用 Hardened Runtime 并锁定 5/5 Electron Fuses）。将 `AtlasSeal.app` 拖入「应用程序 / Applications」后，若 macOS 提示“Apple 无法验证 / 已损坏”，在「终端 / Terminal」执行一次以下命令即可正常启动：
>
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```

- **Android 正式签名证书 SHA-256**：`563a57b353297cdcfbfd5db0844f5256f6132d6a43d7dcc9654c921d129fdb4a`
- **构建提交**：`1e1c2799aa1dd992d9c9a1171783f1dbd390d07e`
- **Monorepo CI 运行记录**：https://github.com/suirinx/atlas-seal/actions/runs/50722009235
- **macOS 云端构建记录**：https://github.com/suirinx/atlas-seal/actions/runs/50722009068
- **校验文件**：随附 `SHA256SUMS.txt` 与机器可验证回执 `receipt.json`。
