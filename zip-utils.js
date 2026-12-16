// Zero-dependency ZIP subtitle extractor & smart text decoder (UTF-8 / UTF-16 / GB18030)
// Works in Chrome Manifest V3 content scripts, extension popup, and Node.js tests.

(function (root) {
  const SUBTITLE_EXT_RE = /\.(srt|ass|ssa|vtt)$/i;

  function decodeSubtitleBuffer(buffer) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      return new TextDecoder("utf-8").decode(bytes.subarray(3));
    }
    if (bytes.length >= 2) {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) {
        return new TextDecoder("utf-16le").decode(bytes.subarray(2));
      }
      if (bytes[0] === 0xfe && bytes[1] === 0xff) {
        return new TextDecoder("utf-16be").decode(bytes.subarray(2));
      }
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

  function decodeZipFileName(nameBytes, isUtf8Flag) {
    if (isUtf8Flag) {
      return new TextDecoder("utf-8").decode(nameBytes);
    }
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(nameBytes);
    } catch (_) {
      try {
        return new TextDecoder("gb18030").decode(nameBytes);
      } catch (__) {
        return new TextDecoder("utf-8").decode(nameBytes);
      }
    }
  }

  function detectSubtitleTags(fileName) {
    const lower = fileName.toLowerCase();
    const tags = [];
    const extMatch = lower.match(/\.(srt|ass|ssa|vtt)$/);
    if (extMatch) tags.push(extMatch[1].toUpperCase());

    if (/双语|雙語|bilingual|chs[._&\-\s]*eng|cht[._&\-\s]*eng|中英|英中/.test(lower)) {
      tags.push("bilingual");
    }
    if (/简体|简中|chs|gb|sc|zh[-_.]?cn|zh[-_.]?hans/.test(lower)) {
      tags.push("zh-CN");
    }
    if (/繁体|繁體|繁中|cht|big5|tc|zh[-_.]?tw|zh[-_.]?hk|zh[-_.]?hant/.test(lower)) {
      tags.push("zh-TW");
    }
    if (/(^|[^a-z])(eng|english|en)([^a-z]|$)/.test(lower) && !tags.includes("bilingual")) {
      tags.push("en");
    }
    if (/日本語|日字|jpn|ja/.test(lower)) {
      tags.push("ja");
    }
    return tags;
  }

  function scoreEntryPriority(entry) {
    let score = 0;
    if (entry.tags.includes("bilingual")) score += 30;
    if (entry.tags.includes("zh-CN") || entry.tags.includes("zh-TW")) score += 20;
    if (entry.tags.includes("ASS") || entry.tags.includes("SRT")) score += 5;
    return score;
  }

  async function inflateRawBytes(compressedBytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Current browser does not support DecompressionStream");
    }
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    const writePromise = writer
      .write(compressedBytes)
      .then(() => writer.close())
      .catch(() => {});

    const reader = ds.readable.getReader();
    const chunks = [];
    let totalLen = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      totalLen += value.byteLength;
    }
    await writePromise;

    const out = new Uint8Array(totalLen);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }

  function findEndOfCentralDirectory(view, bytes) {
    // EOCD signature = 0x06054b50, min record size = 22 bytes, max comment = 65535
    const minOffset = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        return i;
      }
    }
    return -1;
  }

  async function extractSubtitlesFromZip(arrayBuffer) {
    const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

    if (bytes.byteLength < 22) {
      throw new Error("Invalid ZIP file (too small)");
    }

    const eocdOffset = findEndOfCentralDirectory(view, bytes);
    if (eocdOffset === -1) {
      throw new Error("Invalid or corrupted ZIP archive (EOCD not found)");
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);

    if (cdOffset === 0xffffffff || totalEntries === 0xffff) {
      throw new Error("ZIP64 archives over 4GB are not supported");
    }

    const rawEntries = [];
    let ptr = cdOffset;
    const cdEnd = Math.min(bytes.byteLength, cdOffset + cdSize);

    for (let i = 0; i < totalEntries && ptr + 46 <= cdEnd; i++) {
      const sig = view.getUint32(ptr, true);
      if (sig !== 0x02014b50) break;

      const flags = view.getUint16(ptr + 8, true);
      const method = view.getUint16(ptr + 10, true);
      let compressedSize = view.getUint32(ptr + 20, true);
      let uncompressedSize = view.getUint32(ptr + 24, true);
      const fileNameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      let localHeaderOffset = view.getUint32(ptr + 42, true);

      const nameStart = ptr + 46;
      const nameBytes = bytes.subarray(nameStart, nameStart + fileNameLen);
      const isUtf8 = (flags & 0x0800) !== 0;
      const fullPath = decodeZipFileName(nameBytes, isUtf8).replace(/\\/g, "/");

      // Parse ZIP64 extra field (0x0001) when standard 32-bit fields hold 0xffffffff
      if (
        extraLen >= 4 &&
        (uncompressedSize === 0xffffffff || compressedSize === 0xffffffff || localHeaderOffset === 0xffffffff)
      ) {
        let ep = nameStart + fileNameLen;
        const eEnd = ep + extraLen;
        while (ep + 4 <= eEnd && ep + 4 <= bytes.byteLength) {
          const headerId = view.getUint16(ep, true);
          const dataSize = view.getUint16(ep + 2, true);
          let dp = ep + 4;
          if (headerId === 0x0001) {
            if (uncompressedSize === 0xffffffff && dp + 8 <= ep + 4 + dataSize) {
              uncompressedSize = Number(view.getBigUint64(dp, true));
              dp += 8;
            }
            if (compressedSize === 0xffffffff && dp + 8 <= ep + 4 + dataSize) {
              compressedSize = Number(view.getBigUint64(dp, true));
              dp += 8;
            }
            if (localHeaderOffset === 0xffffffff && dp + 8 <= ep + 4 + dataSize) {
              localHeaderOffset = Number(view.getBigUint64(dp, true));
            }
            break;
          }
          ep += 4 + dataSize;
        }
      }

      ptr = nameStart + fileNameLen + extraLen + commentLen;

      // Skip directories, macOS resource forks, hidden files, and non-subtitle files
      if (!fullPath || fullPath.endsWith("/")) continue;
      if (fullPath.startsWith("__MACOSX/") || fullPath.includes("/__MACOSX/")) continue;
      const baseName = fullPath.split("/").pop() || "";
      if (!baseName || baseName.startsWith("._") || baseName.startsWith(".")) continue;
      if (!SUBTITLE_EXT_RE.test(baseName)) continue;

      // Skip encrypted entries (bit 0)
      if ((flags & 0x0001) !== 0) continue;
      // Only Stored (0) and Deflate (8) are standard in subtitle ZIPs
      if (method !== 0 && method !== 8) continue;
      // Sanity bound: skip absurdly huge files (> 80MB uncompressed)
      if (uncompressedSize > 80 * 1024 * 1024 || uncompressedSize === 0) continue;

      rawEntries.push({
        fullPath,
        baseName,
        method,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
        tags: detectSubtitleTags(baseName)
      });
    }

    if (rawEntries.length === 0) {
      return [];
    }

    // Decompress matching subtitle entries
    const extracted = [];
    for (const item of rawEntries) {
      const lh = item.localHeaderOffset;
      if (lh + 30 > bytes.byteLength) continue;
      if (view.getUint32(lh, true) !== 0x04034b50) continue;

      const lhNameLen = view.getUint16(lh + 26, true);
      const lhExtraLen = view.getUint16(lh + 28, true);
      const dataStart = lh + 30 + lhNameLen + lhExtraLen;
      const dataEnd = dataStart + item.compressedSize;
      if (dataEnd > bytes.byteLength) continue;

      const slice = bytes.subarray(dataStart, dataEnd);
      let rawBytes;
      try {
        rawBytes = item.method === 0 ? slice : await inflateRawBytes(slice);
      } catch (_) {
        continue;
      }

      const content = decodeSubtitleBuffer(rawBytes);
      if (!content || !content.trim()) continue;

      extracted.push({
        fileName: item.baseName,
        fullPath: item.fullPath,
        size: item.uncompressedSize,
        tags: item.tags,
        content
      });
    }

    // Sort: bilingual & Chinese/localized subtitles first, then natural numeric order (S01E01, S01E02...)
    extracted.sort((a, b) => {
      const diff = scoreEntryPriority(b) - scoreEntryPriority(a);
      if (diff !== 0) return diff;
      return a.fileName.localeCompare(b.fileName, undefined, { numeric: true, sensitivity: "base" });
    });

    return extracted;
  }

  const api = {
    SUBTITLE_EXT_RE,
    decodeSubtitleBuffer,
    detectSubtitleTags,
    extractSubtitlesFromZip
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.NFSubZipUtils = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : typeof window !== "undefined" ? window : this);
