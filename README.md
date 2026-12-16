# Netflix Subtitles Helper (Netflix 字幕助手) v2.1

> **English** | [简体中文](#-中文说明)
>
> A lightweight, zero-dependency Chrome / Edge extension (Manifest V3) to mount local `.srt` / `.ass` / `.ssa` / `.vtt` subtitles **or entire `.zip` subtitle archives (no unzip needed)** onto Netflix — OR **automatically capture & batch pre-translate the entire movie ahead of time** into **14+ languages** using **any cloud or local AI model** with **0ms playback latency** and **1-click bilingual `.SRT` export**.

---

## ✨ Key Features (v2.1)

- ⚡ **Whole-Movie Batch Pre-Translation (0ms Latency, Even on Big Models!)**
  - Passively captures Netflix's full native TTML / WebVTT subtitle track as soon as playback starts (or batch-translates any imported foreign `.srt` / `.ass` / `.zip`).
  - **Playhead-First Concurrent Pipeline**: Prioritizes the scene around your current playback timestamp first (ready in ~2 seconds, even if you seek mid-movie!), while translating the rest of the entire movie in 20-line scene batches in the background.
  - **Anti-Misalignment `[#ID]` Protocol & 80% Lower Token Cost**: Translating 20 lines per scene batch preserves speaker tone, pronouns, and jokes across dialogue while eliminating per-line lag — and lets you **export the finished Bilingual or Translated `.SRT` file** in one click.
- 📦 **Direct `.zip` & Subtitle Drag-and-Drop (No Unzip Needed)**
  - Drop any `.srt`, `.ass`, `.ssa`, `.vtt`, or downloaded **`.zip` archive** directly onto the Netflix video player.
  - Multi-file `.zip` packs pop up a fullscreen-ready **in-player subtitle selector** with instant search and smart tags (`Bilingual`, `CHS`, `CHT`, `ASS`, `SRT`), plus automatic `UTF-8` / `UTF-16` / `GBK (GB18030)` & `ZIP64` decoding.
- 🤖 **Open to Any AI Model + One-Click "Fetch Models" + Local Free Models**
  - **Built-in Providers**: Google Gemini, Anthropic Claude, OpenRouter, DeepSeek, OpenAI, Groq, xAI Grok, SiliconFlow, Alibaba Qwen, Custom OpenAI-compatible APIs, plus **Ollama** & **LM Studio** for 100% free zero-config local inference.
  - **One-Click Model Fetching & Speed Rating**: Automatically lists all models under your account with `⚡` / `🐢` latency tags, remembers configs independently per provider, and includes a side-by-side dialogue comparison tester.
- 🌍 **14+ Target Languages & Auto Bilingual UI (`English` / `中文`)**
  - Translate any Netflix show into **Simplified Chinese, Traditional Chinese (HK/TW idioms), English, Japanese, Korean, Spanish, French, German, Portuguese, Russian, Vietnamese, Thai, Arabic, Indonesian**, or **any custom language** (e.g. Spoken Cantonese, Italian).

## 🚀 Installation

1. Download the latest release ZIP from [Releases](https://github.com/1924902988hu-del/netflix-subtitles-helper/releases) (or `git clone https://github.com/1924902988hu-del/netflix-subtitles-helper.git`) and unzip;
2. Open `chrome://extensions/` (or `edge://extensions/`);
3. Enable **Developer mode** in the top-right corner;
4. Click **Load unpacked** and select the unzipped folder.

## ⌨️ Keyboard Shortcuts

| Shortcut (macOS / Windows) | Action |
| :--- | :--- |
| `Option + T` / `Alt + T` | Toggle subtitle overlay ON / OFF |
| `G` | Advance subtitle timing by **+0.5s** (show earlier) |
| `H` | Delay subtitle timing by **-0.5s** (show later) |
| `Shift + G` / `Shift + H` | Fine-tune subtitle offset by **±0.1s** |
| `Esc` | Close in-player `.zip` subtitle selector |

---

## 🇨🇳 中文说明

一个轻量、零第三方依赖的 Chrome / Edge 扩展程序（Manifest V3）：支持把 `.srt` / `.ass` / `.vtt` 字幕或整包 **`.zip` 压缩包（免解压）**直接拖进 Netflix 画面挂载；开启 AI 模式时，更能**自动截获整部电影的完整原文字幕轨并在后台提前批量翻完全片**——哪怕使用旗舰大模型或本地免费模型，看片也能做到 **全程 0 延迟贴嘴型**，翻完还能**一键导出双语 `.srt` 字幕文件**。

### 核心亮点
1. **⚡ 整片提前批量 AI 翻译（慢模型也 0 延迟 + 一键导出 `.SRT`）**
   - 打开 Netflix 播放页开启任意原文字幕（如 English），插件自动无感截获整部影片完整字幕轨（同样支持对本地导入的外语 `.srt/.ass/.zip` 一键整片翻译）。
   - **播放位置优先调度**：从你当前观看的时间点优先开翻（首段约 2 秒即就绪，中途拖动进度条也会自动跳到新位置优先翻译），后台双通道按 20 句一场戏批量翻完全片，上下文台词更连贯、Token 更省，且通过 `[#ID]` 编号强校验杜绝串行错位。
   - 翻完（或翻译途中）可在弹窗内一键点击 **「💾 导出双语 .SRT」** 或 **「💾 导出译文 .SRT」** 永久保存到本地。
2. **📦 `.zip` 字幕包直接拖入画面（免解压选集）**
   - 字幕站下载的 `.zip` 直接拖进 Netflix 画面即可弹窗点选（支持全屏与集数筛选），自动识别 `UTF-8 / UTF-16 / GB18030 (GBK)` 与 `ZIP64`，彻底告别乱码。
3. **🤖 全模型开放 + 一键拉取模型 + 本地 Ollama 免配置直连**
   - 原生支持 **Gemini、Claude、OpenRouter、DeepSeek、OpenAI、Groq、xAI Grok、硅基流动、通义千问、自定义接口**，以及零成本的 **Ollama / LM Studio 本地模型**，各家 API Key 独立保存，支持同屏试译对比。
4. **🌍 14+ 种目标语言互译 & 中/英双语界面**
   - 支持简中、繁中（地道港台影视用词）、英、日、韩、西、法、德、葡、俄、越、泰、阿、印尼及任意自定义语言；界面右上角一键切换 `EN / 中文`。

---

## 📁 Project Structure

```text
netflix-subtitles-helper/
├── manifest.json         # Chrome Manifest V3 configuration
├── _locales/             # WebExtension locales (en & zh_CN)
├── rules_local_cors.json # DNR header rule for zero-config local Ollama/LM Studio
├── netflix-hook.js       # Passive MAIN-world Netflix TTML/WebVTT track interceptor
├── zip-utils.js          # Zero-dependency ZIP/ZIP64 parser & GBK/UTF-8 decoder
├── content.js            # Playhead-first whole-movie batch scheduler, parsers & overlay
├── content.css           # Cinema subtitle overlay, progress pill & fullscreen ZIP modal
├── background.js         # Multi-provider AI single & [#ID] batch translation service worker
├── popup.html            # Bilingual settings, batch progress & comparison popup
├── popup.css             # Popup styles
├── popup.js              # Popup state, live progress & SRT export controller
└── icons/                # Extension icons (16 / 48 / 128px)
```

## 📄 License

Released under the [MIT License](LICENSE).
