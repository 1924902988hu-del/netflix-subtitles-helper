const DEFAULT_SETTINGS = {
  enabled: true,
  mode: "local", // local | ai
  provider: "gemini",
  apiKey: "",
  apiBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
  model: "gemini-2.5-flash",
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
    model: "gemini-2.5-flash",
    apiBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    showBaseUrl: false
  },
  deepseek: {
    model: "deepseek-chat",
    apiBaseUrl: "https://api.deepseek.com/v1",
    showBaseUrl: false
  },
  openai: {
    model: "gpt-4o-mini",
    apiBaseUrl: "https://api.openai.com/v1",
    showBaseUrl: false
  },
  custom: {
    model: "gpt-4o-mini",
    apiBaseUrl: "https://openrouter.ai/api/v1",
    showBaseUrl: true
  },
  google_free: {
    model: "google-gtx",
    apiBaseUrl: "https://translate.googleapis.com",
    showBaseUrl: false
  }
};

const $ = (id) => document.getElementById(id);

let currentMode = "local";
let selectedColor = "#FFFFFF";
let currentOffset = 0;

function decodeBuffer(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (_) {
    try {
      return new TextDecoder("gb18030").decode(bytes);
    } catch (__) {
      return new TextDecoder("utf-8").decode(bytes);
    }
  }
}

function showAiStatus(kind, text) {
  const box = $("statusBox");
  box.className = `status-box ${kind}`;
  box.textContent = text;
}

function renderOffset(val) {
  currentOffset = Math.round((Number(val) || 0) * 10) / 10;
  const sign = currentOffset > 0 ? "+" : "";
  const label = currentOffset > 0 ? "提前" : currentOffset < 0 ? "延后" : "同步";
  $("offsetVal").textContent = `${sign}${currentOffset.toFixed(1)} 秒（${label}）`;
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

function updateProviderVisibility(provider, applyDefaults = false) {
  const isFree = provider === "google_free";
  $("api-fields").classList.toggle("hidden", isFree);
  const preset = PRESETS[provider] || PRESETS.custom;
  $("baseUrlField").classList.toggle("hidden", !preset.showBaseUrl);
  if (applyDefaults && preset) {
    $("model").value = preset.model;
    $("apiBaseUrl").value = preset.apiBaseUrl;
  }
}

function setActiveColor(color) {
  selectedColor = color || "#FFFFFF";
  document.querySelectorAll(".color-dot").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.color.toUpperCase() === selectedColor.toUpperCase());
  });
}

function collectSettings() {
  return {
    enabled: $("enabled").checked,
    mode: currentMode,
    provider: $("provider").value,
    apiKey: $("apiKey").value.trim(),
    apiBaseUrl: $("apiBaseUrl").value.trim() || (PRESETS[$("provider").value]?.apiBaseUrl ?? ""),
    model: $("model").value.trim() || (PRESETS[$("provider").value]?.model ?? ""),
    displayMode: $("displayMode").value,
    fontSize: Number($("fontSize").value),
    bottomOffset: Number($("bottomOffset").value),
    textColor: selectedColor,
    styleHint: $("styleHint").value,
    fallbackToGoogle: $("fallbackToGoogle").checked,
    timeOffset: currentOffset
  };
}

async function saveSettings(silent = false) {
  await chrome.storage.local.set(collectSettings());
  if (!silent) {
    showAiStatus("ok", "✅ 设置已保存并实时生效。");
  }
}

async function getActiveNetflixTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const tab = tabs[0];
  if (!tab || !tab.id || !tab.url || !tab.url.startsWith("https://www.netflix.com/")) {
    return null;
  }
  return tab;
}

async function refreshLocalSubtitleStatus() {
  const box = $("localStatus");
  const clearBtn = $("clearLocalBtn");
  const tab = await getActiveNetflixTab();
  if (!tab) {
    box.className = "local-status";
    box.textContent = "请先切到正在播放的 Netflix 电影标签页，再选择或拖入字幕。";
    clearBtn.classList.add("hidden");
    return;
  }
  try {
    const res = await chrome.tabs.sendMessage(tab.id, { type: "GET_LOCAL_SUBTITLE_STATUS" });
    if (res?.loaded) {
      box.className = "local-status loaded";
      box.textContent = `✅ 已加载：${res.fileName}（共 ${res.count} 条字幕）`;
      clearBtn.classList.remove("hidden");
      renderOffset(res.timeOffset);
    } else if (res?.isWatchPage) {
      box.className = "local-status";
      box.textContent = "Netflix 播放页已就绪：点上方按钮选文件，或直接把字幕拖到画面上！";
      clearBtn.classList.add("hidden");
    } else {
      box.className = "local-status";
      box.textContent = "请先点开一部 Netflix 电影进入播放页，再加载字幕。";
      clearBtn.classList.add("hidden");
    }
  } catch (_) {
    box.className = "local-status";
    box.textContent = "如刚刚安装本插件，请先刷新一下 Netflix 播放页（Cmd+R）。";
    clearBtn.classList.add("hidden");
  }
}

async function init() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  const cfg = { ...DEFAULT_SETTINGS, ...stored };

  $("enabled").checked = Boolean(cfg.enabled);
  $("provider").value = cfg.provider;
  $("apiKey").value = cfg.apiKey || "";
  $("model").value = cfg.model || PRESETS[cfg.provider]?.model || "";
  $("apiBaseUrl").value = cfg.apiBaseUrl || PRESETS[cfg.provider]?.apiBaseUrl || "";
  $("styleHint").value = cfg.styleHint || "natural";
  $("fallbackToGoogle").checked = Boolean(cfg.fallbackToGoogle);
  $("displayMode").value = cfg.displayMode || "zh_only";
  $("fontSize").value = cfg.fontSize || 30;
  $("fontSizeVal").textContent = `${$("fontSize").value}px`;
  $("bottomOffset").value = cfg.bottomOffset || 10;
  $("bottomOffsetVal").textContent = `${$("bottomOffset").value}%`;

  renderOffset(cfg.timeOffset || 0);
  setActiveColor(cfg.textColor);
  updateProviderVisibility(cfg.provider, false);
  setMode(cfg.mode || "local", false);
  refreshLocalSubtitleStatus();
}

// Mode tab switching
document.querySelectorAll(".mode-tab").forEach((btn) => {
  btn.addEventListener("click", () => setMode(btn.dataset.mode, true));
});

// Local subtitle file picker
$("pickFileBtn").addEventListener("click", () => $("subFileInput").click());

$("subFileInput").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const tab = await getActiveNetflixTab();
  const box = $("localStatus");
  if (!tab) {
    box.className = "local-status err";
    box.textContent = "❌ 请先切到正在播放的 Netflix 标签页，再导入字幕文件。";
    return;
  }
  try {
    const buf = await file.arrayBuffer();
    const content = decodeBuffer(buf);
    const res = await chrome.tabs.sendMessage(tab.id, {
      type: "LOAD_LOCAL_SUBTITLE",
      fileName: file.name,
      content
    });
    if (res?.ok) {
      box.className = "local-status loaded";
      box.textContent = `✅ 已加载：${res.fileName}（共 ${res.count} 条字幕）`;
      $("clearLocalBtn").classList.remove("hidden");
    } else {
      box.className = "local-status err";
      box.textContent = `❌ ${res?.error || "字幕解析失败，请换一个 .srt/.ass 文件"}`;
    }
  } catch (_) {
    box.className = "local-status err";
    box.textContent = "❌ 请先刷新一下 Netflix 播放页（Cmd+R），再重新导入字幕。";
  } finally {
    e.target.value = "";
  }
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

// Timeline offset buttons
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

// AI & shared visual settings
$("provider").addEventListener("change", (e) => updateProviderVisibility(e.target.value, true));
$("toggleKey").addEventListener("click", () => {
  const inp = $("apiKey");
  inp.type = inp.type === "password" ? "text" : "password";
});
$("enabled").addEventListener("change", () => saveSettings(true));
$("displayMode").addEventListener("change", () => saveSettings(true));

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

$("testBtn").addEventListener("click", async () => {
  const current = collectSettings();
  await chrome.storage.local.set(current);
  showAiStatus("info", "⏳ 正在测试电影台词翻译...");
  try {
    const res = await chrome.runtime.sendMessage({
      type: "TEST_TRANSLATION",
      settings: current
    });
    if (res && res.ok) {
      showAiStatus("ok", `✅ 测试成功（${res.ms}ms）\n示例译文：「${res.translation}」`);
    } else {
      showAiStatus("err", `❌ 测试失败：${res?.error || "未知错误"}`);
    }
  } catch (err) {
    showAiStatus("err", `❌ 扩展通信异常：${err.message}`);
  }
});

$("clearCacheBtn").addEventListener("click", async () => {
  await chrome.runtime.sendMessage({ type: "CLEAR_CACHE" });
  showAiStatus("ok", "🧹 已清空 AI 翻译缓存。");
});

init();
