// Netflix Subtitles Helper v3.0 - Background Service Worker
// - 13+ Cloud & Local AI Providers (Gemini, Claude, OpenRouter, DeepSeek, OpenAI, Groq, xAI,
//   SiliconFlow, Qwen, Ollama, LM Studio, Custom) + live model list fetching
// - 14+ Target Languages + custom language support
// - Anti-misalignment [#ID] batch pre-translation with auto self-healing
// - Automatic Whole-Movie Character & Proper-Noun Glossary locking across all batches
// - IndexedDB persistent per-movie translation cache (zero wasted tokens across reloads/sessions)

const DEFAULT_SETTINGS = {
  enabled: true,
  mode: "local",
  preTranslateMovie: true,
  uiLang: "auto", // auto | zh | en
  targetLang: "zh-CN",
  customTargetLang: "",
  provider: "gemini",
  apiKey: "",
  apiBaseUrl: "",
  model: "",
  providerConfigs: {},
  displayMode: "zh_only", // zh_only (target_only) | bilingual
  fontSize: 30,
  bottomOffset: 10,
  textColor: "#FFFFFF",
  styleHint: "natural", // natural | concise
  fallbackToGoogle: true
};

const PROVIDER_PRESETS = {
  gemini: {
    label: "Google Gemini",
    defaultModel: "gemini-2.5-flash",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    requiresKey: true
  },
  anthropic: {
    label: "Anthropic Claude",
    defaultModel: "claude-haiku-4-5",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    requiresKey: true
  },
  openrouter: {
    label: "OpenRouter",
    defaultModel: "google/gemini-2.5-flash",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    requiresKey: true
  },
  deepseek: {
    label: "DeepSeek",
    defaultModel: "deepseek-chat",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    requiresKey: true
  },
  openai: {
    label: "OpenAI",
    defaultModel: "gpt-4o-mini",
    defaultBaseUrl: "https://api.openai.com/v1",
    requiresKey: true
  },
  groq: {
    label: "Groq",
    defaultModel: "llama-3.3-70b-versatile",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    requiresKey: true
  },
  xai: {
    label: "xAI Grok",
    defaultModel: "grok-3-mini",
    defaultBaseUrl: "https://api.x.ai/v1",
    requiresKey: true
  },
  siliconflow: {
    label: "SiliconFlow",
    defaultModel: "Qwen/Qwen2.5-7B-Instruct",
    defaultBaseUrl: "https://api.siliconflow.cn/v1",
    requiresKey: true
  },
  qwen: {
    label: "Alibaba Qwen",
    defaultModel: "qwen-plus",
    defaultBaseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    requiresKey: true
  },
  ollama: {
    label: "Ollama (Local)",
    defaultModel: "qwen2.5:7b",
    defaultBaseUrl: "http://127.0.0.1:11434/v1",
    requiresKey: false
  },
  lmstudio: {
    label: "LM Studio (Local)",
    defaultModel: "local-model",
    defaultBaseUrl: "http://127.0.0.1:1234/v1",
    requiresKey: false
  },
  custom: {
    label: "Custom OpenAI API",
    defaultModel: "gpt-4o-mini",
    defaultBaseUrl: "https://api.openai.com/v1",
    requiresKey: false
  },
  google_free: {
    label: "Google Translate",
    defaultModel: "google-gtx",
    defaultBaseUrl: "https://translate.googleapis.com",
    requiresKey: false
  }
};

const TARGET_LANGUAGES = {
  "zh-CN": {
    name: "Simplified Chinese (简体中文)",
    googleCode: "zh-CN",
    notes: "Use natural, conversational Mainland Chinese cinema phrasing and idioms."
  },
  "zh-TW": {
    name: "Traditional Chinese (繁體中文)",
    googleCode: "zh-TW",
    notes: "Use authentic Traditional Chinese characters and idiomatic Taiwan/Hong Kong cinema phrasing."
  },
  en: {
    name: "English",
    googleCode: "en",
    notes: "Use natural, idiomatic conversational English suitable for cinema subtitles."
  },
  ja: {
    name: "Japanese (日本語)",
    googleCode: "ja",
    notes: "Use natural Japanese cinema subtitle style—concise, matching speaker relationships and tone rather than stiff textbook phrasing."
  },
  ko: {
    name: "Korean (한국어)",
    googleCode: "ko",
    notes: "Use natural Korean movie subtitle phrasing matching speaker politeness levels and emotion."
  },
  es: {
    name: "Spanish (Español)",
    googleCode: "es",
    notes: "Use natural, idiomatic Spanish cinema subtitle phrasing."
  },
  fr: {
    name: "French (Français)",
    googleCode: "fr",
    notes: "Use natural, idiomatic French cinema subtitle phrasing."
  },
  de: {
    name: "German (Deutsch)",
    googleCode: "de",
    notes: "Use natural, idiomatic German cinema subtitle phrasing."
  },
  pt: {
    name: "Portuguese (Português)",
    googleCode: "pt",
    notes: "Use natural, idiomatic Portuguese cinema subtitle phrasing."
  },
  ru: {
    name: "Russian (Русский)",
    googleCode: "ru",
    notes: "Use natural, idiomatic Russian cinema subtitle phrasing."
  },
  vi: {
    name: "Vietnamese (Tiếng Việt)",
    googleCode: "vi",
    notes: "Use natural Vietnamese cinema phrasing with appropriate speaker pronouns."
  },
  th: {
    name: "Thai (ไทย)",
    googleCode: "th",
    notes: "Use natural, idiomatic Thai cinema subtitle phrasing."
  },
  ar: {
    name: "Arabic (العربية)",
    googleCode: "ar",
    notes: "Use clear, natural Modern Standard Arabic suitable for professional movie subtitles."
  },
  id: {
    name: "Indonesian (Bahasa Indonesia)",
    googleCode: "id",
    notes: "Use natural, idiomatic Indonesian movie subtitle phrasing."
  }
};

const NON_CHAT_MODEL_RE =
  /(whisper|tts|dall-e|embedding|text-embedding|moderation|rerank|babbage|davinci-002|stable-diffusion|flux|imagen|veo|audio-preview|realtime-preview|transcribe)/i;

const OTHER_DEFAULT_URLS = new Set(Object.values(PROVIDER_PRESETS).map((p) => p.defaultBaseUrl));

const MAX_CACHE_SIZE = 5000;
const MAX_PERSISTED_MOVIES = 60;
const translationCache = new Map();
const inflightRequests = new Map();

// ---------------- IndexedDB Persistent Movie Translation Store ----------------

let dbPromise = null;

function openMovieDb() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open("nf_subtitles_helper_v3", 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains("movies")) {
          const store = db.createObjectStore("movies", { keyPath: "movieKey" });
          store.createIndex("updatedAt", "updatedAt", { unique: false });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
  return dbPromise;
}

async function loadPersistedMovie(movieKey) {
  if (!movieKey) return null;
  const db = await openMovieDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction("movies", "readonly");
      const req = tx.objectStore("movies").get(movieKey);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch (_) {
      resolve(null);
    }
  });
}

async function savePersistedMoviePatch(movieKey, patchTranslations = {}, glossary = null) {
  if (!movieKey) return;
  const db = await openMovieDb();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction("movies", "readwrite");
      const store = tx.objectStore("movies");
      const getReq = store.get(movieKey);

      getReq.onsuccess = () => {
        const existing = getReq.result || {
          movieKey,
          translations: {},
          glossary: {},
          updatedAt: Date.now()
        };
        Object.assign(existing.translations, patchTranslations);
        if (glossary && typeof glossary === "object" && Object.keys(glossary).length > 0) {
          existing.glossary = { ...(existing.glossary || {}), ...glossary };
        }
        existing.updatedAt = Date.now();
        store.put(existing);

        // Prune oldest records beyond MAX_PERSISTED_MOVIES occasionally
        const countReq = store.count();
        countReq.onsuccess = () => {
          const excess = countReq.result - MAX_PERSISTED_MOVIES;
          if (excess > 0) {
            const idx = store.index("updatedAt");
            let removed = 0;
            idx.openCursor().onsuccess = (ev) => {
              const cursor = ev.target.result;
              if (cursor && removed < excess) {
                cursor.delete();
                removed++;
                cursor.continue();
              }
            };
          }
        };
      };
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch (_) {
      resolve(false);
    }
  });
}

async function deletePersistedMovie(movieKey) {
  if (!movieKey) return { ok: true };
  const db = await openMovieDb();
  if (!db) return { ok: true };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("movies", "readwrite");
      tx.objectStore("movies").delete(movieKey);
      tx.oncomplete = () => resolve({ ok: true });
      tx.onerror = () => resolve({ ok: true });
    } catch (_) {
      resolve({ ok: true });
    }
  });
}

async function clearPersistedMovies() {
  const db = await openMovieDb();
  if (!db) return { ok: true };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction("movies", "readwrite");
      tx.objectStore("movies").clear();
      tx.oncomplete = () => resolve({ ok: true });
      tx.onerror = () => resolve({ ok: true });
    } catch (_) {
      resolve({ ok: true });
    }
  });
}

// ---------------- Localization & Utility Helpers ----------------

function isZhUi(settings) {
  const pref = settings?.uiLang || "auto";
  if (pref === "zh") return true;
  if (pref === "en") return false;
  const nav = (typeof navigator !== "undefined" && navigator.language) || "en";
  return nav.toLowerCase().startsWith("zh");
}

function msg(settings, zh, en) {
  return isZhUi(settings) ? zh : en;
}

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

function resolveTargetLanguageInfo(settings) {
  const code = settings.targetLang || "zh-CN";
  if (code === "custom") {
    const customName = (settings.customTargetLang || "").trim() || "English";
    return {
      code: `custom:${customName}`,
      name: customName,
      googleCode: /^[a-z]{2}(-[A-Z]{2})?$/.test(customName) ? customName : "en",
      notes: `Translate naturally into ${customName} using authentic cinema dialogue phrasing.`
    };
  }
  const info = TARGET_LANGUAGES[code] || TARGET_LANGUAGES["zh-CN"];
  return { code, ...info };
}

function formatGlossaryInstruction(glossary) {
  if (!glossary || typeof glossary !== "object") return "";
  const pairs = Object.entries(glossary)
    .filter(([k, v]) => k && v)
    .slice(0, 16)
    .map(([k, v]) => `${k} = ${v}`);
  if (!pairs.length) return "";
  return `Locked character & term glossary (keep strictly consistent whenever these names appear): ${pairs.join("; ")}.`;
}

function buildSystemPrompt(settings, glossary = null) {
  const target = resolveTargetLanguageInfo(settings);
  const styleRule =
    settings.styleHint === "concise"
      ? "Keep translations tight, punchy, and concise so fast-paced dialogue can be read at a glance."
      : "Translate idiomatically like a top film localization director—preserve speaker tone, humor, slang, emotion, and subtext while avoiding stiff literal translation.";
  const glossaryLine = formatGlossaryInstruction(glossary);

  return [
    `You are an elite Netflix cinema subtitle translator. Translate the current subtitle line into ${target.name}.`,
    target.notes,
    styleRule,
    glossaryLine,
    "Strict rules:",
    `1. Output ONLY the translated subtitle line in ${target.name}. Never output explanations, notes, surrounding quotation marks, or the original source line.`,
    "2. If the current subtitle contains multiple lines (usually two speakers separated by a newline), preserve the line break or speaker dash structure.",
    "3. Use the provided previous lines of dialogue ONLY for context (pronouns, character tone, plot continuity)—translate ONLY the current subtitle.",
    "4. Keep pure music symbols (♪) intact if present."
  ]
    .filter(Boolean)
    .join("\n");
}

function buildUserPrompt(text, context) {
  const recent = Array.isArray(context) && context.length > 0 ? context.slice(-4) : [];
  if (recent.length === 0) {
    return `[Current subtitle — translate ONLY this line]:\n${text}`;
  }
  const ctxLines = recent.map((line, idx) => `[Context ${idx + 1}] ${line}`).join("\n");
  return `${ctxLines}\n\n[Current subtitle — translate ONLY this line]:\n${text}`;
}

function buildBatchSystemPrompt(settings, glossary = null) {
  const target = resolveTargetLanguageInfo(settings);
  const styleRule =
    settings.styleHint === "concise"
      ? "Keep each line tight and concise for fast reading."
      : "Translate naturally like a top cinema localization director—keep character tone, slang, humor, pronouns, and scene continuity coherent across the entire batch.";
  const glossaryLine = formatGlossaryInstruction(glossary);

  return [
    `You are an elite Netflix movie subtitle localization director. Translate every numbered subtitle cue into ${target.name}.`,
    target.notes,
    styleRule,
    glossaryLine,
    "Strict format rules:",
    "1. Every input cue begins with a tag like [#0], [#1], [#2]. You MUST output the exact same [#id] tag at the start of each translated line.",
    "2. NEVER merge two [#id] lines together and NEVER skip any [#id]. One input [#id] = one output [#id].",
    "3. If an input cue contains ' ⏎ ' (indicating a line break / two speakers within one cue), keep ' ⏎ ' in the translated line.",
    `4. Output ONLY the [#id] translated lines in ${target.name}—no commentary, no markdown fences, and do not repeat the source text.`
  ]
    .filter(Boolean)
    .join("\n");
}

function buildBatchUserPrompt(items, context) {
  const recent = Array.isArray(context) && context.length > 0 ? context.slice(-3) : [];
  const encodedLines = items.map((it) => `[#${it.id}] ${String(it.text).replace(/\r?\n+/g, " ⏎ ")}`).join("\n");
  if (recent.length === 0) {
    return encodedLines;
  }
  const ctxHeader = recent.map((line, i) => `(Prior context ${i + 1}: ${line})`).join("\n");
  return `${ctxHeader}\n\n[Translate every [#id] cue below]:\n${encodedLines}`;
}

function cleanTranslation(raw) {
  if (!raw) return "";
  let text = String(raw).trim();
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  text = text.replace(/^```[\s\S]*?\n|```$/g, "").trim();
  if (
    (text.startsWith("“") && text.endsWith("”")) ||
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("「") && text.endsWith("」")) ||
    (text.startsWith("『") && text.endsWith("』"))
  ) {
    text = text.slice(1, -1).trim();
  }
  text = text.replace(/^(\[Translation\]|Translation[:：]|\[译文\]|译文[:：]|翻译[:：])\s*/i, "").trim();
  return text;
}

function parseBatchTranslationOutput(rawOutput, expectedIds) {
  let cleaned = String(rawOutput || "").trim();
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  cleaned = cleaned.replace(/^```[\s\S]*?\n|```$/g, "").trim();

  const map = new Map();
  // Note: avoid /m flag so '$' strictly matches end-of-string, and never eat leading speaker dashes ('- ')!
  const regex =
    /(?:^|\r?\n)[ \t]*(?:\[\s*#(\d+)\s*\][ \t]*[:：]?|#(\d+)\b[ \t]*[:：.]?)[ \t]*([\s\S]*?)(?=\r?\n[ \t]*(?:\[\s*#\d+\s*\]|#\d+\b)|$)/g;
  let m;
  while ((m = regex.exec(cleaned)) !== null) {
    const id = Number(m[1] ?? m[2]);
    const val = cleanTranslation(String(m[3] || "").replace(/\s*⏎\s*/g, "\n"));
    if (!Number.isNaN(id) && val) {
      map.set(id, val);
    }
  }

  if (map.size === 0 && expectedIds.length > 0) {
    const rawLines = cleaned
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length === expectedIds.length) {
      expectedIds.forEach((id, idx) => {
        const val = cleanTranslation(rawLines[idx].replace(/^\d+[.)、:：\s-]+/, "").replace(/\s*⏎\s*/g, "\n"));
        if (val) map.set(id, val);
      });
    }
  }
  return map;
}

async function fetchWithTimeout(url, options, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function resolveRawBaseUrl(settings) {
  const provider = settings.provider || "gemini";
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.custom;
  const raw = (settings.apiBaseUrl || "").trim();
  if (!raw) return preset.defaultBaseUrl;
  if (raw !== preset.defaultBaseUrl && OTHER_DEFAULT_URLS.has(raw) && provider !== "custom") {
    return preset.defaultBaseUrl;
  }
  return raw;
}

function normalizeAnthropicV1Base(rawBase) {
  let base = (rawBase || PROVIDER_PRESETS.anthropic.defaultBaseUrl).trim().replace(/\/+$/, "");
  if (base.endsWith("/messages")) base = base.slice(0, -"/messages".length);
  if (!base.endsWith("/v1")) base = `${base}/v1`;
  return base;
}

function normalizeOpenAIBase(rawBase, provider) {
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.openai;
  let base = (rawBase || preset.defaultBaseUrl).trim().replace(/\/+$/, "");
  if (base.endsWith("/chat/completions")) base = base.slice(0, -"/chat/completions".length);
  if ((provider === "ollama" || provider === "lmstudio") && /^https?:\/\/[^/]+$/i.test(base)) {
    base = `${base}/v1`;
  }
  return base;
}

// ---------------- Unified Raw Model Request ----------------

const geminiNoThinkingConfigModels = new Set();
const openAiReasoningParamModels = new Set();

async function requestRawModelText(systemPrompt, userPrompt, settings, maxTokens = 200, timeoutMs = 10000) {
  const provider = settings.provider || "gemini";
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.custom;

  if (provider === "gemini") {
    const model = (settings.model || "gemini-2.5-flash").trim().replace(/^models\//, "");
    const baseUrl = resolveRawBaseUrl(settings).replace(/\/+$/, "");
    const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(settings.apiKey.trim())}`;
    const generationConfig = {
      temperature: 0.3,
      maxOutputTokens: maxTokens
    };
    if (!geminiNoThinkingConfigModels.has(model)) {
      // Gemini 2.5 Pro requires thinkingBudget >= 128; Flash/Flash-Lite support 0 for instant non-thinking output
      generationConfig.thinkingConfig = { thinkingBudget: model.includes("2.5-pro") ? 128 : 0 };
    }
    const body = {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig
    };
    let res = await fetchWithTimeout(
      url,
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
      timeoutMs
    );
    if (res.status === 400) {
      const errText = await res.text();
      if (errText.includes("thinkingConfig") || errText.includes("thinkingBudget")) {
        geminiNoThinkingConfigModels.add(model);
        delete body.generationConfig.thinkingConfig;
        res = await fetchWithTimeout(
          url,
          { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
          timeoutMs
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
    const out =
      data?.candidates?.[0]?.content?.parts
        ?.filter((p) => !p.thought)
        ?.map((p) => p.text || "")
        .join("") || "";
    if (!out) throw new Error(msg(settings, "Gemini 返回内容为空", "Gemini returned empty response"));
    return out;
  }

  if (provider === "anthropic") {
    const model = (settings.model || PROVIDER_PRESETS.anthropic.defaultModel).trim();
    const v1Base = normalizeAnthropicV1Base(resolveRawBaseUrl(settings));
    const res = await fetchWithTimeout(
      `${v1Base}/messages`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": settings.apiKey.trim(),
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true"
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature: 0.3,
          system: systemPrompt,
          messages: [{ role: "user", content: userPrompt }]
        })
      },
      timeoutMs
    );
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Claude HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }
    const data = await res.json();
    const out = Array.isArray(data?.content)
      ? data.content
          .filter((b) => b?.type === "text")
          .map((b) => b.text || "")
          .join("")
      : "";
    if (!out) throw new Error(msg(settings, "Claude 返回内容为空", "Claude returned empty response"));
    return out;
  }

  // OpenAI-compatible providers
  const baseUrl = normalizeOpenAIBase(resolveRawBaseUrl(settings), provider);
  const model = (settings.model || preset.defaultModel).trim();
  const headers = { "Content-Type": "application/json" };
  const key = (settings.apiKey || "").trim();
  if (key) headers.Authorization = `Bearer ${key}`;
  if (provider === "openrouter" || baseUrl.includes("openrouter.ai")) {
    headers["HTTP-Referer"] = "https://github.com/1924902988hu-del/netflix-subtitles-helper";
    headers["X-Title"] = "Netflix Subtitles Helper";
  }

  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt }
  ];
  const modelParamKey = `${provider}:${model}`;
  let body = openAiReasoningParamModels.has(modelParamKey)
    ? { model, max_completion_tokens: Math.round(maxTokens * 1.4), messages }
    : { model, temperature: 0.3, max_tokens: maxTokens, messages };

  if (!openAiReasoningParamModels.has(modelParamKey)) {
    if (provider === "openrouter" || baseUrl.includes("openrouter.ai")) {
      body.provider = { sort: "throughput" };
    }
    if (model.toLowerCase().includes("qwen3") && ["qwen", "siliconflow", "ollama", "custom"].includes(provider)) {
      body.enable_thinking = false;
      if (provider === "ollama") body.think = false;
    }
  }

  let res = await fetchWithTimeout(
    `${baseUrl}/chat/completions`,
    { method: "POST", headers, body: JSON.stringify(body) },
    timeoutMs
  );
  if (res.status === 400 || res.status === 422) {
    const errText = await res.text();
    if (
      errText.includes("max_completion_tokens") ||
      errText.includes("temperature") ||
      errText.includes("enable_thinking") ||
      errText.includes("think") ||
      errText.includes("provider")
    ) {
      openAiReasoningParamModels.add(modelParamKey);
      body = { model, max_completion_tokens: Math.round(maxTokens * 1.4), messages };
      res = await fetchWithTimeout(
        `${baseUrl}/chat/completions`,
        { method: "POST", headers, body: JSON.stringify(body) },
        timeoutMs
      );
    } else {
      throw new Error(`API HTTP ${res.status}: ${errText.slice(0, 180)}`);
    }
  }
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`API HTTP ${res.status}: ${errText.slice(0, 180)}`);
  }
  const data = await res.json();
  const out = data?.choices?.[0]?.message?.content || "";
  if (!out) throw new Error(msg(settings, "模型返回内容为空", "Model returned empty response"));
  return out;
}

async function translateViaGoogleFree(text, settings) {
  const target = resolveTargetLanguageInfo(settings);
  const tl = encodeURIComponent(target.googleCode || "zh-CN");
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetchWithTimeout(url, { method: "GET" }, 6000);
  if (!res.ok) {
    throw new Error(`Google Translate HTTP ${res.status}`);
  }
  const data = await res.json();
  const parts = Array.isArray(data?.[0]) ? data[0].map((seg) => seg?.[0] || "") : [];
  return cleanTranslation(parts.join(""));
}

// ---------------- Whole-Movie Character & Proper-Noun Glossary Builder ----------------

async function buildMovieGlossary(termsWithSamples, movieKey = "", settingsOverride = null) {
  const settings = settingsOverride ? { ...DEFAULT_SETTINGS, ...settingsOverride } : await getSettings();
  if (!Array.isArray(termsWithSamples) || termsWithSamples.length === 0) {
    return { ok: true, glossary: {} };
  }
  const preset = PROVIDER_PRESETS[settings.provider] || PROVIDER_PRESETS.custom;
  const hasKey = Boolean(settings.apiKey && settings.apiKey.trim());
  if (settings.provider === "google_free" || (preset.requiresKey && !hasKey)) {
    return { ok: true, glossary: {} };
  }

  const target = resolveTargetLanguageInfo(settings);
  const sysPrompt = [
    `You are a film localization lead creating a character and proper-noun glossary into ${target.name}.`,
    target.notes,
    "For each recurring name/term below, output one canonical translation in the exact format:",
    "SourceTerm = TranslatedTerm",
    "Output ONLY those lines—no bullets, no explanations, skip any term that is just a common everyday word."
  ].join("\n");

  const usrPrompt = termsWithSamples
    .slice(0, 12)
    .map((item, idx) => `${idx + 1}. ${item.term} (e.g. "${item.sample}")`)
    .join("\n");

  try {
    const raw = await requestRawModelText(sysPrompt, usrPrompt, settings, 320, 12000);
    const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/^```[\s\S]*?\n|```$/g, "").trim();
    const validSourceSet = new Map(termsWithSamples.map((t) => [t.term.toLowerCase(), t.term]));
    const glossary = {};

    for (const line of cleaned.split(/\r?\n/)) {
      const m = line.replace(/^\s*[-*\d.)]+\s*/, "").match(/^([^=→:：]+?)\s*(?:=|→|:|：)\s*(.+)$/);
      if (!m) continue;
      const rawKey = m[1].trim();
      const val = cleanTranslation(m[2].trim());
      const canonicalSource = validSourceSet.get(rawKey.toLowerCase()) || rawKey;
      if (canonicalSource && val && canonicalSource.length <= 40 && val.length <= 40) {
        glossary[canonicalSource] = val;
      }
    }

    if (movieKey && Object.keys(glossary).length > 0) {
      await savePersistedMoviePatch(movieKey, {}, glossary);
    }
    return { ok: true, glossary };
  } catch (err) {
    return { ok: false, glossary: {}, error: err.message };
  }
}

// ---------------- Live Model List Fetching ----------------

function scoreModelForRealtime(id) {
  const s = String(id).toLowerCase();
  let score = 0;
  if (/(reasoner|[-_/]r1\b|qwq|\bo1\b|\bo3\b|\bo4\b|thinking)/.test(s)) score -= 60;
  if (/(flash|haiku|mini|nano|instant|turbo|fast|lite)/.test(s)) score += 35;
  if (/(7b|8b|9b|14b|deepseek-chat|deepseek-v3)/.test(s)) score += 20;
  if (/(2\.5|4-5|4\.1|3\.3|v3)/.test(s)) score += 10;
  if (/preview|exp/.test(s)) score -= 3;
  return score;
}

function sortModelsForRealtime(models) {
  return Array.from(new Set(models)).sort((a, b) => scoreModelForRealtime(b) - scoreModelForRealtime(a) || a.localeCompare(b));
}

async function fetchAvailableModels(settingsInput) {
  const settings = { ...DEFAULT_SETTINGS, ...(settingsInput || {}) };
  const provider = settings.provider || "gemini";
  const preset = PROVIDER_PRESETS[provider] || PROVIDER_PRESETS.custom;
  const key = (settings.apiKey || "").trim();

  if (provider === "google_free") {
    return { ok: true, models: ["google-gtx"] };
  }

  if (preset.requiresKey && !key) {
    return {
      ok: false,
      error: msg(settings, "请先填写 API Key 再拉取模型列表", "Please enter your API Key before fetching models")
    };
  }

  try {
    if (provider === "gemini") {
      const base = resolveRawBaseUrl(settings).replace(/\/+$/, "");
      const res = await fetchWithTimeout(`${base}/models?key=${encodeURIComponent(key)}&pageSize=100`, { method: "GET" }, 9000);
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Gemini HTTP ${res.status}: ${errText.slice(0, 160)}`);
      }
      const data = await res.json();
      const models = (data?.models || [])
        .filter((m) => !Array.isArray(m.supportedGenerationMethods) || m.supportedGenerationMethods.includes("generateContent"))
        .map((m) => String(m.name || "").replace(/^models\//, ""))
        .filter((id) => id && !NON_CHAT_MODEL_RE.test(id));
      return { ok: true, models: sortModelsForRealtime(models) };
    }

    if (provider === "anthropic") {
      const v1Base = normalizeAnthropicV1Base(resolveRawBaseUrl(settings));
      const res = await fetchWithTimeout(
        `${v1Base}/models?limit=100`,
        {
          method: "GET",
          headers: {
            "x-api-key": key,
            "anthropic-version": "2023-06-01",
            "anthropic-dangerous-direct-browser-access": "true"
          }
        },
        9000
      );
      if (!res.ok) {
        const errText = await res.text();
        throw new Error(`Claude HTTP ${res.status}: ${errText.slice(0, 160)}`);
      }
      const data = await res.json();
      const models = (data?.data || []).map((m) => m?.id).filter(Boolean);
      return { ok: true, models: sortModelsForRealtime(models) };
    }

    const baseUrl = normalizeOpenAIBase(resolveRawBaseUrl(settings), provider);
    if (provider === "ollama") {
      try {
        const origin = baseUrl.replace(/\/v1$/i, "");
        const tagRes = await fetchWithTimeout(`${origin}/api/tags`, { method: "GET" }, 5000);
        if (tagRes.ok) {
          const tagData = await tagRes.json();
          const tagModels = (tagData?.models || []).map((m) => m?.name || m?.model).filter(Boolean);
          if (tagModels.length > 0) {
            return { ok: true, models: sortModelsForRealtime(tagModels) };
          }
        }
      } catch (_) {}
    }

    const headers = {};
    if (key) headers.Authorization = `Bearer ${key}`;
    const res = await fetchWithTimeout(`${baseUrl}/models`, { method: "GET", headers }, 9000);
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`HTTP ${res.status}: ${errText.slice(0, 160)}`);
    }
    const data = await res.json();
    const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : Array.isArray(data) ? data : [];
    const models = list
      .map((m) => (typeof m === "string" ? m : m?.id || m?.name || ""))
      .filter((id) => id && !NON_CHAT_MODEL_RE.test(id));

    return { ok: true, models: sortModelsForRealtime(models) };
  } catch (err) {
    const isLocal = provider === "ollama" || provider === "lmstudio";
    const fallbackMsg =
      err?.name === "AbortError"
        ? msg(settings, "拉取模型超时，请检查网络或接口地址", "Timed out fetching models—check network or Base URL")
        : isLocal
          ? msg(
              settings,
              `连接本地模型服务失败（请确认 ${preset.label} 已启动）：${err.message}`,
              `Could not reach local server (ensure ${preset.label} is running): ${err.message}`
            )
          : err.message || String(err);
    return { ok: false, error: fallbackMsg };
  }
}

// ---------------- Batch & Single Translation Orchestrators ----------------

async function performBatchTranslation(items, context = [], glossary = null, movieKey = "", settingsOverride = null) {
  const settings = settingsOverride ? { ...DEFAULT_SETTINGS, ...settingsOverride } : await getSettings();
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: true, translations: {} };
  }

  const target = resolveTargetLanguageInfo(settings);
  const preset = PROVIDER_PRESETS[settings.provider] || PROVIDER_PRESETS.custom;
  const effectiveModel = (settings.model || preset.defaultModel || "").trim();
  const makeKey = (txt) => `${settings.provider}|${effectiveModel}|${target.code}|${settings.styleHint}|${txt.trim()}`;

  const translations = {};
  const pending = [];

  for (const item of items) {
    const norm = String(item?.text || "").trim();
    if (!norm) {
      translations[item.id] = "";
      continue;
    }
    const hit = cacheGet(makeKey(norm));
    if (hit) {
      translations[item.id] = hit;
    } else {
      pending.push({ id: Number(item.id), text: norm });
    }
  }

  if (pending.length === 0) {
    if (movieKey) await savePersistedMoviePatch(movieKey, translations, glossary);
    return { ok: true, translations, cachedAll: true };
  }

  const start = Date.now();
  const hasKey = Boolean(settings.apiKey && settings.apiKey.trim());

  try {
    if (settings.provider === "google_free" || (preset.requiresKey && !hasKey && settings.fallbackToGoogle)) {
      const fbKey = (txt) => `google_free|google-gtx|${target.code}|${settings.styleHint}|${txt.trim()}`;
      const joined = pending.map((it) => `[#${it.id}] ${it.text.replace(/\r?\n+/g, " ⏎ ")}`).join("\n");
      const raw = await translateViaGoogleFree(joined, settings);
      const parsed = parseBatchTranslationOutput(raw, pending.map((p) => p.id));
      for (const it of pending) {
        const val = parsed.get(it.id) || (await translateViaGoogleFree(it.text, settings));
        if (val) {
          translations[it.id] = val;
          cacheSet(fbKey(it.text), val);
        }
      }
      if (movieKey && (settings.provider === "google_free" || movieKey.includes("google_free:google-gtx"))) {
        await savePersistedMoviePatch(movieKey, translations, glossary);
      }
      return { ok: true, translations, ms: Date.now() - start, engine: "google_free" };
    }

    if (preset.requiresKey && !hasKey) {
      throw new Error(msg(settings, "请先在插件弹窗中填写 API Key", "Please enter an API Key in the extension popup"));
    }

    const sysPrompt = buildBatchSystemPrompt(settings, glossary);
    const usrPrompt = buildBatchUserPrompt(pending, context);
    const maxOutTokens = Math.min(4096, Math.max(600, pending.length * 115));
    const rawOutput = await requestRawModelText(sysPrompt, usrPrompt, settings, maxOutTokens, 38000);
    const parsedMap = parseBatchTranslationOutput(
      rawOutput,
      pending.map((p) => p.id)
    );

    const missing = [];
    for (const it of pending) {
      const val = parsedMap.get(it.id);
      if (val) {
        translations[it.id] = val;
        cacheSet(makeKey(it.text), val);
      } else {
        missing.push(it);
      }
    }

    if (missing.length > 0 && missing.length <= 5) {
      await Promise.all(
        missing.map(async (it) => {
          const single = await performTranslation(it.text, context, settings, glossary);
          if (single?.ok && single.translation) {
            translations[it.id] = single.translation;
            cacheSet(makeKey(it.text), single.translation);
          }
        })
      );
    } else if (missing.length === pending.length) {
      throw new Error(msg(settings, "模型返回格式异常，未能解析批量编号", "Could not parse batch cue IDs from model output"));
    }

    if (movieKey) {
      await savePersistedMoviePatch(movieKey, translations, glossary);
    }

    return {
      ok: true,
      translations,
      ms: Date.now() - start,
      engine: settings.provider,
      model: effectiveModel
    };
  } catch (err) {
    if (settings.fallbackToGoogle && settings.provider !== "google_free") {
      try {
        const fbKey = (txt) => `google_free|google-gtx|${target.code}|${settings.styleHint}|${txt.trim()}`;
        const joined = pending.map((it) => `[#${it.id}] ${it.text.replace(/\r?\n+/g, " ⏎ ")}`).join("\n");
        const raw = await translateViaGoogleFree(joined, settings);
        const parsed = parseBatchTranslationOutput(raw, pending.map((p) => p.id));
        for (const it of pending) {
          const val = parsed.get(it.id) || (await translateViaGoogleFree(it.text, settings));
          if (val) {
            translations[it.id] = val;
            cacheSet(fbKey(it.text), val);
          }
        }
        // Do not overwrite the paid AI model's persistent IndexedDB movieKey with temporary error-fallback text
        return {
          ok: true,
          translations,
          ms: Date.now() - start,
          engine: "google_free_fallback",
          warning: err.message
        };
      } catch (_) {}
    }
    return {
      ok: false,
      error:
        err?.name === "AbortError"
          ? msg(settings, "批量翻译请求超时，系统将自动重试", "Batch translation timed out")
          : err.message || String(err),
      ms: Date.now() - start
    };
  }
}

async function performTranslation(text, context, settingsOverride = null, glossary = null) {
  const settings = settingsOverride ? { ...DEFAULT_SETTINGS, ...settingsOverride } : await getSettings();
  const normalized = (text || "").trim();
  if (!normalized) return { ok: true, translation: "", cached: true };

  const target = resolveTargetLanguageInfo(settings);
  const preset = PROVIDER_PRESETS[settings.provider] || PROVIDER_PRESETS.custom;
  const effectiveModel = (settings.model || preset.defaultModel || "").trim();
  const cacheKey = `${settings.provider}|${effectiveModel}|${target.code}|${settings.styleHint}|${normalized}`;

  if (!settingsOverride) {
    const hit = cacheGet(cacheKey);
    if (hit) {
      return { ok: true, translation: hit, cached: true, engine: settings.provider, model: effectiveModel };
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
      const hasKey = Boolean(settings.apiKey && settings.apiKey.trim());

      if (settings.provider === "google_free") {
        result = await translateViaGoogleFree(normalized, settings);
      } else if (preset.requiresKey && !hasKey) {
        if (settings.fallbackToGoogle && !settingsOverride) {
          usedEngine = "google_free_fallback";
          result = await translateViaGoogleFree(normalized, settings);
        } else {
          throw new Error(msg(settings, "请先在插件弹窗中填写 API Key", "Please enter an API Key in the extension popup"));
        }
      } else {
        const raw = await requestRawModelText(
          buildSystemPrompt(settings, glossary),
          buildUserPrompt(normalized, context),
          settings,
          200,
          11000
        );
        result = cleanTranslation(raw);
      }

      if (result && !settingsOverride && usedEngine === settings.provider) {
        cacheSet(cacheKey, result);
      }
      return {
        ok: true,
        translation: result,
        cached: false,
        engine: usedEngine,
        model: effectiveModel,
        targetName: target.name,
        ms: Date.now() - start
      };
    } catch (err) {
      if (settings.fallbackToGoogle && settings.provider !== "google_free" && !settingsOverride) {
        try {
          const fb = await translateViaGoogleFree(normalized, settings);
          if (fb) {
            cacheSet(`google_free|google-gtx|${target.code}|${settings.styleHint}|${normalized}`, fb);
            return {
              ok: true,
              translation: fb,
              cached: false,
              engine: "google_free_fallback",
              model: "google-gtx",
              warning: err.message,
              ms: Date.now() - start
            };
          }
        } catch (_) {}
      }
      return {
        ok: false,
        error:
          err?.name === "AbortError"
            ? msg(settings, "翻译请求超时，请检查网络或接口地址", "Translation timed out—check network or Base URL")
            : err.message || String(err),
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

// ---------------- Runtime Message Router ----------------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "TRANSLATE_SUBTITLE") {
    performTranslation(message.text, message.context || [], null, message.glossary || null).then(sendResponse);
    return true;
  }

  if (message.type === "TRANSLATE_BATCH") {
    performBatchTranslation(
      message.items || [],
      message.context || [],
      message.glossary || null,
      message.movieKey || "",
      message.settings || null
    ).then(sendResponse);
    return true;
  }

  if (message.type === "BUILD_MOVIE_GLOSSARY") {
    buildMovieGlossary(message.terms || [], message.movieKey || "", message.settings || null).then(sendResponse);
    return true;
  }

  if (message.type === "DELETE_PERSISTED_MOVIE") {
    deletePersistedMovie(message.movieKey || "").then(sendResponse);
    return true;
  }

  if (message.type === "LOAD_PERSISTED_MOVIE") {
    loadPersistedMovie(message.movieKey || "").then((record) => sendResponse({ ok: true, record }));
    return true;
  }

  if (message.type === "TEST_TRANSLATION") {
    const sampleText =
      (message.text || "").trim() ||
      "Are you kidding me? We only have five minutes before they lock the building!";
    const sampleCtx = ["Hurry up, grab the hard drive and move!"];
    performTranslation(sampleText, sampleCtx, message.settings).then(sendResponse);
    return true;
  }

  if (message.type === "FETCH_MODELS") {
    fetchAvailableModels(message.settings).then(sendResponse);
    return true;
  }

  if (message.type === "CLEAR_CACHE") {
    translationCache.clear();
    clearPersistedMovies().then(sendResponse);
    return true;
  }

  return false;
});
