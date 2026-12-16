# Netflix Subtitles Helper (Netflix 字幕助手) v2.0

> **English** | [简体中文](#-中文说明)
>
> A lightweight, zero-dependency Chrome / Edge extension (Manifest V3) to mount local `.srt` / `.ass` / `.ssa` / `.vtt` subtitles **or entire `.zip` subtitle archives (no unzip needed)** directly onto Netflix with drag-and-drop & live timeline sync — plus real-time context-aware AI translation across **13+ model providers** (cloud & local free models) into **14+ target languages**.

---

## ✨ Key Features (v2.0)

- 📦 **Direct `.zip` & Subtitle Drag-and-Drop (No Unzip Needed)**
  - Drop any `.srt`, `.ass`, `.ssa`, `.vtt`, or downloaded **`.zip` archive** directly onto the Netflix video player.
  - Multi-file `.zip` packs (e.g. bilingual vs monolingual, or full-season packs) pop up a clean **in-player subtitle selector** (works in fullscreen too!) with instant search and smart tags (`Bilingual`, `CHS`, `CHT`, `ASS`, `SRT`).
  - Automatic encoding detection (`UTF-8`, `UTF-16`, `GBK / GB18030`) for both subtitle contents and legacy ZIP filenames — zero garbled characters.
- 🤖 **Open to Any AI Model + One-Click "Fetch Models" + Local Free Models**
  - **Built-in Providers**: Google Gemini, Anthropic Claude, OpenRouter (hundreds of models with one key), DeepSeek, OpenAI, Groq (ultra-low latency), xAI Grok, SiliconFlow, Alibaba Qwen, Custom OpenAI-compatible endpoints, plus **Ollama** & **LM Studio** for 100% free local inference.
  - **One-Click Model List Fetching**: Fetch all available models under your account/server with one click, or freely type any model ID. Each provider remembers its own API Key, endpoint, and model independently.
  - **Side-by-Side Dialogue Comparison**: Enter any tricky movie line and test multiple models to compare translation nuance and latency (`ms`) right inside the popup.
- 🌍 **14+ Target Languages & Auto Bilingual UI (`English` / `中文`)**
  - Translate any Netflix show (English, Japanese, Korean, Spanish, etc.) into **Simplified Chinese, Traditional Chinese (HK/TW idioms), English, Japanese, Korean, Spanish, French, German, Portuguese, Russian, Vietnamese, Thai, Arabic, Indonesian**, or **any custom language** (e.g., Spoken Cantonese, Italian).
  - Extension UI automatically adapts to your browser language (`English` / `中文`) with a 1-click toggle in the header.
- ⏱ **Live Timeline Sync & Cinema Styling**
  - Nudge subtitle timing while watching with `G` (`+0.5s` earlier) and `H` (`-0.5s` later), or hold `Shift` for `±0.1s` fine-tuning.
  - Dual bilingual or single-language mode, customizable font size, bottom offset, and cinema color presets.

## 🚀 Installation

1. Clone or download this repository (`Code` → `Download ZIP` and unzip):
   ```bash
   git clone https://github.com/1924902988hu-del/netflix-subtitles-helper.git
   ```
2. Open `chrome://extensions/` (or `edge://extensions/`);
3. Enable **Developer mode** in the top-right corner;
4. Click **Load unpacked** and select the project folder.

## ⌨️ Keyboard Shortcuts

| Shortcut (macOS / Windows) | Action |
| :--- | :--- |
| `Option + T` / `Alt + T` | Toggle subtitle overlay ON / OFF |
| `G` | Advance local subtitle by **+0.5s** (show earlier) |
| `H` | Delay local subtitle by **-0.5s** (show later) |
| `Shift + G` / `Shift + H` | Fine-tune subtitle offset by **±0.1s** |
| `Esc` | Close in-player `.zip` subtitle selector |

---

## 🇨🇳 中文说明

一个轻量、零第三方依赖的 Chrome / Edge 扩展程序（Manifest V3）：支持把 `.srt` / `.ass` / `.vtt` 字幕或整包 **`.zip` 压缩包（免解压）**直接拖进 Netflix 画面挂载并实时对轴；找不到现成字幕时，也可任选全球云端或本地免费 AI 模型，实时语境意译为 **14+ 种语言**。

### 核心亮点
1. **📦 `.zip` 字幕包直接拖入画面（免解压选集）**
   - 从 SubHD / 伪射手 / OpenSubtitles 下载的 `.zip` 不用先解压，直接拖进 Netflix 播放画面，自动弹出全屏兼容的选集卡片（支持搜集数、自动标注 `双语` / `简中` / `繁中`），点选即看；单文件压缩包更是秒级自动加载。
   - 同时对压缩包内文件名与字幕正文做 `UTF-8 / UTF-16 / GB18030 (GBK)` 智能解码，彻底告别中文乱码。
2. **🤖 全模型开放 + 一键拉取可用模型 + 本地免费模型**
   - 原生支持 **Google Gemini、Anthropic Claude、OpenRouter、DeepSeek、OpenAI、Groq（超低延迟）、xAI Grok、硅基流动、通义千问、自定义 OpenAI 兼容接口**，以及免填 Key 的 **Ollama / LM Studio 本地模型** 和免费翻译兜底。
   - 各服务商独立记住各自的 API Key 与模型配置；点击 **「🔄 拉取模型」** 即可自动列出账号下所有可用模型，也支持自由手填任意新模型名。
   - 内置 **试译对比台**：可自定义输入任意电影台词，切换不同模型一键试译，同屏直观对比各模型的翻译韵味与响应速度（ms）。
3. **🌍 14+ 种目标语言互译 & 界面中/英双语**
   - 支持翻成 **简体中文、繁體中文（地道港台影视用词）、英语、日语、韩语、西语、法语、德语、葡语、俄语、越南语、泰语、阿拉伯语、印尼语**，以及 **自由输入任意语言**（如“粤语口语”）。
   - 插件界面按浏览器语言自动切换中/英文，也可点击右上角 `EN / 中文` 一键切换。

### 安装步骤
1. 点击本页右上角 `Code` → `Download ZIP` 下载并解压（或 `git clone`）；
2. 浏览器打开 `chrome://extensions/`，开启右上角 **「开发者模式」**；
3. 点击左上角 **「加载已解压的扩展程序」**，选中解压后的文件夹即可。

---

## 📁 Project Structure

```text
netflix-subtitles-helper/
├── manifest.json     # Chrome Manifest V3 configuration (i18n enabled)
├── _locales/         # Chrome WebExtension locales (en & zh_CN)
├── zip-utils.js      # Zero-dependency ZIP Central Directory parser & GBK/UTF-8 decoder
├── content.js        # Subtitle parsers, drag-and-drop, in-player ZIP picker & overlay
├── content.css       # Cinema subtitle overlay & fullscreen ZIP modal styles
├── background.js     # Multi-provider AI translation, model list fetcher & LRU cache
├── popup.html        # Bilingual settings & model comparison popup
├── popup.css         # Popup styles
├── popup.js          # Per-provider state, live model fetching & comparison controller
└── icons/            # Extension icons (16 / 48 / 128px)
```

## ⚠️ Disclaimer & Privacy

- API keys are stored **exclusively locally** in your browser's `chrome.storage.local` and are sent directly to your chosen model provider.
- This project is a playback utility and **does not host, bundle, or distribute any copyrighted media or subtitle files**.

## 📄 License

Released under the [MIT License](LICENSE).
