// Netflix Subtitles Helper v2.1 - Content Script
// - Mode 1 (Local): Mount .srt / .ass / .ssa / .vtt or .zip archives directly onto Netflix with G/H sync.
// - Mode 2 (AI): Auto-captures Netflix's full-movie TTML/WebVTT subtitle track (or translates any loaded subtitle)
//   via playhead-first concurrent batch pre-translation -> 0ms playback latency even on heavy flagship models,
//   with live fallback & one-click bilingual .SRT export.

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

  let settings = { ...DEFAULT_SETTINGS };

  // Overlay DOM refs
  let overlayEl = null;
  let zhLineEl = null;
  let enLineEl = null;
  let toastEl = null;
  let batchPillEl = null;
  let batchPillTextEl = null;
  let batchPillFillEl = null;
  let dropHintEl = null;
  let zipBackdropEl = null;
  let toastTimer = null;
  let pillHideTimer = null;

  // Local subtitle & ZIP archive state
  let localCues = []; // [{ start, end, text }]
  let localFileName = "";
  let zipArchiveName = "";
  let zipSubtitleEntries = [];
  let activeZipIndex = -1;
  let localSyncTimer = null;
  let lastLocalCueText = "";

  // Whole-movie AI batch pre-translation state
  let capturedSourceCues = []; // Raw cues captured from Netflix TTML/WebVTT: [{ start, end, text }]
  let capturedTrackLang = "";
  let capturedTrackPath = "";
  let aiTrackCues = []; // [{ index, start, end, srcText, translatedText, state: 'pending'|'inflight'|'done' }]
  let aiTrackSourceLabel = ""; // 'netflix' | fileName
  let aiBatchSignature = "";
  let aiBatchJobId = 0;
  let aiBatchRunning = false;
  let aiBatchDoneCount = 0;
  let aiBatchLastError = "";
  let aiTrackSyncTimer = null;
  let lastAiTrackCueKey = "";

  // Live single-line AI fallback state (used before full track is captured or while current cue is still pending)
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

  // ---------------- Subtitle Decoders & Parsers (.srt / .vtt / .ass / .ssa / Netflix TTML XML) ----------------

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
    if (/^\d+t$/i.test(clean)) {
      return Number(clean.slice(0, -1)) / tickRate;
    }
    if (/^\d+(\.\d+)?ms$/i.test(clean)) {
      return Number(clean.slice(0, -2)) / 1000;
    }
    if (/^\d+(\.\d+)?s$/i.test(clean)) {
      return Number(clean.slice(0, -1));
    }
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
      if (text) {
        rawCues.push({ start, end, text });
      }
    }

    rawCues.sort((a, b) => a.start - b.start || a.end - b.end);

    // Merge multi-region cues sharing identical timestamps (e.g. top + bottom line in same shot)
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
    if (/<tt[\s>]/i.test(textContent.slice(0, 500))) {
      const { cues } = parseNetflixTtml(textContent);
      if (cues.length > 0) return cues;
    }
    if (lower.endsWith(".ass") || lower.endsWith(".ssa") || /\[Events\]/i.test(textContent)) {
      const cues = parseAssOrSsa(textContent);
      if (cues.length > 0) return cues;
    }
    return parseSrtOrVtt(textContent);
  }

  // ---------------- SRT Exporter (Download AI-Translated / Bilingual .SRT) ----------------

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
    if (aiTrackCues.length === 0) return "";
    const blocks = [];
    let seq = 1;
    for (const c of aiTrackCues) {
      const tr = (c.translatedText || "").trim();
      const src = (c.srcText || "").trim();
      const body = bilingual && tr && src && tr !== src ? `${tr}\n${src}` : tr || src;
      if (!body) continue;
      blocks.push(`${seq++}\n${formatSrtTimestamp(c.start)} --> ${formatSrtTimestamp(c.end)}\n${body}`);
    }
    return blocks.join("\n\n") + "\n";
  }

  // ---------------- Whole-Movie Playhead-First Batch Pre-Translation Scheduler ----------------

  function computeAiSettingsSignature() {
    return [
      settings.provider,
      settings.model,
      settings.targetLang,
      settings.customTargetLang,
      settings.styleHint
    ].join("|");
  }

  function updateBatchPill(show, text = "", ratio = 0) {
    ensureOverlay();
    if (!batchPillEl || !batchPillTextEl || !batchPillFillEl) return;
    clearTimeout(pillHideTimer);
    if (!show) {
      batchPillEl.classList.remove("nf-ai-pill-show");
      return;
    }
    batchPillTextEl.textContent = text;
    batchPillFillEl.style.width = `${Math.min(100, Math.max(0, Math.round(ratio * 100)))}%`;
    batchPillEl.classList.add("nf-ai-pill-show");
  }

  function pickNextBatchFromPlayhead(batchSize) {
    const total = aiTrackCues.length;
    if (!total) return [];
    const video = document.querySelector("video");
    const nowSec = video ? video.currentTime : 0;

    // Find first cue whose end >= nowSec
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

    // Scan forward from current playhead, then wrap around to 0..startPos-1
    let firstPendingIdx = -1;
    for (let step = 0; step < total; step++) {
      const idx = (startPos + step) % total;
      if (aiTrackCues[idx].state === "pending") {
        firstPendingIdx = idx;
        break;
      }
    }
    if (firstPendingIdx === -1) return [];

    // Collect a contiguous chunk starting at firstPendingIdx so scene dialogue context stays intact!
    const batch = [];
    for (let i = firstPendingIdx; i < total && batch.length < batchSize; i++) {
      if (aiTrackCues[i].state === "pending") {
        aiTrackCues[i].state = "inflight";
        batch.push(aiTrackCues[i]);
      } else if (batch.length > 0) {
        // Stop contiguous batch at already-processed boundary to preserve contiguous dialogue
        break;
      }
    }
    return batch;
  }

  async function startWholeMoviePreTranslation(sourceCues, sourceLabel = "netflix", forceRestart = false) {
    if (!Array.isArray(sourceCues) || sourceCues.length === 0) {
      return { ok: false, error: t("当前尚未捕获到完整字幕轨", "No full subtitle track available yet") };
    }

    const sig = `${sourceLabel}|${sourceCues.length}|${sourceCues[0]?.text?.slice(0, 24)}|${computeAiSettingsSignature()}`;
    if (!forceRestart && sig === aiBatchSignature && (aiBatchRunning || aiBatchDoneCount === aiTrackCues.length)) {
      startAiTrackSyncLoop();
      return { ok: true, alreadyRunning: true, total: aiTrackCues.length, done: aiBatchDoneCount };
    }

    const jobId = ++aiBatchJobId;
    aiBatchSignature = sig;
    aiTrackSourceLabel = sourceLabel;
    aiBatchLastError = "";
    aiBatchDoneCount = 0;
    lastAiTrackCueKey = "";

    aiTrackCues = sourceCues.map((c, index) => {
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

    if (aiBatchDoneCount === aiTrackCues.length) {
      aiBatchRunning = false;
      updateBatchPill(
        true,
        t(`✅ 字幕已是目标语言（共 ${aiTrackCues.length} 句）`, `✅ Already in target language (${aiTrackCues.length} cues)`),
        1
      );
      pillHideTimer = setTimeout(() => updateBatchPill(false), 3000);
      return { ok: true, total: aiTrackCues.length, done: aiBatchDoneCount };
    }

    aiBatchRunning = true;
    const total = aiTrackCues.length;
    updateBatchPill(
      true,
      t(`⚡ AI 整片预译中 0 / ${total}`, `⚡ Pre-translating movie 0 / ${total}`),
      aiBatchDoneCount / total
    );

    let isFirstSprint = true;
    let consecutiveErrors = 0;

    async function runWorker() {
      while (jobId === aiBatchJobId && settings.enabled && settings.mode === "ai") {
        // First batch around current playback time uses smaller sprint (10 lines) so playback starts in ~2s!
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
            context: priorContext
          });

          if (jobId !== aiBatchJobId) return;

          if (resp && resp.ok && resp.translations) {
            consecutiveErrors = 0;
            for (const b of batch) {
              const tr = resp.translations[b.index];
              if (tr) {
                b.translatedText = tr;
                b.state = "done";
                aiBatchDoneCount++;
              } else {
                b.state = "done";
                b.translatedText = b.srcText;
                aiBatchDoneCount++;
              }
            }
            lastAiTrackCueKey = "";
            syncAiTrackSubtitleNow();
            updateBatchPill(
              true,
              t(
                `⚡ AI 整片预译中 ${aiBatchDoneCount} / ${total} (${Math.round((aiBatchDoneCount / total) * 100)}%)`,
                `⚡ Pre-translating ${aiBatchDoneCount} / ${total} (${Math.round((aiBatchDoneCount / total) * 100)}%)`
              ),
              aiBatchDoneCount / total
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
                t(`❌ 整片预译暂停：${aiBatchLastError}`, `❌ Pre-translate paused: ${aiBatchLastError}`),
                aiBatchDoneCount / total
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

    // Launch 2 concurrent workers (Worker 1 grabs immediate playhead sprint, Worker 2 pipelines the next scene!)
    Promise.all([runWorker(), runWorker()]).then(() => {
      if (jobId !== aiBatchJobId) return;
      aiBatchRunning = false;
      if (aiBatchDoneCount >= total) {
        updateBatchPill(
          true,
          t(`✅ 整片翻译完成（共 ${total} 句 · 全程 0 延迟）`, `✅ Full movie translated (${total} cues · 0ms latency)`),
          1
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
      if (c.start <= tSec && tSec <= c.end) {
        active.push(c);
      }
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

    // Only take over with 0ms track rendering once the active cue's batch has completed;
    // if still pending in the very first 1-2s, return false so single-line live translation covers the gap!
    const allReady = activeList.every((c) => c.state === "done" && c.translatedText);
    if (!allReady) {
      return false;
    }

    const primary = activeList.map((c) => c.translatedText).join("\n");
    const secondary = activeList.map((c) => c.srcText).join("\n");
    const key = `${primary}||${secondary}||${settings.displayMode}`;
    if (key !== lastAiTrackCueKey) {
      lastAiTrackCueKey = key;
      renderSubtitle(primary, secondary !== primary ? secondary : "", false);
    }
    return true;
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

  // Handle full Netflix TTML/WebVTT tracks arriving from netflix-hook.js (MAIN world)
  function initNetflixTrackReceiver() {
    window.addEventListener("message", (e) => {
      if (e.source !== window || !e.data || e.data.source !== "nf-sub-helper-main") return;
      if (e.data.type !== "NF_SUB_TRACK_CAPTURED") return;

      const payload = e.data.payload;
      if (!payload || !payload.content) return;

      let parsedCues = [];
      let lang = "";
      if (/<tt[\s>]/i.test(payload.content.slice(0, 500))) {
        const res = parseNetflixTtml(payload.content);
        parsedCues = res.cues;
        lang = res.lang;
      } else {
        parsedCues = parseSrtOrVtt(payload.content);
      }

      if (!parsedCues.length) return;

      // Do not overwrite an existing full dialogue track (>= 80 cues) on the same movie with a tiny forced-narrative track (< 30 cues)
      if (
        capturedTrackPath === location.pathname &&
        capturedSourceCues.length >= 80 &&
        parsedCues.length < 30
      ) {
        return;
      }

      capturedSourceCues = parsedCues;
      capturedTrackLang = lang;
      capturedTrackPath = location.pathname;
      hasSeenNativeCue = true;

      if (settings.enabled && settings.mode === "ai" && settings.preTranslateMovie !== false && isWatchPage()) {
        startWholeMoviePreTranslation(capturedSourceCues, "netflix", false);
      }
    });

    // Request any tracks already captured by netflix-hook.js at document_start
    window.postMessage({ source: "nf-sub-helper-isolated", type: "NF_REQUEST_CAPTURED_TRACKS" }, "*");
  }

  // ---------------- Local Subtitle Loading & ZIP Picker ----------------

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

    if (!batchPillEl) {
      batchPillEl = document.createElement("div");
      batchPillEl.id = "nf-ai-batch-pill";
      batchPillTextEl = document.createElement("span");
      const bar = document.createElement("div");
      bar.className = "nf-ai-pill-bar";
      batchPillFillEl = document.createElement("div");
      batchPillFillEl.className = "nf-ai-pill-fill";
      bar.appendChild(batchPillFillEl);
      batchPillEl.appendChild(batchPillTextEl);
      batchPillEl.appendChild(bar);
    }
    if (batchPillEl.parentElement !== container) {
      container.appendChild(batchPillEl);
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

    // If whole-movie pre-translated cue at current video time is already ready, let 0ms track sync handle it!
    if (aiTrackCues.length > 0 && syncAiTrackSubtitleNow()) {
      return;
    }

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
      // Don't overwrite if 0ms pre-translated cue became ready meanwhile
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
      if (settings.mode === "local") {
        syncLocalSubtitleNow();
      } else {
        handleAiSubtitleChange(text);
      }
    }, 12);
  }

  function armNoSourceSubtitleHint() {
    clearTimeout(noSourceHintTimer);
    if (!settings.enabled || settings.mode !== "ai" || !isWatchPage() || hasSeenNativeCue || capturedSourceCues.length > 0) {
      return;
    }
    noSourceHintTimer = setTimeout(() => {
      if (
        settings.enabled &&
        settings.mode === "ai" &&
        isWatchPage() &&
        !hasSeenNativeCue &&
        capturedSourceCues.length === 0
      ) {
        showToast(
          t(
            "💡 AI 整片翻译：请在 Netflix 右下角点选任一原文字幕（如 English）",
            "💡 AI Pre-Translate: Select a source subtitle (e.g. English) in Netflix's menu"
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
    timedTextObserver.observe(el, {
      childList: true,
      subtree: true,
      characterData: true
    });
    scheduleSubtitleRead();
    armNoSourceSubtitleHint();
  }

  // ---------------- Drag-and-Drop (.srt / .ass / .vtt / .zip) ----------------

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
    lastAiTrackCueKey = "";
    if (settings.mode === "local") syncLocalSubtitleNow();
    else syncAiTrackSubtitleNow();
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

      // G / H: nudge subtitle timing (-/+ 0.5s, Shift for 0.1s) in local mode or pre-translated AI track mode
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

  // ---------------- Initialization & Message Handlers ----------------

  function scanForPlayer() {
    applyVisualSettings();
    if (!isWatchPage()) {
      attachTimedTextObserver(null);
      stopLocalSyncLoop();
      stopWholeMoviePreTranslation();
      clearOverlay();
      return;
    }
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
    if (overlayEl) ensureOverlay();
  }

  function initObservers() {
    initNetflixTrackReceiver();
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
        aiBatchSignature = "";
        aiBatchDoneCount = 0;
        hasSeenNativeCue = false;
        if (!isWatchPage()) {
          localCues = [];
          localFileName = "";
          zipArchiveName = "";
          zipSubtitleEntries = [];
          activeZipIndex = -1;
          lastLocalCueText = "";
          closeZipModal();
        } else {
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
      // Prefer captured Netflix track, or fall back to translating currently loaded local foreign subtitle!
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
            "尚未捕获到 Netflix 完整原文字幕：请在播放器右下角开启或切换一次原文字幕（如 English），或先导入一份外语字幕文件。",
            "No full subtitle track captured yet: select/toggle a source subtitle (e.g. English) in Netflix's subtitle menu, or load a local subtitle file first."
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
        fileName: `Netflix-AI-${settings.targetLang || "Subtitles"}-${msg.bilingual !== false ? "Bilingual" : "Translated"}.srt`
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
          startWholeMoviePreTranslation(src.cues, src.label, shouldRestartBatch);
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
