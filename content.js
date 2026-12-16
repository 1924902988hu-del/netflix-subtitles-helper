// Netflix Subtitles Helper v3.0 - Content Script
// - Local .srt/.ass/.ssa/.vtt & direct .zip drag-and-drop mounting
// - Whole-movie TTML/WebVTT capture + playhead-first concurrent AI batch pre-translation (0ms latency)
// - IndexedDB persistent per-movie hydration (instant 0-token resume across reloads/days)
// - Automatic whole-movie recurring character & proper-noun glossary extraction & locking
// - Native fullscreen-compatible quick control dock embedded inside Netflix's playback view

(() => {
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
    displayMode: "zh_only", // zh_only (target_only) | bilingual
    fontSize: 30,
    bottomOffset: 10,
    textColor: "#FFFFFF",
    styleHint: "natural",
    fallbackToGoogle: true,
    timeOffset: 0
  };

  const COMMON_EN_STOPWORDS = new Set([
    "The", "This", "That", "These", "Those", "There", "Their", "They", "Then", "Than",
    "What", "When", "Where", "Which", "While", "Who", "Whom", "Whose", "Why", "How",
    "You", "Your", "Yours", "She", "Her", "Hers", "Him", "His", "Our", "Ours", "Its",
    "Are", "Was", "Were", "Been", "Have", "Has", "Had", "Did", "Does", "Doing", "Done",
    "Can", "Could", "Will", "Would", "Shall", "Should", "May", "Might", "Must",
    "Yes", "Yeah", "Yep", "Nope", "Nah", "Not", "Now", "Never", "Nothing", "Nobody",
    "Well", "Wait", "Look", "Listen", "Come", "Stop", "Let", "Just", "Only", "Still",
    "Here", "Right", "Okay", "Please", "Thank", "Thanks", "Sorry", "Hello", "Hey",
    "God", "Lord", "Jesus", "Christ", "Man", "Sir", "Madam", "Miss", "Mister", "Doctor",
    "One", "Two", "Three", "Four", "Five", "First", "Last", "Next", "Every", "Some",
    "Any", "All", "Both", "Each", "Other", "Another", "Such", "Very", "Too", "Also",
    "And", "But", "For", "Nor", "Yet", "Because", "Although", "Though", "Unless", "Until",
    "With", "From", "Into", "Onto", "Upon", "Over", "Under", "After", "Before", "About"
  ]);

  let settings = { ...DEFAULT_SETTINGS };

  // Overlay & In-Player Dock DOM refs
  let overlayEl = null;
  let zhLineEl = null;
  let enLineEl = null;
  let toastEl = null;
  let batchPillEl = null;
  let batchPillDotEl = null;
  let batchPillTextEl = null;
  let batchPillFillEl = null;
  let dropHintEl = null;
  let zipBackdropEl = null;
  let dockEl = null;
  let dockDotEl = null;
  let dockBadgeTextEl = null;
  let dockToggleBtn = null;
  let dockModeLocalBtn = null;
  let dockModeAiBtn = null;
  let dockDispBiBtn = null;
  let dockDispSingleBtn = null;
  let dockOffsetValEl = null;
  let dockFontValEl = null;
  let dockMetaTextEl = null;
  let dockExportBtn = null;
  let dockOpen = false;
  let dockHovered = false;
  let dockHideTimer = null;
  let toastTimer = null;
  let pillHideTimer = null;

  // Local subtitle & ZIP archive state
  let localCues = [];
  let localFileName = "";
  let zipArchiveName = "";
  let zipSubtitleEntries = [];
  let activeZipIndex = -1;
  let localSyncTimer = null;
  let lastLocalCueText = "";

  // Whole-movie AI batch pre-translation & Glossary state
  let capturedSourceCues = [];
  let capturedTrackLang = "";
  let capturedTrackPath = "";
  let aiTrackCues = [];
  let aiTrackSourceLabel = "";
  let aiMovieKey = "";
  let movieGlossary = {}; // { SourceName: TranslatedName }
  let aiBatchSignature = "";
  let aiBatchJobId = 0;
  let aiBatchRunning = false;
  let aiBatchDoneCount = 0;
  let aiBatchRestoredCount = 0;
  let aiBatchLastError = "";
  let aiTrackSyncTimer = null;
  let lastAiTrackCueKey = "";

  // Live single-line AI fallback state
  let currentSourceText = "";
  let currentRequestId = 0;
  let debounceTimer = null;
  let contextHistory = [];
  let timedTextObserver = null;
  let rootObserver = null;
  let observedTimedTextEl = null;
  let hasSeenNativeCue = false;
  let noSourceHintTimer = null;

  function isZhUi() {
    if (settings.uiLang === "zh") return true;
    if (settings.uiLang === "en") return false;
    return (navigator.language || "en").toLowerCase().startsWith("zh");
  }

  function t(zh, en) {
    return isZhUi() ? zh : en;
  }

  function isWatchPage() {
    return location.pathname.startsWith("/watch/");
  }

  function getWatchId() {
    const m = location.pathname.match(/^\/watch\/(\d+)/);
    return m ? m[1] : location.pathname;
  }

  function fastHashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function isAlreadyInTargetLang(str) {
    const cleaned = str.replace(/[\s\d\p{P}\p{S}]/gu, "");
    if (!cleaned) return false;

    const target = settings.targetLang || "zh-CN";
    const hasKana = /[\u3040-\u30ff]/.test(cleaned);
    const hasHangul = /[\uac00-\ud7af]/.test(cleaned);

    if (target === "zh-CN") {
      if (hasKana || hasHangul) return false;
      const han = (cleaned.match(/[\u4e00-\u9fff]/g) || []).length;
      return han / cleaned.length >= 0.55;
    }
    if (target === "ja") return hasKana;
    if (target === "ko") return hasHangul;
    if (target === "ru") return ((cleaned.match(/[\u0400-\u04ff]/g) || []).length / cleaned.length) >= 0.55;
    if (target === "ar") return ((cleaned.match(/[\u0600-\u06ff]/g) || []).length / cleaned.length) >= 0.55;
    if (target === "th") return ((cleaned.match(/[\u0e00-\u0e7f]/g) || []).length / cleaned.length) >= 0.55;
    return false;
  }

  // ---------------- Proper-Noun & Character Name Miner (< 4ms across 1500 cues) ----------------

  function mineRecurringProperNouns(cues) {
    if (!Array.isArray(cues) || cues.length < 12) return [];
    const counts = new Map(); // term -> { midSentenceCount, totalCount, sample }

    for (const cue of cues) {
      const line = String(cue.text || "").replace(/\s+/g, " ").trim();
      if (!line) continue;

      // 1) Latin proper nouns & two-word character names (e.g. "Rick Dalton", "Sharon", "Cielo")
      const latinRe = /\b([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)\b/g;
      let m;
      while ((m = latinRe.exec(line)) !== null) {
        const term = m[1];
        const firstWord = term.split(/\s+/)[0];
        if (COMMON_EN_STOPWORDS.has(term) || COMMON_EN_STOPWORDS.has(firstWord)) continue;
        // Check if preceded by sentence-ending punctuation or start of line
        const prefix = line.slice(0, m.index).trimEnd();
        const isSentenceStart = prefix.length === 0 || /[.!?…\-—"“'‘]$/.test(prefix);
        const rec = counts.get(term) || { mid: 0, total: 0, sample: line.slice(0, 80) };
        rec.total++;
        if (!isSentenceStart || term.includes(" ")) rec.mid++;
        counts.set(term, rec);
      }

      // 2) Japanese Katakana character/place names (2 to 10 chars)
      const kataRe = /[\u30A1-\u30FA\u30FC]{2,10}/g;
      let km;
      while ((km = kataRe.exec(line)) !== null) {
        const term = km[0];
        const rec = counts.get(term) || { mid: 0, total: 0, sample: line.slice(0, 60) };
        rec.total++;
        rec.mid++;
        counts.set(term, rec);
      }
    }

    const candidates = [];
    for (const [term, info] of counts.entries()) {
      const minThreshold = cues.length >= 150 ? 3 : 2;
      if (info.total >= minThreshold && info.mid >= 1) {
        candidates.push({ term, score: info.mid * 2 + info.total, sample: info.sample });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    return candidates.slice(0, 10);
  }

  // ---------------- Subtitle Decoders & Parsers ----------------

  function decodeSubtitleBuffer(buffer) {
    if (window.NFSubZipUtils?.decodeSubtitleBuffer) {
      return window.NFSubZipUtils.decodeSubtitleBuffer(buffer);
    }
    const bytes = new Uint8Array(buffer);
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (_) {
      return new TextDecoder("gb18030").decode(bytes);
    }
  }

  function decodeXmlEntities(str) {
    return str
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&");
  }

  function parseTimestampToSec(ts, tickRate = 10000000, frameRate = 24) {
    if (!ts) return NaN;
    const clean = ts.trim();
    if (/^\d+t$/i.test(clean)) return Number(clean.slice(0, -1)) / tickRate;
    if (/^\d+(\.\d+)?ms$/i.test(clean)) return Number(clean.slice(0, -2)) / 1000;
    if (/^\d+(\.\d+)?s$/i.test(clean)) return Number(clean.slice(0, -1));
    const norm = clean.replace(",", ".");
    const parts = norm.split(":");
    if (parts.length === 4) {
      const [h, m, s, f] = parts.map(Number);
      if ([h, m, s, f].some(Number.isNaN)) return NaN;
      return h * 3600 + m * 60 + s + f / frameRate;
    }
    const nums = parts.map(Number);
    if (nums.some(Number.isNaN)) return NaN;
    if (nums.length === 3) return nums[0] * 3600 + nums[1] * 60 + nums[2];
    if (nums.length === 2) return nums[0] * 60 + nums[1];
    return NaN;
  }

  function cleanCueText(raw) {
    return decodeXmlEntities(
      raw
        .replace(/^\uFEFF/, "")
        .replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/gi, "")
        .replace(/<rp\b[^>]*>[\s\S]*?<\/rp>/gi, "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/\\N|\\n/g, "\n")
        .replace(/\\h/g, " ")
        .replace(/\{[^}]*\}/g, "")
        .replace(/<[^>]+>/g, "")
    )
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n")
      .trim();
  }

  function parseNetflixTtml(xmlContent) {
    const tickMatch = xmlContent.match(/\btickRate\s*=\s*["'](\d+)["']/i);
    const frameMatch = xmlContent.match(/\bframeRate\s*=\s*["'](\d+(?:\.\d+)?)["']/i);
    const langMatch = xmlContent.match(/\bxml:lang\s*=\s*["']([^"']+)["']/i);
    const tickRate = tickMatch ? Number(tickMatch[1]) || 10000000 : 10000000;
    const frameRate = frameMatch ? Number(frameMatch[1]) || 24 : 24;
    const lang = langMatch ? langMatch[1] : "";

    const rawCues = [];
    const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    let m;
    while ((m = pRegex.exec(xmlContent)) !== null) {
      const attrs = m[1];
      const inner = m[2];
      const beginM = attrs.match(/\bbegin\s*=\s*["']([^"']+)["']/i);
      if (!beginM) continue;
      const endM = attrs.match(/\bend\s*=\s*["']([^"']+)["']/i);
      const durM = attrs.match(/\bdur\s*=\s*["']([^"']+)["']/i);

      const start = parseTimestampToSec(beginM[1], tickRate, frameRate);
      let end = endM ? parseTimestampToSec(endM[1], tickRate, frameRate) : NaN;
      if (Number.isNaN(end) && durM) {
        const dur = parseTimestampToSec(durM[1], tickRate, frameRate);
        if (!Number.isNaN(dur)) end = start + dur;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || end <= start) continue;

      const text = cleanCueText(inner);
      if (text) rawCues.push({ start, end, text });
    }

    rawCues.sort((a, b) => a.start - b.start || a.end - b.end);

    const merged = [];
    for (const cue of rawCues) {
      const prev = merged[merged.length - 1];
      if (prev && Math.abs(prev.start - cue.start) < 0.06 && Math.abs(prev.end - cue.end) < 0.06) {
        if (!prev.text.split("\n").includes(cue.text)) {
          prev.text = `${prev.text}\n${cue.text}`;
        }
      } else {
        merged.push({ ...cue });
      }
    }

    return { cues: merged, lang };
  }

  function parseSrtOrVtt(content) {
    const lines = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
    const cues = [];
    const timeRegex = /(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})/;

    let i = 0;
    while (i < lines.length) {
      const trimmed = lines[i].trim();
      // Skip WebVTT NOTE / STYLE metadata blocks
      if (/^(NOTE|STYLE)(\s|$)/i.test(trimmed)) {
        i++;
        while (i < lines.length && lines[i].trim() !== "") i++;
        continue;
      }
      const m = lines[i].match(timeRegex);
      if (!m) {
        i++;
        continue;
      }
      const start = parseTimestampToSec(m[1]);
      const end = parseTimestampToSec(m[2]);
      i++;
      const textLines = [];
      while (i < lines.length) {
        const cur = lines[i];
        if (cur.trim() === "") {
          i++;
          break;
        }
        if (timeRegex.test(cur)) break;
        if (/^\d+$/.test(cur.trim()) && i + 1 < lines.length && timeRegex.test(lines[i + 1])) {
          i++;
          break;
        }
        textLines.push(cur);
        i++;
      }
      if (!Number.isNaN(start) && !Number.isNaN(end) && end > start) {
        const text = cleanCueText(textLines.join("\n"));
        if (text) cues.push({ start, end, text });
      }
    }
    cues.sort((a, b) => a.start - b.start);
    return cues;
  }

  function parseAssOrSsa(content) {
    const lines = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
    const cues = [];
    let inEvents = false;
    let startIdx = 1;
    let endIdx = 2;
    let textIdx = 9;
    let formatCols = 10;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (/^\[Events\]/i.test(line)) {
        inEvents = true;
        continue;
      }
      if (/^\[.+\]$/.test(line)) {
        inEvents = false;
        continue;
      }
      if (!inEvents) continue;

      if (/^Format:/i.test(line)) {
        const fields = line
          .slice(7)
          .split(",")
          .map((s) => s.trim().toLowerCase());
        formatCols = fields.length;
        const s = fields.indexOf("start");
        const e = fields.indexOf("end");
        const tx = fields.indexOf("text");
        if (s !== -1) startIdx = s;
        if (e !== -1) endIdx = e;
        if (tx !== -1) textIdx = tx;
        continue;
      }

      if (/^Dialogue:/i.test(line)) {
        const payload = line.slice(9).trim();
        const parts = [];
        let cursor = 0;
        for (let i = 0; i < formatCols - 1; i++) {
          const comma = payload.indexOf(",", cursor);
          if (comma === -1) break;
          parts.push(payload.slice(cursor, comma).trim());
          cursor = comma + 1;
        }
        parts.push(payload.slice(cursor));
        if (parts.length <= Math.max(startIdx, endIdx, textIdx)) continue;

        const start = parseTimestampToSec(parts[startIdx]);
        const end = parseTimestampToSec(parts[endIdx]);
        if (Number.isNaN(start) || Number.isNaN(end) || end <= start) continue;

        const rawText = parts[textIdx];
        if (/\\p[1-9]/.test(rawText)) continue;
        const text = cleanCueText(rawText);
        if (text) cues.push({ start, end, text });
      }
    }
    cues.sort((a, b) => a.start - b.start);
    return cues;
  }

  function parseSubtitleContent(fileName, textContent) {
    const lower = (fileName || "").toLowerCase();
    if (/<tt[\s>]/i.test(textContent.slice(0, 2048))) {
      const { cues } = parseNetflixTtml(textContent);
      if (cues.length > 0) return cues;
    }
    if (lower.endsWith(".ass") || lower.endsWith(".ssa") || /\[Events\]/i.test(textContent)) {
      const cues = parseAssOrSsa(textContent);
      if (cues.length > 0) return cues;
    }
    return parseSrtOrVtt(textContent);
  }

  // ---------------- SRT Exporter ----------------

  function formatSrtTimestamp(sec) {
    const totalMs = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(totalMs / 3600000);
    const m = Math.floor((totalMs % 3600000) / 60000);
    const s = Math.floor((totalMs % 60000) / 1000);
    const ms = totalMs % 1000;
    const pad2 = (n) => String(n).padStart(2, "0");
    const pad3 = (n) => String(n).padStart(3, "0");
    return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
  }

  function buildExportSrtContent(bilingual = true) {
    const sourceList =
      aiTrackCues.length > 0
        ? aiTrackCues
        : localCues.map((c) => ({ start: c.start, end: c.end, translatedText: c.text, srcText: "" }));
    if (sourceList.length === 0) return "";
    const blocks = [];
    let seq = 1;
    for (const c of sourceList) {
      const tr = (c.translatedText || "").trim();
      const src = (c.srcText || "").trim();
      const body = bilingual && tr && src && tr !== src ? `${tr}\n${src}` : tr || src;
      if (!body) continue;
      blocks.push(`${seq++}\n${formatSrtTimestamp(c.start)} --> ${formatSrtTimestamp(c.end)}\n${body}`);
    }
    return blocks.join("\n\n") + "\n";
  }

  function downloadSrtDirectlyInPage(bilingual = true) {
    const srt = buildExportSrtContent(bilingual);
    if (!srt) {
      showToast(t("暂无可导出的字幕内容", "No translated subtitles available yet"));
      return;
    }
    const blob = new Blob(["\uFEFF" + srt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Netflix-${getWatchId()}-${settings.targetLang || "Sub"}-${bilingual ? "Bilingual" : "Translated"}.srt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast(t("已导出 .SRT 字幕文件", "Exported .SRT subtitle file"));
  }

  // ---------------- Whole-Movie Playhead-First Batch Pre-Translation + IndexedDB + Glossary ----------------

  function providerRequiresApiKey(provider) {
    return !["ollama", "lmstudio", "custom", "google_free"].includes(provider || "gemini");
  }

  function computeAiSettingsSignature() {
    const hasKey = Boolean(settings.apiKey && settings.apiKey.trim());
    const effectiveEngine =
      providerRequiresApiKey(settings.provider) && !hasKey && settings.fallbackToGoogle
        ? "google_free:google-gtx"
        : `${settings.provider}:${settings.model}`;
    return [
      effectiveEngine,
      settings.targetLang,
      settings.customTargetLang,
      settings.styleHint
    ].join("|");
  }

  function computeMovieStorageKey(sourceCues, sourceLabel) {
    const sampleFingerprint = `${sourceCues.length}:${sourceCues[0]?.text || ""}:${sourceCues[sourceCues.length - 1]?.text || ""}`;
    return `${getWatchId()}|${sourceLabel}|${fastHashString(sampleFingerprint)}|${computeAiSettingsSignature()}`;
  }

  function updateBatchPill(show, text = "", ratio = 0, isDone = false) {
    ensureOverlay();
    if (!batchPillEl || !batchPillTextEl || !batchPillFillEl || !batchPillDotEl) return;
    clearTimeout(pillHideTimer);
    if (!show) {
      batchPillEl.classList.remove("nf-ai-pill-show");
      return;
    }
    batchPillDotEl.classList.toggle("done", Boolean(isDone));
    batchPillTextEl.textContent = text;
    batchPillFillEl.style.width = `${Math.min(100, Math.max(0, Math.round(ratio * 100)))}%`;
    batchPillEl.classList.add("nf-ai-pill-show");
    syncDockControlsState();
  }

  function pickNextBatchFromPlayhead(batchSize) {
    const total = aiTrackCues.length;
    if (!total) return [];
    const video = document.querySelector("video");
    const nowSec = video ? video.currentTime : 0;

    let startPos = 0;
    let lo = 0;
    let hi = total - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (aiTrackCues[mid].end < nowSec) {
        lo = mid + 1;
      } else {
        startPos = mid;
        hi = mid - 1;
      }
    }

    let firstPendingIdx = -1;
    for (let step = 0; step < total; step++) {
      const idx = (startPos + step) % total;
      if (aiTrackCues[idx].state === "pending") {
        firstPendingIdx = idx;
        break;
      }
    }
    if (firstPendingIdx === -1) return [];

    const batch = [];
    for (let i = firstPendingIdx; i < total && batch.length < batchSize; i++) {
      if (aiTrackCues[i].state === "pending") {
        aiTrackCues[i].state = "inflight";
        batch.push(aiTrackCues[i]);
      } else if (batch.length > 0) {
        break;
      }
    }
    return batch;
  }

  async function startWholeMoviePreTranslation(sourceCues, sourceLabel = "netflix", forceRestart = false) {
    if (!Array.isArray(sourceCues) || sourceCues.length === 0) {
      return { ok: false, error: t("当前尚未捕获到完整字幕轨", "No full subtitle track available yet") };
    }

    const nextMovieKey = computeMovieStorageKey(sourceCues, sourceLabel);
    if (!forceRestart && nextMovieKey === aiBatchSignature && (aiBatchRunning || aiBatchDoneCount === aiTrackCues.length)) {
      startAiTrackSyncLoop();
      return { ok: true, alreadyRunning: true, total: aiTrackCues.length, done: aiBatchDoneCount };
    }

    const requiresKey = providerRequiresApiKey(settings.provider);
    const hasKey = Boolean(settings.apiKey && settings.apiKey.trim());
    if (requiresKey && !hasKey && !settings.fallbackToGoogle) {
      aiBatchRunning = false;
      aiBatchLastError = t("请先在插件弹窗中填写 API Key", "Please enter an API Key in the extension popup");
      updateBatchPill(true, aiBatchLastError, 0, false);
      pillHideTimer = setTimeout(() => updateBatchPill(false), 4500);
      return { ok: false, error: aiBatchLastError };
    }

    const jobId = ++aiBatchJobId;
    aiBatchSignature = nextMovieKey;
    aiMovieKey = nextMovieKey;
    aiTrackSourceLabel = sourceLabel;
    aiBatchLastError = "";
    aiBatchDoneCount = 0;
    aiBatchRestoredCount = 0;
    movieGlossary = {};
    lastAiTrackCueKey = "";

    // 1. Query IndexedDB persistent store first (or wipe stale entry when user forces a fresh re-translate)
    let persistedTranslations = {};
    if (forceRestart) {
      try {
        await chrome.runtime.sendMessage({ type: "DELETE_PERSISTED_MOVIE", movieKey: nextMovieKey });
      } catch (_) {}
    } else {
      try {
        const persistedResp = await chrome.runtime.sendMessage({
          type: "LOAD_PERSISTED_MOVIE",
          movieKey: nextMovieKey
        });
        if (jobId !== aiBatchJobId) return { ok: false };
        if (persistedResp?.ok && persistedResp.record) {
          persistedTranslations = persistedResp.record.translations || {};
          if (persistedResp.record.glossary && typeof persistedResp.record.glossary === "object") {
            movieGlossary = { ...persistedResp.record.glossary };
          }
        }
      } catch (_) {}
    }

    aiTrackCues = sourceCues.map((c, index) => {
      const saved = persistedTranslations[index];
      if (saved) {
        aiBatchDoneCount++;
        aiBatchRestoredCount++;
        return { index, start: c.start, end: c.end, srcText: c.text, translatedText: saved, state: "done" };
      }
      const alreadyTarget = isAlreadyInTargetLang(c.text);
      if (alreadyTarget) aiBatchDoneCount++;
      return {
        index,
        start: c.start,
        end: c.end,
        srcText: c.text,
        translatedText: alreadyTarget ? c.text : "",
        state: alreadyTarget ? "done" : "pending"
      };
    });

    startAiTrackSyncLoop();
    syncAiTrackSubtitleNow();
    syncDockControlsState();

    const total = aiTrackCues.length;
    if (aiBatchDoneCount >= total) {
      aiBatchRunning = false;
      const msgText =
        aiBatchRestoredCount > 0
          ? t(`已从本地缓存秒开整片字幕 (${total} 句 · 0 Token)`, `Restored full movie from local cache (${total} cues)`)
          : t(`字幕已就绪 (${total} 句)`, `Subtitles ready (${total} cues)`);
      updateBatchPill(true, msgText, 1, true);
      pillHideTimer = setTimeout(() => updateBatchPill(false), 3200);
      return { ok: true, total, done: aiBatchDoneCount, restoredFromDisk: aiBatchRestoredCount };
    }

    aiBatchRunning = true;
    updateBatchPill(
      true,
      t(
        `AI 整片预译中 ${aiBatchDoneCount} / ${total} (${Math.round((aiBatchDoneCount / total) * 100)}%)`,
        `Pre-translating ${aiBatchDoneCount} / ${total} (${Math.round((aiBatchDoneCount / total) * 100)}%)`
      ),
      aiBatchDoneCount / total,
      false
    );

    // 2. Build character & proper-noun glossary in parallel with Sprint Batch #1 (zero startup latency!)
    if (Object.keys(movieGlossary).length === 0) {
      const minedTerms = mineRecurringProperNouns(sourceCues);
      if (minedTerms.length > 0) {
        chrome.runtime
          .sendMessage({
            type: "BUILD_MOVIE_GLOSSARY",
            terms: minedTerms,
            movieKey: nextMovieKey
          })
          .then((res) => {
            if (jobId === aiBatchJobId && res?.ok && res.glossary) {
              movieGlossary = { ...res.glossary };
              syncDockControlsState();
            }
          })
          .catch(() => {});
      }
    }

    let isFirstSprint = true;
    let consecutiveErrors = 0;

    async function runWorker() {
      while (jobId === aiBatchJobId && settings.enabled && settings.mode === "ai") {
        const size = isFirstSprint ? 10 : 22;
        isFirstSprint = false;
        const batch = pickNextBatchFromPlayhead(size);
        if (batch.length === 0) break;

        const firstIdx = batch[0].index;
        const priorContext = [];
        for (let p = Math.max(0, firstIdx - 3); p < firstIdx; p++) {
          if (aiTrackCues[p]?.srcText) {
            priorContext.push(aiTrackCues[p].srcText.replace(/\s*\n\s*/g, " / "));
          }
        }

        try {
          const resp = await chrome.runtime.sendMessage({
            type: "TRANSLATE_BATCH",
            items: batch.map((b) => ({ id: b.index, text: b.srcText })),
            context: priorContext,
            glossary: movieGlossary,
            movieKey: nextMovieKey
          });

          if (jobId !== aiBatchJobId) return;

          if (resp && resp.ok && resp.translations) {
            consecutiveErrors = 0;
            for (const b of batch) {
              const tr = resp.translations[b.index];
              b.translatedText = tr || b.srcText;
              b.state = "done";
              aiBatchDoneCount++;
            }
            lastAiTrackCueKey = "";
            syncAiTrackSubtitleNow();
            const glossaryCount = Object.keys(movieGlossary).length;
            const glossarySuffix =
              glossaryCount > 0 ? t(` · 已锁定 ${glossaryCount} 译名`, ` · ${glossaryCount} names locked`) : "";
            updateBatchPill(
              true,
              t(
                `AI 整片预译中 ${aiBatchDoneCount} / ${total} (${Math.round((aiBatchDoneCount / total) * 100)}%)${glossarySuffix}`,
                `Pre-translating ${aiBatchDoneCount} / ${total} (${Math.round((aiBatchDoneCount / total) * 100)}%)${glossarySuffix}`
              ),
              aiBatchDoneCount / total,
              false
            );
          } else {
            consecutiveErrors++;
            aiBatchLastError = resp?.error || "Batch translation failed";
            batch.forEach((b) => {
              b.state = "pending";
            });
            if (consecutiveErrors >= 3) {
              aiBatchRunning = false;
              updateBatchPill(
                true,
                t(`整片预译暂停：${aiBatchLastError}`, `Pre-translate paused: ${aiBatchLastError}`),
                aiBatchDoneCount / total,
                false
              );
              pillHideTimer = setTimeout(() => updateBatchPill(false), 5000);
              return;
            }
            await new Promise((r) => setTimeout(r, 1200));
          }
        } catch (err) {
          if (jobId !== aiBatchJobId) return;
          consecutiveErrors++;
          aiBatchLastError = err?.message || "Extension communication error";
          batch.forEach((b) => {
            b.state = "pending";
          });
          if (consecutiveErrors >= 3) {
            aiBatchRunning = false;
            updateBatchPill(false);
            return;
          }
          await new Promise((r) => setTimeout(r, 1200));
        }
      }
    }

    Promise.all([runWorker(), runWorker()]).then(() => {
      if (jobId !== aiBatchJobId) return;
      aiBatchRunning = false;
      syncDockControlsState();
      if (aiBatchDoneCount >= total) {
        updateBatchPill(
          true,
          t(`整片翻译完成 (${total} 句 · 已永久缓存)`, `Full movie translated (${total} cues · cached)`),
          1,
          true
        );
        pillHideTimer = setTimeout(() => updateBatchPill(false), 4000);
      }
    });

    return { ok: true, started: true, total };
  }

  function stopWholeMoviePreTranslation() {
    aiBatchJobId++;
    aiBatchRunning = false;
    stopAiTrackSyncLoop();
    updateBatchPill(false);
  }

  function findActiveAiTrackCues(videoTimeSec) {
    if (!aiTrackCues.length) return null;
    const tSec = videoTimeSec + (Number(settings.timeOffset) || 0);
    if (tSec < 0) return null;

    let lo = 0;
    let hi = aiTrackCues.length - 1;
    let idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (aiTrackCues[mid].start <= tSec) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (idx === -1) return null;

    const active = [];
    const scanStart = Math.max(0, idx - 6);
    for (let i = scanStart; i <= idx; i++) {
      const c = aiTrackCues[i];
      if (c.start <= tSec && tSec <= c.end) active.push(c);
    }
    return active.length > 0 ? active : null;
  }

  function syncAiTrackSubtitleNow() {
    if (!settings.enabled || settings.mode !== "ai" || !isWatchPage() || !aiTrackCues.length) {
      return false;
    }
    const video = document.querySelector("video");
    if (!video) return false;

    const activeList = findActiveAiTrackCues(video.currentTime);
    if (!activeList) {
      if (lastAiTrackCueKey !== "__EMPTY__") {
        lastAiTrackCueKey = "__EMPTY__";
        clearOverlay();
      }
      return true;
    }

    const allReady = activeList.every((c) => c.state === "done" && c.translatedText);
    if (!allReady) return false;

    const primary = activeList.map((c) => c.translatedText).join("\n");
    const secondary = activeList.map((c) => c.srcText).join("\n");
    const key = `${primary}||${secondary}||${settings.displayMode}`;
    if (key !== lastAiTrackCueKey) {
      lastAiTrackCueKey = key;
      renderSubtitle(primary, secondary !== primary ? secondary : "", false);
    }
    return true;
  }

  let seekSprintInflight = false;

  async function triggerImmediateSeekSprint() {
    if (!aiBatchRunning || seekSprintInflight || !settings.enabled || settings.mode !== "ai" || !aiTrackCues.length) {
      return;
    }
    const video = document.querySelector("video");
    if (!video) return;
    const active = findActiveAiTrackCues(video.currentTime);
    if (active && active.every((c) => c.state === "done")) return;

    const jobId = aiBatchJobId;
    const sprintBatch = pickNextBatchFromPlayhead(8);
    if (!sprintBatch.length) return;

    seekSprintInflight = true;
    const firstIdx = sprintBatch[0].index;
    const priorContext = [];
    for (let p = Math.max(0, firstIdx - 2); p < firstIdx; p++) {
      if (aiTrackCues[p]?.srcText) {
        priorContext.push(aiTrackCues[p].srcText.replace(/\s*\n\s*/g, " / "));
      }
    }

    try {
      const resp = await chrome.runtime.sendMessage({
        type: "TRANSLATE_BATCH",
        items: sprintBatch.map((b) => ({ id: b.index, text: b.srcText })),
        context: priorContext,
        glossary: movieGlossary,
        movieKey: aiMovieKey
      });
      if (jobId !== aiBatchJobId) return;
      if (resp && resp.ok && resp.translations) {
        const total = aiTrackCues.length;
        for (const b of sprintBatch) {
          b.translatedText = resp.translations[b.index] || b.srcText;
          b.state = "done";
          aiBatchDoneCount++;
        }
        lastAiTrackCueKey = "";
        syncAiTrackSubtitleNow();
        updateBatchPill(
          true,
          t(
            `AI 整片预译中 ${aiBatchDoneCount} / ${total} (${Math.round((aiBatchDoneCount / total) * 100)}%)`,
            `Pre-translating ${aiBatchDoneCount} / ${total} (${Math.round((aiBatchDoneCount / total) * 100)}%)`
          ),
          aiBatchDoneCount / total,
          false
        );
      } else {
        sprintBatch.forEach((b) => {
          if (b.state === "inflight") b.state = "pending";
        });
      }
    } catch (_) {
      if (jobId === aiBatchJobId) {
        sprintBatch.forEach((b) => {
          if (b.state === "inflight") b.state = "pending";
        });
      }
    } finally {
      seekSprintInflight = false;
    }
  }

  function startAiTrackSyncLoop() {
    if (aiTrackSyncTimer) return;
    aiTrackSyncTimer = setInterval(syncAiTrackSubtitleNow, 90);
  }

  function stopAiTrackSyncLoop() {
    if (aiTrackSyncTimer) {
      clearInterval(aiTrackSyncTimer);
      aiTrackSyncTimer = null;
    }
  }

  function initNetflixTrackReceiver() {
    window.addEventListener("message", (e) => {
      if (e.source !== window || !e.data || e.data.source !== "nf-sub-helper-main") return;
      if (e.data.type !== "NF_SUB_TRACK_CAPTURED") return;

      const payload = e.data.payload;
      if (!payload || !payload.content) return;

      let parsedCues = [];
      let lang = "";
      if (/<tt[\s>]/i.test(payload.content.slice(0, 2048))) {
        const res = parseNetflixTtml(payload.content);
        parsedCues = res.cues;
        lang = res.lang;
      } else {
        parsedCues = parseSrtOrVtt(payload.content);
      }

      if (!parsedCues.length) return;
      if (
        capturedTrackPath === location.pathname &&
        capturedSourceCues.length >= 80 &&
        parsedCues.length < Math.max(30, Math.floor(capturedSourceCues.length * 0.2))
      ) {
        return;
      }

      capturedSourceCues = parsedCues;
      capturedTrackLang = lang;
      capturedTrackPath = location.pathname;
      hasSeenNativeCue = true;

      if (settings.enabled && settings.mode === "ai" && settings.preTranslateMovie !== false && isWatchPage()) {
        startWholeMoviePreTranslation(capturedSourceCues, "netflix", false);
      } else {
        syncDockControlsState();
      }
    });

    window.postMessage({ source: "nf-sub-helper-isolated", type: "NF_REQUEST_CAPTURED_TRACKS" }, "*");
  }

  // ---------------- Local Subtitle Loading & ZIP Picker ----------------

  function loadLocalSubtitleText(fileName, textContent, opts = {}) {
    const cues = parseSubtitleContent(fileName, textContent);
    if (!cues.length) {
      const errMsg = t(
        "未识别到有效字幕条目，请确认是 .srt / .ass / .vtt 文件",
        "No valid subtitle cues found (.srt / .ass / .vtt)"
      );
      showToast(errMsg);
      return { ok: false, count: 0, error: errMsg };
    }
    if (!opts.keepZipArchive) {
      zipArchiveName = "";
      zipSubtitleEntries = [];
      activeZipIndex = -1;
    }
    stopWholeMoviePreTranslation();
    localCues = cues;
    localFileName = fileName;
    lastLocalCueText = "";
    settings.mode = "local";
    settings.enabled = true;
    chrome.storage.local.set({ mode: "local", enabled: true });
    applyVisualSettings();
    startLocalSyncLoop();
    syncLocalSubtitleNow();
    showToast(t(`已加载字幕：${fileName} (${cues.length} 条)`, `Loaded: ${fileName} (${cues.length} cues)`));
    return { ok: true, count: cues.length, fileName };
  }

  function clearLocalSubtitle() {
    localCues = [];
    localFileName = "";
    zipArchiveName = "";
    zipSubtitleEntries = [];
    activeZipIndex = -1;
    lastLocalCueText = "";
    closeZipModal();
    clearOverlay();
    applyVisualSettings();
    showToast(t("已清除本地外挂字幕", "Cleared local subtitle"));
  }

  function formatTagLabel(tag) {
    if (tag === "bilingual") return t("双语", "Bilingual");
    if (tag === "zh-CN") return t("简中", "CHS");
    if (tag === "zh-TW") return t("繁中", "CHT");
    if (tag === "en") return "EN";
    if (tag === "ja") return "JA";
    return tag;
  }

  function closeZipModal() {
    if (zipBackdropEl) zipBackdropEl.classList.add("nf-ai-hidden");
  }

  function selectZipEntry(index) {
    const entry = zipSubtitleEntries[index];
    if (!entry) return { ok: false, error: t("未找到对应字幕条目", "Subtitle entry not found") };
    activeZipIndex = index;
    closeZipModal();
    return loadLocalSubtitleText(entry.fileName, entry.content, { keepZipArchive: true });
  }

  function openZipModal() {
    if (!zipSubtitleEntries.length) return;
    ensureOverlay();
    dropHintEl?.classList.remove("nf-ai-drop-show");
    const container = getMountContainer();
    if (!container) return;

    if (!zipBackdropEl) {
      zipBackdropEl = document.createElement("div");
      zipBackdropEl.id = "nf-ai-zip-backdrop";
      ["click", "mousedown", "mouseup", "dblclick", "pointerdown", "pointerup"].forEach((evtName) => {
        zipBackdropEl.addEventListener(evtName, (e) => {
          e.stopPropagation();
          if (evtName === "click" && e.target === zipBackdropEl) closeZipModal();
        });
      });
      zipBackdropEl.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          closeZipModal();
        }
      });
    }
    if (zipBackdropEl.parentElement !== container) container.appendChild(zipBackdropEl);

    zipBackdropEl.innerHTML = "";
    const card = document.createElement("div");
    card.className = "nf-ai-zip-card";

    const header = document.createElement("div");
    header.className = "nf-ai-zip-header";

    const titleWrap = document.createElement("div");
    titleWrap.className = "nf-ai-zip-title-wrap";

    const titleEl = document.createElement("div");
    titleEl.className = "nf-ai-zip-title";
    titleEl.textContent = t(
      `选择要挂载的字幕（共 ${zipSubtitleEntries.length} 个）`,
      `Choose a Subtitle (${zipSubtitleEntries.length} files)`
    );

    const subEl = document.createElement("div");
    subEl.className = "nf-ai-zip-sub";
    subEl.textContent = zipArchiveName;

    titleWrap.appendChild(titleEl);
    titleWrap.appendChild(subEl);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "nf-ai-zip-close";
    closeBtn.textContent = "×";
    closeBtn.title = t("关闭 (Esc)", "Close (Esc)");
    closeBtn.addEventListener("click", () => closeZipModal());

    header.appendChild(titleWrap);
    header.appendChild(closeBtn);
    card.appendChild(header);

    const listEl = document.createElement("div");
    listEl.className = "nf-ai-zip-list";

    function renderItems(filterKw = "") {
      listEl.innerHTML = "";
      const kw = filterKw.trim().toLowerCase();
      zipSubtitleEntries.forEach((entry, idx) => {
        if (kw && !entry.fileName.toLowerCase().includes(kw) && !entry.fullPath.toLowerCase().includes(kw)) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `nf-ai-zip-item${idx === activeZipIndex ? " active" : ""}`;

        const nameSpan = document.createElement("span");
        nameSpan.className = "nf-ai-zip-name";
        nameSpan.textContent = entry.fileName;

        const badgesWrap = document.createElement("span");
        badgesWrap.className = "nf-ai-zip-badges";

        (entry.tags || []).forEach((tag) => {
          const b = document.createElement("span");
          const cls = tag === "bilingual" ? "bilingual" : ["zh-CN", "zh-TW", "en", "ja"].includes(tag) ? "lang" : "";
          b.className = `nf-ai-tag${cls ? ` ${cls}` : ""}`;
          b.textContent = formatTagLabel(tag);
          badgesWrap.appendChild(b);
        });

        const sizeKb = Math.max(1, Math.round((entry.size || entry.content.length) / 1024));
        const sizeTag = document.createElement("span");
        sizeTag.className = "nf-ai-tag";
        sizeTag.textContent = `${sizeKb}KB`;
        badgesWrap.appendChild(sizeTag);

        btn.appendChild(nameSpan);
        btn.appendChild(badgesWrap);
        btn.addEventListener("click", () => selectZipEntry(idx));
        listEl.appendChild(btn);
      });
    }

    if (zipSubtitleEntries.length >= 5) {
      const searchWrap = document.createElement("div");
      searchWrap.className = "nf-ai-zip-search-wrap";
      const searchInput = document.createElement("input");
      searchInput.type = "text";
      searchInput.className = "nf-ai-zip-search";
      searchInput.placeholder = t("筛选集数或语种（如 E02、双语、简中）...", "Filter by episode or language (e.g. E02, CHS)...");
      searchInput.addEventListener("input", (e) => renderItems(e.target.value));
      searchWrap.appendChild(searchInput);
      card.appendChild(searchWrap);
      setTimeout(() => searchInput.focus(), 30);
    }

    renderItems("");
    card.appendChild(listEl);
    zipBackdropEl.appendChild(card);
    zipBackdropEl.classList.remove("nf-ai-hidden");
  }

  async function handleZipArrayBuffer(fileName, arrayBuffer) {
    if (!window.NFSubZipUtils?.extractSubtitlesFromZip) {
      const err = t("ZIP 解压模块未就绪，请刷新页面", "ZIP extractor not ready, please refresh");
      showToast(err);
      return { ok: false, error: err };
    }
    try {
      const entries = await window.NFSubZipUtils.extractSubtitlesFromZip(arrayBuffer);
      if (!entries.length) {
        const err = t("压缩包里未找到 .srt / .ass / .vtt 字幕文件", "No .srt / .ass / .vtt subtitle files found in ZIP");
        showToast(err);
        return { ok: false, error: err };
      }

      zipArchiveName = fileName;
      zipSubtitleEntries = entries;

      if (entries.length === 1) {
        activeZipIndex = 0;
        const res = loadLocalSubtitleText(entries[0].fileName, entries[0].content, { keepZipArchive: true });
        return { ...res, zipCount: 1, zipName: fileName };
      }

      activeZipIndex = -1;
      openZipModal();
      return {
        ok: true,
        pickerOpened: true,
        zipCount: entries.length,
        zipName: fileName,
        zipEntries: entries.map((e, index) => ({ index, fileName: e.fileName, tags: e.tags, size: e.size }))
      };
    } catch (err) {
      const msg = t(`解压失败：${err.message}`, `Failed to read ZIP: ${err.message}`);
      showToast(msg);
      return { ok: false, error: msg };
    }
  }

  // ---------------- Local Subtitle Sync ----------------

  function findActiveLocalCues(videoTimeSec) {
    if (!localCues.length) return "";
    const tSec = videoTimeSec + (Number(settings.timeOffset) || 0);
    if (tSec < 0) return "";

    let lo = 0;
    let hi = localCues.length - 1;
    let idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (localCues[mid].start <= tSec) {
        idx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (idx === -1) return "";

    const active = [];
    const scanStart = Math.max(0, idx - 6);
    for (let i = scanStart; i <= idx; i++) {
      const c = localCues[i];
      if (c.start <= tSec && tSec <= c.end && !active.includes(c.text)) {
        active.push(c.text);
      }
    }
    return active.join("\n");
  }

  function syncLocalSubtitleNow() {
    if (!settings.enabled || settings.mode !== "local" || !isWatchPage() || !localCues.length) return;
    const video = document.querySelector("video");
    if (!video) return;

    const primaryText = findActiveLocalCues(video.currentTime);
    const nativeSub =
      settings.displayMode === "bilingual" && observedTimedTextEl
        ? extractNativeSubtitleText(observedTimedTextEl)
        : "";

    const combinedKey = `${primaryText}||${nativeSub}`;
    if (combinedKey === lastLocalCueText) return;
    lastLocalCueText = combinedKey;

    if (!primaryText && !nativeSub) {
      clearOverlay();
    } else {
      renderSubtitle(primaryText, nativeSub && nativeSub !== primaryText ? nativeSub : "", false);
    }
  }

  function startLocalSyncLoop() {
    if (localSyncTimer) return;
    localSyncTimer = setInterval(syncLocalSubtitleNow, 100);
  }

  function stopLocalSyncLoop() {
    if (localSyncTimer) {
      clearInterval(localSyncTimer);
      localSyncTimer = null;
    }
  }

  // ---------------- In-Player Fullscreen Quick Control Dock ----------------

  function buildDockDom() {
    if (dockEl) return dockEl;

    dockEl = document.createElement("div");
    dockEl.id = "nf-sub-dock";

    ["click", "mousedown", "mouseup", "dblclick", "pointerdown", "pointerup", "keydown"].forEach((evtName) => {
      dockEl.addEventListener(evtName, (e) => e.stopPropagation());
    });
    dockEl.addEventListener("mouseenter", () => {
      dockHovered = true;
      clearTimeout(dockHideTimer);
    });
    dockEl.addEventListener("mouseleave", () => {
      dockHovered = false;
      if (!dockOpen) revealDockTemporarily();
    });

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "nf-dock-trigger";
    trigger.title = t("字幕快捷控制 (Alt/Opt+T)", "Subtitle Quick Controls (Alt/Opt+T)");

    dockDotEl = document.createElement("span");
    dockDotEl.className = "nf-dock-dot";

    dockBadgeTextEl = document.createElement("span");
    dockBadgeTextEl.textContent = "SUB";

    trigger.appendChild(dockDotEl);
    trigger.appendChild(dockBadgeTextEl);
    trigger.addEventListener("click", () => {
      dockOpen = !dockOpen;
      dockEl.classList.toggle("nf-dock-open", dockOpen);
      syncDockControlsState();
    });

    const pop = document.createElement("div");
    pop.className = "nf-dock-popover";

    // Row 1: Title + Enable toggle
    const headRow = document.createElement("div");
    headRow.className = "nf-dock-row";
    const titleSpan = document.createElement("span");
    titleSpan.className = "nf-dock-title";
    titleSpan.dataset.dockI18n = "title";
    dockToggleBtn = document.createElement("button");
    dockToggleBtn.type = "button";
    dockToggleBtn.className = "nf-dock-toggle";
    dockToggleBtn.addEventListener("click", async () => {
      settings.enabled = !settings.enabled;
      await chrome.storage.local.set({ enabled: settings.enabled });
      syncDockControlsState();
    });
    headRow.appendChild(titleSpan);
    headRow.appendChild(dockToggleBtn);

    // Row 2: Local vs AI Mode
    const modeSeg = document.createElement("div");
    modeSeg.className = "nf-dock-seg";
    dockModeLocalBtn = document.createElement("button");
    dockModeLocalBtn.type = "button";
    dockModeLocalBtn.addEventListener("click", () => chrome.storage.local.set({ mode: "local", enabled: true }));
    dockModeAiBtn = document.createElement("button");
    dockModeAiBtn.type = "button";
    dockModeAiBtn.addEventListener("click", () => chrome.storage.local.set({ mode: "ai", enabled: true }));
    modeSeg.appendChild(dockModeLocalBtn);
    modeSeg.appendChild(dockModeAiBtn);

    // Row 3: Single vs Bilingual Display
    const dispSeg = document.createElement("div");
    dispSeg.className = "nf-dock-seg";
    dockDispSingleBtn = document.createElement("button");
    dockDispSingleBtn.type = "button";
    dockDispSingleBtn.addEventListener("click", () => chrome.storage.local.set({ displayMode: "zh_only" }));
    dockDispBiBtn = document.createElement("button");
    dockDispBiBtn.type = "button";
    dockDispBiBtn.addEventListener("click", () => chrome.storage.local.set({ displayMode: "bilingual" }));
    dispSeg.appendChild(dockDispSingleBtn);
    dispSeg.appendChild(dockDispBiBtn);

    // Row 4: Timeline Offset Stepper
    const offsetRow = document.createElement("div");
    offsetRow.className = "nf-dock-row";
    const offsetLbl = document.createElement("span");
    offsetLbl.className = "nf-dock-label";
    offsetLbl.dataset.dockI18n = "offset";
    const offsetStep = document.createElement("div");
    offsetStep.className = "nf-dock-stepper";
    const btnLate = document.createElement("button");
    btnLate.type = "button";
    btnLate.textContent = "-0.5s";
    btnLate.addEventListener("click", () => adjustOffset(-0.5));
    dockOffsetValEl = document.createElement("button");
    dockOffsetValEl.type = "button";
    dockOffsetValEl.className = "nf-dock-val";
    dockOffsetValEl.title = t("点击归零", "Click to reset");
    dockOffsetValEl.addEventListener("click", () => adjustOffset(-(Number(settings.timeOffset) || 0)));
    const btnEarly = document.createElement("button");
    btnEarly.type = "button";
    btnEarly.textContent = "+0.5s";
    btnEarly.addEventListener("click", () => adjustOffset(0.5));
    offsetStep.appendChild(btnLate);
    offsetStep.appendChild(dockOffsetValEl);
    offsetStep.appendChild(btnEarly);
    offsetRow.appendChild(offsetLbl);
    offsetRow.appendChild(offsetStep);

    // Row 5: Font Size Stepper
    const fontRow = document.createElement("div");
    fontRow.className = "nf-dock-row";
    const fontLbl = document.createElement("span");
    fontLbl.className = "nf-dock-label";
    fontLbl.dataset.dockI18n = "font";
    const fontStep = document.createElement("div");
    fontStep.className = "nf-dock-stepper";
    const btnSmaller = document.createElement("button");
    btnSmaller.type = "button";
    btnSmaller.textContent = "A-";
    btnSmaller.addEventListener("click", () => {
      const next = Math.max(18, (Number(settings.fontSize) || 30) - 2);
      chrome.storage.local.set({ fontSize: next });
    });
    dockFontValEl = document.createElement("span");
    dockFontValEl.className = "nf-dock-val";
    const btnLarger = document.createElement("button");
    btnLarger.type = "button";
    btnLarger.textContent = "A+";
    btnLarger.addEventListener("click", () => {
      const next = Math.min(46, (Number(settings.fontSize) || 30) + 2);
      chrome.storage.local.set({ fontSize: next });
    });
    fontStep.appendChild(btnSmaller);
    fontStep.appendChild(dockFontValEl);
    fontStep.appendChild(btnLarger);
    fontRow.appendChild(fontLbl);
    fontRow.appendChild(fontStep);

    // Row 6: Meta status + Export .SRT
    const metaRow = document.createElement("div");
    metaRow.className = "nf-dock-meta";
    dockMetaTextEl = document.createElement("span");
    dockExportBtn = document.createElement("button");
    dockExportBtn.type = "button";
    dockExportBtn.className = "nf-dock-export";
    dockExportBtn.addEventListener("click", () => downloadSrtDirectlyInPage(settings.displayMode === "bilingual"));
    metaRow.appendChild(dockMetaTextEl);
    metaRow.appendChild(dockExportBtn);

    pop.appendChild(headRow);
    pop.appendChild(modeSeg);
    pop.appendChild(dispSeg);
    pop.appendChild(offsetRow);
    pop.appendChild(fontRow);
    pop.appendChild(metaRow);

    dockEl.appendChild(pop);
    dockEl.appendChild(trigger);
    return dockEl;
  }

  function syncDockControlsState() {
    if (!dockEl) return;
    dockEl.style.display = isWatchPage() ? "block" : "none";
    dockDotEl.classList.toggle("on", Boolean(settings.enabled));

    if (settings.mode === "ai" && aiBatchRunning && aiTrackCues.length > 0) {
      dockBadgeTextEl.textContent = `SUB ${Math.round((aiBatchDoneCount / aiTrackCues.length) * 100)}%`;
    } else {
      dockBadgeTextEl.textContent = "SUB";
    }

    const titleEl = dockEl.querySelector('[data-dock-i18n="title"]');
    const offEl = dockEl.querySelector('[data-dock-i18n="offset"]');
    const fontEl = dockEl.querySelector('[data-dock-i18n="font"]');
    if (titleEl) titleEl.textContent = t("字幕快捷控制", "Subtitle Controls");
    if (offEl) offEl.textContent = t("时间轴", "Sync Offset");
    if (fontEl) fontEl.textContent = t("字号", "Font Size");

    dockToggleBtn.textContent = settings.enabled ? t("已开启", "ON") : t("已暂停", "OFF");
    dockToggleBtn.classList.toggle("active", Boolean(settings.enabled));

    dockModeLocalBtn.textContent = t("本地字幕", "Local");
    dockModeLocalBtn.classList.toggle("active", settings.mode === "local");
    dockModeAiBtn.textContent = t("AI 整片", "AI Movie");
    dockModeAiBtn.classList.toggle("active", settings.mode === "ai");

    dockDispSingleBtn.textContent = t("仅看译文", "Target Only");
    dockDispSingleBtn.classList.toggle("active", settings.displayMode !== "bilingual");
    dockDispBiBtn.textContent = t("双语对照", "Bilingual");
    dockDispBiBtn.classList.toggle("active", settings.displayMode === "bilingual");

    const off = Math.round((Number(settings.timeOffset) || 0) * 10) / 10;
    dockOffsetValEl.textContent = `${off > 0 ? "+" : ""}${off.toFixed(1)}s`;
    dockFontValEl.textContent = `${Number(settings.fontSize) || 30}px`;

    dockExportBtn.textContent = t("导出 .SRT", "Export .SRT");
    const hasExportable = aiBatchDoneCount > 0 || localCues.length > 0;
    dockExportBtn.style.display = hasExportable ? "inline-block" : "none";

    if (settings.mode === "ai") {
      if (aiTrackCues.length > 0) {
        const gCount = Object.keys(movieGlossary).length;
        dockMetaTextEl.textContent = t(
          `AI ${aiBatchDoneCount}/${aiTrackCues.length}${gCount ? ` · ${gCount} 译名` : ""}`,
          `AI ${aiBatchDoneCount}/${aiTrackCues.length}${gCount ? ` · ${gCount} terms` : ""}`
        );
      } else {
        dockMetaTextEl.textContent = t("AI 实时模式就绪", "AI mode active");
      }
    } else {
      dockMetaTextEl.textContent =
        localCues.length > 0
          ? t(`已挂载 ${localCues.length} 条`, `${localCues.length} cues loaded`)
          : t("可拖入字幕或 .zip", "Drop .srt/.ass/.zip");
    }
  }

  function revealDockTemporarily() {
    if (!isWatchPage() || !dockEl) return;
    dockEl.classList.add("nf-dock-visible");
    clearTimeout(dockHideTimer);
    dockHideTimer = setTimeout(() => {
      if (!dockOpen && !dockHovered) {
        dockEl?.classList.remove("nf-dock-visible");
      }
    }, 2400);
  }

  function initPlayerMouseAutohide() {
    document.addEventListener(
      "mousemove",
      () => {
        if (isWatchPage()) revealDockTemporarily();
      },
      { passive: true }
    );
    document.addEventListener("click", () => {
      if (dockOpen && dockEl) {
        dockOpen = false;
        dockEl.classList.remove("nf-dock-open");
      }
    });
  }

  // ---------------- Overlay & Fullscreen Mount ----------------

  function getMountContainer() {
    if (document.fullscreenElement) return document.fullscreenElement;
    if (document.webkitFullscreenElement) return document.webkitFullscreenElement;
    return (
      document.querySelector(".watch-video") ||
      document.querySelector('[data-uia="player"]') ||
      document.body
    );
  }

  function updateDropHintText() {
    if (dropHintEl) {
      dropHintEl.textContent = t(
        "松开鼠标，立即挂载字幕（.srt / .ass / .vtt 或 .zip 压缩包免解压）",
        "Drop here to load subtitle (.srt / .ass / .vtt or .zip archive)"
      );
    }
  }

  function ensureOverlay() {
    const container = getMountContainer();
    if (!container) return null;

    if (!overlayEl) {
      overlayEl = document.createElement("div");
      overlayEl.id = "nf-ai-sub-overlay";
      overlayEl.setAttribute("aria-live", "polite");

      zhLineEl = document.createElement("div");
      zhLineEl.className = "nf-ai-sub-zh";

      enLineEl = document.createElement("div");
      enLineEl.className = "nf-ai-sub-en";

      overlayEl.appendChild(zhLineEl);
      overlayEl.appendChild(enLineEl);
    }
    if (overlayEl.parentElement !== container) container.appendChild(overlayEl);

    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.id = "nf-ai-sub-toast";
    }
    if (toastEl.parentElement !== container) container.appendChild(toastEl);

    if (!batchPillEl) {
      batchPillEl = document.createElement("div");
      batchPillEl.id = "nf-ai-batch-pill";
      batchPillDotEl = document.createElement("span");
      batchPillDotEl.className = "nf-ai-pill-dot";
      batchPillTextEl = document.createElement("span");
      const bar = document.createElement("div");
      bar.className = "nf-ai-pill-bar";
      batchPillFillEl = document.createElement("div");
      batchPillFillEl.className = "nf-ai-pill-fill";
      bar.appendChild(batchPillFillEl);
      batchPillEl.appendChild(batchPillDotEl);
      batchPillEl.appendChild(batchPillTextEl);
      batchPillEl.appendChild(bar);
    }
    if (batchPillEl.parentElement !== container) container.appendChild(batchPillEl);

    if (!dropHintEl) {
      dropHintEl = document.createElement("div");
      dropHintEl.id = "nf-ai-drop-hint";
    }
    updateDropHintText();
    if (dropHintEl.parentElement !== container) container.appendChild(dropHintEl);

    const dock = buildDockDom();
    if (dock.parentElement !== container) container.appendChild(dock);

    if (zipBackdropEl && zipBackdropEl.parentElement !== container) container.appendChild(zipBackdropEl);

    applyVisualSettings();
    syncDockControlsState();
    return overlayEl;
  }

  function showToast(msg) {
    ensureOverlay();
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add("nf-ai-toast-show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastEl?.classList.remove("nf-ai-toast-show");
    }, 2200);
  }

  function applyVisualSettings() {
    const activeLocal = settings.enabled && settings.mode === "local" && localCues.length > 0 && isWatchPage();
    const activeAi = settings.enabled && settings.mode === "ai" && isWatchPage();
    const shouldHideNative = Boolean(activeLocal || activeAi);

    document.documentElement.classList.toggle("nf-ai-active", shouldHideNative);
    updateDropHintText();

    if (!overlayEl || !zhLineEl || !enLineEl) return;
    overlayEl.style.bottom = `${Number(settings.bottomOffset) || 10}%`;

    const primarySize = Number(settings.fontSize) || 30;
    const secondarySize = Math.max(14, Math.round(primarySize * 0.6));
    zhLineEl.style.fontSize = `${primarySize}px`;
    zhLineEl.style.color = settings.textColor || "#FFFFFF";
    enLineEl.style.fontSize = `${secondarySize}px`;
    enLineEl.style.display = settings.displayMode === "bilingual" && enLineEl.textContent ? "block" : "none";

    if (!shouldHideNative) overlayEl.classList.remove("nf-ai-visible");
  }

  function clearOverlay() {
    currentSourceText = "";
    currentRequestId++;
    if (zhLineEl) zhLineEl.textContent = "";
    if (enLineEl) enLineEl.textContent = "";
    if (overlayEl) overlayEl.classList.remove("nf-ai-visible");
  }

  function renderSubtitle(primaryText, secondaryText, isError = false) {
    ensureOverlay();
    if (!overlayEl || !zhLineEl || !enLineEl) return;

    if (!primaryText && !secondaryText) {
      overlayEl.classList.remove("nf-ai-visible");
      return;
    }

    zhLineEl.textContent = primaryText || "";
    zhLineEl.classList.toggle("nf-ai-sub-error", isError);
    enLineEl.textContent = secondaryText || "";
    enLineEl.style.display = settings.displayMode === "bilingual" && secondaryText ? "block" : "none";
    overlayEl.classList.add("nf-ai-visible");
  }

  // ---------------- Native Subtitle Extraction & Live Fallback ----------------

  function extractNativeSubtitleText(timedTextEl) {
    if (!timedTextEl) return "";
    const containers = timedTextEl.querySelectorAll(".player-timedtext-text-container");
    const lines = [];
    if (containers.length > 0) {
      containers.forEach((box) => {
        const text = (box.innerText || box.textContent || "").trim();
        if (text) lines.push(text);
      });
    } else {
      const text = (timedTextEl.innerText || timedTextEl.textContent || "").trim();
      if (text) lines.push(text);
    }
    return lines
      .join("\n")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n")
      .trim();
  }

  function pushContext(line) {
    if (!line) return;
    const singleLine = line.replace(/\s*\n\s*/g, " / ");
    if (contextHistory[contextHistory.length - 1] === singleLine) return;
    contextHistory.push(singleLine);
    if (contextHistory.length > 6) contextHistory.shift();
  }

  async function handleAiSubtitleChange(rawText) {
    if (!settings.enabled || settings.mode !== "ai" || !isWatchPage()) return;
    if (aiTrackCues.length > 0 && syncAiTrackSubtitleNow()) return;

    if (!rawText) {
      clearOverlay();
      return;
    }
    if (rawText === currentSourceText) return;
    currentSourceText = rawText;

    if (isAlreadyInTargetLang(rawText)) {
      renderSubtitle(rawText, "");
      return;
    }

    const reqId = ++currentRequestId;
    const ctxSnapshot = [...contextHistory];
    if (settings.displayMode === "bilingual") renderSubtitle("", rawText);

    try {
      const resp = await chrome.runtime.sendMessage({
        type: "TRANSLATE_SUBTITLE",
        text: rawText,
        context: ctxSnapshot,
        glossary: movieGlossary
      });
      if (reqId !== currentRequestId || !settings.enabled || settings.mode !== "ai") return;
      if (aiTrackCues.length > 0 && syncAiTrackSubtitleNow()) return;

      if (resp && resp.ok && resp.translation) {
        pushContext(rawText);
        renderSubtitle(resp.translation, rawText, false);
      } else {
        const prefix = t("翻译失败：", "Translation error: ");
        const fallback = t("翻译失败，请检查设置", "Translation failed—check extension settings");
        renderSubtitle(resp?.error ? `${prefix}${resp.error}` : fallback, rawText, true);
      }
    } catch (_) {
      if (reqId !== currentRequestId) return;
      renderSubtitle(t("扩展后台重连中，请刷新页面", "Extension background reconnecting—please refresh"), rawText, true);
    }
  }

  function scheduleSubtitleRead() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (!observedTimedTextEl || !document.contains(observedTimedTextEl)) return;
      const text = extractNativeSubtitleText(observedTimedTextEl);
      if (text) hasSeenNativeCue = true;
      if (settings.mode === "local") syncLocalSubtitleNow();
      else handleAiSubtitleChange(text);
    }, 12);
  }

  function armNoSourceSubtitleHint() {
    clearTimeout(noSourceHintTimer);
    if (!settings.enabled || settings.mode !== "ai" || !isWatchPage() || hasSeenNativeCue || capturedSourceCues.length > 0) {
      return;
    }
    noSourceHintTimer = setTimeout(() => {
      if (settings.enabled && settings.mode === "ai" && isWatchPage() && !hasSeenNativeCue && capturedSourceCues.length === 0) {
        showToast(
          t(
            "AI 整片翻译：请在 Netflix 右下角点选任一原文字幕（如 English）",
            "AI Pre-Translate: Select a source subtitle (e.g. English) in Netflix's menu"
          )
        );
      }
    }, 4500);
  }

  function attachTimedTextObserver(el) {
    if (observedTimedTextEl === el) return;
    if (timedTextObserver) timedTextObserver.disconnect();
    observedTimedTextEl = el;
    contextHistory = [];
    if (settings.mode === "ai" && !aiTrackCues.length) clearOverlay();
    if (!el) return;

    ensureOverlay();
    timedTextObserver = new MutationObserver(() => scheduleSubtitleRead());
    timedTextObserver.observe(el, { childList: true, subtree: true, characterData: true });
    scheduleSubtitleRead();
    armNoSourceSubtitleHint();
  }

  // ---------------- Drag-and-Drop & Keyboard Shortcuts ----------------

  function initDragAndDrop() {
    let dragDepth = 0;

    document.addEventListener("dragenter", (e) => {
      if (!isWatchPage() || !e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      dragDepth++;
      ensureOverlay();
      dropHintEl?.classList.add("nf-ai-drop-show");
    });

    document.addEventListener("dragover", (e) => {
      if (!isWatchPage() || !e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
    });

    document.addEventListener("dragleave", (e) => {
      if (!isWatchPage() || !e.dataTransfer?.types?.includes("Files")) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropHintEl?.classList.remove("nf-ai-drop-show");
    });

    document.addEventListener("drop", async (e) => {
      if (!isWatchPage()) return;
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      dragDepth = 0;
      dropHintEl?.classList.remove("nf-ai-drop-show");

      const file = files[0];
      const isZip = /\.zip$/i.test(file.name);
      const isSub = /\.(srt|vtt|ass|ssa)$/i.test(file.name);
      if (!isZip && !isSub) return;

      e.preventDefault();
      e.stopPropagation();

      const buf = await file.arrayBuffer();
      if (isZip) await handleZipArrayBuffer(file.name, buf);
      else loadLocalSubtitleText(file.name, decodeSubtitleBuffer(buf));
    });
  }

  async function adjustOffset(delta) {
    const next = Math.round(((Number(settings.timeOffset) || 0) + delta) * 10) / 10;
    settings.timeOffset = next;
    await chrome.storage.local.set({ timeOffset: next });
    lastLocalCueText = "";
    lastAiTrackCueKey = "";
    if (settings.mode === "local") syncLocalSubtitleNow();
    else syncAiTrackSubtitleNow();
    syncDockControlsState();
    const sign = next > 0 ? "+" : "";
    const hint = next > 0 ? t("提前", "earlier") : next < 0 ? t("延后", "later") : t("同步", "synced");
    showToast(t(`字幕时间轴：${sign}${next.toFixed(1)} 秒（${hint}）`, `Subtitle offset: ${sign}${next.toFixed(1)}s (${hint})`));
  }

  function initKeyboardShortcuts() {
    document.addEventListener("keydown", async (e) => {
      if (!isWatchPage()) return;
      if (e.key === "Escape") {
        if (zipBackdropEl && !zipBackdropEl.classList.contains("nf-ai-hidden")) {
          e.preventDefault();
          e.stopPropagation();
          closeZipModal();
          return;
        }
        if (dockOpen && dockEl) {
          e.preventDefault();
          e.stopPropagation();
          dockOpen = false;
          dockEl.classList.remove("nf-dock-open");
          return;
        }
      }

      const tag = (e.target?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || e.target?.isContentEditable) return;

      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyT") {
        e.preventDefault();
        const nextEnabled = !settings.enabled;
        settings.enabled = nextEnabled;
        await chrome.storage.local.set({ enabled: nextEnabled });
        applyVisualSettings();
        syncDockControlsState();
        if (nextEnabled) {
          lastLocalCueText = "";
          lastAiTrackCueKey = "";
          currentSourceText = "";
          if (settings.mode === "local") syncLocalSubtitleNow();
          else if (!syncAiTrackSubtitleNow()) scheduleSubtitleRead();
          showToast(t("字幕助手：已开启", "Subtitles: ON"));
        } else {
          clearOverlay();
          showToast(t("字幕助手：已暂停（显示原字幕）", "Subtitles: Paused (showing native)"));
        }
        return;
      }

      const hasTimedTrack =
        (settings.mode === "local" && localCues.length > 0) ||
        (settings.mode === "ai" && aiTrackCues.length > 0);
      if (!e.altKey && !e.ctrlKey && !e.metaKey && hasTimedTrack) {
        const step = e.shiftKey ? 0.1 : 0.5;
        if (e.code === "KeyG") {
          e.preventDefault();
          adjustOffset(step);
        } else if (e.code === "KeyH") {
          e.preventDefault();
          adjustOffset(-step);
        }
      }
    });
  }

  // ---------------- Lifecycle & Runtime Message Handlers ----------------

  function scanForPlayer() {
    applyVisualSettings();
    if (!isWatchPage()) {
      attachTimedTextObserver(null);
      stopLocalSyncLoop();
      stopWholeMoviePreTranslation();
      clearOverlay();
      if (dockEl) dockEl.style.display = "none";
      return;
    }
    ensureOverlay();
    if (settings.mode === "local" && localCues.length > 0) {
      startLocalSyncLoop();
    } else if (
      settings.mode === "ai" &&
      settings.enabled &&
      settings.preTranslateMovie !== false &&
      capturedSourceCues.length > 0
    ) {
      startWholeMoviePreTranslation(capturedSourceCues, "netflix", false);
    }
    const timedTextEl = document.querySelector(".player-timedtext");
    if (timedTextEl && timedTextEl !== observedTimedTextEl) {
      attachTimedTextObserver(timedTextEl);
    }
  }

  function initObservers() {
    initNetflixTrackReceiver();
    initPlayerMouseAutohide();
    scanForPlayer();
    initDragAndDrop();
    initKeyboardShortcuts();

    let lastPath = location.pathname;
    rootObserver = new MutationObserver(() => {
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        stopWholeMoviePreTranslation();
        capturedSourceCues = [];
        capturedTrackLang = "";
        capturedTrackPath = "";
        aiTrackCues = [];
        movieGlossary = {};
        aiBatchSignature = "";
        aiBatchDoneCount = 0;
        aiBatchRestoredCount = 0;
        hasSeenNativeCue = false;
        if (!isWatchPage()) {
          localCues = [];
          localFileName = "";
          zipArchiveName = "";
          zipSubtitleEntries = [];
          activeZipIndex = -1;
          lastLocalCueText = "";
          closeZipModal();
          if (dockEl) dockEl.style.display = "none";
        } else {
          ensureOverlay();
          window.postMessage({ source: "nf-sub-helper-isolated", type: "NF_REQUEST_CAPTURED_TRACKS" }, "*");
        }
      }
      if (isWatchPage()) {
        const timedTextEl = document.querySelector(".player-timedtext");
        if (timedTextEl !== observedTimedTextEl) {
          attachTimedTextObserver(timedTextEl);
        }
      } else if (observedTimedTextEl) {
        attachTimedTextObserver(null);
        stopLocalSyncLoop();
        stopWholeMoviePreTranslation();
        clearOverlay();
      }
    });
    rootObserver.observe(document.documentElement, { childList: true, subtree: true });

    ["fullscreenchange", "webkitfullscreenchange"].forEach((evt) => {
      document.addEventListener(evt, () => {
        ensureOverlay();
        setTimeout(() => ensureOverlay(), 80);
      });
    });

    document.addEventListener(
      "seeked",
      (e) => {
        if (e.target && e.target.tagName === "VIDEO" && isWatchPage()) {
          if (settings.mode === "local") {
            lastLocalCueText = "";
            syncLocalSubtitleNow();
          } else if (settings.mode === "ai") {
            lastAiTrackCueKey = "";
            if (!syncAiTrackSubtitleNow()) {
              triggerImmediateSeekSprint();
            }
          }
        }
      },
      true
    );
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return false;

    if (msg.type === "LOAD_LOCAL_SUBTITLE") {
      sendResponse(loadLocalSubtitleText(msg.fileName, msg.content));
      return false;
    }

    if (msg.type === "LOAD_ZIP_ENTRIES") {
      zipArchiveName = msg.zipName || "archive.zip";
      zipSubtitleEntries = Array.isArray(msg.entries) ? msg.entries : [];
      if (zipSubtitleEntries.length === 1) {
        sendResponse(selectZipEntry(0));
      } else if (zipSubtitleEntries.length > 1) {
        activeZipIndex = typeof msg.initialIndex === "number" ? msg.initialIndex : 0;
        const res = selectZipEntry(activeZipIndex);
        if (msg.openModal) openZipModal();
        sendResponse({ ...res, zipCount: zipSubtitleEntries.length, activeZipIndex });
      } else {
        sendResponse({ ok: false, error: t("压缩包内无有效字幕", "No valid subtitles in ZIP") });
      }
      return false;
    }

    if (msg.type === "SELECT_ZIP_ENTRY") {
      sendResponse(selectZipEntry(Number(msg.index)));
      return false;
    }

    if (msg.type === "OPEN_ZIP_MODAL") {
      openZipModal();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === "CLEAR_LOCAL_SUBTITLE") {
      clearLocalSubtitle();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === "START_WHOLE_MOVIE_TRANSLATION") {
      const source =
        msg.source === "local" && localCues.length > 0
          ? { cues: localCues, label: localFileName || "local" }
          : capturedSourceCues.length > 0
            ? { cues: capturedSourceCues, label: "netflix" }
            : localCues.length > 0
              ? { cues: localCues, label: localFileName || "local" }
              : null;

      if (!source) {
        window.postMessage({ source: "nf-sub-helper-isolated", type: "NF_REQUEST_CAPTURED_TRACKS" }, "*");
        sendResponse({
          ok: false,
          error: t(
            "尚未捕获到完整原文字幕：请在播放器右下角开启或切换一次原文字幕（如 English），或先导入外语字幕文件。",
            "No full subtitle track captured yet: select/toggle a source subtitle (e.g. English) in Netflix's menu, or load a local subtitle file."
          )
        });
        return false;
      }

      settings.mode = "ai";
      settings.enabled = true;
      chrome.storage.local.set({ mode: "ai", enabled: true });
      stopLocalSyncLoop();
      applyVisualSettings();
      startWholeMoviePreTranslation(source.cues, source.label, Boolean(msg.force)).then(sendResponse);
      return true;
    }

    if (msg.type === "GET_AI_BATCH_STATUS") {
      sendResponse({
        isWatchPage: isWatchPage(),
        hasCapturedNetflixTrack: capturedSourceCues.length > 0,
        capturedCount: capturedSourceCues.length,
        capturedLang: capturedTrackLang,
        hasLocalCues: localCues.length > 0,
        localFileName,
        localCount: localCues.length,
        running: aiBatchRunning,
        total: aiTrackCues.length,
        done: aiBatchDoneCount,
        restoredFromDisk: aiBatchRestoredCount,
        glossaryCount: Object.keys(movieGlossary).length,
        glossary: movieGlossary,
        sourceLabel: aiTrackSourceLabel,
        lastError: aiBatchLastError
      });
      return false;
    }

    if (msg.type === "EXPORT_TRANSLATED_SRT") {
      const srt = buildExportSrtContent(msg.bilingual !== false);
      sendResponse({
        ok: Boolean(srt),
        srt,
        fileName: `Netflix-${getWatchId()}-${settings.targetLang || "Subtitles"}-${msg.bilingual !== false ? "Bilingual" : "Translated"}.srt`
      });
      return false;
    }

    if (msg.type === "GET_LOCAL_SUBTITLE_STATUS") {
      sendResponse({
        isWatchPage: isWatchPage(),
        loaded: localCues.length > 0,
        fileName: localFileName,
        count: localCues.length,
        timeOffset: Number(settings.timeOffset) || 0,
        zipName: zipArchiveName,
        activeZipIndex,
        zipEntries: zipSubtitleEntries.map((e, index) => ({
          index,
          fileName: e.fileName,
          tags: e.tags,
          size: e.size
        }))
      });
      return false;
    }

    return false;
  });

  chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS), (stored) => {
    settings = { ...DEFAULT_SETTINGS, ...stored };
    initObservers();
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;
    let shouldRestartBatch = false;
    let shouldRefreshSingle = false;
    for (const [k, change] of Object.entries(changes)) {
      settings[k] = change.newValue;
      if (["provider", "model", "apiKey", "apiBaseUrl", "styleHint", "targetLang", "customTargetLang"].includes(k)) {
        shouldRestartBatch = true;
        shouldRefreshSingle = true;
      }
      if (["enabled", "mode", "preTranslateMovie"].includes(k)) {
        shouldRefreshSingle = true;
      }
    }
    applyVisualSettings();
    syncDockControlsState();
    if (!settings.enabled) {
      stopWholeMoviePreTranslation();
      clearOverlay();
      return;
    }
    if (settings.mode === "local") {
      stopWholeMoviePreTranslation();
      lastLocalCueText = "";
      if (localCues.length > 0) {
        startLocalSyncLoop();
        syncLocalSubtitleNow();
      } else {
        clearOverlay();
      }
    } else {
      stopLocalSyncLoop();
      if (settings.preTranslateMovie === false) {
        stopWholeMoviePreTranslation();
        aiTrackCues = [];
        aiBatchSignature = "";
      } else if (isWatchPage()) {
        const src =
          capturedSourceCues.length > 0
            ? { cues: capturedSourceCues, label: "netflix" }
            : aiTrackSourceLabel && aiTrackCues.length > 0 && shouldRestartBatch
              ? { cues: aiTrackCues.map((c) => ({ start: c.start, end: c.end, text: c.srcText })), label: aiTrackSourceLabel }
              : null;
        if (src && (shouldRestartBatch || aiTrackCues.length === 0)) {
          startWholeMoviePreTranslation(src.cues, src.label, false);
        } else if (aiTrackCues.length > 0) {
          startAiTrackSyncLoop();
          lastAiTrackCueKey = "";
          syncAiTrackSubtitleNow();
        }
      }
      if (shouldRefreshSingle && !syncAiTrackSubtitleNow()) {
        currentSourceText = "";
        scheduleSubtitleRead();
      }
    }
  });
})();
