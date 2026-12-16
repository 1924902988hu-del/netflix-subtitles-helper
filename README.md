# Netflix Subtitles Helper (Netflix 中文字幕助手)

> 一个轻量、零依赖的 Chrome / Edge 扩展程序（Manifest V3）：在 Netflix 全屏播放时一键外挂本地 `.srt` / `.ass` / `.ssa` / `.vtt` 精校中文字幕，找不到现成字幕时也可随时切换为 AI 实时语境意译。
>
> A lightweight, zero-dependency Chrome/Edge extension (Manifest V3) for mounting local `.srt` / `.ass` / `.ssa` / `.vtt` subtitles onto Netflix with drag-and-drop & live timeline sync, plus optional context-aware real-time AI translation.

---

## ✨ 核心功能 / Features

### 1. 📄 外挂本地精校字幕（默认主力模式）
- **直接拖入即用**：播放 Netflix 电影时，把下载好的字幕文件直接拖进视频画面松手即可加载（也可在扩展弹窗内点击选择）。
- **多格式 & 自动防乱码**：支持 `.srt` / `.ass` / `.ssa` / `.vtt`，自动识别 `UTF-8`、`UTF-16` 以及国内字幕站常见的 `GBK / GB18030` 编码，彻底告别中文乱码，并自动清理 ASS 特效标签。
- **看片实时对轴**：支持快捷键随时微调时间轴偏移，轻松对齐不同片源版本。
- **原生全屏支持**：全屏播放时字幕自动跟随显示。

### 2. 🤖 AI 实时语境翻译（找不到现成字幕时的备用模式）
- 支持 **Google Gemini**（默认 `gemini-2.5-flash`）、**DeepSeek**（`deepseek-chat`）、**OpenAI**（`gpt-4o-mini`）、任意 **OpenAI 兼容接口**（如 OpenRouter），以及免 Key 的免费机翻兜底。
- **上下文意译 + 本地缓存**：自动携带前 4 句台词上下文保持人称与语气连贯，内置 800 条会话级 LRU 缓存减少重复请求。
- **隐私安全**：API Key 仅保存在本机浏览器的 `chrome.storage.local` 中，不经过任何第三方中转服务器。

### 3. 🎨 影院级外观自定义
- 支持 **仅看中文** / **中英双语对照** 两种显示模式；
- 自由调节字号（`18px` – `46px`）、距底部高度（`4%` – `26%`）以及三种影院字幕配色（纯白 / 暖黄 / 冰蓝）。

---

## 🚀 安装方法 / Installation

1. 下载本仓库代码（点击页面右上角 `Code` → `Download ZIP` 并解压，或使用 `git clone`）：
   ```bash
   git clone https://github.com/1924902988hu-del/netflix-subtitles-helper.git
   ```
2. 在 Chrome / Edge 地址栏打开 `chrome://extensions/`（或 `edge://extensions/`）；
3. 打开右上角的 **「开发者模式 / Developer mode」**；
4. 点击 **「加载已解压的扩展程序 / Load unpacked」**，选择刚刚解压/克隆的文件夹即可完成安装。

---

## ⌨️ 看片快捷键 / Keyboard Shortcuts

| 快捷键 (macOS / Windows) | 功能说明 |
| :--- | :--- |
| `Option + T` / `Alt + T` | 随时开启 / 暂停外挂字幕显示 |
| `G` | 字幕提前 **0.5 秒** |
| `H` | 字幕延后 **0.5 秒** |
| `Shift + G` / `Shift + H` | 精细微调 **±0.1 秒** |

---

## 📁 项目结构 / Project Structure

```text
netflix-subtitles-helper/
├── manifest.json     # Chrome Manifest V3 扩展配置
├── content.js        # 字幕解析（SRT/ASS/VTT + 编码自动识别）、拖放监听与全屏渲染
├── content.css       # 影院字幕覆盖层与拖放提示样式
├── background.js     # AI 语境翻译请求与 LRU 缓存 Service Worker
├── popup.html        # 扩展设置弹窗界面
├── popup.css         # 弹窗样式
├── popup.js          # 弹窗交互与配置持久化
└── icons/            # 扩展图标（16 / 48 / 128px）
```

---

## ⚠️ 免责声明 / Disclaimer

- 本扩展仅用于改善个人观看流媒体时的字幕体验，**不包含也不提供任何受版权保护的影视或字幕文件**。
- 使用 AI 实时翻译模式时，需自行填写对应服务商的 API Key；所有密钥仅存于本地浏览器，请遵守各平台服务条款。

## 📄 开源协议 / License

本项目基于 [MIT License](LICENSE) 开源。
