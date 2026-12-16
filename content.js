// Netflix Subtitles Helper v2.0 - Content Script
// Mode 1: Mount local .srt / .ass / .ssa / .vtt or .zip archive directly onto Netflix video
//         with drag-and-drop, in-player ZIP subtitle selector, and G/H timeline sync.
// Mode 2: Real-time context-aware AI translation across 13+ model providers & 14+ target languages.

(() => {
  const DEFAULT_SETTINGS = {
    enabled: true,
    mode: "local", // local | ai
    uiLang: "auto", // auto | zh | en
    targetLang: "zh-CN",
    customTargetLang: "",
    provider: "gemini",
    apiKey: "",
    apiBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    model: "gemini-2.5-flash",
    displayMode: "zh_only", // zh_only (target_only) | bilingual
    fontSize: 30,
    bottomOffset: 10,
    textColor: "#FFFFFF",
    styleHint: "natural",
    fallbackToGoogle: true,
    timeOffset: 0
  };

  let settings = { ...DEFAULT_SETTINGS };

  // Overlay DOM refs
  let overlayEl = null;
  let zhLineEl = null;
  let enLineEl = null;
  let toastEl = null;
  let dropHintEl = null;
  let zipBackdropEl = null;
  let toastTimer = null;

  // Local subtitle & ZIP archive state
  let localCues = []; // [{ start, end, text }]
  let localFileName = "";
  let zipArchiveName = "";
  let zipSubtitleEntries = []; // [{ fileName, fullPath, size, tags, content }]
  let activeZipIndex = -1;
  let localSyncTimer = null;
  let lastLocalCueText = "";

  // AI subtitle state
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

  // Smart target-script check: prevents translating when native subtitle is already in the target script,
  // while ensuring Japanese Kanji lines (with Kana) still get translated into Chinese and vice versa.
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
    if (target === "ja") {
      return hasKana;
    }
    if (target === "ko") {
      return hasHangul;
    }
    if (target === "ru") {
      const cyr = (cleaned.match(/[\u0400-\u04ff]/g) || []).length;
      return cyr / cleaned.length >= 0.55;
    }
    if (target === "ar") {
      const arab = (cleaned.match(/[\u0600-\u06ff]/g) || []).length;
      return arab / cleaned.length >= 0.55;
    }
    if (target === "th") {
      const thai = (cleaned.match(/[\u0e00-\u0e7f]/g) || []).length;
      return thai / cleaned.length >= 0.55;
    }
    return false;
  }

  // ---------------- Subtitle File Decoder & Parsers (.srt / .vtt / .ass / .ssa) ----------------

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
      .replace(/\{[^}]*\}/g, "")
      .replace(/<[^>]+>/g, "")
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
    if (lower.endsWith(".ass") || lower.endsWith(".ssa") || /\[Events\]/i.test(textContent)) {
      const cues = parseAssOrSsa(textContent);
      if (cues.length > 0) return cues;
    }
    return parseSrtOrVtt(textContent);
  }

  function loadLocalSubtitleText(fileName, textContent, opts = {}) {
    const cues = parseSubtitleContent(fileName, textContent);
    if (!cues.length) {
      const errMsg = t(
        "❌ 未识别到有效字幕条目，请确认是 .srt / .ass / .vtt 文件",
        "❌ No valid subtitle cues found (.srt / .ass / .vtt)"
      );
      showToast(errMsg);
      return { ok: false, count: 0, error: errMsg };
    }
    if (!opts.keepZipArchive) {
      zipArchiveName = "";
      zipSubtitleEntries = [];
      activeZipIndex = -1;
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
    showToast(
      t(
        `✅ 已加载字幕：${fileName}（共 ${cues.length} 条）`,
        `✅ Loaded: ${fileName} (${cues.length} cues)`
      )
    );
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

  // ---------------- In-Player ZIP Archive Picker Modal ----------------

  function formatTagLabel(tag) {
    if (tag === "bilingual") return t("双语", "Bilingual");
    if (tag === "zh-CN") return t("简中", "CHS");
    if (tag === "zh-TW") return t("繁中", "CHT");
    if (tag === "en") return "EN";
    if (tag === "ja") return "JA";
    return tag;
  }

  function closeZipModal() {
    if (zipBackdropEl) {
      zipBackdropEl.classList.add("nf-ai-hidden");
    }
  }

  function selectZipEntry(index) {
    const entry = zipSubtitleEntries[index];
    if (!entry) {
      return { ok: false, error: t("未找到对应字幕条目", "Subtitle entry not found") };
    }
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
      // Prevent clicks/keys inside modal from toggling Netflix playback
      ["click", "mousedown", "mouseup", "dblclick", "pointerdown", "pointerup"].forEach((evtName) => {
        zipBackdropEl.addEventListener(evtName, (e) => {
          e.stopPropagation();
          if (evtName === "click" && e.target === zipBackdropEl) {
            closeZipModal();
          }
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
    if (zipBackdropEl.parentElement !== container) {
      container.appendChild(zipBackdropEl);
    }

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
      `📦 选择要挂载的字幕（共 ${zipSubtitleEntries.length} 个）`,
      `📦 Choose a Subtitle (${zipSubtitleEntries.length} files)`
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
        if (kw && !entry.fileName.toLowerCase().includes(kw) && !entry.fullPath.toLowerCase().includes(kw)) {
          return;
        }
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
      const err = t("❌ ZIP 解压模块未就绪，请刷新页面", "❌ ZIP extractor not ready, please refresh");
      showToast(err);
      return { ok: false, error: err };
    }
    try {
      const entries = await window.NFSubZipUtils.extractSubtitlesFromZip(arrayBuffer);
      if (!entries.length) {
        const err = t(
          "❌ 压缩包里没有找到 .srt / .ass / .vtt 字幕文件",
          "❌ No .srt / .ass / .vtt subtitle files found in ZIP"
        );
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
        zipEntries: entries.map((e, index) => ({
          index,
          fileName: e.fileName,
          tags: e.tags,
          size: e.size
        }))
      };
    } catch (err) {
      const msg = t(`❌ 解压失败：${err.message}`, `❌ Failed to read ZIP: ${err.message}`);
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
      if (c.start <= tSec && tSec <= c.end) {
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
      const secondary = nativeSub && nativeSub !== primaryText ? nativeSub : "";
      renderSubtitle(primaryText, secondary, false);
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

  function updateDropHintText() {
    if (dropHintEl) {
      dropHintEl.textContent = t(
        "📦 松开鼠标，立即加载字幕（.srt / .ass / .vtt 或 .zip 压缩包免解压）",
        "📦 Drop to load subtitle (.srt / .ass / .vtt or .zip archive)"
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
    }
    updateDropHintText();
    if (dropHintEl.parentElement !== container) {
      container.appendChild(dropHintEl);
    }

    if (zipBackdropEl && zipBackdropEl.parentElement !== container) {
      container.appendChild(zipBackdropEl);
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
    enLineEl.style.display = settings.displayMode === "bilingual" ? "block" : "none";

    if (!shouldHideNative) {
      overlayEl.classList.remove("nf-ai-visible");
    }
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
    enLineEl.textContent = settings.displayMode === "bilingual" ? secondaryText || "" : "";
    overlayEl.classList.add("nf-ai-visible");
  }

  // ---------------- Native Subtitle Extraction & AI Translation ----------------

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
    if (rawText === currentSourceText) return;
    currentSourceText = rawText;

    if (isAlreadyInTargetLang(rawText)) {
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
      if (settings.mode === "local") {
        syncLocalSubtitleNow();
      } else {
        handleAiSubtitleChange(text);
      }
    }, 12);
  }

  function armNoSourceSubtitleHint() {
    clearTimeout(noSourceHintTimer);
    if (!settings.enabled || settings.mode !== "ai" || !isWatchPage() || hasSeenNativeCue) return;
    noSourceHintTimer = setTimeout(() => {
      if (settings.enabled && settings.mode === "ai" && isWatchPage() && !hasSeenNativeCue) {
        showToast(
          t(
            "💡 AI 翻译已就绪：请在 Netflix 右下角开启任一原文字幕（如 English）",
            "💡 AI Mode ON: Enable a source subtitle (e.g. English) in Netflix's menu"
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
    armNoSourceSubtitleHint();
  }

  // ---------------- Drag-and-Drop (.srt / .ass / .vtt / .zip) Directly onto Netflix ----------------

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
      const isZip = /\.zip$/i.test(file.name);
      const isSub = /\.(srt|vtt|ass|ssa)$/i.test(file.name);
      if (!isZip && !isSub) return;

      e.preventDefault();
      e.stopPropagation();

      const buf = await file.arrayBuffer();
      if (isZip) {
        await handleZipArrayBuffer(file.name, buf);
      } else {
        const text = decodeSubtitleBuffer(buf);
        loadLocalSubtitleText(file.name, text);
      }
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
    const hint = next > 0 ? t("提前", "earlier") : next < 0 ? t("延后", "later") : t("同步", "synced");
    showToast(
      t(
        `字幕时间轴：${sign}${next.toFixed(1)} 秒（${hint}）`,
        `Subtitle offset: ${sign}${next.toFixed(1)}s (${hint})`
      )
    );
  }

  function initKeyboardShortcuts() {
    document.addEventListener("keydown", async (e) => {
      if (!isWatchPage()) return;
      if (e.key === "Escape" && zipBackdropEl && !zipBackdropEl.classList.contains("nf-ai-hidden")) {
        e.preventDefault();
        e.stopPropagation();
        closeZipModal();
        return;
      }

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
          currentSourceText = "";
          if (settings.mode === "local") syncLocalSubtitleNow();
          else scheduleSubtitleRead();
          showToast(t("字幕助手：已开启", "Subtitles: ON"));
        } else {
          clearOverlay();
          showToast(t("字幕助手：已暂停（显示原字幕）", "Subtitles: Paused (showing native)"));
        }
        return;
      }

      // G / H: nudge local subtitle timing (-/+ 0.5s, Shift for 0.1s)
      if (!e.altKey && !e.ctrlKey && !e.metaKey && settings.mode === "local" && localCues.length > 0) {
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
          zipArchiveName = "";
          zipSubtitleEntries = [];
          activeZipIndex = -1;
          lastLocalCueText = "";
          closeZipModal();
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
    let shouldRefreshAi = false;
    for (const [k, change] of Object.entries(changes)) {
      settings[k] = change.newValue;
      if (
        [
          "enabled",
          "mode",
          "provider",
          "model",
          "apiKey",
          "apiBaseUrl",
          "styleHint",
          "targetLang",
          "customTargetLang"
        ].includes(k)
      ) {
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
        currentSourceText = "";
        scheduleSubtitleRead();
      }
    }
  });
})();
