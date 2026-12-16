// Netflix AI Subtitle Translator - Background Service Worker
// Handles AI translation requests (no CORS issues), context-aware prompting, and in-memory LRU cache.

const DEFAULT_SETTINGS = {
  enabled: true,
  provider: "gemini", // gemini | deepseek | openai | custom | google_free
  apiKey: "",
  apiBaseUrl: "https://api.openai.com/v1",
  model: "gemini-2.5-flash",
  displayMode: "bilingual", // bilingual | zh_only
  fontSize: 28,
  bottomOffset: 10, // percentage from bottom (5 - 25)
  textColor: "#FFFFFF",
  styleHint: "natural", // natural | concise
  fallbackToGoogle: true
};

const PROVIDER_PRESETS = {
  gemini: {
    label: "Google Gemini（极速推荐）",
    defaultModel: "gemini-2.5-flash",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta"
  },
  deepseek: {
    label: "DeepSeek（中文台词极地道）",
    defaultModel: "deepseek-chat",
    defaultBaseUrl: "https://api.deepseek.com/v1"
  },
  openai: {
    label: "OpenAI（GPT-4o-mini）",
    defaultModel: "gpt-4o-mini",
    defaultBaseUrl: "https://api.openai.com/v1"
  },
  custom: {
    label: "自定义 OpenAI 兼容接口",
    defaultModel: "gpt-4o-mini",
    defaultBaseUrl: "https://openrouter.ai/api/v1"
  },
  google_free: {
    label: "免费免 Key 机翻（备用）",
    defaultModel: "google-gtx",
    defaultBaseUrl: "https://translate.googleapis.com"
  }
};

// Simple in-memory LRU cache (keeps last 800 subtitle translations per session)
const MAX_CACHE_SIZE = 800;
const translationCache = new Map();
const inflightRequests = new Map();

function cacheGet(key) {
  if (!translationCache.has(key)) return null;
  const val = translationCache.get(key);
  translationCache.delete(key);
  translationCache.set(key, val);
  return val;
}

function cacheSet(key, value) {
  if (translationCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = translationCache.keys().next().value;
    translationCache.delete(oldestKey);
  }
  translationCache.set(key, value);
}

async function getSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  return { ...DEFAULT_SETTINGS, ...stored };
}

function buildSystemPrompt(styleHint) {
  const styleRule =
    styleHint === "concise"
      ? "译文尽量简短精炼，控制在单行易读长度，适合快节奏动作片。"
      : "译文自然口语化、符合中文影视剧台词习惯，保留人物语气、幽默感和潜台词，避免翻译腔。";

  return [
    "你是一位顶级 Netflix 影视字幕翻译专家，将英文字幕实时意译为简体中文。",
    styleRule,
    "严格规则：",
    "1. 只输出当前这句台词的简体中文译文，绝不输出任何解释、注释、引号或原文。",
    "2. 如果原文有多行（用换行符分隔，通常是两位角色对话），保持对应换行或用破折号区分。",
    "3. 结合提供的前文语境准确把握人称、代词指代和情绪。",
    "4. 专有名词或拟声词按影视字幕惯例自然处理，如遇纯音乐符号(♪)可保留。"
  ].join("\n");
}

function buildUserPrompt(text, context) {
  const recent = Array.isArray(context) && context.length > 0 ? context.slice(-4) : [];
  if (recent.length === 0) {
    return `请翻译当前字幕：\n${text}`;
  }
  const ctxLines = recent.map((line, idx) => `[前文${idx + 1}] ${line}`).join("\n");
  return `${ctxLines}\n\n[当前字幕，请只翻译这一条]：\n${text}`;
}

function cleanTranslation(raw) {
  if (!raw) return "";
  let text = String(raw).trim();
  // Remove accidental surrounding quotes or markdown code blocks
  text = text.replace(/^```[\s\S]*?\n|```$/g, "").trim();
  if (
    (text.startsWith("“") && text.endsWith("”")) ||
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("「") && text.endsWith("」"))
  ) {
    text = text.slice(1, -1).trim();
  }
  text = text.replace(/^(\[译文\]|译文[:：]|翻译[:：])\s*/i, "").trim();
  return text;
}

async function fetchWithTimeout(url, options, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

async function translateViaGemini(text, context, settings) {
  const model = (settings.model || "gemini-2.5-flash").trim();
  const baseUrl = (settings.apiBaseUrl || "https://generativelanguage.googleapis.com/v1beta").replace(/\/+$/, "");
  const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.apiKey.trim())}`;

  const body = {
    system_instruction: {
      parts: [{ text: buildSystemPrompt(settings.styleHint) }]
    },
    contents: [
      {
        role: "user",
        parts: [{ text: buildUserPrompt(text, context) }]
      }
    ],
    generationConfig: {
      temperature: 0.3,
      maxOutputTokens: 160,
      thinkingConfig: { thinkingBudget: 0 }
    }
  };

  let res = await fetchWithTimeout(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    },
    9000
  );

  // Older Gemini models may reject thinkingConfig; retry once cleanly without it
  if (res.status === 400) {
    const errText = await res.text();
    if (errText.includes("thinkingConfig") || errText.includes("thinkingBudget")) {
      delete body.generationConfig.thinkingConfig;
      res = await fetchWithTimeout(
        url,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body)
        },
        9000
      );
    } else {
      throw new Error(`Gemini HTTP 400: ${errText.slice(0, 180)}`);
    }
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const data = await res.json();
  const translated = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
  if (!translated) {
    throw new Error("Gemini 返回内容为空");
  }
  return cleanTranslation(translated);
}

async function translateViaOpenAICompatible(text, context, settings) {
  const preset = PROVIDER_PRESETS[settings.provider] || PROVIDER_PRESETS.openai;
  const baseUrl = (settings.apiBaseUrl || preset.defaultBaseUrl).replace(/\/+$/, "");
  const model = (settings.model || preset.defaultModel).trim();
  const endpoint = baseUrl.endsWith("/chat/completions") ? baseUrl : `${baseUrl}/chat/completions`;

  const body = {
    model,
    temperature: 0.3,
    max_tokens: 160,
    messages: [
      { role: "system", content: buildSystemPrompt(settings.styleHint) },
      { role: "user", content: buildUserPrompt(text, context) }
    ]
  };

  const res = await fetchWithTimeout(
    endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${settings.apiKey.trim()}`
      },
      body: JSON.stringify(body)
    },
    9000
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`API HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }

  const data = await res.json();
  const translated = data?.choices?.[0]?.message?.content || "";
  if (!translated) {
    throw new Error("API 返回内容为空");
  }
  return cleanTranslation(translated);
}

async function translateViaGoogleFree(text) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetchWithTimeout(url, { method: "GET" }, 6000);
  if (!res.ok) {
    throw new Error(`Google 免费翻译 HTTP ${res.status}`);
  }
  const data = await res.json();
  const parts = Array.isArray(data?.[0]) ? data[0].map((seg) => seg?.[0] || "") : [];
  return cleanTranslation(parts.join(""));
}

async function performTranslation(text, context, settingsOverride = null) {
  const settings = settingsOverride ? { ...DEFAULT_SETTINGS, ...settingsOverride } : await getSettings();
  const normalized = text.trim();
  if (!normalized) return { ok: true, translation: "", cached: true };

  // Include provider + model in cache key so changing engines refreshes translations
  const cacheKey = `${settings.provider}|${settings.model}|${normalized}`;
  if (!settingsOverride) {
    const hit = cacheGet(cacheKey);
    if (hit) {
      return { ok: true, translation: hit, cached: true, engine: settings.provider };
    }
    if (inflightRequests.has(cacheKey)) {
      return inflightRequests.get(cacheKey);
    }
  }

  const task = (async () => {
    const start = Date.now();
    try {
      let result = "";
      let usedEngine = settings.provider;

      if (settings.provider === "google_free") {
        result = await translateViaGoogleFree(normalized);
      } else {
        if (!settings.apiKey || !settings.apiKey.trim()) {
          if (settings.fallbackToGoogle && !settingsOverride) {
            usedEngine = "google_free";
            result = await translateViaGoogleFree(normalized);
          } else {
            throw new Error("请先在插件弹窗中填写 API Key");
          }
        } else if (settings.provider === "gemini") {
          result = await translateViaGemini(normalized, context, settings);
        } else {
          result = await translateViaOpenAICompatible(normalized, context, settings);
        }
      }

      if (result && !settingsOverride) {
        cacheSet(cacheKey, result);
      }
      return {
        ok: true,
        translation: result,
        cached: false,
        engine: usedEngine,
        ms: Date.now() - start
      };
    } catch (err) {
      // Optional graceful fallback to Google Free during movie playback so subtitles never stay blank
      if (settings.fallbackToGoogle && settings.provider !== "google_free" && !settingsOverride) {
        try {
          const fb = await translateViaGoogleFree(normalized);
          if (fb) {
            cacheSet(cacheKey, fb);
            return {
              ok: true,
              translation: fb,
              cached: false,
              engine: "google_free_fallback",
              warning: err.message,
              ms: Date.now() - start
            };
          }
        } catch (_) {
          // Ignore fallback error and return original error
        }
      }
      return {
        ok: false,
        error: err?.name === "AbortError" ? "翻译请求超时，请检查网络或接口地址" : err.message || String(err),
        ms: Date.now() - start
      };
    } finally {
      inflightRequests.delete(cacheKey);
    }
  })();

  if (!settingsOverride) {
    inflightRequests.set(cacheKey, task);
  }
  return task;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "TRANSLATE_SUBTITLE") {
    performTranslation(message.text, message.context || []).then(sendResponse);
    return true;
  }

  if (message.type === "TEST_TRANSLATION") {
    const sampleText = message.text || "Are you kidding me? We only have five minutes before they lock the building!";
    const sampleCtx = ["Hurry up, grab the hard drive and move!"];
    performTranslation(sampleText, sampleCtx, message.settings).then(sendResponse);
    return true;
  }

  if (message.type === "CLEAR_CACHE") {
    translationCache.clear();
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
