// Netflix Dual-Mode Chinese Subtitles - Content Script
// Mode 1 (Default): Local .srt / .ass / .vtt subtitle file synced to Netflix <video>.currentTime
//                   with drag-and-drop onto video & instant G/H timeline offset tuning.
// Mode 2 (Optional): Real-time AI translation (Gemini / DeepSeek / OpenAI) from native English DOM.

(() => {
  const DEFAULT_SETTINGS = {
    enabled: true,
    mode: "local", // local | ai
    provider: "gemini",
    apiKey: "",
    apiBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-2.5-flash",
    displayMode: "zh_only", // zh_only | bilingual
    fontSize: 30,
    bottomOffset: 10,
    textColor: "#FFFFFF",
    styleHint: "natural",
    fallbackToGoogle: true,
    timeOffset: 0 // seconds, e.g. +1.5 means subtitle shows 1.5s earlier
  };

  let settings = { ...DEFAULT_SETTINGS };

  // Overlay DOM refs
  let overlayEl = null;
  let zhLineEl = null;
  let enLineEl = null;
  let toastEl = null;
  let dropHintEl = null;
  let toastTimer = null;

  // Local subtitle state
  let localCues = []; // [{ start, end, text }]
  let localFileName = "";
  let localSyncTimer = null;
  let lastLocalCueText = "";

  // AI subtitle state
  let currentEnText = "";
  let currentRequestId = 0;
  let debounceTimer = null;
  let contextHistory = [];
  let timedTextObserver = null;
  let rootObserver = null;
  let observedTimedTextEl = null;

  function isWatchPage() {
    return location.pathname.startsWith("/watch/");
  }

  function isMostlyChinese(str) {
    const cleaned = str.replace(/[\s\d\p{P}\p{S}]/gu, "");
    if (!cleaned) return false;
    const cjk = cleaned.match(/[\u4e00-\u9fff]/g) || [];
    return cjk.length / cleaned.length >= 0.4;
  }

  // ---------------- Subtitle File Decoder & Parsers (.srt / .vtt / .ass / .ssa) ----------------

  function decodeSubtitleBuffer(buffer) {
    const bytes = new Uint8Array(buffer);
    if (bytes.length >= 2) {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        return new TextDecoder("utf-16le").decode(bytes);
      }
      if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        return new TextDecoder("utf-16be").decode(bytes);
      }
    }
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch (_) {
      // Fallback for Chinese GBK / GB18030 subtitles from SubHD / Zimuku / ASSRT
      try {
        return new TextDecoder("gb18030").decode(bytes);
      } catch (__) {
        return new TextDecoder("utf-8").decode(bytes);
      }
    }
  }

  function parseTimestampToSec(ts) {
    const clean = ts.trim().replace(",", ".");
    const parts = clean.split(":").map(Number);
    if (parts.some((n) => Number.isNaN(n))) return NaN;
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    if (parts.length === 2) {
      return parts[0] * 60 + parts[1];
    }
    return NaN;
  }

  function cleanCueText(raw) {
    return raw
      .replace(/^\uFEFF/, "")
      .replace(/\\N|\\n/g, "\n")
      .replace(/\\h/g, " ")
      .replace(/\{[^}]*\}/g, "") // Strip ASS/SSA style tags like {\an8} {\pos(...)}
      .replace(/<[^>]+>/g, "") // Strip HTML/VTT tags like <i> <b> <font>
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n")
      .trim();
  }

  function parseSrtOrVtt(content) {
    const normalized = content.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const blocks = normalized.split(/\n{2,}/);
    const cues = [];
    const timeRegex = /(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3})/;

    for (const block of blocks) {
      const lines = block.split("\n");
      const timeIdx = lines.findIndex((l) => timeRegex.test(l));
      if (timeIdx === -1) continue;
      const m = lines[timeIdx].match(timeRegex);
      if (!m) continue;
      const start = parseTimestampToSec(m[1]);
      const end = parseTimestampToSec(m[2]);
      if (Number.isNaN(start) || Number.isNaN(end) || end <= start) continue;
      const text = cleanCueText(lines.slice(timeIdx + 1).join("\n"));
      if (text) cues.push({ start, end, text });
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
        const t = fields.indexOf("text");
        if (s !== -1) startIdx = s;
        if (e !== -1) endIdx = e;
        if (t !== -1) textIdx = t;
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

        // Ignore drawing commands (\p1 ... \p0)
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
    if (lower.endsWith(".ass") || lower.endsWith(".ssa") || /\[Events\]/i.test(textContent)) {
      const cues = parseAssOrSsa(textContent);
      if (cues.length > 0) return cues;
    }
    return parseSrtOrVtt(textContent);
  }

  function loadLocalSubtitleText(fileName, textContent) {
    const cues = parseSubtitleContent(fileName, textContent);
    if (!cues.length) {
      showToast("❌ 未识别到有效字幕条目，请确认是 .srt / .ass / .vtt 文件");
      return { ok: false, count: 0, error: "未识别到有效字幕条目" };
    }
    localCues = cues;
    localFileName = fileName;
    lastLocalCueText = "";
    settings.mode = "local";
    settings.enabled = true;
    chrome.storage.local.set({ mode: "local", enabled: true });
    applyVisualSettings();
    startLocalSyncLoop();
    syncLocalSubtitleNow();
    showToast(`✅ 已加载字幕：${fileName}（共 ${cues.length} 条）`);
    return { ok: true, count: cues.length, fileName };
  }

  function clearLocalSubtitle() {
    localCues = [];
    localFileName = "";
    lastLocalCueText = "";
    clearOverlay();
    applyVisualSettings();
    showToast("已清除本地外挂字幕");
  }

  function findActiveLocalCues(videoTimeSec) {
    if (!localCues.length) return "";
    // Positive timeOffset advances subtitles (shows them earlier)
    const t = videoTimeSec + (Number(settings.timeOffset) || 0);
    if (t < 0) return "";

    // Binary search for first cue with start <= t, then scan nearby overlapping cues
    let lo = 0;
    let hi = localCues.length - 1;
    let idx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (localCues[mid].start <= t) {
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
      if (c.start <= t && t <= c.end) {
        if (!active.includes(c.text)) active.push(c.text);
      }
    }
    return active.join("\n");
  }

  function syncLocalSubtitleNow() {
    if (!settings.enabled || settings.mode !== "local" || !isWatchPage() || !localCues.length) {
      return;
    }
    const video = document.querySelector("video");
    if (!video) return;

    const zhText = findActiveLocalCues(video.currentTime);
    const nativeEn =
      settings.displayMode === "bilingual" && observedTimedTextEl
        ? extractNativeSubtitleText(observedTimedTextEl)
        : "";

    const combinedKey = `${zhText}||${nativeEn}`;
    if (combinedKey === lastLocalCueText) return;
    lastLocalCueText = combinedKey;

    if (!zhText && !nativeEn) {
      clearOverlay();
    } else {
      renderSubtitle(zhText, isMostlyChinese(nativeEn) ? "" : nativeEn, false);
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

  // ---------------- Overlay & Fullscreen Handling ----------------

  function getMountContainer() {
    if (document.fullscreenElement) return document.fullscreenElement;
    if (document.webkitFullscreenElement) return document.webkitFullscreenElement;
    return (
      document.querySelector(".watch-video") ||
      document.querySelector('[data-uia="player"]') ||
      document.body
    );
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
    if (overlayEl.parentElement !== container) {
      container.appendChild(overlayEl);
    }

    if (!toastEl) {
      toastEl = document.createElement("div");
      toastEl.id = "nf-ai-sub-toast";
    }
    if (toastEl.parentElement !== container) {
      container.appendChild(toastEl);
    }

    if (!dropHintEl) {
      dropHintEl = document.createElement("div");
      dropHintEl.id = "nf-ai-drop-hint";
      dropHintEl.textContent = "松开鼠标，立即加载中文字幕（.srt / .ass / .vtt）";
    }
    if (dropHintEl.parentElement !== container) {
      container.appendChild(dropHintEl);
    }

    applyVisualSettings();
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
    }, 2000);
  }

  function applyVisualSettings() {
    const activeLocal = settings.enabled && settings.mode === "local" && localCues.length > 0 && isWatchPage();
    const activeAi = settings.enabled && settings.mode === "ai" && isWatchPage();
    const shouldHideNative = Boolean(activeLocal || activeAi);

    document.documentElement.classList.toggle("nf-ai-active", shouldHideNative);

    if (!overlayEl || !zhLineEl || !enLineEl) return;
    overlayEl.style.bottom = `${Number(settings.bottomOffset) || 10}%`;

    const zhSize = Number(settings.fontSize) || 30;
    const enSize = Math.max(14, Math.round(zhSize * 0.6));
    zhLineEl.style.fontSize = `${zhSize}px`;
    zhLineEl.style.color = settings.textColor || "#FFFFFF";
    enLineEl.style.fontSize = `${enSize}px`;
    enLineEl.style.display = settings.displayMode === "bilingual" ? "block" : "none";

    if (!shouldHideNative) {
      overlayEl.classList.remove("nf-ai-visible");
    }
  }

  function clearOverlay() {
    currentEnText = "";
    currentRequestId++;
    if (zhLineEl) zhLineEl.textContent = "";
    if (enLineEl) enLineEl.textContent = "";
    if (overlayEl) overlayEl.classList.remove("nf-ai-visible");
  }

  function renderSubtitle(zhText, enText, isError = false) {
    ensureOverlay();
    if (!overlayEl || !zhLineEl || !enLineEl) return;

    if (!zhText && !enText) {
      overlayEl.classList.remove("nf-ai-visible");
      return;
    }

    zhLineEl.textContent = zhText || "";
    zhLineEl.classList.toggle("nf-ai-sub-error", isError);
    enLineEl.textContent = settings.displayMode === "bilingual" ? enText || "" : "";
    overlayEl.classList.add("nf-ai-visible");
  }

  // ---------------- Native Subtitle Extraction (used by AI mode & Local Bilingual mode) ----------------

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
    if (!rawText) {
      clearOverlay();
      return;
    }
    if (rawText === currentEnText) return;
    currentEnText = rawText;

    if (isMostlyChinese(rawText)) {
      renderSubtitle(rawText, "");
      return;
    }

    const reqId = ++currentRequestId;
    const ctxSnapshot = [...contextHistory];
    if (settings.displayMode === "bilingual") {
      renderSubtitle("", rawText);
    }

    try {
      const resp = await chrome.runtime.sendMessage({
        type: "TRANSLATE_SUBTITLE",
        text: rawText,
        context: ctxSnapshot
      });
      if (reqId !== currentRequestId || !settings.enabled || settings.mode !== "ai") return;

      if (resp && resp.ok && resp.translation) {
        pushContext(rawText);
        renderSubtitle(resp.translation, rawText, false);
      } else {
        renderSubtitle(resp?.error ? `翻译失败：${resp.error}` : "翻译失败，请检查设置", rawText, true);
      }
    } catch (_) {
      if (reqId !== currentRequestId) return;
      renderSubtitle("插件后台重连中，请刷新页面", rawText, true);
    }
  }

  function scheduleSubtitleRead() {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (!observedTimedTextEl || !document.contains(observedTimedTextEl)) return;
      if (settings.mode === "local") {
        syncLocalSubtitleNow();
      } else {
        const text = extractNativeSubtitleText(observedTimedTextEl);
        handleAiSubtitleChange(text);
      }
    }, 55);
  }

  function attachTimedTextObserver(el) {
    if (observedTimedTextEl === el) return;
    if (timedTextObserver) timedTextObserver.disconnect();
    observedTimedTextEl = el;
    contextHistory = [];
    if (settings.mode === "ai") clearOverlay();
    if (!el) return;

    ensureOverlay();
    timedTextObserver = new MutationObserver(() => scheduleSubtitleRead());
    timedTextObserver.observe(el, {
      childList: true,
      subtree: true,
      characterData: true
    });
    scheduleSubtitleRead();
  }

  // ---------------- Drag-and-Drop Subtitle File Directly onto Netflix ----------------

  function initDragAndDrop() {
    let dragDepth = 0;

    document.addEventListener("dragenter", (e) => {
      if (!isWatchPage()) return;
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      dragDepth++;
      ensureOverlay();
      dropHintEl?.classList.add("nf-ai-drop-show");
    });

    document.addEventListener("dragover", (e) => {
      if (!isWatchPage()) return;
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
    });

    document.addEventListener("dragleave", (e) => {
      if (!isWatchPage()) return;
      if (!e.dataTransfer?.types?.includes("Files")) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        dropHintEl?.classList.remove("nf-ai-drop-show");
      }
    });

    document.addEventListener("drop", async (e) => {
      if (!isWatchPage()) return;
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      dragDepth = 0;
      dropHintEl?.classList.remove("nf-ai-drop-show");

      const file = files[0];
      if (!/\.(srt|vtt|ass|ssa)$/i.test(file.name)) return;
      e.preventDefault();
      e.stopPropagation();

      const buf = await file.arrayBuffer();
      const text = decodeSubtitleBuffer(buf);
      loadLocalSubtitleText(file.name, text);
    });
  }

  // ---------------- Keyboard Shortcuts (G/H Timeline Offset & Option+T Toggle) ----------------

  async function adjustOffset(delta) {
    const next = Math.round(((Number(settings.timeOffset) || 0) + delta) * 10) / 10;
    settings.timeOffset = next;
    await chrome.storage.local.set({ timeOffset: next });
    lastLocalCueText = "";
    syncLocalSubtitleNow();
    const sign = next > 0 ? "+" : "";
    const hint = next > 0 ? "提前" : next < 0 ? "延后" : "同步";
    showToast(`字幕时间轴：${sign}${next.toFixed(1)} 秒（${hint}）`);
  }

  function initKeyboardShortcuts() {
    document.addEventListener("keydown", async (e) => {
      if (!isWatchPage()) return;
      const tag = (e.target?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || e.target?.isContentEditable) return;

      // Option+T (Mac) / Alt+T (Win): toggle subtitle overlay
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === "KeyT") {
        e.preventDefault();
        const nextEnabled = !settings.enabled;
        settings.enabled = nextEnabled;
        await chrome.storage.local.set({ enabled: nextEnabled });
        applyVisualSettings();
        if (nextEnabled) {
          lastLocalCueText = "";
          currentEnText = "";
          if (settings.mode === "local") syncLocalSubtitleNow();
          else scheduleSubtitleRead();
          showToast("中文字幕：已开启");
        } else {
          clearOverlay();
          showToast("中文字幕：已暂停（显示原字幕）");
        }
        return;
      }

      // G / H: nudge local subtitle timing (-/+ 0.5s, Shift for 0.1s)
      if (!e.altKey && !e.ctrlKey && !e.metaKey && settings.mode === "local" && localCues.length > 0) {
        const step = e.shiftKey ? 0.1 : 0.5;
        if (e.code === "KeyG") {
          e.preventDefault();
          adjustOffset(step); // G = show earlier (+offset)
        } else if (e.code === "KeyH") {
          e.preventDefault();
          adjustOffset(-step); // H = show later (-offset)
        }
      }
    });
  }

  // ---------------- Initialization & Message Handlers ----------------

  function scanForPlayer() {
    applyVisualSettings();
    if (!isWatchPage()) {
      attachTimedTextObserver(null);
      stopLocalSyncLoop();
      clearOverlay();
      return;
    }
    if (localCues.length > 0) startLocalSyncLoop();
    const timedTextEl = document.querySelector(".player-timedtext");
    if (timedTextEl && timedTextEl !== observedTimedTextEl) {
      attachTimedTextObserver(timedTextEl);
    }
    if (overlayEl) ensureOverlay();
  }

  function initObservers() {
    scanForPlayer();
    initDragAndDrop();
    initKeyboardShortcuts();

    let lastPath = location.pathname;
    rootObserver = new MutationObserver(() => {
      if (location.pathname !== lastPath) {
        lastPath = location.pathname;
        if (!isWatchPage()) {
          localCues = [];
          localFileName = "";
          lastLocalCueText = "";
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
        clearOverlay();
      }
    });
    rootObserver.observe(document.documentElement, {
      childList: true,
      subtree: true
    });

    ["fullscreenchange", "webkitfullscreenchange"].forEach((evt) => {
      document.addEventListener(evt, () => {
        setTimeout(() => ensureOverlay(), 80);
      });
    });
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return false;

    if (msg.type === "LOAD_LOCAL_SUBTITLE") {
      const res = loadLocalSubtitleText(msg.fileName, msg.content);
      sendResponse(res);
      return false;
    }

    if (msg.type === "CLEAR_LOCAL_SUBTITLE") {
      clearLocalSubtitle();
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === "GET_LOCAL_SUBTITLE_STATUS") {
      sendResponse({
        isWatchPage: isWatchPage(),
        loaded: localCues.length > 0,
        fileName: localFileName,
        count: localCues.length,
        timeOffset: Number(settings.timeOffset) || 0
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
    let shouldRefreshAi = false;
    for (const [k, change] of Object.entries(changes)) {
      settings[k] = change.newValue;
      if (["enabled", "mode", "provider", "model", "apiKey", "apiBaseUrl", "styleHint"].includes(k)) {
        shouldRefreshAi = true;
      }
    }
    applyVisualSettings();
    if (!settings.enabled) {
      clearOverlay();
      return;
    }
    if (settings.mode === "local") {
      lastLocalCueText = "";
      if (localCues.length > 0) {
        startLocalSyncLoop();
        syncLocalSubtitleNow();
      } else {
        clearOverlay();
      }
    } else {
      stopLocalSyncLoop();
      if (shouldRefreshAi) {
        currentEnText = "";
        scheduleSubtitleRead();
      }
    }
  });
})();
