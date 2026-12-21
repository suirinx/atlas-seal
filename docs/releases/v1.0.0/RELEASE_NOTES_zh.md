[English & 中文完整版](RELEASE_NOTES.md) · **简体中文**

### 首个正式版本亮点

- **3D 暗夜地球与足迹记录**：在 3D 星空地球与平面星图上点亮走过的国家与城市；支持导入照片、GPX/CSV 轨迹或按需单次记录行程，也可随时单删、批量删除部分轨迹或一键清空（自动留存回滚备份）。
- **无国别护照与印章馆**：四款皮革封面可选，资料页直接点击即可内联修改；收录出入境章、华夏 34 省朱砂印、城市轨迹章与自定义印章工坊。
- **加密签证夹与原件留底**：把电子签证 PDF 或图片原件直接存进签证卡，支持独立 PIN 加密上锁，出行值机不怕找不到；内置离线 MRZ 识别、申根 90/180 天计算器与含韩国、欧盟在内的 10 类护照免签地图。
- **此生必去、平行足迹与旅行盲盒**：内置中国 100 + 世界 100 经典地标与 200 张本地实景摄影；支持零服务器脱敏对比好友的平行足迹；旅行盲盒可自由选择全球或指定国家抽取下一站。
- **Windows / macOS / Android 离线同步**：通过 `.sealpack` 档案包或同 Wi-Fi 扫码直传在设备间流转数据，覆盖前必定先展示差异对比确认，并自动保存本地回滚快照。

---

### 下载安装包

| 文件 | 平台 | 大小 |
| :--- | :--- | ---: |
| `AtlasSeal-Setup-1.0.0.exe` | Windows 10 / 11 (x64) 安装版 | 115.50 MiB |
| `AtlasSeal-1.0.0-portable.exe` | Windows 10 / 11 (x64) 便携版 | 106.23 MiB |
| `AtlasSeal-1.0.0-arm64.dmg` | macOS Apple Silicon (M1–M4) | 104.21 MiB |
| `AtlasSeal-1.0.0-x64.dmg` | macOS Intel (x64) | 115.36 MiB |
| `AtlasSeal-1.0.0-release.apk` | Android 8.0+ | 16.58 MiB |

> 建议直接下载 **[最新版本](https://github.com/suirinx/atlas-seal/releases/latest)**。
>
> **macOS 首次打开提示**：如首次打开遇到系统拦截提示，将 `AtlasSeal.app` 拖入「应用程序」后在「终端」执行一次即可：
>
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```

<details>
<summary>文件完整性校验 (SHA-256)</summary>

完整校验清单：[SHA256SUMS.txt](https://github.com/suirinx/atlas-seal/releases/download/v1.0.0/SHA256SUMS.txt)

```text
1d3bbe37af52badb505f0cdff27e30933af8e1de737d13beb5ec80681d369dcf  AtlasSeal-Setup-1.0.0.exe
fc6b3f6210be7b70e4b8383900a78f0720211a98584bd48aff4848d96bbd38a6  AtlasSeal-1.0.0-portable.exe
ce8b02b70143903c06ace95f206e46a423eacfc3e6ee5583041fbaa9c0286590  AtlasSeal-1.0.0-arm64.dmg
a5fa71fa633136100b04637ebe4ef9ebeb89b2c9b391aaf3c5cc9e407eeda4b5  AtlasSeal-1.0.0-x64.dmg
b01a04c2e9ddaf356ab1e554cb7db8bc81f2e866beb1092731d94f25fc13d751  AtlasSeal-1.0.0-release.apk
```

```powershell
# Windows PowerShell
Get-FileHash .\AtlasSeal-Setup-1.0.0.exe -Algorithm SHA256
Get-FileHash .\AtlasSeal-1.0.0-portable.exe -Algorithm SHA256
Get-FileHash .\AtlasSeal-1.0.0-release.apk -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 AtlasSeal-1.0.0-arm64.dmg
shasum -a 256 AtlasSeal-1.0.0-x64.dmg

# Linux / Git Bash
sha256sum -c SHA256SUMS.txt
```

</details>
