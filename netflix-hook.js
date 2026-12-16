// Netflix Subtitles Helper v2.1 - Main-World Subtitle Track Interceptor
// Runs at document_start in MAIN world on *.netflix.com to passively capture Netflix's full-movie
// TTML / DFXP / WebVTT timed-text tracks without touching binary video/audio MSE segments.

(() => {
  if (window.__nfSubHelperHookInstalled) return;
  window.__nfSubHelperHookInstalled = true;

  const MAX_SUBTITLE_BYTES = 2500000; // 2.5 MB ceiling (subtitle tracks are ~10KB-600KB; video segments are larger/binary)
  const capturedTracks = []; // Keep last 6 tracks in memory for SPA handshakes

  function looksLikeSubtitlePrefix(str) {
    if (!str) return false;
    const trimmed = str.replace(/^\uFEFF/, "").trimStart();
    if (trimmed.startsWith("WEBVTT")) return true;
    if ((trimmed.startsWith("<?xml") || trimmed.startsWith("<tt")) && /<tt[\s>]/i.test(trimmed)) {
      return true;
    }
    return false;
  }

  function looksLikeSubtitleBody(text) {
    if (!text || text.length < 40 || text.length > MAX_SUBTITLE_BYTES) return false;
    const head = text.slice(0, 2048);
    if (!looksLikeSubtitlePrefix(head)) return false;
    if (head.includes("WEBVTT")) return text.includes("-->");
    return /<p\b[^>]*\bbegin\s*=/i.test(text);
  }

  function inspectBufferAsSubtitle(buf) {
    if (!buf || buf.byteLength < 40 || buf.byteLength > MAX_SUBTITLE_BYTES) return null;
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const headStr = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, Math.min(2048, bytes.byteLength)));
    if (!looksLikeSubtitlePrefix(headStr)) return null;
    const fullText = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    return looksLikeSubtitleBody(fullText) ? fullText : null;
  }

  function publishTrack(url, content) {
    const record = {
      url: String(url || ""),
      content,
      capturedAt: Date.now(),
      watchPath: location.pathname
    };
    // Deduplicate identical content
    const existingIdx = capturedTracks.findIndex((t) => t.content.length === content.length && t.content.slice(0, 400) === content.slice(0, 400));
    if (existingIdx !== -1) {
      capturedTracks.splice(existingIdx, 1);
    }
    capturedTracks.push(record);
    if (capturedTracks.length > 6) capturedTracks.shift();

    window.postMessage(
      {
        source: "nf-sub-helper-main",
        type: "NF_SUB_TRACK_CAPTURED",
        payload: record
      },
      "*"
    );
  }

  // Allow isolated-world content script to request tracks already captured during early page load
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.source !== "nf-sub-helper-isolated") return;
    if (e.data.type === "NF_REQUEST_CAPTURED_TRACKS") {
      capturedTracks.forEach((rec) => {
        window.postMessage(
          {
            source: "nf-sub-helper-main",
            type: "NF_SUB_TRACK_CAPTURED",
            payload: rec
          },
          "*"
        );
      });
    }
  });

  // 1. Passive window.fetch hook
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function (...args) {
      const res = await origFetch.apply(this, args);
      try {
        if (res && res.ok && res.status === 200) {
          const cl = Number(res.headers?.get("content-length") || 0);
          const ct = (res.headers?.get("content-type") || "").toLowerCase();
          const isObviouslyBinaryMedia =
            cl > MAX_SUBTITLE_BYTES ||
            ct.startsWith("video/") ||
            ct.startsWith("audio/") ||
            ct.startsWith("image/");

          if (!isObviouslyBinaryMedia) {
            const reqUrl = typeof args[0] === "string" ? args[0] : args[0]?.url || res.url || "";
            const cloned = res.clone();
            cloned
              .arrayBuffer()
              .then((buf) => {
                const subText = inspectBufferAsSubtitle(buf);
                if (subText) publishTrack(reqUrl, subText);
              })
              .catch(() => {});
          }
        }
      } catch (_) {}
      return res;
    };
  }

  // 2. Passive XMLHttpRequest hook
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__nfSubUrl = url;
    return origOpen.call(this, method, url, ...rest);
  };

  XMLHttpRequest.prototype.send = function (...args) {
    this.addEventListener("load", function () {
      try {
        if (this.status !== 200) return;
        const rType = this.responseType || "";
        if (rType === "" || rType === "text") {
          const txt = this.responseText;
          if (txt && txt.length <= MAX_SUBTITLE_BYTES && looksLikeSubtitleBody(txt)) {
            publishTrack(this.__nfSubUrl, txt);
          }
        } else if (rType === "arraybuffer" && this.response instanceof ArrayBuffer) {
          const subText = inspectBufferAsSubtitle(this.response);
          if (subText) publishTrack(this.__nfSubUrl, subText);
        } else if (
          rType === "blob" &&
          this.response instanceof Blob &&
          this.response.size >= 40 &&
          this.response.size <= MAX_SUBTITLE_BYTES
        ) {
          const url = this.__nfSubUrl;
          this.response
            .arrayBuffer()
            .then((buf) => {
              const subText = inspectBufferAsSubtitle(buf);
              if (subText) publishTrack(url, subText);
            })
            .catch(() => {});
        }
      } catch (_) {}
    });
    return origSend.apply(this, args);
  };
})();
