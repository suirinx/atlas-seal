### English

- **Manual in-app update check**: Check for new releases anytime from **Settings** — AtlasSeal stays completely offline until you click it. On Windows, macOS, and Android, you can download the matching installer right inside the app, and every file is automatically verified against `SHA256SUMS.txt` before saving or opening.
- **Lighter downloads, faster launch**: Slimmed down the Windows, macOS, and Android installers while improving startup speed and lowering memory use — all 200 scenic photographs and offline features remain untouched.
- **Smoother polish**: Refined bilingual wording across screens and kept update download progress intact when switching tabs.

### 中文

- **应用内手动检查更新**：随时可在「设置」里手动查看新版本，未点击前依然保持完全离线、零后台联网。Windows、macOS 与 Android 均支持按设备架构直接下载安装包，并在保存或安装前自动核对 `SHA256SUMS.txt` 校验值。
- **启动更快、内存更轻、安装包更精简**：对 Windows、macOS 与 Android 端做了新一轮轻量化优化，打开更顺畅、占用更低，内置的 200 张高清实景图与全部离线功能均完整保留。
- **细节打磨**：润色了中英双语界面文案，切换页面时也会保持更新下载进度不中断。

---

### Downloads · 下载安装包

| File / 文件 | Platform / 平台 | Size / 大小 |
| :--- | :--- | ---: |
| `AtlasSeal-Setup-1.0.1.exe` | Windows 10 / 11 (x64) Installer / 安装版 | 114.91 MiB |
| `AtlasSeal-1.0.1-portable.exe` | Windows 10 / 11 (x64) Portable / 便携版 | 105.71 MiB |
| `AtlasSeal-1.0.1-arm64.dmg` | macOS Apple Silicon (M1–M4) | 103.05 MiB |
| `AtlasSeal-1.0.1-x64.dmg` | macOS Intel (x64) | 114.39 MiB |
| `AtlasSeal-1.0.1-release.apk` | Android 8.0+ | 16.22 MiB |

> **Platform & upgrade tip · 安装与升级提示**  
> Choose `arm64.dmg` for Apple Silicon Macs (M1–M4) or `x64.dmg` for Intel Macs. Upgrading from `v1.0.0` keeps all your existing trips, stamps, and visas intact; exporting a `.sealpack` backup in **Sync Center** first is still a good habit.  
> Apple Silicon（M 系列芯片）Mac 请下载 `arm64.dmg`，Intel 芯片 Mac 请下载 `x64.dmg`。从 `v1.0.0` 直接覆盖升级会自动保留全部足迹、印章与签证记录，升级前在「同步中心」导出一份 `.sealpack` 备份会更稳妥。
>
> **macOS first launch · macOS 首次打开提示**：Because this is an independent open-source release without paid Apple notarization, macOS may warn that the app cannot be verified. Drag `AtlasSeal.app` into **Applications**, then run once in **Terminal** / 由于本项目为个人开源发布、未购买 Apple 付费公证，将 `AtlasSeal.app` 拖入「应用程序」后若系统弹出拦截提示，在「终端」运行一次即可正常打开：
>
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```

<details>
<summary>Verify downloads · 文件完整性校验 (SHA-256)</summary>

Full checksum manifest / 完整校验清单：[SHA256SUMS.txt](https://github.com/suirinx/atlas-seal/releases/download/v1.0.1/SHA256SUMS.txt)

```text
41d1dcd0c99eaf0f1e064149ae55f0660c2ba4db8804fdf8ae8c695be24f375f  AtlasSeal-Setup-1.0.1.exe
6fa43dbfccebafab90af60512c71b841c463018915212eb2eaabfcb834090c69  AtlasSeal-1.0.1-portable.exe
afb90b657cea0d7145e29f550b2a60ccc1be50af8abcc5f3a754af18fa8ffff1  AtlasSeal-1.0.1-arm64.dmg
ae52ef42b6ce79a3c0d51c0ef444a305c04c66c99281b2c936d277306b7c3031  AtlasSeal-1.0.1-x64.dmg
380d4b4ffc899f805d7429e236323beb9578f560489b1118738e29392e00809d  AtlasSeal-1.0.1-release.apk
```

```powershell
# Windows PowerShell
Get-FileHash .\AtlasSeal-Setup-1.0.1.exe -Algorithm SHA256
Get-FileHash .\AtlasSeal-1.0.1-portable.exe -Algorithm SHA256
Get-FileHash .\AtlasSeal-1.0.1-release.apk -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 AtlasSeal-1.0.1-arm64.dmg
shasum -a 256 AtlasSeal-1.0.1-x64.dmg

# Linux / Git Bash
sha256sum -c SHA256SUMS.txt
```

</details>
