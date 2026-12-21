<div align="center">

<img src="apps/desktop/resources/icon.png" alt="星篆 · AtlasSeal" width="108" height="108" />

# 星篆 · AtlasSeal

### 以星辰为经纬，以篆印封存每一次抵达

**一款零云端、零账号、跨 Windows、macOS 与 Android 的私人旅行手账、护照印章馆与加密签证夹**

[![最新版本](https://img.shields.io/github/v/release/suirinx/atlas-seal?style=flat-square&color=E5B95C&label=%E6%9C%80%E6%96%B0%E7%89%88%E6%9C%AC)](https://github.com/suirinx/atlas-seal/releases/latest)
[![支持平台](https://img.shields.io/badge/%E6%94%AF%E6%8C%81%E5%B9%B3%E5%8F%B0-Windows%20.exe%20%7C%20macOS%20.dmg%20%7C%20Android%20.apk%20%7C%20Web-1B2A4A?style=flat-square)](#快速下载与跨端同步)
[![本地优先](https://img.shields.io/badge/%E6%9C%AC%E5%9C%B0%E4%BC%98%E5%85%88-%E9%9B%B6%E4%BA%91%E7%AB%AF%20%7C%20%E9%9B%B6%E8%BF%BD%E8%B8%AA-2F8F6B?style=flat-square)](#隐私与安全设计)
[![双语支持](https://img.shields.io/badge/%E8%AF%AD%E8%A8%80-%E7%AE%80%E4%BD%93%E4%B8%AD%E6%96%87%20%2F%20English-8A5F18?style=flat-square)](README.md)
[![开源协议](https://img.shields.io/badge/%E5%BC%80%E6%BA%90%E5%8D%8F%E8%AE%AE-MIT-4A5568?style=flat-square)](LICENSE)

[English](README.md) · **简体中文**

[项目初衷](#为什么做星篆) · [界面预览](#界面预览) · [核心体验](#核心体验) · [下载与同步](#快速下载与跨端同步) · [隐私安全](#隐私与安全设计) · [本地构建](#本地构建与验证)

</div>

---

## 为什么做星篆

我们走过很多山海，却常常把登机牌塞进抽屉深处，把电子签证散落在聊天记录与邮箱附件里，把某一年独自看过的日出遗忘在手机相册的角落。

**星篆 · AtlasSeal** 是一本真正只属于你自己的**私人旅途档案册**：
- **无需注册账号，不上传任何服务器**：你的足迹、印章、护照资料与加密签证源文件永远安静地保存在自己的电脑与手机里；
- **有温度、有仪式感**：点亮暗夜地球上的星轨，在无国别旅途护照上亲手盖下一枚朱砂省印，将电子签证 PDF 与图片原件加密留底，值机出行前从容翻阅；
- **电脑与手机自由流转**：通过自包含的 `.sealpack` 档案包或同 Wi-Fi 面对面扫码直传，每次覆盖导入均强制弹出并排差异确认窗，并自动留存本地回滚备份。

---

## 界面预览

<div align="center">
  <img src="docs/screenshots/zh/01-globe-nocturne.png" alt="3D 暗夜地球与全球足迹" width="100%" />
  <p><sub><b>3D 暗夜地球与全球足迹</b> — 点亮到访国家、星轨连线、绕地球圈数统计与轨迹管理</sub></p>
</div>

<table>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/zh/02-passport-bio.png" alt="无国别旅途护照资料页" width="100%" />
      <br/><sub><b>无国别旅途护照</b><br/>纯粹旅途身份，资料页支持直接点击任意字段内联编辑</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/zh/03-passport-seals.png" alt="华夏 34 省朱砂印谱" width="100%" />
      <br/><sub><b>华夏 34 省朱砂印谱</b><br/>按真实地理方位排布，未到访呈现同纸色盲压浮雕</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="docs/screenshots/zh/04-visa-wallet.png" alt="加密签证夹与 PDF 电子签证原件留底" width="100%" />
      <br/><sub><b>加密签证夹与原件留底</b><br/>支持图片 / PDF 电子签证加密托管、离线 MRZ 识别与申根 90/180 天计算</sub>
    </td>
    <td width="50%" align="center">
      <img src="docs/screenshots/zh/05-must-visit-gallery.png" alt="此生必去 100 + 100 实景画廊" width="100%" />
      <br/><sub><b>此生必去 100 + 100</b><br/>内置 200 张开源实景摄影、暗夜星图、百格矩阵与私人清单</sub>
    </td>
  </tr>
</table>

<div align="center">
  <img src="docs/screenshots/zh/06-blindbox-parchment.png" alt="暖羊皮纸主题与下一站旅行盲盒" width="88%" />
  <p><sub><b>暖羊皮纸日间主题 · 下一站旅行盲盒</b> — 支持「暗夜星金 / 暖羊皮纸」双主题与全球或任意指定国家抽取</sub></p>
</div>

---

## 核心体验

| 模块 | 核心特性 |
| :--- | :--- |
| **3D 暗夜地球与足迹管理** | 正射投影 3D 星空地球与平面星图切换、世界 243 个国家地区 / 中国 361 座地级市探索进度、按需单次 GPS 行程记录（绝不后台常驻）、GPX / CSV / 照片 EXIF 批量导入，并支持**单条删除、勾选批量删除部分轨迹与一键清空**（清空前自动留存回滚点）。 |
| **无国别护照与矢量印章** | 4 款仿真皮革烫金封面，保持纯粹无国别风格；**资料页支持直接点击任意字段内联编辑**；全 SVG/Canvas 实时矢量绘制出入境章、华夏 34 省方位朱砂印、150+ 城市轨迹章、四至里程碑、14 组联合套章、4 种交互式盖章仪式与自定义印章工坊。 |
| **加密签证夹与原件留底** | 堆叠式全息倾斜签证卡、离线 ICAO 9303 MRZ 拍照/文本识别与校验位纠错、申根 90/180 滚动窗口天数计算、到期与护照 6 个月预警、含**韩国 (`KR`) 与欧盟 (`EU`)** 在内的 10 类护照免签地图；**支持上传图片与 PDF 电子签证原件留底**，开启 PIN 后自动由 Wrapped-DEK AES-256-GCM 加密落盘，随时预览或导出原文件。 |
| **此生必去 100 + 100** | 精选中国 100 处 + 世界 100 处经典地标，200 张 640px 开源摄影本地随包内置（完整署名见 [THIRD_PARTY_MEDIA_LICENSES.md](THIRD_PARTY_MEDIA_LICENSES.md)），支持暗夜星图、百格进度矩阵、按足迹自动点亮、手动打卡、想去清单与新增私人必去。 |
| **平行足迹** | 零服务器隐私足迹对比：仅输出 20 km 日级 / 1 km 小时级脱敏网格，强制剔除家庭、工作地及常驻点周边 2.0 km 敏感区域，通过 `.pfcard` 文件、压缩口令或面对面动态多帧二维码交换比对擦肩与重逢时刻。 |
| **下一站旅行盲盒** | 牛皮纸包裹长按撕封登机牌，**支持选择「全球（不限国家）」或限定任意指定国家**，严格排除已到访地点，每日限抽 3 次，抵达后自动加盖到达邮戳。 |
| **旅程、统计与双端同步** | 自动聚类异地旅程、GPX 导出、旅行明信片时间胶囊、24 小时旅人画像光环、23 枚分级勋章与年度故事海报；支持 `.sealpack` 全量/轻量离线同步包与同 Wi-Fi 扫码直传，每次导入强制弹出并排覆盖差异确认窗并自动保存本地回滚快照。 |

---

## 快速下载与跨端同步

前往 **[Releases 页面](https://github.com/suirinx/atlas-seal/releases/latest)** 下载最新多端成品（亦可直接阅读 [v1.0.1 中文发布说明](docs/releases/v1.0.1/RELEASE_NOTES_zh.md)）：

| 平台 | 产物文件名 | 说明 |
| :--- | :--- | :--- |
| **Windows（安装版）** | `AtlasSeal-Setup-1.0.1.exe` | x64 NSIS 向导安装包，锁定全部 5/5 Electron Fuses |
| **Windows（便携版）** | `AtlasSeal-1.0.1-portable.exe` | 免安装单文件便携版，即点即用 |
| **macOS（Apple Silicon）** | `AtlasSeal-1.0.1-arm64.dmg` | Apple Silicon (M1–M4) 原生包，Metal GPU 加速，锁定 5/5 Electron Fuses |
| **macOS（Intel）** | `AtlasSeal-1.0.1-x64.dmg` | Intel Mac 原生包，锁定 5/5 Electron Fuses |
| **Android** | `AtlasSeal-1.0.1-release.apk` | Android 正式 RSA-4096 v2+v3 签名包，R8 裁剪，16 KB 页对齐 |
| **完整性校验** | `SHA256SUMS.txt` · `receipt.json` | 全产物 SHA-256 校验清单与机器可验证构建回执 |

> **macOS 首次安装放行指南**
>
> 星篆是零成本（`$0`）纯开源项目，macOS 安装包采用透明的 GitHub Actions 原生构建与严格 Ad-Hoc 签名，未购买付费 Apple Developer ID 商业公证证书。打开 `.dmg` 并将 `AtlasSeal.app` 拖入「应用程序」后，如系统提示“已损坏”或“无法验证开发者”，先按 `SHA256SUMS.txt` 校验哈希，然后在终端执行一行命令清除下载隔离标记即可正常启动：
>
> ```bash
> xattr -cr /Applications/AtlasSeal.app
> ```

> **Windows ↔ macOS ↔ Android 跨端覆盖同步流程**
> 1. 在任意一端打开 **同步中心**，选择导出 `.sealpack`（支持全量含图 / 轻量无图及可选 AES-256-GCM 加密口令），或使用 **同 Wi-Fi 扫码直传**；
> 2. 在另一端选择导入文件或扫码接收，系统会先校验完整性并弹出**并排覆盖差异确认窗**，清晰对比双方足迹、印章、签证、照片及留底文件数量；
> 3. 执行覆盖前系统会自动保存一份本地 `pre-import` 应急回滚快照，万一导入错误可一键完整还原。

---

## 隐私与安全设计

- **零云端与桌面零外连**：Electron 正式包渲染进程强制 `connect-src 'none'`，内置矢量地图、200 张实景摄影与 gzip 压缩单核离线 OCR 全部 100% 本地离线运行，绝无后台静默联网。
- **手动检查更新与强制 SHA-256 校验**：设置页内置可选「手动检查更新」，仅在用户主动点击时由桌面主进程或 Android 原生 HTTPS 客户端访问 GitHub Releases（严格域名与跳转白名单），支持 Windows/macOS/Android 直下安装包并在落盘前完成恒定时间 SHA-256 校验，校验不通过立即自动清理临时文件。
- **独立 PIN 加密签证金库**：采用 Wrapped-DEK 架构（PBKDF2-SHA256 210,000 次迭代 + 16 字节随机盐 + AES-256-GCM 域隔离 AAD）与 24 位一次性恢复密钥；签证敏感字段与留底 PDF/图片原件均密文落盘，支持连续输错退避与 5 分钟闲置自动上锁。
- **全局隐私模式**：一键遮罩页面视图、输入框、弹窗、分享截图与留底文件名；开启期间自动拦截未加密的 `.sealpack` 导出。
- **抗攻击与损坏兜底**：`.sealpack` 解压前校验 ZIP 目录与体积/条目上限并流式防御解压炸弹；局域网直传严格限制 RFC1918 内网、单次 256-bit 请求头令牌与 5 分钟空闲自动停机；本地数据库损坏时自动切换只读并原样隔离原始字节，绝不静默覆盖用户数据。

---

## 本地构建与验证

### 仓库结构

```text
packages/
├── core/        # 纯 TypeScript 领域模型、中英双语词典、200 处必去与地理编目、核心引擎与示例档案
├── storage/     # AtlasSealDataStore 抽象契约、Wrapped-DEK AES-256-GCM 金库加密、IndexedDB/内存实现
├── sync/        # .sealpack 防炸弹 ZIP 与加密编解码、.pfcard 与动态多帧二维码协议、RFC1918 局域网协议
└── ui/          # 共享 React 19 界面、暗夜星金/暖羊皮纸双主题与懒加载业务视图
apps/
├── web/         # Vite 8 Web 与 Capacitor SPA 外壳、本地离线资源、Playwright / axe-core 无障碍 E2E
├── desktop/     # 安全加固 Electron 45 Windows 与 macOS 桌面端（node:sqlite WAL、局域网直传、离线 OCR、5/5 Fuses）
└── mobile/      # Capacitor 8 Android 端（compileSdk 36、Edge-to-Edge、R8、按需单次 GPS、16 KB 对齐）
```

### 常用命令

```powershell
npm install
npm run verify:l1               # 快速门禁：安全守卫 + 6 工作区类型检查 + Vitest 单元测试
npm run verify:l2               # 功能门禁：L1 + Web/桌面构建 + Playwright E2E + 体积预算校验
npm run verify:l3               # 发布门禁：L2 + 5/5 Fuses 打包 + Step 0 探针 + NSIS/便携版 EXE
npm run check:budgets           # 校验 20 项包体、OCR、ASAR、EXE 与 APK 性能预算
npm run perf:bench              # 运行 3 轮真冷启动、内存与 JS 堆基准测试
npm run sync:mobile             # 构建 Web 产物并同步至 Capacitor 8 Android 工程
```

---

## 许可与开源致谢

- 源代码采用 **[MIT License](LICENSE)** 开源发布。
- 内置 200 张「此生必去」实景摄影均遵循 CC0 / Public Domain / CC-BY 自由协议，逐条作者与来源署名详见 [THIRD_PARTY_MEDIA_LICENSES.md](THIRD_PARTY_MEDIA_LICENSES.md)。
