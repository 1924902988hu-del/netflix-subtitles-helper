# Netflix Subtitles Helper (Netflix 字幕助手) v3.0

[![Version](https://img.shields.io/badge/version-3.0.0-e50914?style=flat-square)](https://github.com/1924902988hu-del/netflix-subtitles-helper/releases)
[![Manifest V3](https://img.shields.io/badge/Chrome_%2F_Edge-Manifest_V3-22222a?style=flat-square)](manifest.json)
[![Dependencies](https://img.shields.io/badge/dependencies-zero-34d399?style=flat-square)](#project-structure)
[![License: MIT](https://img.shields.io/badge/license-MIT-f5c451?style=flat-square)](LICENSE)

> **English** | [简体中文](#-中文说明)
>
> A zero-dependency Chrome & Edge extension (Manifest V3) for cinema-grade subtitles on Netflix. Drag & drop `.srt` / `.ass` / `.vtt` files **or entire `.zip` archives (no unzip needed)** directly onto the video, OR **pre-translate the entire movie ahead of time** into **14+ languages** via **13+ cloud & local AI models** — complete with **automatic character glossary locking**, **IndexedDB persistent 0-token reload cache**, and an **in-player fullscreen `[SUB]` quick control dock**.

![Netflix Subtitles Helper v3.0 Showcase](docs/preview-v3.png)

---

## What's New in v3.0

- **In-Player Fullscreen `[SUB]` Quick Control Dock**
  - Hover over the Netflix player (even in fullscreen) to reveal a subtle `[SUB]` pill in the bottom-right corner. Toggle subtitles, switch between **Local** and **AI Movie**, flip **Single / Bilingual**, nudge sync **`±0.5s`**, scale font **`A- / A+`**, or export **`.SRT`** without ever leaving fullscreen or pausing playback.
- **Automatic Whole-Movie Character & Proper-Noun Glossary**
  - Scans the entire movie's subtitle track in `< 4ms` to extract recurring character and place names, locks canonical translations in parallel with the first sprint batch, and injects the locked glossary into every batch so names stay **100% consistent** from opening credits to finale.
- **`IndexedDB` Persistent Per-Movie Cache (0 Wasted Tokens)**
  - Every translated cue and locked character glossary is saved locally in `IndexedDB` (auto-pruned to the 60 most recent titles). Refreshing the tab, pausing overnight, or rewatching days later restores the entire translated movie in **milliseconds with zero API calls**.
- **Zero-Scroll, Pure-SVG 3-Tab Cinema UI**
  - Re-engineered dark obsidian interface (`Local & ZIP`, `AI Movie`, `Appearance`) with custom `1.6px`-stroke inline SVG iconography, collapsible multi-model latency benchmark lab, and a **live `2.39:1` mini cinema stage** that previews font size, color, bottom position, and bilingual layout in real time.

## Core Capabilities

- **Playhead-First Whole-Movie Pre-Translation (`0ms` Playback Latency)**
  - Passively intercepts Netflix's full TTML / WebVTT track (or pre-translates any imported foreign `.srt` / `.ass` / `.zip`). Translates the scene around your current playhead first (~2s startup, seek-aware), while dual workers finish the rest of the film in `[#ID]`-verified 20-line batches. Export finished **Bilingual** or **Translated `.SRT`** anytime.
- **Direct `.ZIP` Archive & Subtitle Drag-and-Drop**
  - Drop `.srt`, `.ass`, `.ssa`, `.vtt`, or `.zip` packs straight onto Netflix. Includes an in-player episode/track picker with instant search, smart language tags (`Bilingual`, `CHS`, `CHT`, `EN`, `JA`), `ZIP64` support, and automatic `UTF-8` / `UTF-16` / `GB18030 (GBK)` encoding detection.
- **13+ Cloud & Local Free AI Providers + 1-Click Model Fetch**
  - **Cloud**: Google Gemini, Anthropic Claude, OpenRouter, DeepSeek, OpenAI, Groq, xAI Grok, SiliconFlow, Alibaba Qwen, Custom OpenAI-compatible endpoints, plus free Google Translate fallback.
  - **Local Free (No API Key)**: Native zero-CORS connection to **Ollama** (`127.0.0.1:11434`) and **LM Studio** (`127.0.0.1:1234`).
- **14+ Target Languages & Bilingual UI (`EN` / `中文`)**
  - Simplified Chinese, Traditional Chinese (HK/TW cinema phrasing), English, Japanese, Korean, Spanish, French, German, Portuguese, Russian, Vietnamese, Thai, Arabic, Indonesian, plus any custom target language.

## Installation

1. Download `netflix-subtitles-helper-v3.0.0.zip` from [Releases](https://github.com/1924902988hu-del/netflix-subtitles-helper/releases) (or `git clone https://github.com/1924902988hu-del/netflix-subtitles-helper.git`) and unzip.
2. Open `chrome://extensions/` (or `edge://extensions/`).
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and select the unzipped folder.

## Keyboard Shortcuts & Player Controls

| Control / Shortcut | Action |
| :--- | :--- |
| Hover bottom-right **`[SUB]`** | Open fullscreen quick control dock (mode, bilingual, offset, font size, `.SRT` export) |
| `Option + T` / `Alt + T` | Toggle subtitle overlay ON / OFF |
| `G` / `H` | Shift subtitle timing **+0.5s earlier** / **-0.5s later** |
| `Shift + G` / `Shift + H` | Fine-tune subtitle timing by **±0.1s** |
| `Esc` | Close in-player `.zip` selector or `[SUB]` dock popover |

---

## 中文说明

一个轻量、零第三方依赖的 Chrome / Edge 影院级字幕插件（Manifest V3）：既支持把 `.srt` / `.ass` / `.vtt` 或整包 **`.zip` 字幕压缩包（免解压）**直接拖入 Netflix 画面挂载；也支持任选 **13+ 家云端或本机免费 AI 模型**，**自动截获整部影片原文字幕并在后台提前翻完全片**——哪怕使用慢速大模型也能做到 **全程 0 延迟对轴播放**。

### v3.0 全新升级
1. **播放器内嵌全屏 `[SUB]` 悬浮快捷坞**
   - 鼠标在 Netflix 播放画面轻轻一动，右下角即浮现半透明 `[SUB]` 快捷按钮（完美兼容真全屏）。无需退出全屏即可一键开关字幕、切换「本地字幕 / AI 整片」、切换「单语 / 双语对照」、微调时间轴 `±0.5s`、缩放字号 `A- / A+` 以及导出 `.SRT`。
2. **全片角色与专有名词自动术语表锁定**
   - 开翻瞬间毫秒级扫描全片高频角色名与地名，自动建立并锁定全片统一译名表（可在弹窗一键点开查看锁定的角色译名），彻底告别两小时电影前后人名译法不一致。
3. **`IndexedDB` 跨刷新本机持久缓存（0 重复 Token）**
   - 翻译好的整部电影台词与角色术语表自动持久化保存在本机浏览器数据库中。中途刷新网页、关机休息或几天后接着看，**毫秒级直接秒开全片双语字幕，0 Token 重复消耗**。
4. **零滚动三栏纯 SVG 影院级界面 + 实时 `2.39:1` 画面预览舱**
   - 全新「本地字幕 / AI 整片 / 画面样式」三栏分段式架构，全套定制纯 SVG 线性图标；在「画面样式」栏调节字号、颜色、高度与双语模式时，内置微缩影院取景框实时同步预览。
5. **13+ 模型生态与 `.zip` 免解压拖入**
   - 原生支持 **Gemini、Claude、OpenRouter、DeepSeek、OpenAI、Groq、xAI Grok、硅基流动、通义千问、自定义接口** 及本机免费 **Ollama / LM Studio**，一键拉取账号可用模型并内置折叠式多模型测速对比实验室；`.zip` 压缩包拖入画面即可弹窗选集，自动识别 `UTF-8 / UTF-16 / GBK` 与 `ZIP64`。

---

## Project Structure

```text
netflix-subtitles-helper/
├── manifest.json         # Chrome / Edge Manifest V3 (v3.0.0)
├── _locales/             # WebExtension locales (en & zh_CN)
├── rules_local_cors.json # DNR rule enabling zero-config local Ollama & LM Studio
├── netflix-hook.js       # Passive MAIN-world Netflix TTML / WebVTT track interceptor
├── zip-utils.js          # Zero-dependency ZIP / ZIP64 extractor & UTF-8 / GBK decoder
├── content.js            # Playhead-first batch scheduler, glossary miner, overlay & [SUB] dock
├── content.css           # Cinema typography, fullscreen [SUB] dock & ZIP picker modal
├── background.js         # 13+ AI router, [#ID] batch engine, glossary builder & IndexedDB store
├── popup.html            # Zero-scroll 3-tab pure-SVG extension popup
├── popup.css             # Anodized obsidian design system & live 2.39:1 preview stage
├── popup.js              # 3-tab state, glossary inspector, model benchmark & SRT exporter
├── docs/preview-v3.png   # High-DPI showcase preview
└── icons/                # Extension icons (16 / 48 / 128px)
```

## License

Released under the [MIT License](LICENSE).
