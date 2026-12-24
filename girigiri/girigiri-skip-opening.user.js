// ==UserScript==
// @name         GiriGiri (Skip Openings)
// @namespace    linze.userscripts
// @version      1.3
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-skip-opening.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-skip-opening.user.js
// @description  Skips the opening song of anime episodes on ani.girigirilove.com. It looks up where the opening is (AniSkip) and checks that by its sound, or finds it by its sound alone (the same song in two episodes), and does nothing when there isn't one. Every skip shows an Undo button.
// @match        *://ani.girigirilove.com/*
// @run-at       document-start
// @grant        GM_registerMenuCommand
// @grant        unsafeWindow
// @inject-into  page
// ==/UserScript==

/* 1.3 changes:
   - Opening times are now looked up first, in the public AniSkip list. They are only
     used after a few seconds of sound prove that the same song plays there in another
     episode too. That needs about a tenth of the download, so it also works on slow
     connections, for openings right at the start, and for shows that play their opening
     only in a few episodes. Without a usable entry the script listens as before.
     For the lookup, the show's title goes to anilist.co (to get its number in the
     list) and that number with the episode number to aniskip.com.

   1.2 changes:
   - The video always comes first. The script's own downloads now wait until enough of
     the episode is buffered, and stop again when it runs low. Before, they started
     together with the video and made it freeze on slow connections.
   - When the connection drops while an episode is being checked, the script tries
     again a little later instead of giving up on that episode until you reload.

   1.1 changes:
   - Works on older shows whose video server sends only part of a requested piece:
     the script now asks for the rest instead of giving up on the episode.
   - Some shows play their opening only in some episodes. When the episode next to
     yours doesn't have it, the script now also tries others nearby.

   How it works
   The site doesn't say where openings are, and a fixed "jump 90 seconds" would
   cut story. So the script looks in the AniSkip list, and when that doesn't help it
   listens for the song instead:
   - First episode you watch of a show: it downloads the first minutes of this
     episode and of the one next to it (more nearby ones if needed), and looks for
     a long stretch (55 to 160 seconds) that sounds the same in both. That is the
     opening.
   - Later episodes: it looks for that saved song in the episode you're watching,
     so nothing extra has to be downloaded from other episodes.
   Only the first 10 minutes (and never more than the first half) are checked, so
   ending songs are left alone. No match means no skip.

   Undo goes back to where the skip happened and stops skipping in that episode.
   If you jump into the middle of an opening yourself it isn't skipped; a
   "Skip opening" button appears instead. The Violentmonkey menu turns automatic
   skipping off (the button stays) and forgets a show's saved opening. */

(function () {
  'use strict';

  const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const doc = W.document;
  const API = 'https://m3u8.girigirilove.com/api.php/Vod/get_detail?vod_id=';
  const KEY = 'ggSkipOpening';

  const SEARCH_SECONDS = 600;      // how far into an episode an opening can end
  const MIN_OPENING = 55;          // seconds
  const MAX_OPENING = 160;
  const LONGEST_EPISODE = 45 * 60; // longer than this is a film: don't look
  const DOWNLOADS = 6;             // at the same time
  const RETRY_AFTER = 3 * 86400e3; // look again after this long when nothing was found
  const METHOD = 3;                // raised when the search gets better, so "nothing found" is checked again
  const MAX_SHOWS = 60;            // shows remembered

  const log = (...a) => { if (store.debug) console.log('%c[SkipOpening]', 'color:#ef4470', ...a); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  // Let the page do its own work in between (a timer would be slowed down in background tabs)
  const breathe = () => new Promise((r) => {
    const c = new MessageChannel();
    c.port1.onmessage = () => { c.port1.close(); r(); };
    c.port2.postMessage(0);
  });

  // ---------------------------------------------------------------
  // 1. What is remembered: the switch, and each show's opening
  // ---------------------------------------------------------------
  // shows[id] = { used, songs: [text], eps: { [video url]: { start, end } | { none: time, songs, by }, undone? } }
  function load() {
    let s = null;
    try { s = JSON.parse(W.localStorage.getItem(KEY)); } catch (e) { /* none yet */ }
    if (!s || typeof s !== 'object') s = {};
    return { auto: s.auto !== false, debug: s.debug === true, shows: s.shows && typeof s.shows === 'object' ? s.shows : {} };
  }
  let store = load();
  function save(change) {
    store = load();               // another tab may have saved since
    change(store);
    const ids = Object.keys(store.shows).sort((a, b) => store.shows[b].used - store.shows[a].used);
    for (const id of ids.slice(MAX_SHOWS)) delete store.shows[id];
    try { W.localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* full or blocked: keep in memory */ }
  }
  W.addEventListener('storage', (e) => { if (e.key === KEY) store = load(); });

  const showOf = (s, id) => (s.shows[id] = s.shows[id] || { used: 0, songs: [], eps: {} });
  function saveEpisode(id, url, value) {
    save((s) => { const show = showOf(s, id); show.used = Date.now(); show.eps[url] = value; });
  }
  function saveSong(id, song) {
    save((s) => {
      const show = showOf(s, id);
      show.used = Date.now();
      show.songs = [packSong(song), ...show.songs].slice(0, 4);
    });
  }
  // Every second mark of the song is kept, which is all that findSong needs
  function packSong(marks) {
    const b = new Uint8Array(marks.filter((_, i) => i % 2 === 0).buffer);
    let t = '';
    for (const c of b) t += String.fromCharCode(c);
    return btoa(t);
  }
  function unpackSong(text) {
    const t = atob(text);
    const b = new Uint8Array(t.length);
    for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i);
    return new Uint32Array(b.buffer);
  }

  // ---------------------------------------------------------------
  // 2. Downloading
  // ---------------------------------------------------------------
  let running = 0;
  const queue = [];
  // How many downloads may run now: none until the video has a few seconds ready, a
  // couple while it is filling up, all of them once it is well ahead.
  function allowed() {
    const v = playerVideo();
    if (!v) return DOWNLOADS;
    let ahead = 0;
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime + 0.5) ahead = Math.max(ahead, v.buffered.end(i) - v.currentTime);
    }
    const left = v.duration - v.currentTime - 1;
    // An .mp4 the browser has stopped loading for now also has enough
    if (ahead >= Math.min(20, left) || (ahead >= 12 && v.networkState === 1)) return DOWNLOADS;
    return ahead >= 12 ? 2 : 0;
  }
  function next() {
    while (queue.length && (running < allowed() || queue[0].signal.aborted)) { running++; queue.shift().go(); }
  }
  W.setInterval(next, 300);

  // One request. With a range the server may send less than asked for (see getRange).
  async function get(url, signal, range) {
    await new Promise((go) => { queue.push({ go, signal }); next(); });
    try {
      for (let attempt = 0; ; attempt++) {
        signal.throwIfAborted();
        try {
          const res = await W.fetch(url, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]), priority: 'low',
            headers: range ? { Range: `bytes=${range[0]}-${range[1]}` } : {}
          });
          if (!res.ok || (range && res.status !== 206)) throw new Error(`HTTP ${res.status} ${url}`);
          return new Uint8Array(await res.arrayBuffer());
        } catch (e) {
          if (signal.aborted || attempt >= 1) throw e;
          await sleep(1000);
        }
      }
    } finally {
      running--;
      next();
    }
  }
  // The connection or the server had a problem, so trying again later can help
  const passing = (e) => e.name === 'TypeError' || e.name === 'TimeoutError' || /^HTTP (429|5)/.test(e.message);

  // Bytes from..to (inclusive). The .mp4 server often stops early, with a normal
  // answer, so keep asking for the rest until everything is there.
  async function getRange(url, signal, from, to) {
    const parts = [];
    for (let at = from; at <= to;) {
      const bytes = await get(url, signal, [at, to]);
      if (!bytes.length || bytes.length > to - at + 1) throw new Error(`wrong amount of data from ${url}`);
      parts.push(bytes);
      at += bytes.length;
    }
    return parts.length === 1 ? parts[0] : join(parts);
  }

  // ---------------------------------------------------------------
  // 3. Taking the sound out of the video files
  //    Both kinds give a list of AAC frames, each with its small ADTS header.
  // ---------------------------------------------------------------
  const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

  // .ts pieces: collect the audio track's bytes
  function audioFromTs(ts) {
    let pmt = -1, pid = -1, at = 0;
    while (at + 376 < ts.length && !(ts[at] === 0x47 && ts[at + 188] === 0x47)) at++;
    const out = [];
    for (; at + 188 <= ts.length; at += 188) {
      if (ts[at] !== 0x47) continue;
      const id = ((ts[at + 1] & 0x1f) << 8) | ts[at + 2];
      const starts = ts[at + 1] & 0x40;
      const kind = (ts[at + 3] >> 4) & 3;
      if (!(kind & 1)) continue;
      let p = at + 4 + (kind & 2 ? 1 + ts[at + 4] : 0);
      const end = at + 188;
      if (p >= end) continue;
      if (id === 0 && starts) {
        p += 1 + ts[p];
        pmt = ((ts[p + 10] & 0x1f) << 8) | ts[p + 11];
      } else if (id === pmt && starts && pid < 0) {
        p += 1 + ts[p];
        const stop = Math.min(end, p + 3 + (((ts[p + 1] & 0x0f) << 8) | ts[p + 2]) - 4);
        let q = p + 12 + (((ts[p + 10] & 0x0f) << 8) | ts[p + 11]);
        for (; q + 5 <= stop; q += 5 + (((ts[q + 3] & 0x0f) << 8) | ts[q + 4])) {
          if (ts[q] === 0x0f) { pid = ((ts[q + 1] & 0x1f) << 8) | ts[q + 2]; break; }
        }
      } else if (id === pid) {
        if (starts && ts[p] === 0 && ts[p + 1] === 0 && ts[p + 2] === 1) p += 9 + ts[p + 8];
        if (p < end) out.push(ts.subarray(p, end));
      }
    }
    return join(out);
  }

  function join(parts) {
    let n = 0;
    for (const p of parts) n += p.length;
    const out = new Uint8Array(n);
    n = 0;
    for (const p of parts) { out.set(p, n); n += p.length; }
    return out;
  }

  function splitAdts(bytes) {
    const frames = [];
    let rate = 0, p = 0;
    while (p + 7 <= bytes.length) {
      if (bytes[p] !== 0xff || (bytes[p + 1] & 0xf6) !== 0xf0) { p++; continue; }
      const len = ((bytes[p + 3] & 3) << 11) | (bytes[p + 4] << 3) | (bytes[p + 5] >> 5);
      if (len < 7) { p++; continue; }
      if (p + len > bytes.length) break;
      rate = rate || RATES[(bytes[p + 2] >> 2) & 15];
      frames.push(bytes.subarray(p, p + len));
      p += len;
    }
    return { frames, rate, rest: bytes.slice(p) };
  }

  // Newer shows: a playlist of short .ts pieces
  async function openPlaylist(url, signal) {
    const text = new TextDecoder().decode(await get(url, signal));
    const segs = [];
    let dur = 0, duration = 0;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith('#EXTINF:')) dur = parseFloat(line.slice(8)) || 0;
      else if (line && line[0] !== '#') { segs.push({ url: new URL(line, url).href, dur }); duration += dur; dur = 0; }
    }
    if (!segs.length || /#EXT-X-(KEY|BYTERANGE|MAP)/.test(text)) throw new Error('unsupported playlist');
    let next = 0, rest = new Uint8Array(0);
    return {
      duration,
      // The next `seconds` or so of sound, or null at the end
      async read(seconds, sig) {
        let to = next, have = 0;
        while (to < segs.length && have < seconds) have += segs[to++].dur;
        if (to === next) return null;
        const files = await Promise.all(segs.slice(next, to).map((s) => get(s.url, sig)));
        const got = splitAdts(join([rest, ...files.map(audioFromTs)]));
        next = to;
        rest = got.rest;
        return got;
      },
      // The sound around from..to (seconds), without reading what comes before
      async window(from, to, sig) {
        const hit = [];
        let t = 0, at = 0;
        for (const s of segs) {
          if (t + s.dur > from && t < to) { if (!hit.length) at = t; hit.push(s); }
          t += s.dur;
        }
        const files = await Promise.all(hit.map((s) => get(s.url, sig)));
        return { ...splitAdts(join(files.map(audioFromTs))), at };
      }
    };
  }

  // Older shows: one .mp4 per episode
  async function openMp4(url, signal) {
    const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
    const name = (b, p) => String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]);
    // Find the index ("moov"), which may be at the end of the file
    let moov = null, head = null, headAt = 0;
    for (let pos = 0, i = 0; i < 12 && !moov; i++) {
      // The first boxes are small, so one piece usually holds several of their headers
      if (!head || pos + 16 > headAt + head.length) { head = await get(url, signal, [pos, pos + 255]); headAt = pos; }
      const h = head.subarray(pos - headAt, pos - headAt + 16);
      if (h.length < 16) break;
      let size = view(h).getUint32(0);
      if (size === 1) size = Number(view(h).getBigUint64(8));
      if (size < 8) break;
      if (name(h, 4) === 'moov') moov = await getRange(url, signal, pos, pos + size - 1);
      pos += size;
    }
    if (!moov) throw new Error('no index in this mp4');
    const boxes = function* (b, from) {
      const v = view(b);
      for (let p = from; p + 8 <= b.length;) {
        const size = v.getUint32(p);
        if (size < 8) return;
        yield [name(b, p + 4), b.subarray(p + 8, p + size)];
        p += size;
      }
    };
    const child = (b, path) => {
      for (const want of path.split('/')) {
        let hit = null;
        for (const [n, body] of boxes(b, 0)) if (n === want) { hit = body; break; }
        if (!hit) return null;
        b = hit;
      }
      return b;
    };
    const body = moov.subarray(8);
    let trak = null;
    for (const [n, b] of boxes(body, 0)) {
      if (n === 'trak' && !trak && name(child(b, 'mdia/hdlr'), 8) === 'soun') trak = b;
    }
    if (!trak) throw new Error('no sound in this mp4');
    const mvhd = child(body, 'mvhd'), mv = view(mvhd);
    const duration = mvhd[0] ? Number(mv.getBigUint64(24)) / mv.getUint32(20) : mv.getUint32(16) / mv.getUint32(12);
    const stbl = child(trak, 'mdia/minf/stbl');

    // Decoder settings: inside "esds", as nested tag + length + content (3 > 4 > 5)
    const stsd = child(stbl, 'stsd');
    let e = 0;
    while (e + 4 < stsd.length && name(stsd, e) !== 'esds') e++;
    if (e + 4 >= stsd.length) throw new Error('sound is not AAC');
    e += 8;
    const enter = (tag) => {
      if (stsd[e++] !== tag) throw new Error('unknown sound settings');
      while (stsd[e++] & 0x80) { /* length bytes */ }
    };
    enter(3);
    const flags = stsd[e + 2];
    e += 3 + (flags & 0x80 ? 2 : 0) + (flags & 0x40 ? 1 + stsd[e + 3] : 0) + (flags & 0x20 ? 2 : 0);
    enter(4);
    e += 13;
    enter(5);
    const type = stsd[e] >> 3, rateIndex = ((stsd[e] & 7) << 1) | (stsd[e + 1] >> 7), channels = (stsd[e + 1] >> 3) & 15;
    const rate = RATES[rateIndex];
    if (!rate) throw new Error('unknown sound settings');

    // Where every AAC frame is in the file
    const stsz = view(child(stbl, 'stsz')), stsc = view(child(stbl, 'stsc'));
    const co = child(stbl, 'stco'), co64 = co ? null : child(stbl, 'co64');
    const cv = view(co || co64), chunks = cv.getUint32(4), one = stsz.getUint32(4), count = stsz.getUint32(8);
    const offset = new Float64Array(count), size = new Uint32Array(count);
    for (let c = 0, s = 0, r = 0; c < chunks && s < count; c++) {
      if (r + 1 < stsc.getUint32(4) && stsc.getUint32(8 + (r + 1) * 12) <= c + 1) r++;
      let at = co ? cv.getUint32(8 + c * 4) : Number(cv.getBigUint64(8 + c * 8));
      for (let k = stsc.getUint32(12 + r * 12); k > 0 && s < count; k--, s++) {
        offset[s] = at;
        size[s] = one || stsz.getUint32(12 + s * 4);
        at += size[s];
      }
    }
    const PART = 2097152;
    let next = 0;
    // AAC frames first..to-1
    const readFrames = async (first, to, sig) => {
      const from = offset[first], end = offset[to - 1] + size[to - 1];
      const parts = [];
      for (let p = from; p < end; p += PART) parts.push(getRange(url, sig, p, Math.min(end, p + PART) - 1));
      const data = join(await Promise.all(parts));
      const frames = [];
      for (let s = first; s < to; s++) {
        const len = size[s] + 7, f = new Uint8Array(len), at = offset[s] - from;
        f.set([0xff, 0xf1, ((Math.min(type, 4) - 1) << 6) | (rateIndex << 2) | (channels >> 2),
          ((channels & 3) << 6) | (len >> 11), (len >> 3) & 255, ((len & 7) << 5) | 31, 0xfc]);
        f.set(data.subarray(at, at + size[s]), 7);
        frames.push(f);
      }
      return { frames, rate };
    };
    return {
      duration,
      async read(seconds, sig) {
        const first = next, to = Math.min(count, next + Math.ceil(seconds * rate / 1024));
        if (to === first) return null;
        const got = await readFrames(first, to, sig);
        next = to;
        return got;
      },
      // The sound around from..to (seconds), without reading what comes before
      async window(from, to, sig) {
        const first = Math.max(0, Math.floor(from * rate / 1024)), last = Math.min(count, Math.ceil(to * rate / 1024));
        if (last <= first) return { frames: [], rate, at: from };
        return { ...await readFrames(first, last, sig), at: first * 1024 / rate };
      }
    };
  }

  // ---------------------------------------------------------------
  // 4. Turning sound into something comparable
  //    About 21 times a second, one 32-bit number says how the loudness of 33
  //    pitch bands (300-2000 Hz) is changing. The same recording gives nearly the
  //    same numbers after another encode; different sound differs in half the bits.
  // ---------------------------------------------------------------
  const RATE = 11025, SIZE = 4096, HOP = 512;
  const PER_SECOND = RATE / HOP;
  const toSeconds = (frame) => (frame * HOP + SIZE / 2) / RATE;

  const windowCurve = new Float32Array(SIZE).map((_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / SIZE));
  const cosT = new Float32Array(SIZE / 2).map((_, i) => Math.cos(2 * Math.PI * i / SIZE));
  const sinT = new Float32Array(SIZE / 2).map((_, i) => -Math.sin(2 * Math.PI * i / SIZE));
  const flipped = new Uint16Array(SIZE).map((_, i) => { let r = 0; for (let b = 0; b < 12; b++) if (i & (1 << b)) r |= 1 << (11 - b); return r; });
  const edges = Array.from({ length: 34 }, (_, i) => Math.round(300 * Math.pow(2000 / 300, i / 33) * SIZE / RATE));
  const re = new Float32Array(SIZE), im = new Float32Array(SIZE);

  // Loudness of the 33 bands in SIZE samples of pcm from `at`; false when silent
  function bands(pcm, at, out) {
    let loud = 0;
    for (let i = 0; i < SIZE; i++) {
      const v = pcm[at + i];
      loud += v * v;
      re[flipped[i]] = v * windowCurve[i];
    }
    im.fill(0);
    for (let half = 1; half < SIZE; half <<= 1) {
      const step = SIZE / 2 / half;
      for (let i = 0; i < SIZE; i += half << 1) {
        for (let j = 0, k = 0; j < half; j++, k += step) {
          const a = i + j, b = a + half;
          const x = re[b] * cosT[k] - im[b] * sinT[k], y = re[b] * sinT[k] + im[b] * cosT[k];
          re[b] = re[a] - x; im[b] = im[a] - y;
          re[a] += x; im[a] += y;
        }
      }
    }
    for (let m = 0; m < 33; m++) {
      let sum = 0;
      for (let k = edges[m]; k < Math.max(edges[m + 1], edges[m] + 1); k++) sum += re[k] * re[k] + im[k] * im[k];
      out[m] = sum;
    }
    return loud / SIZE > 1e-7;
  }

  // Decode AAC frames. Some files can't be decoded from just any frame, so when it
  // refuses, up to `spare` frames at the start are left out.
  async function decode(frames, spare) {
    for (let out = 0; ; out++) {
      try {
        const ctx = new W.OfflineAudioContext(1, 1, RATE);
        return { sound: await ctx.decodeAudioData(join(frames.slice(out)).buffer), out };
      } catch (e) { if (out >= spare) throw e; }
    }
  }
  // One mark: which bands got louder compared with their neighbour, two steps ago and now
  function mark(now, was) {
    let word = 0;
    for (let m = 0; m < 32; m++) if (now[m] - now[m + 1] - (was[m] - was[m + 1]) > 0) word |= 1 << m;
    return word;
  }

  // Marks for a few seconds in the middle of an episode, `start` = time of the first one
  async function listen(track, from, to, signal) {
    await track.open(signal);
    const { frames, rate, at } = await track.source.window(from, to, signal);
    if (!frames.length) throw new Error('no AAC sound found');
    const { sound, out } = await decode(frames, Math.min(8, frames.length - 1));
    const pcm = new Float32Array(sound.length);
    for (let c = 0; c < sound.numberOfChannels; c++) {
      const ch = sound.getChannelData(c);
      for (let i = 0; i < pcm.length; i++) pcm[i] += ch[i] / sound.numberOfChannels;
    }
    const all = [], marks = [];
    for (let p = 0; p + SIZE <= pcm.length; p += HOP) {
      const now = new Float32Array(33), audible = bands(pcm, p, now), n = all.push(now);
      marks.push(n > 2 && audible ? mark(now, all[n - 3]) : 0);
    }
    return { marks, start: at + out * 1024 / rate };
  }

  // One episode's sound, read from the start as far as needed
  class Track {
    constructor(url) {
      this.url = url;
      this.marks = new Uint32Array(Math.ceil((SEARCH_SECONDS + 90) * PER_SECOND));
      this.count = 0;            // marks made so far
      this.duration = 0;
      this.ended = false;
      this.frames = 0;           // AAC frames read
      this.tail = [];            // last few AAC frames, to start the decoder cleanly
      this.pcm = new Float32Array(0);
      this.earlier = [];         // band loudness of the last two marks
      this.busy = Promise.resolve();
    }
    get seconds() { return this.count / PER_SECOND; }
    get limit() { return Math.min(SEARCH_SECONDS, this.duration / 2); }

    open(signal) { return this.locked(() => this.start(signal)); }
    // Read until `seconds` of the episode are covered
    extend(seconds, signal) {
      return this.locked(async () => {
        await this.start(signal);
        while (!this.ended && this.seconds < Math.min(seconds, this.limit)) await this.more(signal);
      });
    }
    locked(job) {
      const run = this.busy.then(job);
      this.busy = run.catch(() => {});
      return run;
    }
    async start(signal) {
      if (this.source) return;
      this.source = await (/\.mp4(\?|$)/i.test(this.url) ? openMp4 : openPlaylist)(this.url, signal);
      this.duration = this.source.duration;
    }
    async more(signal) {
      const got = await this.source.read(30, signal);
      if (!got) { this.ended = true; return; }
      const { frames, rate } = got;
      if (!frames.length) throw new Error('no AAC sound found');
      // Start a few frames early so the decoder is warmed up
      const { sound, out } = await decode([...this.tail, ...frames], 8);
      const lead = this.tail.length - out;
      this.tail = frames.slice(-4);

      const perFrame = 1024 / rate * RATE;
      const from = Math.round(this.frames * perFrame);
      this.frames += frames.length;
      const length = Math.round(this.frames * perFrame) - from;
      const pcm = new Float32Array(this.pcm.length + length);
      pcm.set(this.pcm);
      const skip = Math.round(lead * perFrame), base = this.pcm.length;   // skip < 0: started late
      for (let c = 0; c < sound.numberOfChannels; c++) {
        const ch = sound.getChannelData(c), n = Math.min(length, ch.length - skip);
        for (let i = Math.max(0, -skip); i < n; i++) pcm[base + i] += ch[skip + i] / sound.numberOfChannels;
      }

      let at = 0, breath = performance.now();
      for (; at + SIZE <= pcm.length && this.count < this.marks.length; at += HOP) {
        const now = new Float32Array(33);
        const audible = bands(pcm, at, now);
        let word = 0;
        if (this.earlier.length === 2 && audible) {
          word = mark(now, this.earlier.shift());
        } else if (this.earlier.length === 2) this.earlier.shift();
        this.marks[this.count++] = word;    // 0 = silence
        this.earlier.push(now);
        if (performance.now() - breath > 8) { await breathe(); breath = performance.now(); }
      }
      this.pcm = pcm.slice(at);
      if (this.count >= this.marks.length) this.ended = true;
    }
  }

  function differentBits(x) {
    x -= (x >>> 1) & 0x55555555;
    x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
    return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
  }

  // The longest stretch that sounds the same in both episodes, wherever it is in each.
  // Every possible shift is tried; a matching moment scores up, a different one down.
  const EVEN = 11;                               // different bits (of 32) that count as neither
  const GAP = Math.round(4 * PER_SECOND / 2) * 5; // a gap longer than about 4 s ends the stretch
  async function commonStretch(a, na, b, nb) {
    let best = null, breath = performance.now();
    const least = MIN_OPENING * PER_SECOND;
    for (let shift = -(nb - 1); shift < na; shift++) {
      const from = Math.max(0, shift), to = Math.min(na, nb + shift);
      if (to - from < least) continue;
      let score = 0, start = from, top = 0, topAt = from;
      const close = () => {
        if (top > 0 && topAt - start + 1 >= least / 3 && (!best || top > best.score)) {
          best = { score: top, a: start, b: start - shift, length: topAt - start + 1 };
        }
      };
      for (let i = from; i < to; i += 2) {
        const x = a[i], y = b[i - shift];
        score += x && y ? EVEN - differentBits(x ^ y) : -1;
        if (score > top) { top = score; topAt = i; } else if (score <= 0 || top - score > GAP) {
          close();
          score = top = 0; start = i + 2;
        }
      }
      close();
      if (performance.now() - breath > 8) { await breathe(); breath = performance.now(); }
    }
    return best;
  }

  // Where a saved song (every second mark) is in an episode; the whole song has to be there
  function findSong(marks, count, song) {
    let best = null;
    const n = song.length;
    for (let at = 0; at + n * 2 <= count; at++) {
      let bits = 0, k = 0;
      while (k < n) {
        const x = marks[at + k * 2], y = song[k++];
        bits += x && y ? differentBits(x ^ y) : EVEN;
        if ((k & 31) === 0 && bits > k * 13) break;
      }
      if (k === n && bits / n < 10 && (!best || bits / n < best.average)) best = { at, average: bits / n };
    }
    return best;
  }

  // ---------------------------------------------------------------
  // 5. Finding the opening of one episode
  // ---------------------------------------------------------------
  const lists = new Map();     // "show|source" -> promise of the episodes' video addresses
  function episodesOf(id, source) {
    const key = `${id}|${source}`;
    if (!lists.has(key)) {
      const p = W.fetch(API + id).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status} from the episode list`);
        return r.json();
      }).then((j) => {
        const info = Array.isArray(j.info) ? j.info[0] : j.info;
        const line = String((info && info.vod_play_url) || '').split('$$$')[source] || '';
        const eps = line.split('#').filter(Boolean).map((x) => x.split('$'));
        const list = eps.map((x) => x[x.length - 1].trim());
        // "05" or "第5集" is episode 5; other names (specials) have no number
        list.numbers = eps.map((x) => { const m = x.length > 1 && /^\D*(\d+)\D*$/.exec(x[0]); return m ? +m[1] : 0; });
        list.title = String((info && info.vod_name) || '').trim();
        list.other = String((info && info.vod_sub) || '').replace(list.title, '').trim();   // often the Japanese title
        list.year = parseInt(info && info.vod_year, 10) || 0;
        return list;
      });
      p.catch(() => lists.delete(key));
      lists.set(key, p);
    }
    return lists.get(key);
  }

  const tracks = new Map();    // the last few episodes listened to
  function trackOf(url) {
    let t = tracks.get(url);
    if (!t) t = new Track(url);
    tracks.delete(url);
    tracks.set(url, t);
    while (tracks.size > 8) tracks.delete(tracks.keys().next().value);
    return t;
  }

  const span = (frame, length) => ({ start: Math.max(0, toSeconds(frame)), end: toSeconds(frame + length) });

  // Look for a song already saved for this show
  function searchSaved(id, track) {
    const show = store.shows[id];
    for (const text of (show && show.songs) || []) {
      const song = unpackSong(text);
      const hit = findSong(track.marks, track.count, song);
      if (hit) { log('saved song found', hit); return span(hit.at, song.length * 2); }
    }
    return null;
  }

  // The show's possible numbers on MyAnimeList (which AniSkip uses), likeliest first.
  // A wrong one does no harm: its times won't pass the sound check.
  async function malIds(id, list, signal) {
    const saved = store.shows[id] && store.shows[id].mal;
    if (saved && (saved.ids.length || Date.now() - saved.at < RETRY_AFTER)) return saved.ids;
    const titles = [list.title, list.other].filter(Boolean);
    if (!titles.length) return [];
    const part = (_, i) => `q${i}: Page(perPage: 4) { media(search: $t${i}, type: ANIME) { idMal seasonYear } }`;
    const res = await W.fetch('https://graphql.anilist.co', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      body: JSON.stringify({
        query: `query(${titles.map((_, i) => `$t${i}: String`).join(', ')}) { ${titles.map(part).join(' ')} }`,
        variables: Object.fromEntries(titles.map((t, i) => [`t${i}`, t]))
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} from anilist.co`);
    const data = (await res.json()).data;
    const found = titles.flatMap((_, i) => data[`q${i}`].media).filter((m) => m.idMal);
    const off = (m) => (list.year && m.seasonYear ? Math.min(2, Math.abs(m.seasonYear - list.year)) : 1);
    const ids = [...new Set(found.sort((a, b) => off(a) - off(b)).map((m) => m.idMal))].slice(0, 3);
    save((s) => { const show = showOf(s, id); show.used = Date.now(); show.mal = { ids, at: Date.now() }; });
    return ids;
  }

  const listed = new Map();    // "mal number|episode" -> promise of { start, end } or null
  function listedOpening(mal, episode) {
    const key = `${mal}|${episode}`;
    if (!listed.has(key)) {
      const p = W.fetch(`https://api.aniskip.com/v2/skip-times/${mal}/${episode}?types=op&episodeLength=0`, { signal: AbortSignal.timeout(12000) }).then(async (r) => {
        if (r.status === 404) return null;          // not in the list
        if (!r.ok) throw new Error(`HTTP ${r.status} from aniskip.com`);
        const hit = ((await r.json()).results || []).find((x) => x.skipType === 'op');
        const { startTime: start, endTime: end } = hit ? hit.interval : {};
        return end - start >= MIN_OPENING && end - start <= MAX_OPENING ? { start, end } : null;
      });
      p.catch(() => listed.delete(key));
      listed.set(key, p);
    }
    return listed.get(key);
  }

  // Does the same song play in both episodes, at both ends of the listed times? Both
  // ends, because times made for a slightly different video would be off by a bit.
  const PROBE = 5, SLACK = 2;   // seconds
  async function sameSong(me, mine, other, theirs, signal) {
    const check = async (at, theirAt) => {
      const [a, b] = await Promise.all([
        listen(me, Math.max(0, at - SLACK), at + PROBE + SLACK, signal), listen(other, theirAt, theirAt + PROBE, signal)]);
      // Mark i of b belongs next to mark i + shift of a, give or take the allowed difference
      const middle = (b.start - theirAt - (a.start - at)) * PER_SECOND, slack = SLACK * PER_SECOND;
      let best = 32;
      for (let shift = Math.ceil(middle - slack); shift <= middle + slack; shift++) {
        let bits = 0, n = 0;
        b.marks.forEach((y, i) => { const x = a.marks[shift + i]; if (x && y) { bits += differentBits(x ^ y); n++; } });
        if (n >= 3 * PER_SECOND) best = Math.min(best, bits / n);
      }
      return best;
    };
    const found = await Promise.all([check(mine.start + 3, theirs.start + 3), check(mine.end - 3 - PROBE, theirs.end - 3 - PROBE)]);
    log('sound check, different bits of 32:', found.map((x) => x.toFixed(1)).join(' and '));
    return found.every((x) => x < 10);
  }

  // The opening according to the AniSkip list, or null when it can't be confirmed
  async function lookUp(id, list, index, me, signal) {
    if (!list.numbers[index]) return null;
    const around = [1, -1, 2, -2, 3, -3, 4, -4].map((d) => index + d).filter((i) => list.numbers[i] && list[i] !== me.url);
    for (const mal of await malIds(id, list, signal)) {
      const others = around.map((i) => listedOpening(mal, list.numbers[i]).catch(() => null));
      const mine = await listedOpening(mal, list.numbers[index]);
      if (!mine) continue;
      await me.open(signal);
      if (mine.end > me.duration) continue;
      let tries = 0;
      for (let k = 0; k < around.length && tries < 2; k++) {
        const theirs = await others[k];
        signal.throwIfAborted();
        if (!theirs) continue;
        tries++;
        if (await sameSong(me, mine, trackOf(list[around[k]]), theirs, signal)) return mine;
      }
    }
    return null;
  }

  // -> { start, end } in seconds, or null when no opening was found
  async function findOpening(id, list, index, signal, learn) {
    const url = list[index];
    if (!/^https:\/\/[^/]*\.girigirilove\.com\//i.test(url || '')) return null;
    const show = store.shows[id];
    const known = show && show.eps[url];
    if (known && known.end) return known;
    const songs = show ? show.songs.length : 0;
    if (known && known.by === METHOD && known.songs === songs && Date.now() - known.none < RETRY_AFTER) return null;

    const me = trackOf(url);
    const looking = lookUp(id, list, index, me, signal);    // starts while the video's index loads
    looking.catch(() => {});
    await me.open(signal);
    if (!me.duration || me.duration > LONGEST_EPISODE) return null;

    try {
      const hit = await looking;
      if (hit) { saveEpisode(id, url, hit); return hit; }
    } catch (e) {
      if (signal.aborted) throw e;
      log('could not look it up:', e.message);
    }

    if (songs) {
      for (let to = 60; ; to += 60) {
        await me.extend(to, signal);
        const hit = searchSaved(id, me);
        if (hit) { saveEpisode(id, url, hit); return hit; }
        if (me.ended || to >= me.limit) break;
      }
    }
    if (!learn) return null;

    // Compare with the episodes around this one, nearest first. Most shows match in the
    // first step; each later step tries more episodes or reads further into them.
    const near = [1, -1, 2, -2].map((d) => list[index + d]).filter((u) => u && u !== url).map((u) => trackOf(u));
    const steps = songs ? [[2, 420]]     // the show's song is known and isn't here: only a new song is possible
      : [[1, 240], [1, 420], [4, 240], [4, 420], [2, SEARCH_SECONDS]];
    const readTo = new Map();            // how far each one has been compared; Infinity = no use trying
    let compared = false, problem = null;
    for (const [howMany, to] of steps) {
      for (const other of near.slice(0, howMany)) {
        if ((readTo.get(other) || 0) >= to) continue;
        try {
          await Promise.all([me.extend(to, signal), other.extend(to, signal)]);
        } catch (e) {
          if (signal.aborted) throw e;
          log('could not be compared:', other.url, e.message);
          if (passing(e)) problem = e;
          readTo.set(other, Infinity);
          continue;
        }
        const same = await commonStretch(me.marks, me.count, other.marks, other.count);
        signal.throwIfAborted();
        compared = true;
        const secs = same ? same.length / PER_SECOND : 0;
        log('compared with episode', list.indexOf(other.url) + 1, 'up to', to, 's:', same && { ...span(same.a, same.length), secs });
        // Still going at the edge of what was read: read on before judging
        const cut = same && (same.a + same.length > me.count - 3 * PER_SECOND || same.b + same.length > other.count - 3 * PER_SECOND);
        const last = to >= Math.min(me.limit, other.limit);
        readTo.set(other, last ? Infinity : to);
        if (secs >= MIN_OPENING && secs <= MAX_OPENING && (!cut || last)) {
          saveSong(id, me.marks.slice(same.a, same.a + same.length));
          const hit = span(same.a, same.length);
          saveEpisode(id, url, hit);
          saveEpisode(id, other.url, span(same.b, same.length));
          return hit;
        }
      }
    }
    if (problem) throw problem;       // not every episode could be read: check again later
    if (compared) saveEpisode(id, url, { none: Date.now(), songs, by: METHOD });
    return null;
  }

  // ---------------------------------------------------------------
  // 6. Watching the player
  // ---------------------------------------------------------------
  let now = null;      // the episode on screen
  let ownSeek = -1;    // where we just jumped to, to tell our jumps from yours

  function pageEpisode() {
    const m = /^\/play\/(\d+)/.exec(W.location.pathname);
    if (!m) return null;
    const q = new URLSearchParams(W.location.search);
    const num = (k) => Math.max(0, parseInt(q.get(k), 10) || 0);
    return { id: m[1], source: num('sourceIndex'), index: num('episodeIndex') };
  }
  const playerVideo = () => doc.querySelector('[data-media-player] video');

  function follow() {
    const ep = pageEpisode();
    const key = ep ? `${ep.id}|${ep.source}|${ep.index}` : '';
    if ((now ? now.key : '') === key) return;
    if (now) now.stop.abort();
    hideNote();
    if (!ep) { now = null; return; }
    const v = playerVideo();
    // Coming from another episode, wait until the player has really changed video.
    now = { ...ep, key, stop: new AbortController(), ready: !now && !!v && v.readyState > 0, opening: null, held: false, undone: false, lastSeek: -1 };
  }

  async function start(ep) {
    ep.started = true;
    try {
      const list = await episodesOf(ep.id, ep.source);
      ep.list = list;
      const saved = store.shows[ep.id] && store.shows[ep.id].eps[list[ep.index]];
      ep.undone = !!(saved && saved.undone);
      const hit = await findOpening(ep.id, list, ep.index, ep.stop.signal, true);
      const track = tracks.get(list[ep.index]);
      if (track && track.duration) ep.duration = track.duration;
      ep.opening = hit;
      log('episode', ep.index + 1, hit ? `opening ${hit.start.toFixed(1)}-${hit.end.toFixed(1)}` : 'no opening found');
      // You jumped into the opening before it was known: leave it to you.
      if (hit && ep.lastSeek > hit.start + 2 && ep.lastSeek < hit.end) ep.held = true;
    } catch (e) {
      if (ep.stop.signal.aborted) return;
      log('could not check this episode:', e);
      ep.tries = (ep.tries || 0) + 1;
      if (passing(e) && ep.tries <= 5) setTimeout(() => { ep.started = false; }, 15000 * ep.tries);
    }
  }

  // Shortly before the end, look up the next episode's opening, so it's ready.
  function prepareNext(ep) {
    ep.prepared = true;
    if (!ep.list || !ep.list[ep.index + 1]) return;
    findOpening(ep.id, ep.list, ep.index + 1, ep.stop.signal, false).catch(() => {});
  }

  function tick() {
    follow();
    if (note && !note.host.isConnected) hideNote();    // the site rebuilt its player
    const ep = now, v = ep && playerVideo();
    if (!v || !ep.ready || v.readyState < 1) return;
    if (!ep.started) { if (v.duration > 0 && v.duration <= LONGEST_EPISODE) start(ep); else return; }
    const t = v.currentTime, op = ep.opening;
    if (!ep.prepared && v.duration - t < 150 && t > 300) prepareNext(ep);
    if (!op || op.end > v.duration || (ep.duration && Math.abs(ep.duration - v.duration) > 5)) return;

    const inside = t >= op.start && t < op.end - 3;
    if (!inside) {
      if (t < op.start || t > op.end) ep.held = false;
      if (note && note.kind === 'offer') hideNote();
      return;
    }
    if (v.seeking) return;
    if (store.auto && !ep.undone && !ep.held) {
      if (v.paused) return;
      const back = t;
      jump(v, op.end);
      showNote('done', 'Opening skipped', 'Undo', () => {
        ep.undone = true;
        saveEpisode(ep.id, ep.list[ep.index], { ...op, undone: true });
        jump(v, back);
      }, 10000);
    } else if (!note) {
      showNote('offer', '', 'Skip opening', () => jump(v, op.end));
    }
  }

  function jump(v, to) {
    ownSeek = to;
    v.currentTime = to;
  }

  const isPlayer = (e) => e.target && e.target === playerVideo();
  doc.addEventListener('seeking', (e) => {
    if (!isPlayer(e) || !now) return;
    const to = e.target.currentTime;
    if (Math.abs(to - ownSeek) < 0.5) { ownSeek = -1; return; }
    now.lastSeek = to;
    const op = now.opening;
    if (op) now.held = to > op.start + 2 && to < op.end;
  }, true);
  doc.addEventListener('loadedmetadata', (e) => {
    follow();
    if (now && isPlayer(e)) now.ready = true;
  }, true);
  W.setInterval(tick, 250);

  // ---------------------------------------------------------------
  // 7. The small message in the corner of the player
  // ---------------------------------------------------------------
  const CSS = `
    :host { all: initial; position: absolute; left: 16px; bottom: 84px; z-index: 2147483000; cursor: default; }
    :host([data-theme="light"]) { --card: #fff; --border: #e6e8f0; --text: #252738; --primary: #ef4470; }
    :host([data-theme="dark"]) { --card: #1e1e1e; --border: #333; --text: #ededed; --primary: #d9325c; }
    .note { display: flex; align-items: center; gap: 12px; padding: 6px 6px 6px 14px; color: var(--text);
      font: 14px/1.4 "Noto Sans Variable", "Noto Sans", system-ui, sans-serif;
      background: var(--card); border: 1px solid var(--border); border-radius: .75rem;
      box-shadow: 0 8px 24px rgba(0, 0, 0, .35); animation: in .15s ease-out; }
    .note.offer { padding: 0; border: 0; }
    @keyframes in { from { opacity: 0; transform: translateY(4px); } }
    @media (prefers-reduced-motion: reduce) { .note { animation: none; } }
    button { font: inherit; font-weight: 600; color: #fff; background: var(--primary); border: 0;
      border-radius: .6rem; padding: 6px 14px; cursor: pointer; }
    .offer button { padding: 9px 16px; border-radius: .75rem; }
    button:hover { filter: brightness(1.08); }
    button:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }`;
  let note = null;

  function hideNote() {
    if (!note) return;
    clearTimeout(note.timer);
    note.host.remove();
    note = null;
  }
  function showNote(kind, text, label, act, ms) {
    hideNote();
    const player = doc.querySelector('[data-media-player]');   // inside it, so it shows in full screen too
    if (!player) return;
    const host = doc.createElement('div');
    host.dataset.theme = doc.documentElement.classList.contains('dark') ? 'dark' : 'light';
    const root = host.attachShadow({ mode: 'open' });
    const style = doc.createElement('style');
    style.textContent = CSS;
    const box = doc.createElement('div');
    box.className = `note ${kind}`;
    box.setAttribute('role', 'status');
    if (text) { const s = doc.createElement('span'); s.textContent = text; box.append(s); }
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', () => { hideNote(); act(); });
    box.append(button);
    root.append(style, box);
    // Clicks here must not also pause the video or toggle full screen.
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'dblclick']) {
      host.addEventListener(type, (e) => e.stopPropagation());
    }
    for (const type of ['keydown', 'keyup']) {
      host.addEventListener(type, (e) => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); });
    }
    player.append(host);
    note = { kind, host, timer: ms ? setTimeout(hideNote, ms) : 0 };
  }

  // ---------------------------------------------------------------
  // 8. Violentmonkey menu
  // ---------------------------------------------------------------
  if (typeof GM_registerMenuCommand !== 'undefined') {
    GM_registerMenuCommand('Automatic skipping: turn on / off', () => {
      save((s) => { s.auto = !s.auto; });
      W.alert(store.auto ? 'Openings are now skipped automatically.' : 'Automatic skipping is off. A "Skip opening" button appears during openings instead.');
    });
    GM_registerMenuCommand("Forget this show's opening and look again", () => {
      const ep = pageEpisode();
      if (!ep) return;
      save((s) => { delete s.shows[ep.id]; });
      if (now) now.stop.abort();
      hideNote();
      now = null;
      follow();
    });
  }
})();
