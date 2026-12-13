// ==UserScript==
// @name         GiriGiri (Faster Video Loading)
// @namespace    linze.userscripts
// @version      1.2
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-fast-video.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-fast-video.user.js
// @description  Makes videos on ani.girigirilove.com buffer much faster, the same idea as Bilibili Thread Ripper: the player normally downloads one small piece of the video at a time, so this downloads up to 3 minutes ahead with up to 32 downloads at once (splitting big pieces into 1 MB parts) and hands them to the player from memory.
// @match        *://ani.girigirilove.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/* 1.1 changes:
   - Up to 32 downloads at once (was 6).
   - Fetches 3 minutes of video ahead of the player (was 8 pieces, at most
     1 minute). That uses roughly 50-100 MB of memory while watching.
   - The next minute is fetched first and the rest after, so the extra
     downloads don't slow down the start of a video.

   How it works
   The site's player (hls.js) asks for the video one segment (a 1-10 second
   .ts file) at a time and waits for each before asking for the next, so most
   of the time is spent waiting on the server, not downloading. When the player
   asks for a segment, this script also starts downloading the next 3 minutes in
   parallel. When the player gets to them they are already in memory.
   Only segments listed in a playlist the player loaded are touched, and if a
   download fails the player just loads that segment itself as usual. */

(function () {
  'use strict';

  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const VIDEO_HOST = /(^|\.)girigirilove\.com$/i;
  const AHEAD_SEGMENTS = 200;   // most segments to fetch ahead of the player
  const MAX_PLAYLISTS = 4;      // episodes remembered at once

  // ---------------------------------------------------------------
  // 0. Settings (changed from the panel, saved in the site's storage)
  // ---------------------------------------------------------------
  const KEY = 'ggFastVideo.settings';
  const DEFAULTS = Object.freeze({
    enabled: true,          // speed-up on
    connections: 32,        // downloads running at the same time
    aheadSeconds: 180,      // how much video to fetch ahead of the player
    firstSeconds: 60,       // fetch this much first, then the rest (faster start)
    partBytes: 1048576,     // split segments bigger than this into parallel parts
    button: true,           // show the round button
    debug: false,           // log what is downloaded to the console
    buttonX: null,          // round button position, 0..1 of the window (null = corner)
    buttonY: null
  });
  const STOPS = Object.freeze({
    connections: [4, 8, 16, 32, 64],
    aheadSeconds: [30, 60, 120, 180, 300],
    firstSeconds: [15, 30, 60, 90],
    partBytes: [524288, 1048576, 2097152, 4194304]
  });

  function nearest(stops, value, fallback) {
    const n = Number(value);
    if (value === null || value === '' || typeof value === 'boolean' || !isFinite(n)) return fallback;
    let best = stops[0];
    for (const s of stops) if (Math.abs(s - n) < Math.abs(best - n)) best = s;
    return best;
  }

  function normalize(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = {};
    for (const k of ['enabled', 'button', 'debug']) {
      out[k] = typeof src[k] === 'boolean' ? src[k] : DEFAULTS[k];
    }
    for (const k of Object.keys(STOPS)) out[k] = nearest(STOPS[k], src[k], DEFAULTS[k]);
    out.firstSeconds = Math.min(out.firstSeconds, out.aheadSeconds);
    for (const k of ['buttonX', 'buttonY']) {
      const n = src[k];
      out[k] = typeof n === 'number' && n >= 0 && n <= 1 ? n : null;
    }
    return out;
  }

  function readStored(text) {
    try { return normalize(JSON.parse(text)); } catch (e) { return normalize(null); }
  }

  let settings = (() => {
    try { return readStored(W.localStorage.getItem(KEY)); } catch (e) { return normalize(null); }
  })();
  const listeners = new Set();
  const notify = () => { for (const fn of listeners) { try { fn(settings); } catch (e) { console.error('[FastVideo]', e); } } };

  function update(patch) {
    settings = normalize({ ...settings, ...patch });
    try { W.localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* storage blocked: keep in memory */ }
    notify();
    return settings;
  }

  function reset() {
    return update({ ...DEFAULTS, buttonX: settings.buttonX, buttonY: settings.buttonY });
  }

  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  // Settings changed in another tab
  W.addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    settings = readStored(e.newValue);
    notify();
  });

  const log = (...a) => settings.debug && console.log('%c[FastVideo]', 'color:#ef4470', ...a);
  const stats = { served: 0, fallback: 0, prefetched: 0, bytes: 0 };
  const api = W.__ggFastVideo = {
    DEFAULTS, STOPS, normalize, update, reset, onChange, stats,
    get settings() { return settings; }
  };

  // Keep the browser's own fetch: other scripts may wrap window.fetch later.
  const nativeFetch = W.fetch.bind(W);

  const sameHost = (url) => {
    try { return VIDEO_HOST.test(new URL(url).hostname); } catch (e) { return false; }
  };

  // ---------------------------------------------------------------
  // 1. Remember the segment list of every playlist the player loads
  // ---------------------------------------------------------------
  const playlists = [];          // newest last
  const segInfo = new Map();     // segment url -> { list, i }

  function addPlaylist(url, text) {
    if (!text || text.indexOf('#EXTINF') < 0) return;      // master playlist: nothing to do
    if (/#EXT-X-BYTERANGE/i.test(text)) return;            // pieces of one file: leave alone
    const segs = [];
    let dur = 0;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith('#EXTINF:')) dur = parseFloat(line.slice(8)) || 0;
      else if (line[0] !== '#') {
        let u;
        try { u = new URL(line, url).href; } catch (e) { continue; }
        segs.push({ url: u, dur, ok: sameHost(u) });
        dur = 0;
      }
    }
    if (!segs.length) return;

    const old = playlists.findIndex((p) => p.url === url);
    if (old >= 0) forgetPlaylist(playlists.splice(old, 1)[0]);
    const list = { url, segs, used: Date.now() };
    playlists.push(list);
    segs.forEach((s, i) => { if (s.ok) segInfo.set(s.url, { list, i }); });
    while (playlists.length > MAX_PLAYLISTS) forgetPlaylist(playlists.shift());
    log('playlist', url, segs.length, 'segments');
  }

  function forgetPlaylist(list) {
    for (const s of list.segs) {
      if (segInfo.get(s.url)?.list === list) segInfo.delete(s.url);
      drop(s.url);
    }
  }

  // ---------------------------------------------------------------
  // 2. Downloads: a small queue so we never open too many connections
  // ---------------------------------------------------------------
  let active = 0;
  const waiting = [];
  // Wait for a free connection. A download cancelled while waiting leaves the line.
  const acquire = (urgent, signal) => new Promise((go, fail) => {
    if (active < settings.connections) { active++; go(); return; }
    const w = {};
    const onAbort = () => {
      const k = waiting.indexOf(w);
      if (k >= 0) waiting.splice(k, 1);
      fail(new DOMException('Aborted', 'AbortError'));
    };
    w.start = () => { signal.removeEventListener('abort', onAbort); active++; go(); };
    signal.addEventListener('abort', onAbort, { once: true });
    if (urgent) waiting.unshift(w); else waiting.push(w);
  });
  // Start waiting downloads while there are free connections (the limit can change any time).
  const pump = () => { while (waiting.length && active < settings.connections) waiting.shift().start(); };
  const release = () => { active = Math.max(0, active - 1); pump(); };

  // Download speed: bytes received in the last 2 seconds.
  const SPEED_WINDOW = 2000;
  const received = [];   // [time, bytes]
  function countBytes(n) {
    const now = Date.now();
    received.push([now, n]);
    while (received.length && received[0][0] < now - SPEED_WINDOW) received.shift();
  }
  function bytesPerSecond() {
    const since = Date.now() - SPEED_WINDOW;
    let sum = 0;
    for (const [t, n] of received) if (t >= since) sum += n;
    return sum / (SPEED_WINDOW / 1000);
  }

  // Download bytes start..end (inclusive) of url. Resolves as soon as the
  // server answers, with { res, body } where body resolves to the bytes.
  async function request(url, start, end, signal, urgent) {
    await acquire(urgent, signal);
    try {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const res = await nativeFetch(url, {
        headers: { Range: `bytes=${start}-${end}` },
        signal, credentials: 'same-origin'
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const body = res.arrayBuffer().finally(release);
      body.then((b) => countBytes(b.byteLength), () => {});
      return { res, body };
    } catch (e) {
      release();
      throw e;
    }
  }

  const parseRange = (res) => {
    const m = /bytes\s+(\d+)-(\d+)\/(\d+)/i.exec(res.headers.get('Content-Range') || '');
    return m ? { start: +m[1], end: +m[2], total: +m[3] } : null;
  };

  // Download one whole segment, in parallel 1 MB parts if it is big.
  async function download(entry, url, urgent) {
    const signal = entry.ctrl.signal;
    const CHUNK = settings.partBytes;
    const first = await request(url, 0, CHUNK - 1, signal, urgent);
    entry.answered();
    if (first.res.status === 200) return first.body;   // server sent the whole file

    const r0 = parseRange(first.res);
    if (!r0 || r0.start !== 0) throw new Error('unexpected range answer');
    const total = r0.total;
    const parts = [{ start: 0, end: r0.end, body: first.body }];
    for (let s = r0.end + 1; s < total; s += CHUNK) {
      const e = Math.min(s + CHUNK, total) - 1;
      parts.push({ start: s, end: e, body: request(url, s, e, signal, urgent).then((r) => {
        const got = parseRange(r.res);
        if (r.res.status !== 206 || !got || got.start !== s || got.end !== e) {
          throw new Error('part came back at the wrong position');
        }
        return r.body;
      }) });
    }
    const bufs = await Promise.all(parts.map((p) => p.body));
    if (bufs.length === 1) return bufs[0];

    // check every part is the size we asked for, then join them in order
    const out = new Uint8Array(total);
    bufs.forEach((b, k) => {
      const p = parts[k];
      if (b.byteLength !== p.end - p.start + 1) throw new Error('part has the wrong length');
      out.set(new Uint8Array(b), p.start);
    });
    return out.buffer;
  }

  // ---------------------------------------------------------------
  // 3. Segment cache (only the segments just ahead of the player)
  // ---------------------------------------------------------------
  const cache = new Map();   // url -> entry

  function getSegment(url, urgent) {
    let entry = cache.get(url);
    if (entry) return entry;
    entry = { ctrl: new AbortController(), list: segInfo.get(url)?.list };
    entry.headers = new Promise((r) => { entry.answered = r; });
    entry.promise = download(entry, url, urgent).then((buf) => {
      stats.bytes += buf.byteLength;
      entry.done = true;
      if (lastUrl && settings.enabled) setTimeout(() => prefetchAfter(lastUrl), 0);   // maybe start the next batch
      log('downloaded', url.split('/').slice(-2).join('/'), (buf.byteLength / 1024 | 0) + ' KB');
      return buf;
    });
    entry.promise.catch((e) => {
      entry.answered();
      if (cache.get(url) === entry) cache.delete(url);
      if (e && e.name !== 'AbortError') log('download failed', url, e.message);
    });
    cache.set(url, entry);
    return entry;
  }

  function drop(url) {
    const entry = cache.get(url);
    if (!entry) return;
    cache.delete(url);
    entry.ctrl.abort();
  }

  // Start downloading the segments after `url`, and let go of ones that
  // are no longer ahead of the player (after a seek, or another episode).
  // The first minute ahead is fetched first; the rest of the 3 minutes only
  // starts once that is all in, so far-ahead pieces never slow down the start.
  let lastUrl = null;
  function prefetchAfter(url) {
    const info = segInfo.get(url);
    if (!info || !settings.enabled) return;
    lastUrl = url;
    const { list, i } = info;
    list.used = Date.now();
    const keep = new Set([url]);
    let secs = 0;
    let firstPartDone = true;
    for (let j = i + 1; j < list.segs.length && j <= i + AHEAD_SEGMENTS && secs < settings.aheadSeconds; j++) {
      const s = list.segs[j];
      if (!s.ok) break;
      const far = secs >= settings.firstSeconds;
      secs += s.dur;
      keep.add(s.url);
      const entry = cache.get(s.url);
      if (!far && !(entry && entry.done)) firstPartDone = false;
      if (!entry && (!far || firstPartDone)) { getSegment(s.url, false); stats.prefetched++; }
    }
    for (const [u, entry] of cache) {
      const stale = entry.list && entry.list !== list && Date.now() - entry.list.used > 30000;
      if ((entry.list === list && !keep.has(u)) || stale || !entry.list) drop(u);
    }
  }

  // ---------------------------------------------------------------
  // 4. Hand cached segments to the player's XMLHttpRequest
  // ---------------------------------------------------------------
  const XHR = W.XMLHttpRequest.prototype;
  const realOpen = XHR.open;
  const realSend = XHR.send;
  const realSetHeader = XHR.setRequestHeader;

  XHR.open = function (method, url) {
    this.__ggUrl = null;
    this.__ggRange = false;
    try {
      const u = new URL(String(url), W.location.href).href;
      if (String(method).toUpperCase() === 'GET' && sameHost(u)) {
        this.__ggUrl = u;
        if (/\.m3u8(\?|$)/i.test(u)) {
          this.addEventListener('load', () => {
            try {
              if (this.status >= 200 && this.status < 300 &&
                  (this.responseType === '' || this.responseType === 'text')) {
                addPlaylist(this.responseURL || u, this.responseText);
              }
            } catch (e) { /* ignore */ }
          });
        }
      }
    } catch (e) { /* ignore */ }
    return realOpen.apply(this, arguments);
  };

  XHR.setRequestHeader = function (name) {
    if (String(name).toLowerCase() === 'range') this.__ggRange = true;
    return realSetHeader.apply(this, arguments);
  };

  XHR.send = function () {
    const url = this.__ggUrl;
    if (!url || !settings.enabled || this.__ggRange || this.responseType !== 'arraybuffer' || !segInfo.has(url)) {
      return realSend.apply(this, arguments);
    }

    const xhr = this;
    const args = arguments;
    const entry = getSegment(url, true);
    entry.served = true;   // the player is waiting on it: never cancel it from the settings
    prefetchAfter(url);

    // From here the player reads these values from us instead of the browser.
    const st = { readyState: 1, status: 0, statusText: '', response: null };
    const fake = {
      readyState: () => st.readyState,
      status: () => st.status,
      statusText: () => st.statusText,
      response: () => st.response,
      responseURL: () => url,
      getResponseHeader: () => (name) => {
        if (st.readyState < 2) return null;
        const n = String(name).toLowerCase();
        if (n === 'content-type') return 'video/mp2t';
        if (n === 'content-length' && st.response) return String(st.response.byteLength);
        return null;
      },
      getAllResponseHeaders: () => () => st.readyState < 2 ? '' :
        'content-type: video/mp2t\r\n' +
        (st.response ? 'content-length: ' + st.response.byteLength + '\r\n' : '')
    };
    for (const k in fake) Object.defineProperty(xhr, k, { configurable: true, get: fake[k] });

    let gaveUp = false;
    const unfake = () => { for (const k in fake) delete xhr[k]; delete xhr.abort; };
    xhr.abort = function () { gaveUp = true; unfake(); };   // the player cancelled this load

    const fire = (type, n) => xhr.dispatchEvent(type === 'readystatechange'
      ? new Event(type)
      : new ProgressEvent(type, { lengthComputable: n != null, loaded: n || 0, total: n || 0 }));

    entry.headers.then(() => {
      if (gaveUp || st.readyState >= 2 || !cache.has(url)) return;
      st.readyState = 2; st.status = 200; st.statusText = 'OK';
      fire('readystatechange');
    });

    entry.promise.then((buf) => {
      if (gaveUp) return;
      if (cache.get(url) === entry) cache.delete(url);   // the player has it now
      const n = buf.byteLength;
      st.status = 200; st.statusText = 'OK';
      if (st.readyState < 2) { st.readyState = 2; fire('readystatechange'); }
      st.readyState = 3; fire('readystatechange');
      fire('progress', n);
      st.response = buf; st.readyState = 4;
      fire('readystatechange');
      fire('load', n);
      fire('loadend', n);
      stats.served++;
    }, () => {
      if (gaveUp) return;
      // Our download failed: let the player load this segment normally.
      unfake();
      stats.fallback++;
      try { realSend.apply(xhr, args); } catch (e) { log('fallback failed', e); }
    });
  };

  // ---------------------------------------------------------------
  // 5. Follow setting changes, and report what is happening
  // ---------------------------------------------------------------
  let wasEnabled = settings.enabled;
  onChange((s) => {
    if (wasEnabled && !s.enabled) {
      // Off: stop every download the player isn't already waiting on.
      for (const [u, entry] of cache) if (!entry.served) drop(u);
      lastUrl = null;
    }
    wasEnabled = s.enabled;
    pump();
  });

  // Seconds of video ready ahead of the playhead: the player's own buffer,
  // plus finished downloads that follow the last piece the player asked for.
  function readyAhead() {
    let secs = 0;
    try {
      const v = W.document.querySelector('video');
      if (v && v.buffered) {
        const t = v.currentTime;
        for (let k = 0; k < v.buffered.length; k++) {
          if (v.buffered.start(k) <= t + 0.5 && v.buffered.end(k) > t) secs = v.buffered.end(k) - t;
        }
      }
    } catch (e) { /* no buffer info */ }
    const info = lastUrl && segInfo.get(lastUrl);
    if (info) {
      for (let j = info.i + 1; j < info.list.segs.length; j++) {
        const e = cache.get(info.list.segs[j].url);
        if (!e || !e.done) break;
        secs += info.list.segs[j].dur;
      }
    }
    return secs;
  }

  Object.assign(api, {
    status: () => ({ active, queued: waiting.length, bytesPerSecond: bytesPerSecond(), readyAhead: readyAhead() }),
    _addPlaylist: addPlaylist,
    _prefetchAfter: prefetchAfter
  });

  log('loaded');
})();
