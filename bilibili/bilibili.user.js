// ==UserScript==
// @name         Bilibili
// @namespace    linze.userscripts
// @version      1.2
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili.user.js
// @homepageURL  https://github.com/StrelitziaLL/userscripts
// @description  Everything for bilibili.com in one script: follows Chrome's dark mode, opens links in the same tab, and loads videos faster outside China (Thread Ripper). Each part can be switched off in the Violentmonkey menu.
// @license      MIT
// @match        *://*.bilibili.com/*
// @run-at       document-start
// @grant        GM_registerMenuCommand
// @grant        GM_addElement
// @grant        unsafeWindow
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM_addValueChangeListener
// @sandbox      JavaScript
// @inject-into  content
// ==/UserScript==

/* 1.2: printing a page in dark mode works again (the page used to reload instead).
   1.1: a problem in one part no longer stops the others.
   1.0: the three Bilibili scripts in one file:
     1. darkMode   turns Bilibili's own dark mode on and off with Chrome
     2. sameTab    opens Bilibili links in the tab you're in
     3. Thread Ripper by MrTangLuyao, loads videos faster (credit and license below)
   Thread Ripper settings from the separate script carry over the first time you open
   www.bilibili.com. */

(function () {
'use strict';

// ---------------------------------------------------------------
// The switches in the Violentmonkey menu
// ---------------------------------------------------------------
const off = GM_getValue('off', {});      // { name of a part: true } for the parts that are off
const topFrame = window.top === window.self;
function addSwitch(on, text, flip) {
  if (!topFrame) return;
  GM_registerMenuCommand((on ? '✅ ' : '⬜ ') + text, () => {
    flip();
    setTimeout(() => location.reload(), 100);   // the parts start with the page, so load it again
  });
}
function flipPart(name) {
  const now = GM_getValue('off', {});    // another tab may have changed it since
  if (off[name]) delete now[name]; else now[name] = true;
  GM_setValue('off', now);
}

addSwitch(!off.darkMode, 'Dark mode follows Chrome', () => flipPart('darkMode'));
addSwitch(!off.sameTab, 'Open links in the same tab', () => flipPart('sameTab'));
addSwitch(!off.threadRipper, 'Faster videos (Thread Ripper)', () => flipPart('threadRipper'));

// ===============================================================
// 1. Dark mode
// ===============================================================
/* Bilibili keeps its theme in one cookie for all tabs, so each tab remembers which theme it
   was drawn in. A tab where a video is playing, or one in the background, doesn't reload
   straight away: it switches once the video is paused or over, or when you come back to it. */
function darkMode() {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const FLAG = 'biliThemeReloaded';

  // Bilibili remembers its theme in a cookie called theme_style ("dark" or "light").
  function currentTheme() {
    const match = document.cookie.match(/(?:^|;\s*)theme_style=([^;]*)/);
    return match ? match[1] : 'light';
  }

  // The theme this tab was drawn in. All tabs share the cookie, so later on it can
  // already say something else because another tab switched first.
  const drawn = currentTheme();

  function sync() {
    const wanted = media.matches ? 'dark' : 'light';

    if (currentTheme() !== wanted) {
      document.cookie =
        'theme_style=' + wanted + '; domain=.bilibili.com; path=/; max-age=31536000';
    }
    if (drawn === wanted) {
      sessionStorage.removeItem(FLAG);
      return;
    }

    // Reload once so Bilibili redraws the page in the new theme.
    // The flag prevents an endless reload loop if Bilibili ever ignores the cookie.
    if (!sessionStorage.getItem(FLAG)) {
      sessionStorage.setItem(FLAG, '1');
      location.reload();
    }
  }

  // A video that is playing right now (so a reload would interrupt it).
  function videoPlaying() {
    return Array.from(document.querySelectorAll('video'))
      .some((v) => !v.paused && !v.ended && v.readyState > 2);
  }

  // Chrome switched while this tab was hidden or a video was playing: wait until
  // the tab is in front again with no video playing, then switch.
  let waiting = false;
  function syncWhenFree() {
    if (document.visibilityState !== 'visible' || videoPlaying()) {
      if (!waiting) {
        waiting = true;
        document.addEventListener('visibilitychange', syncWhenFree);
        // pause and ended don't bubble, so listen in the capture phase
        document.addEventListener('pause', syncWhenFree, true);
        document.addEventListener('ended', syncWhenFree, true);
      }
      return;
    }
    if (waiting) {
      waiting = false;
      document.removeEventListener('visibilitychange', syncWhenFree);
      document.removeEventListener('pause', syncWhenFree, true);
      document.removeEventListener('ended', syncWhenFree, true);
    }
    sessionStorage.removeItem(FLAG);
    sync();
  }

  // Check when the page opens...
  sync();

  // ...and again whenever Chrome switches between light and dark, without
  // reloading a tab in the middle of a video.
  // While it prints, Chrome says it is light for a moment: that isn't a switch.
  media.addEventListener('change', () => { if (!window.matchMedia('print').matches) syncWhenFree(); });
}

// ===============================================================
// 2. Same tab
// ===============================================================
/* Links to other sites, downloads, and pop-ups such as login, QR-code and share windows are
   left alone. Ctrl/Cmd/Shift/Alt-click and middle-click still open a new tab.
   This part has to replace the page's own window.open, so its code is put into the page
   (it can't use anything from outside the function). */
function sameTab() {
  'use strict';
  const isBilibili = (href) => {
    try {
      const u = new URL(href, location.href);
      return (u.protocol === 'https:' || u.protocol === 'http:') &&
        /(^|\.)bilibili\.com$/i.test(u.hostname);
    } catch (e) { return false; }
  };

  // Pop-ups that only work as a separate small window.
  const POPUP_PAGES = /passport\.bilibili\.com|\/login|\/share|qrcode/i;

  // 1. Normal links marked to open in a new tab
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab on purpose
    // The comment section draws its links inside components (shadow DOM), where
    // e.target is only the component itself, so look along the whole click path.
    const a = e.composedPath().find((n) => n instanceof HTMLAnchorElement && n.hasAttribute('href'));
    if (!a || a.target !== '_blank' || a.hasAttribute('download')) return;
    if (!isBilibili(a.href)) return;                                // other sites: leave alone
    a.target = '_self';
  }, true);

  // 2. Links that Bilibili opens with JavaScript
  const originalOpen = window.open;
  window.open = function (url, target, features) {
    const t = String(target || '_blank').toLowerCase();
    if (url && t === '_blank' && !features && isBilibili(url) && !POPUP_PAGES.test(String(url))) {
      location.href = new URL(url, location.href).href;
      return window;
    }
    return originalOpen.apply(this, arguments);
  };
}

// ---------------------------------------------------------------
// Start the two parts above (Thread Ripper starts itself)
// ---------------------------------------------------------------
// One part failing shouldn't stop the others
function run(name, part) {
  if (off[name]) return;
  try { part(); } catch (e) { console.error('[Bilibili]', name, e); }
}
function startSmallParts() {
  run('darkMode', darkMode);
  run('sameTab', () => GM_addElement(document.documentElement, 'script', { textContent: `(${sameTab})();` })?.remove?.());
}
if (topFrame) {
  if (document.documentElement) startSmallParts();
  else new MutationObserver((_, watcher) => {
    if (!document.documentElement) return;
    watcher.disconnect();
    startSmallParts();
  }).observe(document, { childList: true });
}

// ===============================================================
// 3. Thread Ripper
// ===============================================================
// Based on Bilibili 线程撕裂者 (Bilibili Thread Ripper) 2026.12.9.1 by MrTangLuyao and the
// Bilibili-thread-ripper contributors: https://github.com/MrTangLuyao/Bilibili-thread-ripper
// This version has its text in English and its comments taken out.
//
// The original is MIT-licensed, and its license asks that its copyright notice and the
// permission notice below stay in every copy:
//
// MIT License
//
// Copyright (c) 2026 Bilibili-thread-ripper contributors
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
if (!off.threadRipper) (function () {
"use strict";
function pageCode() {
"use strict";
if (document.documentElement?.hasAttribute("data-btr-userscript")) return;
document.documentElement?.setAttribute("data-btr-userscript", "");
if (window.top !== window && !/^live\.bilibili\.com$/i.test(location.hostname)) return;
const chrome = (() => {
  const PREFIX = "BTR_Userscript.";
  const AREAS = ["sync", "local"];
  const mark = document.documentElement?.getAttribute("data-btr-userscript-storage") || "";
  const listeners = new Set();
  const parse = (text) => {
    try {
      const value = typeof text === "string" ? JSON.parse(text || "{}") : text;
      return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch (_error) {
      return {};
    }
  };
  const diff = (before, after) => {
    const changes = {};
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) changes[key] = { oldValue: before[key], newValue: after[key] };
    }
    return changes;
  };
  const notify = (changes, area) => {
    if (!Object.keys(changes).length) return;
    for (const listener of listeners) {
      try { listener(changes, area); }
      catch (error) { console.error("BTR settings listener", error); }
    }
  };
  const localBackend = {
    load: (area) => {
      try { return Promise.resolve(parse(localStorage.getItem(PREFIX + area))); }
      catch (_error) { return Promise.resolve({}); }
    },
    change: (area, op, value) => {
      let next = {};
      try { next = parse(localStorage.getItem(PREFIX + area)); } catch (_error) {}
      if (op === "set") Object.assign(next, value);
      else for (const key of value) delete next[key];
      try { localStorage.setItem(PREFIX + area, JSON.stringify(next)); }
      catch (error) { return Promise.reject(error); }
      return Promise.resolve(next);
    }
  };
  let requestCount = 0;
  const pending = new Map();
  const managerBackend = {
    request(message) {
      return new Promise((resolve, reject) => {
        const id = String(++requestCount);
        pending.set(id, { resolve, reject });
        document.dispatchEvent(new CustomEvent("btr-userscript-storage-request", { detail: JSON.stringify({ ...message, id }) }));
      });
    },
    load(area) { return this.request({ op: "get", area }); },
    change(area, op, value) { return this.request(op === "set" ? { op, area, items: value } : { op, area, keys: value }); }
  };
  document.addEventListener("btr-userscript-storage-reply", (event) => {
    let reply = null;
    try { reply = JSON.parse(event.detail); } catch (_error) { return; }
    const entry = pending.get(String(reply?.id));
    if (!entry) return;
    pending.delete(String(reply.id));
    if (reply.error) entry.reject(new Error(reply.error));
    else entry.resolve(parse(reply.value));
  });
  const cache = {};
  const loads = {};
  let backend = mark ? managerBackend : localBackend;
  const keepCopy = (area, value) => {
    if (backend !== managerBackend) return;
    try { localStorage.setItem(PREFIX + area, JSON.stringify(value)); } catch (_error) {}
  };
  const load = (area) => {
    loads[area] ||= (backend === managerBackend
      ? Promise.race([backend.load(area), new Promise((_resolve, reject) => setTimeout(() => reject(new Error("no answer")), 3000))])
        .catch(() => { backend = localBackend; return backend.load(area); })
      : backend.load(area)).then((value) => { cache[area] = value; keepCopy(area, value); return value; });
    return loads[area];
  };
  const settle = (area, value, mirror = true) => {
    const before = cache[area] || {};
    cache[area] = value;
    if (mirror) keepCopy(area, value);
    notify(diff(before, value), area);
  };
  const runtime = { lastError: null };
  const finish = (promise, callback) => {
    const done = promise.then((value) => [value, null], (error) => [undefined, error]);
    if (typeof callback !== "function") return done.then(([value, error]) => (error ? Promise.reject(error) : value));
    return done.then(([value, error]) => {
      runtime.lastError = error ? { message: String(error.message || error) } : null;
      try { callback(value); }
      finally { runtime.lastError = null; }
      return value;
    });
  };
  const change = (area, op, value) => load(area).then((stored) => {
    const next = { ...stored };
    if (op === "set") Object.assign(next, value);
    else for (const key of value) delete next[key];
    settle(area, next, false);
    return backend.change(area, op, value).then((result) => settle(area, result));
  });
  const storageArea = (area) => ({
    get(keys, callback) {
      return finish(load(area).then((stored) => {
        if (keys === null || keys === undefined) return { ...stored };
        if (typeof keys === "string") return keys in stored ? { [keys]: stored[keys] } : {};
        if (Array.isArray(keys)) return Object.fromEntries(keys.filter((key) => key in stored).map((key) => [key, stored[key]]));
        return Object.fromEntries(Object.keys(keys).map((key) => [key, key in stored ? stored[key] : keys[key]]));
      }), callback);
    },
    set(items, callback) {
      return finish(change(area, "set", { ...items }), callback);
    },
    remove(keys, callback) {
      return finish(change(area, "remove", [].concat(keys)), callback);
    }
  });
  addEventListener("storage", (event) => {
    if (!event.key?.startsWith(PREFIX)) return;
    const area = event.key.slice(PREFIX.length);
    if (!AREAS.includes(area) || !cache[area]) return;
    if (backend === localBackend) settle(area, parse(event.newValue));
    else if (!mark.split(" ").includes("live")) backend.load(area).then((value) => settle(area, value, false), () => {});
  });
  document.addEventListener("btr-userscript-storage-change", (event) => {
    let message = null;
    try { message = JSON.parse(event.detail); } catch (_error) { return; }
    if (backend === managerBackend && AREAS.includes(message?.area) && cache[message.area]) settle(message.area, parse(message.value));
  });
  if (mark && !mark.split(" ").includes("live")) {
    const refresh = () => {
      if (document.visibilityState !== "visible" || backend !== managerBackend) return;
      for (const area of AREAS) if (cache[area]) backend.load(area).then((value) => settle(area, value), () => {});
    };
    addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
  }
  return Object.freeze({
    runtime,
    storage: Object.freeze({
      sync: storageArea("sync"),
      local: storageArea("local"),
      onChanged: { addListener: (listener) => listeners.add(listener), removeListener: (listener) => listeners.delete(listener) }
    })
  });
})();
(function installRangeCore(root) {
  "use strict";
  const MEDIA_SUFFIX_RE = /\.(?:m4s|mp4|flv)$/i;
  const MEDIA_HOST_RE = /(?:^|\.)(?:bilivideo\.(?:com|cn|net)|akamaized\.net|szbdyd\.com|hdslb\.com|xycdn\.com|mountaintoys\.cn|nexusedgeio\.com|ahdohpiechei\.com)$/i;
  function parseByteRange(value) {
    if (typeof value !== "string") return null;
    const match = /^(\d+)-(\d+)$/.exec(value.trim());
    if (!match) return null;
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return null;
    return { start, end, length: end - start + 1 };
  }
  function parseRangeHeader(value) {
    if (typeof value !== "string") return null;
    const match = /^bytes=(\d+)-(\d+)$/i.exec(value.trim());
    return match ? parseByteRange(`${match[1]}-${match[2]}`) : null;
  }
  function parseContentRange(value) {
    if (typeof value !== "string") return null;
    const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(value.trim());
    if (!match) return null;
    const start = Number(match[1]);
    const end = Number(match[2]);
    const total = match[3] === "*" ? null : Number(match[3]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || end < start) return null;
    if (total !== null && (!Number.isSafeInteger(total) || total <= end)) return null;
    return { start, end, total, length: end - start + 1 };
  }
  function splitRange(start, end, concurrency, minChunkBytes = 128 * 1024) {
    const length = end - start + 1;
    const limit = Math.max(1, Math.min(512, Math.trunc(concurrency) || 1));
    const minimum = Math.max(32 * 1024, Math.trunc(minChunkBytes) || 128 * 1024);
    const count = Math.max(1, Math.min(limit, Math.ceil(length / minimum)));
    const base = Math.floor(length / count);
    const remainder = length % count;
    const pieces = [];
    let cursor = start;
    for (let index = 0; index < count; index += 1) {
      const size = base + (index < remainder ? 1 : 0);
      pieces.push({ index, start: cursor, end: cursor + size - 1, length: size });
      cursor += size;
    }
    return pieces;
  }
  function concatChunks(chunks, expectedLength) {
    const output = new Uint8Array(expectedLength);
    let offset = 0;
    for (const chunk of chunks) {
      const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
      if (offset + bytes.byteLength > expectedLength) throw new RangeError("Sub-range past the target length");
      output.set(bytes, offset);
      offset += bytes.byteLength;
    }
    if (offset !== expectedLength) throw new RangeError(`Sub-range length mismatch: ${offset}/${expectedLength}`);
    return output;
  }
  function createRangeCache(limitBytes) {
    const limit = Math.max(0, Number(limitBytes) || 0);
    const files = new Map();
    let size = 0, clock = 0;
    function drop(key) {
      const file = files.get(key);
      if (!file) return;
      for (const piece of file.pieces) size -= piece.bytes.byteLength;
      files.delete(key);
    }
    function evict() {
      while (size > limit) {
        let oldest = null, owner = null;
        for (const [key, file] of files) {
          for (const piece of file.pieces) if (!oldest || piece.used < oldest.used) { oldest = piece; owner = key; }
        }
        if (!oldest) return;
        const file = files.get(owner);
        file.pieces.splice(file.pieces.indexOf(oldest), 1);
        size -= oldest.bytes.byteLength;
        if (!file.pieces.length) files.delete(owner);
      }
    }
    return {
      get(key, start, end) {
        const file = files.get(key);
        if (!file || !(end >= start) || end >= file.total) return null;
        const output = new Uint8Array(end - start + 1), used = [];
        let at = start;
        for (const piece of file.pieces) {
          if (piece.end < at) continue;
          if (piece.start > at) return null;
          const to = Math.min(piece.end, end);
          output.set(piece.bytes.subarray(at - piece.start, to - piece.start + 1), at - start);
          used.push(piece);
          at = to + 1;
          if (at > end) break;
        }
        if (at <= end) return null;
        clock += 1;
        for (const piece of used) piece.used = clock;
        return { bytes: output, total: file.total };
      },
      put(key, start, bytes, total) {
        const end = start + bytes.byteLength - 1;
        if (!bytes.byteLength || bytes.byteLength > limit || !Number.isSafeInteger(total) || end >= total) return;
        let file = files.get(key);
        if (file && file.total !== total) { drop(key); file = null; }
        if (!file) { file = { total, pieces: [] }; files.set(key, file); }
        clock += 1;
        const gaps = [];
        let at = start;
        for (const piece of file.pieces) {
          if (piece.end < at) continue;
          if (piece.start > end) break;
          if (piece.start > at) gaps.push([at, piece.start - 1]);
          at = Math.max(at, piece.end + 1);
          if (at > end) break;
        }
        if (at <= end) gaps.push([at, end]);
        for (const [from, to] of gaps) {
          file.pieces.push({ start: from, end: to, bytes: bytes.slice(from - start, to - start + 1), used: clock });
          size += to - from + 1;
        }
        file.pieces.sort((a, b) => a.start - b.start);
        evict();
      },
      clear() { files.clear(); size = 0; },
      get size() { return size; }
    };
  }
  function isBilibiliMediaUrl(value) {
    try {
      const url = new URL(value, root.location?.href);
      return url.protocol === "https:" && MEDIA_SUFFIX_RE.test(url.pathname) && MEDIA_HOST_RE.test(url.hostname);
    } catch (_error) {
      return false;
    }
  }
  function normalizeCdnHost(value) {
    const text = String(value || "").trim().toLowerCase();
    if (!text || text.length > 253) return "";
    let host = "";
    try { host = new URL(/^[a-z][a-z\d+.-]*:\/\//.test(text) ? text : `https://${text}`).hostname; }
    catch (_error) { return ""; }
    return /^[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)+$/.test(host) && MEDIA_HOST_RE.test(host) ? host : "";
  }
  function normalizeSettings(input) {
    const source = input && typeof input === "object" ? input : {};
    const allowed = [4, 8, 16, 32, 64, 128];
    const requested = Math.trunc(Number(source.concurrency));
    return {
      enabled: source.enabled !== false,
      theme: ["light", "dark"].includes(source.theme) ? source.theme : "auto",
      liveEnabled: source.liveEnabled === true,
      episodeEnabled: source.episodeEnabled !== false,
      blockInternational: source.blockInternational === true,
      takeover: source.takeover === "compat" ? "compat" : "full",
      mode: ["overseas", "custom"].includes(source.mode) ? source.mode : "mainland",
      customHosts: (Array.isArray(source.customHosts) ? source.customHosts : [])
        .map(normalizeCdnHost)
        .filter((host, index, all) => host && all.indexOf(host) === index)
        .slice(0, 32),
      floatingButton: source.floatingButton !== false,
      floatingButtonLeft: source.floatingButtonLeft != null && Number(source.floatingButtonLeft) >= 0 && Number(source.floatingButtonLeft) <= 1 ? Number(source.floatingButtonLeft) : null,
      floatingButtonTop: source.floatingButtonTop != null && Number(source.floatingButtonTop) >= 0 && Number(source.floatingButtonTop) <= 1 ? Number(source.floatingButtonTop) : null,
      guideDone: source.guideDone === true,
      concurrency: allowed.includes(requested) ? requested : 8,
      autoConcurrency: source.autoConcurrency === true,
      minChunkBytes: 64 * 1024,
      firstByteTimeoutMs: 5500,
      stallTimeoutMs: 4000,
      attemptTimeoutMs: 15000,
      hedgeDelayMs: 900,
      bufferAheadSeconds: [30, 45, 90, 180].includes(Number(source.bufferAheadSeconds)) ? Number(source.bufferAheadSeconds) : 45,
      secondaryBuffer: source.secondaryBuffer === true,
      audioAcceleration: source.audioAcceleration !== false,
      smoothQualitySwitch: source.smoothQualitySwitch !== false,
      autoQualityMax: [32, 64, 80, 116, 120].includes(Number(source.autoQualityMax)) ? Number(source.autoQualityMax) : 0
    };
  }
  function formatSpeed(bps) {
    const value = Math.max(0, Number(bps) || 0);
    if (value >= 1048576) return `${(value / 1048576).toFixed(value >= 10 * 1048576 ? 0 : 1)} MB/s`;
    return `${Math.round(value / 1024)} KB/s`;
  }
  root.__BILI_RANGE_CORE__ = Object.freeze({
    concatChunks,
    createRangeCache,
    formatSpeed,
    isBilibiliMediaUrl,
    normalizeCdnHost,
    normalizeSettings,
    parseByteRange,
    parseContentRange,
    parseRangeHeader,
    splitRange
  });
})(globalThis);
(function installBilibiliSite(root) {
  "use strict";
  const KNOWN = ["zh-hans", "zh-hant", "en", "ja", "th", "vi", "id", "ar", "pt", "es", "tr", "ru", "ms"];
  const TAG = /^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?$/i;
  const COOKIE = "domain=.bilibili.com; path=/; max-age=31536000";
  const REDIRECT_WINDOW_MS = 15000;
  const REDIRECT_KEY = "btr-domestic-site-redirects";
  let names = null;
  try { names = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" }); } catch (_error) {}
  function isLanguage(segment) {
    const value = String(segment || "");
    if (!TAG.test(value)) return false;
    if (KNOWN.includes(value.toLowerCase())) return true;
    try { return Boolean(names?.of(value)); } catch (_error) { return false; }
  }
  function withoutLanguage(pathname) {
    const [, first = "", ...rest] = String(pathname || "/").split("/");
    return isLanguage(first) ? `/${rest.join("/")}` : String(pathname || "/");
  }
  function domesticAddress(href) {
    let url;
    try { url = new URL(String(href)); } catch (_error) { return ""; }
    let path = url.pathname;
    if (url.hostname === "www.bilibili.com") path = withoutLanguage(path);
    else if (url.hostname === "space.bilibili.com") {
      const [, first = "", ...rest] = path.split("/");
      if (KNOWN.includes(first.toLowerCase())) path = `/${rest.join("/")}`;
    } else return "";
    if (path === url.pathname && String(url.searchParams.get("site") || "").toUpperCase() !== "OVERSEAS") return "";
    url.pathname = path;
    url.search = withoutSiteParameters(url.search);
    return url.href;
  }
  function withoutSiteParameters(search) {
    const kept = String(search || "").replace(/^\?/, "").split("&").filter((part) => !/^(site|lang)=/i.test(part));
    return kept.join("&") ? `?${kept.join("&")}` : "";
  }
  function isSiteRedirect(destination, current) {
    let from, to;
    try { from = new URL(String(current)); to = new URL(String(destination)); } catch (_error) { return false; }
    if (from.host !== to.host || domesticAddress(from.href)) return false;
    const twin = domesticAddress(to.href);
    if (!twin) return false;
    const page = (url) => { const parsed = new URL(url); return `${parsed.pathname.replace(/\/+$/, "") || "/"}${withoutSiteParameters(parsed.search)}`; };
    return page(twin) === page(from.href);
  }
  function readCookie(name) {
    const match = new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(document.cookie);
    return match ? match[1] : null;
  }
  function keepDomestic() {
    if (readCookie("user_site") !== "CN") document.cookie = `user_site=CN; ${COOKIE}`;
  }
  function stopKeepingDomestic() {
    if (readCookie("user_site") === "CN") document.cookie = `user_site=; domain=.bilibili.com; path=/; max-age=0`;
  }
  function mayRedirect(now = Date.now()) {
    try {
      const recent = JSON.parse(sessionStorage.getItem(REDIRECT_KEY) || "[]").filter((at) => now - at < REDIRECT_WINDOW_MS);
      if (recent.length >= 2) return false;
      sessionStorage.setItem(REDIRECT_KEY, JSON.stringify([...recent, now]));
      return true;
    } catch (_error) { return false; }
  }
  function avToBv(aid) {
    const text = String(aid ?? "").trim();
    if (!/^\d{1,16}$/.test(text)) return "";
    const number = BigInt(text);
    if (number < 1n || number >= 1n << 51n) return "";
    const table = "FcwAPNKTMug3GV5Lj7EJnHpWsx4tb8haYeviqBz6rkCy12mUSDQX9RdoZf";
    const chars = ["B", "V", "1", "0", "0", "0", "0", "0", "0", "0", "0", "0"];
    let value = ((1n << 51n) | number) ^ 23442827791579n;
    for (let index = chars.length - 1; value > 0n; index -= 1) {
      chars[index] = table[Number(value % 58n)];
      value /= 58n;
    }
    [chars[3], chars[9]] = [chars[9], chars[3]];
    [chars[4], chars[7]] = [chars[7], chars[4]];
    return chars.join("");
  }
  root.__BTR_BILIBILI_SITE__ = Object.freeze({ isLanguage, withoutLanguage, domesticAddress, isSiteRedirect, keepDomestic, stopKeepingDomestic, mayRedirect, avToBv });
})(globalThis);
(function installCdnResolver(root) {
  "use strict";
  const core = root.__BILI_RANGE_CORE__;
  if (!core) return;
  const MAINLAND_HOSTS = Object.freeze([
    "upos-sz-mirrorali.bilivideo.com",
    "upos-sz-mirrorhw.bilivideo.com",
    "upos-sz-mirrorbos.bilivideo.com",
    "upos-sz-mirror08c.bilivideo.com",
    "upos-sz-mirrorbd.bilivideo.com",
    "upos-sz-mirror14b.bilivideo.com",
    "upos-sz-estgoss.bilivideo.com",
    "upos-sz-mirrorcos.bilivideo.com",
    "upos-sz-mirrorcoso1.bilivideo.com"
  ]);
  const OVERSEAS_HOSTS = Object.freeze([
    "upos-sz-mirrorcosov.bilivideo.com",
    "upos-sz-mirroraliov.bilivideo.com",
    "cn-hk-eq-01-01.bilivideo.com",
    "cn-hk-eq-01-03.bilivideo.com"
  ]);
  function isAkamaiUrl(value) {
    try { return new URL(value).hostname.toLowerCase().endsWith(".akamaized.net"); }
    catch (_error) { return false; }
  }
  function isRelayUrl(value) {
    try {
      const url = new URL(value);
      return /(?:^|\.)mcdn\./i.test(url.hostname) || /^\/v1\/resource\//i.test(url.pathname)
        || String(url.searchParams.get("os") || "").toLowerCase() === "mcdn";
    } catch (_error) {
      return false;
    }
  }
  function safeMediaUrl(value) {
    try {
      const url = new URL(String(value));
      return core.isBilibiliMediaUrl(url.href) ? url.href : null;
    } catch (_error) {
      return null;
    }
  }
  function swapOrdinaryHost(rawUrl, targetHost, allowAkamai = false) {
    if (!allowAkamai && isAkamaiUrl(rawUrl)) return null;
    const host = String(targetHost || "").toLowerCase();
    if (core.normalizeCdnHost(host) !== host) return null;
    try {
      const url = new URL(rawUrl);
      url.hostname = host;
      url.port = "";
      return url.href;
    } catch (_error) {
      return null;
    }
  }
  function customServers(mode, customHosts) {
    return mode === "custom" && Array.isArray(customHosts) ? customHosts.map(core.normalizeCdnHost).filter(Boolean) : [];
  }
  function representationUrls(representation, mode, customHosts = []) {
    const primary = representation?.baseUrl || representation?.base_url;
    const backup = representation?.backupUrl || representation?.backup_url || representation?.backup_url_list || [];
    const originals = [primary, ...(Array.isArray(backup) ? backup : [])]
      .map(safeMediaUrl)
      .filter(Boolean)
      .filter((value, index, all) => all.indexOf(value) === index);
    const custom = customServers(mode, customHosts);
    const hosts = custom.length ? custom : mode === "overseas" ? OVERSEAS_HOSTS : MAINLAND_HOSTS;
    const ordinary = originals.filter((url) => !isRelayUrl(url));
    const donor = ordinary.find((url) => !isAkamaiUrl(url));
    const synthetic = (donor
      ? hosts.map((host) => swapOrdinaryHost(donor, host))
      : hosts.flatMap((host) => ordinary.map((url) => swapOrdinaryHost(url, host, true))))
      .map(safeMediaUrl)
      .filter(Boolean);
    const allowedOriginals = custom.length
      ? originals.filter((url) => custom.includes(hostOf(url)))
      : mode === "overseas"
        ? originals.filter((url) => !MAINLAND_HOSTS.includes(hostOf(url)))
        : originals.filter((url) => MAINLAND_HOSTS.includes(hostOf(url)));
    const relays = ordinary.length ? [] : originals;
    return [...allowedOriginals, ...synthetic, ...relays].filter((value, index, all) => all.indexOf(value) === index);
  }
  function hostOf(value) {
    try { return new URL(value).hostname.toLowerCase(); }
    catch (_error) { return ""; }
  }
  function addressOf(value) {
    try {
      const url = new URL(value);
      return url.pathname + url.search;
    } catch (_error) {
      return "";
    }
  }
  function createBanList(options = {}) {
    const limit = Math.max(1, Math.trunc(Number(options.limit)) || 2);
    const emptyReplies = new Map();
    const goodNodes = new Set();
    const goodAddresses = new Set();
    const reported = new Set();
    let banned = new Set();
    function judge(url, error) {
      const strikes = new Map();
      for (const [key, count] of emptyReplies) {
        const [node, address, refused] = key.split("\n");
        const blamed = !refused ? `node:${node}`
          : goodNodes.has(node) ? (goodAddresses.has(address) ? `pair:${node} ${address}` : `address:${address}`)
            : goodAddresses.has(address) ? `node:${node}` : "";
        if (blamed) strikes.set(blamed, (strikes.get(blamed) || 0) + count);
      }
      banned = new Set([...strikes].filter(([, count]) => count >= limit).map(([key]) => key));
      let added = false;
      for (const key of banned) {
        if (reported.has(key)) continue;
        reported.add(key);
        added = true;
        const isNode = key.startsWith("node:");
        try { options.onBan?.(isNode ? key.slice(5) : hostOf(url), strikes.get(key), error, isNode ? "node" : "address"); } catch (_error) {}
      }
      return added;
    }
    return Object.freeze({
      record(url, receivedBytes, error) {
        if (error?.name === "AbortError" || Number(receivedBytes) > 0) return false;
        const node = hostOf(url);
        if (!node) return false;
        const status = Number(error?.status) || 0;
        const key = `${node}\n${addressOf(url)}\n${status >= 400 && status < 500 ? "refused" : ""}`;
        emptyReplies.set(key, (emptyReplies.get(key) || 0) + 1);
        return judge(url, error);
      },
      success(url) {
        const node = hostOf(url);
        const address = addressOf(url);
        if (!node || (goodNodes.has(node) && goodAddresses.has(address))) return;
        goodNodes.add(node);
        goodAddresses.add(address);
        judge(url, null);
      },
      allows: (url) => !banned.has(`node:${hostOf(url)}`) && !banned.has(`address:${addressOf(url)}`) && !banned.has(`pair:${hostOf(url)} ${addressOf(url)}`),
      allowsNode: (url) => !banned.has(`node:${hostOf(url)}`),
      allowsAddress: (url) => !banned.has(`address:${addressOf(url)}`),
      hosts: () => [...banned].filter((key) => key.startsWith("node:")).map((key) => key.slice(5)),
      reset() {
        emptyReplies.clear();
        goodNodes.clear();
        goodAddresses.clear();
        reported.clear();
        banned = new Set();
      }
    });
  }
  const MEASUREMENT_TTL_MS = 90000;
  function createResolver(representation, getMode, bans = null, getCustomHosts = null) {
    const health = new Map();
    const routes = new Map();
    const routeKeys = new Map();
    const routeOf = (url) => {
      let key = routeKeys.get(url);
      if (!key) {
        try {
          const parsed = new URL(url);
          key = `${parsed.host}${parsed.pathname}`;
        } catch (_error) { key = String(url); }
        if (routeKeys.size > 512) routeKeys.clear();
        routeKeys.set(url, key);
      }
      return key;
    };
    const measurement = (url) => routes.get(routeOf(url)) || null;
    const measuredNow = (url, now = Date.now()) => {
      const item = measurement(url);
      return Boolean(item?.lastMeasuredAt) && now - item.lastMeasuredAt < MEASUREMENT_TTL_MS;
    };
    const bySpeed = (a, b) => {
      const am = measurement(a) || {};
      const bm = measurement(b) || {};
      return Number(Boolean(bm.lastSuccessAt)) - Number(Boolean(am.lastSuccessAt)) || (bm.bps || 0) - (am.bps || 0);
    };
    let cursor = 0;
    let mediaRangeCount = 0;
    let rangeCursor = 0;
    function allUrls() {
      return representationUrls(representation, getMode?.(), getCustomHosts?.() || []);
    }
    function unbanned(list) {
      if (!bans) return list;
      const allowed = list.filter(bans.allows);
      return allowed.length ? allowed : list;
    }
    function urls() {
      return unbanned(allUrls());
    }
    function ordered(pieceIndex = 0, exclude = new Set()) {
      const now = Date.now();
      const candidates = urls().filter((url) => !exclude.has(url));
      const available = candidates.filter((url) => (health.get(url)?.blockedUntil || 0) <= now);
      const pool = available.length ? available : candidates;
      if (!pool.length) return [];
      const offset = (cursor + pieceIndex) % pool.length;
      const rotated = pool.slice(offset).concat(pool.slice(0, offset));
      cursor = (cursor + 1) % pool.length;
      return rotated;
    }
    function rangeCandidates() {
      const now = Date.now();
      const pool = urls()
        .filter((url) => (health.get(url)?.blockedUntil || 0) <= now)
        .sort(bySpeed);
      if (!pool.length) return urls();
      const firstRange = mediaRangeCount === 0;
      const width = Math.min(firstRange ? pool.length : 6, pool.length);
      let selected;
      const warmupRanges = getMode?.() === "mainland" ? 1 : 4;
      if (mediaRangeCount < warmupRanges) {
        selected = pool.slice(0, width);
        rangeCursor = width % pool.length;
      } else {
        const measured = pool.filter((url) => measuredNow(url, now));
        const rest = pool.filter((url) => !measuredNow(url, now));
        const places = Math.min(rest.length, Math.max(1, width - measured.length));
        const explore = Array.from({ length: places }, (_item, index) => rest[(rangeCursor + index) % rest.length]);
        rangeCursor = (rangeCursor + places) % Math.max(1, pool.length);
        selected = [...measured.slice(0, width - explore.length), ...explore];
        for (const url of pool) {
          if (selected.length >= Math.min(3, pool.length)) break;
          if (!selected.includes(url)) selected.push(url);
        }
      }
      mediaRangeCount += 1;
      return selected;
    }
    function startupCandidates() {
      const now = Date.now();
      const primary = representation?.baseUrl || representation?.base_url;
      const backup = representation?.backupUrl || representation?.backup_url || representation?.backup_url_list || [];
      const originals = customServers(getMode?.(), getCustomHosts?.()).length ? [] : [primary, ...(Array.isArray(backup) ? backup : [])]
        .map(safeMediaUrl)
        .filter(Boolean);
      const candidates = unbanned([...originals, ...allUrls()]
        .filter((url, index, all) => all.indexOf(url) === index))
        .filter((url) => (health.get(url)?.blockedUntil || 0) <= now);
      return candidates.slice(0, 8);
    }
    function rescueCandidates() {
      const now = Date.now();
      return urls()
        .filter((url) => (health.get(url)?.blockedUntil || 0) <= now)
        .sort(bySpeed);
    }
    function success(url, bps) {
      bans?.success?.(url);
      const old = measurement(url) || {};
      const now = Date.now();
      const measured = bps > 0;
      health.set(url, { failures: 0, blockedUntil: 0, lastSuccessAt: now });
      routes.set(routeOf(url), {
        lastSuccessAt: now,
        lastMeasuredAt: measured ? now : old.lastMeasuredAt || 0,
        bps: !measured ? old.bps || 0 : old.bps ? old.bps * 0.65 + bps * 0.35 : bps
      });
    }
    function sample(url, bps) {
      if (!(bps > 0)) return;
      const old = measurement(url) || {};
      routes.set(routeOf(url), {
        lastSuccessAt: old.lastSuccessAt || 0,
        lastMeasuredAt: Date.now(),
        bps: old.bps ? old.bps * 0.65 + bps * 0.35 : bps
      });
    }
    function failure(url, error, receivedBytes = 0) {
      if (error?.name === "AbortError") return;
      bans?.record(url, receivedBytes, error);
      const old = health.get(url) || {};
      const failures = (old.failures || 0) + 1;
      health.set(url, {
        ...old,
        failures,
        blockedUntil: Date.now() + Math.min(60000, 3000 * (2 ** Math.min(failures, 4)))
      });
    }
    function status() {
      const now = Date.now();
      const all = allUrls();
      const usable = bans?.allowsAddress ? all.filter(bans.allowsAddress) : all;
      return (usable.length ? usable : all).map((url) => {
        const item = health.get(url) || {};
        const nodeBanned = bans && !(bans.allowsNode ? bans.allowsNode(url) : bans.allows(url));
        return {
          host: new URL(url).hostname,
          state: nodeBanned ? "banned" : (item.blockedUntil || 0) > now ? "blocked" : measurement(url)?.lastSuccessAt ? "healthy" : "untested",
          bps: measurement(url)?.bps || 0
        };
      });
    }
    const allows = (url) => !bans || bans.allows(url);
    const speed = (url) => (measuredNow(url) ? measurement(url)?.bps || 0 : 0);
    return Object.freeze({ allows, failure, ordered, rangeCandidates, rescueCandidates, sample, speed, startupCandidates, status, success, urls });
  }
  root.__BILI_CDN_RESOLVER_FACTORY__ = Object.freeze({
    MAINLAND_HOSTS,
    OVERSEAS_HOSTS,
    createBanList,
    createResolver,
    isAkamaiUrl,
    isRelayUrl,
    representationUrls,
    swapOrdinaryHost
  });
})(globalThis);
(function installSidx(root) {
  "use strict";
  function readUint64(view, offset) {
    const value = view.getUint32(offset) * (2 ** 32) + view.getUint32(offset + 4);
    return Number.isSafeInteger(value) ? value : null;
  }
  function readType(bytes, offset) {
    return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
  }
  function parseSidx(buffer, absoluteStart = 0) {
    const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let boxOffset = 0;
    while (boxOffset + 8 <= bytes.byteLength) {
      let boxSize = view.getUint32(boxOffset);
      const type = readType(bytes, boxOffset + 4);
      let headerSize = 8;
      if (boxSize === 1) {
        if (boxOffset + 16 > bytes.byteLength) return null;
        boxSize = readUint64(view, boxOffset + 8);
        headerSize = 16;
      } else if (boxSize === 0) {
        boxSize = bytes.byteLength - boxOffset;
      }
      if (!boxSize || boxSize < headerSize || boxOffset + boxSize > bytes.byteLength) return null;
      if (type === "sidx") {
        let cursor = boxOffset + headerSize;
        if (cursor + 12 > boxOffset + boxSize) return null;
        const version = view.getUint8(cursor);
        cursor += 4;
        cursor += 4;
        const timescale = view.getUint32(cursor);
        cursor += 4;
        if (!timescale) return null;
        let earliestPresentationTime;
        let firstOffset;
        if (version === 0) {
          if (cursor + 8 > boxOffset + boxSize) return null;
          earliestPresentationTime = view.getUint32(cursor);
          firstOffset = view.getUint32(cursor + 4);
          cursor += 8;
        } else if (version === 1) {
          if (cursor + 16 > boxOffset + boxSize) return null;
          earliestPresentationTime = readUint64(view, cursor);
          firstOffset = readUint64(view, cursor + 8);
          cursor += 16;
          if (earliestPresentationTime === null || firstOffset === null) return null;
        } else {
          return null;
        }
        cursor += 2;
        if (cursor + 2 > boxOffset + boxSize) return null;
        const referenceCount = view.getUint16(cursor);
        cursor += 2;
        if (referenceCount < 1 || referenceCount > 10000 || cursor + referenceCount * 12 > boxOffset + boxSize) return null;
        let byteCursor = absoluteStart + boxOffset + boxSize + firstOffset;
        let timeCursor = earliestPresentationTime;
        const segments = [];
        for (let index = 0; index < referenceCount; index += 1) {
          const reference = view.getUint32(cursor);
          const referenceType = reference >>> 31;
          const referencedSize = reference & 0x7fffffff;
          const duration = view.getUint32(cursor + 4);
          cursor += 12;
          if (!referencedSize) return null;
          if (referenceType === 0) {
            segments.push({
              index: segments.length,
              start: byteCursor,
              end: byteCursor + referencedSize - 1,
              length: referencedSize,
              time: timeCursor,
              duration,
              startTime: timeCursor / timescale,
              endTime: (timeCursor + duration) / timescale,
              durationSeconds: duration / timescale
            });
          }
          byteCursor += referencedSize;
          timeCursor += duration;
        }
        if (!segments.length) return null;
        return { earliestPresentationTime, firstOffset, segments, timescale };
      }
      boxOffset += boxSize;
    }
    return null;
  }
  function segmentIndexAt(segments, seconds) {
    if (!Array.isArray(segments) || !segments.length) return -1;
    const target = Math.max(0, Number(seconds) || 0);
    let low = 0;
    let high = segments.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const segment = segments[middle];
      if (target < segment.startTime) high = middle - 1;
      else if (target >= segment.endTime) low = middle + 1;
      else return middle;
    }
    return Math.max(0, Math.min(segments.length - 1, low));
  }
  root.__BILI_SIDX__ = Object.freeze({ parseSidx, segmentIndexAt });
})(globalThis);
(function installIdmDownloader(root) {
  "use strict";
  const core = root.__BILI_RANGE_CORE__;
  if (!core) return;
  const PIECE_ROUNDS = 3;
  const PIECE_RETRY_WINDOW_MS = 25000;
  const roundPause = (round) => Math.min(2000, 500 * (2 ** (round - 1)));
  const RESUME_MIN_BYTES = 32 * 1024;
  const HEDGE_SLACK_MS = 1500;
  const HEDGE_PACE = 0.6;
  const HEDGE_FASTER = 1.5;
  const QUEUE_CRITICAL = 0, QUEUE_STARTUP = 1, QUEUE_ORDINARY = 2;
  const QUEUE_AGING_PER_MS = 20 / 900;
  const SPEED_SAMPLE_MIN_BYTES = 48 * 1024;
  function abortError(reason) {
    if (reason instanceof Error || reason instanceof DOMException) return reason;
    return new DOMException("Player task cancelled", "AbortError");
  }
  class Semaphore {
    constructor(limit) {
      this.limit = limit;
      this.active = 0;
      this.queue = [];
      this.sequence = 0;
    }
    setLimit(limit) {
      this.limit = Math.max(1, Math.min(512, Math.trunc(limit) || 1));
      this.drain();
    }
    drain() {
      try { this.drainQueue(); } finally { this.onChange?.(this.active, this.limit, this.queue.length); }
    }
    drainQueue() {
      while (this.active < this.limit && this.queue.length) {
        const now = performance.now();
        const urgency = entry => {
          const deadlineAt = entry.deadline ? entry.deadline() : entry.deadlineAt;
          if (!Number.isFinite(deadlineAt)) return 0;
          const remaining = deadlineAt - now;
          if (remaining <= 0) return 12;
          if (remaining <= 750) return 9;
          if (remaining <= 2000) return 6;
          return 0;
        };
        const rank = entry => entry.priority + urgency(entry)
          + (entry.ages ? (now - entry.queuedAt) * QUEUE_AGING_PER_MS : 0);
        this.queue.sort((a, b) => a.queueClass - b.queueClass || rank(b) - rank(a)
          || a.sequence - b.sequence);
        const entry = this.queue.shift();
        entry.signal?.removeEventListener("abort", entry.cancel);
        if (entry.signal?.aborted) {
          entry.reject(abortError(entry.signal.reason));
          continue;
        }
        this.active += 1;
        entry.resolve(() => {
          if (entry.released) return;
          entry.released = true;
          this.active = Math.max(0, this.active - 1);
          this.drain();
        });
      }
    }
    acquire(signal, priority = 0, deadlineAt = Infinity, queueClass = QUEUE_CRITICAL, ages = false, deadline = null) {
      if (signal?.aborted) return Promise.reject(abortError(signal.reason));
      return new Promise((resolve, reject) => {
        const entry = {
          reject,
          resolve,
          signal,
          released: false,
          priority: Number(priority) || 0,
          deadlineAt: Number.isFinite(deadlineAt) ? deadlineAt : Infinity,
          deadline,
          queueClass,
          ages,
          queuedAt: performance.now(),
          sequence: this.sequence++
        };
        entry.cancel = () => {
          const index = this.queue.indexOf(entry);
          if (index < 0) return;
          this.queue.splice(index, 1);
          signal.removeEventListener("abort", entry.cancel);
          reject(abortError(signal.reason));
        };
        signal?.addEventListener("abort", entry.cancel, { once: true });
        this.queue.push(entry);
        this.drain();
      });
    }
  }
  const AUTO_LADDER = Object.freeze([8, 12, 16, 24, 32, 48, 64]);
  const AUTO_STARTUP_LEVEL = 2;
  const AUTO_STARTUP_COMFORT_SECONDS = 15;
  const AUTO_STARTUP_MAX_MS = 30000;
  const AUTO_STEP_COOLDOWN_MS = 2500;
  const AUTO_TRIAL_MS = 10000;
  const AUTO_WINDOW_MS = 5000;
  const AUTO_BUCKET_MS = 250;
  const AUTO_REST_MS = 90000;
  const AUTO_PUSHBACK_REST_MS = 180000;
  const AUTO_LOW_BUFFER_SECONDS = 6;
  const AUTO_PRESSURE_MS = 1000;
  const AUTO_ACTIVITY_MS = 1500;
  function createAutoConcurrency({ now = () => performance.now() } = {}) {
    const listeners = new Set();
    const state = {
      level: 0, changedAt: 0, reason: "Starting", steps: 0, trial: null,
      resting: new Map(),
      buckets: [], lastActivityAt: -Infinity,
      saturated: false, saturatedSince: 0, saturatedSpans: [],
      aheadSamples: [], pressureSince: 0,
      startup: null
    };
    const threads = () => AUTO_LADDER[state.level];
    function pruneBuckets(at) {
      while (state.buckets.length && at - state.buckets[0].at > AUTO_WINDOW_MS) state.buckets.shift();
    }
    function throughput(at = now()) {
      pruneBuckets(at);
      if (!state.buckets.length) return 0;
      const bytes = state.buckets.reduce((sum, item) => sum + item.bytes, 0);
      return bytes * 1000 / Math.max(1000, state.buckets.at(-1).at - state.buckets[0].at + AUTO_BUCKET_MS);
    }
    function saturation(at = now()) {
      const from = at - AUTO_WINDOW_MS;
      state.saturatedSpans = state.saturatedSpans.filter((span) => span.to > from);
      let busy = state.saturatedSpans.reduce((sum, span) => sum + Math.max(0, span.to - Math.max(span.from, from)), 0);
      if (state.saturated) busy += Math.max(0, at - Math.max(state.saturatedSince, from));
      return Math.min(1, busy / AUTO_WINDOW_MS);
    }
    function resting(level, at) {
      const rest = state.resting.get(level);
      if (!rest) return null;
      if (rest.until <= at) { state.resting.delete(level); return null; }
      return rest;
    }
    function setLevel(level, reason, trial) {
      const previous = threads();
      const at = now();
      state.level = level;
      state.changedAt = at;
      state.reason = reason;
      state.steps += 1;
      state.trial = trial || null;
      state.pressureSince = 0;
      for (const listener of listeners) {
        try { listener({ threads: threads(), previous, reason }); } catch (_error) {}
      }
    }
    function stepUp(reason, strong) {
      const at = now();
      if (at - state.changedAt < AUTO_STEP_COOLDOWN_MS) return false;
      if (resting(state.level, at)?.hard) return false;
      let next = state.level + 1;
      while (next < AUTO_LADDER.length) {
        const rest = resting(next, at);
        if (!rest) break;
        if (rest.hard || !strong) return false;
        next += 1;
      }
      if (next >= AUTO_LADDER.length) return false;
      setLevel(next, reason, { from: state.level, level: next, at, baseline: throughput(at), stalled: false });
      state.startup = null;
      return true;
    }
    function startupLevel(at) {
      if (resting(state.level, at)?.hard) return state.level;
      let level = state.level;
      while (level < AUTO_STARTUP_LEVEL && !resting(level + 1, at)?.hard) level += 1;
      return level;
    }
    function stepDown(target, restLevel, reason, restMs, hard) {
      state.resting.set(restLevel, { until: now() + restMs, hard });
      if (target >= state.level) return false;
      setLevel(target, reason, null);
      return true;
    }
    function judgeTrial(at) {
      const trial = state.trial;
      if (!trial || at - trial.at < AUTO_TRIAL_MS) return;
      state.trial = null;
      if (trial.stalled || saturation(at) < 0.6 || trial.baseline <= 0) return;
      if (throughput(at) < trial.baseline) {
        stepDown(trial.from, trial.level, `${AUTO_LADDER[trial.level]} threads were not faster than ${AUTO_LADDER[trial.from]} threads`, AUTO_REST_MS, false);
      }
    }
    return Object.freeze({
      ladder: AUTO_LADDER,
      threads,
      subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
      delivered(bytes, at = now()) {
        const last = state.buckets.at(-1);
        if (last && at - last.at < AUTO_BUCKET_MS) last.bytes += bytes;
        else state.buckets.push({ at, bytes });
        pruneBuckets(at);
        judgeTrial(at);
      },
      activity(at = now()) {
        state.lastActivityAt = at;
      },
      demand(active, limit, queued, at = now()) {
        const saturated = active >= limit && queued > 0;
        if (saturated === state.saturated) return;
        if (state.saturated) state.saturatedSpans.push({ from: state.saturatedSince, to: at });
        state.saturated = saturated;
        state.saturatedSince = at;
        saturation(at);
      },
      stall(reason = "Playback stalled") {
        if (state.trial) state.trial.stalled = true;
        return stepUp(reason, true);
      },
      buffer(ahead, playing, at = now()) {
        state.aheadSamples.push({ at, ahead });
        while (state.aheadSamples.length && at - state.aheadSamples[0].at > AUTO_PRESSURE_MS + AUTO_BUCKET_MS) state.aheadSamples.shift();
        const start = state.startup;
        if (start && at >= start.until) state.startup = null;
        else if (start && ahead >= AUTO_STARTUP_COMFORT_SECONDS && at - state.changedAt >= AUTO_STEP_COOLDOWN_MS) {
          if (state.level > start.base) setLevel(state.level - 1, `Start caught up, threads down to ${AUTO_LADDER[state.level - 1]}`, null);
          if (state.level <= start.base) state.startup = null;
        }
        const earlier = state.aheadSamples.find((item) => at - item.at >= AUTO_PRESSURE_MS);
        const downloading = at - state.lastActivityAt < AUTO_ACTIVITY_MS;
        const pressed = playing && downloading && ahead < AUTO_LOW_BUFFER_SECONDS && earlier && ahead <= earlier.ahead + 0.05;
        if (!pressed) { state.pressureSince = 0; return false; }
        if (!state.pressureSince) { state.pressureSince = at; return false; }
        if (at - state.pressureSince < AUTO_PRESSURE_MS) return false;
        state.pressureSince = 0;
        return stepUp("Buffer not keeping up with playback", false);
      },
      slow() {
        return saturation() >= 0.6 ? stepUp("Connections queued too long", false) : false;
      },
      pushback(status) {
        return stepDown(Math.max(0, state.level - 1), state.level, `Server returned HTTP ${status}`, AUTO_PUSHBACK_REST_MS, true);
      },
      newSession() {
        const at = now();
        state.aheadSamples.length = 0;
        state.pressureSince = 0;
        state.trial = null;
        state.buckets.length = 0;
        state.saturatedSpans.length = 0;
        if (state.saturated) state.saturatedSince = at;
        const base = state.startup ? state.startup.base : state.level;
        const target = startupLevel(at);
        if (target > state.level) setLevel(target, `Starting with ${AUTO_LADDER[target]} Threads`, null);
        state.startup = state.level > base ? { base, until: at + AUTO_STARTUP_MAX_MS } : null;
      },
      status() {
        const at = now();
        return {
          threads: threads(), level: state.level, reason: state.reason, steps: state.steps, changedAt: state.changedAt,
          throughputBps: Math.round(throughput(at)), saturation: Math.round(saturation(at) * 100) / 100,
          buckets: state.buckets.length, activityAgeMs: Math.round(at - state.lastActivityAt),
          resting: [...state.resting.entries()].filter(([, rest]) => rest.until > at).map(([level, rest]) => ({ threads: AUTO_LADDER[level], hard: rest.hard, forMs: Math.round(rest.until - at) })),
          trial: state.trial ? { from: AUTO_LADDER[state.trial.from], level: AUTO_LADDER[state.trial.level], ageMs: Math.round(at - state.trial.at), baselineBps: Math.round(state.trial.baseline), stalled: state.trial.stalled } : null,
          startup: state.startup ? { base: AUTO_LADDER[state.startup.base], forMs: Math.round(state.startup.until - at) } : null
        };
      },
      reset() {
        state.level = 0; state.changedAt = 0; state.reason = "Starting"; state.steps = 0; state.trial = null;
        state.resting.clear(); state.buckets.length = 0; state.lastActivityAt = -Infinity;
        state.saturated = false; state.saturatedSince = 0; state.saturatedSpans.length = 0;
        state.aheadSamples.length = 0; state.pressureSince = 0; state.startup = null;
      }
    });
  }
  const autoConcurrency = createAutoConcurrency();
  const autoFollowers = new Set();
  autoConcurrency.subscribe(() => {
    for (const ref of autoFollowers) {
      const follow = ref.deref();
      if (follow) follow(); else autoFollowers.delete(ref);
    }
  });
  function createDownloader(options) {
    const nativeFetch = options.nativeFetch || root.fetch.bind(root);
    const getSettings = options.getSettings;
    const onTransfer = typeof options.onTransfer === "function" ? options.onTransfer : () => null;
    let rawSettings = null;
    let normalizedSettings = null;
    let autoView = null;
    function config() {
      const raw = getSettings();
      if (raw !== rawSettings || !normalizedSettings) {
        rawSettings = raw;
        normalizedSettings = core.normalizeSettings(raw);
        autoView = null;
      }
      if (!normalizedSettings.autoConcurrency) return normalizedSettings;
      const threads = autoConcurrency.threads();
      if (!autoView || autoView.concurrency !== threads) autoView = { ...normalizedSettings, concurrency: threads };
      return autoView;
    }
    const semaphore = new Semaphore(config().concurrency);
    const applySettings = () => semaphore.setLimit(config().concurrency);
    autoFollowers.add(new WeakRef(applySettings));
    semaphore.onChange = (active, limit, queued) => { if (config().autoConcurrency) autoConcurrency.demand(active, limit, queued); };
    const meter = { connectionBps: 0, pieceMs: 0 };
    function recordMeter(bytes, elapsedMs) {
      if (bytes < SPEED_SAMPLE_MIN_BYTES || elapsedMs <= 0) return;
      const bps = bytes * 1000 / elapsedMs;
      meter.connectionBps = meter.connectionBps ? meter.connectionBps * 0.7 + bps * 0.3 : bps;
      meter.pieceMs = meter.pieceMs ? meter.pieceMs * 0.7 + elapsedMs * 0.3 : elapsedMs;
    }
    function adaptiveMinChunk(settings, rangeLength, pieceLimit, hostCount = 4) {
      if (!meter.connectionBps) return settings.minChunkBytes;
      const target = Math.floor(meter.connectionBps * 0.6 / (64 * 1024)) * 64 * 1024;
      const spread = Math.ceil(rangeLength / Math.max(1, Math.min(Math.max(4, hostCount), pieceLimit)));
      return Math.max(settings.minChunkBytes, Math.min(1024 * 1024, target, spread));
    }
    function hedgeDelayMs(settings) {
      return meter.pieceMs
        ? Math.max(250, Math.min(settings.hedgeDelayMs, Math.round(meter.pieceMs * 1.5)))
        : settings.hedgeDelayMs;
    }
    function hedgeDue(first, delayMs, deadlineAt, copyBps, rescue) {
      const now = performance.now(), ran = now - first.startedAt;
      const got = first.recorder.bytes;
      if (got !== first.seenBytes) {
        first.seenBytes = got;
        first.seenAt = now;
      }
      if (ran < delayMs) return false;
      if (!got || now - first.seenAt >= delayMs) return true;
      const rate = got * 1000 / ran;
      if (now + Math.max(0, first.length - got) * 1000 / rate <= deadlineAt - HEDGE_SLACK_MS) return false;
      if (copyBps > rate * HEDGE_FASTER) return true;
      if (!(meter.connectionBps > 0) || rate < meter.connectionBps * HEDGE_PACE) return true;
      if (!(copyBps > 0)) return true;
      return now + Math.max(0, first.length - got) * 1000 / rate > deadlineAt
        && Boolean(rescue?.claimStale?.());
    }
    function deadlineOf(options) {
      const read = (value, relative) => {
        const ms = Number(value);
        if (value == null || !Number.isFinite(ms)) return Infinity;
        return relative ? performance.now() + Math.max(0, ms) : ms;
      };
      const live = (value, relative) => () => {
        try { return read(value(), relative); } catch (_error) { return Infinity; }
      };
      if (typeof options.deadlineAt === "function") return live(options.deadlineAt, false);
      if (options.deadlineAt != null && Number.isFinite(Number(options.deadlineAt))) {
        const fixed = Number(options.deadlineAt);
        return () => fixed;
      }
      if (typeof options.deadlineMs === "function") return live(options.deadlineMs, true);
      const fixed = read(options.deadlineMs, true);
      return () => fixed;
    }
    function createEarlyHedge(limit) {
      return {
        progressRemaining: Math.max(0, limit),
        claimProgress() {
          if (this.progressRemaining <= 0) return false;
          this.progressRemaining -= 1;
          return true;
        },
        staleRemaining: Math.max(1, limit),
        claimStale() {
          if (this.staleRemaining <= 0) return false;
          this.staleRemaining -= 1;
          return true;
        }
      };
    }
    async function readBody(response, controller, transferId, settings, received, report = onTransfer) {
      if (!response.body?.getReader) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        received.bytes += bytes.byteLength;
        received.chunks?.push(bytes);
        if (settings.autoConcurrency) autoConcurrency.activity();
        report({ phase: "progress", id: transferId, bytes: bytes.byteLength });
        return bytes;
      }
      const reader = response.body.getReader();
      const cancelReader = () => { reader.cancel(controller.signal.reason).catch(() => {}); };
      controller.signal.addEventListener("abort", cancelReader, { once: true });
      if (controller.signal.aborted) cancelReader();
      const chunks = [];
      let total = 0;
      let stallTimer = null;
      const armStall = () => {
        clearTimeout(stallTimer);
        stallTimer = setTimeout(() => controller.abort(new DOMException("CDN piece stalled", "TimeoutError")), settings.stallTimeoutMs);
      };
      armStall();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (controller.signal.aborted) throw abortError(controller.signal.reason);
          if (done) break;
          armStall();
          const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
          chunks.push(chunk);
          total += chunk.byteLength;
          received.bytes += chunk.byteLength;
          received.chunks?.push(chunk);
          if (settings.autoConcurrency) autoConcurrency.activity();
          report({ phase: "progress", id: transferId, bytes: chunk.byteLength });
        }
      } finally {
        clearTimeout(stallTimer);
        controller.signal.removeEventListener("abort", cancelReader);
        reader.releaseLock?.();
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return bytes;
    }
    async function attempt(piece, url, signal, kind, resolver, priority = 0, begin = null,
      deadline = null, observeProgress = null, queueClass = QUEUE_CRITICAL) {
      const settings = config();
      const deadlineAt = deadline ? deadline() : Infinity;
      const release = await semaphore.acquire(signal, priority, deadlineAt, queueClass,
        queueClass === QUEUE_ORDINARY && Number.isFinite(deadlineAt), deadline);
      let received = { bytes: 0, chunks: [] };
      if (begin) {
        try {
          const plan = begin();
          piece = plan.part;
          received = plan.recorder;
        } catch (error) {
          release();
          throw error;
        }
      }
      const controller = new AbortController();
      const cancel = () => controller.abort(abortError(signal?.reason));
      if (signal?.aborted) cancel();
      else signal?.addEventListener("abort", cancel, { once: true });
      const firstByteTimer = setTimeout(() => controller.abort(new DOMException("CDN first byte timed out", "TimeoutError")), settings.firstByteTimeoutMs);
      const totalTimer = setTimeout(() => controller.abort(new DOMException("CDN piece took too long", "TimeoutError")), settings.attemptTimeoutMs);
      const startedAt = performance.now();
      const report = event => {
        const elapsedMs = Math.max(1, performance.now() - startedAt);
        const bps = received.bytes * 1000 / elapsedMs;
        const remaining = Math.max(0, piece.length - received.bytes);
        const payload = { ...event, receivedBytes: received.bytes, totalBytes: piece.length,
          bps, etaMs: bps > 0 ? Math.round(remaining * 1000 / bps) : null };
        observeProgress?.({ ...payload, elapsedMs });
        return onTransfer(payload);
      };
      const transferId = report({ phase: "start", kind, totalBytes: piece.length, url,
        deadlineAt: Number.isFinite(deadlineAt) ? deadlineAt : null });
      try {
        const response = await nativeFetch(url, {
          method: "GET",
          headers: { Range: `bytes=${piece.start}-${piece.end}` },
          credentials: "omit",
          cache: "no-store",
          mode: "cors",
          referrer: root.location?.href,
          referrerPolicy: "strict-origin-when-cross-origin",
          priority: priority >= 100 ? "high" : "auto",
          signal: controller.signal
        });
        clearTimeout(firstByteTimer);
        const contentRange = core.parseContentRange(response.headers.get("content-range"));
        if (response.status !== 206 || !contentRange || contentRange.start !== piece.start || contentRange.end !== piece.end) {
          throw Object.assign(new Error(`Range check failed: HTTP ${response.status}`), { status: response.status });
        }
        const bytes = await readBody(response, controller, transferId, settings, received, report);
        if (bytes.byteLength !== piece.length) throw new Error(`Piece length mismatch: ${bytes.byteLength}/${piece.length}`);
        const elapsedMs = Math.max(1, performance.now() - startedAt);
        recordMeter(bytes.byteLength, elapsedMs);
        resolver.success(url, bytes.byteLength >= SPEED_SAMPLE_MIN_BYTES ? bytes.byteLength * 1000 / elapsedMs : 0);
        report({ phase: "done", id: transferId });
        return { bytes, total: contentRange.total, url };
      } catch (error) {
        const canceled = error?.name === "AbortError";
        if (canceled && received.bytes >= SPEED_SAMPLE_MIN_BYTES && typeof resolver.sample === "function") {
          resolver.sample(url, received.bytes * 1000 / Math.max(1, performance.now() - startedAt));
        }
        resolver.failure(url, error, received.bytes);
        if (settings.autoConcurrency) {
          if (error?.status === 412 || error?.status === 429) autoConcurrency.pushback(error.status);
          else if (!canceled && error?.name === "TimeoutError" && received.bytes === 0) autoConcurrency.slow();
        }
        report({ phase: canceled ? "cancel" : "error", id: transferId, error });
        throw error;
      } finally {
        clearTimeout(firstByteTimer);
        clearTimeout(totalTimer);
        controller.abort();
        signal?.removeEventListener("abort", cancel);
        release();
      }
    }
    function pause(delayMs, signal) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(done, delayMs);
        function done() {
          signal?.removeEventListener("abort", canceled);
          resolve();
        }
        function canceled() {
          clearTimeout(timer);
          reject(abortError(signal.reason));
        }
        if (signal?.aborted) canceled();
        else signal?.addEventListener("abort", canceled, { once: true });
      });
    }
    function pieceCandidates(piece, resolver, preferredUrls, round) {
      const preferred = Array.isArray(preferredUrls) ? preferredUrls : [];
      const preferredOffset = preferred.length ? round % preferred.length : 0;
      const rotatedPreferred = preferred.slice(preferredOffset).concat(preferred.slice(0, preferredOffset));
      const rescue = (typeof resolver.rescueCandidates === "function" ? resolver.rescueCandidates() : resolver.ordered(piece.index))
        .filter((url) => !rotatedPreferred.includes(url));
      if (typeof resolver.speed === "function") {
        const rest = [...rotatedPreferred.slice(1), ...rescue]
          .sort((left, right) => resolver.speed(right) - resolver.speed(left));
        const candidates = rotatedPreferred.length ? [rotatedPreferred[0], ...rest] : rest;
        for (const url of resolver.ordered(piece.index)) {
          if (!candidates.includes(url)) candidates.push(url);
        }
        return candidates;
      }
      const candidates = [];
      const width = Math.max(rotatedPreferred.length, rescue.length);
      for (let index = 0; index < width; index += 1) {
        if (rotatedPreferred[index]) candidates.push(rotatedPreferred[index]);
        if (rescue[index]) candidates.push(rescue[index]);
      }
      for (const url of resolver.ordered(piece.index)) {
        if (!candidates.includes(url)) candidates.push(url);
      }
      return candidates;
    }
    async function downloadPiece(piece, resolver, signal, kind, preferredUrls, startupMode = false, priority = 0,
      deadline = null, earlyHedge = null) {
      const hasDeadline = Boolean(deadline) && Number.isFinite(deadline());
      const deadlineNow = () => (deadline ? deadline() : Infinity);
      const settings = config();
      const allowed = (url) => typeof resolver.allows !== "function" || resolver.allows(url);
      const startup = startupMode === true || startupMode === "probe";
      const probe = startupMode === "probe";
      const startedAt = performance.now();
      let lastError = null;
      let prefix = null;
      const keepProgress = (base, recorder) => {
        const bytes = (base?.bytes || 0) + recorder.bytes;
        if (bytes > (prefix?.bytes || 0) && bytes < piece.length) {
          prefix = { bytes, chunks: base ? [...base.chunks, ...recorder.chunks] : recorder.chunks.slice() };
        }
      };
      const liveProgress = (context) => {
        if (!context) return null;
        const chunks = context.recorder.chunks.slice();
        let bytes = context.base?.bytes || 0;
        for (const chunk of chunks) bytes += chunk.byteLength;
        return { bytes, chunks: context.base ? [...context.base.chunks, ...chunks] : chunks };
      };
      for (let round = 0; round < PIECE_ROUNDS; round += 1) {
        if (round) {
          if (performance.now() - startedAt > PIECE_RETRY_WINDOW_MS) break;
          await pause(roundPause(round), signal);
        }
        const candidates = pieceCandidates(piece, resolver, preferredUrls, round);
        const limit = Math.min(8, candidates.length);
        const batchWidth = probe ? limit : 2;
        const tried = new Set();
        while (tried.size < limit) {
          if (signal?.aborted) throw abortError(signal.reason);
          const untried = candidates.filter((url) => !tried.has(url));
          const open = untried.filter(allowed);
          const pair = (open.length ? open : untried).slice(0, batchWidth);
          if (!pair.length) break;
          pair.forEach((url) => tried.add(url));
          const controllers = pair.map(() => new AbortController());
          const cancelAll = () => controllers.forEach((controller) => controller.abort(abortError(signal?.reason)));
          if (signal?.aborted) cancelAll();
          else signal?.addEventListener("abort", cancelAll, { once: true });
          let firstFailed = () => {};
          const firstFailure = new Promise((resolve) => { firstFailed = resolve; });
          let firstStartedAt = 0, deadlineDeficitSamples = 0, firstBecameStraggler = () => {};
          const firstStraggler = new Promise((resolve) => { firstBecameStraggler = resolve; });
          const observeFirst = event => {
            if (!hasDeadline || event.phase !== "progress" || !Number.isFinite(event.etaMs)) return;
            const deadlineAt = deadlineNow();
            const missesDeadline = Number.isFinite(deadlineAt)
              && event.etaMs >= Math.max(0, deadlineAt - performance.now());
            const slowerThanPeers = meter.connectionBps > 0 && event.bps < meter.connectionBps * 0.5
              && event.etaMs >= 500;
            const remainingToDeadline = deadlineAt - performance.now();
            deadlineDeficitSamples = Number.isFinite(deadlineAt)
              && event.etaMs - remainingToDeadline >= 250
              ? deadlineDeficitSamples + 1
              : 0;
            if (Number.isFinite(deadlineAt)
              && ((missesDeadline && slowerThanPeers) || deadlineDeficitSamples >= 2)) {
              firstBecameStraggler();
            }
          };
          const contexts = [];
          const attempts = pair.map((url, pairIndex) => (async () => {
            if (pairIndex) await new Promise((resolve, reject) => {
              let timer = null, settled = false, earlyClaimed = false;
              const finish = (operation) => {
                if (settled) return;
                settled = true;
                if (timer) clearTimeout(timer);
                controllers[pairIndex].signal.removeEventListener("abort", canceled);
                operation();
              };
              const measured = hedgeDelayMs(settings);
              const delay = probe ? 0 : startup
                ? Math.min(hasDeadline ? 200 : 250, measured)
                : measured;
              const copyBps = () => (typeof resolver.speed === "function" ? resolver.speed(url) || 0 : 0);
              const check = () => {
                if (settled) return;
                if (contexts[0] && hedgeDue(contexts[0], delay, deadlineNow(), copyBps(), earlyHedge)) return finish(resolve);
                timer = setTimeout(check, 50);
              };
              if (hasDeadline && !probe) timer = setTimeout(check, 0);
              else timer = setTimeout(() => finish(resolve), delay);
              firstStraggler.then(() => {
                if (settled || probe || earlyClaimed || !earlyHedge?.claimProgress?.()) return;
                earlyClaimed = true;
                if (timer) clearTimeout(timer);
                const grace = Math.max(0, 250 - (performance.now() - firstStartedAt));
                timer = setTimeout(() => finish(resolve), grace);
              });
              firstFailure.then(() => finish(resolve));
              const canceled = () => {
                finish(() => reject(abortError(controllers[pairIndex].signal.reason)));
              };
              if (controllers[pairIndex].signal.aborted) canceled();
              else controllers[pairIndex].signal.addEventListener("abort", canceled, { once: true });
            });
            let base = null;
            const recorder = { bytes: 0, chunks: [] };
            const begin = () => {
              if (!pairIndex) firstStartedAt = performance.now();
              base = prefix && prefix.bytes >= RESUME_MIN_BYTES ? prefix : null;
              if (pairIndex) {
                const live = liveProgress(contexts[0]);
                if (live && live.bytes >= RESUME_MIN_BYTES && live.bytes > (base?.bytes || 0)) base = live;
              }
              if (base && base.bytes >= piece.length) base = null;
              const startedAt = performance.now();
              contexts[pairIndex] = { base, recorder, startedAt, seenBytes: 0, seenAt: startedAt, length: piece.length - (base?.bytes || 0) };
              return {
                recorder,
                part: base
                  ? { index: piece.index, start: piece.start + base.bytes, end: piece.end, length: piece.length - base.bytes }
                  : piece
              };
            };
            try {
              const result = await attempt(piece, url, controllers[pairIndex].signal, kind, resolver,
                priority + (pairIndex ? 20 : 0), begin, deadline, pairIndex ? null : observeFirst,
                probe ? QUEUE_CRITICAL : startup ? QUEUE_STARTUP : QUEUE_ORDINARY);
              return base
                ? { bytes: core.concatChunks([...base.chunks, result.bytes], piece.length), total: result.total, url: result.url }
                : result;
            } catch (error) {
              keepProgress(base, recorder);
              if (!pairIndex) firstFailed();
              throw error;
            }
          })());
          try {
            const winner = await Promise.any(attempts);
            controllers.forEach((controller) => {
              if (!controller.signal.aborted) controller.abort(new DOMException("Hedged request cancelled", "AbortError"));
            });
            if (settings.autoConcurrency) autoConcurrency.delivered(piece.length);
            return winner;
          } catch (aggregate) {
            lastError = aggregate?.errors?.at?.(-1) || aggregate;
            if (signal?.aborted) throw abortError(signal.reason);
          } finally {
            signal?.removeEventListener("abort", cancelAll);
          }
        }
      }
      throw lastError || new Error("No usable CDN");
    }
    async function delayedAttempt(piece, url, delayMs, signal, kind, resolver, controller, priority = 0) {
      if (delayMs > 0) {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, delayMs);
          const canceled = () => {
            clearTimeout(timer);
            reject(abortError(controller.signal.reason));
          };
          if (controller.signal.aborted) canceled();
          else controller.signal.addEventListener("abort", canceled, { once: true });
        });
      }
      if (signal?.aborted) throw abortError(signal.reason);
      return attempt(piece, url, controller.signal, kind, resolver, priority);
    }
    async function startupAttempt(piece, candidates, resolver, options) {
      const controllers = candidates.map(() => new AbortController());
      const cancelAll = () => controllers.forEach((controller) => {
        if (!controller.signal.aborted) controller.abort(abortError(options.signal?.reason));
      });
      if (options.signal?.aborted) cancelAll();
      else options.signal?.addEventListener("abort", cancelAll, { once: true });
      try {
        let winner;
        try {
          winner = await Promise.any(candidates.map((url, index) => delayedAttempt(
            piece,
            url,
            index === 0 ? 0 : index === 1 ? 120 : 300,
            options.signal,
            options.kind || "meta",
            resolver,
            controllers[index],
            220
          )));
        } catch (aggregate) {
          if (options.signal?.aborted) throw abortError(options.signal.reason);
          throw aggregate?.errors?.at?.(-1) || aggregate;
        }
        controllers.forEach((controller) => {
          if (!controller.signal.aborted) controller.abort(new DOMException("Hedged request cancelled", "AbortError"));
        });
        return winner;
      } finally {
        options.signal?.removeEventListener("abort", cancelAll);
      }
    }
    let assignTurn = 0;
    const trialStates = new WeakMap();
    function assignPrimaries(urls, resolver, count) {
      if (!urls.length || count <= 0) return [];
      if (urls.length === 1) return new Array(count).fill(urls[0]);
      const turn = assignTurn;
      assignTurn = (assignTurn + 1) % 4096;
      const measure = typeof resolver.speed === "function" ? (url) => Math.max(0, Number(resolver.speed(url)) || 0) : () => 0;
      let known = urls.map(measure);
      const positive = known.filter((value) => value > 0);
      if (!positive.length) return Array.from({ length: count }, (_ignored, index) => urls[(index + turn) % urls.length]);
      const top = Math.max(...known);
      const eligible = urls.filter((_url, index) => !known[index] || known[index] >= top / 12);
      if (eligible.length && eligible.length < urls.length) {
        urls = eligible;
        known = urls.map(measure);
      }
      const unknown = urls.filter((_url, index) => !known[index]);
      let trials = Math.min(unknown.length * 2, Math.floor(count / 4));
      let trialState = trialStates.get(resolver);
      if (!trialState) trialStates.set(resolver, trialState = { waited: 0, cursor: 0 });
      if (!trials && unknown.length && count >= 2) {
        trialState.waited += 1;
        if (trialState.waited >= 4) trials = 1;
      }
      if (trials) trialState.waited = 0;
      if (unknown.length) {
        urls = urls.filter((_url, index) => known[index]);
        known = urls.map(measure);
        count -= trials;
      }
      const weights = known.map((value) => Math.max(value, top * 0.05));
      const total = weights.reduce((sum, value) => sum + value, 0);
      const primaries = [];
      const credit = weights.map(() => 0);
      const order = urls.map((_url, index) => (index + turn) % urls.length);
      for (let index = 0; index < count; index += 1) {
        let best = order[0];
        for (const urlIndex of order) {
          credit[urlIndex] += weights[urlIndex];
          if (credit[urlIndex] > credit[best]) best = urlIndex;
        }
        credit[best] -= total;
        primaries.push(urls[best]);
      }
      for (let index = 0; index < trials; index += 1) primaries.push(unknown[(index + trialState.cursor) % unknown.length]);
      trialState.cursor = (trialState.cursor + trials) % 4096;
      return primaries;
    }
    function preferredFor(primary, urls) {
      return primary ? [primary, ...urls.filter((url) => url !== primary)] : urls;
    }
    function orderedDelivery(pieces, onOrderedChunk) {
      const ordered = new Array(pieces.length);
      let next = 0;
      let operation = Promise.resolve();
      return {
        add(index, result) {
          ordered[index] = result;
          operation = operation.then(async () => {
            while (ordered[next]) {
              const item = ordered[next];
              ordered[next] = null;
              await onOrderedChunk(item.bytes, pieces[next], item.total);
              next += 1;
            }
          });
          return operation;
        },
        done: () => operation
      };
    }
    async function downloadStartupRange(range, resolver, options) {
      semaphore.setLimit(config().concurrency);
      const piece = { index: 0, start: range.start, end: range.end, length: range.length };
      const startedAt = performance.now();
      let lastError = null;
      for (let round = 0; round < PIECE_ROUNDS; round += 1) {
        if (round) {
          if (performance.now() - startedAt > PIECE_RETRY_WINDOW_MS) break;
          await pause(roundPause(round), options.signal);
        }
        let candidates = (typeof resolver.startupCandidates === "function" ? resolver.startupCandidates() : resolver.urls())
          .filter((url, index, all) => all.indexOf(url) === index)
          .slice(0, 3);
        if (!candidates.length && round) candidates = resolver.ordered(round).slice(0, 3);
        if (!candidates.length) break;
        try {
          const winner = await startupAttempt(piece, candidates, resolver, options);
          return {
            bytes: winner.bytes,
            pieceCount: 1,
            total: winner.total || null,
            hosts: [new URL(winner.url).hostname]
          };
        } catch (error) {
          if (options.signal?.aborted) throw abortError(options.signal.reason);
          lastError = error;
        }
      }
      throw lastError || new Error("No usable CDN");
    }
    async function downloadStartupMediaRange(range, resolver, options, settings) {
      const effectiveConcurrency = settings.concurrency;
      semaphore.setLimit(effectiveConcurrency);
      const candidateUrls = (typeof resolver.rangeCandidates === "function" ? resolver.rangeCandidates() : resolver.urls())
        .filter((url, index, all) => all.indexOf(url) === index);
      const headLength = Math.min(range.length, Math.max(64 * 1024, settings.minChunkBytes));
      const head = {
        index: 0,
        start: range.start,
        end: range.start + headLength - 1,
        length: headLength
      };
      const headResult = await downloadPiece(
        head,
        resolver,
        options.signal,
        options.kind || "media",
        candidateUrls,
        "probe",
        220,
        options.deadline
      );
      await options.onOrderedChunk(headResult.bytes, head, headResult.total);
      if (head.end >= range.end) {
        options.onStartupScheduled?.();
        return {
          bytes: null,
          byteLength: range.length,
          pieceCount: 1,
          streamed: true,
          total: headResult.total || null,
          hosts: [new URL(headResult.url).hostname]
        };
      }
      const rescueReserve = Math.max(1, Math.min(16, Math.ceil(effectiveConcurrency / 8)));
      const mediaBudget = Math.max(1, effectiveConcurrency - rescueReserve);
      const audioBudget = Math.max(1, Math.min(mediaBudget, Math.ceil(effectiveConcurrency / 8)));
      const pieceBudget = options.kind === "audio"
        ? audioBudget
        : Math.max(1, mediaBudget - audioBudget);
      const pieces = core.splitRange(
        head.end + 1,
        range.end,
        pieceBudget,
        adaptiveMinChunk(settings, range.end - head.end, pieceBudget, candidateUrls.length)
      ).map((piece, index) => ({ ...piece, index: index + 1 }));
      const delivery = orderedDelivery(pieces, options.onOrderedChunk);
      const measured = typeof resolver.speed === "function" ? (url) => resolver.speed(url) > 0 : () => false;
      const provenUrls = candidateUrls.filter((url) => url === headResult.url || measured(url));
      const primaries = assignPrimaries(provenUrls.length ? provenUrls : [headResult.url], resolver, pieces.length);
      const earlyHedge = createEarlyHedge(rescueReserve);
      const pendingPieces = pieces.map(async (piece, orderedIndex) => {
        const result = await downloadPiece(
          piece,
          resolver,
          options.signal,
          options.kind || "media",
          preferredFor(primaries[orderedIndex], [headResult.url, ...candidateUrls.filter((url) => url !== headResult.url)]),
          true,
          120 - Math.min(30, piece.index),
          options.deadline,
          earlyHedge
        );
        await delivery.add(orderedIndex, result);
        return result;
      });
      options.onStartupScheduled?.();
      const results = await Promise.all(pendingPieces);
      await delivery.done();
      const totals = [headResult, ...results].map((item) => item.total).filter(Number.isSafeInteger);
      if (totals.length && totals.some((value) => value !== totals[0])) throw new Error("CDNs disagree on the file size");
      return {
        bytes: null,
        byteLength: range.length,
        pieceCount: pieces.length + 1,
        streamed: true,
        total: totals[0] || null,
        hosts: [...new Set([headResult, ...results].map((item) => new URL(item.url).hostname))]
      };
    }
    async function downloadRange(range, resolver, options = {}) {
      const settings = config();
      if (options.kind === "meta") return downloadStartupRange(range, resolver, options);
      const deadline = deadlineOf(options);
      const parallel = options.parallel !== false;
      if (options.startup === true && parallel && typeof options.onOrderedChunk === "function") {
        return downloadStartupMediaRange(range, resolver, { ...options, deadline }, settings);
      }
      const preferredUrls = parallel && typeof resolver.rangeCandidates === "function"
        ? resolver.rangeCandidates()
        : resolver.urls();
      const globalConcurrency = parallel ? settings.concurrency : 1;
      const requestedConcurrency = Number.isFinite(Number(options.maxConcurrency))
        ? Math.max(1, Math.trunc(Number(options.maxConcurrency)))
        : globalConcurrency;
      const effectiveConcurrency = parallel ? Math.min(globalConcurrency, requestedConcurrency) : 1;
      semaphore.setLimit(globalConcurrency);
      const basePriority = Number.isFinite(Number(options.priority)) ? Number(options.priority) : 50;
      const rescueReserve = parallel && effectiveConcurrency >= 8
        ? Math.min(8, Math.max(1, Math.ceil(effectiveConcurrency / 8)))
        : 0;
      const pieceConcurrency = options.startup === true
        ? Math.max(1, Math.min(22, effectiveConcurrency))
        : Math.max(1, effectiveConcurrency - rescueReserve);
      const pieces = core.splitRange(
        range.start,
        range.end,
        pieceConcurrency,
        parallel ? adaptiveMinChunk(settings, range.length, pieceConcurrency, preferredUrls.length) : Number.MAX_SAFE_INTEGER
      );
      const primaries = parallel ? assignPrimaries(preferredUrls, resolver, pieces.length) : [];
      const earlyHedge = createEarlyHedge(rescueReserve);
      const progressive = typeof options.onOrderedChunk === "function";
      const delivery = orderedDelivery(pieces, options.onOrderedChunk);
      const results = await Promise.all(pieces.map(async (piece) => {
        const result = await downloadPiece(
          piece,
          resolver,
          options.signal,
          options.kind || "media",
          preferredFor(primaries[piece.index], preferredUrls),
          options.startup === true,
          basePriority - Math.min(20, piece.index),
          deadline,
          earlyHedge
        );
        if (progressive) await delivery.add(piece.index, result);
        return result;
      }));
      if (progressive) await delivery.done();
      const totals = results.map((item) => item.total).filter(Number.isSafeInteger);
      if (totals.length && totals.some((value) => value !== totals[0])) throw new Error("CDNs disagree on the file size");
      return {
        bytes: progressive ? null : core.concatChunks(results.map((item) => item.bytes), range.length),
        byteLength: range.length,
        pieceCount: pieces.length,
        streamed: progressive,
        total: totals[0] || null,
        hosts: [...new Set(results.map((item) => new URL(item.url).hostname))]
      };
    }
    return Object.freeze({ downloadRange, applySettings, getConcurrency: () => semaphore.limit });
  }
  root.__BILI_IDM_DOWNLOADER_FACTORY__ = Object.freeze({ createDownloader, createAutoConcurrency, autoConcurrency });
})(globalThis);
(function installNativeMsePlayer(root) {
  "use strict";
  const core = root.__BILI_RANGE_CORE__;
  const sidxTools = root.__BILI_SIDX__;
  const resolverFactory = root.__BILI_CDN_RESOLVER_FACTORY__;
  const downloaderFactory = root.__BILI_IDM_DOWNLOADER_FACTORY__;
  if (!core || !sidxTools || !resolverFactory || !downloaderFactory || !root.MediaSource) return;
  const STARTUP_BUFFER_MIN_SECONDS = 2.5;
  const STARTUP_BUFFER_MAX_SECONDS = 10;
  const STARTUP_RECOVERY_SECONDS = 6;
  const NATIVE_UI_BUFFER_SECONDS = 10;
  const NATIVE_UI_WAIT_MS = 45000;
  const STARTUP_PROTECTION_MS = 20000;
  const HOLD_SHOWN_AS_PLAYING_MS = 1500;
  const SWITCH_PAUSE_MS = 300;
  const QUOTA_AHEAD_FLOOR_SECONDS = 8;
  const QUOTA_FATAL_AHEAD_SECONDS = 10;
  const QUOTA_MAX_WAITS = 8;
  const RESERVE_MAX_MB = 512;
  const RESERVE_MB_PER_GB = 64;
  const reserveLimitBytes = () => Math.min(RESERVE_MAX_MB, (Number(root.navigator?.deviceMemory) || 4) * RESERVE_MB_PER_GB) * 1024 * 1024;
  function playbackDeadlineAt(segmentStart, currentTime, playbackRate, now = performance.now()) {
    const rate = Math.max(0.25, Math.abs(Number(playbackRate) || 1));
    return now + Math.max(0, (Number(segmentStart) - Number(currentTime)) * 1000 / rate);
  }
  let nativeRestore = { key: "", time: 0 };
  function rememberNativeRestore(key, time) {
    if (Number(time) >= 1) nativeRestore = { key, time: Number(time) };
  }
  const QUALITY_NAMES = Object.freeze({
    127: "8K", 126: "Dolby Vision", 125: "HDR", 120: "4K", 116: "1080P 60fps",
    112: "1080P High Bitrate", 80: "1080P", 74: "720P 60fps", 64: "720P",
    32: "480P", 16: "360P", 6: "240P"
  });
  function dashBody(playinfo) {
    return playinfo?.data?.dash ? playinfo.data : playinfo?.result?.dash ? playinfo.result : playinfo;
  }
  function mimeFor(representation, fallbackKind) {
    const mime = representation?.mimeType || representation?.mime_type || `${fallbackKind}/mp4`;
    const codecs = representation?.codecs || representation?.codec;
    return codecs ? `${mime}; codecs="${codecs}"` : mime;
  }
  function frameRate(representation) {
    const raw = String(representation?.frameRate || representation?.frame_rate || "0");
    if (!raw.includes("/")) return Number(raw) || 0;
    const [top, bottom] = raw.split("/").map(Number);
    return bottom ? top / bottom : 0;
  }
  function codecFamily(representation) {
    const codec = String(representation?.codecs || representation?.codec || "").toLowerCase();
    const codecId = Number(representation?.codecid || representation?.codec_id);
    if (codec.startsWith("av01") || codecId === 13) return "av1";
    if (codec.startsWith("hev1") || codec.startsWith("hvc1") || codecId === 12) return "hevc";
    if (codec.startsWith("avc1") || codecId === 7) return "avc";
    return "other";
  }
  function normalizeCodec(value) {
    return ["av1", "hevc", "avc"].includes(value) ? value : "";
  }
  function normalizeAudio(value) {
    const audio = Math.trunc(Number(value)) || 0;
    return audio === 1 || audio === 2 ? audio : 0;
  }
  function codecPriority(representation, preferredCodec = "") {
    const family = codecFamily(representation);
    if (preferredCodec && family === preferredCodec) return 4;
    return { av1: 3, hevc: 2, avc: 1, other: 0 }[family] || 0;
  }
  function qualityLabel(representation) {
    const id = Number(representation?.id);
    const fps = frameRate(representation);
    if (QUALITY_NAMES[id]) {
      const label = QUALITY_NAMES[id];
      return fps >= 50 && !label.includes("60fps") && [120, 80, 64, 32, 16].includes(id)
        ? `${label} ${Math.round(fps)}fps`
        : label;
    }
    const height = Number(representation?.height) || 0;
    const label = height >= 2160 ? "4K" : height ? `${height}P` : `Quality ${id || "?"}`;
    return fps >= 50 ? `${label} ${Math.round(fps)}fps` : label;
  }
  function supported(representation, kind) {
    try { return MediaSource.isTypeSupported(mimeFor(representation, kind)); }
    catch (_error) { return false; }
  }
  const QUALITY_HEIGHTS = Object.freeze({ 127: 4320, 126: 2160, 125: 2160, 120: 2160, 116: 1080, 112: 1080, 80: 1080, 74: 720, 64: 720, 32: 480, 16: 360, 6: 240 });
  function selectRepresentations(playinfo, preferredQuality = 0, preferredCodec = "", preferredAudio = 0, autoQuality = 0, currentId = 0) {
    const body = dashBody(playinfo);
    const dash = body?.dash;
    if (!dash) throw new Error("Page has no DASH playlist");
    const codec = normalizeCodec(preferredCodec);
    const byQuality = new Map();
    for (const representation of (dash.video || []).filter((item) => supported(item, "video"))) {
      const key = Number(representation.id) || `${Number(representation.height) || 0}-${Math.round(frameRate(representation))}`;
      const existing = byQuality.get(key);
      if (!existing || codecPriority(representation, codec) > codecPriority(existing, codec) ||
          (codecPriority(representation, codec) === codecPriority(existing, codec) && (Number(representation.bandwidth) || 0) > (Number(existing.bandwidth) || 0))) {
        byQuality.set(key, representation);
      }
    }
    const videos = Array.from(byQuality.values()).sort((a, b) =>
      (Number(b.height) || 0) - (Number(a.height) || 0) || frameRate(b) - frameRate(a) ||
      (Number(b.bandwidth) || 0) - (Number(a.bandwidth) || 0));
    const audioOf = (list) => [].concat(list || []).filter((item) => supported(item, "audio"))
      .sort((a, b) => (Number(b.bandwidth) || 0) - (Number(a.bandwidth) || 0))[0];
    const picked = { 1: dash.dolby?.audio, 2: dash.flac?.audio }[normalizeAudio(preferredAudio)];
    const audio = audioOf(picked) || audioOf(dash.audio) || audioOf(dash.flac?.audio) || audioOf(dash.dolby?.audio);
    if (!videos.length || !audio) throw new Error("Browser supports none of the playlist's video or audio codecs");
    const requestedQuality = Number(body?.quality || body?.qn) || 0;
    const byId = (quality) => (quality ? videos.find((item) => Number(item.id) === quality) : null);
    const chosen = Number(preferredQuality) || 0;
    const shown = chosen ? 0 : Number(autoQuality) || 0;
    const shownHeight = shown ? Number((dash.video || []).find((item) => Number(item.id) === shown)?.height) || QUALITY_HEIGHTS[shown] || 0 : 0;
    const preferred = byId(chosen)
      || byId(shown)
      || (shownHeight ? videos.find((item) => (Number(item.height) || 0) <= shownHeight) : null)
      || (!chosen && !shown ? byId(Number(currentId) || 0) : null)
      || byId(requestedQuality)
      || videos.find((item) => (Number(item.height) || 0) <= 2160)
      || videos[0];
    return { audio, dash, preferred, videos };
  }
  function representationUrl(representation) {
    return String(representation?.baseUrl || representation?.base_url || "");
  }
  function representationPath(representation) {
    try { return new URL(representationUrl(representation)).pathname; }
    catch (_error) { return representationUrl(representation); }
  }
  function sameRepresentation(left, right) {
    return Number(left?.id) === Number(right?.id)
      && codecFamily(left) === codecFamily(right)
      && representationPath(left) === representationPath(right);
  }
  function segmentBase(representation) {
    const base = representation?.segment_base || representation?.segmentBase || representation?.SegmentBase || {};
    const init = core.parseByteRange(base.initialization || base.Initialization || base.initialization_range);
    const index = core.parseByteRange(base.index_range || base.indexRange || base.IndexRange);
    if (!init || !index) throw new Error("Playlist lacks init or SIDX byte ranges");
    return { init, index };
  }
  function waitEvent(target, successName, errorName = "error", signal = null) {
    return new Promise((resolve, reject) => {
      const abortReason = () => signal?.reason instanceof Error
        ? signal.reason
        : new DOMException("Playback task cancelled", "AbortError");
      const success = () => { cleanup(); resolve(); };
      const failure = () => { cleanup(); reject(new Error(`${successName} failed`)); };
      const aborted = () => { cleanup(); reject(abortReason()); };
      const cleanup = () => {
        target.removeEventListener(successName, success);
        target.removeEventListener(errorName, failure);
        signal?.removeEventListener("abort", aborted);
      };
      if (signal?.aborted) {
        reject(abortReason());
        return;
      }
      target.addEventListener(successName, success, { once: true });
      target.addEventListener(errorName, failure, { once: true });
      signal?.addEventListener("abort", aborted, { once: true });
    });
  }
  function isBufferedAt(sourceBuffer, time) {
    let ranges;
    try { ranges = sourceBuffer?.buffered; }
    catch (_error) { return false; }
    if (!ranges) return false;
    for (let index = 0; index < ranges.length; index += 1) {
      if (ranges.start(index) <= time + 0.25 && ranges.end(index) >= time - 0.25) return true;
    }
    return false;
  }
  function bufferedEndAt(sourceBuffer, time) {
    let ranges;
    try { ranges = sourceBuffer?.buffered; }
    catch (_error) { return time; }
    if (!ranges) return time;
    for (let index = 0; index < ranges.length; index += 1) {
      if (ranges.start(index) <= time + 0.25 && ranges.end(index) >= time - 0.25) return ranges.end(index);
    }
    return time;
  }
  function bufferedStart(sourceBuffer, fallback) {
    try { return sourceBuffer.buffered.length ? sourceBuffer.buffered.start(0) : fallback; }
    catch (_error) { return fallback; }
  }
  function kbpsAhead(track, from, seconds = 30) {
    let bytes = 0, duration = 0;
    for (const segment of track?.sidx?.segments || []) {
      if (segment.endTime <= from) continue;
      if (segment.startTime >= from + seconds) break;
      bytes += Number(segment.length) || 0;
      duration += Number(segment.durationSeconds) || 0;
    }
    return duration > 0 ? Math.round(bytes * 8 / duration / 1000) : 0;
  }
  function mediaBytesPerSecond(track) {
    const segment = track?.sidx?.segments?.[track.startupIndex];
    if (segment?.durationSeconds > 0 && segment?.length > 0) return segment.length / segment.durationSeconds;
    return Math.max(0, Number(track?.representation?.bandwidth) || 0) / 8;
  }
  let bufferedShimInstalled = false;
  const ownSourceBuffers = new WeakSet();
  function installBufferedShim() {
    if (bufferedShimInstalled || !root.SourceBuffer) return;
    const descriptor = Object.getOwnPropertyDescriptor(root.SourceBuffer.prototype, "buffered");
    if (!descriptor?.get || !descriptor.configurable) return;
    bufferedShimInstalled = true;
    const emptyRanges = Object.freeze({
      length: 0,
      start() { throw new DOMException("Empty buffered range", "IndexSizeError"); },
      end() { throw new DOMException("Empty buffered range", "IndexSizeError"); }
    });
    Object.defineProperty(root.SourceBuffer.prototype, "buffered", {
      ...descriptor,
      get() {
        try {
          return descriptor.get.call(this);
        } catch (error) {
          if (error?.name === "InvalidStateError" && !ownSourceBuffers.has(this) && document.querySelector('[data-btr-mse-active="true"]')) return emptyRanges;
          throw error;
        }
      }
    });
  }
  const nativeLeftovers = { suppressed: 0, last: "" };
  const NATIVE_LEFTOVER_RE = /DVRWindow|reading '?updating'?/;
  let leftoverGuardInstalled = false;
  function installNativeErrorGuard() {
    if (leftoverGuardInstalled || typeof root.addEventListener !== "function") return;
    leftoverGuardInstalled = true;
    root.addEventListener("error", (event) => {
      if (!NATIVE_LEFTOVER_RE.test(String(event.message || ""))) return;
      let source = null;
      try { source = new URL(String(event.filename || "")); } catch (_error) { return; }
      if (!/(^|\.)hdslb\.com$/i.test(source.hostname) || !/\/player\//i.test(source.pathname)) return;
      if (!document.querySelector('[data-btr-mse-active="true"]')) return;
      nativeLeftovers.suppressed += 1;
      nativeLeftovers.last = String(event.message || "").slice(0, 120);
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }
  const pageMediaSources = new Map();
  const ownMediaSources = new WeakSet();
  const NATIVE_SOURCE_WAIT_MS = 1000;
  let mediaSourceWatchInstalled = false;
  function installMediaSourceWatch() {
    if (mediaSourceWatchInstalled || typeof root.URL?.createObjectURL !== "function") return;
    mediaSourceWatchInstalled = true;
    const createObjectURL = root.URL.createObjectURL;
    root.URL.createObjectURL = function (object) {
      const url = createObjectURL.apply(this, arguments);
      if (object instanceof root.MediaSource) {
        pageMediaSources.set(url, object);
        if (pageMediaSources.size > 16) pageMediaSources.delete(pageMediaSources.keys().next().value);
      }
      return url;
    };
  }
  function nativeSourceSettled(video) {
    const source = (video.srcObject instanceof root.MediaSource ? video.srcObject : null)
      || pageMediaSources.get(video.src) || pageMediaSources.get(video.currentSrc);
    if (!source || ownMediaSources.has(source) || source.readyState !== "open" || source.sourceBuffers.length >= 2) return null;
    return new Promise((resolve) => {
      let grace = null;
      const done = () => {
        clearTimeout(limit);
        clearTimeout(grace);
        source.sourceBuffers.removeEventListener("addsourcebuffer", added);
        source.removeEventListener("sourceclose", done);
        source.removeEventListener("sourceended", done);
        resolve();
      };
      const added = () => {
        if (source.sourceBuffers.length >= 2) done();
        else if (!grace) grace = setTimeout(done, 150);
      };
      const limit = setTimeout(done, NATIVE_SOURCE_WAIT_MS);
      source.sourceBuffers.addEventListener("addsourcebuffer", added);
      source.addEventListener("sourceclose", done);
      source.addEventListener("sourceended", done);
    });
  }
  const CODEC_FAILURE_KEYS = new Set(["enableHEVCError", "enableAV1Error", "decodeHEVCError", "decodeAV1Error", "bilibili_decode_error_obj"]);
  const codecFailures = { blocked: 0 };
  let codecFailureGuardInstalled = false;
  function installCodecFailureGuard() {
    const storage = root.Storage?.prototype;
    if (codecFailureGuardInstalled || typeof storage?.setItem !== "function") return;
    codecFailureGuardInstalled = true;
    const setItem = storage.setItem;
    storage.setItem = function (key, value) {
      if (CODEC_FAILURE_KEYS.has(String(key)) && document.querySelector('[data-btr-mse-active="true"]')) {
        codecFailures.blocked += 1;
        return;
      }
      return setItem.apply(this, arguments);
    };
    try {
      if (root.localStorage.getItem("BTR.codecFailuresCleared") !== "1") {
        for (const key of CODEC_FAILURE_KEYS) {
          root.localStorage.removeItem(key);
          root.sessionStorage.removeItem(key);
        }
        setItem.call(root.localStorage, "BTR.codecFailuresCleared", "1");
      }
    } catch (_error) {}
  }
  function createNativePlayer(options) {
    const getSettings = options.getSettings;
    const video = options.container.querySelector("video");
    if (!video) throw new Error("Bilibili's native video element not found");
    let currentPlayinfo = options.playinfo;
    let preferredQuality = Math.max(0, Math.trunc(Number(options.preferredQuality)) || 0);
    let preferredCodec = normalizeCodec(options.preferredCodec);
    const preferredAudio = normalizeAudio(options.preferredAudio);
    let autoQuality = Math.max(0, Math.trunc(Number(options.autoQuality)) || 0);
    let selection = selectRepresentations(currentPlayinfo, preferredQuality, preferredCodec, preferredAudio, autoQuality);
    let selectedVideo = selection.preferred;
    let selectedAudio = selection.audio;
    let sessionStarts = 0;
    let sessionRequests = 0;
    let session = null;
    let destroyed = false;
    let nativeUiReady = typeof options.isNativeUiReady !== "function";
    let uiBufferLimit = 0;
    const uiWaitUntil = performance.now() + NATIVE_UI_WAIT_MS;
    let seekTimer = null;
    let seekReloads = 0;
    let seekRequestedAt = 0;
    let nativeRestoresUndone = 0;
    const restoreKey = options.identity?.key || representationPath(selection.preferred) || "";
    if (nativeRestore.key !== restoreKey) nativeRestore = { key: restoreKey, time: 0 };
    let seekStartedAt = 0;
    let seekSettledAt = 0;
    let lastSeekMs = 0;
    let stallsAfterSeek = 0;
    let endedAt = 0;
    function noteSeekSettled() {
      if (!seekStartedAt) return;
      lastSeekMs = performance.now() - seekStartedAt;
      seekStartedAt = 0;
      seekSettledAt = performance.now();
      stallsAfterSeek = 0;
      note("seek settled", `${Math.round(lastSeekMs)} ms`);
    }
    const trackHeaders = new Map();
    const timeline = [];
    function note(what, detail = "") {
      timeline.push({ at: Math.round(performance.now()), time: Math.round((Number(video.currentTime) || 0) * 10) / 10, what, detail: String(detail) });
      if (timeline.length > 120) timeline.shift();
    }
    const eventController = new AbortController();
    const lastSeen = { time: 0, playing: false };
    let heldPauseAt = -Infinity;
    const sourceObserver = new MutationObserver(() => {
      const candidate = session;
      if (destroyed || !candidate || candidate.disposed || video.src === candidate.objectUrl) return;
      if (candidate.externalSourceDetected) return;
      candidate.externalSourceDetected = true;
      const sincePause = performance.now() - heldPauseAt;
      if (sincePause < SWITCH_PAUSE_MS) {
        lastSeen.playing = true;
        note("pause taken as the switch's", `${Math.round(sincePause)} ms before the new source`);
      }
      rememberNativeRestore(restoreKey, lastSeen.time);
      candidate.controller.abort(new DOMException("Bilibili's native player is switching media sources", "AbortError"));
      clearInterval(candidate.timer);
      clearTimeout(candidate.endRetryTimer);
      sourceObserver.disconnect();
      options.onNativeSourceChange?.({ src: video.currentSrc || video.src || "" });
    });
    const original = {
      src: video.currentSrc || video.src || "",
      srcAttribute: video.getAttribute("src"),
      volume: video.volume,
      muted: video.muted,
      playbackRate: video.playbackRate,
      currentTime: Number(video.currentTime) || 0,
      wasPaused: video.paused
    };
    const ownPaused = Object.getOwnPropertyDescriptor(video, "paused");
    const ownPause = Object.getOwnPropertyDescriptor(video, "pause");
    const ownPlay = Object.getOwnPropertyDescriptor(video, "play");
    let pausedSource = null;
    for (let target = video; target && !pausedSource; target = Object.getPrototypeOf(target)) {
      pausedSource = Object.getOwnPropertyDescriptor(target, "paused") || null;
    }
    const realPaused = pausedSource?.get;
    const realPause = video.pause;
    const realPlay = video.play;
    const reportsIntent = typeof realPaused === "function" && typeof realPause === "function" && typeof realPlay === "function"
      && ownPaused?.configurable !== false && ownPause?.configurable !== false && ownPlay?.configurable !== false;
    const elementPaused = () => (reportsIntent ? realPaused.call(video) : video.paused);
    const pauseElement = () => (reportsIntent ? realPause.call(video) : video.pause());
    function holdingForPlay() {
      const candidate = session;
      return Boolean(candidate && sessionIsCurrent(candidate) && !candidate.externalSourceDetected
        && (!candidate.playbackActivated || candidate.recovering) && candidate.resumeWanted && elementPaused());
    }
    function readsAsPlaying() {
      return holdingForPlay() && performance.now() - session.holdStartedAt < HOLD_SHOWN_AS_PLAYING_MS;
    }
    const viewerActed = () => root.navigator?.userActivation?.isActive ?? true;
    const VIEWER_INPUT = /^(click|dblclick|key(down|up|press)|pointer(down|up)|mouse(down|up)|touch(start|end))$/;
    function viewersCall() {
      const current = root.event;
      if (current?.isTrusted && current.target === video && !VIEWER_INPUT.test(current.type)) return false;
      return viewerActed();
    }
    function holdsBackPlay() {
      const candidate = session;
      return Boolean(candidate && sessionIsCurrent(candidate) && !candidate.playbackActivated
        && !candidate.resumeWanted && candidate.viewerPaused && !viewersCall());
    }
    if (reportsIntent) {
      Object.defineProperty(video, "paused", { configurable: true, get: () => elementPaused() && !readsAsPlaying() });
      Object.defineProperty(video, "pause", {
        configurable: true,
        writable: true,
        value() {
          if (!holdingForPlay()) return pauseElement();
          if (!session.playbackActivated && !viewersCall()) {
            note("pause not the viewer's", root.event?.type || "no event");
            return;
          }
          const shown = readsAsPlaying();
          heldPauseAt = performance.now();
          session.resumeWanted = false;
          session.viewerPaused = true;
          if (shown) video.dispatchEvent(new Event("pause"));
        }
      });
      Object.defineProperty(video, "play", {
        configurable: true,
        writable: true,
        value() {
          if (!holdsBackPlay()) return realPlay.apply(video, arguments);
          note("play held back", "paused by the viewer during the start");
          return Promise.reject(new DOMException("The play() request was interrupted by a call to pause().", "AbortError"));
        }
      });
    }
    function releaseElement() {
      if (!reportsIntent) return;
      if (ownPaused) Object.defineProperty(video, "paused", ownPaused);
      else delete video.paused;
      if (ownPause) Object.defineProperty(video, "pause", ownPause);
      else delete video.pause;
      if (ownPlay) Object.defineProperty(video, "play", ownPlay);
      else delete video.play;
    }
    const downloader = downloaderFactory.createDownloader({
      getSettings,
      nativeFetch: options.nativeFetch,
      onTransfer: options.onTransfer
    });
    function sessionIsCurrent(candidate) {
      return !destroyed && session === candidate && !candidate.disposed && !candidate.externalSourceDetected;
    }
    function presentedVideo() {
      const boundary = session?.qualityBoundary;
      if (boundary && video.currentTime < boundary.time) return boundary.previous;
      return selectedVideo;
    }
    function publishState(extra = {}) {
      const resolvers = session ? [session.videoResolver, session.audioResolver] : [];
      const health = resolvers.flatMap((resolver) => resolver.status());
      const current = Number(video.currentTime) || 0;
      options.onState?.({
        mode: core.normalizeSettings(getSettings()).mode,
        playerState: session?.fatal ? "error" : video.ended ? "ended" : session?.recovering ? "buffering" : session?.playbackActivated ? "ready" : "loading",
        quality: qualityLabel(presentedVideo()),
        codec: codecFamily(presentedVideo()),
        bufferedAhead: session?.tracks?.length
          ? Math.max(0, Math.min(...session.tracks.map((track) => bufferedEndAt(track.sourceBuffer, current))) - current)
          : 0,
        startupTargetSeconds: session?.startupTargetSeconds || 0,
        startupThroughputBps: session?.startupThroughputBps || 0,
        mediaBytesPerSecond: session?.mediaBytesPerSecond || 0,
        startupWaitingEvents: session?.startupWaitingEvents || 0,
        cdnHosts: health,
        ...extra
      });
    }
    async function queuedSourceOperation(candidate, track, operation) {
      const next = track.operation.catch(() => {}).then(async () => {
        if (!sessionIsCurrent(candidate)) return;
        if (track.sourceBuffer.updating) await waitEvent(track.sourceBuffer, "updateend", "error", candidate.controller.signal);
        if (!sessionIsCurrent(candidate)) return;
        return operation();
      });
      track.operation = next;
      return next;
    }
    function append(candidate, track, bytes, signal) {
      return queuedSourceOperation(candidate, track, async () => {
        if (signal.aborted) return;
        try {
          track.sourceBuffer.appendBuffer(bytes);
        } catch (error) {
          if (error?.name !== "QuotaExceededError") throw error;
          const current = Number(video.currentTime) || 0;
          const ahead = Math.max(0, bufferedEndAt(track.sourceBuffer, current) - current);
          candidate.bufferAheadLimit = Math.max(QUOTA_AHEAD_FLOOR_SECONDS, Math.min(candidate.bufferAheadLimit || Infinity, ahead * 0.75));
          note("buffer quota hit", `${track.kind} keeps ${candidate.bufferAheadLimit.toFixed(0)}s ahead`);
          const behindEnd = Math.max(0, current - 5);
          if (behindEnd > 0 && bufferedStart(track.sourceBuffer, behindEnd) < behindEnd) {
            forgetWritten(track, 0, behindEnd);
            track.sourceBuffer.remove(0, behindEnd);
            await waitEvent(track.sourceBuffer, "updateend", "error", candidate.controller.signal);
          }
          if (!sessionIsCurrent(candidate) || signal.aborted) return;
          try {
            track.sourceBuffer.appendBuffer(bytes);
          } catch (again) {
            if (again?.name !== "QuotaExceededError") throw again;
            throw Object.assign(again, { bufferFull: true, aheadSeconds: ahead });
          }
        }
        await waitEvent(track.sourceBuffer, "updateend", "error", candidate.controller.signal);
      });
    }
    function forgetWritten(track, start, end) {
      for (const index of track.written) {
        const segment = track.sidx.segments[index];
        if (segment.startTime < end && segment.endTime > start) track.written.delete(index);
      }
    }
    function alreadyBuffered(track, index) {
      if (!track.written.has(index)) return false;
      const segment = track.sidx.segments[index];
      let ranges;
      try { ranges = track.sourceBuffer.buffered; } catch (_error) { return false; }
      for (let at = 0; at < ranges.length; at += 1) {
        if (ranges.start(at) <= segment.startTime + 0.25 && ranges.end(at) >= segment.endTime - 0.1) return true;
      }
      return false;
    }
    function removeRange(candidate, track, start, end, reopenEnded = false) {
      const canRemove = () => candidate.mediaSource.readyState === "open"
        || (reopenEnded && candidate.mediaSource.readyState === "ended");
      if (end <= start || !canRemove()) return Promise.resolve();
      forgetWritten(track, start, end);
      return queuedSourceOperation(candidate, track, async () => {
        if (!candidate.tracks.includes(track) || !canRemove()) return;
        track.sourceBuffer.remove(start, end);
        await waitEvent(track.sourceBuffer, "updateend", "error", candidate.controller.signal);
      });
    }
    async function loadHeaders(kind, representation, resolver, signal) {
      const headerKey = `${kind}:${Number(representation?.id) || 0}:${codecFamily(representation)}:${representationPath(representation)}`;
      let header = trackHeaders.get(headerKey);
      note(header ? "headers kept" : "headers requested", kind);
      if (!header) {
        const ranges = segmentBase(representation);
        const [initialization, indexBytes] = await Promise.all([
          downloader.downloadRange(ranges.init, resolver, { signal, parallel: false, kind: "meta" }),
          downloader.downloadRange(ranges.index, resolver, { signal, parallel: false, kind: "meta" })
        ]);
        signal.throwIfAborted();
        const parsed = sidxTools.parseSidx(indexBytes.bytes, ranges.index.start);
        if (!parsed?.segments?.length) throw new Error(`${kind === "video" ? "Video" : "Audio"} SIDX parse failed`);
        note("index parsed", `${kind} ${parsed.segments.length} segments`);
        header = { initialization: initialization.bytes, sidx: parsed };
        trackHeaders.set(headerKey, header);
      }
      return header;
    }
    function makeTrack(kind, representation, resolver, sourceBuffer, sidx, startupIndex) {
      return {
        kind, representation, resolver, sourceBuffer, sidx,
        nextIndex: startupIndex,
        startupIndex,
        complete: false,
        downloads: new AbortController(),
        filling: null,
        started: false,
        startupComplete: false,
        startupScheduled: false,
        followupScheduled: false,
        prefetches: new Map(),
        ready: new Set(),
        written: new Set(),
        operation: Promise.resolve()
      };
    }
    async function loadTrack(candidate, kind, representation, resolver, sourceBuffer, startTime) {
      const signal = candidate.controller.signal;
      const header = await loadHeaders(kind, representation, resolver, signal);
      const startupIndex = sidxTools.segmentIndexAt(header.sidx.segments, startTime);
      const track = makeTrack(kind, representation, resolver, sourceBuffer, header.sidx, startupIndex);
      await append(candidate, track, header.initialization, signal);
      return track;
    }
    function segmentDownload(candidate, track, segment, index, downloadOptions = {}) {
      const signal = track.downloads.signal;
      const deadlineAt = () => playbackDeadlineAt(segment.startTime, Number(video.currentTime) || candidate.startTime, video.playbackRate);
      const plain = track.kind === "audio" && core.normalizeSettings(getSettings()).audioAcceleration === false;
      if (plain && downloadOptions.onStartupScheduled) Promise.resolve().then(downloadOptions.onStartupScheduled);
      return downloader.downloadRange(segment, track.resolver, {
        signal,
        parallel: true,
        maxConcurrency: plain ? 1 : undefined,
        kind: track.kind,
        priority: downloadOptions.priority,
        deadlineAt,
        startup: !plain && downloadOptions.startup === true,
        onStartupScheduled: plain ? undefined : downloadOptions.onStartupScheduled,
        onOrderedChunk: downloadOptions.onOrderedChunk || null
      }).then(
        (result) => {
          if (!signal.aborted && !result.streamed) track.ready.add(index);
          return { index, result };
        },
        (error) => ({ error, index })
      );
    }
    function updateStartupProfile(candidate) {
      if (candidate.startupProfiled) return candidate.startupTargetSeconds;
      candidate.startupProfiled = candidate.tracks.length > 0 && candidate.tracks.every((track) => track.startupComplete);
      const elapsedSeconds = Math.max(0.25, (performance.now() - candidate.startupStartedAt) / 1000);
      const throughput = candidate.startupCompletedBytes / elapsedSeconds;
      const required = candidate.tracks.reduce((sum, track) => sum + mediaBytesPerSecond(track), 0);
      const ratio = required > 0 ? throughput / required : 0;
      let target = ratio >= 3 ? STARTUP_BUFFER_MIN_SECONDS : ratio >= 1.8 ? 4 : ratio >= 1.25 ? 6 : ratio > 0 ? 8 : 6;
      if ((Number(selectedVideo?.height) || 0) >= 2160 && ratio < 1.8) target = Math.max(target, 8);
      candidate.startupThroughputBps = throughput;
      candidate.mediaBytesPerSecond = required;
      candidate.startupTargetSeconds = Math.max(STARTUP_BUFFER_MIN_SECONDS, Math.min(STARTUP_BUFFER_MAX_SECONDS, target));
      return candidate.startupTargetSeconds;
    }
    function maybeStartStartupPrefetch(candidate) {
      if (candidate.startupPrefetchLaunched || !sessionIsCurrent(candidate) || !candidate.tracks.length) return;
      if (!candidate.tracks.every((track) => track.startupScheduled)) return;
      candidate.startupPrefetchLaunched = true;
      for (const track of candidate.tracks) {
        const index = track.startupIndex + 1;
        track.followupScheduled = true;
        const segment = track.sidx.segments[index];
        if (segment) track.prefetches.set(index, segmentDownload(candidate, track, segment, index, {
          priority: 70
        }));
      }
      ensureBuffer(candidate);
    }
    function aheadTarget(candidate) {
      if (!nativeUiReady) nativeUiReady = performance.now() >= uiWaitUntil || Boolean(options.isNativeUiReady());
      uiBufferLimit = nativeUiReady ? 0 : NATIVE_UI_BUFFER_SECONDS;
      return Math.min(core.normalizeSettings(getSettings()).bufferAheadSeconds, candidate.bufferAheadLimit || Infinity, uiBufferLimit || Infinity);
    }
    function reachableSeconds(candidate, seconds) {
      return Math.min(seconds, Math.max(0.5, aheadTarget(candidate) - 2));
    }
    function downloadTarget(candidate) {
      const settings = core.normalizeSettings(getSettings());
      const buffer = aheadTarget(candidate);
      return settings.secondaryBuffer ? Math.min(settings.bufferAheadSeconds, uiBufferLimit || Infinity) : buffer;
    }
    function reserveBytes(candidate) {
      let bytes = 0;
      for (const track of candidate.tracks) {
        for (const index of track.prefetches.keys()) bytes += Number(track.sidx.segments[index]?.length) || 0;
      }
      return bytes;
    }
    const fillWindow = (track) => (track.kind === "video" ? 3 : 4);
    function skipBuffered(track) {
      while (!track.held && track.nextIndex < track.sidx.segments.length && alreadyBuffered(track, track.nextIndex)) {
        track.prefetches.delete(track.nextIndex);
        track.ready.delete(track.nextIndex);
        track.nextIndex += 1;
        track.started = true;
      }
    }
    function scheduleReserve(candidate, track, current) {
      const target = downloadTarget(candidate);
      const limit = reserveLimitBytes();
      let onTheirWay = 0;
      for (const index of track.prefetches.keys()) if (!track.ready.has(index)) onTheirWay += 1;
      for (let index = track.nextIndex; onTheirWay < fillWindow(track); index += 1) {
        const segment = track.sidx.segments[index];
        if (!segment || segment.startTime - current >= target) break;
        if (track.prefetches.has(index) || track.held?.index === index || alreadyBuffered(track, index)) continue;
        if (reserveBytes(candidate) + (Number(segment.length) || 0) > limit) break;
        onTheirWay += 1;
        track.prefetches.set(index, segmentDownload(candidate, track, segment, index, { priority: 20 }).then((settled) => {
          if (!settled.error && sessionIsCurrent(candidate)) ensureBuffer(candidate);
          return settled;
        }));
      }
    }
    async function fillTrack(candidate, track) {
      const signal = track.downloads.signal;
      if (track.filling === signal || signal.aborted || track.complete || !sessionIsCurrent(candidate) || candidate.fatal) return;
      track.filling = signal;
      try {
        while (sessionIsCurrent(candidate) && !signal.aborted) {
          const current = Number(video.currentTime) || candidate.startTime;
          skipBuffered(track);
          if (track.nextIndex >= track.sidx.segments.length) {
            track.complete = true;
            break;
          }
          if (bufferedEndAt(track.sourceBuffer, current) - current >= aheadTarget(candidate)) {
            if (core.normalizeSettings(getSettings()).secondaryBuffer) scheduleReserve(candidate, track, current);
            break;
          }
          const windowSize = track.started ? fillWindow(track) : 1;
          let projectedEnd = bufferedEndAt(track.sourceBuffer, current);
          for (let offset = 0; offset < windowSize; offset += 1) {
            const index = track.nextIndex + offset;
            const segment = track.sidx.segments[index];
            if (!segment || projectedEnd - current >= aheadTarget(candidate)) break;
            projectedEnd = segment.endTime;
            if (track.prefetches.has(index) || track.held?.index === index || alreadyBuffered(track, index)) continue;
            const startup = !track.startupComplete && index === track.startupIndex;
            track.prefetches.set(index, segmentDownload(candidate, track, segment, index, {
              priority: startup ? 120 : Math.max(30, 55 - offset * 5),
              startup,
              onStartupScheduled: startup ? () => {
                track.startupScheduled = true;
                maybeStartStartupPrefetch(candidate);
              } : null,
              onOrderedChunk: startup ? async (bytes) => {
                if (!sessionIsCurrent(candidate) || signal.aborted) return;
                candidate.progressiveAppends += 1;
                await append(candidate, track, bytes, signal);
                ensureBuffer(candidate);
              } : null
            }));
          }
          const pending = track.held ? null : track.prefetches.get(track.nextIndex);
          if (!track.held && !pending) break;
          const settled = track.held || await pending;
          if (!sessionIsCurrent(candidate) || signal.aborted) break;
          if (!track.held) {
            track.prefetches.delete(settled.index);
            track.ready.delete(settled.index);
          }
          if (settled.error) throw settled.error;
          if (!settled.result.streamed) {
            try {
              await append(candidate, track, settled.result.bytes, signal);
              if (!sessionIsCurrent(candidate) || signal.aborted) break;
              track.held = null;
            } catch (error) {
              if (!sessionIsCurrent(candidate) || signal.aborted) break;
              if (!error?.bufferFull || error.aheadSeconds < QUOTA_FATAL_AHEAD_SECONDS) throw error;
              candidate.quotaWaits += 1;
              if (candidate.quotaWaits > QUOTA_MAX_WAITS) throw error;
              track.held = settled;
              break;
            }
          }
          if (!sessionIsCurrent(candidate) || signal.aborted) break;
          if (!track.startupComplete && settled.index === track.startupIndex) {
            note("first segment in", `${track.kind} ${Math.round(settled.result.byteLength / 1024)} KiB in ${settled.result.pieceCount} pieces`);
            track.startupComplete = true;
            candidate.startupCompletedBytes += settled.result.byteLength;
            updateStartupProfile(candidate);
          }
          track.nextIndex = settled.index + 1;
          track.written.add(settled.index);
          track.started = true;
          options.onSegment?.({ kind: track.kind, bytes: settled.result.byteLength, pieces: settled.result.pieceCount, hosts: settled.result.hosts });
          ensureBuffer(candidate);
        }
      } catch (error) {
        if (!signal.aborted && sessionIsCurrent(candidate)) fatal(candidate, error);
      } finally {
        if (track.filling === signal) track.filling = null;
        maybeEndStream(candidate);
      }
    }
    function maybeEndStream(candidate = session) {
      if (!candidate || !sessionIsCurrent(candidate) || candidate.fatal || candidate.streamEnded || candidate.ending || candidate.videoSplice) return;
      if (!candidate.tracks.length || !candidate.tracks.every((track) => track.complete)) return;
      candidate.ending = true;
      const generation = candidate.generation;
      const stillWanted = () => generation === candidate.generation && candidate.tracks.every((track) => track.complete);
      Promise.all(candidate.tracks.map((track) => track.operation.catch(() => {}))).then(() => {
        if (!stillWanted()) return;
        if (!sessionIsCurrent(candidate) || candidate.fatal || candidate.streamEnded || candidate.mediaSource.readyState !== "open") return;
        if (candidate.tracks.some((track) => track.sourceBuffer.updating)) {
          candidate.ending = false;
          candidate.endRetryTimer = setTimeout(() => maybeEndStream(candidate), 50);
          return;
        }
        candidate.mediaSource.endOfStream();
        candidate.streamEnded = true;
        publishState();
      }).catch((error) => {
        if (!stillWanted()) return;
        candidate.ending = false;
        if (sessionIsCurrent(candidate) && error?.name !== "InvalidStateError") fatal(candidate, error);
        else if (sessionIsCurrent(candidate)) {
          candidate.endAttempts = (candidate.endAttempts || 0) + 1;
          if (candidate.endAttempts === 40) {
            note("end of stream failed", `${candidate.endAttempts} attempts: ${String(error?.message || error).slice(0, 160)}`);
          }
          candidate.endRetryTimer = setTimeout(() => maybeEndStream(candidate), 50);
        }
      });
    }
    function setCurrentTimeInternal(candidate, target) {
      candidate.internalSeekTarget = Number(target) || 0;
      try { video.currentTime = target; }
      catch (_error) { candidate.internalSeekTarget = null; }
      setTimeout(() => {
        if (sessionIsCurrent(candidate) && candidate.internalSeekTarget === (Number(target) || 0)) candidate.internalSeekTarget = null;
      }, 300);
    }
    let reportedNativeError = "";
    function clearNativeErrorOverlay() {
      for (const node of options.container.querySelectorAll(".bpx-player-error-wrap,.bpx-player-error-panel")) {
        const text = String(node.textContent || "").replace(/\s+/g, " ").trim().slice(0, 160);
        if (!text || text === reportedNativeError) continue;
        reportedNativeError = text;
        note("Bilibili error overlay", text);
      }
    }
    function pauseForData(candidate) {
      if (!elementPaused()) candidate.ownPauses += 1;
      pauseElement();
      beginHold(candidate);
    }
    function beginHold(candidate) {
      candidate.holdStartedAt = performance.now();
      clearTimeout(candidate.holdTimer);
      candidate.holdTimer = setTimeout(() => {
        if (!reportsIntent || session !== candidate || !holdingForPlay() || readsAsPlaying()) return;
        candidate.ownPauses += 1;
        video.dispatchEvent(new Event("pause"));
      }, HOLD_SHOWN_AS_PLAYING_MS + 20);
    }
    function attemptAutoplay(candidate) {
      if (candidate.playAttempted || !candidate.resumeWanted || !sessionIsCurrent(candidate)) return;
      candidate.playAttempted = true;
      video.play().then(clearNativeErrorOverlay).catch((error) => {
        if (error?.name !== "NotAllowedError" || !sessionIsCurrent(candidate) || !elementPaused()) return;
        candidate.resumeWanted = false;
        candidate.ownPauses += 1;
        video.dispatchEvent(new Event("pause"));
        note("autoplay refused", String(error?.message || error?.name || "NotAllowedError").slice(0, 160));
      });
    }
    function activateWhenReady(candidate) {
      if (candidate.playbackActivated || !sessionIsCurrent(candidate) || !candidate.tracks.length) return;
      if (!candidate.tracks.every((track) => track.startupComplete && track.followupScheduled)) return;
      const liveTime = Math.max(0, Number(video.currentTime) || 0);
      const target = Math.max(candidate.startTime, liveTime);
      candidate.startTime = target;
      if (!candidate.tracks.every((track) => isBufferedAt(track.sourceBuffer, target))) return;
      const ends = candidate.tracks.map((track) => bufferedEndAt(track.sourceBuffer, target));
      const required = reachableSeconds(candidate, updateStartupProfile(candidate));
      const remaining = Math.max(0.5, (Number(candidate.mediaSource.duration) || target + required) - target);
      if (Math.min(...ends) - target < Math.max(0.5, Math.min(required, remaining))) return;
      candidate.playbackActivated = true;
      note("ready to play", `needed ${required.toFixed(1)} s buffered`);
      noteSeekSettled();
      candidate.playbackActivatedAt = performance.now();
      if (target - (Number(video.currentTime) || 0) > 0.05) setCurrentTimeInternal(candidate, target);
      clearNativeErrorOverlay();
      attemptAutoplay(candidate);
    }
    function waitIsOver(candidate, seconds) {
      const current = Number(video.currentTime) || candidate.startTime;
      if (!candidate.tracks.every((track) => isBufferedAt(track.sourceBuffer, current))) return false;
      const loading = candidate.tracks.filter((track) => !track.complete);
      if (!loading.length) return true;
      const ahead = Math.min(...loading.map((track) => bufferedEndAt(track.sourceBuffer, current))) - current;
      const remaining = Math.max(0.5, (Number(candidate.mediaSource.duration) || current + seconds) - current);
      return ahead >= Math.min(reachableSeconds(candidate, seconds), remaining);
    }
    function ensureBuffer(candidate = session) {
      noteViewer();
      if (!candidate || !sessionIsCurrent(candidate) || candidate.fatal || !candidate.tracks.length) return;
      if (candidate.qualityBoundary && video.currentTime >= candidate.qualityBoundary.time) candidate.qualityBoundary = null;
      for (const track of candidate.tracks) fillTrack(candidate, track);
      if (candidate.videoSplice || candidate.seekVideoCleanup) return;
      activateWhenReady(candidate);
      const current = Number(video.currentTime) || candidate.startTime;
      const ready = candidate.tracks.every((track) => isBufferedAt(track.sourceBuffer, current));
      const ahead = ready ? Math.max(0, Math.min(...candidate.tracks.map((track) => bufferedEndAt(track.sourceBuffer, current))) - current) : 0;
      const lowWater = Math.max(0.5, Math.abs(Number(video.playbackRate) || 1));
      const remaining = Number(candidate.mediaSource.duration) - current;
      if (candidate.playbackActivated && !candidate.recovering && !elementPaused() && !video.seeking && !video.ended
        && candidate.tracks.some((track) => !track.complete) && remaining > lowWater + 0.25 && ahead < lowWater) {
        candidate.recovering = true;
        candidate.resumeWanted = true;
        candidate.playAttempted = false;
        candidate.recoveryTargetSeconds = Math.max(STARTUP_RECOVERY_SECONDS, candidate.startupTargetSeconds);
        candidate.underflowRebuffers += 1;
        note("rebuffer before underflow", `${ahead.toFixed(2)}s ahead`);
        pauseForData(candidate);
        if (core.normalizeSettings(getSettings()).autoConcurrency) downloaderFactory.autoConcurrency?.stall("Buffer ahead nearly empty");
      }
      if (candidate.recovering && ready) {
        if (waitIsOver(candidate, candidate.recoveryTargetSeconds)) {
          candidate.recovering = false;
          if (candidate.seekPending) {
            candidate.seekPending = false;
            noteSeekSettled();
          }
          note("rebuffer done", `${ahead.toFixed(1)} s ahead`);
          candidate.playAttempted = false;
          attemptAutoplay(candidate);
        }
      }
      publishState();
    }
    function prune(candidate = session) {
      if (!candidate || !sessionIsCurrent(candidate) || candidate.fatal || video.currentTime < 75) return;
      const end = video.currentTime - 30;
      for (const track of candidate.tracks) {
        if (end - bufferedStart(track.sourceBuffer, end) < 10) continue;
        removeRange(candidate, track, 0, end).catch(() => {});
      }
    }
    function disposeSession(candidate, detach = true) {
      if (!candidate || candidate.disposed) return;
      candidate.disposed = true;
      candidate.controller.abort(new DOMException("Playback task cancelled", "AbortError"));
      clearInterval(candidate.timer);
      clearTimeout(candidate.endRetryTimer);
      clearTimeout(candidate.holdTimer);
      if (detach && video.src === candidate.objectUrl) {
        pauseElement();
        video.removeAttribute("src");
        video.load();
      }
      URL.revokeObjectURL(candidate.objectUrl);
    }
    function fatal(candidate, error) {
      if (!sessionIsCurrent(candidate) || candidate.fatal || error?.name === "AbortError") return;
      candidate.fatal = true;
      candidate.controller.abort(new DOMException("Player core error", "AbortError"));
      const message = String(error?.message || error).slice(0, 160);
      publishState({ playerState: "error", lastError: message });
      options.onFatal?.(error);
    }
    function makeResolver(representation) {
      return resolverFactory.createResolver(representation, () => core.normalizeSettings(getSettings()).mode,
        options.cdnBans, () => core.normalizeSettings(getSettings()).customHosts);
    }
    function spliceIndex(track, segments) {
      const current = Number(video.currentTime) || 0;
      const index = sidxTools.segmentIndexAt(segments, current);
      if (elementPaused() || video.seeking) return index;
      const rate = Math.max(0.5, Number(video.playbackRate) || 1);
      const future = sidxTools.segmentIndexAt(segments, current + rate * 0.5) + 1;
      const boundary = segments[future]?.startTime ?? Infinity;
      const playableEnd = bufferedEndAt(track.sourceBuffer, current);
      return boundary <= playableEnd + 0.05 && boundary - current <= rate * 8 ? future : index;
    }
    async function spliceVideo(candidate, request, oldTrack) {
      const { representation, resolver, controller } = request;
      const signal = controller.signal;
      const wanted = () => sessionIsCurrent(candidate) && candidate.qualityRequest === request && !signal.aborted;
      const { initialization, sidx } = await loadHeaders("video", representation, resolver, signal);
      const segments = sidx.segments;
      const buffer = oldTrack.sourceBuffer;
      const oldType = mimeFor(oldTrack.representation, "video");
      const newType = mimeFor(representation, "video");
      while (wanted()) {
        const index = spliceIndex(oldTrack, segments);
        const segment = segments[index];
        const seekAt = seekRequestedAt;
        const first = await downloader.downloadRange(segment, resolver, {
          signal, kind: "video", parallel: true, priority: 95,
          deadlineAt: () => playbackDeadlineAt(segment.startTime, video.currentTime, video.playbackRate)
        });
        if (!wanted()) return;
        const splice = queuedSourceOperation(candidate, oldTrack, async () => {
          if (!wanted()) return;
          const current = Number(video.currentTime) || 0;
          if (seekAt !== seekRequestedAt) return false;
          if (index !== spliceIndex(oldTrack, segments)) {
            const tooLate = current >= segment.endTime - 0.1;
            const tooFar = segment.startTime > bufferedEndAt(buffer, current) + 0.05;
            const beyondPausedFrame = elementPaused() && segment.startTime > current;
            if (tooLate || tooFar || beyondPausedFrame) return false;
          }
          const track = makeTrack("video", representation, resolver, buffer, sidx, index);
          const previous = presentedVideo();
          if (oldType !== newType) buffer.changeType(newType);
          oldTrack.downloads.abort(new DOMException("Video rendition replaced", "AbortError"));
          candidate.generation += 1;
          candidate.streamEnded = false;
          candidate.ending = false;
          clearTimeout(candidate.endRetryTimer);
          if (segment.endTime < candidate.mediaSource.duration) {
            buffer.remove(segment.endTime, Infinity);
            await waitEvent(buffer, "updateend", "error", candidate.controller.signal);
          }
          if (oldType === newType && candidate.mediaSource.readyState === "open") buffer.abort();
          await append(candidate, track, initialization, track.downloads.signal);
          await append(candidate, track, first.bytes, track.downloads.signal);
          if (!sessionIsCurrent(candidate)) return;
          track.written.add(index);
          track.nextIndex = index + 1;
          track.started = track.startupComplete = true;
          track.switchStart = segment.startTime;
          candidate.tracks[0] = track;
          candidate.videoResolver = resolver;
          selectedVideo = representation;
          candidate.qualityBoundary = { time: segment.startTime, previous };
          options.onSegment?.({ kind: "video", bytes: first.byteLength, pieces: first.pieceCount, hosts: first.hosts });
          note("quality splice", `qn ${Number(representation.id)} at ${segment.startTime.toFixed(2)}s`);
          return true;
        });
        candidate.videoSplice = splice;
        try {
          if (await splice !== false) return;
        } catch (error) {
          if (sessionIsCurrent(candidate)) {
            note("quality splice fallback", String(error?.message || error).slice(0, 160));
            await startSession(selection.preferred, playbackState());
          }
          return;
        } finally {
          if (candidate.videoSplice === splice) candidate.videoSplice = null;
          ensureBuffer(candidate);
          maybeEndStream(candidate);
        }
      }
    }
    function requestVideoSwitch(candidate, track, representation) {
      const request = { representation, controller: new AbortController(), resolver: makeResolver(representation), work: null };
      candidate.qualityRequest = request;
      request.work = spliceVideo(candidate, request, track).catch((error) => {
        if (!request.controller.signal.aborted && sessionIsCurrent(candidate)) {
          note("quality preparation failed", String(error?.message || error).slice(0, 160));
          request.controller.abort();
        }
      }).finally(() => {
        if (candidate.qualityRequest === request) candidate.qualityRequest = null;
      });
      return request.work;
    }
    async function startSession(representation, playbackState) {
      downloaderFactory.autoConcurrency?.newSession();
      if (destroyed) return;
      const request = ++sessionRequests;
      const settling = nativeSourceSettled(video);
      if (settling) {
        const waitedFrom = performance.now();
        await settling;
        note("waited for Bilibili's source buffers", `${Math.round(performance.now() - waitedFrom)} ms`);
        if (destroyed || request !== sessionRequests) return;
      }
      const previous = session;
      const audio = selection.audio;
      selectedVideo = representation;
      selectedAudio = audio;
      sessionStarts += 1;
      note("session", `qn ${Number(representation?.id) || 0} ${codecFamily(representation)} from ${Number(playbackState.time || 0).toFixed(1)}`);
      const mediaSource = new MediaSource();
      ownMediaSources.add(mediaSource);
      const objectUrl = URL.createObjectURL(mediaSource);
      const candidate = {
        disposed: false, fatal: false, externalSourceDetected: false, generation: 0,
        seekPending: false, qualityRequest: null, videoSplice: null, qualityBoundary: null,
        controller: new AbortController(), mediaSource, objectUrl,
        timer: null, endRetryTimer: null, tracks: [], ending: false, streamEnded: false,
        playAttempted: false, playbackActivated: false, playbackActivatedAt: 0,
        recovering: false, recoveryTargetSeconds: STARTUP_RECOVERY_SECONDS, bufferAheadLimit: 0, quotaWaits: 0,
        startupCompletedBytes: 0, startupPrefetchLaunched: false, startupStartedAt: performance.now(),
        progressiveAppends: 0, underflowRebuffers: 0,
        startupTargetSeconds: 6, startupThroughputBps: 0, mediaBytesPerSecond: 0,
        startupWaitingEvents: 0, resumeWanted: playbackState.resume, ownPauses: 0, takeoverPause: false, holdStartedAt: 0, holdTimer: null,
        viewerPaused: Boolean(previous?.viewerPaused && !previous.playbackActivated && !playbackState.resume),
        volume: playbackState.volume, muted: playbackState.muted, playbackRate: playbackState.playbackRate,
        startTime: Math.max(0, Number(playbackState.time) || 0),
        forceStartTime: Boolean(playbackState.forceTime),
        internalSeekTarget: null, metadataAt: 0, restoreUndoneAt: 0,
        videoResolver: makeResolver(representation),
        audioResolver: makeResolver(audio)
      };
      candidate.controller.signal.addEventListener("abort", () => {
        for (const track of candidate.tracks) track.downloads.abort(candidate.controller.signal.reason);
        candidate.qualityRequest?.controller.abort(candidate.controller.signal.reason);
      }, { once: true });
      session = candidate;
      if (previous) disposeSession(previous, false);
      beginHold(candidate);
      candidate.playbackRate = video.playbackRate || candidate.playbackRate;
      candidate.takeoverPause = !elementPaused();
      pauseElement();
      video.src = objectUrl;
      video.load();
      video.playbackRate = candidate.playbackRate;
      video.dataset.btrMediaEngine = "progressive-mse-0.8-core";
      options.container.dataset.btrMseActive = "true";
      publishState({ playerState: "loading", quality: qualityLabel(selectedVideo), lastError: "" });
      try {
        if (mediaSource.readyState !== "open") await waitEvent(mediaSource, "sourceopen", "error", candidate.controller.signal);
        if (!sessionIsCurrent(candidate)) return;
        const videoBuffer = mediaSource.addSourceBuffer(mimeFor(representation, "video"));
        const audioBuffer = mediaSource.addSourceBuffer(mimeFor(audio, "audio"));
        ownSourceBuffers.add(videoBuffer);
        ownSourceBuffers.add(audioBuffer);
        const [videoTrack, audioTrack] = await Promise.all([
          loadTrack(candidate, "video", representation, candidate.videoResolver, videoBuffer, candidate.startTime),
          loadTrack(candidate, "audio", audio, candidate.audioResolver, audioBuffer, candidate.startTime)
        ]);
        if (!sessionIsCurrent(candidate)) return;
        candidate.tracks = [videoTrack, audioTrack];
        const requested = Number(video.currentTime) || 0;
        if (!candidate.forceStartTime && requested > 0 && Math.abs(requested - candidate.startTime) > 0.5) {
          candidate.startTime = requested;
          for (const track of candidate.tracks) track.startupIndex = track.nextIndex = sidxTools.segmentIndexAt(track.sidx.segments, requested);
        }
        const duration = Math.max(
          Number(selection.dash.duration) || 0,
          videoTrack.sidx.segments.at(-1)?.endTime || 0,
          audioTrack.sidx.segments.at(-1)?.endTime || 0
        );
        if (duration > 0) mediaSource.duration = duration;
        if ((candidate.forceStartTime || candidate.startTime > 0) && Number.isFinite(mediaSource.duration)) {
          setCurrentTimeInternal(candidate, Math.min(candidate.startTime, Math.max(0, mediaSource.duration - 0.1)));
        }
        candidate.startupStartedAt = performance.now();
        candidate.timer = setInterval(() => { ensureBuffer(candidate); prune(candidate); }, 750);
        ensureBuffer(candidate);
      } catch (error) {
        if (sessionIsCurrent(candidate)) fatal(candidate, error);
      }
    }
    async function seekWithinSession(candidate, target) {
      candidate.generation += 1;
      downloaderFactory.autoConcurrency?.newSession();
      candidate.startTime = target;
      candidate.streamEnded = false;
      candidate.ending = false;
      clearTimeout(candidate.endRetryTimer);
      candidate.quotaWaits = 0;
      const keepReady = core.normalizeSettings(getSettings()).secondaryBuffer;
      let videoCleanup = null;
      for (const track of candidate.tracks) {
        track.downloads.abort(new DOMException("Seeked to a new position", "AbortError"));
        track.downloads = new AbortController();
        queuedSourceOperation(candidate, track, async () => {
          if (candidate.mediaSource.readyState === "open") track.sourceBuffer.abort();
        }).catch(() => {});
        const index = sidxTools.segmentIndexAt(track.sidx.segments, target);
        const kept = keepReady ? [...track.prefetches].filter(([at]) => at >= index && track.ready.has(at)) : [];
        track.prefetches.clear();
        track.ready.clear();
        for (const [at, entry] of kept) {
          track.prefetches.set(at, entry);
          track.ready.add(at);
        }
        track.held = null;
        track.complete = false;
        track.started = false;
        track.nextIndex = track.startupIndex = index;
        if (target < track.switchStart) {
          const start = track.sidx.segments[index].startTime;
          videoCleanup = removeRange(candidate, track, start, track.switchStart, true);
          track.switchStart = start;
          candidate.qualityBoundary = null;
        }
      }
      const duration = Number(candidate.mediaSource.duration);
      if (Number.isFinite(duration)) {
        for (const track of candidate.tracks) {
          removeRange(candidate, track, 0, Math.max(0, target - 5)).catch(() => {});
          removeRange(candidate, track, target + aheadTarget(candidate) + 30, duration).catch(() => {});
        }
      }
      candidate.resumeWanted = wantsToPlay();
      if (candidate.playbackActivated) {
        candidate.recovering = true;
        candidate.recoveryTargetSeconds = Math.max(STARTUP_RECOVERY_SECONDS, candidate.startupTargetSeconds);
        candidate.playAttempted = false;
        candidate.seekPending = true;
        pauseForData(candidate);
      }
      if (videoCleanup) {
        candidate.seekVideoCleanup = videoCleanup;
        try { await videoCleanup; }
        finally { if (candidate.seekVideoCleanup === videoCleanup) candidate.seekVideoCleanup = null; }
      }
      ensureBuffer(candidate);
      publishState();
    }
    async function seek() {
      const candidate = session;
      if (!candidate || !sessionIsCurrent(candidate) || !candidate.tracks.length) return;
      if (candidate.videoSplice) await candidate.videoSplice.catch(() => {});
      if (!sessionIsCurrent(candidate)) return;
      const target = Number(video.currentTime) || 0;
      if (candidate.internalSeekTarget !== null && Math.abs(target - candidate.internalSeekTarget) < 0.25) {
        candidate.internalSeekTarget = null;
        return;
      }
      if (candidate.tracks.every((track) => !(target < track.switchStart) && isBufferedAt(track.sourceBuffer, target))) {
        note("seek inside buffer", `to ${target.toFixed(1)}`);
        ensureBuffer(candidate);
        return;
      }
      seekReloads += 1;
      seekStartedAt = seekRequestedAt || performance.now();
      note("seek outside the buffer", target.toFixed(1));
      const restarting = target < 1 && (video.ended || performance.now() - endedAt < 2000);
      if (!restarting && candidate.mediaSource.readyState !== "closed") {
        await seekWithinSession(candidate, target);
        return;
      }
      await startSession(selectedVideo, {
        time: target,
        resume: wantsToPlay() || restarting,
        volume: video.volume,
        muted: video.muted,
        playbackRate: video.playbackRate
      });
    }
    function scheduleSeek() {
      const candidate = session;
      const target = Number(video.currentTime) || 0;
      if (candidate && sessionIsCurrent(candidate) && !candidate.playbackActivated && candidate.metadataAt
        && performance.now() - candidate.metadataAt < 250 && candidate.restoreUndoneAt !== candidate.metadataAt
        && nativeRestore.time && Math.abs(target - nativeRestore.time) < 1 && Math.abs(target - candidate.startTime) >= 0.5) {
        candidate.restoreUndoneAt = candidate.metadataAt;
        nativeRestoresUndone += 1;
        note("native restore undone", `${target.toFixed(1)} -> ${candidate.startTime.toFixed(1)}`);
        setCurrentTimeInternal(candidate, candidate.startTime);
        if (!candidate.resumeWanted && !elementPaused()) pauseElement();
        return;
      }
      seekRequestedAt = performance.now();
      clearTimeout(seekTimer);
      seekTimer = setTimeout(() => {
        seekTimer = null;
        seek().catch((error) => { if (session && sessionIsCurrent(session)) fatal(session, error); });
      }, 140);
    }
    video.addEventListener("loadedmetadata", () => { if (session) session.metadataAt = performance.now(); }, { signal: eventController.signal });
    video.addEventListener("seeking", scheduleSeek, { signal: eventController.signal });
    video.addEventListener("timeupdate", () => {
      ensureBuffer();
      const candidate = session;
      if (candidate && sessionIsCurrent(candidate) && candidate.playbackActivated && candidate.tracks.length && core.normalizeSettings(getSettings()).autoConcurrency) {
        const current = Number(video.currentTime) || 0;
        const ahead = Math.max(0, Math.min(...candidate.tracks.map((track) => bufferedEndAt(track.sourceBuffer, current))) - current);
        downloaderFactory.autoConcurrency?.buffer(ahead, !elementPaused() && !video.seeking);
      }
    }, { signal: eventController.signal });
    video.addEventListener("waiting", () => {
      const candidate = session;
      note("waiting", candidate?.playbackActivated ? "after start" : "before start");
      if (candidate && sessionIsCurrent(candidate) && candidate.playbackActivated) {
        candidate.startupWaitingEvents += 1;
        const recoveryTarget = Math.min(STARTUP_BUFFER_MAX_SECONDS, Math.max(STARTUP_RECOVERY_SECONDS, candidate.startupTargetSeconds + 2));
        const dataMissing = !waitIsOver(candidate, recoveryTarget);
        if (dataMissing && !video.seeking && !elementPaused() && core.normalizeSettings(getSettings()).autoConcurrency) downloaderFactory.autoConcurrency?.stall("Playback stalled");
        if (seekSettledAt && performance.now() - seekSettledAt < 15000 && !video.seeking) stallsAfterSeek += 1;
        if (performance.now() - candidate.playbackActivatedAt <= STARTUP_PROTECTION_MS && !candidate.recovering && !video.seeking && dataMissing) {
          candidate.recovering = true;
          candidate.resumeWanted = true;
          candidate.playAttempted = false;
          candidate.recoveryTargetSeconds = recoveryTarget;
          pauseForData(candidate);
        }
        ensureBuffer(candidate);
      }
    }, { signal: eventController.signal });
    const changesIntent = (candidate) => (candidate.playbackActivated ? candidate.recovering : viewerActed());
    video.addEventListener("play", () => {
      const candidate = session;
      if (candidate && sessionIsCurrent(candidate) && changesIntent(candidate)) candidate.resumeWanted = true;
    }, { signal: eventController.signal });
    video.addEventListener("pause", () => {
      const candidate = session;
      if (!candidate || !sessionIsCurrent(candidate)) return;
      if (candidate.takeoverPause) candidate.takeoverPause = false;
      else if (candidate.ownPauses > 0) candidate.ownPauses -= 1;
      else if (changesIntent(candidate)) {
        candidate.resumeWanted = false;
        candidate.viewerPaused = true;
      }
    }, { signal: eventController.signal });
    video.addEventListener("loadstart", () => {
      const candidate = session;
      if (!candidate) return;
      const pauseDropped = candidate.takeoverPause;
      candidate.takeoverPause = false;
      if (pauseDropped && sessionIsCurrent(candidate) && video.src === candidate.objectUrl && !candidate.resumeWanted && elementPaused()) {
        candidate.ownPauses += 1;
        video.dispatchEvent(new Event("pause"));
      }
    }, { signal: eventController.signal });
    for (const name of ["play", "pause", "seeked"]) video.addEventListener(name, noteViewer, { signal: eventController.signal });
    video.addEventListener("playing", clearNativeErrorOverlay, { signal: eventController.signal });
    video.addEventListener("playing", () => note("playing"), { signal: eventController.signal });
    video.addEventListener("ended", () => {
      endedAt = performance.now();
      publishState({ playerState: "ended", bufferedAhead: 0 });
    }, { signal: eventController.signal });
    function wantsToPlay() {
      const candidate = session;
      if (candidate?.externalSourceDetected) return lastSeen.playing;
      if (candidate && sessionIsCurrent(candidate) && (!candidate.playbackActivated || candidate.recovering)) return Boolean(candidate.resumeWanted);
      return !elementPaused();
    }
    function playbackPosition() {
      const candidate = session;
      if (candidate?.externalSourceDetected) return lastSeen.time;
      const current = Number(video.currentTime) || 0;
      return current === 0 && candidate && sessionIsCurrent(candidate) && !candidate.playbackActivated ? candidate.startTime : current;
    }
    function noteViewer() {
      const candidate = session;
      if (!candidate || !sessionIsCurrent(candidate) || video.src !== candidate.objectUrl) return;
      lastSeen.time = playbackPosition();
      lastSeen.playing = wantsToPlay();
    }
    function playbackState() {
      return {
        time: playbackPosition(),
        resume: wantsToPlay(),
        volume: video.volume,
        muted: video.muted,
        playbackRate: video.playbackRate || 1
      };
    }
    function deadlineOf(representation) {
      try { return Number(new URL(representationUrl(representation)).searchParams.get("deadline")) || 0; }
      catch (_error) { return 0; }
    }
    function namesOlderAddresses(playinfo) {
      const listed = (item) => {
        const dash = dashBody(item)?.dash;
        return [...(dash?.video || []), ...(dash?.audio || []), ...[].concat(dash?.dolby?.audio || [], dash?.flac?.audio || [])];
      };
      const known = [...listed(currentPlayinfo), selectedVideo, selectedAudio].filter(Boolean);
      return listed(playinfo).some((item) => {
        const deadline = deadlineOf(item);
        return deadline > 0 && known.some((other) => sameRepresentation(other, item) && deadline < deadlineOf(other));
      });
    }
    function refreshRepresentationUrls(target, source) {
      if (!target || !source || target === source) return;
      if (deadlineOf(source) < deadlineOf(target)) return;
      for (const key of ["baseUrl", "base_url", "backupUrl", "backup_url", "backup_url_list"]) {
        if (source[key] !== undefined) target[key] = source[key];
      }
    }
    function urlDeadlineSeconds() {
      let earliest = 0;
      for (const representation of [selectedVideo, selectedAudio]) {
        const deadline = deadlineOf(representation);
        if (deadline > 0 && (!earliest || deadline < earliest)) earliest = deadline;
      }
      return earliest;
    }
    let ownedPaths = { dash: null, paths: new Set() };
    function ownsMediaUrl(url) {
      const dash = selection?.dash;
      if (ownedPaths.dash !== dash) {
        const paths = new Set();
        for (const representation of [].concat(dash?.video || [], dash?.audio || [], dash?.dolby?.audio || [], dash?.flac?.audio || [])) {
          const addresses = [representationUrl(representation)].concat(representation?.backupUrl || representation?.backup_url || representation?.backup_url_list || []);
          for (const address of addresses) {
            try { if (address) paths.add(new URL(String(address)).pathname); } catch (_error) {}
          }
        }
        ownedPaths = { dash, paths };
      }
      try { return ownedPaths.paths.has(new URL(String(url), root.location?.href).pathname); }
      catch (_error) { return false; }
    }
    async function updatePlayinfo(playinfo) {
      if (destroyed) return;
      const next = selectRepresentations(playinfo, preferredQuality, preferredCodec, preferredAudio, autoQuality, preferredQuality ? 0 : Number(selectedVideo?.id) || 0);
      if (playinfo !== currentPlayinfo && namesOlderAddresses(playinfo)) return;
      currentPlayinfo = playinfo;
      selection = next;
      await applySelection();
    }
    async function applySelection() {
      const candidate = session;
      const { preferred: nextVideo, audio } = selection;
      const audioChanged = !sameRepresentation(selectedAudio, audio);
      if (!audioChanged) refreshRepresentationUrls(selectedAudio, audio);
      const playing = sameRepresentation(selectedVideo, nextVideo);
      if (playing) refreshRepresentationUrls(selectedVideo, nextVideo);
      const request = candidate?.qualityRequest;
      if (request) {
        if (!audioChanged && sameRepresentation(request.representation, nextVideo)) {
          refreshRepresentationUrls(request.representation, nextVideo);
          return request.work;
        }
        candidate.qualityRequest = null;
        request.controller.abort(new DOMException("Quality request superseded", "AbortError"));
      }
      if (candidate?.videoSplice) {
        await candidate.videoSplice.catch(() => {});
        if (sessionIsCurrent(candidate)) return applySelection();
        return;
      }
      if (!audioChanged && playing) return;
      const track = candidate?.tracks[0];
      if (core.normalizeSettings(getSettings()).smoothQualitySwitch
        && !audioChanged && Number(selectedVideo?.id) !== Number(nextVideo?.id)
        && track && candidate.playbackActivated && sessionIsCurrent(candidate)
        && !candidate.fatal && candidate.mediaSource.readyState !== "closed"
        && (mimeFor(selectedVideo, "video") === mimeFor(nextVideo, "video") || typeof track.sourceBuffer.changeType === "function")) {
        return requestVideoSwitch(candidate, track, nextVideo);
      }
      await startSession(nextVideo, playbackState());
    }
    async function setQuality(quality) {
      const wanted = Math.max(0, Math.trunc(Number(quality)) || 0);
      if (destroyed || wanted === preferredQuality) return;
      preferredQuality = wanted;
      await updatePlayinfo(currentPlayinfo);
    }
    async function setAutoQuality(quality) {
      const wanted = Math.max(0, Math.trunc(Number(quality)) || 0);
      if (destroyed || wanted === autoQuality) return;
      autoQuality = wanted;
      if (preferredQuality) return;
      await updatePlayinfo(currentPlayinfo);
    }
    async function setCodec(codec) {
      const wanted = normalizeCodec(codec);
      if (destroyed || wanted === preferredCodec) return;
      preferredCodec = wanted;
      await updatePlayinfo(currentPlayinfo);
    }
    function destroy({ resumeNative = true, handBack = null } = {}) {
      if (destroyed) return;
      const state = playbackState();
      const time = playbackPosition() || original.currentTime;
      destroyed = true;
      releaseElement();
      clearTimeout(seekTimer);
      eventController.abort();
      sourceObserver.disconnect();
      if (session) disposeSession(session, true);
      delete video.dataset.btrMediaEngine;
      delete options.container.dataset.btrMseActive;
      if (resumeNative && typeof handBack === "function" && handBack(video, time, state.resume)) {
        rememberNativeRestore(restoreKey, time);
        return;
      }
      if (resumeNative && original.src) {
        rememberNativeRestore(restoreKey, time);
        video.src = original.src;
        video.volume = original.volume;
        video.muted = original.muted;
        video.playbackRate = state.playbackRate;
        video.load();
        try { video.currentTime = time; } catch (_error) {}
        if (!state.resume) return;
        const play = () => {
          clearTimeout(giveUp);
          video.removeEventListener("canplay", play);
          video.play().catch(() => {});
        };
        const giveUp = setTimeout(() => video.removeEventListener("canplay", play), 15000);
        video.addEventListener("canplay", play);
      } else if (resumeNative && original.srcAttribute !== null) {
        video.setAttribute("src", original.srcAttribute);
        video.load();
      }
    }
    if (!document.getElementById("__btr_native_mse_style__")) {
      const style = document.createElement("style");
      style.id = "__btr_native_mse_style__";
      style.textContent = `
        [data-btr-mse-active="true"] .bpx-player-error-wrap,
        [data-btr-mse-active="true"] .bpx-player-error-panel,
        [data-btr-retaking="true"] .bpx-player-error-wrap,
        [data-btr-retaking="true"] .bpx-player-error-panel{display:none!important}
      `;
      (document.head || document.documentElement).append(style);
    }
    sourceObserver.observe(video, { attributes: true, attributeFilter: ["src"] });
    const hasInitialTime = options.initialTime !== undefined && Number.isFinite(Number(options.initialTime));
    const initialTime = hasInitialTime
      ? Math.max(0, Number(options.initialTime))
      : original.currentTime;
    const initialResume = options.initialResume !== undefined
      ? Boolean(options.initialResume)
      : !original.wasPaused || (original.currentTime < 1 && options.autoplay !== false);
    lastSeen.time = initialTime;
    lastSeen.playing = initialResume;
    startSession(selectedVideo, {
      time: initialTime,
      forceTime: hasInitialTime,
      resume: initialResume,
      volume: original.volume,
      muted: original.muted,
      playbackRate: original.playbackRate || 1
    }).catch((error) => { if (session) fatal(session, error); });
    return Object.freeze({
      applySettings() { ensureBuffer(); },
      wantsToPlay,
      playbackPosition,
      destroy,
      setCodec,
      setQuality,
      setAutoQuality,
      updatePlayinfo,
      urlDeadlineSeconds,
      ownsMediaUrl,
      playableQualities: () => selection.videos.map((item) => ({ id: Number(item.id) || 0, bandwidth: Number(item.bandwidth) || 0 })).filter((item) => item.id),
      video,
      getDebug: () => ({
        version: "2026.12.9.1",
        architecture: "bilibili-native-ui-progressive-mse-0.8-core",
        quality: qualityLabel(presentedVideo()),
        qualityId: Number(presentedVideo()?.id) || 0,
        qualitySwitching: Boolean(session?.qualityRequest || session?.videoSplice || session?.qualityBoundary),
        qualities: [...new Set((selection.dash?.video || []).map((item) => Number(item?.id) || 0).filter(Boolean))].sort((a, b) => b - a),
        elementPaused: elementPaused(),
        preferredQuality,
        autoQuality,
        preferredCodec,
        preferredAudio,
        codecFailuresBlocked: codecFailures.blocked,
        sessionStarts,
        codec: codecFamily(presentedVideo()),
        width: Number(presentedVideo()?.width) || 0,
        height: Number(presentedVideo()?.height) || 0,
        frameRate: frameRate(presentedVideo()),
        videoType: mimeFor(presentedVideo(), "video"),
        audioType: mimeFor(selection.audio, "audio"),
        videoBandwidth: Number(selectedVideo?.bandwidth) || 0,
        videoKbpsAhead: kbpsAhead(session?.tracks?.find((track) => track.kind === "video"), Number(video.currentTime) || session?.startTime || 0),
        audioBandwidth: Number(selection.audio?.bandwidth) || 0,
        currentTime: Number(video.currentTime) || 0,
        mediaSourceState: session?.mediaSource?.readyState || "closed",
        playbackActivated: Boolean(session?.playbackActivated),
        resumeWanted: Boolean(session?.resumeWanted),
        sessionStartTime: session?.startTime || 0,
        startupBufferSeconds: session?.startupTargetSeconds || 0,
        startupWaitingEvents: session?.startupWaitingEvents || 0,
        bufferAheadLimit: session?.bufferAheadLimit || 0,
        reserve: session?.tracks?.length ? {
          seconds: Math.round([...(session.tracks.find((track) => track.kind === "video")?.ready || [])]
            .reduce((sum, index) => sum + (Number(session.tracks.find((track) => track.kind === "video").sidx.segments[index]?.durationSeconds) || 0), 0) * 10) / 10,
          bytes: reserveBytes(session),
          limitBytes: reserveLimitBytes()
        } : null,
        uiBufferLimit,
        urlDeadline: urlDeadlineSeconds(),
        nativeLeftoversSuppressed: nativeLeftovers.suppressed,
        lastNativeLeftover: nativeLeftovers.last,
        progressiveAppends: session?.progressiveAppends || 0,
        underflowRebuffers: session?.underflowRebuffers || 0,
        seekReloads,
        nativeRestoresUndone,
        lastSeekMs: Math.round(lastSeekMs),
        stallsAfterSeek,
        timeline: timeline.slice(),
        tracks: (session?.tracks || []).map((track) => ({ kind: track.kind, nextIndex: track.nextIndex, segments: track.sidx.segments.length }))
      })
    });
  }
  installBufferedShim();
  installNativeErrorGuard();
  installMediaSourceWatch();
  installCodecFailureGuard();
  root.__BILI_NATIVE_MSE_PLAYER_FACTORY__ = Object.freeze({ createNativePlayer, playbackDeadlineAt, qualityLabel, selectRepresentations });
})(globalThis);
(function installNativeRangeTransport(root) {
  "use strict";
  const core = root.__BILI_RANGE_CORE__;
  if (root.__BILI_NATIVE_RANGE_PLAYER_FACTORY__) return;
  const resolvers = root.__BILI_CDN_RESOLVER_FACTORY__;
  const downloaders = root.__BILI_IDM_DOWNLOADER_FACTORY__;
  if (!core || !resolvers || !downloaders || !root.fetch || !root.XMLHttpRequest) return;
  const nativeFetch = root.fetch.bind(root);
  let active = null;
  let passthroughFetch = nativeFetch;
  const MEMORY_LIMIT_BYTES = 256 * 1024 * 1024;
  function nativeCore(video) {
    const wrapper = root.player?.__core?.(), dash = wrapper?.getCorePlayer?.();
    if (!dash || dash.getVideoElement?.() !== video) return null;
    if (![video.requestVideoFrameCallback, wrapper.fire, wrapper.getQualityChangedData,
      dash.on, dash.off, dash.getQualityFor].every(method => typeof method === "function")) {
      throw new Error("Native player API incompatible");
    }
    return dash;
  }
  function holdPeerLoading(wrapper, dash, held) {
    if (typeof dash.setUseNC !== "function" && typeof dash.setUseP2P !== "function") return held;
    let next = held;
    if (next?.dash !== dash) {
      const strategy = wrapper?.components?.ncDisableStrategy;
      next = { dash, nc: strategy?.isUseNC, p2p: strategy?.isUseP2P };
    }
    let applied = false;
    try { if (typeof dash.setUseNC === "function") { dash.setUseNC(false); applied = true; } } catch (_error) {}
    try { if (typeof dash.setUseP2P === "function") { dash.setUseP2P(false); applied = true; } } catch (_error) {}
    return applied ? next : held;
  }
  function releasePeerLoading(held) {
    if (!held) return;
    try {
      if (typeof held.nc === "boolean") held.dash.setUseNC?.(held.nc);
      if (typeof held.p2p === "boolean") held.dash.setUseP2P?.(held.p2p);
    } catch (_error) {}
  }
  function nativeSwitchPending() {
    try {
      const quality = root.player?.getQuality?.();
      const current = Number(quality?.nowQ), target = Number(quality?.newQ);
      return Number.isFinite(current) && Number.isFinite(target) && current > 0 && target > 0 && current !== target;
    } catch (_error) { return false; }
  }
  function attachQualityGuard(dash, video, note, unavailable) {
    const records = new Map();
    let disposed = false;
    const fail = error => {
      release();
      note("native quality guard unavailable", String(error?.message || error));
      unavailable(error);
    };
    const protect = fn => (...args) => {
      if (disposed) return;
      try { return fn(...args); }
      catch (error) { fail(error); }
    };
    const clear = record => {
      record.pending = null;
      clearTimeout(record.timer);
      if (record.frame) video.cancelVideoFrameCallback?.(record.frame);
      record.frame = 0;
    };
    const restore = record => {
      clear(record);
      if (record.buffer.getIsBufferingCompleted === record.wrapped) record.buffer.getIsBufferingCompleted = record.original;
    };
    function oldFuture(record) {
      const model = record.processor.getFragmentModel?.(), target = dash.getQualityFor(record.processor.getType());
      const history = model?.getRequests?.({ state: "executed", type: "MediaSegment" }) || [];
      return history.some(request => request && request.quality !== target && request.startTime > video.currentTime
        && model.getRequests({ state: "executed", time: request.startTime + request.duration / 2, threshold: 0 })?.[0] === request);
    }
    function finishSource() {
      const source = [...records.values()][0]?.buffer.getMediaSource?.();
      if (disposed || source?.readyState !== "open" || source.sourceBuffers.length !== records.size) return;
      if ([...records.values()].every(record => record.buffer.getMediaSource?.() === source
        && record.buffer.getIsBufferingCompleted() && !record.processor.getFragmentModel?.()?.getLoadingRequests?.().length)
        && [...source.sourceBuffers].every(buffer => !buffer.updating)) source.endOfStream();
    }
    function resumeFuture(record) {
      if (disposed || dash.getFastSwitchEnabled?.() === false) return;
      const processor = record.processor, scheduler = processor.getScheduleController();
      if (scheduler.isStarted()) return;
      const target = dash.getQualityFor(processor.getType());
      const duration = processor.getRepresentationInfoForQuality?.(target)?.fragmentDuration || 5;
      const offsets = dash.getFastSwitchQnV2Enabled?.() ? [1, 1.5] : [1.5];
      const due = offsets.some(offset => {
        const request = processor.getFragmentModel?.()?.getRequests?.({ state: "executed", time: video.currentTime + duration * offset, threshold: 0 })?.[0];
        return request?.type === "MediaSegment" && request.quality !== target;
      });
      if (due) { scheduler.start(); note("native future replacement resumed", processor.getType()); }
    }
    function observe(event) {
      const buffer = event.sender, processor = buffer?.getStreamProcessor?.(), type = processor?.getType?.();
      if (type !== "video" && type !== "audio") return;
      if (typeof buffer.getIsBufferingCompleted !== "function" || typeof processor.getScheduleController !== "function") {
        throw new Error("Native buffer API incompatible");
      }
      const scheduler = processor.getScheduleController();
      if (typeof scheduler?.isStarted !== "function" || typeof scheduler.start !== "function") throw new Error("Native scheduler API incompatible");
      const previous = records.get(type);
      if (previous?.processor === processor) {
        queueMicrotask(protect(() => { if (records.get(type) === previous) { resumeFuture(previous); finishSource(); } }));
        return;
      }
      if (previous) restore(previous);
      const record = { buffer, processor, original: buffer.getIsBufferingCompleted, pending: null, frame: 0 };
      record.wrapped = function () {
        const completed = record.original.call(this);
        if (!completed) return false;
        try { return !record.pending && !oldFuture(record); }
        catch (error) { fail(error); return completed; }
      };
      buffer.getIsBufferingCompleted = record.wrapped;
      records.set(type, record);
    }
    function requested(event) {
      const record = records.get(event.mediaType);
      if (!record || !Number.isInteger(event.newQuality)) return;
      clear(record);
      record.pending = event;
      record.timer = setTimeout(() => clear(record), 21000);
      const processor = record.processor;
      queueMicrotask(protect(() => {
        if (record.pending !== event) return;
        const scheduler = processor.getScheduleController();
        if (!scheduler.isStarted()) { scheduler.start(); note("native stopped scheduler resumed", event.mediaType); }
      }));
      const wrapper = root.player?.__core?.();
      if (event.mediaType !== "video" || !video.requestVideoFrameCallback || typeof wrapper?.fire !== "function"
        || typeof wrapper.getQualityChangedData !== "function") return;
      const at = time => processor.getFragmentModel?.()?.getRequests?.({ state: "executed", time, threshold: 0 })
        ?.find(request => request?.type === "MediaSegment");
      const target = processor.getMediaInfo?.()?.bitrateList?.[event.newQuality];
      if (!target) return;
      let frames = 0, switching = null;
      const confirm = (_now, metadata) => {
        record.frame = 0;
        if (disposed || record.pending !== event || wrapper.getCorePlayer() !== dash) return;
        const current = wrapper.qnSwitchingInfo?.video, request = at(metadata.mediaTime);
        if (!current?.switching || current.qn !== event.newQuality || typeof current.listener !== "function"
          || (switching && switching !== current)) return;
        switching = current;
        frames = request?.quality === event.newQuality && video.videoWidth === target.width
          && video.videoHeight === target.height ? frames + 1 : 0;
        if (frames < 2) { record.frame = video.requestVideoFrameCallback(protect(confirm)); return; }
        const rendered = { type: "qualityChangeRendered", mediaType: "video", oldQuality: event.oldQuality, newQuality: event.newQuality,
          index: request.index, requestType: request.type, isMediaSegment: true };
        wrapper.fire("qualityChangeRendered", wrapper.getQualityChangedData(rendered));
        current.listener(rendered);
        clear(record);
        note("native already-rendered quality confirmed", `${target.width}x${target.height} / 2 decoded frames`);
      };
      record.frame = video.requestVideoFrameCallback(protect(confirm));
    }
    function rendered(event) {
      const record = records.get(event.mediaType);
      if (record?.pending?.newQuality === event.newQuality) clear(record);
    }
    const handlers = { bufferLevelUpdated: protect(observe), qualityChangeRequested: protect(requested), qualityChangeRendered: protect(rendered) };
    try {
      for (const [name, handler] of Object.entries(handlers)) dash.on(name, handler);
    } catch (error) {
      release();
      throw error;
    }
    function release() {
      if (disposed) return;
      disposed = true;
      for (const [name, handler] of Object.entries(handlers)) {
        try { dash.off(name, handler); } catch (_error) {   }
      }
      for (const record of records.values()) {
        try { restore(record); } catch (_error) {   }
      }
      records.clear();
    }
    return release;
  }
  function planRequest(url, method, headers, credentials) {
    const owner = active;
    if (!owner || owner.disposed || !owner.settings().enabled || method !== "GET"
      || credentials === "include" || !core.isBilibiliMediaUrl(url)) return null;
    if ([...headers.keys()].some(name => !["range", "accept"].includes(name))) return null;
    const range = core.parseRangeHeader(headers.get("range"));
    if (!range || !Number.isSafeInteger(range.length)) return null;
    const track = owner.track(url);
    if (!track || !owner.sampleQuality()) return null;
    if (track.kind === "audio" && owner.settings().audioAcceleration === false) return null;
    if (nativeSwitchPending()) owner.nativeSwitchRequest();
    return { owner, url, range, track };
  }
  async function download(plan, signal, progress = () => {}) {
    const { owner, range, track } = plan;
    if (signal?.aborted) throw signal.reason;
    if (owner.disposed) throw new DOMException("Acceleration task stopped", "AbortError");
    const file = fileKey(plan.url);
    const kept = owner.memory.get(file, range.start, range.end);
    if (kept) {
      await null;
      if (signal?.aborted) throw signal.reason;
      if (owner.disposed) throw new DOMException("Acceleration task stopped", "AbortError");
      progress(range.length, kept.total);
      if (track.warmEnd || range.length > 64 * 1024) track.warmEnd = range.end + 1;
      owner.remembered(track, range.length);
      return { bytes: kept.bytes, headers: rangeHeaders(track, range, kept.total) };
    }
    const controller = new AbortController();
    const cancel = () => controller.abort(signal.reason);
    signal?.addEventListener("abort", cancel, { once: true });
    owner.jobs.add(controller);
    track.jobs?.add(controller);
    let received = 0, total = null;
    const chunks = [];
    const following = Boolean(track.warmEnd) && range.start === track.warmEnd;
    try {
      const result = await owner.downloader.downloadRange(range, owner.resolver(plan.url, track), {
        signal: controller.signal, parallel: true, startup: !following, kind: track.kind,
        onOrderedChunk(bytes, piece, fileTotal) {
          if (controller.signal.aborted) throw controller.signal.reason;
          if (piece.start !== range.start + received || bytes.byteLength !== piece.length
            || !Number.isSafeInteger(fileTotal) || fileTotal <= range.end
            || (total !== null && total !== fileTotal)) throw new Error("Media range check failed");
          total = fileTotal;
          chunks.push(bytes);
          received += bytes.byteLength;
          progress(received, total);
        }
      });
      if (controller.signal.aborted) throw controller.signal.reason;
      if (received !== range.length || result.total !== total) throw new Error("Media range length mismatch");
      const bytes = core.concatChunks(chunks, received);
      if (track.warmEnd || range.length > 64 * 1024) track.warmEnd = range.end + 1;
      owner.memory.put(file, range.start, bytes, total);
      owner.delivered(track, result);
      return { bytes, headers: rangeHeaders(track, range, total) };
    } catch (error) {
      track.warmEnd = 0;
      if (!controller.signal.aborted && !owner.disposed) owner.failed(error, track);
      throw controller.signal.aborted ? controller.signal.reason : error;
    } finally {
      controller.abort();
      signal?.removeEventListener("abort", cancel);
      owner.jobs.delete(controller);
      track.jobs?.delete(controller);
    }
  }
  function rangeHeaders(track, range, total) {
    return new Headers({
      "Content-Type": track.representation.mimeType || track.representation.mime_type || `${track.kind}/mp4`,
      "Content-Length": String(range.length), "Content-Range": `bytes ${range.start}-${range.end}/${total}`,
      "Accept-Ranges": "bytes"
    });
  }
  function fileKey(url) {
    try { const path = new URL(url).pathname; return path.slice(path.lastIndexOf("/") + 1); }
    catch (_error) { return String(url); }
  }
  function responseURL(response, url) {
    const clone = response.clone.bind(response);
    Object.defineProperties(response, {
      url: { value: url },
      clone: { value: () => responseURL(clone(), url) }
    });
    return response;
  }
  function interceptedFetch(input, init) {
    const url = input instanceof Request ? input.url : String(input);
    const method = String(init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (!active || method !== "GET" || !core.isBilibiliMediaUrl(url)) return passthroughFetch(input, init);
    let request;
    try { request = new Request(input instanceof Request ? input : new URL(String(input), root.location.href), init); }
    catch (_error) { return passthroughFetch(input, init); }
    const plan = request.mode === "no-cors" || request.integrity ? null
      : planRequest(request.url, request.method, request.headers, request.credentials);
    if (!plan) return passthroughFetch(input, init);
    return download(plan, request.signal).then(({ bytes, headers }) => {
      if (request.signal.aborted) throw request.signal.reason;
      return responseURL(new Response(bytes, { status: 206, statusText: "Partial Content", headers }), request.url);
    });
  }
  const proto = root.XMLHttpRequest.prototype;
  let nativeOpen, nativeSend, nativeAbort, nativeSetHeader, nativeGetHeader, nativeGetHeaders;
  const requests = new WeakMap();
  const fields = ["readyState", "status", "statusText", "response", "responseText", "responseURL"];
  function emit(xhr, type, progress) {
    xhr.dispatchEvent(progress ? new ProgressEvent(type, progress) : new Event(type));
  }
  function restore(xhr, entry) {
    if (!entry?.synthetic) return;
    for (const key of fields) {
      const descriptor = entry.descriptors[key];
      if (descriptor) Object.defineProperty(xhr, key, descriptor);
      else delete xhr[key];
    }
    entry.synthetic = false;
  }
  function isCurrent(xhr, entry) { return requests.get(xhr) === entry && entry.sending; }
  function finish(xhr, entry, type) {
    if (!isCurrent(xhr, entry)) return;
    clearTimeout(entry.timer);
    entry.sending = false;
    entry.state = 4;
    emit(xhr, "readystatechange");
    if (requests.get(xhr) !== entry || entry.state !== 4) return;
    const progress = { lengthComputable: type === "load", loaded: entry.body?.byteLength || 0, total: entry.body?.byteLength || 0 };
    emit(xhr, type, progress);
    if (requests.get(xhr) === entry) emit(xhr, "loadend", progress);
  }
  const patchedOpen = function (method, url, async = true, ...rest) {
    const previous = requests.get(this);
    requests.delete(this);
    if (previous) {
      previous.sending = false;
      clearTimeout(previous.timer);
      previous.controller?.abort();
      restore(this, previous);
    }
    const result = nativeOpen.call(this, method, url, async, ...rest);
    requests.set(this, { method: String(method).toUpperCase(), url: new URL(String(url), root.location.href).href,
      async: async !== false, headers: new Headers(), authenticated: rest.some(value => value != null), sending: false, synthetic: false });
    return result;
  };
  const patchedSetRequestHeader = function (name, value) {
    const entry = requests.get(this);
    if (entry?.synthetic) throw new DOMException("Call open() before sending again", "InvalidStateError");
    const result = nativeSetHeader.call(this, name, value);
    entry?.headers.append(name, value);
    return result;
  };
  const patchedGetResponseHeader = function (name) {
    const entry = requests.get(this);
    return entry?.synthetic ? (entry.state >= 2 ? entry.responseHeaders.get(name) : null) : nativeGetHeader.call(this, name);
  };
  const patchedGetAllResponseHeaders = function () {
    const entry = requests.get(this);
    return entry?.synthetic ? (entry.state >= 2 ? [...entry.responseHeaders].map(([key, value]) => `${key}: ${value}\r\n`).join("") : "") : nativeGetHeaders.call(this);
  };
  const patchedAbort = function () {
    const entry = requests.get(this);
    if (!entry?.synthetic) return nativeAbort.call(this);
    entry.status = 0; entry.statusText = ""; entry.responseUrl = ""; entry.body = null; entry.responseHeaders = new Headers();
    if (entry.sending) {
      entry.controller.abort();
      finish(this, entry, "abort");
    }
    if (requests.get(this) === entry && !entry.sending) entry.state = 0;
  };
  const patchedSend = function (body) {
    const entry = requests.get(this);
    if (entry?.synthetic) throw new DOMException("Call open() before sending again", "InvalidStateError");
    if (this.readyState !== 1) return nativeSend.call(this, body);
    const plan = entry?.async && !entry.authenticated && body == null && this.responseType === "arraybuffer"
      ? planRequest(entry.url, entry.method, entry.headers, this.withCredentials ? "include" : "same-origin") : null;
    if (!plan) return nativeSend.call(this, body);
    entry.sending = true; entry.synthetic = true; entry.state = 1;
    entry.status = 0; entry.statusText = ""; entry.body = null; entry.responseUrl = "";
    entry.responseHeaders = new Headers(); entry.controller = new AbortController();
    entry.descriptors = Object.fromEntries(fields.map(key => [key, Object.getOwnPropertyDescriptor(this, key)]));
    Object.defineProperties(this, {
      readyState: { configurable: true, get: () => entry.state },
      status: { configurable: true, get: () => entry.status },
      statusText: { configurable: true, get: () => entry.statusText },
      response: { configurable: true, get: () => entry.state === 4 ? entry.body : null },
      responseText: { configurable: true, get() { throw new DOMException("arraybuffer response", "InvalidStateError"); } },
      responseURL: { configurable: true, get: () => entry.responseUrl }
    });
    if (this.timeout > 0) entry.timer = setTimeout(() => {
      if (!isCurrent(this, entry)) return;
      entry.controller.abort();
      entry.status = 0; entry.statusText = ""; entry.responseUrl = ""; entry.responseHeaders = new Headers();
      finish(this, entry, "timeout");
    }, this.timeout);
    emit(this, "loadstart", { lengthComputable: false, loaded: 0, total: 0 });
    if (!isCurrent(this, entry)) return;
    entry.loaded = 0;
    const reportProgress = (received, total) => {
      if (!isCurrent(this, entry)) return;
      if (entry.state === 1) {
        entry.status = 206; entry.statusText = "Partial Content"; entry.responseUrl = entry.url;
        entry.responseHeaders = new Headers({ "content-range": `bytes ${plan.range.start}-${plan.range.end}/${total}`, "content-length": String(plan.range.length), "content-type": plan.track.representation.mimeType || plan.track.representation.mime_type || `${plan.track.kind}/mp4` });
        entry.state = 2; emit(this, "readystatechange");
      }
      if (!isCurrent(this, entry) || received <= entry.loaded) return;
      entry.loaded = received;
      entry.state = 3; emit(this, "readystatechange");
      if (isCurrent(this, entry)) emit(this, "progress", { lengthComputable: true, loaded: received, total: plan.range.length });
    };
    download(plan, entry.controller.signal, reportProgress).then(result => {
      if (!isCurrent(this, entry)) return;
      entry.responseHeaders = result.headers; entry.responseUrl = entry.url;
      entry.body = result.bytes.buffer;
      finish(this, entry, "load");
    }).catch(() => {
      if (!isCurrent(this, entry)) return;
      entry.status = 0; entry.statusText = ""; entry.responseUrl = ""; entry.body = null; entry.responseHeaders = new Headers();
      finish(this, entry, "error");
    });
  };
  let intercepting = false;
  function installInterception() {
    if (intercepting) return;
    intercepting = true;
    passthroughFetch = root.fetch.bind(root);
    nativeOpen = proto.open;
    nativeSend = proto.send;
    nativeAbort = proto.abort;
    nativeSetHeader = proto.setRequestHeader;
    nativeGetHeader = proto.getResponseHeader;
    nativeGetHeaders = proto.getAllResponseHeaders;
    root.fetch = interceptedFetch;
    proto.open = patchedOpen;
    proto.setRequestHeader = patchedSetRequestHeader;
    proto.getResponseHeader = patchedGetResponseHeader;
    proto.getAllResponseHeaders = patchedGetAllResponseHeaders;
    proto.abort = patchedAbort;
    proto.send = patchedSend;
  }
  function createNativePlayer(options) {
    const video = options.container.querySelector("video");
    if (!video) throw new Error("Bilibili's native video element not found");
    installInterception();
    if (active) active.destroy();
    let tracks = [], lastVideo = null, lastAudio = null;
    let delivered = 0, failures = 0, nativeSwitchRequests = 0, remembered = 0, rememberedBytes = 0;
    let qualityState = "", guardedDash = null, releaseGuard = null;
    let coreWaitStarted = null, coreWaitTimer = null, peers = null;
    const cache = new Map(), jobs = new Set(), timeline = [];
    const memory = core.createRangeCache(MEMORY_LIMIT_BYTES);
    let lastError = "";
    const settings = () => core.normalizeSettings(options.getSettings());
    const note = (what, detail = "") => {
      timeline.push({ at: Math.round(performance.now()), time: Math.round((Number(video.currentTime) || 0) * 10) / 10, what, detail: String(detail) });
      if (timeline.length > 120) timeline.shift();
    };
    const update = playinfo => {
      const dash = playinfo?.data?.dash || playinfo?.result?.dash || playinfo?.dash;
      if (!dash) return;
      const audio = [...(dash.audio || []), ...[].concat(dash.dolby?.audio || [], dash.flac?.audio || [])];
      tracks = (dash.video || []).map(representation => ({ kind: "video", representation }))
        .concat(audio.map(representation => ({ kind: "audio", representation })));
    };
    update(options.playinfo);
    const urls = representation => [representation.baseUrl || representation.base_url, ...[].concat(representation.backupUrl || representation.backup_url || [])].filter(Boolean);
    const pathOf = url => { try { return new URL(url).pathname; } catch (_error) { return ""; } };
    const outside = new Map();
    const outsideBans = resolvers.createBanList();
    const OUTSIDE_REFUSALS = 3;
    const watched = new Map();
    let transferIds = 0;
    function watchTransfer(event) {
      if (event?.phase === "start") {
        const id = options.onTransfer ? options.onTransfer(event) : ++transferIds;
        const track = outside.get(pathOf(event.url));
        if (track) watched.set(id, track);
        return id;
      }
      const track = watched.get(event?.id);
      if (track && event.phase !== "progress") {
        watched.delete(event.id);
        const status = Number(event.error?.status) || 0;
        if (event.phase === "error" && status >= 400 && status < 500 && !track.refused && ++track.refusals >= OUTSIDE_REFUSALS) {
          track.refused = true;
          note("file outside the playinfo left to Bilibili", `HTTP ${status} from the other servers`);
          for (const controller of track.jobs) controller.abort(new Error("The other servers do not have this file"));
        }
      }
      return options.onTransfer ? options.onTransfer(event) : event?.id;
    }
    const cidOf = url => /\/(\d+)[^/]*-\d+-\d+\.m4s$/.exec(pathOf(url))?.[1] || "";
    function outsideTrack(url) {
      const path = pathOf(url), cid = cidOf(url);
      if (!cid || !tracks.some(track => urls(track.representation).some(candidate => cidOf(candidate) === cid))) return null;
      let track = outside.get(path);
      if (!track) {
        if (outside.size >= 16) outside.delete(outside.keys().next().value);
        const id = Number(/-(\d+)\.m4s$/.exec(path)?.[1]) || 0;
        track = { kind: [30216, 30232, 30280, 30250, 30251].includes(id) ? "audio" : "video", representation: { id: 0, baseUrl: url, base_url: url },
          outside: true, refused: false, refusals: 0, failures: 0, jobs: new Set() };
        outside.set(path, track);
        note("file outside the playinfo", `${track.kind} ${path.slice(path.lastIndexOf("/") + 1)}`);
      }
      return track.refused ? null : track;
    }
    function unavailable(error) {
      if (owner.disposed) return;
      owner.destroy();
      lastError = `Native player API changed, acceleration stopped: ${error?.message || error}`;
      note("native quality guard unavailable", `acceleration stopped: ${error?.message || error}`);
      options.onState?.({ playerState: "native-fallback", lastError });
    }
    function sampleQuality() {
      if (owner.disposed || !settings().enabled) return false;
      try {
        const dash = nativeCore(video);
        if (dash !== guardedDash) {
          releaseGuard?.(); releaseGuard = null; guardedDash = null;
        }
        if (!dash) {
          if (coreWaitStarted === null) {
            coreWaitStarted = performance.now();
            for (const controller of jobs) controller.abort();
            note("native core transition: acceleration suspended");
          }
          if (performance.now() - coreWaitStarted >= 3000) throw new Error("Native core not restored");
          coreWaitTimer ??= setTimeout(() => { coreWaitTimer = null; sampleQuality(); }, 100);
          return false;
        }
        clearTimeout(coreWaitTimer); coreWaitTimer = null; coreWaitStarted = null;
        if (!releaseGuard) {
          releaseGuard = attachQualityGuard(dash, video, note, unavailable);
          guardedDash = dash;
        }
        const held = holdPeerLoading(root.player?.__core?.(), dash, peers);
        if (held !== peers) {
          peers = held;
          note("peer loading off", `Bilibili had NC ${peers.nc}, P2P ${peers.p2p}`);
        }
        const quality = root.player?.getQuality?.();
        const value = `${quality?.nowQ}/${quality?.newQ}/${quality?.realQ}`;
        if (value !== qualityState) { qualityState = value; note("native quality now/target/rendered", value); }
        return true;
      } catch (error) { unavailable(error); return false; }
    }
    const publish = () => {
      if (owner.disposed) return;
      sampleQuality();
      if (owner.disposed) return;
      const playing = tracks.find(track => track.kind === "video" && Number(track.representation.id) === Number(qualityState.split("/")[0]))?.representation;
      options.onState?.({ playerState: video.error ? "error" : video.ended ? "ended" : video.readyState >= 3 ? "ready" : "buffering",
        lastError: video.error ? video.error.message || `media error ${video.error.code}` : lastError,
        mode: settings().mode, quality: playing ? root.__BILI_NATIVE_MSE_PLAYER_FACTORY__?.qualityLabel?.(playing) || String(playing.id) : "native",
        bufferedAhead: bufferedAhead(), cdnHosts: [...cache.values()].flatMap(resolver => resolver.status()) });
    };
    function bufferedAhead() {
      const time = Number(video.currentTime) || 0;
      for (let i = 0; i < video.buffered.length; i++) if (video.buffered.start(i) <= time && video.buffered.end(i) > time) return video.buffered.end(i) - time;
      return 0;
    }
    const owner = {
      disposed: false, jobs, memory, settings, sampleQuality,
      track: url => tracks.find(track => urls(track.representation).some(candidate => pathOf(candidate) === pathOf(url))) || outsideTrack(url),
      resolver(url, track) {
        const parsed = new URL(url), key = parsed.pathname + parsed.search;
        if (!cache.has(key)) {
          if (cache.size >= 64) cache.delete(cache.keys().next().value);
          cache.set(key, resolvers.createResolver({ ...track.representation, baseUrl: url, base_url: url }, () => settings().mode,
            track.outside ? outsideBans : options.cdnBans, () => settings().customHosts));
        }
        return cache.get(key);
      },
      delivered(track, result) {
        if (owner.disposed) return;
        if (track.kind === "video") lastVideo = track.representation;
        else lastAudio = track.representation;
        if (track.outside) track.failures = 0;
        lastError = "";
        delivered++;
        note("native range delivered", `${track.kind} ${result.byteLength} bytes / ${result.pieceCount} pieces`);
        options.onSegment?.({ kind: track.kind, bytes: result.byteLength, pieces: result.pieceCount, hosts: result.hosts });
        publish();
      },
      remembered(track, bytes) {
        if (owner.disposed) return;
        remembered++;
        rememberedBytes += bytes;
        note("native range from memory", `${track.kind} ${bytes} bytes`);
        publish();
      },
      nativeSwitchRequest() {
        nativeSwitchRequests++;
        note("quality switch: accelerated request");
      },
      failed(error, track) {
        if (track?.outside && !track.refused && ++track.failures >= 2) {
          track.refused = true;
          note("file outside the playinfo left to Bilibili", String(error?.message || error));
        }
        failures++;
        lastError = String(error?.message || error);
        note("native range failed", lastError);
        publish();
      },
      destroy() {
        if (owner.disposed) return;
        owner.disposed = true;
        clearTimeout(coreWaitTimer); coreWaitTimer = null;
        releaseGuard?.(); releaseGuard = null; guardedDash = null;
        releasePeerLoading(peers); peers = null;
        for (const controller of jobs) controller.abort();
        memory.clear();
        events.abort();
        if (active === owner) active = null;
      }
    };
    owner.downloader = downloaders.createDownloader({ getSettings: settings, nativeFetch, onTransfer: watchTransfer });
    const events = new AbortController();
    for (const name of ["playing", "waiting", "stalled", "seeking", "seeked", "ended", "loadedmetadata", "error", "progress", "timeupdate"]) video.addEventListener(name, () => {
      if (name !== "timeupdate" && name !== "progress") note(`media ${name}`, `buffer ${bufferedAhead().toFixed(2)}s`);
      if (name === "playing") lastError = "";
      if (name === "timeupdate") sampleQuality();
      else publish();
    }, { signal: events.signal });
    active = owner;
    note("native transport attached");
    queueMicrotask(publish);
    return Object.freeze({
      nativeTransport: true, video,
      get transportActive() { return !owner.disposed && settings().enabled && !!releaseGuard && coreWaitStarted === null; },
      applySettings() {
        if (owner.disposed) return;
        if (!settings().enabled) { owner.destroy(); return; }
        owner.downloader.applySettings(); sampleQuality();
      },
      async updatePlayinfo(playinfo) { update(playinfo); },
      destroy: owner.destroy,
      getDebug: () => ({ architecture: "native-player-range-transport", transportRevision: 6, qualityGuardRevision: 11, nativeQualityGuard: !!guardedDash,
        qualityId: Number(qualityState.split("/")[0]) || 0, downloadedQualityId: Number(lastVideo?.id) || 0,
        width: video.videoWidth, height: video.videoHeight, currentTime: Number(video.currentTime) || 0,
        videoType: lastVideo?.mimeType || lastVideo?.mime_type || "", audioType: lastAudio?.mimeType || lastAudio?.mime_type || "",
        videoBandwidth: Number(lastVideo?.bandwidth) || 0, audioBandwidth: Number(lastAudio?.bandwidth) || 0,
        codec: lastVideo?.codecs || "", frameRate: (() => {
          const [n, d = 1] = String(lastVideo?.frameRate || lastVideo?.frame_rate || 0).split("/").map(Number);
          return d ? n / d : 0;
        })(),
        acceleratedRanges: delivered, failedRanges: failures, nativeSwitchRequests, filesOutsidePlayinfo: outside.size,
        peerLoading: peers ? `off, Bilibili had NC ${peers.nc} P2P ${peers.p2p}` : "untouched",
        memoryRanges: remembered, memoryRangeBytes: rememberedBytes, memoryBytes: memory.size,
        nativeQuality: qualityState, nativeSwitchPending: nativeSwitchPending(), activeRequests: jobs.size,
        mediaSourceReplacements: 0, timeline: timeline.slice() })
    });
  }
  root.__BILI_NATIVE_RANGE_PLAYER_FACTORY__ = Object.freeze({
    createNativePlayer,
    supports(container) {
      try {
        const video = container?.querySelector("video");
        return !!video && !!nativeCore(video);
      } catch (_error) { return false; }
    }
  });
})(globalThis);
(function installRuntimeNotices(root) {
  "use strict";
  const EVENT_NAMES = ["playing", "pause", "waiting", "stalled", "seeking", "seeked", "ended", "error", "emptied", "loadedmetadata", "canplay", "ratechange"];
  let settings = {};
  let attachment = null;
  let controller = null;
  let heartbeat = null;
  let lastTime = 0;
  let lastProgress = -Infinity;
  let lastReportedPlaying = null;
  const media = [];
  const MEDIA_LIMIT = 150;
  function remember(name, detail = "") {
    const at = Math.round(performance.now());
    const last = media.at(-1);
    if (last && last.name === name && last.detail === detail && at - last.at < 1000) {
      last.count = (last.count || 1) + 1;
      return;
    }
    media.push({ at, name, time: Math.round((Number(attachment?.video?.currentTime) || 0) * 10) / 10, detail });
    if (media.length > MEDIA_LIMIT) media.shift();
  }
  function current() {
    return attachment && attachment.video?.isConnected && attachment.isCurrent();
  }
  function sample() {
    if (!settings.enabled) return;
    const video = attachment?.video;
    const valid = Boolean(current());
    const now = performance.now();
    const time = Number(video?.currentTime) || 0;
    if (valid && !video.paused && !video.seeking && !video.ended && time > lastTime + 0.001) lastProgress = now;
    lastTime = time;
    const playing = valid && !video.paused && !video.ended && !video.seeking && !video.error && video.readyState >= 2 && now - lastProgress < 1800;
    if (playing !== lastReportedPlaying) {
      if (valid && lastReportedPlaying !== null) remember("progress", playing ? "advancing" : "not advancing");
      lastReportedPlaying = playing;
    }
  }
  function stopWatch() {
    controller?.abort();
    controller = null;
    clearInterval(heartbeat);
    heartbeat = null;
    lastReportedPlaying = null;
    lastProgress = -Infinity;
  }
  function watch() {
    stopWatch();
    if (!settings.enabled || !attachment) return;
    const captured = attachment;
    const video = captured.video;
    controller = new AbortController();
    lastTime = Number(video.currentTime) || 0;
    for (const name of EVENT_NAMES) {
      video.addEventListener(name, () => {
        if (attachment !== captured || !current()) return;
        if (name === "playing") lastProgress = performance.now();
        else if (["pause", "waiting", "stalled", "seeking", "ended", "error", "emptied"].includes(name)) {
          lastProgress = -Infinity;
          lastTime = Number(video.currentTime) || 0;
        }
        remember(name, name === "error" ? `code ${video.error?.code || 0}${video.error?.message ? `: ${video.error.message}` : ""}`
          : name === "ratechange" ? `${Math.round((Number(video.playbackRate) || 0) * 100) / 100}x` : "");
        sample();
      }, { signal: controller.signal });
    }
    video.addEventListener("timeupdate", () => sample(), { signal: controller.signal });
    heartbeat = setInterval(sample, 500);
    sample();
  }
  root.__BTR_RUNTIME_NOTICES__ = Object.freeze({
    history: () => media.map((entry) => ({ ...entry })),
    configure(next) {
      const changed = settings.enabled !== (next.enabled !== false);
      settings = { enabled: next.enabled !== false };
      if (changed) watch();
    },
    attach(video, _route, _session, isCurrent) {
      attachment = { video, isCurrent };
      watch();
    },
    detach(_reason) {
      stopWatch();
      attachment = null;
    }
  });
})(globalThis);
(function installDiagnosticReport(root) {
  "use strict";
  const FORMAT = "1";
  const LINE_LIMIT = 200;
  const CHAR_LIMIT = 48000;
  const EVENT_LIMIT = 400;
  const NODE_LIMIT = 40;
  const LIVE_LIMIT = 4;
  const LIVE_NODE_LIMIT = 16;
  const FOLD_MS = 10000;
  const DEFAULTS = Object.freeze({ enabled: true, liveEnabled: false, episodeEnabled: true, blockInternational: false, bufferAheadSeconds: 45, secondaryBuffer: false, audioAcceleration: true, smoothQualitySwitch: true, autoQualityMax: 0, theme: "auto", concurrency: 8, autoConcurrency: true, takeover: "full", mode: "mainland", customHosts: Object.freeze([]), floatingButton: true, floatingButtonLeft: null, floatingButtonTop: null, guideDone: false });
  const QUALITY_LABELS = Object.freeze({ 127: "8K", 126: "Dolby Vision", 125: "HDR", 120: "4K", 116: "1080P60", 112: "1080P+", 80: "1080P", 74: "720P60", 64: "720P", 32: "480P", 16: "360P", 6: "240P" });
  const READY_STATES = ["HAVE_NOTHING", "HAVE_METADATA", "HAVE_CURRENT_DATA", "HAVE_FUTURE_DATA", "HAVE_ENOUGH_DATA"];
  const NETWORK_STATES = ["EMPTY", "IDLE", "LOADING", "NO_SOURCE"];
  const MEDIA_ERRORS = Object.freeze({ 1: "MEDIA_ERR_ABORTED", 2: "MEDIA_ERR_NETWORK", 3: "MEDIA_ERR_DECODE", 4: "MEDIA_ERR_SRC_NOT_SUPPORTED" });
  const DICTIONARY = [
    [/原生播放器接口发生变化，?已停止加速：?\s*/g, "native player API changed, acceleration stopped: "],
    [/并发副本已取消/g, "hedge lost"],
    [/播放器任务已取消/g, "player task cancelled"],
    [/播放任务已取消/g, "session cancelled"],
    [/播放清单请求已取消/g, "playlist request cancelled"],
    [/已经跳到新的位置/g, "seeked elsewhere"],
    [/播放内核发生错误/g, "player core failed"],
    [/B ?站原生播放器正在切换媒体源/g, "Bilibili's player is switching sources"],
    [/CDN ?首字节超时/g, "CDN first byte timed out"],
    [/CDN ?子块停止传输/g, "CDN piece stalled"],
    [/CDN ?子块总耗时超限/g, "CDN piece took too long"],
    [/媒体 ?Range ?校验失败/g, "media range check failed"],
    [/媒体 ?Range ?长度不符/g, "media range length mismatch"],
    [/Range ?校验失败：?\s*/g, "range check failed: "],
    [/子块长度不符：?\s*/g, "piece length mismatch: "],
    [/子区间超出目标长度/g, "sub-range past the target length"],
    [/子区间长度不符：?\s*/g, "sub-range length mismatch: "],
    [/没有可用 ?CDN/g, "no usable CDN"],
    [/不同 ?CDN ?返回的文件总长度不一致/g, "CDNs disagree on the file size"],
    [/页面没有 ?DASH ?播放清单/g, "page has no DASH playlist"],
    [/新视频没有 ?DASH ?播放清单/g, "new video has no DASH playlist"],
    [/这一集没有 ?DASH ?播放清单/g, "episode has no DASH playlist"],
    [/浏览器不支持清单中的视频或音频编码/g, "browser supports none of the playlist's codecs"],
    [/播放清单缺少初始化或 ?SIDX ?字节范围/g, "playlist lacks init or SIDX ranges"],
    [/空的缓冲区间/g, "empty buffered range"],
    [/没有找到 ?B ?站原生 ?video ?元素/g, "Bilibili's video element not found"],
    [/(?:(视频|音频)\s*)?SIDX ?解析失败/g, (_match, kind) => `${kind === "视频" ? "video " : kind === "音频" ? "audio " : ""}SIDX parse failed`],
    [/([\w-]+) 失败/g, "$1 failed"],
    [/原生播放器接口不兼容/g, "native player API incompatible"],
    [/原生缓冲接口不兼容/g, "native buffer API incompatible"],
    [/原生调度接口不兼容/g, "native scheduler API incompatible"],
    [/原生内核未恢复/g, "native core not restored"],
    [/加速任务已停止/g, "transport stopped"],
    [/其他服务器没有这个文件/g, "the other servers do not have this file"],
    [/视频已经换了/g, "video changed"],
    [/B ?站 ?15 ?秒内没有回应/g, "Bilibili did not answer within 15 s"],
    [/读取视频信息失败/g, "video info request failed"],
    [/新视频缺少 ?CID/g, "new video has no CID"],
    [/读取播放清单失败/g, "playlist request failed"],
    [/未知接管错误/g, "unknown takeover error"],
    [/\s*[（(]兼容模式[)）]/g, " (compat)"],
    [/兼容模式/g, "compat"],
    [/全接管/g, "full"],
    [/直播已切换或加速已关闭/g, "live stream changed or acceleration off"],
    [/直播节点探测超时/g, "live node probe timed out"],
    [/直播分片响应异常：?\s*/g, "live segment failed: "],
    [/直播分片只返回了一部分/g, "live segment came back partial"],
    [/直播分片首字节超时/g, "live segment first byte timed out"],
    [/直播分片为空/g, "live segment empty"],
    [/直播分片长度不对：?\s*收到\s*([^，,]*?)\s*[，,]\s*应为\s*/g, "live segment length wrong: got $1, expected "],
    [/没有可用直播节点/g, "no usable live node"],
    [/直播分片总超时/g, "live segment timed out"],
    [/回放节点探测超时/g, "replay node probe timed out"],
    [/回放分片响应异常：?\s*/g, "replay segment failed: "],
    [/回放分片只返回了一部分/g, "replay segment came back partial"],
    [/回放分片首字节超时/g, "replay segment first byte timed out"],
    [/回放分片为空/g, "replay segment empty"],
    [/回放分片长度不对：?\s*收到\s*([^，,]*?)\s*[，,]\s*应为\s*/g, "replay segment length wrong: got $1, expected "],
    [/没有可用的回放节点/g, "no usable replay node"],
    [/回放分片总超时/g, "replay segment timed out"],
    [/回放位置已改变/g, "replay position changed"],
    [/回放加速已关闭/g, "replay acceleration off"],
    [/直播/g, "live"],
    [/开头已经跟上，?\s*线程数降到\s*(\d+)/g, "start caught up, down to $1"],
    [/开头先用\s*(\d+)\s*线程/g, "start with $1 threads"],
    [/(\d+)\s*线程没有比\s*(\d+)\s*线程更快/g, "$1 threads were not faster than $2"],
    [/服务器返回\s*(\d+)/g, "server returned HTTP $1"],
    [/播放卡了一下/g, "playback stalled"],
    [/前方缓冲快用完了/g, "buffer nearly empty"],
    [/缓冲跟不上播放/g, "buffer not keeping up"],
    [/连接排队等太久/g, "connections queued too long"],
    [/起步/g, "initial"],
    [/杜比视界/g, "Dolby Vision"],
    [/(\d+P) ?(\d+)帧/g, "$1$2"],
    [/(\d+P) ?高码率/g, "$1+"],
    [/(\d+)帧/g, "$1 fps"],
    [/清晰度 ?/g, "qn "],
    [/已取消/g, "cancelled"]
  ];
  const PUNCTUATION = [
    [/：/g, ": "], [/[，、]/g, ", "], [/；/g, "; "], [/。/g, ". "], [/（/g, " ("], [/）/g, ")"],
    [/！/g, "! "], [/？/g, "? "], [/[“”「」『』]/g, "\""], [/[‘’]/g, "'"], [/[—–―]/g, "-"],
    [/…/g, "..."], [/→/g, "->"], [/←/g, "<-"], [/×/g, "x"], [/[·•‧∙⋅]/g, ", "], [/[\u00a0\u3000]/g, " "]
  ];
  const CJK_RUN = /[\u2e80-\u2fff\u3000-\u303f\u3040-\u31ff\u3200-\u9fff\ua000-\ua4cf\uac00-\ud7af\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef]+/g;
  const UNKNOWN = "[non-English text]";
  function translate(value) {
    let out = typeof value === "string" ? value
      : typeof value === "number" || typeof value === "boolean" ? String(value)
        : value && typeof value === "object" && typeof value.message === "string" ? value.message : "";
    if (!/[^\x00-\x7f]/.test(out)) return out;
    for (const [pattern, english] of DICTIONARY) out = out.replace(pattern, english);
    for (const [pattern, ascii] of PUNCTUATION) out = out.replace(pattern, ascii);
    try { out = out.normalize("NFKC"); } catch (_error) {}
    out = out.replace(CJK_RUN, "\ue000").replace(/\ue000(?:[\s,.;:!?'"-]*\ue000)*/g, UNKNOWN);
    return out.replace(/[^\x00-\x7f]/g, "?").replace(/ {2,}/g, " ").replace(/ +([,.;:)])/g, "$1").trim();
  }
  const object = (value) => value !== null && typeof value === "object" && !Array.isArray(value) ? value : null;
  const list = (value) => Array.isArray(value) ? value : [];
  const num = (value) => {
    const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
    return Number.isFinite(number) ? number : null;
  };
  const bool = (value) => typeof value === "boolean" ? value : null;
  const text = (value) => typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : "";
  const yesNo = (value) => value === true ? "yes" : value === false ? "no" : "n/a";
  const count = (value) => { const n = num(value); return n === null ? "n/a" : String(Math.round(n)); };
  const plural = (value, one, many = `${one}s`) => { const n = num(value); return n === null ? `n/a ${many}` : `${Math.round(n)} ${Math.round(n) === 1 ? one : many}`; };
  const fixed = (value, digits) => { const n = num(value); return n === null ? "n/a" : (Math.abs(n) < 0.5 / 10 ** digits ? 0 : n).toFixed(digits); };
  const position = (value) => fixed(value, 3);
  const secondsAmount = (value) => num(value) === null ? "n/a" : `${fixed(value, 1)} s`;
  function size(value) {
    const bytes = num(value);
    if (bytes === null || bytes < 0) return "n/a";
    if (bytes < 1024) return `${Math.round(bytes)} B`;
    const kib = bytes / 1024;
    if (kib < 10) return `${kib.toFixed(1)} KiB`;
    if (Math.round(kib) < 1024) return `${Math.round(kib)} KiB`;
    return `${(bytes / 1048576).toFixed(2)} MiB`;
  }
  const mbit = (bitsPerSecond) => num(bitsPerSecond) === null ? "n/a" : `${(num(bitsPerSecond) / 1e6).toFixed(2)} Mbit/s`;
  function duration(value) {
    const ms = num(value);
    if (ms === null) return "n/a";
    if (Math.abs(ms) < 10000) return `${Math.round(ms)} ms`;
    if (Math.abs(ms) < 600000) return `${(ms / 1000).toFixed(1)} s`;
    return `${(ms / 60000).toFixed(1)} min`;
  }
  const fps = (value) => Math.abs(value - Math.round(value)) < 0.01 ? String(Math.round(value)) : value.toFixed(2);
  function qn(value) {
    const id = Math.round(num(value) || 0);
    return QUALITY_LABELS[id] ? `qn ${id} (${QUALITY_LABELS[id]})` : `qn ${id}`;
  }
  function iso(ms, seconds = false) {
    const at = num(ms);
    if (at === null || Math.abs(at) > 8.64e15) return "n/a";
    const out = new Date(at).toISOString();
    return seconds ? out.replace(/\.\d{3}Z$/, "Z") : out;
  }
  const seconds = (ms) => (Math.abs(ms) < 0.5 ? 0 : ms / 1000).toFixed(3);
  const stamp = (ms) => ms === null || ms === undefined ? "n/a" : `T${ms < 0 ? "-" : "+"}${seconds(Math.abs(ms))}`;
  const word = (value, fallback = "n/a") => translate(text(value)).replace(/[^\w .:/+,()#-]/g, "").trim().slice(0, 60) || fallback;
  function sentence(value, limit = 160) {
    const out = translate(value).replace(/\s+/g, " ").trim();
    return out.length > limit ? `${out.slice(0, limit - 3).trimEnd()}...` : out;
  }
  const hostName = (value) => text(value).toLowerCase().replace(/^[a-z][\w+.-]*:\/\//, "").split(/[/?#\s]/)[0].replace(/[^a-z0-9.:[\]-]/g, "").slice(0, 64);
  const tidyNumbers = (value) => value.replace(/(^|[^\w.])(-?\d+\.\d{4,})(?![\w.])/g, (_match, before, number) => `${before}${Number(number).toFixed(3)}`);
  function detailText(value, depth = 0) {
    if (value === null || value === undefined || value === "") return "";
    if (typeof value === "number") return Number.isFinite(value) ? String(Math.round(value * 1000) / 1000) : "";
    if (typeof value === "boolean") return value ? "yes" : "no";
    if (depth > 1) return "";
    if (Array.isArray(value)) return value.slice(0, 8).map((item) => detailText(item, depth + 1)).filter(Boolean).join(", ");
    if (typeof value === "object") {
      if ("code" in value || "message" in value) return mediaError(value);
      return Object.entries(value).slice(0, 8).map(([key, item]) => `${word(key, "")} ${detailText(item, depth + 1)}`.trim()).filter(Boolean).join(", ");
    }
    return tidyNumbers(sentence(value, 200));
  }
  function mediaError(error) {
    const code = Math.round(num(error?.code) || 0);
    const message = sentence(error?.message);
    return `${code}${MEDIA_ERRORS[code] ? ` ${MEDIA_ERRORS[code]}` : ""}${message ? `: ${message}` : ""}`;
  }
  const codecsOf = (type) => (/codecs\s*=\s*"?([^";]+)"?/i.exec(text(type)) || [])[1]?.replace(/[^\w.,+-]/g, "").slice(0, 40) || "";
  const rangesOf = (value) => Array.isArray(value)
    ? value.slice(0, 8).map((range) => list(range).map(num)).filter(([start, end]) => start !== null && end !== null && end >= start)
    : null;
  const URL_QUERY = /((?:https?:)?\/\/[^\s"'<>?#]+|\b[a-z0-9.-]+\.[a-z]{2,}\/[^\s"'<>?#]*)[?#][^\s"'<>]*/gi;
  const COOKIE_STRING = /(?:[\w.-]+=[^;\s]*;\s*){2,}[\w.-]+=[^;\s]*/g;
  const SECRET_NAMES = /\b(?:SESSDATA|bili_jct|DedeUserID(?:__ckMd5)?|buvid[\w-]*|upsig|uparams)\b(?:\s*[=:]\s*[^\s;&,"']*)?/gi;
  const SECRET_FIELDS = /\b(?:deadline|access_key|auth_key|csrf|token|sign|w_rid|wts|mid|uid)=[^\s;&,"']*/gi;
  const scrub = (line) => line.replace(URL_QUERY, "$1").replace(COOKIE_STRING, "[cookies removed]").replace(SECRET_NAMES, "[removed]").replace(SECRET_FIELDS, "[removed]");
  function clean(line) {
    let out = scrub(String(line ?? "").replace(/\r\n?|\n|\t/g, " ")).replace(/[^\x20-\x7e]/g, "?").trimEnd();
    if (out.length > LINE_LIMIT) out = `${out.slice(0, LINE_LIMIT - 3).trimEnd()}...`;
    return out;
  }
  function pairs(rows) {
    const width = Math.max(0, ...rows.map(([key]) => key.length)) + 2;
    return rows.map(([key, value]) => `${key.padEnd(width)}${value === "" || value === null || value === undefined ? "n/a" : value}`);
  }
  function table(header, rows, align) {
    const widths = header.map((title, index) => Math.max(title.length, ...rows.map((row) => row[index].length)));
    const line = (cells) => cells.map((cell, index) => align[index] === "r" ? cell.padStart(widths[index]) : cell.padEnd(widths[index])).join("  ").trimEnd();
    return [line(header), ...rows.map(line)];
  }
  const heading = (block) => `== ${block.title} ==${block.note ? `  ${block.note}` : ""}`;
  function facts(snapshot) {
    const capturedAt = num(snapshot.capturedAt), now = num(snapshot.now), origin = num(snapshot.timeOrigin);
    const video = object(snapshot.video);
    const ownOrigin = num(video?.timeOrigin);
    const videoDelta = ownOrigin !== null && origin !== null && Math.abs(ownOrigin - origin) < 864e5 ? ownOrigin - origin : 0;
    const clock = {
      capturedAt, now, origin,
      perf: (ms, delta = 0) => num(ms) === null ? null : num(ms) + (num(delta) || 0),
      epoch: (ms) => {
        const at = num(ms);
        if (at === null || at <= 0) return null;
        if (capturedAt !== null && now !== null) return at - capturedAt + now;
        return origin !== null ? at - origin : null;
      }
    };
    return {
      snapshot, clock, video, videoDelta,
      player: object(video?.player),
      playback: object(video?.playback),
      downloads: object(video?.downloads),
      engine: video?.videoPage !== false && ["full", "compat", "native"].includes(video?.actualTakeover) ? video.actualTakeover : null,
      settings: object(snapshot.settings),
      stats: object(snapshot.stats),
      auto: object(snapshot.autoThreads),
      site: object(snapshot.site),
      btr: object(snapshot.btr),
      env: object(snapshot.env),
      live: list(snapshot.live).slice(0, LIVE_LIMIT).map((module, index) => ({ ...(object(module) || {}), index }))
    };
  }
  const STATE_ORDER = ["banned", "blocked", "healthy", "untested", "unlisted"];
  function nodeRows(c) {
    if (c.nodeRows !== undefined) return c.nodeRows;
    if (!c.video || !(Array.isArray(c.video.nodes) || Array.isArray(c.video.bannedNodes) || object(c.downloads?.hosts))) return (c.nodeRows = null);
    const byHost = new Map();
    for (const raw of list(c.video.nodes)) {
      const node = object(raw), host = hostName(node?.host);
      if (!host) continue;
      const state = STATE_ORDER.includes(node.state) ? node.state : word(node.state, "unknown").toLowerCase().replace(/\s+/g, "-");
      const known = byHost.get(host);
      if (!known || rank(state) < rank(known.state)) byHost.set(host, { host, state, bps: num(node.bps), traffic: null });
    }
    for (const raw of list(c.video.bannedNodes)) {
      const host = hostName(raw);
      if (host && !byHost.has(host)) byHost.set(host, { host, state: "banned", bps: null, traffic: null });
    }
    for (const [raw, traffic] of Object.entries(object(c.downloads?.hosts) || {})) {
      const host = hostName(raw);
      if (!host) continue;
      const row = byHost.get(host) || { host, state: "unlisted", bps: null, traffic: null };
      row.traffic = object(traffic) || {};
      byHost.set(host, row);
    }
    return (c.nodeRows = [...byHost.values()].sort((a, b) => rank(a.state) - rank(b.state)
      || (a.state === "healthy" ? (b.bps || 0) - (a.bps || 0) : 0) || (a.host < b.host ? -1 : a.host > b.host ? 1 : 0)));
  }
  const rank = (state) => { const index = STATE_ORDER.indexOf(state); return index < 0 ? STATE_ORDER.length : index; };
  function nodeCounts(rows) {
    if (!rows) return "n/a";
    if (!rows.length) return "none";
    const counts = new Map();
    for (const row of rows) counts.set(row.state, (counts.get(row.state) || 0) + 1);
    const order = ["healthy", "untested", "blocked", "banned", "unlisted"];
    return [...counts].sort(([a], [b]) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99)).map(([state, n]) => `${n} ${state}`).join(", ");
  }
  function kindTotals(downloads) {
    const byKind = object(downloads?.byKind);
    if (!byKind) return null;
    const totals = { started: 0, ok: 0, failed: 0, cancelled: 0, bytes: 0 };
    for (const kind of Object.values(byKind)) for (const key of Object.keys(totals)) totals[key] += num(object(kind)?.[key]) || 0;
    return totals;
  }
  function failedHosts(c) {
    return Object.values(object(c.downloads?.hosts) || {}).filter((host) => (num(object(host)?.failed) || 0) > 0).length;
  }
  const sessionEvents = (c) => list(c.video?.page).map(object).filter((event) => event?.what === "Bilibili replaced the video source");
  function header(c) {
    const btr = c.btr;
    return [
      `BTR diagnostics (format ${FORMAT}) | BTR ${btr ? `${word(btr.version)} ${word(btr.channel)}` : "n/a"} | captured ${iso(c.clock.capturedAt)}`,
      `Clock: T = seconds since page load at ${iso(c.clock.origin)}; captured at ${c.clock.now === null ? "n/a" : stamp(c.clock.now)}`
    ];
  }
  function summary(c) {
    const { video, player, playback, settings } = c;
    const setting = word(settings?.takeover ?? object(video?.settings)?.takeover);
    const frame = object(playback?.lastPresentedFrame), frames = object(playback?.frames);
    const picture = playback && `${frame ? `last frame at ${stamp(c.clock.perf(frame.observedAtMs, c.videoDelta))} (media ${position(frame.mediaTime)} s)` : "last frame n/a"}, ${count(frames?.total)} total, ${count(frames?.dropped)} dropped`;
    const playing = c.engine === "full" ? num(player?.qualityId) : c.engine === "compat" ? num(player?.downloadedQualityId) || num(player?.qualityId) : null;
    const quality = video && `playing ${playing > 0 ? qn(playing) : "n/a"}, menu ${menuQuality(object(video.nativeQuality))}`;
    const totals = kindTotals(c.downloads), active = num(c.downloads?.active);
    const requests = totals && `${Math.round(totals.started)}: ${Math.round(totals.ok)} ok, ${Math.round(totals.failed)} failed, ${Math.round(totals.cancelled)} cancelled${active > 0 ? `, ${Math.round(active)} active` : ""}`;
    return pairs([
      ["state", video ? word(video.state) : "n/a"],
      ["engine", `${c.engine || "n/a"} (setting ${setting})`],
      ["position", playback ? `${position(playback.currentTime)} / ${position(playback.duration)} s` : "n/a"],
      ["paused", playback ? `page ${yesNo(bool(playback.paused))}, element ${yesNo(elementPaused(c))}` : "n/a"],
      ["picture", picture],
      ["quality", quality],
      ["video", track(c, "video")],
      ["audio", track(c, "audio")],
      ["buffer ahead", bufferAhead(c)],
      ["threads", threads(c)],
      ["requests", requests],
      ["nodes", nodeCounts(nodeRows(c))],
      ["last error", video ? (text(video.lastError) ? sentence(video.lastError) : "none") : "n/a"]
    ]);
  }
  const elementPaused = (c) => bool(c.playback?.elementPaused) ?? bool(c.player?.elementPaused);
  function menuQuality(menu) {
    if (!menu) return "n/a";
    if (num(menu.newQ) > 0) return qn(menu.newQ);
    return `auto (shows ${num(menu.realQ) > 0 ? `qn ${Math.round(menu.realQ)}` : "n/a"})`;
  }
  function track(c, kind) {
    const player = c.player;
    if (!player || !Object.keys(player).length) return "n/a";
    const video = kind === "video";
    const parts = [codecsOf(video ? player.videoType : player.audioType) || (video ? word(player.codec, "") : "")];
    if (video && num(player.width) > 0 && num(player.height) > 0) parts.push(`${Math.round(player.width)}x${Math.round(player.height)}`);
    if (video && num(player.frameRate) > 0) parts.push(`${fps(num(player.frameRate))} fps`);
    const bandwidth = num(video ? player.videoBandwidth : player.audioBandwidth);
    if (bandwidth > 0) parts.push(mbit(bandwidth));
    return parts.filter(Boolean).join(" ") || "n/a";
  }
  function bufferAhead(c) {
    const ranges = rangesOf(c.playback?.buffered), time = num(c.playback?.currentTime);
    if (ranges && time !== null) {
      const around = ranges.find(([start, end]) => start <= time + 0.1 && time <= end);
      return `${fixed(around ? Math.max(0, around[1] - time) : 0, 1)} s`;
    }
    return c.video ? secondsAmount(c.stats?.bufferedAhead) : "n/a";
  }
  function threads(c) {
    const settings = c.settings;
    if (!settings) return "n/a";
    if (settings.autoConcurrency === true) {
      const current = num(c.auto?.threads) || num(c.stats?.autoThreads);
      return `${current ? Math.round(current) : "n/a"} (auto)`;
    }
    return settings.autoConcurrency === false ? `${count(settings.concurrency)} (manual)` : "n/a";
  }
  const CHECK_IDS = ["takeover-failed", "player-error", "media-error", "node-banned", "address-banned", "range-failures", "quality-mismatch", "settings-not-loaded", "other-build", "site-international", "site-gave-up", "live-error", "redirects-blocked", "source-replaced", "engine-differs", "tab-hidden"];
  const CHECK_WIDTH = Math.max(...CHECK_IDS.map((id) => id.length)) + 2;
  function checks(c) {
    const found = [];
    const add = (level, id, message) => found.push({ level, id, message });
    const { video, playback, settings, site, btr } = c;
    const takeoverError = object(c.stats?.takeoverError) || object(video?.takeoverError);
    if (takeoverError) {
      const at = c.clock.epoch(takeoverError.at);
      add("ERROR", "takeover-failed", `${word(takeoverError.stage, "unknown")}: ${sentence(takeoverError.message) || "no message"} (attempt ${count(takeoverError.retryCount)}${at === null ? "" : `, at ${stamp(at)}`})`);
    }
    if (video?.state === "error" && !(takeoverError && text(takeoverError.message) === text(video.lastError))) add("ERROR", "player-error", `state error: ${sentence(video.lastError) || "no message"}`);
    const mediaFailure = object(playback?.mediaError);
    if (mediaFailure) add("ERROR", "media-error", mediaError(mediaFailure));
    const bans = list(video?.bans).map(object).filter(Boolean);
    for (const ban of bans.filter((item) => item.kind !== "address")) {
      add("WARN", "node-banned", `${hostName(ban.host) || "n/a"}: ${plural(ban.count, "failure")} with no data${text(ban.error) ? ` (${sentence(ban.error, 80)})` : ""}`);
    }
    if (!Array.isArray(video?.bans)) for (const host of list(video?.bannedNodes).map(hostName).filter(Boolean)) add("WARN", "node-banned", `${host}: banned for this video`);
    for (const ban of bans.filter((item) => item.kind === "address")) {
      add("WARN", "address-banned", `a download address refused by the nodes, ${plural(ban.count, "failure")}, last on ${hostName(ban.host) || "n/a"}${text(ban.error) ? ` (${sentence(ban.error, 80)})` : ""}`);
    }
    const totals = kindTotals(c.downloads);
    if (totals?.failed > 0) {
      const hosts = failedHosts(c);
      add("WARN", "range-failures", `${plural(totals.failed, "failed request")}${hosts ? ` on ${plural(hosts, "node")}` : ""}`);
    }
    const menu = object(video?.nativeQuality), wanted = num(menu?.newQ), offered = list(c.player?.qualities ?? video?.qualities).map(num);
    if (c.engine === "full" && wanted > 0 && offered.includes(wanted) && num(c.player?.qualityId) !== wanted) {
      add("WARN", "quality-mismatch", `menu ${qn(wanted)}, playing ${num(c.player?.qualityId) > 0 ? qn(c.player.qualityId) : "n/a"}`);
    }
    if (!settings) add("WARN", "settings-not-loaded", "the stored settings had not reached the page at capture");
    if (text(btr?.otherBuild)) add("WARN", "other-build", `the ${word(btr.otherBuild)} build is enabled too and is not running on this page`);
    if (site?.international === true && settings?.blockInternational === true) add("WARN", "site-international", "international page while block international is on");
    if (site?.gaveUp === true) add("WARN", "site-gave-up", "BTR stopped sending this tab back to the domestic site");
    for (const module of c.live) {
      const error = text(object(module.stats)?.lastError);
      if (error) add("WARN", "live-error", `${liveName(module)}: ${sentence(error)}`);
    }
    if (num(site?.redirectsBlocked) > 0) add("INFO", "redirects-blocked", `${plural(site.redirectsBlocked, "redirect")} to the international site blocked`);
    const replaced = sessionEvents(c);
    if (replaced.length) {
      const times = replaced.reduce((sum, event) => sum + Math.max(1, Math.round(num(event.count) || 1)), 0);
      const last = c.clock.perf(replaced.at(-1).at, c.videoDelta);
      add("INFO", "source-replaced", `Bilibili replaced the video source ${plural(times, "time")}${last === null ? "" : ` (last at ${stamp(last)})`}`);
    }
    const setting = settings?.takeover ?? object(video?.settings)?.takeover;
    if (c.engine && settings?.enabled !== false && ["full", "compat"].includes(setting) && c.engine !== setting) add("INFO", "engine-differs", `setting ${setting}, running ${c.engine}`);
    if (playback?.visibility === "hidden") add("INFO", "tab-hidden", "the tab was hidden at capture");
    const order = ["ERROR", "WARN", "INFO"];
    found.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || CHECK_IDS.indexOf(a.id) - CHECK_IDS.indexOf(b.id));
    return found.length ? found.map((item) => `${item.level.padEnd(6)}${item.id.padEnd(CHECK_WIDTH)}${item.message}`) : ["none"];
  }
  const PAGE_ID = /^(https?:\/\/(?:space\.bilibili\.com\/(?:[a-z-]+\/)?|m\.bilibili\.com\/space\/|(?:www\.|m\.)?bilibili\.com\/(?:[a-z-]+\/)?(?:list\/(?:ml)?|medialist\/(?:play|detail)\/(?:ml)?)))\d+/i;
  function environment(c) {
    const { btr, env } = c;
    const other = word(btr?.otherBuild, "");
    const manager = sentence(btr?.scriptManager, 80);
    const errors = Array.isArray(c.snapshot.readErrors) ? c.snapshot.readErrors.map((item) => sentence(item, 160)).filter(Boolean) : null;
    const errorRows = errors === null ? [["read errors", "n/a"]] : errors.length ? errors.map((item) => ["read error", item]) : [["read errors", "none"]];
    const viewport = text(env?.viewport);
    return pairs([
      ["btr", btr ? `${word(btr.version)} ${word(btr.channel)} (${word(btr.host)})` : "n/a"],
      ["other build", btr ? other ? `${other} (enabled, not running)` : "none" : "n/a"],
      ["manager", btr ? manager || (btr.host === "desktop" ? "none" : "n/a") : "n/a"],
      ["browser", sentence(env?.userAgent, 400) || "n/a"],
      ["language", word(env?.language)],
      ["viewport", /^\d{1,5}x\d{1,5}$/.test(viewport) ? viewport : "n/a"],
      ["page", sentence(env?.page, 400).replace(PAGE_ID, "$1{id}") || "n/a"],
      ["route", word(c.video?.route)],
      ...errorRows
    ]);
  }
  function site(c) {
    const s = c.site;
    const userSite = !s ? "n/a" : s.userSite === "CN" || s.userSite === "OVERSEAS" ? s.userSite : text(s.userSite) ? "other" : "none";
    const accounts = Array.isArray(s?.accountSites) && s.accountSites.length ? s.accountSites : null;
    const account = !accounts ? "n/a" : accounts.includes("CN") ? "domestic allowed" : accounts.every((item) => item === "OVERSEAS") ? "international only" : "other";
    const lang = !s ? "n/a" : !text(s.lang) ? "none" : /^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8}){0,2}$/.test(s.lang) ? s.lang : "other";
    return pairs([
      ["site", typeof s?.international === "boolean" ? s.international ? "international" : "domestic" : "n/a"],
      ["signed in", yesNo(bool(s?.signedIn))],
      ["user_site", userSite],
      ["account", account],
      ["lang cookie", lang],
      ["guard", ["on", "off", "unsupported"].includes(s?.guard) ? s.guard : "n/a"],
      ["blocked", s && num(s.redirectsBlocked) !== null ? plural(s.redirectsBlocked, "redirect") : "n/a"],
      ["gave up", yesNo(bool(s?.gaveUp))]
    ]);
  }
  function settingsSection(c) {
    const s = c.settings;
    const same = (key) => s[key] === undefined || JSON.stringify(s[key]) === JSON.stringify(DEFAULTS[key]);
    const mark = (value, ...keys) => `${value}${s && !keys.every(same) ? " *" : ""}`;
    const flag = (key) => s ? mark(yesNo(bool(s[key])), key) : "n/a";
    const hosts = s && (Array.isArray(s.customHosts) ? s.customHosts.map(hostName).filter(Boolean) : []);
    return pairs([
      ["enabled", flag("enabled")],
      ["takeover", s ? mark(word(s.takeover), "takeover") : "n/a"],
      ["cdn", s ? mark(word(s.mode), "mode") : "n/a"],
      ["custom hosts", s ? mark(hosts.length ? hosts.join(", ") : "none", "customHosts") : "n/a"],
      ["threads", !s ? "n/a" : s.autoConcurrency === true ? mark("auto", "autoConcurrency") : s.autoConcurrency === false ? mark(count(s.concurrency), "autoConcurrency", "concurrency") : "n/a"],
      ["buffer ahead", s ? mark(num(s.bufferAheadSeconds) === null ? "n/a" : `${count(s.bufferAheadSeconds)} s`, "bufferAheadSeconds") : "n/a"],
      ["secondary buffer", flag("secondaryBuffer")],
      ["audio acceleration", flag("audioAcceleration")],
      ["smooth switching", flag("smoothQualitySwitch")],
      ["auto quality limit", !s || num(s.autoQualityMax) === null ? "n/a" : mark(s.autoQualityMax ? QUALITY_LABELS[s.autoQualityMax] || count(s.autoQualityMax) : "none", "autoQualityMax")],
      ["episodes", flag("episodeEnabled")],
      ["live", flag("liveEnabled")],
      ["block international", flag("blockInternational")]
    ]);
  }
  const menuState = (value) => { const menu = object(value); return `menu ${menu ? `now ${count(menu.nowQ)} new ${count(menu.newQ)} real ${count(menu.realQ)}` : "n/a"}`; };
  function elementRows(c) {
    const playback = c.playback;
    const state = (value, names) => { const n = num(value); return n === null ? "n/a" : `${Math.round(n)}${names[Math.round(n)] ? ` ${names[Math.round(n)]}` : ""}`; };
    const ranges = rangesOf(playback?.buffered);
    return [
      ["ready state", state(playback?.readyState, READY_STATES)],
      ["network state", state(playback?.networkState, NETWORK_STATES)],
      ["buffered", !ranges ? "n/a" : ranges.length ? ranges.map(([start, end]) => `${fixed(start, 1)}-${fixed(end, 1)}`).join(", ") : "none"]
    ];
  }
  function playback(c) {
    const { video, player, settings } = c;
    if (!video) return ["n/a"];
    const p = player || {};
    if (c.engine === "compat") {
      const downloaded = num(p.downloadedQualityId);
      return pairs([
        ["transport", `revision ${count(p.transportRevision)}, quality guard ${yesNo(bool(p.nativeQualityGuard))} (revision ${count(p.qualityGuardRevision)})`],
        ["ranges", `${count(p.acceleratedRanges)} served, ${count(p.failedRanges)} failed, ${count(p.activeRequests)} active`],
        ["peer loading", word(p.peerLoading)],
        ["memory", `${count(p.memoryRanges)} ranges from memory (${size(p.memoryRangeBytes)}), ${size(p.memoryBytes)} kept`],
        ["switch requests", count(p.nativeSwitchRequests)],
        ["switch pending", yesNo(bool(p.nativeSwitchPending))],
        ["quality pick", `downloaded ${downloaded > 0 ? qn(downloaded) : "n/a"}, ${menuState(video.nativeQuality)}, core now/target/rendered ${word(p.nativeQuality)}`],
        ...elementRows(c)
      ]);
    }
    if (c.engine !== "full") return pairs(elementRows(c));
    const session = list(video.timeline).map(object).filter((event) => event?.what === "session").at(-1);
    const sessionAt = session ? c.clock.perf(session.at, c.videoDelta) : null;
    const tracks = list(p.tracks).map(object).filter(Boolean);
    const segments = ["video", "audio"].map((kind) => tracks.find((item) => item.kind === kind)).filter(Boolean)
      .map((item) => `${item.kind} ${count(item.nextIndex)}/${count(item.segments)}`).join(", ");
    const menu = object(video.nativeQuality);
    const preferred = num(p.preferredQuality), auto = num(p.autoQuality);
    const qualities = p.qualities ?? video.qualities;
    const deadline = num(p.urlDeadline);
    const left = deadline > 0 && c.clock.capturedAt !== null ? deadline * 1000 - c.clock.capturedAt : null;
    const core = object(video.nativeCore), reserve = object(p.reserve);
    const lastSeek = num(p.lastSeekMs);
    return pairs([
      ["session", `started at ${position(p.sessionStartTime)} s${sessionAt === null ? "" : ` (${stamp(sessionAt)})`}`],
      ["media source", word(p.mediaSourceState)],
      ["activated", yesNo(bool(p.playbackActivated))],
      ["play wanted", yesNo(bool(p.resumeWanted))],
      ...elementRows(c),
      ["startup buffer", secondsAmount(p.startupBufferSeconds)],
      ["rebuffers", count(p.underflowRebuffers)],
      ["seek reloads", count(p.seekReloads)],
      ["last seek", lastSeek === null ? "n/a" : lastSeek > 0 ? `${duration(lastSeek)} to settle, ${plural(p.stallsAfterSeek, "stall")} after` : "none"],
      ["quality pick", `preferred ${preferred > 0 ? qn(preferred) : preferred === 0 ? "auto" : "n/a"}, auto ${auto > 0 ? qn(auto) : "n/a"}, ${menuState(menu)}`],
      ["qualities", !Array.isArray(qualities) ? "n/a" : qualities.map(num).filter((id) => id !== null).map(Math.round).join(", ") || "none"],
      ["codec pick", text(p.preferredCodec) ? word(p.preferredCodec) : "default"],
      ["segments", segments || "none"],
      ["urls expire", deadline > 0 ? `${iso(deadline * 1000, true)}${left === null ? "" : left >= 0 ? ` (in ${duration(left)})` : ` (expired ${duration(-left)} ago)`}` : "n/a"],
      ["native core", `${plural(core?.buffersLocked, "buffer")} locked, ${plural(core?.mediaRequests, "media request")}, ${plural(p.nativeLeftoversSuppressed, "hidden console error")}, ${plural(p.codecFailuresBlocked, "codec-failure write")} blocked`],
      ["second buffer", !settings ? "n/a" : settings.secondaryBuffer !== true ? "off" : reserve ? `on, ${secondsAmount(reserve.seconds)} held, ${size(reserve.bytes)} of ${size(reserve.limitBytes)}` : "on"]
    ]);
  }
  function downloads(c) {
    const d = c.downloads, byKind = object(d?.byKind), auto = c.auto, now = c.clock.now;
    const kind = (name) => {
      if (!d) return "n/a";
      const item = object(byKind?.[name]) || {};
      const n = (key) => Math.round(num(item[key]) || 0);
      return `${n("started")} started, ${n("ok")} ok, ${n("failed")} failed, ${n("cancelled")} cancelled, ${size(num(item.bytes) || 0)}`;
    };
    const reasons = new Map();
    for (const [reason, n] of Object.entries(object(d?.cancelReasons) || {})) {
      if (!(num(n) > 0)) continue;
      const token = scrub(translate(reason)).toLowerCase().replace(/\[removed\]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "unknown";
      reasons.set(token, (reasons.get(token) || 0) + num(n));
    }
    const sorted = [...reasons].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
    const cancelled = !d ? "n/a" : sorted.length ? [...sorted.slice(0, 8).map(([reason, n]) => `${Math.round(n)} ${reason}`), ...(sorted.length > 8 ? [`${sorted.length - 8} more`] : [])].join(", ") : "none";
    const lastBytes = num(d?.lastBytesAt);
    const at = (ms) => now === null || num(ms) === null ? "n/a" : stamp(now + num(ms));
    let threadsLine = "n/a";
    if (c.settings?.autoConcurrency === false) threadsLine = `off (manual ${count(c.settings.concurrency)})`;
    else if (auto) {
      const steps = num(auto.steps) || 0;
      threadsLine = `${count(auto.threads)}, level ${count(auto.level)}, ${plural(steps, "step")}${steps > 0 ? `, last change ${stamp(c.clock.perf(auto.changedAt))} (${sentence(auto.reason, 80) || "n/a"})` : ""}`;
    }
    const trial = object(auto?.trial), startup = object(auto?.startup);
    const resting = list(auto?.resting).map(object).filter(Boolean)
      .map((rest) => `${count(rest.threads)} threads until ${at(rest.forMs)} (${rest.hard === true ? "server refused" : "no gain"})`).join(", ");
    return pairs([
      ["video", kind("video")],
      ["audio", kind("audio")],
      ["meta", kind("meta")],
      ["active", d ? count(d.active ?? 0) : "n/a"],
      ["cancelled", cancelled],
      ["throughput", auto && num(auto.throughputBps) !== null ? mbit(num(auto.throughputBps) * 8) : "n/a"],
      ["last data", !d ? "n/a" : lastBytes > 0 ? stamp(c.clock.perf(lastBytes, c.videoDelta)) : "none"],
      ["auto threads", threadsLine],
      ["trial", !auto ? "n/a" : trial ? `${count(trial.from)} -> ${count(trial.level)} threads since ${at(-(num(trial.ageMs) || 0))}, baseline ${mbit((num(trial.baselineBps) || 0) * 8)}${trial.stalled === true ? ", stalled meanwhile" : ""}` : "none"],
      ["resting", !auto ? "n/a" : resting || "none"],
      ["startup", !auto ? "n/a" : startup ? `back to ${count(startup.base)} threads by ${at(startup.forMs)}` : "none"]
    ]);
  }
  function nodes(c) {
    if (!c.video) return ["n/a"];
    const rows = nodeRows(c);
    const lines = [];
    if (!rows) lines.push("n/a");
    else if (!rows.length) lines.push("none");
    else {
      const cell = (traffic, key) => traffic ? count(traffic[key] ?? 0) : "-";
      const shown = rows.slice(0, NODE_LIMIT).map((row) => [
        row.host, row.state, row.bps > 0 ? (row.bps * 8 / 1e6).toFixed(2) : "-",
        cell(row.traffic, "ok"), cell(row.traffic, "failed"), cell(row.traffic, "cancelled"),
        row.traffic ? size(num(row.traffic.bytes) || 0) : "-",
        row.traffic && text(row.traffic.lastError) ? sentence(row.traffic.lastError, 60) || "-" : "-"
      ]);
      lines.push(...table(["HOST", "STATE", "Mbit/s", "OK", "FAIL", "CXL", "DATA", "LAST ERROR"], shown, ["l", "l", "r", "r", "r", "r", "r", "l"]));
      if (rows.length > NODE_LIMIT) lines.push(`${rows.length - NODE_LIMIT} more`);
    }
    const addressBans = list(c.video.bans).map(object).filter((ban) => ban?.kind === "address");
    if (!Array.isArray(c.video.bans)) lines.push("address bans  n/a");
    else if (!addressBans.length) lines.push("address bans  none");
    else for (const ban of addressBans.slice(0, 20)) {
      const at = c.clock.perf(ban.at, c.videoDelta);
      lines.push(`address ban   ${hostName(ban.host) || "n/a"}: ${plural(ban.count, "failure")}${text(ban.error) ? ` (${sentence(ban.error, 80)})` : ""}${at === null ? "" : ` at ${stamp(at)}`}`);
    }
    return lines;
  }
  const liveName = (module) => word(module.frame, "") || `module ${module.index + 1}`;
  function liveBlocks(c) {
    return c.live.map((module) => {
      const stats = object(module.stats), context = object(module.context), delta = num(module.timeOriginDelta) || 0;
      const hosts = list(context?.hosts ?? stats?.cdnHosts).map(object).filter((node) => hostName(node?.host));
      const errorAt = c.clock.perf(stats?.lastErrorAt, delta);
      const counts = new Map();
      for (const node of hosts) counts.set(word(node.state, "unknown"), (counts.get(word(node.state, "unknown")) || 0) + 1);
      const lines = pairs([
        ["state", stats ? word(stats.playerState) : "n/a"],
        ["stream", context ? word(context.key, "none") : "none"],
        ["last segment", context ? count(context.lastNum) : "n/a"],
        ["cached", context ? plural(context.cached, "segment") : "n/a"],
        ["requests", stats ? `${count(stats.acceleratedRequests)}, ${size(stats.acceleratedBytes)}` : "n/a"],
        ["active", stats ? count(stats.activeThreads) : "n/a"],
        ["speed", stats && num(stats.totalSpeedBps) !== null ? mbit(num(stats.totalSpeedBps) * 8) : "n/a"],
        ["nodes", hosts.length ? [...counts].map(([state, n]) => `${n} ${state}`).join(", ") : "none"],
        ["last error", !stats ? "n/a" : text(stats.lastError) ? `${sentence(stats.lastError)}${errorAt === null || !num(stats.lastErrorAt) ? "" : ` at ${stamp(errorAt)}`}` : "none"]
      ]);
      if (hosts.length) {
        const sorted = hosts.slice().sort((a, b) => rank(a.state) - rank(b.state) || (num(b.bps) || 0) - (num(a.bps) || 0));
        lines.push(...table(["HOST", "STATE", "Mbit/s"], sorted.slice(0, LIVE_NODE_LIMIT).map((node) => [hostName(node.host), word(node.state, "unknown"), num(node.bps) > 0 ? (node.bps * 8 / 1e6).toFixed(2) : "-"]), ["l", "l", "r"]));
        if (hosts.length > LIVE_NODE_LIMIT) lines.push(`${hosts.length - LIVE_NODE_LIMIT} more`);
      }
      return { title: `Live (${liveName(module)})`, note: "", lines };
    });
  }
  const SOURCES = ["page", "player", "prev", "media", "live"];
  const LEVELS = Object.freeze({ debug: "DEBUG", info: "INFO", success: "INFO", warn: "WARN", warning: "WARN", error: "ERROR" });
  const PAGE_LEVELS = Object.freeze({ "native buffer locked": "DEBUG", "native scheduler stopped": "DEBUG", "playback failed": "ERROR" });
  const PLAYER_LEVELS = Object.freeze({
    "headers requested": "DEBUG", "pause taken as the switch's": "DEBUG", "native future replacement resumed": "DEBUG",
    "native stopped scheduler resumed": "DEBUG", "native already-rendered quality confirmed": "DEBUG", "native range delivered": "DEBUG",
    "rebuffer before underflow": "WARN", "buffer quota hit": "WARN", "native range failed": "WARN",
    "native quality guard unavailable": "WARN", "native core transition: acceleration suspended": "WARN",
    "index parsed": "DEBUG", "seek inside buffer": "DEBUG", "autoplay refused": "WARN", "end of stream failed": "ERROR"
  });
  const MEDIA_LEVELS = Object.freeze({ error: "ERROR", stalled: "WARN", seeking: "DEBUG", seeked: "DEBUG", loadedmetadata: "DEBUG", canplay: "DEBUG" });
  const levelOf = (value) => LEVELS[text(value).toLowerCase()] || null;
  function collectEvents(c) {
    const events = [];
    const push = (source, entry, at, level, what, pos) => {
      const detail = detailText(entry.detail);
      events.push({ source, order: events.length, at, level, message: what ? detail ? `${what}: ${detail}` : what : detail || "-", pos: num(pos), count: Math.max(1, Math.round(num(entry.count) || 1)), until: null });
    };
    const records = (source, entries, levels, delta, prefix = "") => {
      for (const raw of list(entries)) {
        const entry = object(raw);
        if (!entry) continue;
        const what = sentence(entry.what ?? entry.name, 120);
        push(source, entry, c.clock.perf(entry.at, delta), levelOf(entry.level) || levels[text(entry.what ?? entry.name)] || "INFO", `${prefix}${what}`, entry.time);
      }
    };
    records("page", c.video?.page, PAGE_LEVELS, c.videoDelta);
    records("player", c.video?.timeline, PLAYER_LEVELS, c.videoDelta);
    records("prev", object(c.video?.previousPlayer)?.timeline, PLAYER_LEVELS, c.videoDelta);
    records("media", c.snapshot.media, MEDIA_LEVELS, 0);
    for (const module of c.live) records("live", module.events, {}, num(module.timeOriginDelta) || 0, c.live.length > 1 ? `[${liveName(module)}] ` : "");
    return events.sort((a, b) => (a.at === null) - (b.at === null) || (a.at ?? 0) - (b.at ?? 0)
      || SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source) || a.order - b.order);
  }
  function fold(events) {
    const folded = [];
    for (const event of events) {
      const last = folded.at(-1);
      if (last && last.source === event.source && last.message === event.message && last.level === event.level
        && last.at !== null && event.at !== null && event.at - last.at <= FOLD_MS) {
        last.count += event.count;
        last.until = event.at;
        continue;
      }
      folded.push({ ...event });
    }
    return folded;
  }
  function eventsBlock(c, budget) {
    const events = fold(collectEvents(c));
    if (!events.length) return { title: "Events", note: "0 shown, 0 omitted", lines: ["none"] };
    const timeWidth = Math.max(8, ...events.map((event) => event.at === null ? 1 : seconds(event.at).length));
    const posWidth = Math.max(5, ...events.map((event) => event.pos === null ? 1 : fixed(event.pos, 1).length));
    const lineOf = (event) => {
      const tail = event.count > 1 ? event.until !== null && event.until !== event.at ? ` (x${event.count} until ${stamp(event.until)})` : ` (x${event.count})` : "";
      const line = clean(`${(event.at === null ? "-" : seconds(event.at)).padStart(timeWidth)}  ${event.level.padEnd(5)}  ${event.source.padEnd(6)}  ${(event.pos === null ? "-" : fixed(event.pos, 1)).padStart(posWidth)}  ${event.message}`);
      return line.length + tail.length <= LINE_LIMIT ? line + tail : `${line.slice(0, LINE_LIMIT - tail.length - 3).trimEnd()}...${tail}`;
    };
    const keep = events.map(() => true);
    let excess = events.length - EVENT_LIMIT;
    for (const level of ["DEBUG", "INFO"]) {
      for (let index = 0; index < events.length && excess > 0; index += 1) if (keep[index] && events[index].level === level) { keep[index] = false; excess -= 1; }
    }
    const lines = events.map(lineOf);
    const header = `${"T".padStart(timeWidth)}  LEVEL  SOURCE  ${"POS".padEnd(posWidth)}  EVENT`;
    let used = header.length + 1 + lines.reduce((sum, line, index) => sum + (keep[index] ? line.length + 1 : 0), 0);
    for (const level of ["DEBUG", "INFO", "WARN", "ERROR"]) {
      for (let index = 0; index < events.length && used > budget; index += 1) if (keep[index] && events[index].level === level) { keep[index] = false; used -= lines[index].length + 1; }
    }
    const shown = lines.filter((_line, index) => keep[index]);
    return { title: "Events", note: `${shown.length} shown, ${events.length - shown.length} omitted`, lines: shown.length ? [header, ...shown] : ["none"] };
  }
  function finish(lines) {
    const body = [...lines.map(clean), ""];
    const base = body.join("\n").length + 1;
    let end = "";
    for (let pass = 0; pass < 4; pass += 1) {
      const next = `== End ==  ${body.length + 1} lines, ${base + end.length} chars`;
      if (next === end) break;
      end = next;
    }
    return `${body.join("\n")}\n${end}`;
  }
  function compose(snapshot) {
    const c = facts(snapshot);
    const blocks = [];
    const section = (title, note, build) => {
      let lines;
      try { lines = build(c); } catch (error) { lines = [`n/a (formatter failed: ${sentence(error, 120) || "unknown error"})`]; }
      blocks.push({ title, note, lines });
    };
    section("Summary", "", summary);
    section("Checks", "", checks);
    section("Environment", "", environment);
    section("Site", "", site);
    section("Settings", "(* = changed from default)", settingsSection);
    section("Playback", "", playback);
    section("Downloads", "(since page load)", downloads);
    section("CDN nodes", "", nodes);
    try { blocks.push(...liveBlocks(c)); } catch (error) { blocks.push({ title: "Live", note: "", lines: [`n/a (formatter failed: ${sentence(error, 120) || "unknown error"})`] }); }
    const fixedLines = [...header(c), ...blocks.flatMap((block) => ["", heading(block), ...block.lines])].map(clean);
    const used = fixedLines.reduce((sum, line) => sum + line.length + 1, 0);
    let events;
    try { events = eventsBlock(c, CHAR_LIMIT - used - 200); } catch (error) { events = { title: "Events", note: "", lines: [`n/a (formatter failed: ${sentence(error, 120) || "unknown error"})`] }; }
    return finish([...fixedLines, "", heading(events), ...events.lines]);
  }
  function render(snapshot) {
    try { return compose(object(snapshot) || {}); } catch (error) {
      try { return finish([`BTR diagnostics (format ${FORMAT}) | formatter failed: ${sentence(error, 120) || "unknown error"}`]); } catch (_error) {
        return `BTR diagnostics (format ${FORMAT}) | formatter failed`;
      }
    }
  }
  root.__BTR_DIAGNOSTIC_REPORT__ = Object.freeze({ FORMAT, DEFAULTS, render, translate });
})(globalThis);
(function installSettingsPanel(root) {
  "use strict";
  if (root.__BTR_SETTINGS_PANEL__) return;
  const core = root.__BILI_RANGE_CORE__;
  const cdn = root.__BILI_CDN_RESOLVER_FACTORY__;
  if (!core || !cdn) return;
  const hostApp = root.__BTR_PANEL_HOST__;
  const CHANNEL = "__BILI_RANGE_ACCELERATOR_V1__";
  const SCRIPT_CHANNEL = "stable" === "canary" ? "canary" : "stable";
  const CHANNEL_NAMES = { stable: "Stable", canary: "Canary" };
  const otherScript = () => document.documentElement?.getAttribute("data-btr-also-running") || "";
  const HOST_ID = "__bilibili_thread_ripper_settings__";
  const DIALOG_ID = "__bilibili_thread_ripper_settings_dialog__";
  const LAUNCHER_ID = "__bilibili_thread_ripper_launcher__";
  const GUIDE_ID = "__bilibili_thread_ripper_guide__";
  const SWITCHES = [["auto-concurrency", "autoConcurrency", false], ["secondary-buffer", "secondaryBuffer", false],
    ["audio-acceleration", "audioAcceleration", true], ["smooth-quality-switch", "smoothQualitySwitch", true],
    ["episode-enabled", "episodeEnabled", true], ["live-enabled", "liveEnabled", false],
    ["block-international", "blockInternational", false], ["floating-button", "floatingButton", true]];
  const QUALITY_NAMES = { 32: "480P", 64: "720P", 80: "1080P", 116: "1080P 60fps", 120: "4K", 0: "No limit" };
  const SLIDERS = {
    concurrency: { id: "concurrency", stops: [4, 8, 16, 32, 64, 128], usual: 8, text: String },
    bufferAheadSeconds: { id: "buffer-ahead", stops: [30, 45, 90, 180], usual: 45, text: (seconds) => `${seconds} s` },
    autoQualityMax: { id: "auto-quality-max", stops: [32, 64, 80, 116, 120, 0], usual: 0, text: (quality) => QUALITY_NAMES[quality] }
  };
  const MAX_CUSTOM_HOSTS = 32;
  const HOST_GROUPS = [["Mainland servers", cdn.MAINLAND_HOSTS], ["Overseas servers", cdn.OVERSEAS_HOSTS]];
  const ICON_URI = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAIAAAACACAYAAADDPmHLAAAACXBIWXMAAAsTAAALEwEAmpwYAAAHzklEQVR4nO2d248VNRjA58HLuySi0UcV/xoDMZHoEw8Gjcil3WVFjUIUb1FcNhC23x7kohFwTbyh4opGAVHuKBBhXcALBCTrgnAWzp6208909pAYg7LrtNPOnO+XfG9sOPN9v2k7baeTJARBEARBEARBEARBEAThEuxceZtm8JDi0CM5DCguhiSD85KDVBywHUNykDYHWS6ynECP5r0P2lxVwj6cs2KKZDBPcdgbOtmlCyb2SC7m2hwmZQO7+u5UTCyXHC4HT2TJQzIxqjh0I+u9I4kdnA03Sg7zJYd66MRVLaS9mRgswbk9NycxMjZ/1TTF4fvQiap+iINjvO+eJCYUg/vprofiWgMmLinWNyOJgSbvmyUZqPB3RnuF5ELLBeLRoMWXDB4JnYh2D8nF3IDNvtChE9DuIcdrML3Q4jdY7S7J4WLoi6eAlgRQH+NwbyHFx8X9N9FoH+KTj8EB+xjuXQDJYVHwi6XAa3cH0Om1+HY2qjUzRUXgcXYFuABu9yaAnd4NfZEUcL2uYJm/hR2a28fYBbQttJcFpNaqXvALpIAJdAVijnMBaEkXyiTfbqfFtwMLyYWJ4MIo+IRaAIPzalOdCdDayUPJ5+XJgeZipjMB7Fal0BdEAZPNQbczAVr71agIvDw5kEx86kwAxeFE6AuigEnmQAw5E0ByMUIFgFJJKBkMuxOAiWboC6KAyQnAYcyZAJR8KKWAJEAERVAkQPhEtGskVesCCqfRRLwyhubcBTQnzqI5MITpZ/tQv7kV9dINwfNBAoTmz1E0ewdRrxlA9cQbwQtOLUBIGk1Mtx9G/dKm4IW/GtQFhCA1mO4ZRPX82yRA6ccAeWgqTD/ejaqjj1qAthSghfnxV1RPraUuoF0FsJhTw6ieXkdjgHYVwGJ+PYdqUbFPCjQIjAxz4DgJ0K4twFX0W19QC9DOAuCfo4V1BeG6gIU1TLfsRXNmBPF8fUJh/639G/u3lRYAEdP3dlZbgPSzvRMu/D/D/q0vAa7727tWo3pmPeqX30G9biumXxxE8/sFdI1dW1AdFRZgMnf+tVqCYALwa4de/n62GOQS/eq7JEBZBFA2OgDTT3YjGif1H58lrGoLUNougE/g2gb2ORHAfH+iugLEOgh0ktiFNTRnR/ILcPZ8hQXwFFEIwAHT93fm/i1Yb5AAZRVAv9KfXwClSYCyCqCeXJNfgKYiAUorwFNr3cwIeu4yaQwQcRdgTg+TAGVtAdIPvs39W9JdR0mAUgqw0M1jYNq/jQQoowCpi4kgY1A993aFxgD/Y+KndBNBHe6mgs3gae/FL1SAPFO/ZZgK1j1uF4P0us+rJUCeOz+qxaCu1aieXY/6FX/LwdnewAKWgkmAGDEG9YoPCyk+dQERkn6+v7DiFypAWQaBITHHTqHqrFVUgIKirJiTZ7P1g6LzRQJEgDl0MkjxSYDQ6BTTzbsKG/GTABFhBk9nC0ahu0zqAkIJcGoY9YavUHWGezWcBIgAc+4CaviEBHBldFkxdgfwM+upBWhXASxm5FLh5weFGwNEui08OPUrqLvfq74Asb4YEgVXxlC/uKnaAsT6bmAsGPtyaAHnBpEAEWP2/VRdAagLmAAGUa/8sJoCxDoInPDv71qNaslb2WyeXr8V022HnGwEvebpYR1VFMBT5CXv/69XfpQt67pEr9pMApRFAHV1c+i727N3+1xg9g+RAKUSgLdag3Vbsy1e+X+U9vZEQF2ARwGUHex+edBNN+BpvYAE8CyAsi+J1hu5BbAvm5AAJesC1NVWYMeR3L/LHP2NBCirALq2Jb8A/zH7SV1A7AIs3RDtWQE0BihAALXojWiPiyEBihDgSQfHxZAAE0t2lF3ACxvzCzDq58QwagHKMgj84yIJUNYWIP3mSLTnBVALUJaJoB1H4hYgls/H5yXWqeB009dxfz5ecjESuvixCaDXDGQfiXSBj49MSgbDzgRQDI6HLn5ll4PP+JkFVFwMORNAchgIXfyqbghJP/jWS64kE586E0Bx6GkrAbqK2RKGUvn8oGS3MwE0732wCgLERvrlQW+50gv6HnAmAM6rTZVcGBLAIfUr3nYC2VrZmiUuUUzsIQHcYZ8i/OVTfJe4RnIxlwRwQ7rjsNeuUjJ4zLkAOGfFFMnEKI0B8mGO/PKf7z7kL74YtbVKfGBHliRAzq1f9gnD492vOLyW+AJZ7x0hW4Eyk9rvA3i881t3/yXsXHlb4hPJxBMkwCRoNDHd+FUhN4hk0JH4BmfDjYrBAWoBroNBND+cLOS7AK3Yb2uTFEGD1e6SHC5SF/AvhR88lR0xX1R+JIf62PxV05IiUaxvhuRCFylB1NQb2bq+PWq+yJy0anBfEgLZIWa3rQCpyV7vtusE2Ru+Ac4EtDN+TQ4PJyFp8r5ZkoGqnACNZnaejz3dy/z8O5rDP2fFTvu3jx/sEOj837/f+ZLBI0kMKA7T7SNIyIS0U8jx8VeYZv/fGFvYe3eop4M2i/12EJ7ECC5efIPkMJ9aA/Bx119WDJbg4v6bktjBBXC7YuL10GsHVQhpc8hgmfcZPh+MLyDB44rBrhj2E5QlZJYr8Z3kYg6y2i1JFcCOVbdqLmbaBSXJYYvicMzuNo5ly7kKUWgmmq0d18daOem2ObK5Cl0vgiAIgiAIgiAIgiAIomL8Bc0CR4+jT4wjAAAAAElFTkSuQmCC";
  const THEME_ICONS = `<svg class="icon-light" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"></path></svg>`
    + `<svg class="icon-dark" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M20.5 13.8A8.5 8.5 0 1 1 10.2 3.5a6.6 6.6 0 0 0 10.3 10.3z"></path></svg>`
    + `<svg class="icon-auto" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="10" cy="10" r="4"></circle><path d="M10 6a4 4 0 0 1 0 8z" fill="currentColor" stroke="none"></path><path d="M10 1.7v1.8M10 16.5v1.8M1.7 10h1.8M16.5 10h1.8M4.1 4.1l1.3 1.3M15.9 4.1l-1.3 1.3M4.1 15.9l1.3-1.3"></path><path d="M14.6 22.8l4.1-9 4.1 9M16 19.6h5.4"></path></svg>`;
  const THEME_LABELS = { auto: "Auto (follow system)", light: "Light", dark: "Dark" };
  const CHEVRON_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"></path></svg>`;
  const HELP_ICON = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.8 2.1c-.9.6-1.4 1.1-1.4 2.1"/><path d="M12 16.7v.1"/></svg>`;
  const KNOWN_HOSTS = HOST_GROUPS.flatMap(([, hosts]) => hosts);
  const RIPPLE_MS = 600;
  const RIPPLE_CSS = `
    .btr-ripple-host { overflow: hidden; }
    .btr-ripple { position: absolute; display: block; border-radius: 50%; transform: scale(0); background: var(--ripple, rgba(255, 255, 255, .15)); pointer-events: none; animation: btr-ripple ${RIPPLE_MS}ms linear forwards; }
    @keyframes btr-ripple { to { transform: scale(4); opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { .btr-ripple { display: none; } }
  `;
  function ripple(surface, event) {
    if (!surface) return;
    if (root.getComputedStyle(surface).position === "static") surface.style.position = "relative";
    surface.classList.add("btr-ripple-host");
    clearRipples(surface);
    const box = surface.getBoundingClientRect();
    const size = Math.max(surface.clientWidth, surface.clientHeight);
    const circle = document.createElement("btr-ripple");
    circle.className = "btr-ripple";
    circle.style.width = circle.style.height = `${size}px`;
    circle.style.left = `${event.clientX - box.left - size / 2}px`;
    circle.style.top = `${event.clientY - box.top - size / 2}px`;
    surface.append(circle);
    const timer = setTimeout(() => circle.remove(), RIPPLE_MS + 50);
    circle.addEventListener("animationend", () => {
      clearTimeout(timer);
      circle.remove();
    }, { once: true });
  }
  function clearRipples(scope) {
    for (const circle of scope?.querySelectorAll(".btr-ripple") || []) circle.remove();
  }
  const settingRow = ({ name, id = "", tip = "", control, under = "" }) => `
                <div class="row">
                  <div class="row-line">
                    <span class="row-title">${id ? `<label class="row-name" for="${id}">${name}</label>` : `<span class="row-name">${name}</span>`}${tip ? `<button class="row-help" type="button" aria-label="${tip}">${HELP_ICON}</button>` : ""}</span>
                    ${control}
                  </div>${under}
                </div>`;
  const switchRow = (name, id, tip) => settingRow({ name, id, tip, control: `<label class="switch"><input id="${id}" type="checkbox"><span></span></label>` });
  const sliderRow = (name, key, value, tip) => settingRow({ name, id: SLIDERS[key].id, tip, control: `<output id="${value}" for="${SLIDERS[key].id}"></output>`, under: `
                  <div class="slider"><i class="slider-fill" aria-hidden="true"></i><i class="slider-tick" aria-hidden="true"></i><input id="${SLIDERS[key].id}" type="range" min="0" max="${SLIDERS[key].stops.length - 1}" step="1"></div>` });
  const PANEL_HTML = `
    <main>
      <header>
        <img class="logo" src="${ICON_URI}" alt="" width="42" height="42">
        <div class="title">
          <div class="name">
            <h1>Thread Ripper</h1>
            <span class="version">v2026.12.9.2${SCRIPT_CHANNEL === "canary" ? '<b class="canary">Canary</b>' : ""}</span>
          </div>
          <button id="theme" class="theme-toggle" type="button" data-value="auto">${THEME_ICONS}</button>
        </div>
        <label class="switch" title="Turn on or off">
          <input id="enabled" type="checkbox">
          <span></span>
        </label>
      </header>
      <p id="also-running" class="also-running" role="alert" hidden></p>
      <p id="disabled-note" class="disabled-note" role="status" hidden>Thread Ripper is off. Turn on the switch at the top right to enable it.</p>

      <div class="view-main">
        <div class="block" data-needs-enabled>
          <h2 class="block-title">Takeover mode</h2>
          <section class="takeover-select" aria-label="Takeover mode">
            <label><input type="radio" name="takeover" value="full"><span>Full takeover</span></label>
            <label><input type="radio" name="takeover" value="compat"><span>Compatibility mode</span></label>
          </section>
          <p class="takeover-note"><span class="safari-note" hidden>Safari users should use Compatibility mode.<br><br></span>Full takeover: the fastest, but incompatible with almost all third-party extensions.<br>If you use third-party enhancement extensions or run into any problem, use Compatibility mode.</p>
        </div>
        <div class="block" data-needs-enabled>
          <h2 class="block-title">Status</h2>
          <button class="run-state" type="button" disabled>
            <span><b id="active-count">0</b> threads</span>
            <b class="run-speed">0 KB/s</b><span class="live-progress" hidden></span>${CHEVRON_ICON}
          </button>
        </div>
      </div>

      <details id="advanced" class="advanced">
        <summary>
          <span class="advanced-title">Advanced settings${CHEVRON_ICON}</span>
          <small>The defaults work best in almost every case. If you run into problems, changing some settings here may help.</small>
        </summary>
        <div class="advanced-page">
          <div class="page-bar">
            <button id="advanced-back" class="page-back" type="button" aria-label="Back">${CHEVRON_ICON}</button>
            <span class="page-title">Advanced settings</span>
          </div>
          <div class="tabs" role="tablist" aria-label="Advanced settings">
            <button id="tab-network" type="button" role="tab" data-tab="network" aria-controls="panel-network" aria-selected="true">Network</button>
            <button id="tab-buffer" type="button" role="tab" data-tab="buffer" aria-controls="panel-buffer" aria-selected="false" tabindex="-1">Buffer</button>
            <button id="tab-features" type="button" role="tab" data-tab="features" aria-controls="panel-features" aria-selected="false" tabindex="-1">Features</button>
            <button id="tab-interface" type="button" role="tab" data-tab="interface" aria-controls="panel-interface" aria-selected="false" tabindex="-1">Interface</button>
          </div>
          <div id="panel-network" class="tab-panel" role="tabpanel" aria-labelledby="tab-network" data-tab-panel="network">
            <div class="block" data-needs-enabled>
              <h2 class="block-title">CDN mode</h2>
              <section class="mode-select" aria-label="CDN mode">
                <label><input type="radio" name="mode" value="mainland"><span>Mainland</span></label>
                <label><input type="radio" name="mode" value="overseas"><span>Overseas</span></label>
                <label><input type="radio" name="mode" value="custom"><span>Custom</span></label>
              </section>
              <section id="custom-hosts" class="custom-hosts" aria-label="Custom servers" hidden>
                <div class="custom-head"><span>Custom servers</span><b id="custom-count">0</b></div>
                <p id="custom-empty" class="custom-note">No servers chosen yet; downloading from the mainland CDN for now.</p>
                <div id="known-hosts"></div>
                <fieldset class="host-group">
                  <legend>Add manually</legend>
                  <div id="manual-hosts" class="manual-hosts"></div>
                  <form id="host-form" class="host-form">
                    <input id="host-input" type="text" placeholder="e.g. upos-sz-mirrorali.bilivideo.com" spellcheck="false" autocomplete="off" aria-label="Server address">
                    <button class="link" type="submit">Add</button>
                  </form>
                  <p id="host-error" class="host-error" role="alert"></p>
                </fieldset>
                <p class="custom-note">Only Bilibili video servers are allowed (bilivideo.com, akamaized.net, etc.); video download addresses are never sent to other sites.</p>
              </section>
            </div>
            <div class="block" data-needs-enabled>
              <h2 class="block-title">Threads</h2>
              <section class="controls list">${switchRow("Auto thread count", "auto-concurrency", "Picks the thread count automatically from your network conditions. Recommended.")}${sliderRow("Threads", "concurrency", "thread-value", "Number of connections downloading at once.\nNot used when Auto thread count is on.")}
              </section>
            </div>
          </div>
          <div id="panel-buffer" class="tab-panel" role="tabpanel" aria-labelledby="tab-buffer" data-tab-panel="buffer" hidden>
            <div class="block" data-needs-enabled>
              <section class="controls buffer-controls list" aria-label="Buffer">${sliderRow("Buffer-ahead time", "bufferAheadSeconds", "buffer-value", "How far ahead to buffer in Full takeover.\nMay be capped by the browser's 150 MiB limit.")}${switchRow("Secondary buffer (experimental)", "secondary-buffer", "Tries to get around the browser's video buffer size limit.")}
              </section>
            </div>
          </div>
          <div id="panel-features" class="tab-panel" role="tabpanel" aria-labelledby="tab-features" data-tab-panel="features" hidden>
            <div class="block">
              <h2 class="block-title">Debug</h2>
              <section class="notice-controls list" aria-label="Debug">${settingRow({ name: "Diagnostics", tip: "Click when reporting a problem, then paste the content into an issue.\nIt contains no cookies, account info or download addresses.", control: '<span class="row-action"><span id="debug-copy-status" class="debug-copy-status" role="status"></span><button id="debug-copy" class="link" type="button">Copy</button></span>', under: `
                  <textarea id="debug-copy-text" class="debug-copy-text" readonly hidden aria-label="Diagnostics"></textarea>` })}
              </section>
            </div>
            <div class="block" data-needs-enabled>
              <h2 class="block-title">What to accelerate</h2>
              <section class="accel-controls list" aria-label="What to accelerate">${switchRow("Audio acceleration", "audio-acceleration", "When off, only video is accelerated; audio downloads as usual.")}${switchRow("Episode acceleration", "episode-enabled", "Accelerates anime, films, documentaries and other series,\nusing Compatibility mode.")}${switchRow("Live acceleration (experimental)", "live-enabled", "Accelerates live streams, plus playback and downloads on the live replay clip page\n(live.bilibili.com/web-cut).")}
              </section>
            </div>
            <div class="block" data-needs-enabled>
              <h2 class="block-title">Quality</h2>
              <section class="quality-controls list" aria-label="Quality">${switchRow("Smooth switching", "smooth-quality-switch", "In Full takeover, loads the new quality first, then switches the picture.\nApplies to manual switching and Auto quality.")}${sliderRow("Auto quality maximum", "autoQualityMax", "quality-value", "The highest quality “Auto” in the menu may choose,\nonly in Full takeover.")}
              </section>
            </div>
            <div class="block" data-needs-enabled>
              <h2 class="block-title">Site version</h2>
              <section class="site-controls list" aria-label="Site version">${switchRow("Block international site", "block-international", "Redirects Bilibili to its domestic (China) site.")}
              </section>
            </div>
          </div>
          <div id="panel-interface" class="tab-panel" role="tabpanel" aria-labelledby="tab-interface" data-tab-panel="interface" hidden>
            <div class="block">
              <section class="interface-controls list" aria-label="Interface">${switchRow("Floating button", "floating-button", "The round button in a corner of the page that opens this panel.")}
              </section>
            </div>
          </div>
        </div>
      </details>
    </main>
    <footer class="btr-footer">
      <button id="reset-settings" class="reset-settings" type="button">Restore defaults</button>
    </footer>`;
  const PANEL_CSS = `
    .btr-popup {
      --scheme: dark; --bg: #17191f; --surface: #20232a; --hover: #292d35;
      --divider: #343943; --control-border: #444b57;
      --text: #f5f7fb; --label: #c9ced9; --button-text: #d9dee8;
      --muted: #949baa; --subtle: #8a93a6; --switch: #313a4c; --track: #3a3e47;
      --error: #f28b85; --success: #9fd9a8; --focus: #fff; --tab: #343943; --tip: #464d5b;
      --shadow: 0 24px 60px rgba(0, 0, 0, .5), 0 2px 10px rgba(0, 0, 0, .3);
    }
    .btr-popup[data-theme="light"] {
      --scheme: light; --bg: #fff; --surface: #f4f5f8; --hover: #e8ebf0;
      --divider: #d6dae2; --control-border: #aeb6c4;
      --text: #202532; --label: #363f50; --button-text: #363f50;
      --muted: #596579; --subtle: #596579; --switch: #758197; --track: #d6dae2;
      --error: #b42318; --success: #227536; --focus: #244e9b; --tab: #fff; --tip: #30353f;
      --shadow: 0 24px 60px rgba(15, 23, 42, .18), 0 2px 10px rgba(15, 23, 42, .08);
    }
    * { box-sizing: border-box; }
    .btr-backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, .35); }
    .btr-popup { position: fixed; top: 72px; right: 24px; width: 360px; max-width: calc(100vw - 32px); max-height: calc(100vh - 96px); overflow: auto; border: 0; border-radius: 16px; box-shadow: var(--shadow); color-scheme: var(--scheme); font-family: Inter, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; background: var(--bg); color: var(--text); font-size: 14px; line-height: normal; text-align: left; user-select: none; -webkit-user-select: none; }
    input, textarea { user-select: text; -webkit-user-select: text; }
    /* The panel takes the focus when it opens, for the keyboard; it is no control to outline. */
    .btr-popup:focus { outline: none; }
    main { padding: 18px 18px 14px; }
    header { display: grid; grid-template-columns: 42px 1fr auto; align-items: center; gap: 11px; margin-bottom: 18px; }
    .logo { display: block; width: 42px; height: 42px; }
    h1 { margin: 0; font-size: 17px; letter-spacing: .2px; }
    .name { display: grid; gap: 2px; min-width: 0; }
    .version { color: var(--muted); font-size: 11px; line-height: 1.2; font-variant-numeric: tabular-nums; }
    .version .canary { margin-left: 6px; padding: 0 5px; border-radius: 4px; background: #f5b301; color: #1d1d1f; font-size: 10px; font-weight: 700; }
    /* With the master switch off the panel says so, and what only works with BTR on fades out
       and cannot be used: not Debug (the diagnostic copy) or the floating button,
       which still apply. */
    .disabled-note { margin: -10px 0 14px; padding: 8px 10px; border-radius: 8px; background: rgba(251, 114, 153, .16); color: var(--text); font-size: 12px; line-height: 1.55; }
    [data-needs-enabled] { transition: opacity .2s ease, filter .2s ease; }
    main.is-off [data-needs-enabled] { opacity: .38; filter: grayscale(1); pointer-events: none; user-select: none; }
    .also-running { margin: -10px 0 14px; padding: 8px 10px; border-radius: 8px; background: rgba(245, 179, 1, .16); color: var(--text); font-size: 12px; line-height: 1.55; }
    .title { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .theme-toggle { display: grid; flex: none; place-items: center; width: 26px; height: 26px; border-radius: 6px; color: var(--muted); transition: color 160ms ease, background 160ms ease; }
    .theme-toggle:hover { color: var(--text); background: var(--hover); }
    .theme-toggle:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .theme-toggle svg { width: 18px; height: 18px; }
    .theme-toggle { margin-left: -6px; padding: 0; border: 0; background: transparent; cursor: pointer; }
    .theme-toggle svg { display: none; }
    .theme-toggle[data-value="auto"] .icon-auto, .theme-toggle[data-value="light"] .icon-light, .theme-toggle[data-value="dark"] .icon-dark { display: block; }
    .switch { position: relative; display: block; width: 42px; height: 24px; }
    .switch input { position: absolute; inset: 0; z-index: 1; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
    .switch span { position: absolute; inset: 0; border-radius: 999px; background: var(--switch); cursor: pointer; transition: 160ms ease; }
    .switch span::after { content: ""; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; transition: 160ms ease; }
    .switch input:checked + span { background: #fb7299; }
    .switch input:checked + span::after { transform: translateX(18px); }
    .switch input:focus-visible + span { outline: 2px solid var(--focus); outline-offset: 3px; }
    .mode-select { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3px; padding: 3px; border-radius: 10px; background: var(--surface); }
    .mode-select label { position: relative; }
    .mode-select input { position: absolute; opacity: 0; }
    .mode-select span { display: block; padding: 8px 6px; border-radius: 7px; color: var(--muted); background: transparent; font-size: 12px; text-align: center; cursor: pointer; transition: background 180ms ease, color 180ms ease; }
    .mode-select input:not(:checked) + span:hover { color: var(--text); }
    .mode-select input:checked + span { color: #fff; background: #fb7299; }
    .mode-select input:focus-visible + span { outline: 2px solid var(--focus); outline-offset: -3px; }
    .takeover-select { display: grid; grid-template-columns: repeat(2, 1fr); gap: 3px; margin-bottom: 8px; padding: 3px; border-radius: 10px; background: var(--surface); }
    .takeover-select label { position: relative; }
    .takeover-select input { position: absolute; opacity: 0; }
    .takeover-select span { display: block; padding: 8px 6px; border-radius: 7px; color: var(--muted); background: transparent; font-size: 12px; text-align: center; cursor: pointer; transition: background 180ms ease, color 180ms ease; }
    .takeover-select input:not(:checked) + span:hover { color: var(--text); }
    .takeover-select input:checked + span { color: #fff; background: #fb7299; }
    .takeover-select input:focus-visible + span { outline: 2px solid var(--focus); outline-offset: -3px; }
    .takeover-note { margin: 0; padding: 0 2px; color: var(--subtle); font-size: 11px; line-height: 1.6; }
    .custom-hosts { margin-top: 8px; padding: 14px 16px; border-radius: 12px; background: var(--surface); }
    .custom-hosts[hidden] { display: none; }
    .custom-head { display: flex; align-items: center; justify-content: space-between; color: var(--label); font-size: 13px; }
    .custom-head b { min-width: 28px; padding: 2px 8px; border-radius: 5px; background: #fb7299; color: #fff; font-size: 12px; text-align: center; }
    .custom-note { margin: 8px 0 0; color: var(--subtle); font-size: 11px; line-height: 1.6; }
    .custom-note[hidden] { display: none; }
    .host-group { min-width: 0; margin: 12px 0 0; padding: 10px 0 0; border: 0; border-top: 1px solid var(--divider); }
    .host-group legend { padding: 0 0 4px; color: var(--label); font-size: 12px; }
    .host-option { display: flex; align-items: center; gap: 7px; margin-top: 7px; color: var(--label); font-size: 11px; overflow-wrap: anywhere; cursor: pointer; }
    .host-option input { flex: none; width: 14px; height: 14px; margin: 0; accent-color: #fb7299; cursor: pointer; }
    .manual-host { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 7px; color: var(--label); font-size: 11px; overflow-wrap: anywhere; }
    .manual-host button { flex: none; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--muted); font: inherit; line-height: 22px; cursor: pointer; transition: background 160ms ease, color 160ms ease; }
    .host-form { display: flex; align-items: center; gap: 6px; margin-top: 10px; }
    .host-form input { flex: 1; min-width: 0; padding: 7px 10px; border: 0; border-radius: 8px; background: var(--bg); color: var(--text); font: inherit; font-size: 12px; }
    .host-error { min-height: 0; margin: 6px 0 0; color: var(--error); font-size: 11px; }
    .host-error:empty { display: none; }
    .host-form input:focus-visible, .host-form button:focus-visible, .manual-host button:focus-visible, .host-option input:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    /* One kind of list for every setting: a card of rows, each a name with its control on the
       right and a slider under it where there is one. */
    .list { border-radius: 12px; background: var(--surface); }
    .row { padding: 11px 16px 12px; }
    .row + .row { border-top: 1px solid var(--divider); }
    .row-line { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 24px; }
    .row-title { display: flex; align-items: center; min-width: 0; }
    .row-name { min-width: 0; color: var(--label); font-size: 13px; }
    label.row-name { cursor: pointer; }
    .row .switch { flex: none; }
    output { flex: none; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
    .row.is-changed output { color: #fb7299; font-weight: 600; }
    .row.is-off .slider { opacity: .4; pointer-events: none; }
    /* The question mark beside a name, larger to the pointer than it looks. The explanation is
       its label, drawn as a bubble over it while the pointer or the keyboard is on it: it
       takes no room in the row and is gone the moment the pointer leaves. Where there is no
       room over the mark the bubble opens under it (.is-low). */
    .row-help { position: relative; display: grid; flex: none; place-items: center; width: 32px; height: 32px; margin: -4px 0 -4px -3px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--subtle); cursor: help; transition: color 160ms ease; }
    .row-help svg { width: 15px; height: 15px; }
    .row-help:hover, .row-help:focus-visible { color: var(--text); }
    .row-help:focus-visible { outline: 2px solid var(--focus); outline-offset: -7px; }
    .row-help::before, .row-help::after { position: absolute; z-index: 3; display: none; pointer-events: none; animation: btr-tip 140ms ease-out; }
    /* The tail: a triangle from the bubble's edge down to the mark, drawn over that edge and
       over the bubble's shadow so the two read as one shape. */
    .row-help::before { content: ""; bottom: calc(100% - 4px); left: 10px; z-index: 4; border: 6px solid transparent; border-bottom: 0; border-top-color: var(--tip); }
    .row-help::after { content: attr(aria-label); bottom: calc(100% + 1px); left: -44px; box-sizing: border-box; background: var(--tip); width: max-content; max-width: 260px; padding: 8px 11px; border-radius: 9px; box-shadow: 0 6px 18px rgba(0, 0, 0, .28); color: #fff; font-size: 11.5px; line-height: 1.6; text-align: left; white-space: pre-line; }
    .row-help.is-low::before { top: calc(100% - 4px); bottom: auto; border-top: 0; border-bottom: 6px solid var(--tip); }
    .row-help.is-low::after { top: calc(100% + 1px); bottom: auto; }
    .row-help:hover::before, .row-help:hover::after, .row-help:focus-visible::before, .row-help:focus-visible::after { display: block; }
    @keyframes btr-tip { from { opacity: 0; } }
    /* A slider: the mark (--mark) is the default, the colored part runs from it to the thumb (--at). */
    .slider { position: relative; height: 18px; margin-top: 5px; }
    .slider::before { content: ""; position: absolute; top: 7px; right: 0; left: 0; height: 4px; border-radius: 2px; background: var(--track); }
    .slider-fill { position: absolute; top: 7px; left: calc(7px + (100% - 14px) * min(var(--at, 0), var(--mark, 0))); width: calc((100% - 14px) * (max(var(--at, 0), var(--mark, 0)) - min(var(--at, 0), var(--mark, 0)))); height: 4px; border-radius: 2px; background: #fb7299; pointer-events: none; }
    .slider-tick { position: absolute; top: 4px; left: calc(7px + (100% - 14px) * var(--mark, 0)); width: 2px; height: 10px; margin-left: -1px; border-radius: 1px; background: var(--muted); opacity: .55; pointer-events: none; }
    input[type="range"] { position: absolute; inset: 0; width: 100%; height: 18px; margin: 0; appearance: none; -webkit-appearance: none; border: 0; outline: 0; background: transparent; cursor: pointer; }
    input[type="range"]::-webkit-slider-runnable-track { height: 18px; background: transparent; }
    input[type="range"]::-webkit-slider-thumb { width: 14px; height: 14px; margin-top: 2px; appearance: none; -webkit-appearance: none; border: 0; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1px rgba(0, 0, 0, .14), 0 1px 3px rgba(0, 0, 0, .32); }
    input[type="range"]::-moz-range-thumb { width: 14px; height: 14px; border: 0; border-radius: 50%; background: #fff; box-shadow: 0 0 0 1px rgba(0, 0, 0, .14), 0 1px 3px rgba(0, 0, 0, .32); }
    input[type="range"]:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 2px #fb7299, 0 1px 3px rgba(0, 0, 0, .32); }
    /* A quiet button: the one kind for what a row or a form does. */
    .link { flex: none; padding: 4px 8px; border: 0; border-radius: 6px; background: transparent; color: #fb7299; font: inherit; font-size: 12px; cursor: pointer; transition: background 160ms ease; }
    .link:hover { background: var(--hover); }
    .link:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .row-action { display: flex; flex: none; align-items: center; gap: 6px; min-width: 0; }
    .manual-host button:hover { background: var(--hover); color: var(--text); }
    .debug-copy-status { color: var(--success); font-size: 11px; }
    .debug-copy-status.failed { color: var(--error); }
    /* Restore defaults and Close: the two buttons of the panel, side by side and of one shape. */
    .reset-settings, .btr-close { min-width: 0; margin: 0; padding: 11px 8px; border: 0; border-radius: 12px; font: inherit; font-size: 13px; text-align: center; cursor: pointer; transition: background 160ms ease, color 160ms ease; }
    .reset-settings { background: var(--surface); color: var(--label); }
    .reset-settings:hover { background: var(--hover); }
    .reset-settings[data-asking] { color: var(--error); font-weight: 600; }
    .reset-settings:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .debug-copy-text { width: 100%; height: 120px; margin-top: 10px; padding: 6px; border: 1px solid var(--control-border); border-radius: 6px; background: var(--bg); color: var(--button-text); font: 11px/1.4 Consolas, monospace; resize: vertical; }
    .debug-copy-text[hidden] { display: none; }
    /* Status. Where BTR Stats can be opened (a page with a player), the card is the way
       to it and says so with an arrow. */
    .run-state { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 10px; width: 100%; padding: 12px 16px; border: 0; border-radius: 12px; background: var(--surface); color: var(--label); font: inherit; font-size: 13px; text-align: left; cursor: pointer; transition: background 160ms ease; }
    .run-state:hover { background: var(--hover); }
    .run-state:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .run-state:disabled { background: var(--surface); cursor: default; }
    .run-state:disabled svg { display: none; }
    .run-state svg { flex: none; align-self: center; width: 16px; height: 16px; color: var(--muted); transform: rotate(-90deg); }
    .run-speed { margin-left: auto; }
    .live-progress { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
    .live-progress[hidden] { display: none; }
    .run-state b { color: var(--text); font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }
    /* Restore defaults and Close stay at the bottom of every page of the panel, solid for the content
       scrolling under them. */
    .btr-footer { position: sticky; bottom: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 8px 18px 16px; background: var(--bg); box-shadow: 0 -10px 12px var(--bg); }
    .btr-close { background: #4a515e; color: #fff; font-weight: 600; }
    .btr-close:hover { background: #565e6c; }
    .btr-popup[data-theme="light"] .btr-close { background: #dde1e8; color: #1f2329; }
    .btr-popup[data-theme="light"] .btr-close:hover { background: #d0d5de; }
    .btr-close:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .advanced > summary { display: block; padding: 14px 16px; border-radius: 12px; background: var(--surface); list-style: none; cursor: pointer; transition: background 160ms ease; }
    .advanced > summary::-webkit-details-marker { display: none; }
    .advanced > summary:hover { background: var(--hover); }
    .advanced > summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .advanced-title { display: flex; align-items: center; justify-content: space-between; color: var(--label); font-size: 13px; }
    .advanced-title svg { flex: none; width: 16px; height: 16px; color: var(--muted); }
    .advanced > summary small { display: block; margin-top: 6px; color: var(--subtle); font-size: 11px; line-height: 1.6; }
    .view-main, .tab-panel { display: grid; gap: 14px; align-content: start; min-width: 0; }
    .view-main { margin-bottom: 14px; }
    .tab-panel[hidden], [data-host-hidden] { display: none !important; }
    .block { min-width: 0; }
    .block-title { margin: 0 0 6px 2px; color: var(--subtle); font-size: 11px; font-weight: 600; line-height: 1.4; }
    /* Advanced settings is a page of its own: its entry leads in, its bar back, and its tabs keep each
       part short enough for one screen. */
    main.is-advanced .view-main, main.is-advanced .advanced > summary { display: none; }
    .advanced > summary .advanced-title svg { transform: rotate(-90deg); }
    .page-bar { display: flex; align-items: center; gap: 4px; margin: -4px 0 12px -6px; }
    .page-back { display: grid; flex: none; place-items: center; width: 30px; height: 30px; padding: 0; border: 0; border-radius: 8px; background: transparent; color: var(--muted); cursor: pointer; transition: background 160ms ease, color 160ms ease; }
    .page-back:hover { background: var(--hover); color: var(--text); }
    .page-back:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
    .page-back svg { width: 18px; height: 18px; transform: rotate(90deg); }
    .page-title { color: var(--text); font-size: 15px; font-weight: 600; }
    /* Further from what is under it than the blocks are from each other, so the tabs do not
       read as one more block of the page they switch. */
    .tabs { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3px; margin-bottom: 24px; padding: 3px; border-radius: 10px; background: var(--surface); }
    .tabs button { padding: 7px 4px; border: 0; border-radius: 7px; background: transparent; color: var(--muted); font: inherit; font-size: 12px; cursor: pointer; transition: background 180ms ease, color 180ms ease; }
    .tabs button:hover { color: var(--text); }
    .tabs button[aria-selected="true"] { background: var(--tab); color: var(--text); font-weight: 600; box-shadow: 0 1px 2px rgba(0, 0, 0, .12); }
    .tabs button:focus-visible { outline: 2px solid var(--focus); outline-offset: -2px; }
    .host-option { border-radius: 4px; }
    .btr-popup { --ripple: rgba(251, 114, 153, .35); }
    .btr-popup[data-theme="light"] { --ripple: rgba(251, 114, 153, .3); }
    .mode-select input:checked + span, .takeover-select input:checked + span, .switch input:checked + span { --ripple: rgba(255, 255, 255, .35); }
    ${RIPPLE_CSS}
  `;
  const LAUNCHER_CSS = `
    .btr-launcher { position: fixed; right: 76px; bottom: 116px; display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: #fb7299; color: #fff; font: 700 13px/1 Inter, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; letter-spacing: .3px; cursor: grab; opacity: .6; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; box-shadow: 0 4px 14px rgba(0, 0, 0, .25); transition: opacity 160ms ease, transform 160ms ease, left 180ms ease, right 180ms ease; }
    .btr-launcher:hover, .btr-launcher:focus-visible { opacity: 1; transform: scale(1.06); }
    .btr-launcher:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
    .btr-launcher.dragging { cursor: grabbing; opacity: 1; transform: scale(1.1); transition: opacity 160ms ease, transform 160ms ease; }
    @media (max-width: 700px) { .btr-launcher { width: 40px; height: 40px; font-size: 12px; } }
    .btr-launcher { --ripple: rgba(255, 255, 255, .35); }
    .btr-launcher.guiding { opacity: 1; animation: btr-guide-pulse 1.6s ease-in-out infinite; }
    @keyframes btr-guide-pulse { 50% { transform: scale(1.14); } }
    @media (prefers-reduced-motion: reduce) { .btr-launcher.guiding { animation: none; } }
    ${RIPPLE_CSS}
  `;
  const GUIDE_CSS = `
    .btr-guide { position: fixed; inset: 0; background: rgba(0, 0, 0, .72); cursor: pointer; font: 16px/1.5 Inter, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif; }
    .btr-guide p { position: absolute; left: 50%; top: 42%; margin: 0; color: #fff; font-size: 22px; white-space: nowrap; transform: translate(-50%, -50%); }
    .btr-guide b { color: #fb7299; font-weight: 700; }
    .btr-guide svg { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
    .btr-guide path { fill: none; stroke: #fff; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
    @media (max-width: 480px) { .btr-guide p { font-size: 17px; } }
  `;
  const GUIDE_COOKIE = "BTR.guideDone";
  function writeGuideCookie(value, seconds) {
    if (hostApp) return;
    try { document.cookie = `${GUIDE_COOKIE}=${value}; domain=.bilibili.com; path=/; max-age=${seconds}; SameSite=Lax; Secure`; } catch (_error) {}
  }
  function guideMarked() {
    if (hostApp) return false;
    try { return document.cookie.split("; ").includes(`${GUIDE_COOKIE}=1`); } catch (_error) { return false; }
  }
  const markGuide = () => writeGuideCookie("1", 315360000);
  const forgetGuide = () => writeGuideCookie("", 0);
  let current = null;
  let latestSettings = null;
  let latestStats = null;
  function liveModules() {
    const modules = [];
    const visit = (view) => {
      try {
        const api = view.__biliThreadRipperLiveDebug;
        if (api && typeof api.getStats === "function") modules.push({ view, api });
        for (let i = 0; i < view.frames.length; i += 1) visit(view.frames[i]);
      } catch (_error) {   }
    };
    visit(root);
    return modules;
  }
  function diagnostics() {
    const readErrors = [];
    const errorText = (error) => String(error?.message || error?.name || error || "unknown error").slice(0, 160);
    const read = (name, fact, fallback = null) => {
      try { return fact(); } catch (error) {
        readErrors.push(`${name}: ${errorText(error)}`);
        return fallback;
      }
    };
    const cookie = (name) => {
      const value = (new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(document.cookie) || [])[1];
      if (value === undefined) return undefined;
      try { return decodeURIComponent(value); } catch (_error) { return value; }
    };
    const snapshot = {
      capturedAt: Date.now(),
      timeOrigin: performance.timeOrigin,
      now: performance.now(),
      btr: read("btr", () => ({
        version: "2026.12.9.1",
        channel: SCRIPT_CHANNEL,
        otherBuild: ["stable", "canary"].includes(otherScript()) ? otherScript() : "",
        scriptManager: document.documentElement?.getAttribute("data-btr-userscript-manager") || "",
        host: hostApp ? "desktop" : "userscript"
      })),
      env: read("env", () => ({ userAgent: navigator.userAgent, language: navigator.language, viewport: `${root.innerWidth}x${root.innerHeight}`, page: `${location.origin}${location.pathname}` })),
      settings: latestSettings ? { ...latestSettings } : null,
      site: read("site", () => {
        const marks = document.documentElement?.dataset || {};
        const userSite = String(cookie("user_site") ?? "").toUpperCase();
        let accountSites = null;
        try {
          const sites = JSON.parse(cookie("default_sites") ?? "null");
          if (Array.isArray(sites)) accountSites = sites.map((item) => (["CN", "OVERSEAS"].includes(String(item).toUpperCase()) ? String(item).toUpperCase() : "other"));
        } catch (_error) {}
        const lang = cookie("lang") ?? "";
        return {
          international: Boolean(root.__BTR_BILIBILI_SITE__?.domesticAddress(location.href)),
          signedIn: /(?:^|;\s*)DedeUserID=/.test(document.cookie),
          userSite: ["", "CN", "OVERSEAS"].includes(userSite) ? userSite : "other",
          accountSites,
          lang: /^[A-Za-z]{1,8}(?:[-_][A-Za-z0-9]{1,8}){0,3}$/.test(lang) || !lang ? lang : "other",
          guard: marks.btrSiteGuard === "on" ? "on" : typeof root.navigation?.addEventListener === "function" ? "off" : "unsupported",
          redirectsBlocked: Number(marks.btrSiteRedirectsBlocked) || 0,
          gaveUp: marks.btrSiteGaveUp === "true"
        };
      }),
      video: read("video", () => {
        const api = root.__biliThreadRipperDebug;
        return typeof api?.report === "function" ? JSON.parse(api.report()) : null;
      }),
      stats: read("stats", () => root.__biliThreadRipperDebug?.getStats?.() ?? null),
      autoThreads: read("autoThreads", () => root.__BILI_IDM_DOWNLOADER_FACTORY__?.autoConcurrency?.status?.() ?? null),
      media: read("media", () => root.__BTR_RUNTIME_NOTICES__?.history?.() ?? [], []),
      live: read("live", () => {
        const modules = [];
        let frames = 0;
        for (const { view, api } of liveModules()) {
          const frame = view === root ? "top" : `iframe ${++frames}`;
          read(`live ${frame}`, () => modules.push({
            frame,
            timeOriginDelta: Math.round((Number(view.performance?.timeOrigin) || performance.timeOrigin) - performance.timeOrigin),
            stats: api.getStats(),
            context: api.getContext?.() ?? null,
            events: api.getEvents?.() ?? []
          }));
        }
        return modules;
      }, []),
      readErrors
    };
    try {
      const formatter = root.__BTR_DIAGNOSTIC_REPORT__;
      if (typeof formatter?.render !== "function") throw new Error("the formatter is not loaded");
      return String(formatter.render(snapshot));
    } catch (error) {
      const text = `BTR diagnostics: formatter failed: ${errorText(error)}\n${JSON.stringify(snapshot, null, 1)}`;
      return text.replace(/((?:https?:)?\/\/[^\s"'?#]+)[?#][^\s"']*/gi, "$1").replace(/[^\x00-\x7f]/g, "?");
    }
  }
  const post = (type, payload) => root.postMessage({ channel: CHANNEL, type, payload }, "*");
  function open(options = {}) {
    if (current) return;
    const dialog = document.createElement("dialog");
    dialog.id = DIALOG_ID;
    dialog.style.cssText = "all:initial!important;display:block!important;position:fixed!important;inset:0!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;background:transparent!important;overflow:visible!important;z-index:2147483646!important;";
    const dialogStyle = document.createElement("style");
    dialogStyle.textContent = `#${DIALOG_ID}::backdrop{background:transparent}`;
    const host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;";
    dialog.append(dialogStyle, host);
    const shadow = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = PANEL_CSS + (hostApp?.css || "");
    const backdrop = document.createElement("div");
    backdrop.className = "btr-backdrop";
    const panel = document.createElement("div");
    panel.className = "btr-popup";
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Thread Ripper settings");
    panel.tabIndex = -1;
    panel.innerHTML = PANEL_HTML;
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "btr-close";
    closeButton.textContent = "Close";
    panel.querySelector(".btr-footer").append(closeButton);
    shadow.append(style, backdrop, panel);
    panel.querySelector(".safari-note").hidden = !/apple/i.test(navigator.vendor || "");
    const $ = (id) => shadow.getElementById(id);
    const other = otherScript();
    if (other) {
      const alsoRunning = $("also-running");
      alsoRunning.textContent = `Stable and Canary are both enabled. Running now: ${CHANNEL_NAMES[SCRIPT_CHANNEL]}, ${CHANNEL_NAMES[other] || other} is not running. Enable only one of them in your script manager.`;
      alsoRunning.hidden = false;
    }
    for (const selector of hostApp?.hide || []) {
      for (const node of panel.querySelectorAll(selector)) (node.closest(".block") || node).dataset.hostHidden = "";
    }
    hostApp?.mount?.(panel);
    const advanced = $("advanced");
    const panelMain = panel.querySelector("main");
    const tabs = [...panel.querySelectorAll('[role="tab"]:not([data-host-hidden])')];
    const tabPanels = [...panel.querySelectorAll("[data-tab-panel]")];
    const still = () => root.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const EASE = "cubic-bezier(.2, .8, .2, 1)";
    const resize = (change) => {
      const from = panel.offsetHeight;
      change();
      const to = panel.offsetHeight;
      if (still() || Math.abs(to - from) < 2) return;
      panel.style.overflow = "hidden";
      panel.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 240, easing: EASE }).finished
        .finally(() => { panel.style.overflow = ""; }).catch(() => {});
    };
    const enter = (node, from) => {
      if (node && !still()) node.animate([{ opacity: 0, transform: from }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE });
    };
    let advancedTab = "network";
    const selectTab = (name) => {
      advancedTab = name;
      for (const tab of tabs) {
        tab.setAttribute("aria-selected", String(tab.dataset.tab === name));
        tab.tabIndex = tab.dataset.tab === name ? 0 : -1;
      }
      for (const part of tabPanels) part.hidden = part.dataset.tabPanel !== name;
    };
    const showAdvanced = (show, animate = true) => {
      const change = () => {
        advanced.open = show;
        panelMain.classList.toggle("is-advanced", show);
      };
      if (!animate) return change();
      clearRipples(panel);
      resize(change);
      enter(panel.querySelector(show ? ".advanced-page" : ".view-main"), show ? "translateX(18px)" : "translateX(-18px)");
    };
    selectTab("network");
    showAdvanced(options.advanced === true, false);
    advanced.querySelector("summary").addEventListener("click", (event) => {
      event.preventDefault();
      showAdvanced(true);
      if (event.detail === 0) $("advanced-back").focus();
    });
    $("advanced-back").addEventListener("click", (event) => {
      showAdvanced(false);
      if (event.detail === 0) advanced.querySelector("summary").focus();
    });
    for (const tab of tabs) {
      tab.addEventListener("click", () => {
        if (tab.dataset.tab === advancedTab) return;
        resize(() => selectTab(tab.dataset.tab));
        enter(tabPanels.find((part) => !part.hidden), "translateY(6px)");
      });
    }
    panel.querySelector(".tabs").addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const next = tabs[(tabs.findIndex((tab) => tab.dataset.tab === advancedTab) + step + tabs.length) % tabs.length];
      next.focus();
      next.click();
    });
    panel.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !(event.target instanceof Element)) return;
      const target = event.target.closest("button:not(.row-help), a[href], summary, .switch, .mode-select label, .takeover-select label, .host-option");
      if (!target || target.matches(":disabled")) return;
      ripple(target.matches(".switch, .mode-select label, .takeover-select label") ? target.querySelector("span") : target, event);
    });
    const enabled = $("enabled");
    const disabledNote = $("disabled-note");
    const needsEnabled = [...panel.querySelectorAll("[data-needs-enabled]")];
    const theme = $("theme");
    const systemTheme = root.matchMedia("(prefers-color-scheme: dark)");
    const systemColors = () => (systemTheme.matches ? "dark" : "light");
    const applyTheme = () => {
      panel.dataset.theme = theme.dataset.value === "auto" ? systemColors() : theme.dataset.value;
    };
    const showTheme = (value) => {
      theme.dataset.value = value;
      theme.title = `Panel theme: ${THEME_LABELS[value]}. Click to switch`;
      theme.setAttribute("aria-label", theme.title);
      applyTheme();
    };
    systemTheme.addEventListener("change", applyTheme);
    const resetSettings = $("reset-settings");
    const customSection = $("custom-hosts");
    const hostInput = $("host-input");
    const hostError = $("host-error");
    const activeCount = $("active-count");
    const totalSpeed = panel.querySelector(".run-speed");
    const liveProgress = panel.querySelector(".live-progress");
    let customHosts = [];
    const save = (update) => post("settings-update", update);
    function showSlider(key, value) {
      const { id, stops, usual, text } = SLIDERS[key];
      const input = $(id), row = input.closest(".row"), top = stops.length - 1;
      const index = stops.indexOf(stops.includes(Number(value)) ? Number(value) : usual);
      const off = key === "concurrency" && $("auto-concurrency").checked;
      input.value = String(index);
      input.disabled = off;
      input.setAttribute("aria-valuetext", text(stops[index]));
      input.parentElement.style.setProperty("--mark", String(stops.indexOf(usual) / top));
      input.parentElement.style.setProperty("--at", String(index / top));
      row.querySelector("output").value = off ? "Auto" : text(stops[index]);
      row.classList.toggle("is-off", off);
      row.classList.toggle("is-changed", !off && stops[index] !== usual);
    }
    function setMode(mode) {
      for (const radio of shadow.querySelectorAll('input[name="mode"]')) radio.checked = radio.value === mode;
      customSection.hidden = mode !== "custom";
    }
    function renderHosts() {
      $("custom-count").textContent = String(customHosts.length);
      $("custom-empty").hidden = customHosts.length > 0;
      const known = $("known-hosts");
      known.replaceChildren(...HOST_GROUPS.map(([title, hosts]) => {
        const group = document.createElement("fieldset");
        group.className = "host-group";
        const legend = document.createElement("legend");
        legend.textContent = title;
        group.append(legend, ...hosts.map((value) => {
          const label = document.createElement("label");
          label.className = "host-option";
          const input = document.createElement("input");
          input.type = "checkbox";
          input.value = value;
          input.checked = customHosts.includes(value);
          const text = document.createElement("span");
          text.textContent = value;
          label.append(input, text);
          return label;
        }));
        return group;
      }));
      $("manual-hosts").replaceChildren(...customHosts.filter((value) => !KNOWN_HOSTS.includes(value)).map((value) => {
        const row = document.createElement("div");
        row.className = "manual-host";
        const text = document.createElement("span");
        text.textContent = value;
        const remove = document.createElement("button");
        remove.type = "button";
        remove.dataset.remove = value;
        remove.textContent = "×";
        remove.setAttribute("aria-label", `Remove ${value}`);
        row.append(text, remove);
        return row;
      }));
    }
    function setCustomHosts(next) {
      customHosts = next;
      renderHosts();
      save({ customHosts });
    }
    function render(settings) {
      showTheme(settings.theme);
      enabled.checked = settings.enabled;
      disabledNote.hidden = settings.enabled !== false;
      panelMain.classList.toggle("is-off", settings.enabled === false);
      for (const node of needsEnabled) node.inert = settings.enabled === false;
      for (const radio of shadow.querySelectorAll('input[name="takeover"]')) radio.checked = radio.value === settings.takeover;
      for (const [id, key, usual] of SWITCHES) $(id).checked = usual ? settings[key] !== false : settings[key] === true;
      for (const key of Object.keys(SLIDERS)) showSlider(key, settings[key]);
      setMode(settings.mode);
      customHosts = settings.customHosts;
      renderHosts();
    }
    enabled.addEventListener("change", () => save({ enabled: enabled.checked }));
    theme.addEventListener("click", () => {
      const system = systemColors();
      const other = system === "dark" ? "light" : "dark";
      const current = theme.dataset.value;
      const next = current === "auto" ? other : current === other ? system : "auto";
      showTheme(next);
      save({ theme: next });
    });
    for (const [id, key] of SWITCHES) $(id).addEventListener("change", (event) => save({ [key]: event.target.checked }));
    for (const [key, { id, stops }] of Object.entries(SLIDERS)) {
      $(id).addEventListener("input", (event) => {
        const value = stops[Number(event.target.value)];
        showSlider(key, value);
        save({ [key]: value });
      });
    }
    const placeBubble = (event) => {
      const help = event.target instanceof Element ? event.target.closest(".row-help") : null;
      if (help) help.classList.toggle("is-low", help.getBoundingClientRect().top - panel.getBoundingClientRect().top < 96);
    };
    panel.addEventListener("pointerover", placeBubble);
    panel.addEventListener("focusin", placeBubble);
    for (const radio of shadow.querySelectorAll('input[name="mode"]')) {
      radio.addEventListener("change", () => {
        if (!radio.checked) return;
        setMode(radio.value);
        save({ mode: radio.value });
      });
    }
    for (const radio of shadow.querySelectorAll('input[name="takeover"]')) {
      radio.addEventListener("change", () => { if (radio.checked) save({ takeover: radio.value }); });
    }
    $("known-hosts").addEventListener("change", (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || !KNOWN_HOSTS.includes(input.value)) return;
      if (input.checked && customHosts.length >= MAX_CUSTOM_HOSTS) {
        input.checked = false;
        hostError.textContent = `Choose at most ${MAX_CUSTOM_HOSTS} servers.`;
        return;
      }
      hostError.textContent = "";
      setCustomHosts(input.checked ? [...customHosts.filter((value) => value !== input.value), input.value] : customHosts.filter((value) => value !== input.value));
    });
    $("manual-hosts").addEventListener("click", (event) => {
      const value = event.target instanceof HTMLElement ? event.target.dataset.remove : "";
      if (value) setCustomHosts(customHosts.filter((item) => item !== value));
    });
    $("host-form").addEventListener("submit", (event) => {
      event.preventDefault();
      const value = core.normalizeCdnHost(hostInput.value);
      if (!value) hostError.textContent = "This is not a Bilibili video server address.";
      else if (customHosts.includes(value)) hostError.textContent = "This server is already in the list.";
      else if (customHosts.length >= MAX_CUSTOM_HOSTS) hostError.textContent = `Choose at most ${MAX_CUSTOM_HOSTS} servers.`;
      else {
        hostError.textContent = "";
        hostInput.value = "";
        setCustomHosts([...customHosts, value]);
      }
    });
    let resetAsked = 0;
    const stopAsking = () => {
      root.clearTimeout(resetAsked);
      delete resetSettings.dataset.asking;
      resetSettings.textContent = "Restore defaults";
    };
    resetSettings.addEventListener("click", () => {
      if (resetSettings.dataset.asking) {
        stopAsking();
        forgetGuide();
        post("settings-reset");
        current?.close();
        return;
      }
      resetSettings.dataset.asking = "true";
      resetSettings.textContent = "Confirm?";
      resetAsked = root.setTimeout(stopAsking, 4000);
    });
    resetSettings.addEventListener("blur", stopAsking);
    const copyStatus = $("debug-copy-status");
    const copyText = $("debug-copy-text");
    const copyButton = $("debug-copy");
    let copyDoneTimer = 0;
    copyButton.addEventListener("click", async () => {
      const text = diagnostics();
      let copied = false;
      try { await navigator.clipboard.writeText(text); copied = true; } catch (_error) {}
      if (!copied) {
        copyText.hidden = false;
        copyText.value = text;
        copyText.focus();
        copyText.select();
        try { copied = document.execCommand("copy"); } catch (_error) {}
      }
      root.clearTimeout(copyDoneTimer);
      copyStatus.classList.toggle("failed", !copied);
      copyStatus.textContent = copied ? "" : "Couldn't copy automatically; please copy the text below by hand";
      if (!copied) return;
      if (!copyButton.style.minWidth) copyButton.style.minWidth = `${copyButton.offsetWidth}px`;
      copyButton.textContent = "Copied";
      copyDoneTimer = root.setTimeout(() => { copyButton.textContent = "Copy"; }, 2500);
    });
    const keepKeys = (event) => { if (event.key !== "Escape") event.stopPropagation(); };
    for (const type of ["keydown", "keyup", "keypress"]) panel.addEventListener(type, keepKeys);
    const runState = panel.querySelector(".run-state");
    runState.disabled = !root.__BILI_STATS_PANEL__?.available();
    runState.addEventListener("click", () => { if (root.__BILI_STATS_PANEL__.open()) close(); });
    const shown = { threads: 0, speed: 0 };
    let rollFrame = 0;
    const showRunState = (threads, speed) => {
      activeCount.textContent = String(Math.round(threads));
      totalSpeed.textContent = core.formatSpeed(speed);
    };
    const refresh = () => {
      const from = { ...shown };
      if (root.__biliThreadRipperLiveDebug) {
        const samples = liveModules().map(({ api }) => api.getStats());
        shown.threads = samples.reduce((total, sample) => total + Math.max(0, Math.trunc(Number(sample?.activeThreads) || 0)), 0);
        shown.speed = samples.reduce((total, sample) => total + Math.max(0, Number(sample?.totalSpeedBps) || 0), 0);
        const served = samples.reduce((total, sample) => total + Math.max(0, Math.trunc(Number(sample?.acceleratedRequests) || 0)), 0);
        liveProgress.hidden = !latestSettings?.liveEnabled;
        const nativePlayback = samples.some((sample) => sample?.playerState === "native-hls")
          && !samples.some((sample) => sample?.playerState === "ready");
        liveProgress.textContent = nativePlayback ? "Browser's native HLS playback" : `Accelerated ${served} segments`;
      } else {
        shown.threads = Math.max(0, Math.trunc(Number(latestStats?.activeThreads) || 0));
        shown.speed = Math.max(0, Number(latestStats?.totalSpeedBps) || 0);
        post("get-stats");
      }
      root.cancelAnimationFrame(rollFrame);
      if (still() || (from.threads === shown.threads && from.speed === shown.speed)) showRunState(shown.threads, shown.speed);
      else {
        const startedAt = performance.now();
        const roll = (now) => {
          if (current?.host !== host) return;
          const progress = Math.min(1, (now - startedAt) / 360);
          const eased = 1 - (1 - progress) ** 3;
          showRunState(from.threads + (shown.threads - from.threads) * eased, from.speed + (shown.speed - from.speed) * eased);
          if (progress < 1) rollFrame = root.requestAnimationFrame(roll);
        };
        rollFrame = root.requestAnimationFrame(roll);
      }
    };
    const timer = setInterval(refresh, 400);
    const onKey = (event) => { if (event.key === "Escape") close(); };
    launcher?.finishGuide();
    const close = () => {
      if (current?.host !== host) return;
      current = null;
      clearInterval(timer);
      root.cancelAnimationFrame(rollFrame);
      systemTheme.removeEventListener("change", applyTheme);
      launcher?.apply();
      document.removeEventListener("keydown", onKey, true);
      clearRipples(panel);
      dialog.remove();
    };
    current = { host, close, render };
    launcher?.apply();
    backdrop.addEventListener("click", close);
    closeButton.addEventListener("click", close);
    document.addEventListener("keydown", onKey, true);
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
    (document.body || document.documentElement).append(dialog);
    try { dialog.showModal(); }
    catch (_error) { dialog.setAttribute("open", ""); }
    render(latestSettings || core.normalizeSettings({ autoConcurrency: true }));
    post("get-settings");
    refresh();
    panel.focus();
  }
  const toggle = () => (current ? current.close() : open());
  const launcher = (() => {
    if (root.top !== root) return null;
    const MARGIN = 12;
    const DRAG_SLOP = 4;
    const SNAP_PX = 72;
    let host = null;
    let button = null;
    let wanted = true;
    let leftRatio = null;
    let topRatio = null;
    let dragging = null;
    let guide = null;
    let guideAnswered = null;
    function finishGuide() {
      if (guideAnswered === true && !guide) return;
      guideAnswered = true;
      markGuide();
      post("settings-update", { guideDone: true });
      hideGuide();
    }
    function hideGuide() {
      if (!guide) return;
      root.cancelAnimationFrame(guide.frame);
      guide.host.remove();
      guide = null;
      button?.classList.remove("guiding");
    }
    function drawGuide() {
      if (!guide || !button?.isConnected) return;
      guide.frame = root.requestAnimationFrame(drawGuide);
      const target = button.getBoundingClientRect(), text = guide.text.getBoundingClientRect();
      const toX = target.left + target.width / 2, toY = target.top + target.height / 2;
      const fromX = text.left + text.width / 2, fromY = text.top + text.height / 2;
      const distance = Math.hypot(toX - fromX, toY - fromY) || 1;
      const unitX = (toX - fromX) / distance, unitY = (toY - fromY) / distance;
      const leave = Math.min(unitX ? (text.width / 2 + 14) / Math.abs(unitX) : Infinity, unitY ? (text.height / 2 + 14) / Math.abs(unitY) : Infinity);
      const stop = target.width / 2 + 16;
      if (distance - leave - stop < 24) { guide.arrow.setAttribute("d", ""); return; }
      const startX = fromX + unitX * leave, startY = fromY + unitY * leave;
      const endX = toX - unitX * stop, endY = toY - unitY * stop;
      const bend = (distance - leave - stop) * .18;
      const bendX = (startX + endX) / 2 - unitY * bend, bendY = (startY + endY) / 2 + unitX * bend;
      const angle = Math.atan2(endY - bendY, endX - bendX);
      const barb = (side) => `${(endX - 15 * Math.cos(angle + side)).toFixed(1)} ${(endY - 15 * Math.sin(angle + side)).toFixed(1)}`;
      guide.arrow.setAttribute("d", `M${startX.toFixed(1)} ${startY.toFixed(1)} Q${bendX.toFixed(1)} ${bendY.toFixed(1)} ${endX.toFixed(1)} ${endY.toFixed(1)} M${barb(.5)} L${endX.toFixed(1)} ${endY.toFixed(1)} L${barb(-.5)}`);
    }
    function showGuide() {
      const guideHost = document.createElement("div");
      guideHost.id = GUIDE_ID;
      guideHost.style.cssText = "all:initial!important;position:fixed!important;inset:0!important;z-index:2147483644!important;";
      const shadow = guideHost.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = GUIDE_CSS;
      const cover = document.createElement("div");
      cover.className = "btr-guide";
      cover.innerHTML = '<p>Click here to open the new <b>Thread Ripper</b> settings</p><svg aria-hidden="true"><path></path></svg>';
      cover.addEventListener("click", () => open());
      shadow.append(style, cover);
      (document.body || document.documentElement).append(guideHost);
      guide = { host: guideHost, text: cover.querySelector("p"), arrow: cover.querySelector("path"), frame: 0 };
      button.classList.add("guiding");
      drawGuide();
    }
    const fullscreen = () => {
      if (document.fullscreenElement || document.webkitFullscreenElement || document.webkitIsFullScreen) return true;
      const width = root.innerWidth, height = root.innerHeight;
      if (!width || !height) return false;
      for (const video of document.querySelectorAll("video")) {
        const box = video.getBoundingClientRect();
        if (box.width >= width * 0.92 && box.height >= height * 0.92) return true;
      }
      return false;
    };
    const clamp = (value, low, high) => Math.min(Math.max(value, low), high);
    function place() {
      if (!button) return;
      const size = button.offsetHeight || 44;
      const width = root.innerWidth || 0, height = root.innerHeight || 0;
      if (leftRatio === null || topRatio === null) {
        button.style.top = `${Math.round(Math.max(MARGIN, height - size - 116))}px`;
        button.style.right = "76px";
        button.style.left = "auto";
        button.style.bottom = "auto";
        return;
      }
      button.style.top = `${Math.round(clamp(topRatio * height, MARGIN, Math.max(MARGIN, height - size - MARGIN)))}px`;
      button.style.bottom = "auto";
      if (leftRatio >= 1) {
        button.style.right = `${MARGIN}px`;
        button.style.left = "auto";
        return;
      }
      button.style.left = `${Math.round(clamp(leftRatio * width, MARGIN, Math.max(MARGIN, width - size - MARGIN)))}px`;
      button.style.right = "auto";
    }
    function startDrag(event) {
      if (event.button !== undefined && event.button !== 0) return;
      const box = button.getBoundingClientRect();
      dragging = {
        pointerId: event.pointerId,
        grabX: event.clientX - box.left,
        grabY: event.clientY - box.top,
        fromX: event.clientX,
        fromY: event.clientY,
        moved: false
      };
      try { button.setPointerCapture(event.pointerId); } catch (_error) {}
    }
    function moveDrag(event) {
      if (!dragging || event.pointerId !== dragging.pointerId) return;
      if (!dragging.moved && Math.hypot(event.clientX - dragging.fromX, event.clientY - dragging.fromY) < DRAG_SLOP) return;
      dragging.moved = true;
      button.classList.add("dragging");
      const size = button.offsetHeight || 44;
      const width = root.innerWidth, height = root.innerHeight;
      dragging.left = Math.round(clamp(event.clientX - dragging.grabX, MARGIN, width - size - MARGIN));
      dragging.top = Math.round(clamp(event.clientY - dragging.grabY, MARGIN, height - size - MARGIN));
      dragging.size = size;
      button.style.left = `${dragging.left}px`;
      button.style.top = `${dragging.top}px`;
      button.style.right = "auto";
      event.preventDefault();
    }
    function endDrag(event) {
      if (!dragging || event.pointerId !== dragging.pointerId) return;
      const { moved, left = 0, top = 0, size = 44 } = dragging;
      try { button.releasePointerCapture(dragging.pointerId); } catch (_error) {}
      dragging = null;
      button.classList.remove("dragging");
      if (!moved) return;
      const width = root.innerWidth || 1;
      if (left <= SNAP_PX) leftRatio = 0;
      else if (left + size >= width - SNAP_PX) leftRatio = 1;
      else leftRatio = clamp(left / width, 0, 1);
      topRatio = clamp(top / (root.innerHeight || 1), 0, 1);
      place();
      post("settings-update", { floatingButtonLeft: leftRatio, floatingButtonTop: topRatio });
    }
    function mount() {
      if (host?.isConnected) return;
      host = document.createElement("div");
      host.id = LAUNCHER_ID;
      host.style.cssText = "all:initial!important;position:fixed!important;right:0!important;bottom:0!important;width:0!important;height:0!important;z-index:2147483645!important;";
      const shadow = host.attachShadow({ mode: "open" });
      const style = document.createElement("style");
      style.textContent = LAUNCHER_CSS;
      button = document.createElement("button");
      button.type = "button";
      button.className = "btr-launcher";
      button.title = "Thread Ripper settings (draggable)";
      button.setAttribute("aria-label", "Thread Ripper settings");
      button.textContent = "BTR";
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (button.dataset.dragged === "true") {
          button.dataset.dragged = "";
          return;
        }
        toggle();
      });
      button.addEventListener("pointerdown", (event) => {
        if (event.button === 0) ripple(button, event);
        startDrag(event);
      });
      button.addEventListener("pointermove", moveDrag);
      for (const type of ["pointerup", "pointercancel"]) {
        button.addEventListener(type, (event) => {
          const moved = Boolean(dragging?.moved);
          endDrag(event);
          if (moved) button.dataset.dragged = "true";
        });
      }
      shadow.append(style, button);
      (document.body || document.documentElement).append(host);
      place();
    }
    function apply() {
      const show = wanted && !fullscreen() && !current;
      if (!show) {
        hideGuide();
        host?.remove();
        return;
      }
      mount();
      if (!dragging) place();
      if (guide && !(guide.host.isConnected && button.isConnected)) hideGuide();
      if (guideAnswered === false && !guide) showGuide();
    }
    const update = (settings) => {
      wanted = settings?.floatingButton !== false;
      const ratio = (value) => (value != null && Number(value) >= 0 && Number(value) <= 1 ? Number(value) : null);
      leftRatio = ratio(settings?.floatingButtonLeft);
      topRatio = ratio(settings?.floatingButtonTop);
      if (settings?.guideDone === true) {
        guideAnswered = true;
        markGuide();
        hideGuide();
      } else if (guideMarked()) {
        guideAnswered = false;
        finishGuide();
      } else guideAnswered = false;
      apply();
    };
    for (const type of ["fullscreenchange", "webkitfullscreenchange"]) document.addEventListener(type, apply, true);
    root.addEventListener("resize", apply);
    setInterval(apply, 2000);
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", apply, { once: true });
    apply();
    return { update, apply, finishGuide };
  })();
  root.addEventListener("message", (event) => {
    if (event.source !== root || event.data?.channel !== CHANNEL) return;
    if (event.data.type === "settings") {
      latestSettings = core.normalizeSettings(event.data.payload);
      launcher?.update(latestSettings);
      current?.render(latestSettings);
    } else if (event.data.type === "stats") {
      latestStats = event.data.payload;
    } else if (event.data.type === "open-settings" && root.top === root) {
      open({ advanced: true });
    }
  });
  document.addEventListener("btr-userscript-open-settings", () => { if (root.top === root) toggle(); });
  post("get-settings");
  root.__BTR_SETTINGS_PANEL__ = Object.freeze({ open, close: () => current?.close(), toggle, isOpen: () => Boolean(current) });
})(globalThis);
(function installStatsPanel(root) {
  "use strict";
  const HOST_ID = "__bilibili_thread_ripper_stats__";
  const NAME = "BTR Stats";
  const HISTORY = 60;
  const NODE_WINDOW = 10;
  const NODE_ROWS = 16;
  const WIDTH = 180;
  const HEIGHT = 14;
  const CODECS = [[/^av01|^av1/i, "AV1"], [/^hev1|^hvc1|^hevc/i, "HEVC"], [/^avc/i, "AVC"]];
  const ROWS = [["Takeover mode"], ["Video"], ["Avg bitrate"], ["Current bitrate"], ["Segments", "meter"], ["Dropped frames"], ["Stalls"], ["Accelerated"], ["Failed"], ["Secondary buffer"], ["Download speed", "graph"], ["Buffer", "graph"], ["Threads", "cells"]];
  const CSS = `
    .layer { width: 100%; height: 100%; container-type: size; }
    .panel { position: absolute; top: 10px; left: 10px; box-sizing: border-box; width: 596px; max-width: calc(100% - 20px); max-height: calc(100% - 80px); overflow: auto; padding-bottom: 15px; border-radius: 4px; background: rgba(33, 33, 33, .9); color: #fff; font: 12px/18px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif; text-align: left; pointer-events: auto; user-select: none; -webkit-user-select: none; scrollbar-width: thin; }
    /* No room for it in the mini player. */
    @container (max-width: 480px) or (max-height: 260px) { .panel { display: none; } }
    h2 { margin: 0; border-bottom: 1px solid rgba(255, 255, 255, .1); font-size: 16px; font-weight: 400; line-height: 40px; text-align: center; }
    .close { position: absolute; top: 10px; right: 10px; width: 22px; height: 22px; padding: 5px; border: 0; background: transparent; color: #fff; cursor: pointer; }
    .close svg { display: block; width: 12px; height: 12px; }
    .rows { padding: 15px 26px 0; }
    .row { display: flex; align-items: center; height: 18px; }
    [hidden] { display: none !important; }
    .name { flex: none; width: 100px; margin-right: 10px; font-weight: 500; text-align: right; }
    .text, .node { overflow: hidden; color: #999; white-space: nowrap; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
    .graph, .meter, .cells { flex: none; width: ${WIDTH}px; margin-right: 10px; }
    /* The nodes side by side in two columns, which keeps the panel a rectangle like the
       player's own. */
    .nodes { align-items: flex-start; height: auto; }
    .grid { display: grid; grid-template-columns: repeat(2, 210px); column-gap: 14px; }
    .grid div { display: flex; align-items: center; height: 18px; }
    .node { flex: none; width: 100px; margin-right: 6px; }
    .node + .meter { width: 40px; margin-right: 6px; }
    .graph { height: ${HEIGHT}px; overflow: visible; }
    .graph line { stroke: rgba(255, 255, 255, .6); }
    .graph polyline { fill: none; stroke: #fb7299; stroke-width: 1.5; stroke-linejoin: round; stroke-linecap: round; }
    /* A meter fills from the left, the cell of a thread from the bottom. */
    .meter, .cells i { position: relative; overflow: hidden; background: rgba(255, 255, 255, .16); }
    .meter::after, .cells i::after { content: ""; position: absolute; bottom: 0; left: 0; background: #fb7299; }
    .meter { height: 4px; border-radius: 2px; }
    .meter::after { width: calc(100% * var(--at, 0)); height: 100%; }
    .cells { display: flex; gap: 1px; height: 12px; overflow: hidden; }
    .cells.many { gap: 0; }
    .cells i { flex: 1 1 0; max-width: 4px; height: 100%; }
    .cells i::after { width: 100%; height: calc(100% * var(--at, 0)); }
  `;
  const speedText = (bytes) => root.__BILI_RANGE_CORE__.formatSpeed(bytes);
  const megabits = (bits) => `${(bits / 1e6).toFixed(1)} Mbps`;
  const element = (tag, className, ...children) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.append(...children);
    return node;
  };
  const drawn = (tag, attributes, ...children) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  };
  const say = (node, text) => { if (node.textContent !== text) node.textContent = text; };
  const fill = (node, share) => node.style.setProperty("--at", Math.max(0, Math.min(1, share || 0)).toFixed(3));
  function each(parent, items, create, write) {
    while (parent.children.length > items.length) parent.lastElementChild.remove();
    while (parent.children.length < items.length) parent.append(create());
    items.forEach((item, index) => write(parent.children[index], item, index));
  }
  function draw(graph, values, floor) {
    const top = Math.max(floor, ...values);
    graph.lastChild.setAttribute("points", values.map((value, index) => `${(WIDTH - (values.length - 1 - index) * WIDTH / (HISTORY - 1)).toFixed(1)},${(HEIGHT - 1 - value / top * (HEIGHT - 2)).toFixed(1)}`).join(" "));
  }
  let read = null, host = null, rows = null, timer = 0;
  let speeds = [], buffers = [], recent = [], order = [], seen = null, lookedAt = 0, route = null;
  const playerOf = (node) => (node instanceof Element && node.closest(".bpx-player-container")) || document.querySelector(".bpx-player-container");
  function close() {
    clearInterval(timer);
    host?.remove();
    host = null;
  }
  function open(container = playerOf()) {
    if (!container || !read?.()) return false;
    close();
    host = document.createElement("div");
    host.id = HOST_ID;
    host.style.cssText = "all:initial!important;position:absolute!important;inset:0!important;z-index:80!important;pointer-events:none!important;";
    const shut = element("button", "close", drawn("svg", { viewBox: "0 0 12 12", "aria-hidden": "true" }, drawn("path", { d: "M1 1l10 10M11 1L1 11", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round" })));
    shut.type = "button";
    shut.setAttribute("aria-label", "Close");
    shut.addEventListener("click", close);
    rows = { list: element("div", "rows"), idle: element("div", "text", "This video is now played by Bilibili's own player."), nodes: element("div", "grid") };
    for (const [name, kind] of ROWS) {
      const part = kind === "graph" ? drawn("svg", { class: "graph" }, drawn("line", { x1: 0, x2: WIDTH, y1: HEIGHT - .5, y2: HEIGHT - .5 }), drawn("polyline", {}))
        : kind ? element(kind === "meter" ? "i" : "span", kind) : null;
      const text = element("span", "text");
      rows[name] = { line: element("div", "row", element("span", "name", `${name}:`), ...(part ? [part] : []), text), part, text };
      rows.list.append(rows[name].line);
    }
    rows.list.append(element("div", "row nodes", element("span", "name", "Nodes:"), rows.nodes));
    const panel = element("section", "panel", element("h2", "", NAME), shut, element("div", "rows", rows.idle), rows.list);
    panel.setAttribute("aria-label", NAME);
    rows.idle.parentElement.hidden = true;
    host.attachShadow({ mode: "open" }).append(element("style", "", CSS), element("div", "layer", panel));
    seen = null;
    route = null;
    (container.querySelector(".bpx-player-video-area") || container).append(host);
    look();
    timer = setInterval(look, 1000);
    return true;
  }
  function look() {
    const data = host?.isConnected ? read() : null;
    if (!data) { close(); return; }
    const { stats, settings, debug } = data;
    const now = performance.now();
    if (data.route !== route) {
      route = data.route;
      speeds = [];
      buffers = [];
      recent = [];
      order = [];
    }
    if (seen) {
      const fresh = [...data.received].map(([name, total]) => [name, total - (seen.get(name) || 0)]).filter(([, bytes]) => bytes > 0);
      const elapsed = Math.max(.25, (now - lookedAt) / 1000);
      speeds = speeds.concat(fresh.reduce((sum, [, bytes]) => sum + bytes, 0) / elapsed).slice(-HISTORY);
      buffers = buffers.concat(Math.max(0, Number(stats.bufferedAhead) || 0)).slice(-HISTORY);
      recent = recent.concat({ elapsed, fresh }).slice(-NODE_WINDOW);
    }
    seen = new Map(data.received);
    lookedAt = now;
    rows.idle.parentElement.hidden = data.playing;
    rows.list.hidden = !data.playing;
    if (!data.playing) return;
    const write = (name, text) => {
      rows[name].line.hidden = text === undefined;
      if (text !== undefined) say(rows[name].text, text);
    };
    const full = data.takeover === "full";
    const codec = CODECS.find(([pattern]) => pattern.test(String(debug.codec || "")))?.[1];
    const track = (debug.tracks || []).find((item) => item.kind === "video");
    write("Takeover mode", full ? "Full takeover" : "Compatibility mode");
    write("Video", debug.width && debug.height ? `${debug.width} x ${debug.height}${debug.frameRate ? `@${Number(Number(debug.frameRate).toFixed(3))}` : ""}${codec ? ` [${codec}]` : ""}` : undefined);
    write("Avg bitrate", debug.videoBandwidth ? megabits(debug.videoBandwidth) : undefined);
    write("Current bitrate", debug.videoKbpsAhead ? megabits(debug.videoKbpsAhead * 1000) : undefined);
    write("Segments", track?.segments ? `${track.nextIndex} / ${track.segments}` : undefined);
    if (track?.segments) fill(rows["Segments"].part, track.nextIndex / track.segments);
    write("Dropped frames", data.frames ? `${data.frames.droppedVideoFrames} / ${data.frames.totalVideoFrames}` : undefined);
    write("Stalls", full ? `${Number(debug.underflowRebuffers) || 0} times` : undefined);
    write("Accelerated", full ? undefined : `${Number(debug.acceleratedRanges) || 0} times`);
    write("Failed", full ? undefined : `${Number(debug.failedRanges) || 0} times`);
    write("Secondary buffer", settings.secondaryBuffer && debug.reserve ? `${Math.round(debug.reserve.seconds)} s [${Math.round(debug.reserve.bytes / 1048576)} MB]` : undefined);
    write("Download speed", speedText(speeds.at(-1) ?? stats.totalSpeedBps));
    draw(rows["Download speed"].part, speeds, 1);
    const target = full ? Number(debug.bufferAheadLimit) || Number(settings.bufferAheadSeconds) || 0 : 0;
    write("Buffer", `${Math.round(Number(stats.bufferedAhead) || 0)}${target ? ` / ${target}` : ""} s`);
    draw(rows["Buffer"].part, buffers, Math.max(1, target));
    const threads = (stats.threadSpeeds || []).filter((item) => item.state === "active" && item.kind !== "meta");
    const limit = settings.autoConcurrency ? Number(stats.autoThreads) || 0 : Number(settings.concurrency) || 0;
    write("Threads", `${threads.length}${limit ? ` / ${limit}` : ""}`);
    rows["Threads"].part.classList.toggle("many", threads.length > 36);
    each(rows["Threads"].part, threads, () => element("i", ""), (cell, item) => fill(cell, item.totalBytes > 0 ? item.loaded / item.totalBytes : 0));
    const brought = new Map();
    for (const item of recent) for (const [name, bytes] of item.fresh) brought.set(name, (brought.get(name) || 0) + bytes);
    const span = recent.reduce((sum, item) => sum + item.elapsed, 0);
    const refused = new Set((stats.cdnHosts || []).filter((item) => ["blocked", "banned"].includes(item.state)).map((item) => item.host));
    const known = (stats.cdnHosts || []).map((item) => item.host);
    order = order.filter((name) => known.includes(name) || brought.has(name));
    for (const name of [...known, ...brought.keys()]) if (!order.includes(name)) order.push(name);
    const most = Math.max(1, ...brought.values());
    rows.nodes.parentElement.hidden = !order.length;
    each(rows.nodes, order.slice(0, NODE_ROWS), () => element("div", "", element("span", "node"), element("i", "meter"), element("span", "text")), (cell, name) => {
      say(cell.children[0], name.split(".")[0].replace(/^upos-/, ""));
      cell.children[0].title = name;
      fill(cell.children[1], (brought.get(name) || 0) / most);
      say(cell.children[2], refused.has(name) && !brought.get(name) ? "Blocked" : speedText(span ? (brought.get(name) || 0) / span : 0));
    });
  }
  function install(nextRead) {
    read = nextRead;
    document.addEventListener("contextmenu", (event) => {
      const container = event.target instanceof Element ? event.target.closest(".bpx-player-container") : null;
      if (!container || !read()) return;
      const add = () => {
        const menu = container.querySelector(".bpx-player-contextmenu");
        if (!menu?.children.length || menu.querySelector("[data-btr-stats]")) return;
        const entry = element("li", "", NAME);
        entry.dataset.btrStats = "";
        entry.addEventListener("mousedown", (pressed) => {
          if (pressed.button !== 0) return;
          if (host?.isConnected) close();
          else open(container);
        });
        menu.append(entry);
        const over = menu.getBoundingClientRect().bottom - container.getBoundingClientRect().bottom;
        if (over > 0 && menu.style.top.endsWith("px")) menu.style.top = `${parseFloat(menu.style.top) - over}px`;
      };
      setTimeout(add, 0);
      setTimeout(add, 80);
    }, true);
  }
  root.__BILI_STATS_PANEL__ = Object.freeze({ install, open, close, available: () => Boolean(read && playerOf()) });
})(globalThis);
(function installPageHook(root) {
  "use strict";
  const CHANNEL = "__BILI_RANGE_ACCELERATOR_V1__";
  const INSTALL_FLAG = "__biliThreadRipper0901Installed";
  const BILIBILI_API_ORIGIN = "https://api.bilibili.com";
  const THREAD_OPTIONS = Object.freeze([4, 8, 16, 32, 64, 128]);
  const SETTINGS_ID = "__bilibili_thread_ripper_native_settings__";
  const SETTINGS_STYLE_ID = "__bilibili_thread_ripper_native_settings_style__";
  if (root[INSTALL_FLAG]) return;
  const pageHost = root.location?.hostname || "";
  if (/(^|\.)bilibili\.com$/i.test(pageHost) && !/^(www|m)\.bilibili\.com$/i.test(pageHost)) return;
  const core = root.__BILI_RANGE_CORE__;
  const playerFactory = root.__BILI_NATIVE_MSE_PLAYER_FACTORY__;
  const notices = root.__BTR_RUNTIME_NOTICES__;
  if (!core || !playerFactory || typeof root.fetch !== "function") return;
  Object.defineProperty(root, INSTALL_FLAG, { value: true });
  const nativeFetch = root.fetch.bind(root);
  let settings = core.normalizeSettings({});
  let settingsLoaded = false;
  let player = null;
  let playerRoute = "";
  const pageEvents = [];
  const PAGE_EVENT_LIMIT = 200;
  const PAGE_EVENTS_PER_KIND = 30;
  function remember(what, detail = "", level = "info") {
    const video = player?.video || document.querySelector("#bilibili-player video, .bpx-player-container video");
    const at = Math.round(performance.now());
    detail = withoutQuery(detail).slice(0, 200);
    const last = pageEvents.at(-1);
    if (last && last.what === what && last.detail === detail && at - last.at < 2000) {
      last.count = (last.count || 1) + 1;
      return;
    }
    pageEvents.push({ at, time: Math.round((Number(video?.currentTime) || 0) * 10) / 10, what, detail, level });
    const sameKind = pageEvents.filter((event) => event.what === what);
    if (sameKind.length > PAGE_EVENTS_PER_KIND) pageEvents.splice(pageEvents.indexOf(sameKind[0]), 1);
    if (pageEvents.length > PAGE_EVENT_LIMIT) {
      const index = ["debug", "info"].map((minor) => pageEvents.findIndex((event) => event.level === minor)).find((found) => found >= 0);
      pageEvents.splice(index ?? 0, 1);
    }
  }
  function errorText(error) {
    return withoutQuery(error?.message || error?.name || error || "").slice(0, 180);
  }
  function withoutQuery(text) {
    return String(text ?? "").replace(/((?:https?:)?\/\/[^\s"'?#]+)[?#][^\s"']*/gi, "$1");
  }
  let cdnBanRoute = "";
  let bans = [];
  const cdnBans = root.__BILI_CDN_RESOLVER_FACTORY__?.createBanList({
    onBan(host, count, error, kind) {
      const address = kind === "address";
      bans.push({ at: Math.round(performance.now()), kind: address ? "address" : "node", host: String(host || ""), count: Number(count) || 0, error: errorText(error) });
      if (bans.length > 40) bans.shift();
      const record = (what, detail) => queueMicrotask(() => remember(what, detail, "warn"));
      if (address) record("address banned", "refused by the nodes");
      else record("node banned", `${host}, ${Number(count) || 0} failures with no data`);
    }
  }) || null;
  let playerContainer = null;
  let playerLifecycle = 0;
  let qualityPlayer = null;
  let syncedQuality = 0;
  let syncedAutoQuality = 0;
  let codecPlayer = null;
  let syncedCodec = "";
  const receivedByHost = new Map();
  let videoBytesIn = 0;
  let videoBytesEnded = 0;
  let videoBytesUsed = 0;
  let failedRoute = "";
  let startingRoute = "";
  let routeGeneration = 0;
  let routeRequestController = null;
  let restartTimer = null;
  let nativeCoreWait = null;
  let publishTimer = null;
  let menuSyncTimer = null;
  let pendingPodSwitch = null;
  let trustedPodVideoKey = "";
  let takeoverFailureRoute = "";
  let takeoverFailureCount = 0;
  let takeoverFailureStartedAt = 0;
  let playinfoRetry = { route: "", at: 0, count: 0 };
  let autoRetakeTimer = null;
  let autoRetakeRoute = "";
  let autoRetakeCount = 0;
  let autoRetakeAt = 0;
  let transferSequence = 1;
  const transfers = new Map();
  const downloads = {
    byKind: Object.fromEntries(["video", "audio", "meta"].map((kind) => [kind, { started: 0, ok: 0, failed: 0, cancelled: 0, bytes: 0 }])),
    cancelReasons: {},
    hosts: {},
    lastBytesAt: null
  };
  function downloadHost(host) {
    const key = host || "unknown";
    if (!downloads.hosts[key] && Object.keys(downloads.hosts).length >= 64) return null;
    downloads.hosts[key] ||= { ok: 0, failed: 0, cancelled: 0, bytes: 0, lastError: "", lastErrorAt: null };
    return downloads.hosts[key];
  }
  const autoThreads = root.__BILI_IDM_DOWNLOADER_FACTORY__?.autoConcurrency || null;
  autoThreads?.subscribe(({ threads, previous, reason }) => {
    if (!settings.autoConcurrency) return;
    stats.autoThreads = threads;
    remember("threads changed", `${previous} -> ${threads} (${reason})`);
    schedulePublish();
  });
  const FULL_ARCHITECTURE = "bilibili-native-ui-progressive-mse-0.8-core";
  const stats = {
    version: "2026.12.9.1",
    architecture: FULL_ARCHITECTURE,
    mode: settings.mode,
    playerState: "waiting",
    quality: "",
    bufferedAhead: 0,
    acceleratedRequests: 0,
    acceleratedBytes: 0,
    parallelSubrequests: 0,
    activeThreads: 0,
    autoThreads: 0,
    totalSpeedBps: 0,
    threadSpeeds: [],
    discoveredCdns: 0,
    healthyCdns: 0,
    blockedCdns: 0,
    cdnHosts: [],
    lastHost: "",
    lastError: "",
    takeoverError: null
  };
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { hiddenAt = performance.now(); return; }
    if (hiddenAt && player) remember("page was in the background", `${((performance.now() - hiddenAt) / 1000).toFixed(1)} s`);
    hiddenAt = 0;
  });
  let previousTimeline = null;
  let frameWatch = null;
  function stopFrameWatch() {
    const previous = frameWatch;
    frameWatch = null;
    if (previous?.id != null) previous.video.cancelVideoFrameCallback?.(previous.id);
  }
  function syncFrameWatch(video = player?.video) {
    if (!settings.enabled || typeof video?.requestVideoFrameCallback !== "function") {
      stopFrameWatch();
      return;
    }
    if (frameWatch?.video === video) return;
    stopFrameWatch();
    const watch = frameWatch = { video, id: null, last: null };
    const sample = (_now, metadata) => {
      if (frameWatch !== watch) return;
      watch.last = { mediaTime: metadata.mediaTime, mediaClock: video.currentTime,
        observedAtMs: performance.now(), expectedDisplayTimeMs: metadata.expectedDisplayTime,
        presentedFrames: metadata.presentedFrames };
      watch.id = video.requestVideoFrameCallback(sample);
    };
    watch.id = video.requestVideoFrameCallback(sample);
  }
  const realPaused = Object.getOwnPropertyDescriptor(root.HTMLMediaElement?.prototype || {}, "paused")?.get;
  function elementState(video) {
    const read = (value, fallback = null) => { try { return value(); } catch (_error) { return fallback; } };
    const tenths = (value) => Math.round((Number(value) || 0) * 10) / 10;
    return {
      elementPaused: read(() => (realPaused ? realPaused.call(video) : video.paused)),
      networkState: read(() => video.networkState),
      mediaError: read(() => (video.error ? { code: Number(video.error.code) || 0, message: String(video.error.message || "") } : null)),
      buffered: read(() => {
        const ranges = video.buffered;
        return Array.from({ length: Math.min(8, Number(ranges?.length) || 0) }, (_item, index) => [tenths(ranges.start(index)), tenths(ranges.end(index))]);
      }, [])
    };
  }
  function clearTakeoverFailure() {
    takeoverFailureRoute = "";
    takeoverFailureCount = 0;
    takeoverFailureStartedAt = 0;
    playinfoRetry = { route: "", at: 0, count: 0 };
    stats.takeoverError = null;
  }
  function recordTakeoverFailure(route, stage, error, fatal = false) {
    const message = String(error?.message || error || "Unknown takeover error").slice(0, 180);
    remember("takeover failed", `${["playinfo", "mse", "create", "playinfo-update", "quality"].includes(stage) ? stage : "takeover"}: ${errorText(error) || "unknown error"}`, "error");
    const now = Date.now();
    if (takeoverFailureRoute !== route) {
      takeoverFailureRoute = route;
      takeoverFailureCount = 0;
      takeoverFailureStartedAt = now;
      stats.takeoverError = null;
    }
    takeoverFailureCount += 1;
    stats.lastError = message;
    const statusMatch = /HTTP\s+(\d{3})/i.exec(message);
    const status = Number(statusMatch?.[1]) || 0;
    const permanentClientError = status >= 400 && status < 500 && ![408, 425, 429].includes(status);
    const shouldExpose = fatal || permanentClientError || takeoverFailureCount >= 2 || now - takeoverFailureStartedAt >= 8000;
    if (shouldExpose || stats.takeoverError?.route === route) {
      stats.playerState = "error";
      stats.takeoverError = {
        at: now,
        route,
        stage: String(stage || "unknown").slice(0, 32),
        message,
        retryCount: takeoverFailureCount
      };
    }
    publish();
  }
  function scheduleAutoRetake(route) {
    const now = Date.now();
    if (autoRetakeRoute !== route || now - autoRetakeAt > 120000) {
      autoRetakeRoute = route;
      autoRetakeCount = 0;
    }
    if (autoRetakeCount >= 3) return;
    autoRetakeCount += 1;
    autoRetakeAt = now;
    const attempt = autoRetakeCount;
    clearTimeout(autoRetakeTimer);
    autoRetakeTimer = setTimeout(() => {
      autoRetakeTimer = null;
      if (!settings.enabled || player || failedRoute !== route || routeIdentity()?.key !== route) return;
      remember("retake", `attempt ${attempt}`, "warn");
      failedRoute = "";
      restartPlayer(true);
    }, 4000 * (2 ** (attempt - 1)));
  }
  function transferSpeed(item, now) {
    if (item.state !== "active" || !item.lastByteAt || now - item.lastByteAt > 1800) return 0;
    return item.bps || 0;
  }
  function updateTransferStats() {
    const now = Date.now();
    for (const [id, item] of transfers) {
      if (item.state !== "active" && item.expiresAt <= now) transfers.delete(id);
    }
    const all = Array.from(transfers.values());
    const active = all.filter((item) => item.state === "active");
    const recent = all.filter((item) => item.state !== "active").sort((a, b) => b.id - a.id).slice(0, 24);
    stats.activeThreads = active.length;
    stats.totalSpeedBps = Math.round(active.reduce((sum, item) => sum + transferSpeed(item, now), 0));
    stats.threadSpeeds = active.concat(recent).sort((a, b) => a.id - b.id).slice(-512).map((item) => ({
      id: item.id,
      label: `${item.kind === "video" ? "V" : item.kind === "audio" ? "A" : "M"}${String(item.id).padStart(2, "0")}`,
      kind: item.kind,
      loaded: item.loaded,
      totalBytes: item.totalBytes,
      bps: Math.round(transferSpeed(item, now) || item.finalBps || 0),
      state: item.state,
      host: item.host
    }));
  }
  function publish() {
    clearTimeout(publishTimer);
    publishTimer = null;
    updateTransferStats();
    root.postMessage({ channel: CHANNEL, type: "stats", payload: { ...stats } }, "*");
  }
  function schedulePublish() {
    if (publishTimer) return;
    publishTimer = setTimeout(publish, 120);
  }
  function countTransfer(item, event) {
    const now = Math.round(performance.now());
    if (event.phase === "progress") {
      if (Number(event.bytes) > 0) downloads.lastBytesAt = now;
      return;
    }
    const kind = downloads.byKind[item.kind] || downloads.byKind.video;
    const host = downloadHost(item.host);
    if (event.phase === "done") {
      kind.ok += 1;
      kind.bytes += item.loaded;
      if (host) { host.ok += 1; host.bytes += item.loaded; }
    } else if (event.phase === "cancel") {
      kind.cancelled += 1;
      if (host) host.cancelled += 1;
      const reasons = downloads.cancelReasons;
      let reason = errorText(event.error) || "unknown";
      if (!(reason in reasons) && Object.keys(reasons).length >= 20) reason = "other";
      reasons[reason] = (reasons[reason] || 0) + 1;
    } else if (event.phase === "error") {
      kind.failed += 1;
      const message = errorText(event.error);
      if (host) { host.failed += 1; host.lastError = message; host.lastErrorAt = now; }
      remember("range failed", `${item.kind} ${item.host || "unknown"} after ${Math.round(item.loaded / 1024)} KiB: ${message}`, "warn");
    }
  }
  function onTransfer(event) {
    if (event?.phase === "start") {
      const id = transferSequence++;
      const now = Date.now();
      let host = "";
      try { host = new URL(event.url).hostname; } catch (_error) {}
      const kind = ["video", "audio", "meta"].includes(event.kind) ? event.kind : "video";
      downloads.byKind[kind].started += 1;
      transfers.set(id, {
        id,
        kind,
        host,
        loaded: 0,
        totalBytes: Math.max(0, Number(event.totalBytes) || 0),
        startedAt: now,
        sampleAt: now,
        sampleBytes: 0,
        lastByteAt: 0,
        bps: 0,
        finalBps: 0,
        state: "active",
        expiresAt: Infinity
      });
      stats.lastHost = host;
      schedulePublish();
      return id;
    }
    const item = transfers.get(Number(event?.id));
    if (!item || item.state !== "active") return event?.id;
    const now = Date.now();
    countTransfer(item, event);
    if (event.phase === "progress") {
      const bytes = Math.max(0, Number(event.bytes) || 0);
      receivedByHost.set(item.host, (receivedByHost.get(item.host) || 0) + bytes);
      if (item.kind === "video") videoBytesIn += bytes;
      item.loaded += bytes;
      item.sampleBytes += bytes;
      item.lastByteAt = now;
      const elapsed = Math.max(1, now - item.sampleAt);
      if (elapsed >= 200) {
        item.bps = item.sampleBytes * 1000 / elapsed;
        item.sampleAt = now;
        item.sampleBytes = 0;
      } else {
        item.bps = item.loaded * 1000 / Math.max(1, now - item.startedAt);
      }
      schedulePublish();
    } else {
      if (item.kind === "video") videoBytesEnded += item.loaded;
      if (event.phase === "cancel") {
        transfers.delete(item.id);
        schedulePublish();
        return event.id;
      }
      item.state = event.phase === "done" ? "done" : "error";
      if (event.phase === "done" && item.kind === "video") videoBytesUsed += item.loaded;
      item.finalBps = event.phase === "done" ? item.loaded * 1000 / Math.max(1, now - item.startedAt) : 0;
      item.expiresAt = now + 3500;
      schedulePublish();
    }
    return event.id;
  }
  function extractJsonObject(text, marker) {
    const markerIndex = text.indexOf(marker);
    if (markerIndex < 0) return null;
    const start = text.indexOf("{", markerIndex + marker.length);
    if (start < 0) return null;
    let depth = 0;
    let quoted = false;
    let escaped = false;
    for (let index = start; index < text.length; index += 1) {
      const char = text[index];
      if (quoted) {
        if (escaped) escaped = false;
        else if (char === "\\") escaped = true;
        else if (char === '"') quoted = false;
        continue;
      }
      if (char === '"') quoted = true;
      else if (char === "{") depth += 1;
      else if (char === "}" && --depth === 0) {
        try { return JSON.parse(text.slice(start, index + 1)); }
        catch (_error) { return null; }
      }
    }
    return null;
  }
  function activePodBvid() {
    const activeItems = Array.from(document.querySelectorAll(".video-pod__item[data-key]")).filter((candidate) =>
      candidate.matches(".active") || Boolean(candidate.querySelector(".simple-base-item.active"))
    );
    const visibleItems = activeItems.filter((candidate) =>
      !(candidate instanceof HTMLElement) || candidate.offsetParent !== null || candidate.getClientRects().length > 0
    );
    const candidates = visibleItems.length ? visibleItems : activeItems;
    const preferredVideoKey = pendingPodSwitch?.targetVideoKey || trustedPodVideoKey;
    const preferred = preferredVideoKey
      ? candidates.find((candidate) => String(candidate.getAttribute("data-key") || "").toLowerCase() === preferredVideoKey)
      : null;
    const item = preferred || candidates.at(-1);
    const value = String(item?.getAttribute("data-key") || "").trim();
    return /^BV[0-9A-Za-z]+$/i.test(value) ? value : "";
  }
  function urlPathId() {
    const path = root.__BTR_BILIBILI_SITE__?.withoutLanguage(location.pathname) ?? location.pathname;
    const match = /\/video\/(BV[0-9A-Za-z]+|av\d+)/i.exec(path);
    if (match) return /^av/i.test(match[1]) ? root.__BTR_BILIBILI_SITE__?.avToBv(match[1].slice(2)) || match[1] : match[1];
    const episode = /^\/bangumi\/play\/(ep\d+|ss\d+)/i.exec(path);
    if (episode) return episode[1];
    if (/^\/list\//i.test(path)) {
      const bvid = new URLSearchParams(location.search).get("bvid") || "";
      if (/^BV[0-9A-Za-z]+$/i.test(bvid)) return bvid;
    }
    return "";
  }
  function routeIdentity() {
    const pathId = urlPathId();
    if (!pathId) return null;
    if (/^(ep|ss)/i.test(pathId)) {
      const embedded = normalizePlayinfo(root.__playinfo__);
      const epId = /^ep/i.test(pathId) ? Number(pathId.slice(2)) || 0
        : embedded?.season === Number(pathId.slice(2)) ? embedded.episode : 0;
      if (!epId) return null;
      return { aid: 0, bvid: "", epId, part: 1, key: `ep${epId}:p1`, videoKey: `ep${epId}` };
    }
    const podBvid = activePodBvid();
    const pathVideoKey = /^BV/i.test(pathId) ? pathId.toLowerCase() : `av${Number(pathId.slice(2)) || 0}`;
    const podVideoKey = podBvid ? podBvid.toLowerCase() : "";
    const usePodBvid = Boolean(podBvid && (
      podVideoKey === pathVideoKey
      || (pendingPodSwitch?.targetVideoKey && podVideoKey === pendingPodSwitch.targetVideoKey)
      || (trustedPodVideoKey && podVideoKey === trustedPodVideoKey)
    ));
    const rawId = usePodBvid ? podBvid : pathId;
    const bvid = /^BV/i.test(rawId) ? rawId : "";
    const aid = /^av/i.test(rawId) ? Number(rawId.slice(2)) || 0 : 0;
    const part = usePodBvid && podVideoKey !== pathVideoKey
      ? 1
      : Math.max(1, Number(new URLSearchParams(location.search).get("p")) || 1);
    const videoKey = bvid ? bvid.toLowerCase() : `av${aid}`;
    const node = interactiveNode(videoKey, part);
    return { aid, bvid, part, key: nodeRouteKey(videoKey, part, node), videoKey, cid: node };
  }
  function interactiveFirstCid(videoKey, part) {
    try {
      const state = root.__INITIAL_STATE__;
      if (stateIdentity(state)?.videoKey !== videoKey || Number(state.videoData?.rights?.is_stein_gate) !== 1) return 0;
      return Number(state.videoData.pages?.[part - 1]?.cid || state.videoData.cid) || 0;
    } catch (_error) {
      return 0;
    }
  }
  function interactiveNode(videoKey, part) {
    const first = interactiveFirstCid(videoKey, part);
    if (!first) return 0;
    try {
      const manifest = root.player?.getManifest?.();
      if (String(manifest?.bvid || "").toLowerCase() !== videoKey && `av${Number(manifest?.aid) || 0}` !== videoKey) return 0;
      const cid = Number(manifest.cid) || 0;
      return cid && cid !== first ? cid : 0;
    } catch (_error) {
      return 0;
    }
  }
  function nodeRouteKey(videoKey, part, node) {
    return node ? `${videoKey}:p${part}:n${node}` : `${videoKey}:p${part}`;
  }
  function stateIdentity(state) {
    const videoData = state?.videoData || state?.videoInfo || {};
    const bvid = String(videoData.bvid || "");
    const aid = Number(videoData.aid || videoData.id) || 0;
    if (!bvid && !aid) return null;
    return { aid, bvid, videoKey: bvid ? bvid.toLowerCase() : `av${aid}` };
  }
  function isDashPlayinfo(playinfo) {
    return Boolean((playinfo?.data || playinfo)?.dash);
  }
  const PLAYURL_PATTERN = /\/x\/player\/(?:wbi\/)?playurl/i;
  const EPISODE_PLAYURL_PATTERN = /\/ogv\/player\/playview|\/pgc\/player\/web\/(?:v2\/)?playurl/i;
  const isPlayurl = (url) => PLAYURL_PATTERN.test(String(url)) || EPISODE_PLAYURL_PATTERN.test(String(url));
  function normalizePlayinfo(payload) {
    const body = payload?.data || payload?.result;
    if (!body?.video_info) return payload;
    return {
      code: payload.code,
      data: body.video_info,
      arc: body.arc || null,
      episode: Number(body.supplement?.ogv_episode_info?.episode_id) || 0,
      season: Number(body.supplement?.ogv_season_info?.season_id) || 0
    };
  }
  function unsupportedEpisode(playinfo) {
    if (playinfo?.data?.is_drm) return "DRM protected";
    if (playinfo?.data?.is_preview) return "preview only";
    return "";
  }
  const routePlayinfo = new Map();
  const routeCids = new Map();
  const bootRouteKey = routeIdentity()?.key || "";
  function playinfoAddresses(playinfo) {
    const dash = (playinfo?.data || playinfo)?.dash;
    return [...(dash?.video || []), ...(dash?.audio || []), ...[].concat(dash?.dolby?.audio || [], dash?.flac?.audio || [])].map((item) => {
      try {
        const url = new URL(item.baseUrl || item.base_url);
        return { key: `${item.id}|${item.codecid ?? item.codecs ?? ""}|${url.pathname}`, deadline: Number(url.searchParams.get("deadline")) || 0 };
      } catch (_error) { return null; }
    }).filter(Boolean);
  }
  function namesOlderAddresses(playinfo, cached) {
    const known = new Map(playinfoAddresses(cached).map((item) => [item.key, item.deadline]));
    return playinfoAddresses(playinfo).some((item) => item.deadline > 0 && item.deadline < (known.get(item.key) || 0));
  }
  function cachePlayinfo(identity, playinfo, cid = 0) {
    if (!identity || !isDashPlayinfo(playinfo)) return false;
    const cached = routePlayinfo.get(identity.key);
    if (cached && cached !== playinfo && namesOlderAddresses(playinfo, cached)) return true;
    routePlayinfo.delete(identity.key);
    routePlayinfo.set(identity.key, playinfo);
    if (Number(cid) > 0) routeCids.set(identity.key, Number(cid));
    while (routePlayinfo.size > 16) {
      const oldest = routePlayinfo.keys().next().value;
      routePlayinfo.delete(oldest);
      routeCids.delete(oldest);
    }
    return true;
  }
  function currentPlayinfo(identity) {
    const cached = routePlayinfo.get(identity?.key);
    if (isDashPlayinfo(cached)) return cached;
    if (identity?.epId) {
      const embedded = normalizePlayinfo(root.__playinfo__);
      const playinfo = embedded?.episode === identity.epId ? embedded : null;
      if (unsupportedEpisode(playinfo)) return playinfo;
      return cachePlayinfo(identity, playinfo, playinfo?.arc?.cid) ? playinfo : null;
    }
    try {
      const initialIdentity = stateIdentity(root.__INITIAL_STATE__);
      if (identity?.key === bootRouteKey && initialIdentity?.videoKey === identity?.videoKey && isDashPlayinfo(root.__playinfo__)) {
        const initialCid = Number(root.__INITIAL_STATE__?.videoData?.pages?.[identity.part - 1]?.cid
          || root.__INITIAL_STATE__?.videoData?.cid) || 0;
        cachePlayinfo(identity, root.__playinfo__, initialCid);
        return root.__playinfo__;
      }
    } catch (_error) {}
    if (identity?.key !== bootRouteKey) return null;
    const scripts = Array.from(document.scripts || []).reverse();
    for (const script of scripts) {
      const text = script.textContent || "";
      if (!text.includes("__playinfo__") || !text.includes("__INITIAL_STATE__")) continue;
      const embeddedIdentity = stateIdentity(extractJsonObject(text, "__INITIAL_STATE__"));
      if (embeddedIdentity?.videoKey !== identity?.videoKey) continue;
      const parsed = extractJsonObject(text, "__playinfo__");
      if (cachePlayinfo(identity, parsed)) return parsed;
    }
    return null;
  }
  function requestedVideoKey(url) {
    try {
      return String(new URL(String(url), location.href).searchParams.get("bvid") || "").toLowerCase();
    } catch (_error) {
      return "";
    }
  }
  function requestedCid(url) {
    try { return Number(new URL(String(url), location.href).searchParams.get("cid")) || 0; }
    catch (_error) { return 0; }
  }
  function requestedEpisode(url, body) {
    try {
      const fromQuery = Number(new URL(String(url), location.href).searchParams.get("ep_id")) || 0;
      if (fromQuery) return fromQuery;
      return typeof body === "string" ? Number(JSON.parse(body)?.video_index?.ogv_episode_id) || 0 : 0;
    } catch (_error) {
      return 0;
    }
  }
  function capturePlayinfoRequest(url, body) {
    if (EPISODE_PLAYURL_PATTERN.test(String(url))) {
      const identity = routeIdentity();
      const epId = requestedEpisode(url, body);
      if (!identity?.epId || epId !== identity.epId) return null;
      return { routeKey: identity.key, videoKey: identity.videoKey, epId, cid: 0 };
    }
    if (!PLAYURL_PATTERN.test(String(url))) return null;
    const identity = routeIdentity();
    const videoKey = requestedVideoKey(url);
    const cid = requestedCid(url);
    if (!identity || !videoKey || videoKey !== identity.videoKey || !cid) return null;
    const first = interactiveFirstCid(identity.videoKey, identity.part);
    const routeKey = first ? nodeRouteKey(identity.videoKey, identity.part, cid === first ? 0 : cid) : identity.key;
    return { routeKey, videoKey, cid };
  }
  function observePlayinfo(url, payload, requestContext = null) {
    if (!isPlayurl(url)) return;
    payload = normalizePlayinfo(payload);
    if (!isDashPlayinfo(payload)) return;
    const context = requestContext || capturePlayinfoRequest(url);
    const identity = routeIdentity();
    if (!context || !identity || context.videoKey !== identity.videoKey) return;
    if (context.routeKey !== identity.key && interactiveFirstCid(identity.videoKey, identity.part)) {
      cachePlayinfo({ key: context.routeKey }, payload, context.cid);
      return;
    }
    if (context.routeKey !== identity.key) return;
    if (identity.epId) {
      if (unsupportedEpisode(payload)) return;
      cachePlayinfo(identity, payload, payload.arc?.cid);
      usePlayinfo(identity, payload);
      return;
    }
    const cid = Number(context.cid) || 0;
    const expectedCid = routeCids.get(identity.key) || 0;
    if (!cid || (expectedCid && cid !== expectedCid)) return;
    if (!expectedCid) routeCids.set(identity.key, cid);
    cachePlayinfo(identity, payload, cid);
    usePlayinfo(identity, payload);
  }
  function usePlayinfo(identity, payload) {
    if (player && playerRoute === identity.key) {
      const observedLifecycle = playerLifecycle;
      player.updatePlayinfo?.(payload).catch((error) => {
        if (observedLifecycle === playerLifecycle && playerRoute === identity.key && routeIdentity()?.key === identity.key) {
          recordTakeoverFailure(identity.key, "playinfo-update", error, true);
        }
      });
    } else {
      if (startingRoute === identity.key) {
        routeRequestController?.abort();
        routeRequestController = null;
        startingRoute = "";
      }
      clearTimeout(restartTimer);
      restartTimer = setTimeout(startPlayer, 0);
    }
  }
  function observeFetchResponse(url, response, requestContext) {
    if (!isPlayurl(url)) return;
    response.clone().json().then((payload) => observePlayinfo(url, payload, requestContext)).catch(() => {});
  }
  const nativeMedia = { requests: 0 };
  function countNativeMedia(url) {
    try {
      if (player && !player.nativeTransport && playerContainer?.dataset.btrMseActive === "true"
        && typeof player.ownsMediaUrl === "function" && player.ownsMediaUrl(url)) nativeMedia.requests += 1;
    } catch (_error) {}
  }
  root.fetch = function (...args) {
    const url = typeof args[0] === "string" || args[0] instanceof URL ? String(args[0]) : String(args[0]?.url || "");
    countNativeMedia(url);
    const requestContext = capturePlayinfoRequest(url, args[1]?.body);
    const pending = nativeFetch(...args);
    pending.then((response) => observeFetchResponse(response.url || url, response, requestContext)).catch(() => {});
    return pending;
  };
  const xhrPrototype = root.XMLHttpRequest?.prototype;
  if (xhrPrototype) {
    const nativeXhrOpen = xhrPrototype.open;
    const nativeXhrSend = xhrPrototype.send;
    const xhrUrls = new WeakMap();
    const xhrContexts = new WeakMap();
    xhrPrototype.open = function (method, url, ...args) {
      const value = String(url || "");
      xhrUrls.set(this, value);
      xhrContexts.set(this, capturePlayinfoRequest(value));
      return nativeXhrOpen.call(this, method, url, ...args);
    };
    xhrPrototype.send = function (...args) {
      const url = xhrUrls.get(this) || "";
      countNativeMedia(url);
      if (isPlayurl(url)) {
        const requestContext = xhrContexts.get(this) || capturePlayinfoRequest(url, args[0]);
        this.addEventListener("load", () => {
          try {
            const payload = this.responseType === "json" ? this.response : JSON.parse(this.responseText);
            observePlayinfo(this.responseURL || url, payload, requestContext);
          } catch (_error) {}
        }, { once: true });
      }
      return nativeXhrSend.apply(this, args);
    };
  }
  let deadlineRefresh = { route: "", at: 0, failures: 0, controller: null };
  function cancelDeadlineRefresh() {
    deadlineRefresh.controller?.abort(new DOMException("Video changed", "AbortError"));
    deadlineRefresh = { route: "", at: 0, failures: 0, controller: null };
  }
  async function refreshExpiringPlayinfo() {
    if (!player || !playerRoute || typeof player.urlDeadlineSeconds !== "function") return;
    const identity = routeIdentity();
    if (!identity || identity.key !== playerRoute) return;
    if (deadlineRefresh.route !== playerRoute) {
      cancelDeadlineRefresh();
      deadlineRefresh.route = playerRoute;
    }
    if (deadlineRefresh.controller) return;
    const deadline = player.urlDeadlineSeconds() || 0;
    if (!deadline || Date.now() / 1000 < deadline - 120) return;
    const now = Date.now();
    if (now - deadlineRefresh.at < Math.min(300000, 45000 * (2 ** Math.min(deadlineRefresh.failures, 3)))) return;
    const state = deadlineRefresh;
    const route = playerRoute;
    const lifecycle = playerLifecycle;
    const current = player;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException("Bilibili did not respond within 15 s", "TimeoutError")), 15000);
    state.at = now;
    state.controller = controller;
    const stale = () => state !== deadlineRefresh || lifecycle !== playerLifecycle || player !== current || playerRoute !== route || routeIdentity()?.key !== route;
    remember("playinfo refresh");
    try {
      const playinfo = await fetchRoutePlayinfo(identity, controller.signal, true);
      if (stale()) return;
      await current.updatePlayinfo?.(playinfo);
      if (stale()) return;
      state.failures = (current.urlDeadlineSeconds() || 0) > deadline ? 0 : state.failures + 1;
    } catch (error) {
      if (stale()) return;
      state.failures += 1;
      remember("playinfo refresh failed", errorText(error), "warn");
    } finally {
      clearTimeout(timer);
      if (state.controller === controller) state.controller = null;
    }
  }
  async function fetchRoutePlayinfo(identity, signal, refresh = false) {
    if (identity.epId) return fetchEpisodePlayinfo(identity, signal, refresh);
    let cid = Number(identity.cid) || (refresh ? Number(routeCids.get(identity.key)) || 0 : 0);
    let canonicalBvid = String(identity.bvid || "");
    let canonicalAid = Number(identity.aid) || 0;
    if (!cid) {
      const query = identity.bvid
        ? `bvid=${encodeURIComponent(identity.bvid)}`
        : `aid=${encodeURIComponent(identity.aid)}`;
      const viewResponse = await nativeFetch(`${BILIBILI_API_ORIGIN}/x/web-interface/view?${query}`, { credentials: "include", signal });
      if (!viewResponse.ok) throw new Error(`Failed to read video info (HTTP ${viewResponse.status})`);
      const viewPayload = await viewResponse.json();
      if (Number(viewPayload?.code) !== 0 || !viewPayload?.data) throw new Error(viewPayload?.message || "Failed to read video info");
      const pages = Array.isArray(viewPayload.data.pages) ? viewPayload.data.pages : [];
      const page = pages[identity.part - 1] || pages[0];
      cid = Number(page?.cid || viewPayload.data.cid) || 0;
      if (!cid) throw new Error("New video has no CID");
      if (signal?.aborted) throw signal.reason || new DOMException("Playlist request cancelled", "AbortError");
      routeCids.set(identity.key, cid);
      canonicalBvid = String(viewPayload.data.bvid || identity.bvid || "");
      canonicalAid = Number(viewPayload.data.aid || identity.aid) || 0;
    }
    const playQuery = canonicalBvid
      ? `bvid=${encodeURIComponent(canonicalBvid)}`
      : `avid=${encodeURIComponent(canonicalAid)}`;
    const playResponse = await nativeFetch(`${BILIBILI_API_ORIGIN}/x/player/playurl?${playQuery}&cid=${cid}&qn=127&fnval=4048&fnver=0&fourk=1`, {
      credentials: "include",
      signal
    });
    if (!playResponse.ok) throw new Error(`Failed to read playlist (HTTP ${playResponse.status})`);
    const playinfo = await playResponse.json();
    if (Number(playinfo?.code) !== 0 || !isDashPlayinfo(playinfo)) throw new Error(playinfo?.message || "New video has no DASH playlist");
    if (signal?.aborted) throw signal.reason || new DOMException("Playlist request cancelled", "AbortError");
    cachePlayinfo(identity, playinfo, cid);
    if (!refresh) remember("playinfo fetched", "", "debug");
    return playinfo;
  }
  async function fetchEpisodePlayinfo(identity, signal, refresh) {
    const response = await nativeFetch(`${BILIBILI_API_ORIGIN}/pgc/player/web/v2/playurl?ep_id=${identity.epId}&qn=127&fnval=4048&fnver=0&fourk=1`, {
      credentials: "include",
      signal
    });
    if (!response.ok) throw new Error(`Failed to read playlist (HTTP ${response.status})`);
    const payload = await response.json();
    const playinfo = normalizePlayinfo(payload);
    if (Number(payload?.code) !== 0 || !playinfo?.data) throw new Error(payload?.message || "Failed to read playlist");
    if (signal?.aborted) throw signal.reason || new DOMException("Playlist request cancelled", "AbortError");
    if (unsupportedEpisode(playinfo)) return playinfo;
    if (!isDashPlayinfo(playinfo)) throw new Error("This episode has no DASH playlist");
    cachePlayinfo(identity, playinfo);
    if (!refresh) remember("playinfo fetched", "", "debug");
    return playinfo;
  }
  function findContainer() {
    const candidates = [
      document.querySelector("#bilibili-player .bpx-player-container"),
      document.querySelector(".bpx-player-container"),
      document.querySelector("#bilibili-player"),
      document.querySelector(".bilibili-player")
    ].filter(Boolean);
    return candidates.find((node) => node.querySelector("video") && node.clientWidth > 200) || null;
  }
  let preconnectKey = "";
  function preconnectCdnNodes(route) {
    const factory = root.__BILI_CDN_RESOLVER_FACTORY__;
    const custom = settings.mode === "custom" ? settings.customHosts : [];
    const hosts = custom.length ? custom : settings.mode === "overseas" ? factory?.OVERSEAS_HOSTS : factory?.MAINLAND_HOSTS;
    const key = `${settings.mode}:${custom.join(",")}:${route}`;
    if (preconnectKey === key) return;
    const parent = document.head || document.documentElement;
    if (!Array.isArray(hosts) || !parent) return;
    preconnectKey = key;
    for (const link of document.querySelectorAll("link[data-btr-preconnect]")) link.remove();
    for (const host of hosts) {
      const link = document.createElement("link");
      link.rel = "preconnect";
      link.href = `https://${host}`;
      link.crossOrigin = "anonymous";
      link.dataset.btrPreconnect = "";
      parent.append(link);
    }
  }
  function settingGroup(title, name, values, selected) {
    const group = document.createElement("div");
    group.className = "btr-native-setting-group";
    const heading = document.createElement("div");
    heading.className = "btr-native-setting-title";
    heading.textContent = title;
    const content = document.createElement("div");
    content.className = "btr-native-setting-content bui bui-radio bui-dark";
    const area = document.createElement("div");
    area.className = "bui-area";
    const wrap = document.createElement("div");
    wrap.className = "bui-radio-wrap bui-radio-button";
    const radioGroup = document.createElement("div");
    radioGroup.className = "bui-radio-group";
    for (const option of values) {
      const label = document.createElement("label");
      label.className = "bui-radio-item";
      const input = document.createElement("input");
      input.type = "radio";
      input.className = "bui-radio-input";
      input.name = name;
      input.value = String(option.value);
      input.checked = String(option.value) === String(selected);
      const labelBody = document.createElement("span");
      labelBody.className = "bui-radio-label";
      const text = document.createElement("span");
      text.className = "bui-radio-text";
      text.textContent = option.label;
      labelBody.append(text);
      label.append(input, labelBody);
      radioGroup.append(label);
    }
    wrap.append(radioGroup);
    area.append(wrap);
    content.append(area);
    group.append(heading, content);
    return group;
  }
  function installSettingsStyle() {
    if (document.getElementById(SETTINGS_STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = SETTINGS_STYLE_ID;
    style.textContent = `
      #${SETTINGS_ID}{margin:0 0 20px;color:#fff;font-size:12px;user-select:none;-webkit-user-select:none}
      #${SETTINGS_ID} .btr-native-setting-group{margin:0 0 16px}
      #${SETTINGS_ID} .btr-native-setting-title{margin:0 0 8px;color:#fff}
      #${SETTINGS_ID} .bui-radio-group{display:flex!important;flex-wrap:wrap!important;gap:8px!important;margin:0!important}
      #${SETTINGS_ID} .bui-radio-item{margin:0!important}
    `;
    (document.head || document.documentElement).append(style);
  }
  function syncSettingsMenu() {
    const mount = document.querySelector(".bpx-player-ctrl-setting-menu-right");
    if (!mount || !settings.enabled) {
      document.getElementById(SETTINGS_ID)?.remove();
      return;
    }
    installSettingsStyle();
    let panel = document.getElementById(SETTINGS_ID);
    if (!panel || panel.parentElement !== mount) {
      panel?.remove();
      panel = document.createElement("div");
      panel.id = SETTINGS_ID;
      panel.dataset.btrStrategy = "native-ui-progressive-mse-0.8-core";
      panel.append(
        settingGroup("Thread Ripper CDN", "btr-native-mode", [
          { label: "Mainland CDN", value: "mainland" },
          { label: "Overseas CDN", value: "overseas" },
          { label: "Custom", value: "custom" }
        ], settings.mode),
        settingGroup("Concurrent threads", "btr-native-concurrency", [{ label: "Auto", value: "auto" }, ...THREAD_OPTIONS.map((value) => ({ label: String(value), value }))], settings.autoConcurrency ? "auto" : settings.concurrency)
      );
      panel.addEventListener("change", (event) => {
        const input = event.target;
        if (!(input instanceof HTMLInputElement) || !input.checked) return;
        if (input.name === "btr-native-mode" && ["mainland", "overseas", "custom"].includes(input.value)) {
          root.postMessage({ channel: CHANNEL, type: "settings-update", payload: { mode: input.value } }, "*");
        } else if (input.name === "btr-native-concurrency") {
          if (input.value === "auto") {
            root.postMessage({ channel: CHANNEL, type: "settings-update", payload: { autoConcurrency: true } }, "*");
          } else {
            const concurrency = Number(input.value);
            if (THREAD_OPTIONS.includes(concurrency)) root.postMessage({ channel: CHANNEL, type: "settings-update", payload: { autoConcurrency: false, concurrency } }, "*");
          }
        }
      });
      panel.addEventListener("click", (event) => {
        const input = event.target;
        if (input instanceof HTMLInputElement && input.name === "btr-native-mode" && input.value === "custom") {
          root.postMessage({ channel: CHANNEL, type: "open-settings" }, "*");
        }
      });
      const before = mount.querySelector(".bpx-player-ctrl-setting-others");
      mount.insertBefore(panel, before || mount.firstChild);
    }
    for (const input of panel.querySelectorAll('input[name="btr-native-mode"]')) input.checked = input.value === settings.mode;
    for (const input of panel.querySelectorAll('input[name="btr-native-concurrency"]')) {
      input.checked = settings.autoConcurrency ? input.value === "auto" : Number(input.value) === settings.concurrency;
    }
  }
  function scheduleSettingsMenuSync() {
    if (menuSyncTimer) return;
    menuSyncTimer = setTimeout(() => {
      menuSyncTimer = null;
      syncSettingsMenu();
    }, 120);
  }
  let resumeHint = null;
  function takeResumeHint(afterFailure) {
    const hint = resumeHint;
    resumeHint = null;
    if (!hint?.playing) return false;
    return hint.handedBack ? afterFailure && Date.now() - hint.at < 45000 : Date.now() - hint.at < 15000;
  }
  let retakePosition = null;
  function takeRetakePosition(route, video) {
    const kept = retakePosition;
    retakePosition = null;
    if (!kept || kept.route !== route || kept.video !== video) return undefined;
    if (kept.handedBack && (video.currentTime > 0 || video.readyState >= 2)) return undefined;
    return kept.time;
  }
  function nativeAutoplay() {
    try { return JSON.parse(root.localStorage.getItem("bpx_player_profile") || "{}")?.media?.autoplay !== false; }
    catch (_error) { return true; }
  }
  function switchNativeSource(video, time, play) {
    try {
      const core = root.player?.__core?.();
      if (typeof core?.switchSource !== "function" || !core.state?.mpd || core.getCorePlayer?.()?.getVideoElement?.() !== video) return false;
      Promise.resolve(core.switchSource(core.state.mpd, undefined, undefined, { playAt: time, autoPlay: play })).catch(() => {});
      return true;
    } catch (_error) {
      return false;
    }
  }
  function stopPlayer(resumeNative = true) {
    nativeCoreWait = null;
    stopFrameWatch();
    const current = player;
    if (current) remember(resumeNative ? "handed back to Bilibili" : "player stopped", stats.playerState);
    if (current) previousTimeline = { route: playerRoute, timeline: (current.getDebug?.()?.timeline || []).slice(-60) };
    if (current) resumeHint = { playing: Boolean(current.wantsToPlay ? current.wantsToPlay() : current.video && !current.video.paused), at: Date.now(), handedBack: resumeNative };
    if (current) retakePosition = current.nativeTransport ? null : {
      route: playerRoute,
      video: current.video,
      handedBack: resumeNative,
      time: current.playbackPosition ? current.playbackPosition() : Number(current.video?.currentTime) || 0
    };
    notices?.detach();
    playerLifecycle += 1;
    cancelDeadlineRefresh();
    player = null;
    playerRoute = "";
    playerContainer = null;
    current?.destroy({ resumeNative, handBack: switchNativeSource });
    unlockNativeBuffers();
    if (resumeNative && current && !current.nativeTransport) resumeNativeSchedulers();
    if (resumeNative) uncoverNativeErrors();
    if (settings.enabled) stats.playerState = "waiting";
    else stats.playerState = "disabled";
    publish();
  }
  function preparePodSwitch(event) {
    if (!settings.enabled || !(event.target instanceof Element)) return;
    const item = event.target.closest(".video-pod__item[data-key]");
    if (!item || item.matches(".active") || item.querySelector(".active")) return;
    const itemKey = String(item.getAttribute("data-key") || "").trim();
    const targetVideoKey = /^BV[0-9A-Za-z]+$/i.test(itemKey) ? itemKey.toLowerCase() : "";
    const identity = routeIdentity();
    const nativeVideo = player?.video || findContainer()?.querySelector("video");
    const resume = player
      ? !player.video.paused
      : pendingPodSwitch?.resume ?? (nativeVideo ? !nativeVideo.paused : true);
    pendingPodSwitch = {
      fromRoute: identity?.key || playerRoute || pendingPodSwitch?.fromRoute || "",
      targetVideoKey,
      resume,
      readyAt: Date.now() + 650,
      expiresAt: Date.now() + 4000
    };
    clearTakeoverFailure();
    stats.lastError = "";
    routeGeneration += 1;
    routeRequestController?.abort();
    routeRequestController = null;
    startingRoute = "";
    failedRoute = "";
    clearTimeout(restartTimer);
    if (player) stopPlayer(false);
    restartTimer = setTimeout(startPlayer, 650);
  }
  let retakingCover = null;
  function uncoverNativeErrors() {
    if (!retakingCover) return;
    clearTimeout(retakingCover.timer);
    delete retakingCover.container.dataset.btrRetaking;
    retakingCover = null;
  }
  function coverNativeErrorsWhileRetaking(container) {
    uncoverNativeErrors();
    if (!container?.isConnected) return;
    container.dataset.btrRetaking = "true";
    const cover = { container, timer: setTimeout(() => { if (retakingCover === cover) uncoverNativeErrors(); }, 5000) };
    retakingCover = cover;
  }
  function handleNativeSourceChange(route, lifecycle) {
    setTimeout(() => {
      if (lifecycle !== playerLifecycle || !player || playerRoute !== route) return;
      const position = Number(player.playbackPosition?.()) || 0;
      remember("Bilibili replaced the video source", `viewer at ${position.toFixed(1)}, ${player.wantsToPlay?.() ? "playing" : "paused"}`);
      routeGeneration += 1;
      routeRequestController?.abort();
      routeRequestController = null;
      startingRoute = "";
      failedRoute = "";
      clearTimeout(restartTimer);
      const container = playerContainer;
      stopPlayer(false);
      coverNativeErrorsWhileRetaking(container);
      restartTimer = setTimeout(startPlayer, 650);
    }, 0);
  }
  function nativeQuality() {
    try { return Math.max(0, Math.trunc(Number(root.player?.getQuality?.()?.newQ)) || 0); }
    catch (_error) { return 0; }
  }
  function nativeAutoQuality() {
    try {
      const quality = root.player?.getQuality?.();
      if (Number(quality?.newQ) > 0) return 0;
      const real = Math.trunc(Number(quality?.realQ));
      return real > 0 ? real : 0;
    } catch (_error) { return 0; }
  }
  function syncNativeQuality() {
    if (player?.nativeTransport) return;
    const wanted = nativeQuality();
    if (!player?.setQuality) return;
    const current = player, route = playerRoute, lifecycle = playerLifecycle;
    const settle = (work) => work.then(() => {
      if (lifecycle === playerLifecycle && player === current) resolveNativeQualitySwitch();
    }).catch((error) => {
      if (lifecycle === playerLifecycle && player === current) recordTakeoverFailure(route, "quality", error, true);
    });
    const auto = wanted ? 0 : nativeAutoQuality();
    if (qualityPlayer !== current || syncedQuality !== wanted) {
      const left = qualityPlayer === current ? syncedQuality : 0;
      qualityPlayer = current;
      syncedQuality = wanted;
      if (left && !wanted) { autoDrive.picked = false; autoDrive.changedAt = 0; }
      const target = wanted ? 0 : auto || left || syncedAutoQuality;
      if (target) syncedAutoQuality = target;
      remember("quality follow", `menu ${wanted || "auto"}, playing ${wanted || target || "default"}`);
      const autoUpdate = target ? current.setAutoQuality?.(target) : null;
      settle(Promise.all([autoUpdate, current.setQuality(wanted)]));
      return;
    }
    if (!auto || auto === syncedAutoQuality || typeof current.setAutoQuality !== "function") return;
    syncedAutoQuality = auto;
    remember("auto quality follow", String(auto));
    settle(current.setAutoQuality(auto));
  }
  const AUTO_SPEED_HEADROOM = 1.5;
  const AUTO_SUSTAIN = 1.1;
  const AUTO_SETTLE_MS = 10000;
  const AUTO_STALL_WINDOW_MS = 120000;
  const AUTO_BURST_BEYOND = 2;
  const AUTO_REFUSED_MS = 5000;
  const AUTO_PEAK_WINDOW_MS = 30000;
  const AUTO_SATURATED_TICKS = 4;
  const AUTO_STARVED_SECONDS = 15;
  const AUTO_LOW_BUFFER_SECONDS = 10;
  const AUTO_DRAINED_TICKS = 10;
  const AUTO_SWITCH_TIMEOUT_SECONDS = 600;
  const AUTO_SPEED_KEY = "BTR_AutoQualitySpeed";
  const AUTO_SPEED_VALID_MS = 7 * 24 * 3600 * 1000;
  const AUTO_SPEED_REFRESH_MS = 24 * 3600 * 1000;
  function freshAutoDrive(route) {
    return { route, picked: false, proven: 0, tooMuch: null, stalls: [], session: 0, quality: 0, rebuffers: 0, changedAt: 0, refusedUntil: 0, samples: [], saturated: 0,
      usedIn: 0, usedOf: 0, seenEnded: videoBytesEnded, seenUsed: videoBytesUsed };
  }
  let autoDrive = freshAutoDrive("");
  function keptAutoSpeed(now) {
    try {
      const [kbps, at] = String(root.localStorage.getItem(AUTO_SPEED_KEY) || "").split(":").map(Number);
      if (kbps > 0 && at > 0 && now - at < AUTO_SPEED_VALID_MS) return { kbps, at };
    } catch (_error) {}
    return { kbps: 0, at: 0 };
  }
  function keepAutoSpeed(kbps, now) {
    try { root.localStorage.setItem(AUTO_SPEED_KEY, `${Math.max(1, Math.round(kbps))}:${now}`); } catch (_error) {}
  }
  function measureAutoSpeed(drive, now, starved) {
    const busy = [...transfers.values()].some((item) => item.kind === "video" && item.state === "active");
    drive.saturated = busy && starved ? drive.saturated + 1 : 0;
    drive.samples.push({ at: now, bytes: videoBytesIn, ahead: Number(stats.bufferedAhead) || 0 });
    while (drive.samples.length > 2 && now - drive.samples[0].at > AUTO_PEAK_WINDOW_MS) drive.samples.shift();
    let peak = 0;
    for (let index = 1; index < drive.samples.length; index += 1) {
      const ms = drive.samples[index].at - drive.samples[index - 1].at;
      if (ms >= 500 && ms <= 2500) peak = Math.max(peak, (drive.samples[index].bytes - drive.samples[index - 1].bytes) * 8 / ms);
    }
    let sustained = 0;
    if (drive.saturated >= AUTO_SATURATED_TICKS) {
      const from = drive.samples[Math.max(0, drive.samples.length - Math.min(drive.saturated, 10))];
      if (now > from.at) sustained = (videoBytesIn - from.bytes) * 8 / (now - from.at);
      drive.samples = drive.samples.slice(-Math.min(drive.saturated, 10));
    }
    drive.usedOf = drive.usedOf * 0.97 + videoBytesEnded - drive.seenEnded;
    drive.usedIn = drive.usedIn * 0.97 + videoBytesUsed - drive.seenUsed;
    drive.seenEnded = videoBytesEnded;
    drive.seenUsed = videoBytesUsed;
    const used = drive.usedOf > 2000000 ? Math.max(0.5, Math.min(1, drive.usedIn / drive.usedOf)) : 1;
    return { peak: Math.round(peak * used), sustained: Math.round(sustained * used), used };
  }
  function nativeAutoRange() {
    try {
      const core = root.player?.__core?.();
      const state = core?.state;
      if (!state?.isAutoSwitch?.video || typeof core.setQualityFor !== "function") return null;
      if (state.initialized !== true || state.appendingSourceState) return null;
      const list = (core.getQualityList?.("video") || []).map((item) => Math.trunc(Number(item?.id)) || 0);
      const top = state.autoSwitchTopQualityMap?.video, lowest = state.autoSwitchLowestQualityMap?.video;
      if (!Number.isInteger(top) || top < 0 || top >= list.length) return null;
      return { core, list, qualities: list.slice(Number.isInteger(lowest) && lowest > 0 && lowest <= top ? lowest : 0, top + 1).filter(Boolean) };
    } catch (_error) { return null; }
  }
  function fitAutoQuality(qualities, kbpsOf, speedKbps) {
    let best = 0;
    for (let index = 1; index < qualities.length; index += 1) {
      if (kbpsOf(qualities[index]) * AUTO_SPEED_HEADROOM <= speedKbps) best = index;
    }
    return qualities[best] || 0;
  }
  function setNativeAutoQuality(range, quality, shown, refused) {
    try {
      const { core, list } = range;
      const index = list.indexOf(quality), shownIndex = list.indexOf(shown);
      if (index < 0) return false;
      if (core.state?.currentQualityIndex?.video === index && shownIndex >= 0 && shownIndex !== index
        && typeof core.fire === "function" && typeof core.getQualityChangedData === "function") {
        const rendered = { type: "qualityChangeRendered", mediaType: "video", oldQuality: index, newQuality: shownIndex, isMediaSegment: true, requestType: "MediaSegment" };
        core.fire("qualityChangeRendered", core.getQualityChangedData(rendered));
      }
      Promise.resolve(core.setQualityFor("video", quality, AUTO_SWITCH_TIMEOUT_SECONDS)).catch(refused);
      return true;
    } catch (error) { refused(error); return false; }
  }
  function driveAutoQuality() {
    if (!player || player.nativeTransport || typeof player.playableQualities !== "function") return;
    if (autoDrive.route !== playerRoute) autoDrive = freshAutoDrive(playerRoute);
    if (nativeQuality()) { autoDrive.picked = false; autoDrive.stalls = []; autoDrive.saturated = 0; return; }
    const range = nativeAutoRange();
    if (!range) return;
    const now = Date.now();
    const debug = player.getDebug?.() || {};
    const playable = new Map(player.playableQualities().map((item) => [Number(item.id), Number(item.bandwidth) || 0]));
    const stated = (playable.get(Number(debug.qualityId)) || 0) / 1000;
    const busier = stated > 0 && debug.videoKbpsAhead > stated ? Math.min(4, debug.videoKbpsAhead / stated) : 1;
    const kbpsOf = (quality) => (playable.get(quality) || 0) / 1000 * busier;
    const offered = range.qualities.filter((quality) => playable.has(quality));
    const limit = Number(settings.autoQualityMax) || 0;
    const within = limit ? offered.filter((quality) => quality <= limit) : offered;
    const allowed = within.length ? within : offered.slice(0, 1);
    if (!allowed.length) return;
    const shown = nativeAutoQuality();
    const current = allowed.indexOf(shown);
    const ahead = Number(stats.bufferedAhead) || 0;
    const session = Number(debug.sessionStarts) || 0, rebuffers = Number(debug.underflowRebuffers) || 0;
    const quality = Number(debug.qualityId) || 0;
    if (session !== autoDrive.session || quality !== autoDrive.quality) {
      autoDrive.session = session;
      autoDrive.quality = quality;
      autoDrive.saturated = 0;
    } else if (rebuffers > autoDrive.rebuffers) autoDrive.stalls.push(now);
    autoDrive.rebuffers = rebuffers;
    autoDrive.stalls = autoDrive.stalls.filter((at) => now - at < AUTO_STALL_WINDOW_MS);
    const starved = ahead < AUTO_STARVED_SECONDS;
    const speed = measureAutoSpeed(autoDrive, now, starved);
    const kept = keptAutoSpeed(now);
    let known = kept.kbps;
    if (speed.sustained) known = autoDrive.proven = speed.sustained;
    else if (!starved && speed.peak > known && !(speed.peak < autoDrive.proven * AUTO_BURST_BEYOND)) known = speed.peak;
    if (known && (Math.abs(known - kept.kbps) > kept.kbps * 0.1 || now - kept.at > AUTO_SPEED_REFRESH_MS)) keepAutoSpeed(known, now);
    if (debug.qualitySwitching) return;
    const failed = autoDrive.tooMuch && known < autoDrive.tooMuch.kbps * AUTO_SPEED_HEADROOM ? allowed.indexOf(autoDrive.tooMuch.quality) : -1;
    const reachable = failed > 0 ? allowed.slice(0, failed) : allowed;
    const fit = known ? fitAutoQuality(reachable, kbpsOf, known) : 0;
    let target = 0, lowered = false, why = "";
    if (current < 0 || !autoDrive.picked) {
      target = fit;
      why = current < 0 ? "outside the range" : "first choice";
    } else if (speed.sustained && current > 0 && speed.sustained < kbpsOf(shown) * AUTO_SUSTAIN
      && (stats.playerState !== "ready" || ahead < AUTO_LOW_BUFFER_SECONDS)) {
      target = fitAutoQuality(allowed.slice(0, current), kbpsOf, speed.sustained);
      lowered = true;
      why = "cannot keep up";
    } else if (current > 0 && stats.playerState === "ready" && ahead < AUTO_LOW_BUFFER_SECONDS && autoDrive.saturated >= AUTO_DRAINED_TICKS
      && ahead <= autoDrive.samples.at(-AUTO_DRAINED_TICKS)?.ahead) {
      target = fitAutoQuality(allowed.slice(0, current), kbpsOf, known);
      lowered = true;
      why = "the buffer does not grow";
    } else if (autoDrive.stalls.length >= 2) {
      autoDrive.stalls = [];
      if (current > 0 && speed.peak < kbpsOf(shown) * AUTO_SPEED_HEADROOM) {
        target = allowed[current - 1];
        lowered = true;
        why = "ran out of data twice";
      }
    } else if (fit && reachable.indexOf(fit) > current && stats.playerState === "ready"
      && now - autoDrive.changedAt >= AUTO_SETTLE_MS && document.visibilityState !== "hidden") {
      target = fit;
      why = "room to spare";
    }
    if (known) autoDrive.picked = true;
    if (!target || target === shown || now < autoDrive.refusedUntil) return;
    autoDrive.changedAt = now;
    if (lowered) autoDrive.tooMuch = { quality: shown, kbps: Math.max(1, known || speed.peak) };
    remember(lowered ? "auto quality lowered" : "auto quality picked",
      `${target}, ${known ? `${(known / 1000).toFixed(1)} Mbit/s${speed.sustained ? " sustained" : ""}` : "no speed"}${speed.used < 0.95 ? ` (${Math.round(speed.used * 100)}% of the bytes used)` : ""}, ${why}, allowed ${allowed[0]} to ${allowed.at(-1)}`);
    const drive = autoDrive;
    const refused = (error) => {
      drive.refusedUntil = Date.now() + AUTO_REFUSED_MS;
      remember("auto quality refused", String(error?.msg || error?.message || error || "").slice(0, 80), "warn");
    };
    if (!setNativeAutoQuality(range, target, shown, refused)) return;
    syncNativeQuality();
  }
  let resolvedSwitchToken = null;
  let fastResolveToken = null;
  let fastResolveTimer = null;
  let fastResolveUntil = 0;
  function resolveNativeQualitySwitch() {
    if (!player || player.nativeTransport) return;
    try {
      const wrapper = root.player?.__core?.();
      const pending = wrapper?.qnSwitchingInfo?.video;
      if (!pending?.switching || typeof pending.resolve !== "function" || resolvedSwitchToken === pending) return;
      armFastResolve(pending);
      if (stats.playerState !== "ready") return;
      const target = nativeQuality() || nativeAutoQuality();
      const debug = player.getDebug?.();
      if (debug?.qualitySwitching) return;
      const playingId = Number(debug?.qualityId) || 0;
      if (target && playingId !== target) return;
      resolvedSwitchToken = pending;
      if (!confirmRenderedQuality(wrapper, pending, target || playingId)) {
        pending.resolve({ type: "qualityChangeRendered", mediaType: "video", oldQuality: pending.oQn, newQuality: target || playingId, isMediaSegment: true, requestType: "MediaSegment" });
      }
      remember("quality switched");
    } catch (_error) {}
  }
  function confirmRenderedQuality(wrapper, pending, qualityId) {
    const index = pending.qn;
    if (!qualityId || !Number.isInteger(index) || typeof pending.listener !== "function"
      || typeof wrapper.fire !== "function" || typeof wrapper.getQualityChangedData !== "function") return false;
    const previous = wrapper.state?.currentQualityIndex?.video;
    const rendered = { type: "qualityChangeRendered", mediaType: "video", oldQuality: Number.isInteger(previous) ? previous : index,
      newQuality: index, isMediaSegment: true, requestType: "MediaSegment" };
    const data = wrapper.getQualityChangedData(rendered);
    if (Number(data?.newQualityNumber) !== qualityId || (Number(pending.oQn) !== qualityId && pending.oQn !== index)) return false;
    try {
      wrapper.fire("qualityChangeRendered", data);
      pending.listener(rendered);
      return true;
    } catch (_error) { return false; }
  }
  function armFastResolve(pending) {
    if (fastResolveToken !== pending) {
      fastResolveToken = pending;
      fastResolveUntil = Date.now() + 15000;
    }
    if (fastResolveTimer || Date.now() > fastResolveUntil) return;
    fastResolveTimer = setInterval(() => {
      resolveNativeQualitySwitch();
      suppressNativeSchedulers();
      let pending = null;
      try { pending = root.player?.__core?.()?.qnSwitchingInfo?.video; } catch (_error) {}
      if (Date.now() > fastResolveUntil || !pending?.switching || resolvedSwitchToken === pending) {
        clearInterval(fastResolveTimer);
        fastResolveTimer = null;
      }
    }, 150);
  }
  const KV_CONFIG_KEY = "bilibili_player_kv_config";
  let kvOutcome = "";
  function withoutBackgroundAudio(text) {
    let config = null;
    try { config = JSON.parse(text || "{}"); } catch (_error) { return text; }
    if (!config || typeof config !== "object" || Array.isArray(config)) return text;
    const plain = (value) => value && typeof value === "object" && !Array.isArray(value);
    if (config.dash_config != null && !plain(config.dash_config)) return text;
    const dash = config.dash_config || {};
    if (dash.audio_only_config != null && !plain(dash.audio_only_config)) return text;
    const audioOnly = dash.audio_only_config || {};
    return JSON.stringify({ ...config, dash_config: { ...dash, audio_only_config: { ...audioOnly, enabled: false } } });
  }
  try {
    const storage = root.Storage?.prototype;
    const getItem = storage?.getItem;
    if (typeof getItem === "function") {
      storage.getItem = function (key) {
        const value = getItem.apply(this, arguments);
        if (key !== KV_CONFIG_KEY) return value;
        try { if (this !== root.localStorage) return value; } catch (_error) { return value; }
        const pathId = urlPathId();
        if (!pathId || /^(ep|ss)/i.test(pathId) || !settings.enabled || settings.takeover === "compat") return value;
        const changed = settingsLoaded ? withoutBackgroundAudio(value) : value;
        const outcome = !settingsLoaded ? "Bilibili's background mode left on, settings not loaded yet" : changed !== value ? "Bilibili's background mode read as off" : "Bilibili's background mode config left as it is";
        if (outcome !== kvOutcome) remember(outcome);
        kvOutcome = outcome;
        return changed;
      };
    }
  } catch (_error) {}
  function nativeStreamProcessors() {
    try { return root.player?.__core?.()?.getCorePlayer?.()?.getActiveStream?.()?.getProcessors?.() || []; }
    catch (_error) { return []; }
  }
  const stoppedSchedulers = new WeakSet();
  const lockedBuffers = new Map();
  function lockNativeBuffers() {
    for (const processor of nativeStreamProcessors()) {
      try {
        const buffer = processor?.getBufferController?.();
        if (!buffer || lockedBuffers.has(buffer) || typeof buffer.getIsBufferingCompleted !== "function") continue;
        lockedBuffers.set(buffer, buffer.getIsBufferingCompleted);
        buffer.getIsBufferingCompleted = function () { return true; };
        const scheduler = processor.getScheduleController?.();
        if (scheduler) stoppedSchedulers.add(scheduler);
        remember("native buffer locked", String(processor.getType?.() || ""), "debug");
      } catch (_error) {}
    }
  }
  function unlockNativeBuffers() {
    for (const [buffer, original] of lockedBuffers) {
      try { buffer.getIsBufferingCompleted = original; } catch (_error) {}
    }
    lockedBuffers.clear();
  }
  function suppressNativeSchedulers() {
    if (!player || player.nativeTransport || playerContainer?.dataset.btrMseActive !== "true") return;
    lockNativeBuffers();
    for (const processor of nativeStreamProcessors()) {
      try {
        const scheduler = processor?.getScheduleController?.();
        if (scheduler?.isStarted?.() && typeof scheduler.stop === "function") {
          scheduler.stop();
          stoppedSchedulers.add(scheduler);
          remember("native scheduler stopped", String(processor.getType?.() || ""), "debug");
        }
      } catch (_error) {}
    }
  }
  function resumeNativeSchedulers() {
    for (const processor of nativeStreamProcessors()) {
      try {
        const scheduler = processor?.getScheduleController?.();
        if (scheduler && stoppedSchedulers.has(scheduler) && scheduler.isStarted?.() === false && typeof scheduler.start === "function") {
          scheduler.start();
          stoppedSchedulers.delete(scheduler);
        }
      } catch (_error) {}
    }
  }
  function nativeCodec() {
    try { return { 1: "hevc", 2: "avc", 3: "av1" }[root.localStorage.getItem("bilibili_player_codec_prefer_type")] || ""; }
    catch (_error) { return ""; }
  }
  function nativeAudio() {
    try {
      const audio = Math.trunc(Number(root.player?.getQuality?.()?.newA)) || 0;
      return audio === 1 || audio === 2 ? audio : 0;
    } catch (_error) { return 0; }
  }
  function syncNativeCodec() {
    if (player?.nativeTransport) return;
    const wanted = nativeCodec();
    if (!player?.setCodec || (codecPlayer === player && syncedCodec === wanted)) return;
    const current = player, route = playerRoute, lifecycle = playerLifecycle;
    codecPlayer = current;
    syncedCodec = wanted;
    remember("codec follow", wanted || "default");
    current.setCodec(wanted).catch((error) => {
      if (lifecycle === playerLifecycle && player === current) recordTakeoverFailure(route, "quality", error, true);
    });
  }
  function watchQualityMenu(event) {
    if (!(event.target instanceof Element)) return;
    const sync = event.target.closest(".bpx-player-ctrl-quality-menu-item") ? syncNativeQuality
      : event.target.closest(".bpx-player-ctrl-setting-codec") ? syncNativeCodec : null;
    if (!sync) return;
    setTimeout(sync, 0);
    setTimeout(resolveNativeQualitySwitch, 50);
    setTimeout(sync, 300);
  }
  root.__BILI_STATS_PANEL__?.install(() => {
    if (!settings.enabled) return null;
    updateTransferStats();
    let frames = null;
    try { frames = player?.video?.getVideoPlaybackQuality?.() || null; } catch (_error) {}
    return {
      takeover: !player ? "" : player.nativeTransport ? "compat" : "full",
      playing: Boolean(player && (player.nativeTransport ? player.transportActive : playerContainer?.dataset.btrMseActive === "true")),
      route: playerRoute, stats, settings, received: receivedByHost, debug: player?.getDebug?.() || {}, frames
    };
  });
  async function startPlayer() {
    clearTimeout(restartTimer);
    restartTimer = null;
    if (!settingsLoaded) {
      restartTimer = setTimeout(startPlayer, 100);
      return;
    }
    const identity = routeIdentity();
    if (!settings.enabled || !identity || (identity.epId && settings.episodeEnabled === false)) {
      pendingPodSwitch = null;
      clearTakeoverFailure();
      stats.lastError = "";
      if (player) stopPlayer(true);
      return;
    }
    if (pendingPodSwitch) {
      if (Date.now() >= pendingPodSwitch.expiresAt) pendingPodSwitch = null;
      else if ((pendingPodSwitch.fromRoute && identity.key === pendingPodSwitch.fromRoute) || Date.now() < pendingPodSwitch.readyAt) {
        stats.playerState = "waiting";
        schedulePublish();
        restartTimer = setTimeout(startPlayer, 100);
        return;
      }
    }
    const route = identity.key;
    preconnectCdnNodes(route);
    if (takeoverFailureRoute && takeoverFailureRoute !== route) {
      clearTakeoverFailure();
      stats.lastError = "";
    }
    if (!player && failedRoute === route) return;
    if (player && playerRoute === route && playerContainer?.isConnected && player.video?.isConnected) return;
    if (startingRoute === route) return;
    const container = findContainer();
    const compat = settings.takeover === "compat" || Boolean(identity.epId);
    const rangeTransport = compat ? root.__BILI_NATIVE_RANGE_PLAYER_FACTORY__ : null;
    if (container && rangeTransport && !rangeTransport.supports(container)) {
      if (nativeCoreWait?.route !== route) nativeCoreWait = { route, at: Date.now() };
      if (Date.now() - nativeCoreWait.at < 3000) {
        restartTimer = setTimeout(startPlayer, 250);
        return;
      }
    } else {
      nativeCoreWait = null;
    }
    if (!container) {
      stats.playerState = stats.takeoverError?.route === route ? "error" : "waiting";
      schedulePublish();
      restartTimer = setTimeout(startPlayer, 350);
      return;
    }
    if (identity.epId && !rangeTransport?.supports(container)) {
      failedRoute = route;
      remember("episode not taken over", "episodes use the compat mode, which cannot reach Bilibili's player here");
      if (player) stopPlayer(true);
      stats.playerState = "native-fallback";
      publish();
      return;
    }
    const generation = routeGeneration;
    let playinfo = currentPlayinfo(identity);
    if (!playinfo) {
      if (playinfoRetry.route === route && Date.now() < playinfoRetry.at) return;
      startingRoute = route;
      routeRequestController?.abort();
      const controller = new AbortController();
      routeRequestController = controller;
      stats.playerState = "waiting";
      schedulePublish();
      try {
        playinfo = await fetchRoutePlayinfo(identity, controller.signal);
        playinfoRetry = { route: "", at: 0, count: 0 };
      } catch (error) {
        if (error?.name !== "AbortError" && generation === routeGeneration && routeIdentity()?.key === route) {
          recordTakeoverFailure(route, "playinfo", error);
          const count = playinfoRetry.route === route ? playinfoRetry.count + 1 : 1;
          const delay = Math.min(60000, 700 * (2 ** (count - 1)));
          playinfoRetry = { route, at: Date.now() + delay, count };
          restartTimer = setTimeout(startPlayer, delay);
        }
        return;
      } finally {
        if (startingRoute === route) startingRoute = "";
        if (routeRequestController === controller) routeRequestController = null;
      }
      if (generation !== routeGeneration || routeIdentity()?.key !== route) return;
    }
    const unsupported = identity.epId ? unsupportedEpisode(playinfo) : "";
    if (unsupported) {
      failedRoute = route;
      remember("episode not taken over", unsupported);
      if (player) stopPlayer(true);
      stats.playerState = "native-fallback";
      publish();
      return;
    }
    if (player) stopPlayer(false);
    stats.playerState = "loading";
    stats.lastError = "";
    stats.mode = settings.mode;
    publish();
    const isPodSwitch = Boolean(pendingPodSwitch && identity.key !== pendingPodSwitch.fromRoute);
    const lifecycle = ++playerLifecycle;
    if (cdnBanRoute !== route) {
      cdnBans?.reset();
      bans = [];
      cdnBanRoute = route;
    }
    const preferredQuality = nativeQuality();
    const preferredCodec = nativeCodec();
    const preferredAudio = nativeAudio();
    const retakeTime = takeRetakePosition(route, container.querySelector("video"));
    const resumeAfterStop = takeResumeHint(retakeTime !== undefined || (autoRetakeRoute === route && autoRetakeCount > 0));
    try {
      const factory = rangeTransport?.supports(container) ? rangeTransport : playerFactory;
      const nextPlayer = factory.createNativePlayer({
        container,
        identity,
        preferredQuality,
        autoQuality: preferredQuality ? 0 : nativeAutoQuality(),
        preferredCodec,
        preferredAudio,
        initialTime: isPodSwitch ? 0 : retakeTime,
        initialResume: isPodSwitch ? pendingPodSwitch.resume : resumeAfterStop ? true : retakeTime !== undefined ? false : undefined,
        autoplay: nativeAutoplay(),
        getSettings: () => settings,
        isNativeUiReady: () => Boolean(container.querySelector(".bpx-player-ctrl-btn")),
        nativeFetch,
        poster: String(root.__INITIAL_STATE__?.videoData?.pic || ""),
        onTransfer,
        cdnBans,
        onNativeSourceChange() {
          if (lifecycle !== playerLifecycle) return;
          notices?.detach();
          handleNativeSourceChange(route, lifecycle);
        },
        onSegment(event) {
          if (lifecycle !== playerLifecycle) return;
          if (takeoverFailureRoute === route || stats.takeoverError?.route === route) {
            clearTakeoverFailure();
            stats.lastError = "";
          }
          stats.acceleratedRequests += 1;
          stats.acceleratedBytes += Number(event.bytes) || 0;
          stats.parallelSubrequests += Number(event.pieces) || 0;
          publish();
        },
        onState(next) {
          if (lifecycle !== playerLifecycle) return;
          stats.mode = next.mode || settings.mode;
          stats.playerState = next.playerState || stats.playerState;
          if (next.playerState === "ready" && (takeoverFailureRoute === route || stats.takeoverError?.route === route)) {
            clearTakeoverFailure();
            stats.lastError = "";
          }
          stats.quality = next.quality || stats.quality;
          stats.bufferedAhead = Number(next.bufferedAhead) || 0;
          if (typeof next.lastError === "string") stats.lastError = next.lastError.slice(0, 180);
          const byHost = new Map();
          for (const item of next.cdnHosts || []) {
            const current = byHost.get(item.host);
            if (!current || current.state === "untested" || ["blocked", "banned"].includes(item.state)) byHost.set(item.host, item);
          }
          stats.cdnHosts = Array.from(byHost.values()).slice(0, 32);
          stats.discoveredCdns = stats.cdnHosts.length;
          stats.healthyCdns = stats.cdnHosts.filter((item) => item.state === "healthy").length;
          stats.blockedCdns = stats.cdnHosts.filter((item) => ["blocked", "banned"].includes(item.state)).length;
          schedulePublish();
        },
        onFatal(error) {
          if (lifecycle !== playerLifecycle) return;
          remember("playback failed", error?.message || error, "error");
          failedRoute = route;
          recordTakeoverFailure(route, "mse", error, true);
          setTimeout(() => {
            if (lifecycle === playerLifecycle && player && playerRoute === route && stats.playerState === "error") {
              stopPlayer(true);
              stats.playerState = "native-fallback";
              publish();
              scheduleAutoRetake(route);
            }
          }, 3500);
        },
        playinfo
      });
      if (lifecycle !== playerLifecycle) {
        nextPlayer?.destroy?.({ resumeNative: false });
        return;
      }
      player = nextPlayer;
      remember("took over", `${route}${nextPlayer.nativeTransport ? " (compat)" : ""}`);
      stats.architecture = nextPlayer.nativeTransport ? "native-player-range-transport" : FULL_ARCHITECTURE;
      playerRoute = route;
      playerContainer = container;
      suppressNativeSchedulers();
      qualityPlayer = nextPlayer;
      syncedQuality = preferredQuality;
      syncedAutoQuality = preferredQuality ? 0 : Number(nextPlayer.getDebug?.()?.autoQuality) || 0;
      codecPlayer = nextPlayer;
      syncedCodec = preferredCodec;
      notices?.attach(nextPlayer.video, route, lifecycle, () => lifecycle === playerLifecycle && player === nextPlayer && playerRoute === routeIdentity()?.key && playerContainer?.isConnected && !["error", "native-fallback", "disabled"].includes(stats.playerState));
      syncFrameWatch(nextPlayer.video);
      if (isPodSwitch) {
        trustedPodVideoKey = identity.videoKey;
        pendingPodSwitch = null;
      }
    } catch (error) {
      if (lifecycle !== playerLifecycle) return;
      recordTakeoverFailure(route, "create", error, true);
      restartTimer = setTimeout(startPlayer, 2000);
    }
  }
  function restartPlayer(force = false) {
    clearTimeout(restartTimer);
    const identity = routeIdentity();
    if (!force && player && identity?.key === playerRoute && playerContainer?.isConnected && player.video?.isConnected) return;
    routeGeneration += 1;
    routeRequestController?.abort();
    routeRequestController = null;
    startingRoute = "";
    failedRoute = "";
    if (player) stopPlayer(false);
    restartTimer = setTimeout(startPlayer, 50);
  }
  root.addEventListener("message", (event) => {
    if (event.source !== root || event.data?.channel !== CHANNEL) return;
    if (event.data.type === "settings") {
      const previous = settings;
      const hadLoadedSettings = settingsLoaded;
      settings = core.normalizeSettings(event.data.payload);
      settingsLoaded = true;
      notices?.configure(settings);
      syncFrameWatch();
      const serversChanged = settings.mode === "custom" && previous.customHosts.join(",") !== settings.customHosts.join(",");
      if (!hadLoadedSettings || previous.enabled !== settings.enabled || previous.takeover !== settings.takeover || previous.mode !== settings.mode || previous.concurrency !== settings.concurrency || previous.autoConcurrency !== settings.autoConcurrency || serversChanged) {
        remember("settings applied", `${settings.takeover === "compat" ? "compat" : "full"}, ${settings.mode === "overseas" ? "overseas" : settings.mode === "custom" ? `custom ${settings.customHosts?.length || 0}` : "mainland"}, threads ${settings.autoConcurrency ? "auto" : settings.concurrency}`);
      }
      stats.autoThreads = settings.autoConcurrency ? autoThreads?.threads() || 0 : 0;
      stats.mode = settings.mode;
      syncSettingsMenu();
      const episodeSwitched = previous.episodeEnabled !== settings.episodeEnabled && Boolean(routeIdentity()?.epId);
      if (!settings.enabled || (episodeSwitched && settings.episodeEnabled === false)) {
        clearTakeoverFailure();
        stats.lastError = "";
        stopPlayer(true);
      }
      else if (!previous.enabled || previous.takeover !== settings.takeover || episodeSwitched) {
        if (settings.takeover === "compat" && player && !player.nativeTransport
          && root.__BILI_NATIVE_RANGE_PLAYER_FACTORY__?.supports(playerContainer)) stopPlayer(true);
        restartPlayer(true);
      }
      else {
        if (hadLoadedSettings && (previous.mode !== settings.mode || serversChanged) && playerRoute) preconnectCdnNodes(playerRoute);
        player?.applySettings?.(settings);
        startPlayer();
      }
    } else if (event.data.type === "get-stats") {
      publish();
    } else if (event.data.type === "retry-takeover") {
      clearTimeout(autoRetakeTimer);
      autoRetakeCount = 0;
      clearTakeoverFailure();
      stats.lastError = "";
      failedRoute = "";
      restartPlayer(true);
    }
  });
  const nativePushState = history.pushState.bind(history);
  const nativeReplaceState = history.replaceState.bind(history);
  const pathVideoKey = () => urlPathId().toLowerCase();
  history.pushState = function (...args) {
    const previousPathVideoKey = pathVideoKey();
    const result = nativePushState(...args);
    if (!pendingPodSwitch && pathVideoKey() !== previousPathVideoKey) trustedPodVideoKey = "";
    restartPlayer(false);
    return result;
  };
  history.replaceState = function (...args) {
    const previousPathVideoKey = pathVideoKey();
    const result = nativeReplaceState(...args);
    if (!pendingPodSwitch && pathVideoKey() !== previousPathVideoKey) trustedPodVideoKey = "";
    restartPlayer(false);
    return result;
  };
  root.addEventListener("popstate", () => {
    trustedPodVideoKey = "";
    restartPlayer(false);
  });
  document.addEventListener("click", preparePodSwitch, true);
  document.addEventListener("click", watchQualityMenu, true);
  const settingsObserver = new MutationObserver(scheduleSettingsMenuSync);
  const startSettingsObserver = () => {
    if (!document.documentElement) {
      document.addEventListener("readystatechange", startSettingsObserver, { once: true });
      return;
    }
    settingsObserver.observe(document.documentElement, { childList: true, subtree: true });
    syncSettingsMenu();
  };
  startSettingsObserver();
  setInterval(() => {
    const identity = routeIdentity();
    if (settingsLoaded && settings.enabled && (!player || playerRoute !== identity?.key || !playerContainer?.isConnected || !player.video?.isConnected)) startPlayer();
    else {
      syncNativeQuality();
      driveAutoQuality();
      syncNativeCodec();
      resolveNativeQualitySwitch();
      suppressNativeSchedulers();
      refreshExpiringPlayinfo();
    }
    syncSettingsMenu();
  }, 1000);
  Object.defineProperty(root, "__biliThreadRipperDebug", {
    configurable: false,
    value: Object.freeze({
      getPlayer: () => player,
      getSettings: () => ({ ...settings }),
      getStats: () => ({ ...stats, takeoverError: stats.takeoverError ? { ...stats.takeoverError } : null, threadSpeeds: stats.threadSpeeds.map((item) => ({ ...item })) }),
      restart: () => restartPlayer(true),
      report: () => {
        const debug = player?.getDebug?.() || {};
        const { timeline = [], ...rest } = debug;
        const video = player?.video || findContainer()?.querySelector("video");
        syncFrameWatch(video);
        const frame = frameWatch && frameWatch.video === video ? frameWatch.last : null;
        let frames = null;
        try {
          const quality = video?.getVideoPlaybackQuality?.();
          if (quality) frames = { total: quality.totalVideoFrames, dropped: quality.droppedVideoFrames };
        } catch (_error) {}
        return JSON.stringify({
          version: stats.version, channel: "stable" === "canary" ? "canary" : "stable", scriptManager: document.documentElement?.getAttribute("data-btr-userscript-manager") || "", at: Math.round(performance.now()), settings: { takeover: settings.takeover, mode: settings.mode, customHosts: settings.customHosts.slice(), concurrency: settings.concurrency, codec: nativeCodec() || "default" },
          actualTakeover: !player ? "native" : player.nativeTransport ? "compat" : "full",
          videoPage: (() => { try { return Boolean(routeIdentity()); } catch (_error) { return true; } })(),
          nativeQuality: (() => { try { const quality = root.player?.getQuality?.(); return quality ? { nowQ: quality.nowQ, newQ: quality.newQ, realQ: quality.realQ } : null; } catch (_error) { return null; } })(),
          nativeCore: { buffersLocked: lockedBuffers.size, mediaRequests: nativeMedia.requests },
          playback: video ? { currentTime: video.currentTime, duration: video.duration, ended: video.ended,
            paused: video.paused, seeking: video.seeking, readyState: video.readyState, playbackRate: video.playbackRate,
            width: video.videoWidth, height: video.videoHeight, visibility: document.visibilityState, frames,
            lastPresentedFrame: frame ? { ...frame, ageMs: Math.max(0, performance.now() - frame.observedAtMs) } : null,
            ...elementState(video) } : null,
          state: stats.playerState, lastError: stats.lastError, player: rest, nodes: stats.cdnHosts.map((item) => ({ ...item })), bannedNodes: cdnBans?.hosts?.() || [], page: pageEvents.map((event) => ({ ...event })), timeline, previousPlayer: previousTimeline,
          timeOrigin: performance.timeOrigin,
          route: playerRoute,
          downloads: {
            byKind: Object.fromEntries(Object.entries(downloads.byKind).map(([kind, counts]) => [kind, { ...counts }])),
            cancelReasons: { ...downloads.cancelReasons },
            hosts: Object.fromEntries(Object.entries(downloads.hosts).map(([host, counts]) => [host, { ...counts }])),
            active: [...transfers.values()].filter((item) => item.state === "active").length,
            lastBytesAt: downloads.lastBytesAt
          },
          bans: bans.map((ban) => ({ ...ban }))
        }, null, 1);
      },
      version: "2026.12.9.1"
    })
  });
  publish();
})(globalThis);
(function installLiveCore(root) {
  "use strict";
  const KNOWN_FMP4_HOSTS = Object.freeze([
    "d1--cn-gotcha204.bilivideo.com",
    "d1--cn-gotcha208.bilivideo.com",
    "d1--ov-gotcha208.bilivideo.com",
    "d1--ov-gotcha208b.bilivideo.com"
  ]);
  const LIVE_HOST_RE = /(?:^|\.)bilivideo\.(?:com|cn|net)$/i;
  const P2P_HOST_RE = /(?:^|\.)(?:mcdn\.bilivideo\.(?:com|cn|net)|szbdyd\.com|nexusedgeio\.com|ahdohpiechei\.com)$/i;
  const PROXY_WRAP_RE = /^(https?:)\/\/[\w.-]+\.smtcdns\.(?:net|com)\/([\w-]+\.bilivideo\.(?:com|cn|net))(\/.*)$/i;
  function hostnameOf(value) {
    try { return new URL(value).hostname.toLowerCase(); }
    catch (_error) { return ""; }
  }
  function isLiveSegmentUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && LIVE_HOST_RE.test(url.hostname) && /\/live-bvc\//.test(url.pathname) && /\.m4s$/i.test(url.pathname);
    } catch (_error) { return false; }
  }
  function isLivePlaylistUrl(value) {
    try {
      const url = new URL(value);
      return url.protocol === "https:" && LIVE_HOST_RE.test(url.hostname) && /\.m3u8$/i.test(url.pathname);
    } catch (_error) { return false; }
  }
  function isP2pUrl(value) {
    const host = hostnameOf(value);
    if (!host) return false;
    return P2P_HOST_RE.test(host) || host.split(".")[0].includes("302");
  }
  function unwrapProxyUrl(value) {
    const match = PROXY_WRAP_RE.exec(String(value || ""));
    return match ? `${match[1]}//${match[2]}${match[3]}` : "";
  }
  function segmentNumber(name) {
    const match = /(\d+)\.m4s$/i.exec(String(name || "").split(/[?#]/, 1)[0]);
    return match ? Number(match[1]) : 0;
  }
  function parseM3u8(text, playlistUrl) {
    const lines = String(text || "").split(/\r?\n/);
    const segments = [];
    let mapUrl = "";
    let duration = 0;
    for (const line of lines) {
      if (line.startsWith("#EXT-X-MAP")) {
        const uri = /URI="([^"]+)"/.exec(line)?.[1];
        if (uri) try { mapUrl = new URL(uri, playlistUrl).href; } catch (_error) {}
        continue;
      }
      if (line.startsWith("#EXTINF")) {
        duration = Number(/#EXTINF:([\d.]+)/.exec(line)?.[1]) || 0;
        continue;
      }
      if (!line || line.startsWith("#")) continue;
      try {
        segments.push({ name: line.trim(), url: new URL(line.trim(), playlistUrl).href, num: segmentNumber(line), duration });
      } catch (_error) {}
      duration = 0;
    }
    return { mapUrl, segments, lastNum: segments.at(-1)?.num || 0 };
  }
  function isVodPlaylist(text) {
    return /^#EXT-X-ENDLIST\b/m.test(String(text || "")) || /^#EXT-X-PLAYLIST-TYPE:\s*VOD\b/im.test(String(text || ""));
  }
  function parseVodPlaylist(text, playlistUrl) {
    const parsed = parseM3u8(text, playlistUrl);
    let start = 0;
    const segments = parsed.segments.map((segment, index) => {
      const item = { url: segment.url, index, start, duration: segment.duration };
      start += segment.duration;
      return item;
    });
    return { mapUrl: parsed.mapUrl, segments, duration: start };
  }
  function segmentsAhead(segments, index, seconds, limit) {
    const list = [];
    const from = segments[index];
    if (!from) return list;
    const until = from.start + from.duration + Math.max(0, Number(seconds) || 0);
    for (let i = index + 1; i < segments.length && list.length < limit; i += 1) {
      if (segments[i].start >= until) break;
      list.push(segments[i]);
    }
    return list;
  }
  function createHostPool(options = {}) {
    const health = new Map();
    const now = () => (options.now ? options.now() : Date.now());
    function entry(host) {
      if (!health.has(host)) health.set(host, { fbMs: 0, bps: 0, failures: 0, blockedUntil: 0, proven: false, emptyReplies: 0, banned: false });
      return health.get(host);
    }
    return Object.freeze({
      add(host, proven = false) {
        const item = entry(String(host || "").toLowerCase());
        if (proven) item.proven = true;
      },
      success(host, fbMs, bps) {
        const item = entry(host);
        item.proven = true;
        item.banned = false;
        item.emptyReplies = 0;
        item.failures = 0;
        item.blockedUntil = 0;
        if (Number(fbMs) > 0) item.fbMs = item.fbMs ? item.fbMs * 0.6 + fbMs * 0.4 : fbMs;
        if (Number(bps) > 0) item.bps = item.bps ? item.bps * 0.6 + bps * 0.4 : bps;
      },
      failure(host, receivedBytes = 0) {
        const item = entry(host);
        item.failures += 1;
        item.blockedUntil = now() + Math.min(20000, 1500 * (2 ** Math.min(item.failures, 3)));
        if (Number(receivedBytes) <= 0) {
          item.emptyReplies += 1;
          if (item.emptyReplies >= 2 && !item.banned) {
            item.banned = true;
            try { options.onBan?.(host); } catch (_error) {}
          }
        }
      },
      pick(count = 3) {
        const time = now();
        const all = [...health.entries()];
        const open = all.filter(([, item]) => !item.banned && item.blockedUntil <= time);
        const unbanned = all.filter(([, item]) => !item.banned);
        const pool = open.length ? open : unbanned.length ? unbanned : all;
        const ranked = pool.sort(([, a], [, b]) =>
          Number(b.proven) - Number(a.proven)
          || (a.fbMs || 9e9) - (b.fbMs || 9e9)
          || (b.bps || 0) - (a.bps || 0));
        return ranked.slice(0, Math.max(1, count)).map(([host]) => host);
      },
      unproven() {
        return [...health.entries()].filter(([, item]) => !item.proven && !item.banned).map(([host]) => host);
      },
      status() {
        const time = now();
        return [...health.entries()].map(([host, item]) => ({
          host,
          state: item.banned ? "banned" : item.blockedUntil > time ? "blocked" : item.proven ? "healthy" : "untested",
          bps: Math.round(item.bps || 0)
        }));
      }
    });
  }
  root.__BILI_LIVE_CORE__ = Object.freeze({
    KNOWN_FMP4_HOSTS,
    createHostPool,
    isLivePlaylistUrl,
    isLiveSegmentUrl,
    isP2pUrl,
    isVodPlaylist,
    parseM3u8,
    parseVodPlaylist,
    segmentNumber,
    segmentsAhead,
    unwrapProxyUrl
  });
})(globalThis);
(function installLiveHook(root) {
  "use strict";
  if (!/^live\.bilibili\.com$/i.test(root.location?.hostname || "") && root.__BTR_TEST_ALLOW_LIVE__ !== true) return;
  if (/^\/web-cut(?:\/|$)/i.test(root.location?.pathname || "") && root.__BTR_TEST_ALLOW_LIVE__ !== true) return;
  const CHANNEL = "__BILI_RANGE_ACCELERATOR_V1__";
  const INSTALL_FLAG = "__biliThreadRipperLiveInstalled";
  const core = root.__BILI_LIVE_CORE__;
  const rangeCore = root.__BILI_RANGE_CORE__;
  if (!core || !rangeCore || typeof root.fetch !== "function" || root[INSTALL_FLAG]) return;
  Object.defineProperty(root, INSTALL_FLAG, { value: true });
  const nativeFetch = root.fetch.bind(root);
  const HEDGE_MS = 400;
  const URGENT_HEDGE_MS = 150;
  const FIRST_BYTE_TIMEOUT_MS = 2500;
  const SEGMENT_TIMEOUT_MS = 8000;
  const CACHE_LIMIT = 32;
  const CACHE_TTL_MS = 45000;
  let settings = rangeCore.normalizeSettings({});
  let settingsLoaded = false;
  const liveOn = () => settingsLoaded && settings.enabled && settings.liveEnabled;
  class MockPcdn { on() {} off() {} emit() {} destroy() {} }
  for (const name of ["PCDNLoader", "BPP2PSDK", "SeederSDK"]) {
    let real = root[name];
    try {
      Object.defineProperty(root, name, {
        configurable: true,
        get() { return liveOn() ? MockPcdn : real; },
        set(value) { real = value; }
      });
    } catch (_error) {}
  }
  const stats = {
    version: "2026.12.9.1",
    architecture: "live-segment-ripper",
    mode: "live",
    quality: "Live",
    bufferedAhead: 0,
    acceleratedRequests: 0,
    acceleratedBytes: 0,
    parallelSubrequests: 0,
    activeThreads: 0,
    totalSpeedBps: 0,
    threadSpeeds: [],
    discoveredCdns: 0,
    healthyCdns: 0,
    blockedCdns: 0,
    cdnHosts: [],
    lastHost: "",
    lastError: "",
    lastErrorAt: null,
    takeoverError: null
  };
  const events = [];
  function remember(level, what, detail = "") {
    events.push({ at: Math.round(performance.now()), level, what, detail: String(detail).slice(0, 200) });
    if (events.length > 60) events.shift();
  }
  let activeTransfers = 0;
  const byteBuckets = new Map();
  function recordBytes(count) {
    const tick = Math.floor(performance.now() / 100);
    byteBuckets.set(tick, (byteBuckets.get(tick) || 0) + count);
    schedulePublish();
  }
  let publishTimer = null;
  function getStats() {
    const tick = Math.floor(performance.now() / 100);
    let bytes = 0;
    for (const [at, count] of byteBuckets) {
      if (tick - at >= 10) byteBuckets.delete(at);
      else bytes += count;
    }
    stats.activeThreads = activeTransfers;
    stats.totalSpeedBps = bytes;
    if (context) {
      stats.cdnHosts = context.pool.status();
      stats.discoveredCdns = stats.cdnHosts.length;
      stats.healthyCdns = stats.cdnHosts.filter((item) => item.state === "healthy").length;
      stats.blockedCdns = stats.cdnHosts.filter((item) => ["blocked", "banned"].includes(item.state)).length;
    }
    let playerState = "waiting";
    if (settingsLoaded && !liveOn()) playerState = "disabled";
    else if (liveOn() && typeof root.document?.querySelectorAll === "function"
      && Array.from(root.document.querySelectorAll("video")).some((video) => core.isLivePlaylistUrl(video.currentSrc))) playerState = "native-hls";
    else if (context) playerState = "ready";
    return { ...stats, playerState };
  }
  function publish() {
    clearTimeout(publishTimer);
    publishTimer = null;
    root.postMessage({ channel: CHANNEL, type: "stats", payload: getStats() }, "*");
  }
  function schedulePublish() {
    if (!publishTimer) publishTimer = setTimeout(publish, 250);
  }
  let context = null;
  let latestPlaylistKey = "";
  const swapHost = (url, host) => { const u = new URL(url); u.hostname = host; u.port = ""; return u.href; };
  function dropContext() {
    if (!context) return;
    context.prefetchQueue.length = 0;
    context.abort.abort(new DOMException("Live stream changed or acceleration turned off", "AbortError"));
    context = null;
  }
  const directoryOf = (url) => { try { const u = new URL(url); return u.pathname.slice(0, u.pathname.lastIndexOf("/") + 1); } catch (_error) { return ""; } };
  function contextFor(playlistUrl) {
    const key = directoryOf(playlistUrl);
    if (context?.key === key) return context;
    dropContext();
    const pool = core.createHostPool({
      onBan(host) {
        remember("warn", "node banned", `${host}, 2 failures with no data`);
      }
    });
    let origin = "";
    try { origin = new URL(playlistUrl).hostname; } catch (_error) {}
    if (origin && !core.isP2pUrl(playlistUrl)) pool.add(origin, true);
    const extra = settings.mode === "custom" ? settings.customHosts : core.KNOWN_FMP4_HOSTS;
    for (const host of extra) if (host !== origin) pool.add(host, false);
    context = { key, pool, cache: new Map(), lastNum: 0, mapUrl: "", probing: false, speculativeMisses: 0, prefetchQueue: [], inflightPrefetch: 0, urgentInflight: 0, abort: new AbortController() };
    remember("info", "took over", origin ? `stream from ${origin}` : "");
    schedulePublish();
    return context;
  }
  function probeCandidates(ctx, sampleUrl) {
    if (ctx.probing) return;
    const unproven = ctx.pool.unproven();
    if (!unproven.length) return;
    ctx.probing = true;
    Promise.allSettled(unproven.map(async (host) => {
      const startedAt = performance.now();
      try {
        const probe = new AbortController();
        const probeTimer = setTimeout(() => probe.abort(new DOMException("Live node probe timed out", "TimeoutError")), 4000);
        const dropProbe = () => probe.abort(ctx.abort.signal.reason);
        ctx.abort.signal.addEventListener("abort", dropProbe, { once: true });
        let response;
        let body;
        try {
          response = await nativeFetch(swapHost(sampleUrl, host), {
            headers: { Range: "bytes=0-2047" },
            credentials: "omit",
            cache: "no-store",
            signal: probe.signal
          });
          body = new Uint8Array(await response.arrayBuffer());
        } finally {
          clearTimeout(probeTimer);
          ctx.abort.signal.removeEventListener("abort", dropProbe);
        }
        if ((response.status === 206 || response.status === 200) && body.byteLength > 0) {
          ctx.pool.success(host, performance.now() - startedAt, 0);
        } else {
          ctx.pool.failure(host, body.byteLength);
        }
      } catch (_error) {
        ctx.pool.failure(host, 0);
      }
    })).then(() => {
      ctx.probing = false;
      schedulePublish();
    });
  }
  async function attemptSegment(ctx, url, host, signal) {
    const startedAt = performance.now();
    activeTransfers += 1;
    schedulePublish();
    let received = 0;
    try {
      const response = await nativeFetch(swapHost(url, host), {
        credentials: "omit",
        cache: "no-store",
        signal
      });
      if (response.status !== 200 && response.status !== 206) {
        throw Object.assign(new Error(`Live segment request failed: HTTP ${response.status}`), { status: response.status });
      }
      const contentRange = rangeCore.parseContentRange(response.headers.get("content-range"));
      if (response.status === 206 && (!contentRange || contentRange.start !== 0 || contentRange.total === null || contentRange.end !== contentRange.total - 1)) {
        throw new Error("Live segment came back partial");
      }
      const reader = response.body?.getReader?.();
      const chunks = [];
      let firstByteMs = 0;
      if (reader) {
        const firstByteTimer = setTimeout(() => reader.cancel(new DOMException("Live segment first byte timed out", "TimeoutError")).catch(() => {}), FIRST_BYTE_TIMEOUT_MS);
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!firstByteMs) {
            firstByteMs = performance.now() - startedAt;
            clearTimeout(firstByteTimer);
          }
          chunks.push(value);
          received += value.byteLength;
          recordBytes(value.byteLength);
        }
        clearTimeout(firstByteTimer);
      } else {
        const body = new Uint8Array(await response.arrayBuffer());
        firstByteMs = performance.now() - startedAt;
        chunks.push(body);
        received = body.byteLength;
        recordBytes(received);
      }
      if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
      if (received <= 0) throw new Error("Live segment empty");
      const declared = response.status === 206 ? contentRange.total : Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > 0 && received !== declared) throw new Error(`Live segment length wrong: got ${received}, expected ${declared}`);
      const bytes = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      const elapsed = Math.max(1, performance.now() - startedAt);
      ctx.pool.success(host, firstByteMs || elapsed, received * 1000 / elapsed);
      stats.lastHost = host;
      return { bytes, contentType: response.headers.get("content-type") || "video/iso.segment", host };
    } catch (error) {
      if (error?.name !== "AbortError" && Number(error?.status) !== 404) ctx.pool.failure(host, received);
      throw error;
    } finally {
      activeTransfers -= 1;
      schedulePublish();
    }
  }
  async function downloadSegment(ctx, url, { speculative = false, urgent = false } = {}) {
    const hosts = ctx.pool.pick(2);
    if (!hosts.length) throw new Error("No usable live node");
    const controllers = hosts.map(() => new AbortController());
    const dropped = () => controllers.forEach((c) => { if (!c.signal.aborted) c.abort(ctx.abort.signal.reason); });
    if (ctx.abort.signal.aborted) dropped();
    else ctx.abort.signal.addEventListener("abort", dropped, { once: true });
    const overall = setTimeout(() => controllers.forEach((c) => c.abort(new DOMException("Live segment timed out", "TimeoutError"))), SEGMENT_TIMEOUT_MS);
    let primaryFailed = () => {};
    const primaryFailure = new Promise((resolve) => { primaryFailed = resolve; });
    try {
      const attempts = hosts.map((host, index) => (async () => {
        if (index) {
          await new Promise((resolve) => {
            const timer = setTimeout(resolve, speculative ? HEDGE_MS * 3 : urgent ? URGENT_HEDGE_MS : HEDGE_MS);
            primaryFailure.then(() => { clearTimeout(timer); resolve(); });
          });
          if (controllers[index].signal.aborted) throw new DOMException("Cancelled", "AbortError");
        }
        try {
          return await attemptSegment(ctx, url, host, controllers[index].signal);
        } catch (error) {
          if (!index) primaryFailed();
          throw error;
        }
      })());
      const winner = await Promise.any(attempts);
      controllers.forEach((controller) => { if (!controller.signal.aborted) controller.abort(new DOMException("Hedged request cancelled", "AbortError")); });
      return winner;
    } catch (aggregate) {
      throw aggregate?.errors?.at?.(-1) || aggregate;
    } finally {
      clearTimeout(overall);
      ctx.abort.signal.removeEventListener("abort", dropped);
    }
  }
  function pruneCache(ctx) {
    const now = Date.now();
    for (const [key, item] of ctx.cache) {
      if (key === ctx.mapUrl) continue;
      if (now - item.at > CACHE_TTL_MS) ctx.cache.delete(key);
    }
    while (ctx.cache.size > CACHE_LIMIT) {
      const oldest = [...ctx.cache.keys()].find((key) => key !== ctx.mapUrl);
      if (!oldest) break;
      ctx.cache.delete(oldest);
    }
  }
  function cacheSegment(ctx, url, options = {}) {
    let item = ctx.cache.get(url);
    if (item) return item;
    item = { at: Date.now(), hit: false, promise: downloadSegment(ctx, url, options) };
    item.promise.catch(() => { if (ctx.cache.get(url) === item) ctx.cache.delete(url); });
    ctx.cache.set(url, item);
    pruneCache(ctx);
    return item;
  }
  function pumpPrefetch(ctx) {
    while (ctx.inflightPrefetch < (ctx.urgentInflight > 0 ? 1 : 3) && ctx.prefetchQueue.length) {
      const next = ctx.prefetchQueue.shift();
      if (ctx.cache.has(next.url)) continue;
      ctx.inflightPrefetch += 1;
      const item = cacheSegment(ctx, next.url, next.options);
      const done = (ok) => {
        try { next.options.onSettled?.(ok); } catch (_error) {}
        ctx.inflightPrefetch = Math.max(0, ctx.inflightPrefetch - 1);
        pumpPrefetch(ctx);
      };
      item.promise.then(() => done(true), () => done(false));
    }
  }
  function enqueuePrefetch(ctx, url, options = {}) {
    if (ctx.cache.has(url) || ctx.prefetchQueue.some((entry) => entry.url === url)) return;
    ctx.prefetchQueue.push({ url, options });
    if (ctx.prefetchQueue.length > 16) ctx.prefetchQueue.shift();
    pumpPrefetch(ctx);
  }
  function onPlaylist(playlistUrl, text, requestedKey) {
    if (!liveOn() || requestedKey !== latestPlaylistKey) return;
    if (/#EXT-X-STREAM-INF/.test(text) || !/#EXT-X-MAP/.test(text)) return;
    if (core.isVodPlaylist(text)) return;
    const parsed = core.parseM3u8(text, playlistUrl);
    if (!parsed.segments.length || !parsed.segments.every((segment) => /\.m4s$/i.test(new URL(segment.url).pathname))) return;
    const ctx = contextFor(playlistUrl);
    ctx.lastNum = Math.max(ctx.lastNum, parsed.lastNum);
    if (parsed.mapUrl) {
      ctx.mapUrl = parsed.mapUrl;
      if (!ctx.cache.has(parsed.mapUrl)) cacheSegment(ctx, parsed.mapUrl);
    }
    probeCandidates(ctx, parsed.segments[0].url);
    let pending = 0;
    for (const segment of parsed.segments) {
      if (!ctx.cache.has(segment.url)) {
        enqueuePrefetch(ctx, segment.url);
        pending += 1;
      }
    }
    const last = parsed.segments.at(-1);
    if (!pending && parsed.lastNum > 0 && ctx.speculativeMisses < 6 && !new URL(last.url).search) {
      const nextUrl = last.url.replace(`${last.num}.m4s`, `${last.num + 1}.m4s`);
      if (!ctx.cache.has(nextUrl)) {
        enqueuePrefetch(ctx, nextUrl, {
          speculative: true,
          onSettled: (ok) => { ctx.speculativeMisses = ok ? 0 : ctx.speculativeMisses + 1; }
        });
      }
    }
    stats.bufferedAhead = parsed.segments.filter((segment) => ctx.cache.get(segment.url)).length;
    schedulePublish();
  }
  async function serveSegment(url, input, init) {
    const ctx = context;
    const signal = init?.signal || (input instanceof Request ? input.signal : null);
    if (signal?.aborted) throw signal.reason || new DOMException("Cancelled", "AbortError");
    const cached = ctx?.cache.get(url);
    const item = cached || (ctx && directoryOf(url) === ctx.key ? cacheSegment(ctx, url, { urgent: true }) : null);
    if (!item) return nativeFetch(input, init);
    if (!cached && ctx) ctx.urgentInflight += 1;
    let stopWaiting = () => {};
    try {
      const result = await (signal ? Promise.race([item.promise, new Promise((_resolve, reject) => {
        stopWaiting = () => reject(signal.reason || new DOMException("Cancelled", "AbortError"));
        signal.addEventListener("abort", stopWaiting, { once: true });
      })]) : item.promise);
      if (!item.hit) {
        item.hit = true;
        stats.acceleratedRequests += 1;
        stats.acceleratedBytes += result.bytes.byteLength;
        schedulePublish();
      }
      const response = new Response(result.bytes.slice(), {
        status: 200,
        headers: { "Content-Type": result.contentType, "Content-Length": String(result.bytes.byteLength) }
      });
      try { Object.defineProperty(response, "url", { value: url }); } catch (_error) {}
      return response;
    } catch (error) {
      if (error?.name === "AbortError") throw error;
      stats.lastError = String(error?.message || error).slice(0, 160);
      stats.lastErrorAt = Math.round(performance.now());
      remember("warn", "segment failed", stats.lastError);
      schedulePublish();
      return nativeFetch(input, init);
    } finally {
      signal?.removeEventListener("abort", stopWaiting);
      if (!cached && ctx) {
        ctx.urgentInflight = Math.max(0, ctx.urgentInflight - 1);
        pumpPrefetch(ctx);
      }
    }
  }
  function withUrl(input, url) {
    if (!(input instanceof Request)) return url;
    try { return new Request(url, input); } catch (_error) { return url; }
  }
  function rewriteUrl(url) {
    const unwrapped = core.unwrapProxyUrl(url) || url;
    if (!core.isP2pUrl(unwrapped)) return unwrapped;
    if (context && (core.isLiveSegmentUrl(unwrapped) || /\.m4s(?:\?|$)/i.test(unwrapped))) {
      const best = context.pool.pick(1)[0];
      if (best) try { return swapHost(unwrapped, best); } catch (_error) {}
    }
    return unwrapped;
  }
  root.fetch = function (input, init) {
    if (!liveOn()) return nativeFetch(input, init);
    let url = "";
    try { url = new URL(input instanceof Request ? input.url : input, root.document?.baseURI || root.location?.href).href; }
    catch (_error) { return nativeFetch(input, init); }
    const method = String(init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method !== "GET") return nativeFetch(input, init);
    const rewritten = rewriteUrl(url);
    if (core.isLivePlaylistUrl(rewritten)) {
      const requestedKey = directoryOf(rewritten);
      latestPlaylistKey = requestedKey;
      const pending = nativeFetch(rewritten === url ? input : withUrl(input, rewritten), init);
      pending.then((response) => {
        response.clone().text().then((text) => onPlaylist(response.url || rewritten, text, requestedKey)).catch(() => {});
      }).catch(() => {});
      return pending;
    }
    let ranged = false;
    try { ranged = Boolean((init?.headers && new Headers(init.headers).get("range")) || (input instanceof Request && input.headers.get("range"))); } catch (_error) {}
    if (core.isLiveSegmentUrl(rewritten) && !ranged) {
      return serveSegment(rewritten, rewritten === url ? input : withUrl(input, rewritten), init);
    }
    if (rewritten !== url) return nativeFetch(withUrl(input, rewritten), init);
    return nativeFetch(input, init);
  };
  const xhrPrototype = root.XMLHttpRequest?.prototype;
  if (xhrPrototype) {
    const nativeOpen = xhrPrototype.open;
    xhrPrototype.open = function (method, url, ...rest) {
      let target = url;
      try {
        if (liveOn() && String(method).toUpperCase() === "GET") {
          const value = String(url || "");
          const rewritten = rewriteUrl(value);
          if (rewritten !== value) target = rewritten;
          else if (core.isLiveSegmentUrl(value) && context) {
            const best = context.pool.pick(1)[0];
            const origin = new URL(value).hostname;
            if (best && best !== origin && context.pool.status().find((item) => item.host === origin)?.state === "banned") {
              target = swapHost(value, best);
            }
          }
        }
      } catch (_error) { target = url; }
      return nativeOpen.call(this, method, target, ...rest);
    };
  }
  root.addEventListener("message", (event) => {
    if (event.source !== root || event.data?.channel !== CHANNEL) return;
    if (event.data.type === "settings") {
      const previous = settings;
      settings = rangeCore.normalizeSettings(event.data.payload);
      if (!settingsLoaded || previous.enabled !== settings.enabled || previous.liveEnabled !== settings.liveEnabled) {
        settingsLoaded = true;
        remember("info", "settings applied", liveOn() ? "on" : "off");
      }
      if (!liveOn()) {
        dropContext();
      } else if (previous.mode !== settings.mode || previous.customHosts.join() !== settings.customHosts.join()) {
        dropContext();
      }
      publish();
    } else if (event.data.type === "get-stats") {
      publish();
    }
  });
  Object.defineProperty(root, "__biliThreadRipperLiveDebug", {
    value: Object.freeze({
      getContext: () => context && {
        key: context.key,
        lastNum: context.lastNum,
        cached: context.cache.size,
        hosts: context.pool.status()
      },
      getStats,
      getEvents: () => events.map((event) => ({ ...event })),
      version: "2026.12.9.1"
    })
  });
  publish();
})(globalThis);
(function installReplayHook(root) {
  "use strict";
  if (!(/^live\.bilibili\.com$/i.test(root.location?.hostname || "") && /^\/web-cut(?:\/|$)/i.test(root.location?.pathname || ""))
    && root.__BTR_TEST_ALLOW_REPLAY__ !== true) return;
  const CHANNEL = "__BILI_RANGE_ACCELERATOR_V1__";
  const INSTALL_FLAG = "__biliThreadRipperReplayInstalled";
  const core = root.__BILI_LIVE_CORE__;
  const rangeCore = root.__BILI_RANGE_CORE__;
  if (!core || !rangeCore || typeof root.fetch !== "function" || root[INSTALL_FLAG]) return;
  Object.defineProperty(root, INSTALL_FLAG, { value: true });
  const nativeFetch = root.fetch.bind(root);
  const AHEAD_SECONDS = 90;
  const AHEAD_LIMIT = 48;
  const CACHE_BYTES = 256 * 1024 * 1024;
  const SERVED_KEEP_MS = 10000;
  const UNSERVED_KEEP_MS = 5 * 60 * 1000;
  const HEDGE_FIRST_BYTE_MS = 1500;
  const FIRST_BYTE_TIMEOUT_MS = 6000;
  const SEGMENT_TIMEOUT_MS = 45000;
  const PROBE_BYTES = 4096;
  const PROBE_TIMEOUT_MS = 5000;
  const PLAYLIST_LIMIT = 8;
  const BILIVIDEO_HOST_RE = /(?:^|\.)bilivideo\.(?:com|cn|net)$/i;
  let settings = rangeCore.normalizeSettings({});
  let settingsLoaded = false;
  const replayOn = () => settingsLoaded && settings.enabled && settings.liveEnabled;
  const parallel = () => Math.min(16, Math.max(4, Math.trunc(Number(settings.concurrency)) || 8));
  const stats = {
    version: "2026.12.9.1",
    architecture: "replay-segment-ripper",
    mode: "live",
    playerState: "waiting",
    quality: "Live replay",
    bufferedAhead: 0,
    acceleratedRequests: 0,
    acceleratedBytes: 0,
    parallelSubrequests: 0,
    activeThreads: 0,
    totalSpeedBps: 0,
    threadSpeeds: [],
    discoveredCdns: 0,
    healthyCdns: 0,
    blockedCdns: 0,
    cdnHosts: [],
    lastHost: "",
    lastError: "",
    lastErrorAt: null,
    takeoverError: null
  };
  const events = [];
  function remember(level, what, detail = "") {
    events.push({ at: Math.round(performance.now()), level, what, detail: String(detail).slice(0, 200) });
    if (events.length > 60) events.shift();
  }
  const activeTransfers = new Map();
  let transferSequence = 1;
  let publishTimer = null;
  const playlists = new Map();
  const segmentIndex = new Map();
  const pools = new Map();
  const cache = new Map();
  let queue = [];
  let inflight = 0;
  let urgent = 0;
  let activeList = null;
  const hostnameOf = (value) => { try { return new URL(value).hostname.toLowerCase(); } catch (_error) { return ""; } };
  const absolute = (value) => { try { return new URL(String(value), root.location?.href).href; } catch (_error) { return ""; } };
  const swapHost = (url, host) => { const u = new URL(url); u.hostname = host; u.port = ""; return u.href; };
  const isPlaylistUrl = (url) => /m3u8/i.test(String(url || ""));
  const addressOnly = (url) => { try { const u = new URL(url); return `${u.hostname}${u.pathname}`; } catch (_error) { return ""; } };
  let unmatchedNoted = 0;
  function noteUnmatched(url) {
    if (unmatchedNoted >= 5 || !/\.(?:m4s|ts|mp4|m4v|m4a|aac)(?:[?#]|$)/i.test(url)) return;
    unmatchedNoted += 1;
    remember("info", "unmatched media request", addressOnly(url));
  }
  const looksLikePlaylist =(text) => typeof text === "string" && /^\s*#EXTM3U/.test(text.slice(0, 64));
  const abortError = () => new DOMException("Cancelled", "AbortError");
  function unservedBytes() {
    let total = 0;
    for (const item of cache.values()) if (item.done && !item.servedAt) total += item.bytes;
    return total;
  }
  function getStats() {
    const now = Date.now();
    stats.activeThreads = activeTransfers.size;
    stats.parallelSubrequests = activeTransfers.size;
    stats.threadSpeeds = [...activeTransfers.values()].filter((item) => now - item.at < 2000).map((item) => Math.round(item.bps));
    stats.totalSpeedBps = stats.threadSpeeds.reduce((sum, bps) => sum + bps, 0);
    stats.cdnHosts = [...pools.values()].flatMap((entry) => entry.pool.status());
    stats.discoveredCdns = stats.cdnHosts.length;
    stats.healthyCdns = stats.cdnHosts.filter((item) => item.state === "healthy").length;
    stats.blockedCdns = stats.cdnHosts.filter((item) => ["blocked", "banned"].includes(item.state)).length;
    let ahead = 0;
    if (activeList && activeList.cursor >= 0) {
      for (let i = activeList.cursor + 1; i < activeList.segments.length; i += 1) {
        const item = cache.get(activeList.segments[i].url);
        if (!item?.done) break;
        ahead += activeList.segments[i].duration;
      }
    }
    stats.bufferedAhead = Math.round(ahead);
    return { ...stats };
  }
  function publish() {
    clearTimeout(publishTimer);
    publishTimer = null;
    root.postMessage({ channel: CHANNEL, type: "stats", payload: getStats() }, "*");
  }
  function schedulePublish() {
    if (!publishTimer) publishTimer = setTimeout(publish, 250);
  }
  function forgetList(list) {
    for (const [url, ref] of segmentIndex) if (ref.list === list) segmentIndex.delete(url);
    if (activeList === list) activeList = null;
  }
  function registerPlaylist(playlistUrl, text) {
    if (!replayOn() || !playlistUrl) return;
    if (/#EXT-X-STREAM-INF/.test(text)) { remember("info", "master playlist", addressOnly(playlistUrl)); return; }
    const parsed = core.parseVodPlaylist(text, playlistUrl);
    if (!parsed.segments.length) { remember("info", "playlist ignored", `no segments: ${addressOnly(playlistUrl)}`); return; }
    const previous = playlists.get(playlistUrl);
    if (previous) { forgetList(previous); playlists.delete(playlistUrl); }
    const list = { url: playlistUrl, segments: parsed.segments, mapUrl: parsed.mapUrl, cursor: -1 };
    playlists.set(playlistUrl, list);
    for (const segment of parsed.segments) segmentIndex.set(segment.url, { list, index: segment.index });
    if (parsed.mapUrl) segmentIndex.set(parsed.mapUrl, { list, index: -1 });
    while (playlists.size > PLAYLIST_LIMIT) {
      const [oldestUrl, oldest] = playlists.entries().next().value;
      playlists.delete(oldestUrl);
      forgetList(oldest);
    }
    probeCandidates(poolFor(parsed.segments[0].url), parsed.segments[0].url);
    stats.playerState = "ready";
    remember("info", "replay playlist", `${parsed.segments.length} segments, ${Math.round(parsed.duration)} s${core.isVodPlaylist(text) ? "" : " (no end marker)"}: ${addressOnly(playlistUrl)} → ${addressOnly(parsed.segments[0].url)}`);
    schedulePublish();
  }
  function poolFor(url) {
    const origin = hostnameOf(url);
    let entry = pools.get(origin);
    if (entry) return entry;
    const pool = core.createHostPool({
      onBan(host) { remember("warn", "node banned", host); }
    });
    pool.add(origin, true);
    const extra = settings.mode === "custom" ? settings.customHosts : BILIVIDEO_HOST_RE.test(origin) ? core.KNOWN_FMP4_HOSTS : [];
    for (const host of extra) if (host !== origin) pool.add(host, false);
    entry = { origin, pool, probing: false };
    pools.set(origin, entry);
    probeCandidates(entry, url);
    return entry;
  }
  function withTimeout(task, ms, message) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new DOMException(message, "TimeoutError")), ms);
    return task(controller.signal).finally(() => clearTimeout(timer));
  }
  async function readHead(url, signal) {
    const response = await nativeFetch(url, { headers: { Range: `bytes=0-${PROBE_BYTES - 1}` }, credentials: "omit", cache: "no-store", signal });
    if (response.status !== 200 && response.status !== 206) {
      response.body?.cancel?.().catch?.(() => {});
      throw Object.assign(new Error(`HTTP ${response.status}`), { status: response.status });
    }
    const reader = response.body?.getReader?.();
    if (!reader) return new Uint8Array(await response.arrayBuffer()).slice(0, PROBE_BYTES);
    const chunks = [];
    let size = 0;
    while (size < PROBE_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
    }
    reader.cancel().catch(() => {});
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes.slice(0, PROBE_BYTES);
  }
  function sameBytes(a, b) {
    if (!a.byteLength || a.byteLength !== b.byteLength) return false;
    for (let i = 0; i < a.byteLength; i += 1) if (a[i] !== b[i]) return false;
    return true;
  }
  async function probeCandidates(entry, sampleUrl) {
    if (entry.probing) return;
    const candidates = entry.pool.unproven();
    if (!candidates.length) return;
    entry.probing = true;
    try {
      const reference = await withTimeout((signal) => readHead(sampleUrl, signal), PROBE_TIMEOUT_MS, "Replay node probe timed out");
      await Promise.allSettled(candidates.map(async (host) => {
        const startedAt = performance.now();
        try {
          const head = await withTimeout((signal) => readHead(swapHost(sampleUrl, host), signal), PROBE_TIMEOUT_MS, "Replay node probe timed out");
          if (sameBytes(head, reference)) {
            entry.pool.success(host, performance.now() - startedAt, 0);
            remember("info", "node joined", host);
          } else {
            entry.pool.failure(host, 0);
            entry.pool.failure(host, 0);
          }
        } catch (_error) {
          entry.pool.failure(host, 0);
        }
      }));
    } catch (error) {
      remember("warn", "probe reference failed", error?.message || error);
    } finally {
      entry.probing = false;
      schedulePublish();
    }
  }
  async function attemptSegment(entry, url, host, signal, onFirstByte) {
    const startedAt = performance.now();
    const transferId = transferSequence++;
    activeTransfers.set(transferId, { at: Date.now(), bps: 0 });
    schedulePublish();
    let received = 0;
    try {
      const response = await nativeFetch(host === entry.origin ? url : swapHost(url, host), { credentials: "omit", cache: "no-store", signal });
      if (response.status !== 200 && response.status !== 206) {
        response.body?.cancel?.().catch?.(() => {});
        throw Object.assign(new Error(`Replay segment request failed: HTTP ${response.status}`), { status: response.status });
      }
      const contentRange = rangeCore.parseContentRange(response.headers.get("content-range"));
      if (response.status === 206 && (!contentRange || contentRange.start !== 0 || contentRange.total === null || contentRange.end !== contentRange.total - 1)) {
        throw new Error("Replay segment came back partial");
      }
      const reader = response.body?.getReader?.();
      const chunks = [];
      let firstByteMs = 0;
      if (reader) {
        const firstByteTimer = setTimeout(() => reader.cancel(new DOMException("Replay segment first byte timed out", "TimeoutError")).catch(() => {}), FIRST_BYTE_TIMEOUT_MS);
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!firstByteMs) {
              firstByteMs = performance.now() - startedAt;
              clearTimeout(firstByteTimer);
              onFirstByte?.();
            }
            chunks.push(value);
            received += value.byteLength;
            const item = activeTransfers.get(transferId);
            if (item) {
              item.bps = received * 1000 / Math.max(1, performance.now() - startedAt);
              item.at = Date.now();
            }
          }
        } finally {
          clearTimeout(firstByteTimer);
        }
      } else {
        const body = new Uint8Array(await response.arrayBuffer());
        firstByteMs = performance.now() - startedAt;
        onFirstByte?.();
        chunks.push(body);
        received = body.byteLength;
      }
      if (signal?.aborted) throw abortError();
      if (received <= 0) throw new Error("Replay segment empty");
      const declared = response.status === 206 ? contentRange.total : Number(response.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > 0 && received !== declared) throw new Error(`Replay segment length wrong: got ${received}, expected ${declared}`);
      const bytes = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      const elapsed = Math.max(1, performance.now() - startedAt);
      entry.pool.success(host, firstByteMs || elapsed, received * 1000 / elapsed);
      stats.lastHost = host;
      return { bytes, contentType: response.headers.get("content-type") || "video/mp4" };
    } catch (error) {
      if (error?.name !== "AbortError" && Number(error?.status) !== 404) entry.pool.failure(host, received);
      throw error;
    } finally {
      activeTransfers.delete(transferId);
      schedulePublish();
    }
  }
  async function downloadSegment(entry, url, outerSignal) {
    const healthy = new Set(entry.pool.status().filter((item) => item.state === "healthy").map((item) => item.host));
    const hosts = entry.pool.pick(4).filter((host) => host === entry.origin || healthy.has(host)).slice(0, 2);
    if (!hosts.length) throw new Error("No usable replay node");
    const controllers = hosts.map(() => new AbortController());
    const dropAll = (reason) => controllers.forEach((c) => { if (!c.signal.aborted) c.abort(reason); });
    const onOuterAbort = () => dropAll(outerSignal.reason || abortError());
    if (outerSignal?.aborted) onOuterAbort();
    else outerSignal?.addEventListener("abort", onOuterAbort, { once: true });
    const overall = setTimeout(() => dropAll(new DOMException("Replay segment timed out", "TimeoutError")), SEGMENT_TIMEOUT_MS);
    let startHedge = () => {};
    const hedgeGate = new Promise((resolve) => { startHedge = resolve; });
    const hedgeTimer = hosts.length > 1 ? setTimeout(startHedge, HEDGE_FIRST_BYTE_MS) : 0;
    try {
      const attempts = hosts.map((host, index) => (async () => {
        if (index) {
          await hedgeGate;
          if (controllers[index].signal.aborted) throw abortError();
        }
        try {
          return await attemptSegment(entry, url, host, controllers[index].signal, index ? null : () => clearTimeout(hedgeTimer));
        } catch (error) {
          if (!index) startHedge();
          throw error;
        }
      })());
      const winner = await Promise.any(attempts);
      dropAll(new DOMException("Hedged request cancelled", "AbortError"));
      return winner;
    } catch (aggregate) {
      throw aggregate?.errors?.find?.((error) => error?.name !== "AbortError") || aggregate?.errors?.at?.(-1) || aggregate;
    } finally {
      clearTimeout(overall);
      clearTimeout(hedgeTimer);
      startHedge();
      outerSignal?.removeEventListener("abort", onOuterAbort);
    }
  }
  function prune() {
    const now = Date.now();
    for (const [url, item] of cache) {
      if (!item.done) continue;
      if (item.servedAt ? now - item.servedAt > SERVED_KEEP_MS && segmentIndex.get(url)?.index !== -1 : now - item.at > UNSERVED_KEEP_MS) cache.delete(url);
    }
  }
  function fetchIntoCache(url) {
    let item = cache.get(url);
    if (item) return item;
    const stop = new AbortController();
    item = { done: false, bytes: 0, at: Date.now(), servedAt: 0, waiters: 0, stop, promise: null };
    const current = item;
    item.promise = downloadSegment(poolFor(url), url, stop.signal).then((result) => {
      current.done = true;
      current.bytes = result.bytes.byteLength;
      current.at = Date.now();
      return result;
    });
    item.promise.catch(() => { if (cache.get(url) === current) cache.delete(url); });
    cache.set(url, item);
    return item;
  }
  function pump() {
    const limit = urgent > 0 ? Math.max(2, parallel() >> 1) : parallel();
    while (inflight < limit && queue.length && unservedBytes() < CACHE_BYTES) {
      const next = queue.shift();
      if (cache.has(next.url) || segmentIndex.get(next.url)?.list !== next.list) continue;
      inflight += 1;
      const item = fetchIntoCache(next.url);
      const settled = () => {
        inflight = Math.max(0, inflight - 1);
        prune();
        pump();
        schedulePublish();
      };
      item.promise.then(settled, settled);
    }
  }
  function schedule(list, index) {
    const jumped = activeList !== list || list.cursor < 0 || index < list.cursor - 8 || index > list.cursor + AHEAD_LIMIT;
    list.cursor = jumped ? index : Math.max(list.cursor, index);
    activeList = list;
    const ahead = core.segmentsAhead(list.segments, list.cursor, AHEAD_SECONDS, AHEAD_LIMIT);
    if (jumped) {
      const keep = new Set([list.segments[index]?.url, list.mapUrl, ...ahead.map((segment) => segment.url)]);
      for (const [url, item] of cache) {
        if (item.waiters > 0 || keep.has(url)) continue;
        if (!item.done) item.stop.abort(new DOMException("Replay position changed", "AbortError"));
        cache.delete(url);
      }
    }
    queue = ahead.filter((segment) => !cache.has(segment.url)).map((segment) => ({ url: segment.url, list }));
    pump();
  }
  async function obtain(url, signal) {
    if (signal?.aborted) throw signal.reason || abortError();
    const ref = segmentIndex.get(url);
    const cached = cache.get(url);
    const item = cached || fetchIntoCache(url);
    const waiting = !item.done;
    if (waiting) urgent += 1;
    item.waiters += 1;
    if (ref && ref.index >= 0) schedule(ref.list, ref.index);
    let stopWaiting = () => {};
    try {
      const result = await (signal ? Promise.race([item.promise, new Promise((_resolve, reject) => {
        stopWaiting = () => reject(signal.reason || abortError());
        signal.addEventListener("abort", stopWaiting, { once: true });
      })]) : item.promise);
      if (!item.servedAt) {
        stats.acceleratedRequests += 1;
        stats.acceleratedBytes += result.bytes.byteLength;
      }
      item.servedAt = Date.now();
      setTimeout(prune, SERVED_KEEP_MS + 50);
      schedulePublish();
      return result;
    } finally {
      signal?.removeEventListener("abort", stopWaiting);
      item.waiters -= 1;
      if (waiting) urgent = Math.max(0, urgent - 1);
      pump();
    }
  }
  function noteFailure(error) {
    stats.lastError = String(error?.message || error).slice(0, 160);
    stats.lastErrorAt = Math.round(performance.now());
    remember("warn", "segment failed", stats.lastError);
    schedulePublish();
  }
  async function readPlaylistText(response) {
    const reader = response.body?.getReader?.();
    if (!reader) return response.text();
    const decoder = new TextDecoder();
    const first = await reader.read();
    if (first.done || !first.value?.byteLength) return "";
    const head = decoder.decode(first.value, { stream: true });
    if (!looksLikePlaylist(head)) { reader.cancel().catch(() => {}); return ""; }
    const chunks = [head];
    let size = first.value.byteLength;
    while (size < 4 * 1024 * 1024) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      chunks.push(decoder.decode(next.value, { stream: true }));
    }
    if (size >= 4 * 1024 * 1024) { reader.cancel().catch(() => {}); return ""; }
    chunks.push(decoder.decode());
    return chunks.join("");
  }
  root.fetch = function (input, init) {
    let url = "";
    try { url = absolute(input instanceof Request ? input.url : String(input)); } catch (_error) {}
    if (!replayOn() || !url) return nativeFetch(input, init);
    const method = String(init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();
    if (method !== "GET") return nativeFetch(input, init);
    if (!segmentIndex.has(url)) {
      noteUnmatched(url);
      const pending = nativeFetch(input, init);
      pending.then((response) => {
        if (!response.ok) return;
        const type = response.headers.get("content-type") || "";
        const length = Number(response.headers.get("content-length"));
        const named = isPlaylistUrl(url) || isPlaylistUrl(response.url) || /mpegurl/i.test(type);
        const plausible = !/^(?:video|audio|image|font)\/|json|javascript|css|html|wasm/i.test(type)
          && (length > 0 ? length < 4 * 1024 * 1024 : /^(?:text\/|application\/octet-stream|$)/i.test(type));
        if (!named && !plausible) return;
        readPlaylistText(response.clone()).then((text) => { if (looksLikePlaylist(text)) registerPlaylist(response.url || url, text); }).catch(() => {});
      }).catch(() => {});
      return pending;
    }
    let ranged = false;
    try { ranged = Boolean((init?.headers && new Headers(init.headers).get("range")) || (input instanceof Request && input.headers.get("range"))); } catch (_error) {}
    if (ranged) return nativeFetch(input, init);
    const signal = init?.signal || (input instanceof Request ? input.signal : null);
    return obtain(url, signal).then((result) => {
      const response = new Response(result.bytes.slice(), {
        status: 200,
        headers: { "Content-Type": result.contentType, "Content-Length": String(result.bytes.byteLength) }
      });
      try { Object.defineProperty(response, "url", { value: url }); } catch (_error) {}
      return response;
    }, (error) => {
      if (error?.name === "AbortError" || signal?.aborted) throw error;
      noteFailure(error);
      return nativeFetch(input, init);
    });
  };
  const xhrPrototype = root.XMLHttpRequest?.prototype;
  if (xhrPrototype) {
    const nativeOpen = xhrPrototype.open;
    const nativeSend = xhrPrototype.send;
    const nativeAbort = xhrPrototype.abort;
    const nativeSetRequestHeader = xhrPrototype.setRequestHeader;
    const xhrState = new WeakMap();
    xhrPrototype.open = function (method, url, async) {
      const state = { method: String(method).toUpperCase(), url: absolute(url), async: arguments.length < 3 || async !== false, headers: [], ranged: false, held: false, aborted: false, stop: null };
      xhrState.set(this, state);
      try { delete this.responseURL; } catch (_error) {}
      if (replayOn() && state.method === "GET" && !segmentIndex.has(state.url)) {
        const xhr = this;
        const onState = () => {
          if (xhr.readyState !== 4) return;
          xhr.removeEventListener("readystatechange", onState);
          if (xhrState.get(xhr) !== state || xhr.status < 200 || xhr.status >= 300) return;
          if (xhr.responseType !== "" && xhr.responseType !== "text") return;
          try {
            const text = xhr.responseText;
            if (looksLikePlaylist(text)) registerPlaylist(xhr.responseURL || state.url, text);
          } catch (_error) {}
        };
        this.addEventListener("readystatechange", onState);
      }
      return nativeOpen.apply(this, arguments);
    };
    xhrPrototype.setRequestHeader = function (name, value) {
      const state = xhrState.get(this);
      if (state) {
        state.headers.push([name, value]);
        if (String(name).toLowerCase() === "range") state.ranged = true;
      }
      return nativeSetRequestHeader.apply(this, arguments);
    };
    xhrPrototype.send = function () {
      const state = xhrState.get(this);
      if (!state || state.held || !replayOn() || state.method !== "GET" || !state.async || state.ranged || !segmentIndex.has(state.url)) {
        if (state && !state.held && replayOn() && state.method === "GET") noteUnmatched(state.url);
        return nativeSend.apply(this, arguments);
      }
      const xhr = this;
      state.held = true;
      state.stop = new AbortController();
      obtain(state.url, state.stop.signal).then((result) => {
        if (state.aborted || xhrState.get(xhr) !== state) return;
        const blobUrl = URL.createObjectURL(new Blob([result.bytes], { type: result.contentType }));
        xhr.addEventListener("loadend", () => setTimeout(() => URL.revokeObjectURL(blobUrl), 0), { once: true });
        try { Object.defineProperty(xhr, "responseURL", { configurable: true, get: () => state.url }); } catch (_error) {}
        nativeOpen.call(xhr, "GET", blobUrl, true);
        nativeSend.call(xhr);
      }, (error) => {
        if (state.aborted || xhrState.get(xhr) !== state) return;
        noteFailure(error);
        nativeOpen.call(xhr, "GET", state.url, true);
        for (const [name, value] of state.headers) nativeSetRequestHeader.call(xhr, name, value);
        nativeSend.call(xhr);
      });
    };
    xhrPrototype.abort = function () {
      const state = xhrState.get(this);
      if (state?.held && !state.aborted) {
        state.aborted = true;
        state.stop?.abort(abortError());
      }
      return nativeAbort.apply(this, arguments);
    };
  }
  function dropAll() {
    queue = [];
    for (const item of cache.values()) if (!item.done) item.stop.abort(new DOMException("Replay acceleration turned off", "AbortError"));
    cache.clear();
    playlists.clear();
    segmentIndex.clear();
    pools.clear();
    activeList = null;
  }
  root.addEventListener("message", (event) => {
    if (event.source !== root || event.data?.channel !== CHANNEL) return;
    if (event.data.type === "settings") {
      const previous = settings;
      settings = rangeCore.normalizeSettings(event.data.payload);
      if (!settingsLoaded || previous.enabled !== settings.enabled || previous.liveEnabled !== settings.liveEnabled) {
        settingsLoaded = true;
        remember("info", "settings applied", replayOn() ? "on" : "off");
      }
      if (!replayOn()) {
        dropAll();
        stats.playerState = "disabled";
      } else if (previous.mode !== settings.mode || previous.customHosts.join() !== settings.customHosts.join()) {
        pools.clear();
      }
      publish();
    } else if (event.data.type === "get-stats") {
      publish();
    }
  });
  Object.defineProperty(root, "__biliThreadRipperLiveDebug", {
    value: Object.freeze({
      getContext: () => ({
        key: activeList?.url ? new URL(activeList.url).pathname : "",
        lastNum: activeList?.cursor ?? -1,
        cached: cache.size,
        hosts: [...pools.values()].flatMap((entry) => entry.pool.status())
      }),
      getStats,
      getEvents: () => events.map((event) => ({ ...event })),
      version: "2026.12.9.1"
    })
  });
  publish();
})(globalThis);
(function installBridge() {
  "use strict";
  const CHANNEL = "__BILI_RANGE_ACCELERATOR_V1__";
  const THREAD_OPTIONS = Object.freeze([4, 8, 16, 32, 64, 128]);
  const DEFAULTS = { enabled: true, liveEnabled: false, episodeEnabled: true, blockInternational: false, bufferAheadSeconds: 45, secondaryBuffer: false, audioAcceleration: true, smoothQualitySwitch: true, autoQualityMax: 0, theme: "auto", concurrency: 8, autoConcurrency: true, takeover: "full", mode: "mainland", customHosts: [], floatingButton: true, floatingButtonLeft: null, floatingButtonTop: null, guideDone: false };
  const RETIRED_KEYS = ["statusNotice", "compatibilityMode", "volume", "danmaku", "danmakuFontSize", "subtitleLanguage", "subtitleLastLanguage", "btrOnboardingRevision", "errorNotices", "debugCategories", "debugNotices"];
  let latestSettings = { ...DEFAULTS };
  let loaded = false;
  function normalizeStoredSettings(input) {
    const threads = Math.trunc(Number(input?.concurrency));
    return {
      enabled: input?.enabled !== false,
      liveEnabled: input?.liveEnabled === true,
      episodeEnabled: input?.episodeEnabled !== false,
      blockInternational: input?.blockInternational === true,
      bufferAheadSeconds: [30, 45, 90, 180].includes(Number(input?.bufferAheadSeconds)) ? Number(input.bufferAheadSeconds) : 45,
      secondaryBuffer: input?.secondaryBuffer === true,
      audioAcceleration: input?.audioAcceleration !== false,
      smoothQualitySwitch: input?.smoothQualitySwitch !== false,
      autoQualityMax: [32, 64, 80, 116, 120].includes(Number(input?.autoQualityMax)) ? Number(input.autoQualityMax) : 0,
      theme: ["light", "dark"].includes(input?.theme) ? input.theme : "auto",
      concurrency: THREAD_OPTIONS.includes(threads) ? threads : 8,
      autoConcurrency: input?.autoConcurrency !== false,
      takeover: input?.takeover === "compat" ? "compat" : "full",
      mode: ["overseas", "custom"].includes(input?.mode) ? input.mode : "mainland",
      customHosts: (Array.isArray(input?.customHosts) ? input.customHosts : [])
        .map((host) => String(host).trim().toLowerCase())
        .filter((host, index, all) => /^[a-z\d](?:[a-z\d.-]{0,251}[a-z\d])?$/.test(host) && all.indexOf(host) === index)
        .slice(0, 32),
      floatingButton: input?.floatingButton !== false,
      floatingButtonLeft: input?.floatingButtonLeft != null && Number(input.floatingButtonLeft) >= 0 && Number(input.floatingButtonLeft) <= 1 ? Number(input.floatingButtonLeft) : null,
      floatingButtonTop: input?.floatingButtonTop != null && Number(input.floatingButtonTop) >= 0 && Number(input.floatingButtonTop) <= 1 ? Number(input.floatingButtonTop) : null,
      guideDone: input?.guideDone === true
    };
  }
  function postSettings() {
    window.postMessage({ channel: CHANNEL, type: "settings", payload: latestSettings }, "*");
  }
  const site = globalThis.__BTR_BILIBILI_SITE__;
  let keepingDomestic = false;
  function applySiteChoice() {
    if (!site || window.top !== window) return;
    if (!latestSettings.enabled || !latestSettings.blockInternational) {
      if (keepingDomestic) site.stopKeepingDomestic();
      keepingDomestic = false;
      return;
    }
    keepingDomestic = true;
    site.keepDomestic();
    const target = site.domesticAddress(location.href);
    if (!target) return;
    if (site.mayRedirect()) location.replace(target);
    else {
      document.documentElement.dataset.btrSiteGaveUp = "true";
      console.warn("BTR: Bilibili keeps sending this tab back to the international site (the account may only be allowed to use it), so this tab stops redirecting for now.");
    }
  }
  function blockingInternational() {
    if (loaded) return latestSettings.enabled !== false && latestSettings.blockInternational === true;
    try {
      const copy = JSON.parse(localStorage.getItem("BTR_Userscript.sync") || "{}");
      return copy?.enabled !== false && copy?.blockInternational === true;
    } catch (_error) { return false; }
  }
  if (site?.isSiteRedirect && window.top === window && typeof globalThis.navigation?.addEventListener === "function") {
    let blocked = 0;
    globalThis.navigation.addEventListener("navigate", (event) => {
      if (!event.cancelable || event.navigationType === "traverse" || event.hashChange || event.downloadRequest) return;
      if (!blockingInternational() || !site.isSiteRedirect(event.destination?.url, location.href)) return;
      event.preventDefault();
      site.keepDomestic();
      blocked += 1;
      document.documentElement.dataset.btrSiteRedirectsBlocked = String(blocked);
    });
    if (document.documentElement) document.documentElement.dataset.btrSiteGuard = "on";
  }
  chrome.storage.sync.get(null, (stored) => {
    latestSettings = normalizeStoredSettings({ ...DEFAULTS, ...stored });
    const retired = RETIRED_KEYS.filter((key) => Object.prototype.hasOwnProperty.call(stored, key));
    if (retired.length) chrome.storage.sync.remove(retired);
    const changed = Object.keys(DEFAULTS).filter((key) => JSON.stringify(stored[key]) !== JSON.stringify(latestSettings[key]));
    if (changed.length) chrome.storage.sync.set(Object.fromEntries(changed.map((key) => [key, latestSettings[key]])));
    loaded = true;
    postSettings();
    applySiteChoice();
  });
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "sync") return;
    for (const key of Object.keys(DEFAULTS)) {
      if (changes[key]) latestSettings[key] = changes[key].newValue;
    }
    latestSettings = normalizeStoredSettings(latestSettings);
    loaded = true;
    postSettings();
    applySiteChoice();
  });
  window.addEventListener("message", (event) => {
    if (event.source !== window || event.data?.channel !== CHANNEL) return;
    if (event.data.type === "get-settings") {
      if (loaded) postSettings();
      return;
    }
    if (event.data.type === "settings-update") {
      const input = event.data.payload;
      if (!input || typeof input !== "object") return;
      const keys = Object.keys(DEFAULTS).filter((key) => Object.prototype.hasOwnProperty.call(input, key));
      if (!keys.length) return;
      const next = normalizeStoredSettings({ ...latestSettings, ...Object.fromEntries(keys.map((key) => [key, input[key]])) });
      chrome.storage.sync.set(Object.fromEntries(keys.map((key) => [key, next[key]])));
      return;
    }
    if (event.data.type === "settings-reset") chrome.storage.sync.set(DEFAULTS);
  });
})();
}
const LOADED = "data-btr-userscript";
const CHANNEL = "stable" === "canary" ? "canary" : "stable";
const ALSO_RUNNING = "data-btr-also-running";
const MANAGER_MARK = "data-btr-userscript-manager";
function describeManager() {
  try {
    const info = typeof GM_info === "object" && GM_info ? GM_info : null;
    return info ? [info.scriptHandler, info.version, info.injectInto].filter(Boolean).map(String).join(" ").slice(0, 80) : "";
  } catch (_error) { return ""; }
}
const STORAGE_MARK = "data-btr-userscript-storage";
const manager = typeof GM !== "undefined" && typeof GM?.getValue === "function" && typeof GM?.setValue === "function" ? GM : null;
const managerReportsChanges = typeof GM_addValueChangeListener === "function";
function answerPage(type, message) {
  document.dispatchEvent(new CustomEvent(type, { detail: JSON.stringify(message) }));
}
function serveStorage() {
  const read = async (area) => {
    const stored = await manager.getValue(area);
    return typeof stored === "string" ? stored : "{}";
  };
  // Settings made while Thread Ripper was a script of its own: it kept a copy of them on the site
  const carryOver = async () => {
    if (location.hostname !== "www.bilibili.com" || await manager.getValue("carriedOver")) return;
    for (const area of ["sync", "local"]) {
      const copy = localStorage.getItem("BTR_Userscript." + area);
      if (copy) await manager.setValue(area, copy);
    }
    await manager.setValue("carriedOver", true);
  };
  let queue = carryOver().catch((error) => console.warn("BTR: old settings", error));
  document.addEventListener("btr-userscript-storage-request", (event) => {
    let request = null;
    try { request = JSON.parse(event.detail); } catch (_error) { return; }
    if (!request || !["sync", "local"].includes(request.area)) return;
    queue = queue.then(async () => {
      let value = {};
      try { value = JSON.parse(await read(request.area)) || {}; } catch (_error) {}
      if (request.op === "set") Object.assign(value, request.items);
      else if (request.op === "remove") for (const key of [].concat(request.keys)) delete value[key];
      if (request.op === "set" || request.op === "remove") await manager.setValue(request.area, JSON.stringify(value));
      answerPage("btr-userscript-storage-reply", { id: request.id, value });
    }).catch((error) => answerPage("btr-userscript-storage-reply", { id: request.id, error: String(error?.message || error) }));
  });
  if (managerReportsChanges) {
    for (const area of ["sync", "local"]) {
      GM_addValueChangeListener(area, (_name, _oldValue, value, remote) => {
        if (remote) answerPage("btr-userscript-storage-change", { area, value: typeof value === "string" ? value : "{}" });
      });
    }
  }
}
function injected() {
  return document.documentElement?.hasAttribute(LOADED) === true;
}
function inject() {
  const source = `(${pageCode})();`;
  if (typeof GM_addElement === "function") {
    try { GM_addElement(document.documentElement, "script", { textContent: source })?.remove?.(); }
    catch (_error) {}
  }
  if (injected()) return;
  const script = document.createElement("script");
  script.textContent = source;
  document.documentElement.append(script);
  script.remove();
  if (!injected() && typeof GM_info === "object" && GM_info?.injectInto === "page") pageCode();
  if (!injected()) console.error("BTR: could not start Thread Ripper in the page");
}
function start() {
  if (injected()) {
    document.documentElement.setAttribute(ALSO_RUNNING, CHANNEL);
    return;
  }
  if (manager) serveStorage();
  if (manager) document.documentElement.setAttribute(STORAGE_MARK, managerReportsChanges ? "manager live" : "manager");
  const described = describeManager();
  if (described) document.documentElement.setAttribute(MANAGER_MARK, described);
  inject();
}
if (document.documentElement) start();
else {
  const observer = new MutationObserver(() => {
    if (!document.documentElement) return;
    observer.disconnect();
    start();
  });
  observer.observe(document, { childList: true });
}
let topLevelFrame = true;
try { topLevelFrame = window.self === window.top; } catch (_error) {}
if (typeof GM_registerMenuCommand === "function" && topLevelFrame) {
  GM_registerMenuCommand(CHANNEL === "canary" ? "Thread Ripper Canary settings" : "Thread Ripper settings", () => document.dispatchEvent(new CustomEvent("btr-userscript-open-settings")));
}
})();
})();
