// Netflix Subtitles Helper v2.0 - Bilingual Popup Controller
// Supports 13+ AI providers with per-provider saved configs, live model fetching,
// side-by-side multi-model translation comparison, 14+ target languages, and .zip subtitle extraction.

const DEFAULT_SETTINGS = {
  enabled: true,
  mode: "local", // local | ai
  preTranslateMovie: true,
  uiLang: "auto", // auto | zh | en
  targetLang: "zh-CN",
  customTargetLang: "",
  provider: "gemini",
  apiKey: "",
  apiBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
  model: "gemini-2.5-flash",
  providerConfigs: {}, // { [provider]: { apiKey, model, apiBaseUrl, fetchedModels } }
  displayMode: "zh_only",
  fontSize: 30,
  bottomOffset: 10,
  textColor: "#FFFFFF",
  styleHint: "natural",
  fallbackToGoogle: true,
  timeOffset: 0
};

const PRESETS = {
  gemini: {
    label: "Gemini",
    model: "gemini-2.5-flash",
    apiBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    requiresKey: true,
    showBaseUrl: false,
    suggestions: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.5-pro", "gemini-2.0-flash"]
  },
  anthropic: {
    label: "Claude",
    model: "claude-haiku-4-5",
    apiBaseUrl: "https://api.anthropic.com/v1",
    requiresKey: true,
    showBaseUrl: false,
    suggestions: ["claude-haiku-4-5", "claude-sonnet-4-5", "claude-3-5-haiku-latest", "claude-3-7-sonnet-latest"]
  },
  openrouter: {
    label: "OpenRouter",
    model: "google/gemini-2.5-flash",
    apiBaseUrl: "https://openrouter.ai/api/v1",
    requiresKey: true,
    showBaseUrl: false,
    suggestions: [
      "google/gemini-2.5-flash",
      "anthropic/claude-3.5-haiku",
      "deepseek/deepseek-chat-v3-0324",
      "openai/gpt-4o-mini",
      "meta-llama/llama-3.3-70b-instruct"
    ]
  },
  deepseek: {
    label: "DeepSeek",
    model: "deepseek-chat",
    apiBaseUrl: "https://api.deepseek.com/v1",
    requiresKey: true,
    showBaseUrl: false,
    suggestions: ["deepseek-chat", "deepseek-reasoner"]
  },
  openai: {
    label: "OpenAI",
    model: "gpt-4o-mini",
    apiBaseUrl: "https://api.openai.com/v1",
    requiresKey: true,
    showBaseUrl: false,
    suggestions: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1-nano", "gpt-4o"]
  },
  groq: {
    label: "Groq",
    model: "llama-3.3-70b-versatile",
    apiBaseUrl: "https://api.groq.com/openai/v1",
    requiresKey: true,
    showBaseUrl: false,
    suggestions: ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "gemma2-9b-it"]
  },
  xai: {
    label: "xAI Grok",
    model: "grok-3-mini",
    apiBaseUrl: "https://api.x.ai/v1",
    requiresKey: true,
    showBaseUrl: false,
    suggestions: ["grok-3-mini", "grok-3-fast", "grok-2-latest"]
  },
  siliconflow: {
    label: "SiliconFlow",
    model: "Qwen/Qwen2.5-7B-Instruct",
    apiBaseUrl: "https://api.siliconflow.cn/v1",
    requiresKey: true,
    showBaseUrl: false,
    suggestions: ["Qwen/Qwen2.5-7B-Instruct", "Qwen/Qwen2.5-32B-Instruct", "deepseek-ai/DeepSeek-V3"]
  },
  qwen: {
    label: "Qwen",
    model: "qwen-plus",
    apiBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    requiresKey: true,
    showBaseUrl: false,
    suggestions: ["qwen-plus", "qwen-turbo", "qwen-max"]
  },
  ollama: {
    label: "Ollama",
    model: "qwen2.5:7b",
    apiBaseUrl: "http://127.0.0.1:11434/v1",
    requiresKey: false,
    showBaseUrl: true,
    suggestions: ["qwen2.5:7b", "qwen2.5:14b", "llama3.2:latest", "gemma2:9b"]
  },
  lmstudio: {
    label: "LM Studio",
    model: "local-model",
    apiBaseUrl: "http://127.0.0.1:1234/v1",
    requiresKey: false,
    showBaseUrl: true,
    suggestions: ["local-model"]
  },
  custom: {
    label: "Custom API",
    model: "gpt-4o-mini",
    apiBaseUrl: "https://api.openai.com/v1",
    requiresKey: false,
    showBaseUrl: true,
    suggestions: ["gpt-4o-mini"]
  },
  google_free: {
    label: "Google Free",
    model: "google-gtx",
    apiBaseUrl: "https://translate.googleapis.com",
    requiresKey: false,
    showBaseUrl: false,
    suggestions: ["google-gtx"]
  }
};

const I18N = {
  zh: {
    appTitle: "Netflix 字幕助手",
    shortcutToggle: "看片按",
    shortcutToggle2: "随时开关",
    tabLocal: "📄 外挂本地字幕 / ZIP",
    tabAi: "🤖 AI 多语实时翻译",
    localSectionTitle: "导入本地字幕文件或 .ZIP 压缩包（免解压）",
    pickFileBtn: "📂 选择字幕文件或 .zip 压缩包",
    dropTipHtml: "💡 更省事：直接把字幕或整个 <b>.zip 压缩包</b>拖进 Netflix 画面即可！",
    openScreenPicker: "画面弹窗选集",
    offsetTitle: "⏱ 时间轴微调",
    offsetPlus2: "提前 2s",
    offsetPlus05: "提前 0.5s",
    offsetReset: "归零",
    offsetMinus05: "延后 0.5s",
    offsetMinus2: "延后 2s",
    offsetShortcutTip: "看片快捷键：<kbd>G</kbd> 提前 0.5s，<kbd>H</kbd> 延后 0.5s（配 <kbd>Shift</kbd> 微调 0.1s）",
    sitesLabel: "字幕站：",
    removeSubBtn: "移除字幕",
    translateLocalBtn: "🤖 这份是外语字幕？一键用 AI 批量翻译整部字幕",
    aiSectionTitle: "全模型开放 · 整片提前批量翻译（0 延迟看片）",
    preTranslateToggle: "⚡ 自动提前批量翻译整部影片（慢模型也 0 延迟）",
    startBatchBtn: "🚀 立即翻译整部影片",
    exportBilingualBtn: "💾 导出双语 .SRT",
    exportTargetBtn: "💾 导出译文 .SRT",
    targetLangLabel: "翻译目标语言",
    optCustomLang: "✍️ 自定义语言...",
    customLangLabel: "输入目标语言名称",
    customLangPlaceholder: "如：粤语口语 / Italiano / हिन्दी",
    styleLabel: "台词风格",
    styleNatural: "电影自然口语",
    styleConcise: "简短精炼速读",
    providerLabel: "AI 服务商 / 模型来源",
    toggleUrlBtn: "自定义接口地址",
    grpCloud: "☁️ 主流云端模型",
    grpLocal: "💻 本地免费模型（免填 Key）",
    grpOther: "🔧 自定义接口与免费兜底",
    optCustomProvider: "自定义 OpenAI 兼容接口",
    optGoogleFree: "Google 免费翻译（免 Key 备用）",
    apiKeyRequiredHint: "仅存本机 · 各服务商独立记住",
    apiKeyOptionalHint: "本地/自定义服务可留空",
    apiKeyPlaceholder: "粘贴当前服务商的 API Key...",
    apiKeyOptionalPlaceholder: "无需 Key（如有鉴权也可填）",
    modelLabel: "模型名称（可手填或一键拉取）",
    fetchModelsBtn: "🔄 拉取模型",
    fetchingModelsBtn: "拉取中...",
    baseUrlLabel: "接口地址 (Base URL)",
    fallbackLabel: "AI 超时或报错时自动用免费翻译兜底",
    sampleLabel: "🧪 试译台词（切不同模型点试译即可同屏对比）",
    clearCompare: "清空对比",
    saveBtn: "保存设置",
    testBtn: "⚡ 试译对比",
    visualSectionTitle: "字幕外观",
    displayModeLabel: "显示模式",
    modeTargetOnly: "仅看目标译文",
    modeBilingual: "双语上下对照",
    colorLabel: "字幕颜色",
    fontSizeLabel: "字幕字号",
    bottomOffsetLabel: "字幕距底部高度",
    footerTip: "支持全屏 · 自动识别 UTF-8 / GBK · 免解压 ZIP",
    clearCacheBtn: "清 AI 缓存"
  },
  en: {
    appTitle: "Netflix Subtitles Helper",
    shortcutToggle: "Press",
    shortcutToggle2: "to toggle",
    tabLocal: "📄 Local File / ZIP",
    tabAi: "🤖 Real-Time AI",
    localSectionTitle: "LOAD LOCAL SUBTITLE OR .ZIP ARCHIVE (NO UNZIP NEEDED)",
    pickFileBtn: "📂 Load .srt / .ass / .vtt / .zip",
    dropTipHtml: "💡 Tip: Drag & drop any subtitle or <b>.zip archive</b> directly onto Netflix!",
    openScreenPicker: "On-screen picker",
    offsetTitle: "⏱ Timeline Sync Offset",
    offsetPlus2: "+2s Early",
    offsetPlus05: "+0.5s",
    offsetReset: "Reset",
    offsetMinus05: "-0.5s",
    offsetMinus2: "-2s Late",
    offsetShortcutTip: "Hotkeys: <kbd>G</kbd> +0.5s earlier, <kbd>H</kbd> -0.5s later (hold <kbd>Shift</kbd> for 0.1s)",
    sitesLabel: "Subtitles:",
    removeSubBtn: "Remove",
    translateLocalBtn: "🤖 Foreign subtitle? Pre-translate entire file with AI",
    aiSectionTitle: "ANY AI MODEL · FULL-MOVIE PRE-TRANSLATION (0ms LATENCY)",
    preTranslateToggle: "⚡ Auto pre-translate full movie (0ms even on big models)",
    startBatchBtn: "🚀 Translate Full Movie Now",
    exportBilingualBtn: "💾 Export Bilingual .SRT",
    exportTargetBtn: "💾 Export Translated .SRT",
    targetLangLabel: "Translate To",
    optCustomLang: "✍️ Custom language...",
    customLangLabel: "Custom Target Language",
    customLangPlaceholder: "e.g. Cantonese, Italiano, Hindi...",
    styleLabel: "Dialogue Style",
    styleNatural: "Natural Cinema",
    styleConcise: "Concise & Fast",
    providerLabel: "AI Provider",
    toggleUrlBtn: "Custom Endpoint",
    grpCloud: "☁️ Cloud AI Providers",
    grpLocal: "💻 Local Free Models (No API Key)",
    grpOther: "🔧 Custom & Free Fallback",
    optCustomProvider: "Custom OpenAI-Compatible API",
    optGoogleFree: "Google Translate (Free / No Key)",
    apiKeyRequiredHint: "Stored locally per provider",
    apiKeyOptionalHint: "Optional for local/custom servers",
    apiKeyPlaceholder: "Paste API Key for this provider...",
    apiKeyOptionalPlaceholder: "No API Key needed (optional)",
    modelLabel: "Model ID (type any or fetch list)",
    fetchModelsBtn: "🔄 Fetch Models",
    fetchingModelsBtn: "Fetching...",
    baseUrlLabel: "API Base URL",
    fallbackLabel: "Auto-fallback to free translator on timeout/error",
    sampleLabel: "🧪 Test Dialogue (switch models & click Test to compare)",
    clearCompare: "Clear",
    saveBtn: "Save Settings",
    testBtn: "⚡ Test & Compare",
    visualSectionTitle: "SUBTITLE APPEARANCE",
    displayModeLabel: "Display Mode",
    modeTargetOnly: "Translation Only",
    modeBilingual: "Bilingual (Dual)",
    colorLabel: "Text Color",
    fontSizeLabel: "Font Size",
    bottomOffsetLabel: "Bottom Position",
    footerTip: "Fullscreen ready · UTF-8/GBK auto-detect · Direct .ZIP",
    clearCacheBtn: "Clear Cache"
  }
};

const $ = (id) => document.getElementById(id);

let currentMode = "local";
let currentUiLang = "zh"; // resolved 'zh' or 'en'
let uiLangSetting = "auto";
let selectedColor = "#FFFFFF";
let currentOffset = 0;
let activeProvider = "gemini";
let providerConfigs = {};
let forceShowBaseUrl = false;
let compareHistory = []; // [{ providerLabel, model, targetLabel, ms, translation }]

function resolveUiLang(pref) {
  if (pref === "zh") return "zh";
  if (pref === "en") return "en";
  return (navigator.language || "en").toLowerCase().startsWith("zh") ? "zh" : "en";
}

function t(zh, en) {
  return currentUiLang === "zh" ? zh : en;
}

function applyUiLanguage() {
  const dict = I18N[currentUiLang] || I18N.en;
  document.documentElement.lang = currentUiLang === "zh" ? "zh-CN" : "en";
  $("uiLangBtn").textContent = currentUiLang === "zh" ? "EN" : "中文";

  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) {
      el.textContent = dict[key];
    }
  });

  $("dropTipHtml").innerHTML = dict.dropTipHtml;
  $("offsetShortcutTip").innerHTML = dict.offsetShortcutTip;
  $("optCustomLang").textContent = dict.optCustomLang;
  $("customTargetLang").placeholder = dict.customLangPlaceholder;
  $("grpCloud").label = dict.grpCloud;
  $("grpLocal").label = dict.grpLocal;
  $("grpOther").label = dict.grpOther;
  $("optCustomProvider").textContent = dict.optCustomProvider;
  $("optGoogleFree").textContent = dict.optGoogleFree;

  // Subtitle sites localized for ZH vs global EN users
  const sitesWrap = $("sitesLinksWrap");
  sitesWrap.innerHTML = "";
  const sites =
    currentUiLang === "zh"
      ? [
          { name: "SubHD", url: "https://subhd.tv" },
          { name: "伪射手网", url: "https://assrt.net" },
          { name: "字幕库", url: "https://zimuku.org" }
        ]
      : [
          { name: "OpenSubtitles", url: "https://www.opensubtitles.com" },
          { name: "Subdl", url: "https://subdl.com" },
          { name: "SubHD", url: "https://subhd.tv" }
        ];
  sites.forEach((s) => {
    const a = document.createElement("a");
    a.href = s.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.className = "site-link";
    a.textContent = s.name;
    sitesWrap.appendChild(a);
  });

  renderOffset(currentOffset);
  updateProviderFieldsUI(activeProvider);
  refreshLocalSubtitleStatus();
  refreshBatchTranslationStatus();
}

function showAiStatus(kind, text) {
  const box = $("statusBox");
  if (!text) {
    box.className = "status-box hidden";
    box.textContent = "";
    return;
  }
  box.className = `status-box ${kind}`;
  box.textContent = text;
}

function renderOffset(val) {
  currentOffset = Math.round((Number(val) || 0) * 10) / 10;
  const sign = currentOffset > 0 ? "+" : "";
  const label =
    currentOffset > 0
      ? t("提前", "early")
      : currentOffset < 0
        ? t("延后", "late")
        : t("同步", "synced");
  $("offsetVal").textContent = `${sign}${currentOffset.toFixed(1)}s (${label})`;
}

function setMode(mode, save = true) {
  currentMode = mode === "ai" ? "ai" : "local";
  document.querySelectorAll(".mode-tab").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === currentMode);
  });
  $("panel-local").classList.toggle("hidden", currentMode !== "local");
  $("panel-ai").classList.toggle("hidden", currentMode !== "ai");
  if (save) {
    chrome.storage.local.set({ mode: currentMode });
  }
}

function updateTargetLangUI() {
  const isCustom = $("targetLang").value === "custom";
  $("customLangField").classList.toggle("hidden", !isCustom);
}

function formatModelOptionLabel(modelId) {
  const s = String(modelId).toLowerCase();
  if (/(reasoner|[-_/]r1\b|qwq|\bo1\b|\bo3\b|\bo4\b|thinking)/.test(s)) {
    return `🐢 ${modelId} (${t("推理模型·较慢", "Reasoning·Slow")})`;
  }
  if (/(flash|haiku|mini|nano|instant|turbo|fast|lite|7b|8b)/.test(s)) {
    return `⚡ ${modelId}`;
  }
  return modelId;
}

function populateModelChoices(provider, fetchedModels = []) {
  const preset = PRESETS[provider] || PRESETS.custom;
  const datalist = $("modelDatalist");
  datalist.innerHTML = "";

  const combined = Array.from(new Set([...(fetchedModels || []), ...(preset.suggestions || [])]));
  combined.slice(0, 150).forEach((m) => {
    const opt = document.createElement("option");
    opt.value = m;
    datalist.appendChild(opt);
  });

  const selectEl = $("fetchedModelSelect");
  const countHint = $("modelCountHint");

  if (Array.isArray(fetchedModels) && fetchedModels.length > 0) {
    countHint.textContent = t(`已拉取 ${fetchedModels.length} 个`, `${fetchedModels.length} models`);
    selectEl.innerHTML = "";
    const placeholderOpt = document.createElement("option");
    placeholderOpt.value = "";
    placeholderOpt.textContent = t(
      `📋 从 ${fetchedModels.length} 个模型中点选（⚡极速推荐排最前）...`,
      `📋 Pick from ${fetchedModels.length} models (⚡ fast live-ready first)...`
    );
    selectEl.appendChild(placeholderOpt);

    fetchedModels.forEach((m) => {
      const opt = document.createElement("option");
      opt.value = m;
      opt.textContent = formatModelOptionLabel(m);
      if (m === $("model").value.trim()) opt.selected = true;
      selectEl.appendChild(opt);
    });
    selectEl.classList.remove("hidden");
  } else {
    countHint.textContent = "";
    selectEl.innerHTML = "";
    selectEl.classList.add("hidden");
  }
}

function snapshotCurrentProviderInputs() {
  if (!activeProvider || activeProvider === "google_free") return;
  const prev = providerConfigs[activeProvider] || {};
  providerConfigs[activeProvider] = {
    ...prev,
    apiKey: $("apiKey").value.trim(),
    model: $("model").value.trim(),
    apiBaseUrl: $("apiBaseUrl").value.trim()
  };
}

function updateProviderFieldsUI(provider) {
  const dict = I18N[currentUiLang] || I18N.en;
  const isFree = provider === "google_free";
  $("api-fields").classList.toggle("hidden", isFree);
  $("toggleUrlBtn").classList.toggle("hidden", isFree);
  if (isFree) return;

  const preset = PRESETS[provider] || PRESETS.custom;
  $("apiKeyHint").textContent = preset.requiresKey ? dict.apiKeyRequiredHint : dict.apiKeyOptionalHint;
  $("apiKey").placeholder = preset.requiresKey ? dict.apiKeyPlaceholder : dict.apiKeyOptionalPlaceholder;
  $("model").placeholder = preset.model;
  $("apiBaseUrl").placeholder = preset.apiBaseUrl;

  const shouldShowUrl = Boolean(preset.showBaseUrl || forceShowBaseUrl);
  $("baseUrlField").classList.toggle("hidden", !shouldShowUrl);

  const savedCfg = providerConfigs[provider] || {};
  populateModelChoices(provider, savedCfg.fetchedModels || []);
}

function switchProvider(nextProvider, isInitialLoad = false) {
  if (!isInitialLoad) {
    snapshotCurrentProviderInputs();
  }
  activeProvider = nextProvider;
  const preset = PRESETS[nextProvider] || PRESETS.custom;
  const saved = providerConfigs[nextProvider] || {};

  $("apiKey").value = saved.apiKey ?? "";
  $("model").value = saved.model || preset.model || "";
  $("apiBaseUrl").value = saved.apiBaseUrl || preset.apiBaseUrl || "";
  forceShowBaseUrl = Boolean(saved.apiBaseUrl && saved.apiBaseUrl !== preset.apiBaseUrl);

  updateProviderFieldsUI(nextProvider);
}

function setActiveColor(color) {
  selectedColor = color || "#FFFFFF";
  document.querySelectorAll(".color-dot").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.color.toUpperCase() === selectedColor.toUpperCase());
  });
}

function collectSettings() {
  snapshotCurrentProviderInputs();
  const provider = $("provider").value;
  const preset = PRESETS[provider] || PRESETS.custom;
  return {
    enabled: $("enabled").checked,
    mode: currentMode,
    uiLang: uiLangSetting,
    targetLang: $("targetLang").value,
    customTargetLang: $("customTargetLang").value.trim(),
    provider,
    apiKey: $("apiKey").value.trim(),
    apiBaseUrl: $("apiBaseUrl").value.trim() || preset.apiBaseUrl,
    model: $("model").value.trim() || preset.model,
    providerConfigs,
    displayMode: $("displayMode").value,
    fontSize: Number($("fontSize").value),
    bottomOffset: Number($("bottomOffset").value),
    textColor: selectedColor,
    styleHint: $("styleHint").value,
    fallbackToGoogle: $("fallbackToGoogle").checked,
    preTranslateMovie: $("preTranslateMovie").checked,
    timeOffset: currentOffset
  };
}

async function saveSettings(silent = false) {
  await chrome.storage.local.set(collectSettings());
  if (!silent) {
    showAiStatus("ok", t("✅ 设置已保存并实时生效。", "✅ Settings saved and applied immediately."));
  }
}

async function getActiveNetflixTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab || !tab.id || !tab.url || !/^https:\/\/([a-z0-9-]+\.)?netflix\.com\//i.test(tab.url)) {
    return null;
  }
  return tab;
}

function renderZipSwitcher(zipName, zipEntries, activeIdx) {
  const box = $("zipSwitcherBox");
  const selectEl = $("zipEntrySelect");
  if (!Array.isArray(zipEntries) || zipEntries.length <= 1) {
    box.classList.add("hidden");
    return;
  }
  $("zipSwitcherLabel").textContent = t(
    `📦 压缩包内切换（共 ${zipEntries.length} 个）`,
    `📦 Switch file in ZIP (${zipEntries.length})`
  );
  selectEl.innerHTML = "";
  zipEntries.forEach((entry) => {
    const opt = document.createElement("option");
    opt.value = String(entry.index);
    const tagStr = Array.isArray(entry.tags) && entry.tags.length ? ` [${entry.tags.join("/")}]` : "";
    opt.textContent = `${entry.fileName}${tagStr}`;
    if (entry.index === activeIdx) opt.selected = true;
    selectEl.appendChild(opt);
  });
  box.classList.remove("hidden");
}

async function refreshLocalSubtitleStatus() {
  const box = $("localStatus");
  const clearBtn = $("clearLocalBtn");
  const aiLocalBtn = $("translateLocalWithAiBtn");
  const tab = await getActiveNetflixTab();
  if (!tab) {
    box.className = "local-status";
    box.textContent = t(
      "请先切到正在播放的 Netflix 标签页，再导入或拖入字幕。",
      "Open an active Netflix playback tab first, then load or drop subtitles."
    );
    clearBtn.classList.add("hidden");
    aiLocalBtn.classList.add("hidden");
    $("zipSwitcherBox").classList.add("hidden");
    return;
  }
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: "GET_LOCAL_SUBTITLE_STATUS" });
    if (res?.loaded) {
      box.className = "local-status loaded";
      box.textContent = t(
        `✅ 已加载：${res.fileName}（共 ${res.count} 条字幕）`,
        `✅ Loaded: ${res.fileName} (${res.count} cues)`
      );
      clearBtn.classList.remove("hidden");
      aiLocalBtn.classList.remove("hidden");
      renderOffset(res.timeOffset);
      renderZipSwitcher(res.zipName, res.zipEntries, res.activeZipIndex);
    } else if (res?.isWatchPage) {
      box.className = "local-status";
      box.textContent = t(
        "Netflix 播放页已就绪：点上方选文件，或直接把字幕/.zip 拖进画面！",
        "Netflix player ready: pick a file above or drop .srt/.ass/.zip onto the video!"
      );
      clearBtn.classList.add("hidden");
      aiLocalBtn.classList.add("hidden");
      renderZipSwitcher(res.zipName, res.zipEntries, res.activeZipIndex);
    } else {
      box.className = "local-status";
      box.textContent = t(
        "请先点开一部 Netflix 影片进入播放页，再加载字幕。",
        "Start playing a Netflix title first, then load your subtitle."
      );
      clearBtn.classList.add("hidden");
      aiLocalBtn.classList.add("hidden");
      $("zipSwitcherBox").classList.add("hidden");
    }
  } catch (_) {
    box.className = "local-status";
    box.textContent = t(
      "如刚刚安装或更新本插件，请先刷新一下 Netflix 播放页（Cmd/Ctrl+R）。",
      "If you just installed/updated the extension, refresh your Netflix tab first."
    );
    clearBtn.classList.add("hidden");
    aiLocalBtn.classList.add("hidden");
    $("zipSwitcherBox").classList.add("hidden");
  }
}

async function refreshBatchTranslationStatus() {
  const txtEl = $("batchStatusText");
  const barWrap = $("batchBarWrap");
  const barFill = $("batchBarFill");
  const startBtn = $("startBatchBtn");
  const expBiBtn = $("exportBilingualBtn");
  const expTrBtn = $("exportTargetBtn");

  const tab = await getActiveNetflixTab();
  if (!tab) {
    txtEl.textContent = t(
      "打开 Netflix 影片播放页并开启原文字幕（如 English），插件会自动截获整部字幕并在后台提前翻完。",
      "Open a Netflix playback tab with any source subtitle enabled to auto-capture & pre-translate the full movie."
    );
    barWrap.classList.add("hidden");
    startBtn.classList.add("hidden");
    expBiBtn.classList.add("hidden");
    expTrBtn.classList.add("hidden");
    return;
  }

  try {
    const st = await chrome.tabs.sendMessage(tab.id, { type: "GET_AI_BATCH_STATUS" });
    if (!st?.isWatchPage) {
      txtEl.textContent = t(
        "点开一部 Netflix 电影进入播放画面后，即可自动整片批量翻译。",
        "Enter a Netflix movie playback screen to start full-movie pre-translation."
      );
      barWrap.classList.add("hidden");
      startBtn.classList.add("hidden");
      expBiBtn.classList.add("hidden");
      expTrBtn.classList.add("hidden");
      return;
    }

    if (st.running && st.total > 0) {
      const pct = Math.round((st.done / st.total) * 100);
      txtEl.textContent = t(
        `⚡ 正在整片批量翻译：${st.done} / ${st.total} 句 (${pct}%) · 当前播放处优先，已翻台词 0 延迟贴嘴显示！`,
        `⚡ Pre-translating full movie: ${st.done} / ${st.total} cues (${pct}%) · Playhead-first, 0ms latency!`
      );
      barFill.style.width = `${pct}%`;
      barWrap.classList.remove("hidden");
      startBtn.classList.add("hidden");
      expBiBtn.classList.toggle("hidden", st.done < 5);
      expTrBtn.classList.toggle("hidden", st.done < 5);
      return;
    }

    if (st.total > 0 && st.done >= st.total) {
      txtEl.textContent = t(
        `✅ 整部影片已全部翻译完成（共 ${st.total} 句）！全程 0 延迟播放，可随时导出保存：`,
        `✅ Entire movie translated (${st.total} cues)! Playing with 0ms latency. Export anytime:`
      );
      barFill.style.width = "100%";
      barWrap.classList.remove("hidden");
      startBtn.textContent = t("🔄 用当前模型重新整片翻译", "🔄 Re-translate Full Movie");
      startBtn.classList.remove("hidden");
      expBiBtn.classList.remove("hidden");
      expTrBtn.classList.remove("hidden");
      return;
    }

    barWrap.classList.add("hidden");
    expBiBtn.classList.toggle("hidden", !(st.done > 0));
    expTrBtn.classList.toggle("hidden", !(st.done > 0));

    if (st.hasCapturedNetflixTrack) {
      const langNote = st.capturedLang ? ` [${st.capturedLang}]` : "";
      txtEl.textContent = t(
        `🎯 已截获 Netflix 完整字幕轨${langNote}（共 ${st.capturedCount} 句）${st.lastError ? ` · 上次暂停：${st.lastError}` : ""}`,
        `🎯 Captured Netflix full subtitle track${langNote} (${st.capturedCount} cues)${st.lastError ? ` · Error: ${st.lastError}` : ""}`
      );
      startBtn.textContent = t(`🚀 立即翻译整部影片（${st.capturedCount} 句）`, `🚀 Translate Full Movie (${st.capturedCount} cues)`);
      startBtn.classList.remove("hidden");
    } else if (st.hasLocalCues) {
      txtEl.textContent = t(
        `📄 可直接对已加载的本地字幕（${st.localCount} 句）进行整片 AI 批量翻译：`,
        `📄 Ready to batch-translate loaded local subtitle (${st.localCount} cues):`
      );
      startBtn.textContent = t(`🚀 批量翻译整份字幕（${st.localCount} 句）`, `🚀 Pre-Translate Loaded File (${st.localCount} cues)`);
      startBtn.classList.remove("hidden");
    } else {
      txtEl.textContent = t(
        "💡 在 Netflix 播放画面右下角开启或切换一次原文字幕（如 English），即可自动截获整部电影字幕并开始整片预译！",
        "💡 Select or toggle a source subtitle (e.g. English) in Netflix's bottom-right menu to auto-capture & pre-translate the whole movie!"
      );
      startBtn.classList.add("hidden");
    }
  } catch (_) {
    txtEl.textContent = t(
      "请先刷新一下 Netflix 播放页（Cmd/Ctrl+R）以启用整片字幕捕获。",
      "Refresh your Netflix playback tab once to activate full-movie track capture."
    );
    barWrap.classList.add("hidden");
    startBtn.classList.add("hidden");
    expBiBtn.classList.add("hidden");
    expTrBtn.classList.add("hidden");
  }
}

async function triggerDownloadSrt(bilingual) {
  const tab = await getActiveNetflixTab();
  if (!tab) return;
  try {
    const res = await chrome.tabs.sendMessage(tab.id, {
      type: "EXPORT_TRANSLATED_SRT",
      bilingual
    });
    if (!res?.ok || !res.srt) {
      showAiStatus("err", t("❌ 暂无可导出的已翻译字幕", "❌ No translated subtitles available to export yet"));
      return;
    }
    const blob = new Blob(["\uFEFF" + res.srt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = res.fileName || "Netflix-AI-Subtitles.srt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  } catch (err) {
    showAiStatus("err", `❌ ${err.message}`);
  }
}

function renderCompareList() {
  const listEl = $("compareList");
  const clearBtn = $("clearCompareBtn");
  if (!compareHistory.length) {
    listEl.classList.add("hidden");
    clearBtn.classList.add("hidden");
    listEl.innerHTML = "";
    return;
  }
  clearBtn.classList.remove("hidden");
  listEl.classList.remove("hidden");
  listEl.innerHTML = "";

  compareHistory.forEach((item) => {
    const card = document.createElement("div");
    card.className = "compare-card";

    const meta = document.createElement("div");
    meta.className = "compare-meta";

    const left = document.createElement("span");
    left.textContent = `${item.providerLabel} · ${item.model} → ${item.targetLabel}`;

    const right = document.createElement("span");
    right.className = "compare-ms";
    const speedTag =
      item.ms <= 750
        ? t("🟢 极速跟得上", "🟢 Live-ready")
        : item.ms <= 1400
          ? t("🟡 适中", "🟡 Moderate")
          : t("🔴 偏慢易滞后", "🔴 Slow");
    right.textContent = `${speedTag} · ${item.ms}ms`;

    meta.appendChild(left);
    meta.appendChild(right);

    const txt = document.createElement("div");
    txt.className = "compare-text";
    txt.textContent = item.translation;

    card.appendChild(meta);
    card.appendChild(txt);
    listEl.appendChild(card);
  });
}

async function init() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  const cfg = { ...DEFAULT_SETTINGS, ...stored };

  uiLangSetting = cfg.uiLang || "auto";
  currentUiLang = resolveUiLang(uiLangSetting);

  providerConfigs = cfg.providerConfigs && typeof cfg.providerConfigs === "object" ? { ...cfg.providerConfigs } : {};
  // Migrate legacy single-provider fields into providerConfigs if not yet populated
  if (cfg.provider && !providerConfigs[cfg.provider] && (cfg.apiKey || cfg.model || cfg.apiBaseUrl)) {
    providerConfigs[cfg.provider] = {
      apiKey: cfg.apiKey || "",
      model: cfg.model || PRESETS[cfg.provider]?.model || "",
      apiBaseUrl: cfg.apiBaseUrl || PRESETS[cfg.provider]?.apiBaseUrl || ""
    };
  }

  $("enabled").checked = Boolean(cfg.enabled);
  $("targetLang").value = cfg.targetLang || "zh-CN";
  $("customTargetLang").value = cfg.customTargetLang || "";
  $("provider").value = PRESETS[cfg.provider] ? cfg.provider : "gemini";
  $("styleHint").value = cfg.styleHint || "natural";
  $("fallbackToGoogle").checked = Boolean(cfg.fallbackToGoogle);
  $("preTranslateMovie").checked = cfg.preTranslateMovie !== false;
  $("displayMode").value = cfg.displayMode || "zh_only";
  $("fontSize").value = cfg.fontSize || 30;
  $("fontSizeVal").textContent = `${$("fontSize").value}px`;
  $("bottomOffset").value = cfg.bottomOffset || 10;
  $("bottomOffsetVal").textContent = `${$("bottomOffset").value}%`;

  updateTargetLangUI();
  switchProvider($("provider").value, true);
  setActiveColor(cfg.textColor);
  setMode(cfg.mode || "local", false);
  currentOffset = Number(cfg.timeOffset) || 0;
  applyUiLanguage();
}

// ---------------- Event Listeners ----------------

$("uiLangBtn").addEventListener("click", async () => {
  currentUiLang = currentUiLang === "zh" ? "en" : "zh";
  uiLangSetting = currentUiLang;
  showAiStatus("", "");
  applyUiLanguage();
  renderCompareList();
  await chrome.storage.local.set({ uiLang: uiLangSetting });
});

document.querySelectorAll(".mode-tab").forEach((btn) => {
  btn.addEventListener("click", () => setMode(btn.dataset.mode, true));
});

$("pickFileBtn").addEventListener("click", () => $("subFileInput").click());

$("subFileInput").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const tab = await getActiveNetflixTab();
  const box = $("localStatus");
  if (!tab) {
    box.className = "local-status err";
    box.textContent = t(
      "❌ 请先切到正在播放的 Netflix 标签页，再导入字幕或压缩包。",
      "❌ Please switch to an active Netflix playback tab first."
    );
    e.target.value = "";
    return;
  }

  try {
    const buf = await file.arrayBuffer();
    if (/\.zip$/i.test(file.name)) {
      const entries = await window.NFSubZipUtils.extractSubtitlesFromZip(buf);
      if (!entries.length) {
        box.className = "local-status err";
        box.textContent = t(
          "❌ 压缩包内没有找到 .srt / .ass / .vtt 字幕文件",
          "❌ No .srt / .ass / .vtt files found inside this ZIP archive"
        );
        return;
      }
      const res = await chrome.tabs.sendMessage(tab.id, {
        type: "LOAD_ZIP_ENTRIES",
        zipName: file.name,
        entries,
        initialIndex: 0,
        openModal: entries.length > 1
      });
      if (res?.ok) {
        refreshLocalSubtitleStatus();
      } else {
        box.className = "local-status err";
        box.textContent = `❌ ${res?.error || "Failed to load ZIP subtitle"}`;
      }
    } else {
      const content = window.NFSubZipUtils.decodeSubtitleBuffer(buf);
      const res = await chrome.tabs.sendMessage(tab.id, {
        type: "LOAD_LOCAL_SUBTITLE",
        fileName: file.name,
        content
      });
      if (res?.ok) {
        refreshLocalSubtitleStatus();
      } else {
        box.className = "local-status err";
        box.textContent = `❌ ${res?.error || t("字幕解析失败", "Subtitle parse failed")}`;
      }
    }
  } catch (_) {
    box.className = "local-status err";
    box.textContent = t(
      "❌ 请先刷新一下 Netflix 播放页（Cmd/Ctrl+R），再重新导入。",
      "❌ Please refresh your Netflix tab first, then try again."
    );
  } finally {
    e.target.value = "";
  }
});

$("zipEntrySelect").addEventListener("change", async (e) => {
  const tab = await getActiveNetflixTab();
  if (!tab) return;
  try {
    await chrome.tabs.sendMessage(tab.id, {
      type: "SELECT_ZIP_ENTRY",
      index: Number(e.target.value)
    });
    refreshLocalSubtitleStatus();
  } catch (_) {}
});

$("openScreenPickerBtn").addEventListener("click", async () => {
  const tab = await getActiveNetflixTab();
  if (!tab) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: "OPEN_ZIP_MODAL" });
    window.close();
  } catch (_) {}
});

$("clearLocalBtn").addEventListener("click", async () => {
  const tab = await getActiveNetflixTab();
  if (tab) {
    try {
      await chrome.tabs.sendMessage(tab.id, { type: "CLEAR_LOCAL_SUBTITLE" });
    } catch (_) {}
  }
  refreshLocalSubtitleStatus();
});

document.querySelectorAll(".btn-chip").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const raw = btn.dataset.delta;
    if (raw === "reset") {
      renderOffset(0);
    } else {
      renderOffset(currentOffset + Number(raw));
    }
    await chrome.storage.local.set({ timeOffset: currentOffset });
  });
});

let autoSaveTimer = null;
function scheduleAutoSave() {
  clearTimeout(autoSaveTimer);
  autoSaveTimer = setTimeout(() => saveSettings(true), 180);
}

$("targetLang").addEventListener("change", () => {
  updateTargetLangUI();
  saveSettings(true);
});
$("customTargetLang").addEventListener("input", scheduleAutoSave);
$("apiKey").addEventListener("input", scheduleAutoSave);
$("model").addEventListener("input", scheduleAutoSave);
$("apiBaseUrl").addEventListener("input", scheduleAutoSave);
$("styleHint").addEventListener("change", () => saveSettings(true));

$("provider").addEventListener("change", (e) => {
  switchProvider(e.target.value, false);
  saveSettings(true);
});

$("toggleUrlBtn").addEventListener("click", () => {
  forceShowBaseUrl = !forceShowBaseUrl;
  updateProviderFieldsUI(activeProvider);
});

$("toggleKey").addEventListener("click", () => {
  const inp = $("apiKey");
  inp.type = inp.type === "password" ? "text" : "password";
});

$("fetchedModelSelect").addEventListener("change", (e) => {
  if (!e.target.value) return;
  $("model").value = e.target.value;
  saveSettings(true);
});

$("fetchModelsBtn").addEventListener("click", async () => {
  const btn = $("fetchModelsBtn");
  const dict = I18N[currentUiLang] || I18N.en;
  const current = collectSettings();
  btn.disabled = true;
  btn.textContent = dict.fetchingModelsBtn;
  showAiStatus("info", t("⏳ 正在从接口拉取可用模型列表...", "⏳ Fetching available models from endpoint..."));

  try {
    const res = await chrome.runtime.sendMessage({
      type: "FETCH_MODELS",
      settings: current
    });
    if (res && res.ok && Array.isArray(res.models)) {
      if (res.models.length === 0) {
        showAiStatus("info", t("接口未返回模型列表，可直接手动输入模型名。", "No models listed by endpoint—you can still type any model ID."));
      } else {
        providerConfigs[activeProvider] = {
          ...(providerConfigs[activeProvider] || {}),
          fetchedModels: res.models
        };
        if (!$("model").value.trim()) {
          $("model").value = res.models[0];
        }
        populateModelChoices(activeProvider, res.models);
        await saveSettings(true);
        showAiStatus(
          "ok",
          t(
            `✅ 成功拉取 ${res.models.length} 个可用模型！可在下方下拉框直接点选，也可自由手填。`,
            `✅ Fetched ${res.models.length} models! Pick from the dropdown above or type any ID.`
          )
        );
      }
    } else {
      showAiStatus("err", `❌ ${res?.error || t("拉取模型失败", "Failed to fetch models")}`);
    }
  } catch (err) {
    showAiStatus("err", `❌ ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = dict.fetchModelsBtn;
  }
});

$("enabled").addEventListener("change", () => saveSettings(true));
$("displayMode").addEventListener("change", () => saveSettings(true));
$("fallbackToGoogle").addEventListener("change", () => saveSettings(true));
$("preTranslateMovie").addEventListener("change", async () => {
  await saveSettings(true);
  setTimeout(refreshBatchTranslationStatus, 250);
});

$("startBatchBtn").addEventListener("click", async () => {
  await saveSettings(true);
  const tab = await getActiveNetflixTab();
  if (!tab) return;
  try {
    const res = await chrome.tabs.sendMessage(tab.id, {
      type: "START_WHOLE_MOVIE_TRANSLATION",
      force: true
    });
    if (!res?.ok && res?.error) {
      showAiStatus("err", `❌ ${res.error}`);
    }
    refreshBatchTranslationStatus();
  } catch (err) {
    showAiStatus("err", `❌ ${err.message}`);
  }
});

$("translateLocalWithAiBtn").addEventListener("click", async () => {
  setMode("ai", true);
  $("preTranslateMovie").checked = true;
  await saveSettings(true);
  const tab = await getActiveNetflixTab();
  if (!tab) return;
  try {
    const res = await chrome.tabs.sendMessage(tab.id, {
      type: "START_WHOLE_MOVIE_TRANSLATION",
      source: "local",
      force: true
    });
    if (!res?.ok && res?.error) {
      showAiStatus("err", `❌ ${res.error}`);
    }
    refreshBatchTranslationStatus();
  } catch (err) {
    showAiStatus("err", `❌ ${err.message}`);
  }
});

$("exportBilingualBtn").addEventListener("click", () => triggerDownloadSrt(true));
$("exportTargetBtn").addEventListener("click", () => triggerDownloadSrt(false));

setInterval(() => {
  if (currentMode === "ai") {
    refreshBatchTranslationStatus();
  }
}, 900);

$("fontSize").addEventListener("input", (e) => {
  $("fontSizeVal").textContent = `${e.target.value}px`;
  saveSettings(true);
});
$("bottomOffset").addEventListener("input", (e) => {
  $("bottomOffsetVal").textContent = `${e.target.value}%`;
  saveSettings(true);
});

document.querySelectorAll(".color-dot").forEach((btn) => {
  btn.addEventListener("click", () => {
    setActiveColor(btn.dataset.color);
    saveSettings(true);
  });
});

$("saveBtn").addEventListener("click", () => saveSettings(false));

$("clearCompareBtn").addEventListener("click", () => {
  compareHistory = [];
  renderCompareList();
  showAiStatus("", "");
});

$("testBtn").addEventListener("click", async () => {
  const current = collectSettings();
  await chrome.storage.local.set(current);
  const sampleText = $("sampleInput").value.trim();
  showAiStatus("info", t("⏳ 正在试译台词...", "⏳ Translating test dialogue..."));
  try {
    const res = await chrome.runtime.sendMessage({
      type: "TEST_TRANSLATION",
      text: sampleText,
      settings: current
    });
    if (res && res.ok) {
      const preset = PRESETS[current.provider] || { label: current.provider };
      const targetOpt = $("targetLang").selectedOptions?.[0]?.textContent || current.targetLang;
      const targetShort =
        current.targetLang === "custom"
          ? current.customTargetLang || "Custom"
          : targetOpt.split("(")[0].trim();

      compareHistory.unshift({
        providerLabel: preset.label,
        model: res.model || current.model,
        targetLabel: targetShort,
        ms: res.ms,
        translation: res.translation
      });
      if (compareHistory.length > 5) compareHistory.pop();
      renderCompareList();
      showAiStatus("ok", t(`✅ 试译成功（耗时 ${res.ms}ms）`, `✅ Translated in ${res.ms}ms`));
    } else {
      showAiStatus("err", `❌ ${res?.error || t("试译失败", "Test failed")}`);
    }
  } catch (err) {
    showAiStatus("err", `❌ ${err.message}`);
  }
});

$("clearCacheBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "CLEAR_CACHE" });
  showAiStatus("ok", t("🧹 已清空 AI 翻译缓存。", "🧹 Cleared AI translation cache."));
});

init();
