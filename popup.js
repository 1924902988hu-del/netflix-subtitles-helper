// Netflix Subtitles Helper v3.0 - Zero-Scroll 3-Tab Popup Controller
// Pure SVG iconography, 13+ cloud & local AI providers, whole-movie pre-translation status,
// character glossary inspector, IndexedDB cache controls, and live 16:9 cinema preview.

const DEFAULT_SETTINGS = {
  enabled: true,
  mode: "local", // local | ai
  preTranslateMovie: true,
  uiLang: "auto", // auto | zh | en
  targetLang: "zh-CN",
  customTargetLang: "",
  provider: "gemini",
  apiKey: "",
  apiBaseUrl: "",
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

const PREVIEW_SAMPLE_BY_LANG = {
  "zh-CN": "今晚八点前我们必须离开好莱坞。",
  "zh-TW": "今晚八點前我們必須離開好萊塢。",
  en: "We have to get out of Hollywood before eight tonight.",
  ja: "今夜8時までにハリウッドを出なければならない。",
  ko: "오늘 밤 8시 전에 할리우드를 떠나야 해.",
  es: "Tenemos que salir de Hollywood antes de las ocho.",
  fr: "Nous devons quitter Hollywood avant vingt heures.",
  de: "Wir müssen Hollywood heute vor acht Uhr verlassen.",
  pt: "Temos que sair de Hollywood antes das oito hoje.",
  ru: "Мы должны покинуть Голливуд сегодня до восьми.",
  vi: "Chúng ta phải rời khỏi Hollywood trước tám giờ tối nay.",
  th: "เราต้องออกจากฮอลลีวูดก่อนสองทุ่มคืนนี้",
  ar: "علينا مغادرة هوليوود قبل الثامنة مساءً.",
  id: "Kita harus keluar dari Hollywood sebelum jam delapan malam ini."
};

const I18N = {
  zh: {
    appTitle: "Netflix 字幕助手",
    shortcutToggle: "快捷键",
    shortcutToggle2: "或悬浮画面右下角 SUB",
    tabLocal: "本地字幕",
    tabAi: "AI 整片",
    tabStyle: "画面样式",
    pickFileBtn: "选择字幕文件或 .zip 压缩包（免解压）",
    dropTipHtml: "也可直接把 .srt / .ass / <b>.zip 压缩包</b>拖进 Netflix 播放画面",
    openScreenPicker: "画面弹窗选集",
    offsetTitle: "时间轴微调",
    offsetPlus2: "提前 2s",
    offsetPlus05: "+0.5s",
    offsetReset: "归零",
    offsetMinus05: "-0.5s",
    offsetMinus2: "延后 2s",
    offsetShortcutTip: "快捷键：<kbd>G</kbd> 提前 0.5s，<kbd>H</kbd> 延后 0.5s（按住 <kbd>Shift</kbd> 微调 0.1s）",
    sitesLabel: "字幕源：",
    removeSubBtn: "移除字幕",
    translateLocalBtn: "外语字幕？一键用 AI 批量翻译整份字幕",
    preTranslateToggle: "自动整片提前翻译（慢模型也 0 延迟）",
    startBatchBtn: "立即翻译整部影片",
    exportBilingualBtn: "双语 .SRT",
    exportTargetBtn: "译文 .SRT",
    targetLangLabel: "翻译目标语言",
    optCustomLang: "自定义语言...",
    customLangLabel: "输入目标语言名称",
    customLangPlaceholder: "如：粤语口语 / Italiano / हिन्दी",
    styleLabel: "台词风格",
    styleNatural: "电影自然口语",
    styleConcise: "简短精炼速读",
    providerLabel: "AI 服务商 / 模型来源",
    toggleUrlBtn: "自定义接口地址",
    grpCloud: "主流云端 AI 服务商",
    grpLocal: "本机免费模型（免填 Key）",
    grpOther: "自定义接口与免费兜底",
    optCustomProvider: "自定义 OpenAI 兼容接口",
    optGoogleFree: "Google 免费翻译（免 Key 备用）",
    apiKeyRequiredHint: "仅存本机 · 各服务商独立记住",
    apiKeyOptionalHint: "本地/自定义服务可留空",
    apiKeyPlaceholder: "粘贴当前服务商的 API Key...",
    apiKeyOptionalPlaceholder: "无需 Key（如有鉴权也可填）",
    modelLabel: "模型名称（可手填或一键拉取）",
    fetchModelsBtn: "拉取模型",
    fetchingModelsBtn: "拉取中...",
    baseUrlLabel: "接口地址 (Base URL)",
    fallbackLabel: "AI 超时或报错时自动用免费翻译兜底",
    labSummaryTitle: "台词试译与多模型测速实验室",
    sampleLabel: "切换不同模型点试译，可同屏对比耗时与译文",
    clearCompare: "清空",
    saveBtn: "保存设置",
    testBtn: "试译并测速",
    displayModeLabel: "显示模式",
    modeTargetOnly: "仅看目标译文",
    modeBilingual: "双语上下对照",
    colorLabel: "字幕颜色",
    fontSizeLabel: "字幕字号",
    bottomOffsetLabel: "字幕距底部高度",
    scToggle: "开关",
    scSync: "对轴",
    scDock: "全屏悬浮坞",
    footerTip: "全屏悬浮控制 · 跨刷新持久缓存 · 免解压 ZIP",
    clearCacheBtn: "清空缓存"
  },
  en: {
    appTitle: "Netflix Subtitles Helper",
    shortcutToggle: "Press",
    shortcutToggle2: "or hover player SUB dock",
    tabLocal: "Local & ZIP",
    tabAi: "AI Movie",
    tabStyle: "Appearance",
    pickFileBtn: "Choose .srt / .ass / .vtt or .zip archive",
    dropTipHtml: "Or drag & drop any subtitle or <b>.zip archive</b> directly onto Netflix",
    openScreenPicker: "On-screen picker",
    offsetTitle: "Timeline sync offset",
    offsetPlus2: "+2s early",
    offsetPlus05: "+0.5s",
    offsetReset: "Reset",
    offsetMinus05: "-0.5s",
    offsetMinus2: "-2s late",
    offsetShortcutTip: "Hotkeys: <kbd>G</kbd> +0.5s earlier, <kbd>H</kbd> -0.5s later (hold <kbd>Shift</kbd> for 0.1s)",
    sitesLabel: "Sources:",
    removeSubBtn: "Remove",
    translateLocalBtn: "Foreign subtitle? Pre-translate entire file with AI",
    preTranslateToggle: "Auto pre-translate full movie (0ms latency)",
    startBatchBtn: "Translate full movie",
    exportBilingualBtn: "Bilingual .SRT",
    exportTargetBtn: "Translated .SRT",
    targetLangLabel: "Translate to",
    optCustomLang: "Custom language...",
    customLangLabel: "Custom target language",
    customLangPlaceholder: "e.g. Cantonese, Italiano, Hindi...",
    styleLabel: "Dialogue style",
    styleNatural: "Natural cinema",
    styleConcise: "Concise & fast",
    providerLabel: "AI provider",
    toggleUrlBtn: "Custom endpoint",
    grpCloud: "Cloud AI Providers",
    grpLocal: "Local Free Models (No API Key)",
    grpOther: "Custom & Free Fallback",
    optCustomProvider: "Custom OpenAI-Compatible API",
    optGoogleFree: "Google Translate (Free / No Key)",
    apiKeyRequiredHint: "Stored locally per provider",
    apiKeyOptionalHint: "Optional for local/custom servers",
    apiKeyPlaceholder: "Paste API Key for this provider...",
    apiKeyOptionalPlaceholder: "No API Key needed (optional)",
    modelLabel: "Model ID (type any or fetch list)",
    fetchModelsBtn: "Fetch",
    fetchingModelsBtn: "Fetching...",
    baseUrlLabel: "API Base URL",
    fallbackLabel: "Auto-fallback to free translator on timeout or error",
    labSummaryTitle: "Dialogue test & multi-model benchmark",
    sampleLabel: "Switch models and click Test to compare speed & phrasing",
    clearCompare: "Clear",
    saveBtn: "Save settings",
    testBtn: "Test & compare",
    displayModeLabel: "Display mode",
    modeTargetOnly: "Translation only",
    modeBilingual: "Bilingual (dual)",
    colorLabel: "Text color",
    fontSizeLabel: "Font size",
    bottomOffsetLabel: "Bottom position",
    scToggle: "Toggle",
    scSync: "Sync",
    scDock: "Player dock",
    footerTip: "Fullscreen dock · Persistent cache · Direct .ZIP",
    clearCacheBtn: "Clear cache"
  }
};

const TAB_ORDER = ["local", "ai", "style"];
const $ = (id) => document.getElementById(id);

let currentMode = "local"; // local | ai
let activeTab = "local"; // local | ai | style
let currentUiLang = "zh";
let uiLangSetting = "auto";
let selectedColor = "#FFFFFF";
let currentOffset = 0;
let activeProvider = "gemini";
let providerConfigs = {};
let forceShowBaseUrl = false;
let glossaryExpanded = false;
let latestGlossary = {};
let compareHistory = [];

function resolveUiLang(pref) {
  if (pref === "zh") return "zh";
  if (pref === "en") return "en";
  return (navigator.language || "en").toLowerCase().startsWith("zh") ? "zh" : "en";
}

function t(zh, en) {
  return currentUiLang === "zh" ? zh : en;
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

function switchTab(tabName, saveModeIfApplicable = true) {
  activeTab = TAB_ORDER.includes(tabName) ? tabName : "local";
  const tabIdx = TAB_ORDER.indexOf(activeTab);
  $("tabIndicator").style.setProperty("--tab-idx", String(tabIdx));

  document.querySelectorAll(".nav-tab").forEach((btn) => {
    const isCurrent = btn.dataset.tab === activeTab;
    btn.classList.toggle("active", isCurrent);
    btn.setAttribute("aria-selected", isCurrent ? "true" : "false");
  });

  $("panel-local").classList.toggle("hidden", activeTab !== "local");
  $("panel-ai").classList.toggle("hidden", activeTab !== "ai");
  $("panel-style").classList.toggle("hidden", activeTab !== "style");

  if (activeTab === "local" || activeTab === "ai") {
    currentMode = activeTab;
    if (saveModeIfApplicable) {
      chrome.storage.local.set({ mode: currentMode });
    }
  }

  updateStylePreview();
  if (activeTab === "local") refreshLocalSubtitleStatus();
  if (activeTab === "ai") refreshBatchTranslationStatus();
}

function updateStylePreview() {
  const pill = $("activeEnginePill");
  if (pill) {
    pill.textContent =
      currentMode === "ai"
        ? t("当前引擎：AI 整片翻译", "Active: AI Pre-Translate")
        : t("当前引擎：外挂本地字幕", "Active: Local Subtitles");
  }

  const primaryEl = $("previewPrimaryLine");
  const secondaryEl = $("previewSecondaryLine");
  const wrapEl = $("previewSubWrap");
  if (!primaryEl || !secondaryEl || !wrapEl) return;

  const langCode = $("targetLang").value;
  const samplePrimary =
    langCode === "custom"
      ? $("customTargetLang").value.trim()
        ? `[${$("customTargetLang").value.trim()}] We must leave Hollywood before eight.`
        : PREVIEW_SAMPLE_BY_LANG["zh-CN"]
      : PREVIEW_SAMPLE_BY_LANG[langCode] || PREVIEW_SAMPLE_BY_LANG["zh-CN"];

  primaryEl.textContent = samplePrimary;
  primaryEl.style.color = selectedColor || "#FFFFFF";

  const rawSize = Number($("fontSize").value) || 30;
  const scaledPrimary = Math.round((10.5 + ((rawSize - 18) / (46 - 18)) * 9.5) * 10) / 10;
  const scaledSecondary = Math.max(9.5, Math.round(scaledPrimary * 0.68 * 10) / 10);

  primaryEl.style.fontSize = `${scaledPrimary}px`;
  secondaryEl.style.fontSize = `${scaledSecondary}px`;

  const isBilingual = $("displayMode").value === "bilingual";
  secondaryEl.style.display = isBilingual ? "block" : "none";

  const rawBottom = Number($("bottomOffset").value) || 10;
  const previewBottomPct = Math.min(48, Math.max(15.5, 14.5 + (rawBottom - 4) * 1.4));
  wrapEl.style.bottom = `${previewBottomPct}%`;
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
  updateStylePreview();
  refreshLocalSubtitleStatus();
  refreshBatchTranslationStatus();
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
  $("offsetVal").textContent = `${sign}${currentOffset.toFixed(1)}s · ${label}`;
}

function updateTargetLangUI() {
  const isCustom = $("targetLang").value === "custom";
  $("customLangField").classList.toggle("hidden", !isCustom);
  updateStylePreview();
}

function formatModelOptionLabel(modelId) {
  const s = String(modelId).toLowerCase();
  if (/(reasoner|[-_/]r1\b|qwq|\bo1\b|\bo3\b|\bo4\b|thinking)/.test(s)) {
    return `${modelId} [${t("推理·较慢", "Reasoning")}]`;
  }
  if (/(flash|haiku|mini|nano|instant|turbo|fast|lite|7b|8b)/.test(s)) {
    return `${modelId} [${t("极速推荐", "Fast")}]`;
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
      `从 ${fetchedModels.length} 个可用模型中点选（极速模型已置顶）...`,
      `Select from ${fetchedModels.length} models (fast models sorted first)...`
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
  updateStylePreview();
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
    showAiStatus("ok", t("设置已保存并实时生效。", "Settings saved and applied immediately."));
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

function setLocalStatus(stateClass, message) {
  const box = $("localStatus");
  const txt = $("localStatusText");
  box.className = `local-status${stateClass ? ` ${stateClass}` : ""}`;
  txt.textContent = message;
}

function renderZipSwitcher(zipEntries, activeIdx) {
  const box = $("zipSwitcherBox");
  const selectEl = $("zipEntrySelect");
  if (!Array.isArray(zipEntries) || zipEntries.length <= 1) {
    box.classList.add("hidden");
    return;
  }
  $("zipSwitcherLabel").textContent = t(
    `压缩包内切换（共 ${zipEntries.length} 个）`,
    `Switch file in ZIP (${zipEntries.length})`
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
  const clearBtn = $("clearLocalBtn");
  const aiLocalBtn = $("translateLocalWithAiBtn");
  const tab = await getActiveNetflixTab();
  if (!tab) {
    setLocalStatus(
      "",
      t(
        "请先切到正在播放的 Netflix 标签页，再导入或拖入字幕。",
        "Switch to an active Netflix playback tab to load or drop subtitles."
      )
    );
    clearBtn.classList.add("hidden");
    aiLocalBtn.classList.add("hidden");
    $("zipSwitcherBox").classList.add("hidden");
    return;
  }
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: "GET_LOCAL_SUBTITLE_STATUS" });
    if (res?.loaded) {
      setLocalStatus(
        "loaded",
        t(`已挂载：${res.fileName}（${res.count} 条字幕）`, `Mounted: ${res.fileName} (${res.count} cues)`)
      );
      clearBtn.classList.remove("hidden");
      aiLocalBtn.classList.remove("hidden");
      renderOffset(res.timeOffset);
      renderZipSwitcher(res.zipEntries, res.activeZipIndex);
    } else if (res?.isWatchPage) {
      setLocalStatus(
        "",
        t(
          "播放页已就绪：点击上方选文件，或直接把字幕 / .zip 拖入画面。",
          "Player ready: choose a file above or drop .srt / .ass / .zip onto the video."
        )
      );
      clearBtn.classList.add("hidden");
      aiLocalBtn.classList.add("hidden");
      renderZipSwitcher(res.zipEntries, res.activeZipIndex);
    } else {
      setLocalStatus(
        "",
        t(
          "请先点开一部 Netflix 影片进入播放画面，再挂载字幕。",
          "Open a Netflix movie playback screen first, then load your subtitle."
        )
      );
      clearBtn.classList.add("hidden");
      aiLocalBtn.classList.add("hidden");
      $("zipSwitcherBox").classList.add("hidden");
    }
  } catch (_) {
    setLocalStatus(
      "",
      t(
        "刚安装或更新插件后，请先刷新一次 Netflix 播放页（Cmd/Ctrl+R）。",
        "If you just installed or updated the extension, refresh your Netflix tab once."
      )
    );
    clearBtn.classList.add("hidden");
    aiLocalBtn.classList.add("hidden");
    $("zipSwitcherBox").classList.add("hidden");
  }
}

function renderGlossaryUI(glossaryObj, glossaryCount) {
  const pillBtn = $("glossaryPillBtn");
  const pillText = $("glossaryPillText");
  const listBox = $("glossaryListBox");

  latestGlossary = glossaryObj && typeof glossaryObj === "object" ? glossaryObj : {};
  const entries = Object.entries(latestGlossary);
  const count = glossaryCount || entries.length;

  if (count <= 0 || entries.length === 0) {
    pillBtn.classList.add("hidden");
    listBox.classList.add("hidden");
    listBox.innerHTML = "";
    return;
  }

  pillText.textContent = t(`${count} 译名锁定`, `${count} terms`);
  pillBtn.classList.remove("hidden");

  listBox.innerHTML = "";
  entries.slice(0, 14).forEach(([src, dst]) => {
    const chip = document.createElement("span");
    chip.className = "glossary-chip";
    const srcNode = document.createTextNode(`${src} → `);
    const b = document.createElement("b");
    b.textContent = dst;
    chip.appendChild(srcNode);
    chip.appendChild(b);
    listBox.appendChild(chip);
  });
  listBox.classList.toggle("hidden", !glossaryExpanded);
}

async function refreshBatchTranslationStatus() {
  const txtEl = $("batchStatusText");
  const barWrap = $("batchBarWrap");
  const barFill = $("batchBarFill");
  const startBtn = $("startBatchBtn");
  const startBtnText = $("startBatchBtnText");
  const expBiBtn = $("exportBilingualBtn");
  const expTrBtn = $("exportTargetBtn");

  const tab = await getActiveNetflixTab();
  if (!tab) {
    txtEl.textContent = t(
      "打开 Netflix 影片播放页并开启原文字幕（如 English），将自动截获全片字幕并提前翻译。",
      "Open a Netflix playback tab with any source subtitle enabled to auto-capture and pre-translate the full movie."
    );
    barWrap.classList.add("hidden");
    startBtn.classList.add("hidden");
    expBiBtn.classList.add("hidden");
    expTrBtn.classList.add("hidden");
    renderGlossaryUI({}, 0);
    return;
  }

  try {
    const st = await chrome.tabs.sendMessage(tab.id, { type: "GET_AI_BATCH_STATUS" });
    if (!st?.isWatchPage) {
      txtEl.textContent = t(
        "点开一部 Netflix 影片进入播放画面后，即可自动启动整片批量预译。",
        "Enter a Netflix movie playback screen to activate full-movie pre-translation."
      );
      barWrap.classList.add("hidden");
      startBtn.classList.add("hidden");
      expBiBtn.classList.add("hidden");
      expTrBtn.classList.add("hidden");
      renderGlossaryUI({}, 0);
      return;
    }

    renderGlossaryUI(st.glossary, st.glossaryCount);

    if (st.running && st.total > 0) {
      const pct = Math.round((st.done / st.total) * 100);
      const cacheNote =
        st.restoredFromDisk > 0
          ? t(`（含缓存恢复 ${st.restoredFromDisk} 句）`, ` (${st.restoredFromDisk} cached)`)
          : "";
      txtEl.textContent = t(
        `正在整片批量预译：${st.done} / ${st.total} 句 (${pct}%)${cacheNote} · 当前播放处优先`,
        `Pre-translating full movie: ${st.done} / ${st.total} cues (${pct}%)${cacheNote} · Playhead-first`
      );
      barFill.style.width = `${pct}%`;
      barWrap.classList.remove("hidden");
      startBtn.classList.add("hidden");
      expBiBtn.classList.toggle("hidden", st.done < 5);
      expTrBtn.classList.toggle("hidden", st.done < 5);
      return;
    }

    if (st.total > 0 && st.done >= st.total) {
      const fromCache = st.restoredFromDisk >= st.total;
      txtEl.textContent = fromCache
        ? t(
            `已从本机持久缓存秒开（共 ${st.total} 句 · 0 Token 消耗），全程 0 延迟对轴播放。`,
            `Instantly restored from local cache (${st.total} cues · 0 tokens used), playing with 0ms latency.`
          )
        : t(
            `整部影片已全部翻译完成（共 ${st.total} 句），已写入本机持久缓存，随时可导出：`,
            `Entire movie translated (${st.total} cues) and saved to local cache. Export anytime:`
          );
      barFill.style.width = "100%";
      barWrap.classList.remove("hidden");
      startBtnText.textContent = t("重新整片翻译", "Re-translate");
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
        `已截获 Netflix 完整字幕轨${langNote}（共 ${st.capturedCount} 句）${st.lastError ? ` · 上次暂停：${st.lastError}` : ""}`,
        `Captured Netflix full track${langNote} (${st.capturedCount} cues)${st.lastError ? ` · Paused: ${st.lastError}` : ""}`
      );
      startBtnText.textContent = t(`立即翻译整部影片（${st.capturedCount} 句）`, `Translate full movie (${st.capturedCount} cues)`);
      startBtn.classList.remove("hidden");
    } else if (st.hasLocalCues) {
      txtEl.textContent = t(
        `可直接对已挂载的本地外语字幕（${st.localCount} 句）执行整片 AI 翻译：`,
        `Ready to pre-translate loaded local subtitle (${st.localCount} cues):`
      );
      startBtnText.textContent = t(`批量翻译整份字幕（${st.localCount} 句）`, `Pre-translate loaded file (${st.localCount} cues)`);
      startBtn.classList.remove("hidden");
    } else {
      txtEl.textContent = t(
        "在 Netflix 播放器右下角点选任一原文字幕（如 English），即可自动截获全片字幕并启动预译。",
        "Select or toggle any source subtitle (e.g. English) in Netflix's player menu to auto-capture the full movie."
      );
      startBtn.classList.add("hidden");
    }
  } catch (_) {
    txtEl.textContent = t(
      "请先刷新一次 Netflix 播放页（Cmd/Ctrl+R）以激活整片字幕截获。",
      "Refresh your Netflix playback tab once to activate full-movie track capture."
    );
    barWrap.classList.add("hidden");
    startBtn.classList.add("hidden");
    expBiBtn.classList.add("hidden");
    expTrBtn.classList.add("hidden");
    renderGlossaryUI({}, 0);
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
      showAiStatus("err", t("暂无可导出的已翻译字幕。", "No translated subtitles available to export yet."));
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
    showAiStatus("err", err.message);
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

    const dot = document.createElement("span");
    const tier = item.ms <= 750 ? "fast" : item.ms <= 1400 ? "mid" : "slow";
    dot.className = `speed-dot ${tier}`;

    const speedLabel =
      tier === "fast"
        ? t("极速", "Fast")
        : tier === "mid"
          ? t("适中", "Moderate")
          : t("偏慢", "Slow");

    const msText = document.createElement("span");
    msText.textContent = `${speedLabel} · ${item.ms}ms`;

    right.appendChild(dot);
    right.appendChild(msText);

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

  currentMode = cfg.mode === "ai" ? "ai" : "local";
  currentOffset = Number(cfg.timeOffset) || 0;

  updateTargetLangUI();
  switchProvider($("provider").value, true);
  setActiveColor(cfg.textColor);
  switchTab(currentMode, false);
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

document.querySelectorAll(".nav-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    showAiStatus("", "");
    switchTab(btn.dataset.tab, true);
  });
});

$("glossaryPillBtn").addEventListener("click", () => {
  glossaryExpanded = !glossaryExpanded;
  $("glossaryListBox").classList.toggle("hidden", !glossaryExpanded || Object.keys(latestGlossary).length === 0);
});

$("pickFileBtn").addEventListener("click", () => $("subFileInput").click());

$("subFileInput").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const tab = await getActiveNetflixTab();
  if (!tab) {
    setLocalStatus(
      "err",
      t("请先切到正在播放的 Netflix 标签页，再导入字幕或压缩包。", "Please switch to an active Netflix playback tab first.")
    );
    e.target.value = "";
    return;
  }

  try {
    const buf = await file.arrayBuffer();
    if (/\.zip$/i.test(file.name)) {
      const entries = await window.NFSubZipUtils.extractSubtitlesFromZip(buf);
      if (!entries.length) {
        setLocalStatus(
          "err",
          t("压缩包内未找到 .srt / .ass / .vtt 字幕文件。", "No .srt / .ass / .vtt files found inside this ZIP archive.")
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
        setLocalStatus("err", res?.error || "Failed to load ZIP subtitle");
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
        setLocalStatus("err", res?.error || t("字幕解析失败", "Subtitle parse failed"));
      }
    }
  } catch (_) {
    setLocalStatus(
      "err",
      t("请先刷新一次 Netflix 播放页（Cmd/Ctrl+R），再重新导入。", "Please refresh your Netflix tab first, then try again.")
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
  autoSaveTimer = setTimeout(() => saveSettings(true), 420);
}

$("targetLang").addEventListener("change", () => {
  updateTargetLangUI();
  saveSettings(true);
});
$("customTargetLang").addEventListener("input", () => {
  updateStylePreview();
  scheduleAutoSave();
});
$("customTargetLang").addEventListener("change", () => saveSettings(true));
$("apiKey").addEventListener("input", scheduleAutoSave);
$("apiKey").addEventListener("change", () => saveSettings(true));
$("model").addEventListener("input", scheduleAutoSave);
$("model").addEventListener("change", () => saveSettings(true));
$("apiBaseUrl").addEventListener("input", scheduleAutoSave);
$("apiBaseUrl").addEventListener("change", () => saveSettings(true));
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
  const nextVisible = inp.type === "password";
  inp.type = nextVisible ? "text" : "password";
  $("eyeOpenSvg").classList.toggle("hidden", nextVisible);
  $("eyeClosedSvg").classList.toggle("hidden", !nextVisible);
});

$("fetchedModelSelect").addEventListener("change", (e) => {
  if (!e.target.value) return;
  $("model").value = e.target.value;
  saveSettings(true);
});

$("fetchModelsBtn").addEventListener("click", async () => {
  const btn = $("fetchModelsBtn");
  const btnTxt = $("fetchModelsBtnText");
  const dict = I18N[currentUiLang] || I18N.en;
  const current = collectSettings();
  btn.disabled = true;
  btnTxt.textContent = dict.fetchingModelsBtn;
  showAiStatus("info", t("正在从接口拉取可用模型列表...", "Fetching available models from endpoint..."));

  try {
    const res = await chrome.runtime.sendMessage({
      type: "FETCH_MODELS",
      settings: current
    });
    if (res && res.ok && Array.isArray(res.models)) {
      if (res.models.length === 0) {
        showAiStatus("info", t("接口未返回模型列表，可直接手动输入模型名。", "No models listed by endpoint—type any model ID directly."));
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
            `已拉取 ${res.models.length} 个可用模型，可在下拉框点选或自由手填。`,
            `Fetched ${res.models.length} models. Select from the dropdown or type any ID.`
          )
        );
      }
    } else {
      showAiStatus("err", res?.error || t("拉取模型失败", "Failed to fetch models"));
    }
  } catch (err) {
    showAiStatus("err", err.message);
  } finally {
    btn.disabled = false;
    btnTxt.textContent = dict.fetchModelsBtn;
  }
});

$("enabled").addEventListener("change", () => saveSettings(true));
$("displayMode").addEventListener("change", () => {
  updateStylePreview();
  saveSettings(true);
});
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
      showAiStatus("err", res.error);
    }
    refreshBatchTranslationStatus();
  } catch (err) {
    showAiStatus("err", err.message);
  }
});

$("translateLocalWithAiBtn").addEventListener("click", async () => {
  switchTab("ai", true);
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
      showAiStatus("err", res.error);
    }
    refreshBatchTranslationStatus();
  } catch (err) {
    showAiStatus("err", err.message);
  }
});

$("exportBilingualBtn").addEventListener("click", () => triggerDownloadSrt(true));
$("exportTargetBtn").addEventListener("click", () => triggerDownloadSrt(false));

setInterval(() => {
  if (activeTab === "ai") {
    refreshBatchTranslationStatus();
  }
}, 900);

$("fontSize").addEventListener("input", (e) => {
  $("fontSizeVal").textContent = `${e.target.value}px`;
  updateStylePreview();
  saveSettings(true);
});
$("bottomOffset").addEventListener("input", (e) => {
  $("bottomOffsetVal").textContent = `${e.target.value}%`;
  updateStylePreview();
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
  showAiStatus("info", t("正在试译台词...", "Translating sample dialogue..."));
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
      showAiStatus("ok", t(`试译完成（耗时 ${res.ms}ms）`, `Translated in ${res.ms}ms`));
    } else {
      showAiStatus("err", res?.error || t("试译失败", "Test failed"));
    }
  } catch (err) {
    showAiStatus("err", err.message);
  }
});

$("clearCacheBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "CLEAR_CACHE" });
  showAiStatus("ok", t("已清空内存与本机持久翻译缓存。", "Cleared memory and persistent movie caches."));
});

init();
