// ==UserScript==
// @name         GiriGiri (Faster Video Loading)
// @namespace    linze.userscripts
// @version      1.5
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-fast-video.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-fast-video.user.js
// @description  Makes videos on ani.girigirilove.com buffer much faster, the same idea as Bilibili Thread Ripper: the player normally downloads one small piece of the video at a time, so this downloads up to 3 minutes ahead with up to 32 downloads at once (splitting big pieces into 1 MB parts) and hands them to the player from memory. A round button on episode pages opens a panel to change all of this live.
// @match        *://ani.girigirilove.com/*
// @run-at       document-start
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @inject-into  page
// ==/UserScript==

/* 1.5 changes:
   - No more freezing on slow or medium connections. All the extra downloads used to
     share the connection with the piece the player was waiting for, so the video
     stopped while pieces it didn't need yet were coming in. The script now starts
     with one download, runs more at once only while that makes things faster or
     enough video is already buffered, and always finishes the nearest piece first.
   - A download that goes silent (Wi-Fi dropping for a moment) is given up, and a
     piece the player asks for again gets a new download. Before, the player was
     handed the same dead download every time and the video never came back.

   1.4 changes:
   - If the video server starts refusing downloads (too many at once, or it is
     having trouble), the script backs off: it pauses its extra downloads for a few
     seconds (longer each time it happens again) and runs fewer at once, then
     builds back up as downloads succeed. The player loads normally meanwhile.
   - The panel shows how many pieces came from memory and how many the player
     loaded itself, says when the server asked it to slow down, and says when this
     video isn't one it can speed up (so it isn't silently doing nothing).

   1.3 changes:
   - A round pink button on episode pages opens a settings panel: turn the
     speed-up on or off, change downloads at once, buffer ahead, fast start and
     part size, see live speed and how much is ready ahead, and hide the button
     (the panel then opens from the Violentmonkey menu). Light and dark follow
     the site's own Appearance setting. Settings apply straight away and are
     shared by every tab.

   1.1 changes:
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
  const stats = { served: 0, fallback: 0, prefetched: 0, bytes: 0, backoffs: 0 };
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
  // Back-off: when downloads keep failing (the server refuses: 429, 403, 5xx, or
  // the connection drops), pause the extra downloads and run fewer at once.
  const health = { fails: [], until: 0, pause: 0, scale: 1, ok: 0 };
  const cooling = () => Date.now() < health.until;
  const limit = () => Math.max(1, Math.min(paced(), Math.round(settings.connections * health.scale)));
  function noteFailure(e) {
    if (!e || e.name === 'AbortError') return;
    const now = Date.now();
    health.ok = 0;
    health.fails = health.fails.filter((t) => t > now - 10000);
    health.fails.push(now);
    if (health.fails.length < 3 || cooling()) return;
    health.fails = [];
    health.pause = Math.min(60000, health.pause ? health.pause * 2 : 5000);
    health.until = now + health.pause;
    health.scale = Math.max(1 / 16, health.scale / 2);
    stats.backoffs++;
    log('server is refusing downloads: pausing', health.pause / 1000, 's, then', limit(), 'at once');
    setTimeout(() => { if (lastUrl && settings.enabled) prefetchAfter(lastUrl); }, health.pause + 50);
  }
  function noteSuccess() {
    if (++health.ok < 8) return;
    health.ok = 0;
    if (health.scale < 1) health.scale = Math.min(1, health.scale * 2);
    else health.pause = 0;   // fully recovered: a new back-off starts short again
  }

  // Pace: how many downloads this connection can take. More at once only helps while
  // the server limits each one; when the connection itself is full, they just slow
  // down the piece the player needs next. So: double the number while that makes things
  // faster, and go higher when enough video is ready that nothing can run dry.
  const pace = { level: 1, speed: 0, before: 0, trying: false, tried: 0, since: 0, bytes: 0, ended: 0 };
  function paced() {
    if (!pace.speed) return 1;                      // nothing measured yet
    // How many can finish before half of the video that is ready has played
    const info = lastUrl && segInfo.get(lastUrl);
    const size = Math.min(settings.partBytes, (info && info.list.average) || settings.partBytes);
    return Math.max(pace.level, Math.floor(readyAhead() / 2 * pace.speed / size));
  }
  // A download ended: once enough came in to judge, see if the last step was faster.
  function measure() {
    pace.ended++;
    const now = Date.now(), ms = now - pace.since;
    if (pace.speed && (ms < 1000 || pace.ended < pace.level)) return;
    const speed = pace.bytes / Math.max(ms, 1) * 1000;
    const busy = waiting.length > 0;                // all of `level` was in use
    if (speed) pace.speed = speed;
    if (busy && speed > pace.before * 1.5) {
      pace.before = speed;
      pace.trying = pace.level < settings.connections;
      if (pace.trying) pace.level *= 2;
    } else if (busy && pace.trying) {
      pace.trying = false;
      pace.tried = now;
      pace.level = Math.max(1, pace.level / 2);
    } else if (busy && now - pace.tried > 15000 && pace.level < settings.connections) {
      pace.before = speed;                          // the connection may have changed: try again
      pace.trying = true;
      pace.level *= 2;
    }
    pace.since = now;
    pace.bytes = pace.ended = 0;
  }

  let active = 0;
  const waiting = [];   // { entry, start }
  // Wait for a free connection. A download cancelled while waiting leaves the line.
  const acquire = (entry) => new Promise((go, fail) => {
    const signal = entry.ctrl.signal;
    const w = { entry };
    const onAbort = () => {
      const k = waiting.indexOf(w);
      if (k >= 0) waiting.splice(k, 1);
      fail(new DOMException('Aborted', 'AbortError'));
    };
    w.start = () => {
      signal.removeEventListener('abort', onAbort);
      if (!active++) { pace.since = Date.now(); pace.bytes = pace.ended = 0; }   // don't measure idle time
      go();
    };
    signal.addEventListener('abort', onAbort, { once: true });
    waiting.push(w);
    pump();
  });
  // Start waiting downloads while there are free connections (the limit can change any
  // time): the nearest piece first, and one the player is waiting on without delay.
  const place = (w) => w.entry.served ? -1 : w.entry.i;
  function pump() {
    while (waiting.length) {
      const next = waiting.reduce((a, b) => place(b) < place(a) ? b : a);
      if (!next.entry.served && active >= limit()) return;
      waiting.splice(waiting.indexOf(next), 1);
      next.start();
    }
  }
  const release = () => { active = Math.max(0, active - 1); measure(); pump(); };

  // Download speed: bytes received in the last 2 seconds.
  const SPEED_WINDOW = 2000;
  const received = [];   // [time, bytes]
  let lastByte = 0;
  function countBytes(n) {
    const now = Date.now();
    if (lastByte && now - lastByte > 2000) pace.since = Math.max(pace.since, now);   // a pause says nothing about speed
    lastByte = now;
    pace.bytes += n;
    received.push([now, n]);
    while (received.length && received[0][0] < now - SPEED_WINDOW) received.shift();
  }
  function bytesPerSecond() {
    const since = Date.now() - SPEED_WINDOW;
    let sum = 0;
    for (const [t, n] of received) if (t >= since) sum += n;
    return sum / (SPEED_WINDOW / 1000);
  }

  async function readBody(res, onData) {
    if (!res.body || !res.body.getReader) {
      const buf = await res.arrayBuffer();
      onData(buf.byteLength);
      return buf;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      onData(value.length);
    }
    const out = new Uint8Array(size);
    size = 0;
    for (const c of chunks) { out.set(c, size); size += c.length; }
    return out.buffer;
  }

  // Download bytes start..end (inclusive) of url. Resolves as soon as the
  // server answers, with { res, body } where body resolves to the bytes.
  // Give up on a download when nothing comes in for this long: after its data started,
  // before the server answered while nothing else comes in either, and before the server
  // answered while other downloads do get data (it may just be sending those first).
  const SILENT = { started: 8000, all: 15000, queued: 60000 };
  async function request(url, start, end, entry) {
    const signal = entry.ctrl.signal;
    await acquire(entry);
    const stop = new AbortController();
    const onAbort = () => stop.abort();
    signal.addEventListener('abort', onAbort);
    entry.sent = entry.sent || Date.now();
    let last = Date.now(), started = false, silent = false;
    const watch = setInterval(() => {
      const now = Date.now();
      if (started ? now - last < SILENT.started
        : now - Math.max(last, lastByte) < SILENT.all && now - last < SILENT.queued) return;
      silent = true;
      stop.abort();
    }, 1000);
    const finish = () => { clearInterval(watch); signal.removeEventListener('abort', onAbort); release(); };
    const reason = (e) => silent ? new Error('no data coming in') : e;
    try {
      if (signal.aborted) throw new DOMException('Aborted', 'AbortError');
      const res = await nativeFetch(url, {
        headers: { Range: `bytes=${start}-${end}` },
        signal: stop.signal, credentials: 'same-origin'
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      last = Date.now();
      const body = readBody(res, (n) => { started = true; last = Date.now(); countBytes(n); })
        .catch((e) => { throw reason(e); }).finally(finish);
      body.catch(() => {});
      return { res, body };
    } catch (e) {
      finish();
      throw reason(e);
    }
  }

  const parseRange = (res) => {
    const m = /bytes\s+(\d+)-(\d+)\/(\d+)/i.exec(res.headers.get('Content-Range') || '');
    return m ? { start: +m[1], end: +m[2], total: +m[3] } : null;
  };

  // Download one whole segment, in parallel 1 MB parts if it is big.
  async function download(entry, url) {
    const CHUNK = settings.partBytes;
    const first = await request(url, 0, CHUNK - 1, entry);
    entry.replied = true;
    entry.answered();
    if (first.res.status === 200) return first.body;   // server sent the whole file

    const r0 = parseRange(first.res);
    if (!r0 || r0.start !== 0) throw new Error('unexpected range answer');
    const total = r0.total;
    const parts = [{ start: 0, end: r0.end, body: first.body }];
    for (let s = r0.end + 1; s < total; s += CHUNK) {
      const e = Math.min(s + CHUNK, total) - 1;
      parts.push({ start: s, end: e, body: request(url, s, e, entry).then((r) => {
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

  // served: the player is waiting on this one
  function getSegment(url, served) {
    let entry = cache.get(url);
    // The player needs it now and the server never answered: don't wait on it, ask again.
    if (entry && served && !entry.replied && entry.sent && Date.now() - entry.sent > SILENT.started) {
      drop(url);
      entry = null;
    }
    if (entry) {
      if (served) { entry.served = true; pump(); }
      return entry;
    }
    const info = segInfo.get(url);
    entry = { ctrl: new AbortController(), list: info?.list, i: info ? info.i : 0, served };
    entry.headers = new Promise((r) => { entry.answered = r; });
    entry.promise = download(entry, url).then((buf) => {
      stats.bytes += buf.byteLength;
      entry.done = true;
      const { list } = entry;
      if (list) list.average = list.average ? list.average * 0.8 + buf.byteLength * 0.2 : buf.byteLength;
      noteSuccess();
      if (lastUrl && settings.enabled) setTimeout(() => prefetchAfter(lastUrl), 0);   // maybe start the next batch
      log('downloaded', url.split('/').slice(-2).join('/'), (buf.byteLength / 1024 | 0) + ' KB');
      return buf;
    });
    entry.promise.catch((e) => {
      noteFailure(e);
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
      if (!entry && (!far || firstPartDone) && !cooling()) { getSegment(s.url, false); stats.prefetched++; }
    }
    for (const [u, entry] of cache) {
      const stale = entry.list && entry.list !== list && Date.now() - entry.list.used > 30000;
      if ((entry.list === list && !keep.has(u)) || stale || !entry.list) drop(u);
    }
    pump();   // more may be ready ahead now, which allows more at once
  }

  // Stop the downloads the player isn't waiting on, so they don't slow down what it
  // asks for now. Fetching ahead starts again with the next piece it asks for.
  function stopAhead() {
    lastUrl = null;
    for (const [u, entry] of cache) if (!entry.done && !entry.served) drop(u);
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
          if (!playlists.some((p) => p.url === u)) stopAhead();   // another episode is starting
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
    if (cooling() && !cache.has(url)) {
      // Backing off: the player loads this piece itself; carry on from here after the pause.
      lastUrl = url;
      stats.fallback++;
      return realSend.apply(this, arguments);
    }

    const xhr = this;
    const args = arguments;
    const entry = getSegment(url, true);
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
    // The player cancelled this load (you jumped, or it took too long). Let go of an
    // unfinished download, so asking for the piece again starts a new one.
    xhr.abort = function () {
      gaveUp = true;
      unfake();
      if (!entry.done && cache.get(url) === entry) drop(url);
    };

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

  // false when a video is playing here but none of its pieces is one we can fetch
  // (its playlist never went through us, or its pieces come from another server).
  function handledHere() {
    let v = null;
    try { v = W.document.querySelector('video'); } catch (e) { /* none */ }
    if (!v || v.readyState < 2) return true;   // nothing playing yet: don't judge
    return playlists.some((p) => p.segs.some((seg) => seg.ok));
  }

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
    status: () => ({
      active, queued: waiting.length, bytesPerSecond: bytesPerSecond(), readyAhead: readyAhead(),
      served: stats.served, fallback: stats.fallback,
      pausedFor: Math.max(0, health.until - Date.now()) / 1000, limit: limit(),
      handled: handledHere()
    }),
    _addPlaylist: addPlaylist,
    _prefetchAfter: prefetchAfter
  });

  // ---------------------------------------------------------------
  // 6. Round button and settings panel (episode pages only)
  // ---------------------------------------------------------------
  const doc = W.document;
  const HOST_ID = 'gg-fast-video';
  const FAB = 44;          // round button size
  const EDGE = 16;         // gap to the window edge
  const SLIDERS = [
    { id: 'gg-connections', key: 'connections', name: 'Downloads at once', hint: 'More is usually faster. Fewer is gentler on the site.' },
    { id: 'gg-ahead', key: 'aheadSeconds', name: 'Buffer ahead', hint: 'How much video to keep ready. 3 min uses about 50–100 MB.' },
    { id: 'gg-first', key: 'firstSeconds', name: 'Fast start', hint: 'Fetched first, so playback starts and seeks quickly.' },
    { id: 'gg-part', key: 'partBytes', name: 'Part size', hint: 'Big pieces are split into parts this size and fetched together.' }
  ];
  const SWITCHES = [
    { id: 'gg-button', key: 'button', name: 'Round button', hint: 'Turned off, open this panel from the Violentmonkey menu.' },
    { id: 'gg-debug', key: 'debug', name: 'Debug log (console)', hint: 'Lists each download in the browser console.' }
  ];
  const secondsText = (s) => s < 60 ? `${s} s` : `${s / 60} min`;
  const FORMAT = {
    connections: String,
    aheadSeconds: secondsText,
    firstSeconds: secondsText,
    partBytes: (b) => b < 1048576 ? `${b / 1024} KB` : `${b / 1048576} MB`
  };
  const speedText = (bps) => bps < 1048576 ? `${Math.round(bps / 1024)} KB/s` : `${(bps / 1048576).toFixed(1)} MB/s`;
  const clockText = (secs) => {
    const s = Math.max(0, Math.round(secs));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  const ICON_FAST = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5v11a1 1 0 0 0 1.6.8L12 13.2v4.3a1 1 0 0 0 1.6.8l7-5.5a1 1 0 0 0 0-1.6l-7-5.5a1 1 0 0 0-1.6.8v4.3L5.6 5.7A1 1 0 0 0 4 6.5z" fill="currentColor"/></svg>';

  const CSS = `
    :host { all: initial; }
    :host([data-theme="light"]) {
      --card: #fff; --bg: #f8f9fc; --raised: #f0f1f6; --border: #e6e8f0; --text: #252738;
      --muted: #6b6f83; --primary: #ef4470; --soft: #fce8ee; --track: #e6e8f0; --off: #c9ccd8;
      --shadow: 0 12px 32px rgba(37, 39, 56, .16), 0 2px 6px rgba(37, 39, 56, .08);
    }
    :host([data-theme="dark"]) {
      --card: #1e1e1e; --bg: #151515; --raised: #242424; --border: #333; --text: #ededed;
      --muted: #a3a3a3; --primary: #d9325c; --soft: #3a1f27; --track: #333; --off: #4a4a4a;
      --shadow: 0 12px 32px rgba(0, 0, 0, .55), 0 2px 6px rgba(0, 0, 0, .35);
    }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    .gg-fab, .gg-panel {
      position: fixed; z-index: 2147483000;
      font: 14px/1.45 "Noto Sans Variable", "Noto Sans", system-ui, sans-serif; color: var(--text);
    }
    .gg-fab {
      width: ${FAB}px; height: ${FAB}px; padding: 0; border: 0; border-radius: 50%;
      display: grid; place-items: center; cursor: pointer; touch-action: none;
      background: var(--primary); color: #fff; box-shadow: var(--shadow);
      opacity: .82; transition: opacity .15s, transform .15s, background .15s;
    }
    .gg-fab:hover, .gg-fab[aria-expanded="true"] { opacity: 1; }
    .gg-fab:active { transform: scale(.94); }
    .gg-fab.is-off { background: var(--off); color: var(--text); }
    .gg-fab svg { width: 22px; height: 22px; margin-left: 2px; }
    .gg-fab:focus-visible, .gg-reset:focus-visible { outline: 2px solid var(--primary); outline-offset: 3px; }

    .gg-panel {
      width: 300px; max-height: calc(100vh - 32px); overflow: auto;
      background: var(--card); border: 1px solid var(--border); border-radius: .75rem;
      box-shadow: var(--shadow); padding: 14px 16px 12px;
      animation: gg-in .14s ease-out;
    }
    @keyframes gg-in { from { opacity: 0; transform: translateY(4px); } }
    @media (prefers-reduced-motion: reduce) { .gg-panel { animation: none; } .gg-fab { transition: none; } }

    .gg-head { display: flex; align-items: center; gap: 10px; }
    .gg-logo { width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center;
      background: var(--soft); color: var(--primary); flex: none; }
    .gg-logo svg { width: 16px; height: 16px; margin-left: 1px; }
    .gg-title { flex: 1; font-size: 15px; font-weight: 700; letter-spacing: .01em; }

    .gg-status { margin: 12px 0 4px; padding: 10px 12px; border-radius: .6rem; background: var(--raised); }
    .gg-status-line { display: flex; gap: 6px; align-items: baseline; font-weight: 600; font-variant-numeric: tabular-nums; }
    .gg-speed { color: var(--primary); }
    .gg-dot, .gg-ready { color: var(--muted); }
    .gg-ready { font-size: 12.5px; font-variant-numeric: tabular-nums; }
    .gg-off-note { margin: 0; color: var(--muted); font-size: 13px; }
    .gg-warn { margin: 6px 0 0; color: var(--primary); font-size: 12.5px; line-height: 1.4; }

    .gg-group { padding: 4px 0; border-top: 1px solid var(--border); margin-top: 8px; }
    .gg-group:first-of-type { border-top: 0; }
    .gg-row { padding: 6px 0; }
    .gg-row-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .gg-row-head label { font-weight: 600; cursor: pointer; }
    .gg-row-head output { font-weight: 600; color: var(--primary); font-variant-numeric: tabular-nums; }
    .gg-hint { margin: 2px 0 0; color: var(--muted); font-size: 12px; line-height: 1.4; }
    .is-disabled .gg-tunes { opacity: .5; }

    input[type="range"] {
      -webkit-appearance: none; appearance: none; width: 100%; height: 18px; margin: 6px 0 0;
      background: transparent; cursor: pointer;
    }
    input[type="range"]::-webkit-slider-runnable-track {
      height: 4px; border-radius: 4px;
      background: linear-gradient(to right, var(--primary) var(--fill), var(--track) var(--fill));
    }
    input[type="range"]::-moz-range-track { height: 4px; border-radius: 4px; background: var(--track); }
    input[type="range"]::-moz-range-progress { height: 4px; border-radius: 4px; background: var(--primary); }
    input[type="range"]::-webkit-slider-thumb {
      -webkit-appearance: none; width: 16px; height: 16px; margin-top: -6px; border-radius: 50%;
      background: var(--card); border: 2px solid var(--primary); box-shadow: 0 1px 3px rgba(0, 0, 0, .25);
    }
    input[type="range"]::-moz-range-thumb {
      width: 12px; height: 12px; border-radius: 50%;
      background: var(--card); border: 2px solid var(--primary);
    }
    input[type="range"]:focus-visible { outline: none; }
    input[type="range"]:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 4px var(--soft); }
    input[type="range"]:focus-visible::-moz-range-thumb { box-shadow: 0 0 0 4px var(--soft); }

    .gg-switch { position: relative; display: inline-block; width: 38px; height: 22px; flex: none; }
    .gg-switch input { position: absolute; inset: 0; opacity: 0; margin: 0; cursor: pointer; }
    .gg-switch span { position: absolute; inset: 0; border-radius: 22px; background: var(--off);
      transition: background .15s; pointer-events: none; }
    .gg-switch span::after { content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px;
      border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, .25); transition: transform .15s; }
    .gg-switch input:checked + span { background: var(--primary); }
    .gg-switch input:checked + span::after { transform: translateX(16px); }
    .gg-switch input:focus-visible + span { outline: 2px solid var(--primary); outline-offset: 2px; }

    .gg-foot { display: flex; justify-content: flex-end; padding-top: 8px; border-top: 1px solid var(--border); }
    .gg-reset { border: 0; background: none; padding: 6px 8px; margin-right: -8px; border-radius: 6px;
      font: inherit; font-size: 13px; color: var(--muted); cursor: pointer; }
    .gg-reset:hover { color: var(--primary); background: var(--soft); }
  `;

  const sliderHtml = (s) => `
        <div class="gg-row">
          <div class="gg-row-head"><label for="${s.id}">${s.name}</label><output for="${s.id}"></output></div>
          <input id="${s.id}" type="range" min="0" max="${STOPS[s.key].length - 1}" step="1">
          <p class="gg-hint">${s.hint}</p>
        </div>`;
  const switchHtml = (s) => `
        <div class="gg-row">
          <div class="gg-row-head"><label for="${s.id}">${s.name}</label>
            <span class="gg-switch"><input id="${s.id}" type="checkbox"><span></span></span></div>
          <p class="gg-hint">${s.hint}</p>
        </div>`;
  const HTML = `
    <style>${CSS}</style>
    <button class="gg-fab" type="button" aria-label="Faster Video settings" aria-expanded="false">${ICON_FAST}</button>
    <section class="gg-panel" role="dialog" aria-label="Faster Video" hidden>
      <div class="gg-head">
        <span class="gg-logo">${ICON_FAST}</span>
        <span class="gg-title">Faster Video</span>
        <span class="gg-switch" title="Speed-up on or off"><input id="gg-enabled" type="checkbox" aria-label="Speed-up on"><span></span></span>
      </div>
      <div class="gg-status" role="status">
        <div class="gg-on-status">
          <div class="gg-status-line"><span class="gg-active">0 downloading</span><span class="gg-dot">·</span><span class="gg-speed">0 KB/s</span></div>
          <div class="gg-ready">0:00 ready ahead</div>
          <div class="gg-ready gg-counts">0 from memory · 0 loaded normally</div>
          <p class="gg-warn" hidden></p>
        </div>
        <p class="gg-off-note">Speed-up is off. Videos load the usual way.</p>
      </div>
      <div class="gg-group gg-tunes">${SLIDERS.map(sliderHtml).join('')}
      </div>
      <div class="gg-group">${SWITCHES.map(switchHtml).join('')}
      </div>
      <div class="gg-foot"><button class="gg-reset" type="button">Restore defaults</button></div>
    </section>`;

  let host = null;
  let ui = null;
  let statusTimer = 0;

  const onPlayPage = () => /^\/play\//.test(W.location.pathname);
  const themeNow = () => doc.documentElement.classList.contains('dark') ? 'dark' : 'light';

  // Round button position in px from the saved 0..1 fractions (default: bottom-right).
  function fabSpot() {
    const spanX = Math.max(0, W.innerWidth - FAB - 2 * EDGE);
    const spanY = Math.max(0, W.innerHeight - FAB - 2 * EDGE);
    const fx = settings.buttonX == null ? 1 : settings.buttonX;
    const fy = settings.buttonY == null ? 1 : settings.buttonY;
    return { left: Math.round(EDGE + fx * spanX), top: Math.round(EDGE + fy * spanY), spanX, spanY };
  }

  function placeFab(left, top) {
    ui.fab.style.left = `${left}px`;
    ui.fab.style.top = `${top}px`;
  }

  // Open the panel beside the round button, on whichever side has room.
  function placePanel() {
    const { left, top } = ui.fab.hidden ? { left: W.innerWidth - EDGE - FAB, top: W.innerHeight - EDGE - FAB } : fabSpot();
    const p = ui.panel.style;
    p.left = p.right = p.top = p.bottom = '';
    if (left + FAB / 2 > W.innerWidth / 2) p.right = `${Math.max(EDGE, W.innerWidth - left - FAB)}px`;
    else p.left = `${Math.max(EDGE, left)}px`;
    // Never taller than the room left on that side; the panel scrolls instead.
    if (top + FAB / 2 > W.innerHeight / 2) p.bottom = `${Math.max(EDGE, W.innerHeight - top + 8)}px`;
    else p.top = `${Math.max(EDGE, top + FAB + 8)}px`;
    p.maxHeight = `${Math.max(160, W.innerHeight - parseFloat(p.bottom || p.top) - EDGE)}px`;
  }

  function render() {
    if (!ui) return;
    const s = settings;
    ui.fab.hidden = !s.button || !onPlayPage();
    ui.fab.classList.toggle('is-off', !s.enabled);
    if (!dragging) { const spot = fabSpot(); placeFab(spot.left, spot.top); }
    ui.enabled.checked = s.enabled;
    ui.panel.classList.toggle('is-disabled', !s.enabled);
    ui.root.querySelector('.gg-on-status').hidden = !s.enabled;
    ui.root.querySelector('.gg-off-note').hidden = s.enabled;
    for (const sl of SLIDERS) {
      const input = ui.root.getElementById(sl.id);
      const stops = STOPS[sl.key];
      let idx = stops.indexOf(s[sl.key]);
      if (idx < 0) idx = stops.reduce((best, v, k) => v <= s[sl.key] ? k : best, 0);  // clamped fast start
      input.value = String(idx);
      input.style.setProperty('--fill', `${(idx / (stops.length - 1)) * 100}%`);
      ui.root.querySelector(`output[for="${sl.id}"]`).textContent = FORMAT[sl.key](s[sl.key]);
    }
    for (const sw of SWITCHES) ui.root.getElementById(sw.id).checked = s[sw.key];
    if (!ui.panel.hidden) placePanel();
  }

  function refreshStatus() {
    if (!ui || ui.panel.hidden) return;
    const st = api.status();
    ui.root.querySelector('.gg-active').textContent = `${st.active} downloading`;
    ui.root.querySelector('.gg-speed').textContent = speedText(st.bytesPerSecond);
    ui.root.querySelector('.gg-ready').textContent = `${clockText(st.readyAhead)} ready ahead`;
    ui.root.querySelector('.gg-counts').textContent = `${st.served} from memory · ${st.fallback} loaded normally`;
    const warn = ui.root.querySelector('.gg-warn');
    const text = st.pausedFor > 0
      ? `The server asked to slow down: paused for ${Math.ceil(st.pausedFor)} s, then ${st.limit} at once.`
      : !st.handled
        ? "This video isn't one the speed-up can handle (its player or server is different), so it loads the usual way."
        : '';
    warn.textContent = text;
    warn.hidden = !text;
  }

  function openPanel() {
    mount();
    ui.panel.hidden = false;
    ui.fab.setAttribute('aria-expanded', 'true');
    render();
    refreshStatus();
    W.clearInterval(statusTimer);
    statusTimer = W.setInterval(refreshStatus, 1000);
    ui.enabled.focus();
  }

  function closePanel() {
    if (!ui || ui.panel.hidden) return;
    ui.panel.hidden = true;
    ui.fab.setAttribute('aria-expanded', 'false');
    W.clearInterval(statusTimer);
    statusTimer = 0;
  }

  // Dragging the round button (a short press without moving is a click)
  let dragging = null;
  let justDragged = false;
  function onPointerDown(e) {
    if (e.button) return;
    const spot = fabSpot();
    dragging = { x: e.clientX, y: e.clientY, left: spot.left, top: spot.top, moved: false };
    try { ui.fab.setPointerCapture(e.pointerId); } catch (err) { /* not supported */ }
    W.addEventListener('pointermove', onPointerMove);
    W.addEventListener('pointerup', onPointerUp);
    W.addEventListener('pointercancel', onPointerUp);
  }
  function onPointerMove(e) {
    if (!dragging) return;
    const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
    if (!dragging.moved && Math.hypot(dx, dy) <= 4) return;
    dragging.moved = true;
    const { spanX, spanY } = fabSpot();
    const left = Math.min(EDGE + spanX, Math.max(EDGE, dragging.left + dx));
    const top = Math.min(EDGE + spanY, Math.max(EDGE, dragging.top + dy));
    dragging.now = { left, top, spanX, spanY };
    placeFab(left, top);
    if (!ui.panel.hidden) placePanel();
  }
  function onPointerUp() {
    W.removeEventListener('pointermove', onPointerMove);
    W.removeEventListener('pointerup', onPointerUp);
    W.removeEventListener('pointercancel', onPointerUp);
    const d = dragging;
    dragging = null;
    if (!d || !d.moved || !d.now) return;
    justDragged = true;
    const { left, top, spanX, spanY } = d.now;
    update({ buttonX: spanX ? (left - EDGE) / spanX : 1, buttonY: spanY ? (top - EDGE) / spanY : 1 });
  }

  function mount() {
    if (host) return;
    if (!doc.body) return;
    host = doc.createElement('div');
    host.id = HOST_ID;
    host.dataset.theme = themeNow();
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = HTML;
    ui = {
      root,
      fab: root.querySelector('.gg-fab'),
      panel: root.querySelector('.gg-panel'),
      enabled: root.getElementById('gg-enabled')
    };
    ui.fab.addEventListener('pointerdown', onPointerDown);
    ui.fab.addEventListener('click', () => {
      if (justDragged) { justDragged = false; return; }
      if (ui.panel.hidden) openPanel(); else closePanel();
    });
    ui.enabled.addEventListener('change', () => update({ enabled: ui.enabled.checked }));
    for (const sl of SLIDERS) {
      root.getElementById(sl.id).addEventListener('input', (e) => update({ [sl.key]: STOPS[sl.key][+e.target.value] }));
    }
    for (const sw of SWITCHES) {
      root.getElementById(sw.id).addEventListener('change', (e) => update({ [sw.key]: e.target.checked }));
    }
    root.querySelector('.gg-reset').addEventListener('click', () => reset());
    // Keys typed in the panel must not reach the video player's shortcuts.
    for (const type of ['keydown', 'keyup', 'keypress']) {
      host.addEventListener(type, (e) => {
        e.stopPropagation();
        if (type === 'keydown' && e.key === 'Escape') { closePanel(); ui.fab.focus(); }
      });
    }
    doc.body.append(host);
    render();
  }

  function unmount() {
    if (!host) return;
    closePanel();
    host.remove();
    host = ui = null;
  }

  function route() {
    if (onPlayPage()) { mount(); render(); } else unmount();
  }

  onChange(render);
  W.addEventListener('resize', () => render());
  // Click anywhere else closes the panel.
  doc.addEventListener('pointerdown', (e) => {
    if (ui && !ui.panel.hidden && !e.composedPath().includes(host)) closePanel();
  }, true);
  // Follow the site's own light/dark Appearance setting.
  new W.MutationObserver(() => { if (host) host.dataset.theme = themeNow(); })
    .observe(doc.documentElement, { attributes: true, attributeFilter: ['class'] });
  // The site changes pages without reloading.
  for (const name of ['pushState', 'replaceState']) {
    const orig = W.history[name];
    W.history[name] = function () {
      const out = orig.apply(this, arguments);
      try { route(); } catch (e) { log('route failed', e); }
      return out;
    };
  }
  W.addEventListener('popstate', route);
  if (doc.body) route(); else doc.addEventListener('DOMContentLoaded', route, { once: true });

  if (typeof GM_registerMenuCommand !== 'undefined') {
    GM_registerMenuCommand('Open Faster Video panel', () => openPanel());
  }
  Object.assign(api, { openPanel, closePanel });

  log('loaded');
})();
