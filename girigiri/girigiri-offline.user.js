// ==UserScript==
// @name         GiriGiri (Watch Offline)
// @namespace    linze.userscripts
// @version      1.0
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-offline.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-offline.user.js
// @description  Puts a download button on every episode on ani.girigirilove.com and saves episodes as normal .mp4 files in a folder you choose. A Downloaded button at the top of the site lists them and plays them from the folder. The folder also gets a page called "Watch offline.html" that lists and plays everything with no internet at all.
// @match        *://ani.girigirilove.com/*
// @run-at       document-end
// @noframes
// @grant        none
// @inject-into  content
// ==/UserScript==

/* How it works
   - Older shows are one .mp4 per episode, which is downloaded in 2 MB parts. Newer
     shows are a playlist of a few hundred short .ts pieces, which are downloaded and
     then put into one .mp4 (the picture and sound are copied, not re-encoded, so
     nothing is lost).
   - Parts that have arrived are kept in the site's storage in Chrome until the episode
     is complete, so a download carries on where it stopped after closing the tab or
     losing the connection. The finished file is then written to your folder and the
     parts are deleted.
   - Downloads run in one tab at a time and only while a tab of the site is open.
     While you watch something on the site they slow down or wait, so it doesn't freeze.
   - The list of saved episodes lives in the folder itself, inside "Watch offline.html".
     Choosing the same folder again (after clearing Chrome's data, say) brings it back.
   - It runs separately from the page's own code ("inject-into content"), so the other
     GiriGiri scripts don't see its downloads and it doesn't touch the site's player.
   Choosing a folder needs Chrome or Edge. */

(function () {
  'use strict';

  const API = 'https://m3u8.girigirilove.com/api.php/Vod/get_detail?vod_id=';
  const COVERS = 'https://jpg.girigirilove.com/';
  const PAGE = 'Watch offline.html';
  const PAGE_VERSION = 1;          // raise when the offline page changes, so folders get the new one
  const DOWNLOADS = 6;             // at the same time
  const DOWNLOADS_WATCHING = 2;    // while a video is playing on the site
  const PART = 2 * 1048576;        // .mp4 files are downloaded in parts of this size
  const SILENT_MS = 30000;         // give up on a download that sends nothing for this long

  const sleep = (ms, signal) => new Promise((r) => {
    const t = setTimeout(r, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true });
  });
  const warn = (...a) => console.warn('[GiriGiri Offline]', ...a);

  // ---------------------------------------------------------------
  // 1. What is remembered (IndexedDB)
  //    eps    one record per episode, by video address. state: queued, downloading,
  //           paused, error, ready (downloaded, waiting for the folder), saving, done
  //    plans  what has to be downloaded for an episode
  //    parts  what has arrived, by [episode, number]
  //    kv     the chosen folder
  // ---------------------------------------------------------------
  let opening = null;
  function openDb() {
    return opening = opening || new Promise((ok, bad) => {
      const r = indexedDB.open('ggOffline', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('eps', { keyPath: 'id' });
        r.result.createObjectStore('plans');
        r.result.createObjectStore('parts');
        r.result.createObjectStore('kv');
      };
      r.onsuccess = () => {
        r.result.onclose = r.result.onversionchange = () => { r.result.close(); opening = null; };
        ok(r.result);
      };
      r.onerror = () => { opening = null; bad(r.error); };
    });
  }
  const asked = (r) => new Promise((ok, bad) => { r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
  // Runs fn on the stores in one transaction and waits until it is really on disk
  async function tx(stores, mode, fn) {
    const t = (await openDb()).transaction(stores, mode);
    const over = new Promise((ok, bad) => {
      t.oncomplete = ok;
      t.onabort = t.onerror = () => bad(t.error || new DOMException('storage failed', 'AbortError'));
    });
    over.catch(() => {});
    let out;
    try { out = await fn(...stores.map((s) => t.objectStore(s))); }
    catch (e) { try { t.abort(); } catch (x) { /* already over */ } throw t.error || e; }
    await over;
    return out;
  }
  const partsOf = (id) => IDBKeyRange.bound([id, 0], [id, Infinity]);
  const getKv = (k) => tx(['kv'], 'readonly', (kv) => asked(kv.get(k)));

  // Change one episode. fn gets the stored record and returns the new one, or nothing to
  // leave it alone (it may have been paused or removed in another tab meanwhile).
  function patch(id, fn) {
    return tx(['eps'], 'readwrite', async (eps) => {
      const old = await asked(eps.get(id));
      const now = old && fn(old);
      if (now) eps.put(now);
      return now || null;
    });
  }

  // ---------------------------------------------------------------
  // 2. Tabs keep each other up to date
  // ---------------------------------------------------------------
  const channel = new BroadcastChannel('ggOffline');
  const tell = (m) => { channel.postMessage(m); hear(m); };   // every tab, this one included
  channel.onmessage = (e) => hear(e.data);

  let eps = new Map();            // id -> record
  const live = new Map();         // id -> { bytes, share, speed, note } while downloading
  let folder = null;              // the chosen folder
  let access = 'none';            // none (not chosen), prompt (Chrome wants a click), granted

  function hear(m) {
    if (m.type === 'live') { live.set(m.id, m); draw(); }
    if (m.type === 'change') refresh();
    if (m.type === 'stop' && current && (m.id === current.id || m.id === '*')) current.ctl.abort();
    if (m.type === 'go') wakeUp();
    if (m.type === 'watching') { lastWatching = Date.now(); if (m.low) lastLow = Date.now(); }
  }

  let refreshing = null, again = false;
  function refresh() {
    if (refreshing) { again = true; return refreshing; }
    return refreshing = (async () => {
      do {
        again = false;
        try {
          const [list, dir] = await tx(['eps', 'kv'], 'readonly', (e, kv) => Promise.all([asked(e.getAll()), asked(kv.get('folder'))]));
          eps = new Map(list.map((e) => [e.id, e]));
          for (const id of live.keys()) if (!eps.has(id) || eps.get(id).state !== 'downloading') live.delete(id);
          folder = dir || null;
          access = folder ? await folder.queryPermission({ mode: 'readwrite' }) : 'none';
          if (access === 'denied') access = 'prompt';
        } catch (e) { warn(e); }
      } while (again);
      refreshing = null;
      draw();
    })();
  }

  // ---------------------------------------------------------------
  // 3. The folder
  //    The list of saved episodes is kept as data inside the offline page:
  //    { shows: { [show number]: { name, cover } }, eps: [records] }
  // ---------------------------------------------------------------
  const safeName = (s) => (String(s).replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ')
    .trim().replace(/^[.~]+|[. ]+$/g, '').slice(0, 90).trim()) || 'Untitled';
  async function dirAt(names, create) {
    let d = folder;
    for (const n of names) d = await d.getDirectoryHandle(n, { create: !!create });
    return d;
  }
  const fileAt = async (path) => (await (await dirAt(path.slice(0, -1))).getFileHandle(path[path.length - 1])).getFile();
  async function writeFile(dir, name, fill) {
    const out = await (await dir.getFileHandle(name, { create: true })).createWritable();
    try { await fill(out); await out.close(); }
    catch (e) { try { await out.abort(); } catch (x) { /* already closed */ } throw e; }
  }

  async function readList() {
    let text;
    try { text = await (await folder.getFileHandle(PAGE)).getFile().then((f) => f.text()); }
    catch (e) { if (e.name === 'NotFoundError') return null; throw e; }
    try {
      const m = /<script id="gg-data" type="application\/json">([\s\S]*?)<\/script>/.exec(text);
      const list = JSON.parse(m[1]);
      return Array.isArray(list.eps) && list.shows ? list : null;
    } catch (e) { return null; }
  }

  // Change the list in the folder and copy the result to every tab. The folder is asked
  // each time, since another tab or computer may have changed it. When its page is gone
  // the list is rebuilt from what this browser remembers, unless the folder is new.
  function editList(change, isNew) {
    return navigator.locks.request('ggOffline.list', async () => {
      const old = await readList();
      let list = old;
      if (!list) {
        list = { shows: {}, eps: [] };
        if (!isNew) {
          list.shows = (await getKv('shows')) || {};
          list.eps = (await tx(['eps'], 'readonly', (s) => asked(s.getAll()))).filter((e) => e.state === 'done');
        }
      }
      if (change) await change(list);
      const used = new Set(list.eps.map((e) => String(e.vod)));
      for (const k of Object.keys(list.shows)) if (!used.has(k)) delete list.shows[k];
      if (!old || change || old.version !== PAGE_VERSION) {
        const html = offlinePage(list);
        await writeFile(folder, PAGE, (out) => out.write(html));
      }
      await tx(['eps', 'kv', 'parts', 'plans'], 'readwrite', async (s, kv, parts, plans) => {
        const keep = new Set(list.eps.map((e) => e.id));
        for (const e of await asked(s.getAll())) if (e.state === 'done' && !keep.has(e.id)) s.delete(e.id);
        for (const e of list.eps) { s.put({ ...e, state: 'done' }); parts.delete(partsOf(e.id)); plans.delete(e.id); }
        kv.put(list.shows, 'shows');
      });
      tell({ type: 'change' });
    });
  }

  // Forget episodes whose file was deleted or moved outside the site
  async function checkFiles() {
    if (access !== 'granted') return;
    const gone = new Set();
    const list = await readList();
    for (const e of list ? list.eps : []) {
      try { await fileAt(e.path); } catch (x) { if (x.name === 'NotFoundError') gone.add(e.id); }
    }
    if (gone.size || !list) await editList((l) => { l.eps = l.eps.filter((e) => !gone.has(e.id)); });
    else await editList(null);
  }

  async function chooseFolder() {
    if (typeof window.showDirectoryPicker !== 'function') {
      ui.say("This browser can't save into a folder. Use Chrome or Edge.");
      return;
    }
    let dir;
    try { dir = await window.showDirectoryPicker({ id: 'gg-offline', mode: 'readwrite', startIn: 'videos' }); }
    catch (e) { if (e.name !== 'AbortError') { warn(e); ui.say(`Chrome didn't open that folder: ${e.message}`); } return; }
    const same = folder && await folder.isSameEntry(dir).catch(() => false);
    await tx(['kv'], 'readwrite', (kv) => { kv.put(dir, 'folder'); });
    folder = dir; access = 'granted';
    try { await editList(null, !same); }
    catch (e) { warn(e); ui.say(`Couldn't write to that folder: ${e.message}`); }
    folderReady();
  }
  // Chrome may want a click before a page may use the folder again
  async function allowFolder() {
    if (!folder) return chooseFolder();
    if (await folder.requestPermission({ mode: 'readwrite' }) !== 'granted') return refresh();
    access = 'granted';
    try { await checkFiles(); }
    catch (e) { warn(e); if (e.name === 'NotFoundError') ui.say('That folder is gone. Choose it again with "Change folder".'); }
    folderReady();
  }
  function folderReady() { tell({ type: 'change' }); tell({ type: 'go' }); }

  // ---------------------------------------------------------------
  // 4. Downloading (in one tab at a time)
  // ---------------------------------------------------------------
  let current = null;             // { id, ctl } in the tab that downloads
  let lastWatching = 0, lastLow = 0;
  let wake = null;
  function wakeUp() { if (wake) wake(); }
  const pokes = () => new Promise((r) => { wake = r; setTimeout(r, 60000); });
  window.addEventListener('online', () => tell({ type: 'go' }));

  class Refused extends Error {}       // trying again won't help
  const isOffline = (e) => e.name === 'TypeError' || e.name === 'TimeoutError' || e.name === 'NetworkError' || e.busy;

  // One request, read as it arrives. Gives up when nothing comes for a while.
  async function get(url, signal, range, onBytes) {
    const ctl = new AbortController();
    const stop = () => ctl.abort(signal.reason);
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop);
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(new DOMException('no answer', 'TimeoutError')), SILENT_MS); };
    let got = 0;
    try {
      alive();
      const res = await fetch(url, {
        signal: ctl.signal, priority: 'low',
        headers: range ? { Range: `bytes=${range[0]}-${range[1]}` } : {}
      });
      if (res.status === 429 || res.status >= 500) throw Object.assign(new Error(`server busy (${res.status})`), { busy: true });
      if (!res.ok) throw new Refused(res.status === 404 ? 'The site no longer has this video.' : `The site refused the download (${res.status}).`);
      if (range && res.status !== 206) throw new Refused("The site didn't send the part that was asked for.");
      const parts = [];
      const reader = res.body.getReader();
      for (;;) {
        alive();
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value);
        got += value.length;
        if (onBytes) onBytes(value.length);
      }
      const total = /\/(\d+)$/.exec(res.headers.get('content-range') || '');
      return { parts, size: got, total: total ? +total[1] : 0 };
    } catch (e) {
      if (onBytes && got) onBytes(-got);
      throw e;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
    }
  }

  // Bytes from..to. The .mp4 server sometimes stops early with a normal answer, so
  // keep asking for the rest.
  async function getRange(url, signal, from, to, onBytes) {
    const parts = [];
    let total = 0;
    for (let at = from; at <= to;) {
      const r = await get(url, signal, [at, to], onBytes);
      if (!r.size || r.size > to - at + 1) throw new Refused('The site sent the wrong amount of data.');
      parts.push(...r.parts);
      at += r.size;
      total = r.total;
    }
    return { parts, total };
  }

  async function makePlan(ep, signal) {
    if (!/\.m3u8(\?|$)/i.test(ep.id)) {
      const { total } = await get(ep.id, signal, [0, 15]);
      if (!total) throw new Refused("The site doesn't say how big this video is.");
      return { kind: 'mp4', size: total, count: Math.ceil(total / PART) };
    }
    let url = ep.id, text = '';
    for (let i = 0; i < 3; i++) {
      const r = await get(url, signal);
      text = await new Blob(r.parts).text();
      if (!/#EXT-X-STREAM-INF/.test(text)) break;
      // A list of qualities: take the best one
      let best = -1, next = '';
      const lines = text.split(/\r?\n/);
      lines.forEach((l, n) => {
        const bw = /^#EXT-X-STREAM-INF:.*?BANDWIDTH=(\d+)/.exec(l);
        const at = bw && lines.slice(n + 1).find((x) => x && x[0] !== '#');
        if (at && +bw[1] > best) { best = +bw[1]; next = at; }
      });
      if (!next) break;
      url = new URL(next, url).href;
    }
    if (/#EXT-X-KEY:(?!METHOD=NONE)|#EXT-X-SESSION-KEY/.test(text)) throw new Refused("This video is protected, so it can't be saved.");
    if (/#EXT-X-(MAP|BYTERANGE)/.test(text) || !/#EXT-X-ENDLIST/.test(text)) throw new Refused("This kind of video can't be saved.");
    const segs = [];
    let dur = 0, jump = false;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith('#EXTINF:')) dur = parseFloat(line.slice(8)) || 0;
      else if (line.startsWith('#EXT-X-DISCONTINUITY') && !line.startsWith('#EXT-X-DISCONTINUITY-')) jump = true;
      else if (line && line[0] !== '#') { segs.push({ url: new URL(line, url).href, dur, jump }); jump = false; }
    }
    if (!segs.length) throw new Refused('The site sent an empty video.');
    return { kind: 'hls', segs, count: segs.length };
  }

  async function download(ep, stopped) {
    const { id } = ep;
    // Stops everything below when you pause, or when one part fails
    const all = new AbortController();
    const signal = all.signal;
    if (stopped.aborted) all.abort(stopped.reason);
    stopped.addEventListener('abort', () => all.abort(stopped.reason), { once: true });
    const show = { type: 'live', id, bytes: 0, size: 0, share: 0, speed: 0, note: '' };
    // Keeps trying for as long as it takes when the connection or the server is the problem
    const patiently = async (job) => {
      for (let n = 0; ; n++) {
        signal.throwIfAborted();
        try { const r = await job(); show.note = ''; return r; }
        catch (e) {
          if (signal.aborted) throw signal.reason;
          if (!isOffline(e)) throw e;
          show.note = navigator.onLine ? 'The site is slow to answer, trying again' : 'Waiting for the internet';
          await Promise.race([sleep(Math.min(30000, 1500 * 2 ** n), signal),
            new Promise((r) => window.addEventListener('online', r, { once: true, signal }))]);
        }
      }
    };

    let plan = await tx(['plans'], 'readonly', (p) => asked(p.get(id)));
    if (!plan) {
      plan = await patiently(() => makePlan(ep, signal));
      await tx(['plans'], 'readwrite', (p) => { p.put(plan, id); });
    }
    const have = new Set((await tx(['parts'], 'readonly', (p) => asked(p.getAllKeys(partsOf(id))))).map((k) => k[1]));
    const todo = [];
    for (let i = 0; i < plan.count; i++) if (!have.has(i)) todo.push(i);

    const length = (i) => plan.kind === 'hls' ? plan.segs[i].dur || 1 : Math.min(PART, plan.size - i * PART);
    let whole = 0, ready = 0;
    for (let i = 0; i < plan.count; i++) { whole += length(i); if (have.has(i)) ready += length(i); }
    let stored = ep.bytes || 0, coming = 0, came = 0;

    const speeds = [];
    const report = () => {
      const now = Date.now();
      speeds.push([now, came]);
      while (speeds.length > 2 && now - speeds[0][0] > 8000) speeds.shift();
      show.speed = now > speeds[0][0] ? (came - speeds[0][1]) / (now - speeds[0][0]) * 1000 : 0;
      show.bytes = stored + coming;
      show.size = plan.kind === 'mp4' ? plan.size : ready ? stored * whole / ready : 0;
      show.share = show.size ? Math.min(1, show.bytes / show.size) : 0;
      tell({ ...show });
    };
    const timer = setInterval(report, 1000);
    report();

    let running = 0;
    const allowed = () => Date.now() - lastLow < 5000 ? 0 : Date.now() - lastWatching < 5000 ? DOWNLOADS_WATCHING : DOWNLOADS;
    const worker = async () => {
      while (todo.length) {
        while (running >= allowed()) { signal.throwIfAborted(); await sleep(300, signal); }
        if (!todo.length) return;
        const i = todo.shift();
        running++;
        try {
          let mine = 0;
          const count = (n) => { mine += n; coming += n; if (n > 0) came += n; };
          const got = await patiently(async () => {
            const at = i * PART;
            const r = plan.kind === 'hls'
              ? await get(plan.segs[i].url, signal, null, count)
              : await getRange(id, signal, at, at + length(i) - 1, count).catch((e) => { coming -= mine; mine = 0; throw e; });
            if (plan.kind === 'mp4' && r.total && r.total !== plan.size) throw Object.assign(new Refused('The site replaced this video.'), { changed: true });
            return r;
          });
          const blob = new Blob(got.parts);
          if (!blob.size) throw new Refused('The site sent an empty piece of video.');
          const still = await tx(['eps', 'parts'], 'readwrite', async (s, p) => {
            const rec = await asked(s.get(id));
            if (!rec || rec.state !== 'downloading') return false;      // paused or removed
            p.put(blob, [id, i]);
            s.put({ ...rec, bytes: (rec.bytes || 0) + blob.size });
            return true;
          });
          coming -= mine;
          if (!still) throw new DOMException('stopped', 'AbortError');
          stored += blob.size;
          ready += length(i);
        } finally { running--; }
      }
    };
    try {
      const jobs = Array.from({ length: DOWNLOADS }, () => worker().catch((e) => { todo.length = 0; all.abort(e); throw e; }));
      const ends = await Promise.allSettled(jobs);
      const bad = ends.find((r) => r.status === 'rejected');
      if (bad) throw signal.reason || bad.reason;
    } finally { clearInterval(timer); }
  }

  async function saveToFolder(ep) {
    const { id } = ep;
    const plan = await tx(['plans'], 'readonly', (p) => asked(p.get(id)));
    const part = async (i) => {
      const b = await tx(['parts'], 'readonly', (p) => asked(p.get([id, i])));
      if (!b) throw Object.assign(new Error('part missing'), { missing: true });
      return b;
    };
    const list = (await readList()) || { eps: [] };
    const taken = new Set(list.eps.filter((e) => e.id !== id).map((e) => e.path.join('/')));
    const dirName = safeName(ep.show);
    const base = safeName(ep.show) + ' - ' + safeName(ep.name) + (ep.several ? ` [${safeName(ep.source)}]` : '');
    let name = base + '.mp4';
    for (let n = 2; taken.has(dirName + '/' + name); n++) name = `${base} (${n}).mp4`;
    const dir = await dirAt([dirName], true);
    let size = 0, dur = 0;
    await writeFile(dir, name, async (out) => {
      if (plan.kind === 'mp4') {
        for (let i = 0; i < plan.count; i++) { const b = await part(i); await out.write(b); size += b.size; }
        if (size !== plan.size) throw Object.assign(new Error('wrong size'), { missing: true });
      } else {
        const r = await tsToMp4(plan.segs, async (i) => new Uint8Array(await (await part(i)).arrayBuffer()), out);
        size = r.size; dur = r.duration;
      }
    });
    const cover = [dirName, 'cover.jpg'];
    if (!await fileAt(cover).then((f) => f.size > 0, () => false)) {
      const picture = await still(await fileAt([dirName, name])).catch(() => null);
      if (picture) await writeFile(dir, cover[1], (out) => out.write(picture));
    }
    await editList((l) => {
      l.shows[ep.vod] = { name: ep.show, cover, pic: ep.pic };
      l.eps = l.eps.filter((e) => e.id !== id);
      l.eps.push({
        id, vod: ep.vod, show: ep.show, name: ep.name, order: ep.order, source: ep.source, several: ep.several,
        path: [dirName, name], size, dur, savedAt: Date.now()
      });
    });
  }

  // A picture from the episode, for the offline page. (The site's picture server lets
  // pages show its covers but not save them.)
  async function still(file) {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    const on = (type) => new Promise((ok, bad) => {
      v.addEventListener(type, ok, { once: true });
      v.addEventListener('error', () => bad(v.error), { once: true });
      setTimeout(() => bad(new Error('too slow')), 10000);
    });
    try {
      v.muted = true; v.preload = 'auto';
      const loaded = on('loadeddata');
      v.src = url;
      await loaded;
      const c = document.createElement('canvas');
      c.width = 300; c.height = 450;
      const g = c.getContext('2d', { willReadFrequently: true });
      for (const at of [0.3, 0.42, 0.55, 0.68]) {
        const there = on('seeked');
        v.currentTime = v.duration * at;
        await there;
        const w = Math.min(v.videoWidth, v.videoHeight * 2 / 3), h = Math.min(v.videoHeight, v.videoWidth * 1.5);
        g.drawImage(v, (v.videoWidth - w) / 2, (v.videoHeight - h) / 2, w, h, 0, 0, 300, 450);
        // Not a black or nearly black moment
        const d = g.getImageData(0, 0, 300, 450).data;
        let light = 0;
        for (let i = 0; i < d.length; i += 400) light += d[i] + d[i + 1] + d[i + 2];
        if (light / (d.length / 400) / 3 > 50) break;
      }
      return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    } finally { v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); }
  }

  const byTurn = (a, b) => a.turn - b.turn;
  async function nextJob() {
    await refresh();
    const list = [...eps.values()].sort(byTurn);
    if (access === 'granted') {
      const r = list.find((e) => e.state === 'ready' || e.state === 'saving');
      if (r) return r;
    }
    return list.find((e) => e.state === 'downloading') || list.find((e) => e.state === 'queued');
  }

  async function work() {
    for (;;) {
      const idle = pokes();
      let ep = null;
      try { ep = await nextJob(); } catch (e) { warn(e); }
      if (!ep) { await idle; continue; }
      const { id } = ep;
      const ctl = new AbortController();
      current = { id, ctl };
      try {
        if (ep.state === 'queued' || ep.state === 'downloading') {
          ep = await patch(id, (e) => /queued|downloading/.test(e.state) && { ...e, state: 'downloading', error: '' });
          if (!ep) continue;
          tell({ type: 'change' });
          await download(ep, ctl.signal);
          await patch(id, (e) => e.state === 'downloading' && { ...e, state: 'ready' });
        } else {
          ep = await patch(id, (e) => /ready|saving/.test(e.state) && { ...e, state: 'saving' });
          if (!ep) continue;
          tell({ type: 'change' });
          await saveToFolder(ep);
        }
      } catch (e) {
        if (!ctl.signal.aborted) await failed(ep || { id }, e).catch(warn);
      } finally {
        current = null;
        live.delete(id);
        tell({ type: 'change' });
      }
    }
  }

  async function failed(ep, e) {
    if (e.name === 'AbortError' && ep.state !== 'saving') return;         // paused or removed
    warn(ep.show, ep.name, e);
    if (e.changed || e.missing) {
      // Start this episode over, once
      await tx(['eps', 'parts', 'plans'], 'readwrite', async (s, parts, plans) => {
        const rec = await asked(s.get(ep.id));
        if (!rec) return;
        parts.delete(partsOf(ep.id)); plans.delete(ep.id);
        s.put({ ...rec, bytes: 0, again: true, state: rec.again ? 'error' : 'queued', error: 'The download got damaged. Try again.' });
      });
      return;
    }
    if (ep.state === 'saving' && (e.name === 'NotAllowedError' || e.name === 'NotFoundError')) {
      // The folder was moved or deleted, or Chrome took the permission back
      const allowed = await folder.queryPermission({ mode: 'readwrite' }) === 'granted';
      await patch(ep.id, (r) => ({ ...r, state: allowed ? 'error' : 'ready', error: "Couldn't find the folder. Choose it again, then try again." }));
      return;
    }
    const text = e.name === 'QuotaExceededError' ? 'The disk is full. Make some space, then try again.'
      : e instanceof Refused ? e.message
      : `Something went wrong (${e.message}).`;
    await patch(ep.id, (r) => ({ ...r, state: 'error', error: text }));
  }

  // ---------------------------------------------------------------
  // 5. Putting .ts pieces into one .mp4 without re-encoding
  // ---------------------------------------------------------------
  // segs: [{ dur, jump }], read(i) gives piece i, out is a file being written
  async function tsToMp4(segs, read, out) {
    const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
    const join = (list) => {
      if (list.length === 1) return list[0];
      let n = 0;
      for (const p of list) n += p.length;
      const b = new Uint8Array(n);
      n = 0;
      for (const p of list) { b.set(p, n); n += p.length; }
      return b;
    };
    const video = { pid: -1, size: [], dts: [], cts: [], key: [], chunks: [], sps: null, pps: null };
    const audio = { pid: -1, size: [], time: [], chunks: [], config: null, rate: 0, ch: 0, clock: 0, first: 0, rest: new Uint8Array(0) };
    let pmt = -1, shift = 0, last = null;
    const pending = new Map();       // pid -> { data: [], pts, dts }
    let vOut = [], aOut = [];

    // Times are 33 bits at 90 kHz and start again after 26 hours
    const unwrap = (t) => {
      if (last !== null) while (t < last - 4294967296) t += 8589934592;
      last = Math.max(last === null ? t : last, t);
      return t;
    };

    function videoFrame(pes) {
      if (pes.dts === null) return;
      const b = join(pes.data);
      // Find the start codes (00 00 01)
      const at = [];
      for (let i = 0; i + 2 < b.length;) {
        if (b[i + 2] > 1) i += 3;
        else if (b[i] === 0 && b[i + 1] === 0 && b[i + 2] === 1) { at.push(i); i += 3; }
        else i++;
      }
      const keep = [];
      let size = 0, key = false, picture = false;
      const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
      at.forEach((from, n) => {
        let to = n + 1 < at.length ? at[n + 1] : b.length;
        while (to > from + 3 && b[to - 1] === 0) to--;
        if (to <= from + 3) return;
        const nal = b.subarray(from + 3, to), type = nal[0] & 31;
        if (type === 9 || type === 12) return;
        if (type === 7) { video.sps = video.sps || nal.slice(); if (same(nal, video.sps)) return; }
        if (type === 8) { video.pps = video.pps || nal.slice(); if (same(nal, video.pps)) return; }
        if (type === 5) key = true;
        if (type >= 1 && type <= 5) picture = true;
        keep.push(nal);
        size += 4 + nal.length;
      });
      if (!picture) return;
      const frame = new Uint8Array(size);
      let p = 0;
      for (const nal of keep) {
        frame[p] = nal.length >>> 24; frame[p + 1] = nal.length >>> 16; frame[p + 2] = nal.length >>> 8; frame[p + 3] = nal.length;
        frame.set(nal, p + 4);
        p += 4 + nal.length;
      }
      // Times must go up, also where the source has a small hiccup
      const n = video.dts.length;
      const dts = n ? Math.max(pes.dts, video.dts[n - 1] + 1) : pes.dts;
      video.size.push(size); video.dts.push(dts); video.cts.push(Math.max(0, pes.pts - dts)); video.key.push(key);
      vOut.push(frame);
    }

    function sound(pes) {
      const fresh = !audio.rest.length;
      const b = fresh ? join(pes.data) : join([audio.rest, ...pes.data]);
      let p = 0;
      if (fresh && pes.pts !== null) {
        if (!audio.size.length) audio.first = audio.clock = pes.pts;
        // A gap in the sound: the frame before it lasts longer, so picture and sound stay together
        else if (pes.pts - audio.clock > 4500) {
          audio.time[audio.time.length - 1] += Math.round((pes.pts - audio.clock) * audio.rate / 90000);
          audio.clock = pes.pts;
        }
      }
      while (p + 7 <= b.length) {
        if (b[p] !== 0xff || (b[p + 1] & 0xf6) !== 0xf0) { p++; continue; }
        const len = ((b[p + 3] & 3) << 11) | (b[p + 4] << 3) | (b[p + 5] >> 5);
        const head = b[p + 1] & 1 ? 7 : 9;
        if (len <= head) { p++; continue; }
        if (p + len > b.length) break;
        if (!audio.config) {
          const type = (b[p + 2] >> 6) + 1, idx = (b[p + 2] >> 2) & 15;
          audio.ch = ((b[p + 2] & 1) << 2) | (b[p + 3] >> 6);
          audio.rate = RATES[idx];
          if (!audio.rate) throw new Refused("The sound of this video can't be saved.");
          audio.config = [(type << 3) | (idx >> 1), ((idx & 1) << 7) | (audio.ch << 3)];
        }
        aOut.push(b.slice(p + head, p + len));
        audio.size.push(len - head);
        audio.time.push(1024);
        audio.clock += 1024 * 90000 / audio.rate;
        p += len;
      }
      audio.rest = b.slice(p);
    }

    function finish(pid) {
      const pes = pending.get(pid);
      pending.delete(pid);
      if (!pes || !pes.data.length) return;
      if (pid === video.pid) videoFrame(pes); else sound(pes);
    }
    const stamp = (b, p) => (b[p] & 14) * 536870912 + (b[p + 1] << 22) + ((b[p + 2] & 254) << 14) + (b[p + 3] << 7) + (b[p + 4] >> 1);

    // expected: where this piece should begin, when the times start over here
    function piece(b, expected) {
      let at = 0;
      while (at + 188 < b.length && !(b[at] === 0x47 && b[at + 188] === 0x47)) at++;
      let settle = expected !== null;
      for (; at + 188 <= b.length; at += 188) {
        if (b[at] !== 0x47) continue;
        const pid = ((b[at + 1] & 31) << 8) | b[at + 2], starts = b[at + 1] & 64, kind = (b[at + 3] >> 4) & 3;
        if (!(kind & 1)) continue;
        let p = at + 4 + (kind & 2 ? 1 + b[at + 4] : 0);
        const end = at + 188;
        if (p >= end) continue;
        if (pid === 0 && starts) {
          p += 1 + b[p];
          pmt = ((b[p + 10] & 31) << 8) | b[p + 11];
        } else if (pid === pmt && starts) {
          p += 1 + b[p];
          const stop = Math.min(end, p + 3 + (((b[p + 1] & 15) << 8) | b[p + 2]) - 4);
          let v = -1, a = -1;
          for (let q = p + 12 + (((b[p + 10] & 15) << 8) | b[p + 11]); q + 5 <= stop; q += 5 + (((b[q + 3] & 15) << 8) | b[q + 4])) {
            const id = ((b[q + 1] & 31) << 8) | b[q + 2];
            if (b[q] === 0x1b && v < 0) v = id;
            else if (b[q] === 0x0f && a < 0) a = id;
            else if (b[q] === 0x24) throw new Refused("This kind of video (HEVC) can't be saved yet.");
          }
          if (v >= 0 && v !== video.pid) { finish(video.pid); video.pid = v; }
          if (a >= 0 && a !== audio.pid) { finish(audio.pid); audio.pid = a; }
        } else if (pid === video.pid || pid === audio.pid) {
          if (starts) {
            finish(pid);
            const pes = { data: [], pts: null, dts: null };
            pending.set(pid, pes);
            if (b[p] === 0 && b[p + 1] === 0 && b[p + 2] === 1) {
              const flags = b[p + 7];
              if (flags & 128) {
                let pts = stamp(b, p + 9), dts = (flags & 192) === 192 ? stamp(b, p + 14) : pts;
                if (dts > pts + 4294967296) pts += 8589934592;     // started again between the two
                if (settle) { settle = false; last = null; shift = expected - dts; }
                const t = unwrap(dts + shift);
                pes.pts = t + (pts - dts); pes.dts = t;
              }
              p += 9 + b[p + 8];
            }
          }
          const pes = pending.get(pid);
          if (pes && p < end) pes.data.push(b.subarray(p, end));
        }
      }
    }

    const u32 = (...v) => { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint32(i * 4, x)); return b; };
    const u16 = (...v) => { const b = new Uint8Array(v.length * 2), d = new DataView(b.buffer); v.forEach((x, i) => d.setUint16(i * 2, x)); return b; };
    const str = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
    const box = (type, ...parts) => {
      const body = parts.map((x) => x instanceof Uint8Array ? x : Uint8Array.from(x));
      return join([u32(8 + body.reduce((n, x) => n + x.length, 0)), str(type), ...body]);
    };

    // The file: ftyp, mdat (with a 64-bit size filled in at the end), moov
    const ftyp = box('ftyp', str('isom'), u32(512), str('isomiso2avc1mp41'));
    await out.write(ftyp);
    await out.write(join([u32(1), str('mdat'), u32(0, 0)]));
    const dataAt = ftyp.length;
    let pos = dataAt + 16;

    const flush = async () => {
      if (vOut.length) {
        const b = join(vOut);
        video.chunks.push([pos, vOut.length]);
        await out.write(b); pos += b.length; vOut = [];
      }
      if (aOut.length) {
        const b = join(aOut);
        audio.chunks.push([pos, aOut.length]);
        await out.write(b); pos += b.length; aOut = [];
      }
    };
    let clock = 0, start = null;
    for (let i = 0; i < segs.length; i++) {
      const b = await read(i);
      if (segs[i].jump && i) { finish(video.pid); finish(audio.pid); audio.rest = new Uint8Array(0); }
      piece(b, segs[i].jump && i && start !== null ? start + Math.round(clock * 90000) : null);
      if (start === null && video.dts.length) start = video.dts[0];
      clock += segs[i].dur;
      await flush();
    }
    finish(video.pid); finish(audio.pid);
    await flush();
    if (!video.size.length || !video.sps || !video.pps) throw new Refused("No picture was found in this video, so it can't be saved.");

    // Runs of the same value are stored once
    const runs = (n, at) => {
      const r = [];
      for (let i = 0; i < n; i++) {
        const v = at(i), k = r.length;
        if (k && r[k - 1] === v) r[k - 2]++; else r.push(1, v);
      }
      return r;
    };
    const table = (type, count, values, extra = []) => box(type, u32(0, ...extra, count), u32From(values));
    function u32From(v) { const b = new Uint8Array(v.length * 4), d = new DataView(b.buffer); for (let i = 0; i < v.length; i++) d.setUint32(i * 4, v[i]); return b; }
    const chunkTables = (t) => {
      const per = [];
      t.chunks.forEach(([, n], i) => { if (!per.length || per[per.length - 2] !== n) per.push(i + 1, n, 1); });
      const big = pos > 4294967295;
      return join([
        table('stsc', per.length / 3, per),
        box('stsz', u32(0, 0, t.size.length), u32From(t.size)),
        big ? box('co64', u32(0, t.chunks.length), u32From(t.chunks.flatMap(([o]) => [Math.floor(o / 4294967296), o >>> 0])))
          : table('stco', t.chunks.length, t.chunks.map(([o]) => o))
      ]);
    };

    const n = video.size.length;
    const lastStep = n > 1 ? video.dts[n - 1] - video.dts[n - 2] : 3750;
    const vTime = video.dts[n - 1] - video.dts[0] + lastStep;
    const pic = readSps(video.sps);
    const vStart = video.dts[0] + video.cts[0];
    const hasSound = audio.size.length > 0;
    const begin = hasSound ? Math.min(vStart, audio.first) : vStart;
    const aTime = audio.time.reduce((a, b) => a + b, 0);
    // Frames are stored in decoding order, so the last one shown isn't always the last one stored
    const vEnd = video.dts.reduce((t, d, i) => Math.max(t, d + video.cts[i]), 0) + lastStep;
    const vLong = vEnd - vStart, aLong = hasSound ? Math.round(aTime * 90000 / audio.rate) : 0;
    const whole = Math.max(vStart - begin + vLong, hasSound ? audio.first - begin + aLong : 0);

    const matrix = u32(65536, 0, 0, 0, 65536, 0, 0, 0, 1073741824);
    const track = (id, wait, long, mediaTime, scale, mediaLong, handler, name, head, entry, tables, w, h) => box('trak',
      box('tkhd', u32(3, 0, 0, id, 0, wait + long, 0, 0), u16(0, 0, id === 2 ? 256 : 0, 0), matrix, u32(w * 65536, h * 65536)),
      box('edts', box('elst', wait > 0 ? u32(0, 2, wait, 4294967295, 65536, long, mediaTime, 65536) : u32(0, 1, long, mediaTime, 65536))),
      box('mdia',
        box('mdhd', u32(0, 0, 0, scale, mediaLong), u16(0x55c4, 0)),
        box('hdlr', u32(0, 0), str(handler), u32(0, 0, 0), str(name + '\0')),
        box('minf', head, box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
          box('stbl', box('stsd', u32(0, 1), entry), tables))));

    const tail = pic.high ? [0xfc | pic.chroma, 0xf8 | pic.bits, 0xf8 | pic.bitsC, 0] : [];
    const avc1 = box('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(pic.width, pic.height), u32(4718592, 4718592, 0), u16(1),
      new Uint8Array(32), u16(24, 65535),
      box('avcC', [1, video.sps[1], video.sps[2], video.sps[3], 255, 225], u16(video.sps.length), video.sps, [1], u16(video.pps.length), video.pps, tail),
      ...(pic.sarW !== pic.sarH ? [box('pasp', u32(pic.sarW, pic.sarH))] : []));
    const steps = runs(n, (i) => i + 1 < n ? video.dts[i + 1] - video.dts[i] : lastStep);
    const offsets = runs(n, (i) => video.cts[i]);
    const keys = [];
    video.key.forEach((k, i) => { if (k) keys.push(i + 1); });
    const vTrack = track(1, vStart - begin, vLong, video.cts[0], 90000, vTime, 'vide', 'Video',
      box('vmhd', u32(1, 0, 0)), avc1,
      join([table('stts', steps.length / 2, steps), table('ctts', offsets.length / 2, offsets), table('stss', keys.length, keys), chunkTables(video)]),
      Math.round(pic.width * pic.sarW / pic.sarH), pic.height);

    let aTrack = new Uint8Array(0);
    if (hasSound) {
      const mp4a = box('mp4a', new Uint8Array(6), u16(1), u32(0, 0), u16(audio.ch || 2, 16, 0, 0), u32((audio.rate & 65535) * 65536),
        box('esds', u32(0), [3, 25, 0, 2, 0, 4, 17, 0x40, 0x15, 0, 0, 0], u32(0, 0), [5, 2, ...audio.config, 6, 1, 2]));
      const beats = runs(audio.time.length, (i) => audio.time[i]);
      aTrack = track(2, audio.first - begin, aLong, 0, audio.rate, aTime, 'soun', 'Sound',
        box('smhd', u32(0, 0)), mp4a, join([table('stts', beats.length / 2, beats), chunkTables(audio)]), 0, 0);
    }
    const moov = box('moov',
      box('mvhd', u32(0, 0, 0, 90000, whole, 65536), u16(256, 0), u32(0, 0), matrix, new Uint8Array(24), u32(3)),
      vTrack, aTrack);
    await out.write(moov);
    const mdat = pos - dataAt;
    await out.write({ type: 'write', position: dataAt + 8, data: u32(Math.floor(mdat / 4294967296), mdat >>> 0) });
    return { size: pos + moov.length, duration: whole / 90000 };
  }

  // Picture size and shape, from the H.264 header
  function readSps(sps) {
    const b = [];
    for (let i = 1; i < sps.length; i++) if (!(sps[i] === 3 && sps[i - 1] === 0 && sps[i - 2] === 0)) b.push(sps[i]);
    let p = 24;
    const bit = () => { const v = (b[p >> 3] >> (7 - (p & 7))) & 1; p++; return v; };
    const bits = (n) => { let v = 0; while (n--) v = v * 2 + bit(); return v; };
    const ue = () => { let z = 0; while (!bit() && z < 32) z++; return 2 ** z - 1 + bits(z); };
    const se = () => { const v = ue(); return v & 1 ? (v + 1) / 2 : -v / 2; };
    const r = { high: false, chroma: 1, bits: 0, bitsC: 0, sarW: 1, sarH: 1 };
    ue();
    let planes = false;
    if ([100, 110, 122, 244, 44, 83, 86, 118, 128].includes(b[0])) {
      r.high = true;
      r.chroma = ue();
      if (r.chroma === 3) planes = !!bit();
      r.bits = ue(); r.bitsC = ue(); bit();
      if (bit()) for (let i = 0; i < (r.chroma === 3 ? 12 : 8); i++) if (bit()) {
        let last = 8, next = 8;
        for (let j = 0; j < (i < 6 ? 16 : 64); j++) { if (next) next = (last + se() + 256) % 256; last = next || last; }
      }
    }
    ue();
    const order = ue();
    if (order === 0) ue();
    else if (order === 1) { bit(); se(); se(); for (let i = ue(); i > 0; i--) se(); }
    ue(); bit();
    const w = ue() + 1, h = ue() + 1, frames = bit();
    if (!frames) bit();
    bit();
    let crop = [0, 0, 0, 0];
    if (bit()) crop = [ue(), ue(), ue(), ue()];
    const cx = planes || r.chroma === 0 || r.chroma === 3 ? 1 : 2, cy = (planes || r.chroma !== 1 ? 1 : 2) * (2 - frames);
    r.width = w * 16 - (crop[0] + crop[1]) * cx;
    r.height = h * 16 * (2 - frames) - (crop[2] + crop[3]) * cy;
    if (bit() && bit()) {
      const k = bits(8);
      const known = [0, [1, 1], [12, 11], [10, 11], [16, 11], [40, 33], [24, 11], [20, 11], [32, 11], [80, 33], [18, 11], [15, 11], [64, 33], [160, 99], [4, 3], [3, 2], [2, 1]][k];
      const sar = k === 255 ? [bits(16), bits(16)] : known;
      if (sar && sar[0] && sar[1]) [r.sarW, r.sarH] = sar;
    }
    return r;
  }

  // ---------------------------------------------------------------
  // 6. The list and the player. The same code runs in the panel on the site and in the
  //    offline page (it is copied into that file), so it uses nothing from outside.
  //    env: { file, video(ep), cover(show, img), act: {...} or null }
  // ---------------------------------------------------------------
  function makeUi(root, env) {
    const CSS = `
      :host, .gg-page { --bg:#f8f9fc; --fg:#252738; --card:#fff; --pink:#ef4470; --line:#e6e8f0; --soft:#eef0f5; --dim:#6b6f83; --tint:#fce8ee; --bad:#d32f2f; }
      .gg-dark { --bg:#151515; --fg:#ededed; --card:#1e1e1e; --pink:#d9325c; --line:#333; --soft:#292929; --dim:#a3a3a3; --tint:#3a2028; --bad:#f16e6e; color-scheme:dark; }
      .gg-page { position:fixed; inset:0; z-index:2147483000; overflow:auto; overscroll-behavior:contain; background:var(--bg); color:var(--fg);
        font:15px/1.5 "Noto Sans Variable","Noto Sans",system-ui,"PingFang TC","Microsoft JhengHei",sans-serif; text-align:left; }
      .gg-page[hidden], [hidden] { display:none !important; }
      * { box-sizing:border-box; }
      .in { max-width:1160px; margin:0 auto; padding:0 24px 64px; }
      .top { position:sticky; top:0; z-index:2; background:var(--bg); display:flex; align-items:center; gap:12px; padding:18px 0 14px; }
      h1 { font-size:24px; line-height:1.25; margin:0; } h2 { font-size:17px; margin:0; overflow-wrap:anywhere; }
      .dim { color:var(--dim); font-size:13px; } .grow { flex:1; min-width:0; }
      button { font:inherit; font-size:13px; font-weight:500; color:inherit; background:var(--card); border:1px solid var(--line); border-radius:999px;
        min-height:36px; padding:6px 14px; cursor:pointer; white-space:nowrap; }
      button:hover { border-color:var(--pink); } button:focus-visible { outline:3px solid var(--pink); outline-offset:2px; }
      button.main { background:var(--pink); border-color:var(--pink); color:#fff; } button.plain { background:none; border-color:transparent; color:var(--dim); }
      button.plain:hover { background:var(--soft); }
      .card { background:var(--card); border:1px solid var(--line); border-radius:24px; padding:18px 20px; margin-bottom:16px; }
      .note { display:flex; flex-wrap:wrap; align-items:center; gap:10px 16px; background:var(--tint); border-color:transparent; }
      .note p { margin:2px 0 0; } .note .grow { min-width:240px; }
      .job { display:grid; grid-template-columns:1fr auto; gap:4px 12px; align-items:center; padding:10px 0; border-top:1px solid var(--line); }
      .job:first-of-type { border-top:0; } .job .btns { grid-row:1/3; grid-column:2; display:flex; gap:4px; }
      .job b { font-weight:600; overflow-wrap:anywhere; }
      .bar { height:5px; border-radius:9px; background:var(--soft); overflow:hidden; margin-top:4px; } .bar i { display:block; height:100%; background:var(--pink); border-radius:9px; }
      .err { color:var(--bad); }
      .show { display:grid; grid-template-columns:92px 1fr; gap:18px; } .show > .pic { width:92px; aspect-ratio:2/3; border-radius:14px; object-fit:cover; background:var(--soft); }
      .head { display:flex; flex-wrap:wrap; align-items:center; gap:4px 10px; margin-bottom:12px; }
      .eps { display:grid; grid-template-columns:repeat(auto-fill,minmax(92px,1fr)); gap:8px; }
      .ep { position:relative; overflow:hidden; background:var(--bg); padding:6px 10px; min-width:0; text-overflow:ellipsis; }
      .ep small { color:var(--dim); font-size:11px; margin-left:4px; } .ep.on { background:var(--pink); border-color:var(--pink); color:#fff; } .ep.on small { color:#fff; }
      .ep i { position:absolute; left:0; bottom:0; height:3px; background:var(--pink); } .ep.on i { background:#fff; }
      .ep.del { border-color:var(--bad); color:var(--bad); } .src { flex-basis:100%; }
      .empty { text-align:center; padding:56px 20px; } .empty p { max-width:460px; margin:8px auto 0; }
      video { display:block; width:100%; max-height:calc(100vh - 210px); background:#000; border-radius:20px; outline:none; }
      .under { display:flex; flex-wrap:wrap; align-items:center; gap:8px; margin:14px 0; }
      .toast { position:fixed; left:50%; bottom:28px; transform:translateX(-50%); max-width:min(560px,90vw); background:var(--fg); color:var(--bg); border-radius:16px; padding:10px 18px; z-index:3; }
      @media (max-width:640px) { .in { padding:0 14px 48px; } .show { grid-template-columns:64px 1fr; gap:12px; } .show > .pic { width:64px; } .top { flex-wrap:wrap; } h1 { font-size:20px; } }`;
    const el = (tag, props, ...kids) => {
      const n = document.createElement(tag);
      for (const k in props || {}) {
        if (k === 'on') n.addEventListener('click', props.on);
        else if (k in n && k !== 'style') n[k] = props[k];
        else n.setAttribute(k, props[k]);
      }
      n.append(...kids.filter((x) => x !== null && x !== undefined && x !== false));
      return n;
    };
    const size = (b) => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(b ? 1 : 0, Math.round(b / 1e6)) + ' MB';
    const time = (s) => s > 3600 ? Math.floor(s / 3600) + ' h ' + Math.round(s % 3600 / 60) + ' min' : s > 60 ? Math.round(s / 60) + ' min' : 'under a minute';
    const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
    const KEY = 'ggOffline.watched';
    const watched = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
    const keyOf = (e) => e.path.join('/');
    const remember = (e, at, long) => {
      const w = watched();
      w[keyOf(e)] = { at: Math.round(at), long: Math.round(long), t: Date.now() };
      const keys = Object.keys(w).sort((a, b) => w[b].t - w[a].t);
      for (const k of keys.slice(500)) delete w[k];
      try { localStorage.setItem(KEY, JSON.stringify(w)); } catch (x) { /* full or blocked */ }
    };

    const focused = () => root.activeElement || document.activeElement;
    const onAButton = () => !!focused() && focused().tagName === 'BUTTON';
    const page = el('div', { className: 'gg-page', role: 'dialog', 'aria-label': 'Downloaded episodes', tabIndex: -1 });
    const top = el('div', { className: 'top' });
    const notes = el('div'), work = el('div'), shows = el('div');
    const body = el('div', {}, notes, work, shows);
    const player = el('div', { hidden: true });
    page.append(el('div', { className: 'in' }, top, body, player));
    root.append(el('style', { textContent: CSS }), page);
    page.hidden = !env.file;

    let data = { eps: [], shows: {}, jobs: [], folder: '', access: 'granted' };
    let playing = null, removing = null, sure = null, toast = null;

    // A button that must be clicked twice
    const twice = (id, label, ask, go, cls) => el('button', {
      className: sure === id ? 'main' : cls || '',
      on: () => { if (sure === id) { sure = null; go(); } else { sure = id; setTimeout(() => { if (sure === id) { sure = null; render(); } }, 4000); } render(); }
    }, sure === id ? ask : label);

    function epButton(e, w, sources) {
      const seen = w[keyOf(e)];
      const del = removing === e.vod;
      const b = el('button', {
        className: 'ep' + (del ? ' del' : playing && playing.id === e.id ? ' on' : ''),
        title: del ? `Delete ${e.name} from the folder` : `Play ${e.name} (${size(e.size)})`,
        on: () => del ? env.act.remove(e.id) : play(e)
      }, (del ? '✕ ' : '') + e.name, sources ? el('small', {}, e.source) : null);
      if (seen && seen.long && !del) b.append(el('i', { style: `width:${Math.min(100, seen.at / seen.long * 100)}%` }));
      return b;
    }
    const inOrder = (vod) => data.eps.filter((e) => e.vod === vod).sort((a, b) => a.source < b.source ? -1 : a.source > b.source ? 1 : a.order - b.order);

    // What a download is doing right now
    function jobText(j) {
      const L = j.live || {};
      const left = L.speed > 1000 && L.size ? (L.size - L.bytes) / L.speed : 0;
      if (j.state === 'downloading') {
        return L.note || [L.size ? `${size(L.bytes)} of ${size(L.size)}` : size(j.bytes || 0),
          L.speed > 1000 ? (L.speed / 1e6).toFixed(1) + ' MB/s' : '', left ? time(left) + ' left' : ''].filter(Boolean).join(' · ');
      }
      if (j.state === 'queued') return 'Waiting its turn';
      if (j.state === 'paused') return 'Paused' + (j.bytes ? ` · ${size(j.bytes)} so far` : '');
      if (j.state === 'error') return j.error || "Didn't work";
      return data.access === 'granted' ? 'Saving to the folder'
        : `Downloaded. ${data.access === 'none' ? 'Choose a' : 'Allow the'} folder to save it`;
    }
    function jobRow(j) {
      const text = el('span', { className: 'dim' + (j.state === 'error' ? ' err' : '') });
      const fill = el('i');
      moving.set(j.id, { text, fill });
      return el('div', { className: 'job' },
        el('b', {}, `${j.show} · ${j.name}${j.several ? ` (${j.source})` : ''}`),
        el('div', { className: 'btns' },
          /queued|downloading/.test(j.state) && el('button', { className: 'plain', on: () => env.act.pause([j.id]) }, 'Pause'),
          /paused|error/.test(j.state) && el('button', { className: 'plain', on: () => env.act.resume([j.id]) }, j.state === 'error' ? 'Try again' : 'Resume'),
          j.state !== 'saving' && twice('x' + j.id, 'Cancel', 'Cancel?', () => env.act.remove(j.id), 'plain')),
        el('div', {}, text, j.state === 'downloading' && el('div', { className: 'bar' }, fill)));
    }

    // Each part of the page is only rebuilt when something in it changed, so a button
    // isn't replaced under the mouse every time the progress moves.
    const moving = new Map();      // download -> the text and bar that move
    const shown = new Map();
    function part(box, key, build) {
      const now = JSON.stringify(key);
      if (shown.get(box) === now) return;
      shown.set(box, now);
      const f = focused();
      const label = f && box.contains(f) ? f.textContent : null;
      box.replaceChildren(...build().filter(Boolean));
      if (label !== null) {
        const b = [...box.querySelectorAll('button')].find((x) => x.textContent === label);
        (b || page).focus({ preventScroll: true });
      }
    }

    function render() {
      if (page.hidden) return;
      body.hidden = !!playing;
      if (playing) return;
      const { access } = data;
      const total = data.eps.reduce((n, e) => n + (e.size || 0), 0);
      part(top, ['list', data.eps.length, total, data.folder, access], () => [
        el('div', { className: 'grow' }, el('h1', {}, 'Downloaded'),
          el('div', { className: 'dim' }, data.eps.length ? `${plural(data.eps.length, 'episode')} · ${size(total)}` : 'Nothing saved yet',
            data.folder ? ` · in the folder "${data.folder}"` : '')),
        env.act && data.folder && access === 'granted' && el('button', { on: env.act.choose }, 'Change folder'),
        env.act && el('button', { on: close }, 'Close')
      ]);
      part(notes, [access, data.folder], () => [
        env.act && access === 'none' && el('div', { className: 'card note' }, el('div', { className: 'grow' }, el('h2', {}, 'Choose where episodes go'),
          el('p', { className: 'dim' }, 'Make a new folder, for example "Anime" inside Movies or Videos. Chrome doesn\'t accept the whole Documents, Downloads or Desktop folder, only a folder inside them.')),
        el('button', { className: 'main', on: env.act.choose }, 'Choose folder')),
        env.act && access === 'prompt' && el('div', { className: 'card note' }, el('div', { className: 'grow' }, el('h2', {}, `Let the site use "${data.folder}" again`),
          el('p', { className: 'dim' }, 'Pick "Allow on every visit" and Chrome won\'t ask again.')),
        el('button', { on: env.act.choose }, 'Change folder'), el('button', { className: 'main', on: env.act.allow }, 'Allow'))
      ]);
      const jobs = data.jobs;
      part(work, [access, sure, jobs.map((j) => [j.id, j.state, j.error])], () => {
        moving.clear();
        const run = jobs.filter((j) => /queued|downloading/.test(j.state)), held = jobs.filter((j) => /paused|error/.test(j.state));
        return [jobs.length > 0 && el('div', { className: 'card' },
          el('div', { className: 'head' }, el('h2', { className: 'grow' }, 'Downloading'),
            run.length > 1 && el('button', { className: 'plain', on: () => env.act.pause(run.map((j) => j.id)) }, 'Pause all'),
            held.length > 1 && el('button', { className: 'plain', on: () => env.act.resume(held.map((j) => j.id)) }, 'Resume all'),
            jobs.length > 1 && twice('all', 'Cancel all', 'Cancel all?', () => env.act.cancelAll(), 'plain'),
            el('div', { className: 'dim src' }, 'Keep a tab of the site open. If you close it, the download carries on next time.')),
          ...jobs.map(jobRow))];
      });
      for (const j of jobs) {
        const m = moving.get(j.id);
        if (!m) continue;
        const text = jobText(j);
        if (m.text.textContent !== text) m.text.textContent = text;
        m.fill.style.width = (j.live ? j.live.share * 100 : 0) + '%';
      }
      const w = watched();
      part(shows, [access, removing, sure, data.eps, data.shows, w, !jobs.length], () => {
        const newest = {};
        for (const e of data.eps) newest[e.vod] = Math.max(newest[e.vod] || 0, e.savedAt || 0);
        const cards = Object.keys(newest).sort((a, b) => newest[b] - newest[a]).map((vod) => {
          const all = inOrder(vod);
          const show = data.shows[vod] || {};
          const pic = el('img', { className: 'pic', alt: '', src: 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==' });   // empty until there is a cover
          env.cover(show, pic);
          const several = new Set(all.map((e) => e.source)).size > 1;
          const may = env.act && access === 'granted', on = removing === vod;
          return el('div', { className: 'card show' }, pic, el('div', {},
            el('div', { className: 'head' }, el('h2', { className: 'grow' }, show.name || all[0].show),
              may && on && twice('v' + vod, 'Delete all', `Delete all ${all.length}?`, () => { removing = null; env.act.removeShow(vod); }),
              may && el('button', { className: 'plain', on: () => { removing = on ? null : vod; render(); } }, on ? 'Done' : 'Delete…'),
              el('div', { className: 'dim src' }, `${plural(all.length, 'episode')} · ${size(all.reduce((n, e) => n + (e.size || 0), 0))}`)),
            el('div', { className: 'eps' }, ...all.map((e) => epButton(e, w, several)))));
        });
        if (!cards.length && !jobs.length) {
          cards.push(el('div', { className: 'card empty' }, el('h2', {}, 'No episodes yet'),
            el('p', { className: 'dim' }, env.act ? 'Open a show and click the arrow on an episode to download it.' : 'Download episodes on the GiriGiri site while you have internet. They show up here.')));
        }
        return cards;
      });
    }

    // --- The player
    let stopVideo = () => {};
    async function play(e) {
      stopVideo();
      let src;
      try { src = await env.video(e); }
      catch (x) { say(x.name === 'NotFoundError' ? "This file isn't in the folder any more." : `Couldn't open the file: ${x.message}`); return; }
      if (!src) return;
      playing = e;
      const all = inOrder(e.vod).filter((x) => x.source === e.source);
      const at = all.findIndex((x) => x.id === e.id);
      const video = el('video', { controls: true, autoplay: true, playsInline: true, src: src.url });
      const seen = watched()[keyOf(e)];
      let saved = 0;
      const keep = () => { if (video.duration) remember(e, video.ended ? 0 : video.currentTime, video.duration); };
      video.addEventListener('loadedmetadata', () => { if (seen && seen.at > 5 && seen.at < video.duration - 20) video.currentTime = seen.at; });
      video.addEventListener('timeupdate', () => { if (Date.now() - saved > 5000) { saved = Date.now(); keep(); } });
      video.addEventListener('pause', keep);
      video.addEventListener('ended', () => { keep(); if (all[at + 1]) play(all[at + 1]); });
      video.addEventListener('error', () => { if (video.src) say("This file can't be played. It may have been moved, renamed or deleted."); });
      const several = new Set(inOrder(e.vod).map((x) => x.source)).size > 1;
      shown.delete(top);
      top.replaceChildren(el('button', { on: back }, '← Downloaded'), el('div', { className: 'grow' }, el('h2', {}, `${e.show} · ${e.name}`)),
        env.act ? el('button', { on: close }, 'Close') : '');
      const w = watched();
      player.replaceChildren(video,
        el('div', { className: 'under' },
          el('button', { disabled: !all[at - 1], hidden: !all[at - 1], on: () => play(all[at - 1]) }, 'Previous'),
          el('button', { className: 'main', hidden: !all[at + 1], on: () => play(all[at + 1]) }, 'Next episode'),
          el('span', { className: 'dim' }, 'Space plays and pauses, ← and → jump 5 seconds, F fills the screen')),
        el('div', { className: 'eps' }, ...inOrder(e.vod).map((x) => epButton(x, w, several))));
      body.hidden = true; player.hidden = false;
      page.scrollTop = 0;
      page.focus({ preventScroll: true });
      stopVideo = () => {
        keep(); video.pause(); video.removeAttribute('src'); video.load();
        if (src.free) src.free();
        stopVideo = () => {};
      };
    }
    function back() { stopVideo(); playing = null; player.hidden = true; player.replaceChildren(); body.hidden = false; render(); }

    // Keys work anywhere on the page while a video is open. Caught first, so the
    // site's own player doesn't also react to them.
    window.addEventListener('keydown', (ev) => {
      if (page.hidden || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const video = player.querySelector('video');
      if (ev.key === 'Escape') {
        if (document.fullscreenElement) return;
        if (playing) back(); else if (env.act) close(); else return;
      } else if (video && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
        video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + (ev.key === 'ArrowLeft' ? -5 : 5)));
      } else if (video && ev.key === ' ' && !onAButton()) {
        if (video.paused) video.play().catch(() => {}); else video.pause();
      } else if (video && (ev.key === 'f' || ev.key === 'F')) {
        if (document.fullscreenElement) document.exitFullscreen(); else video.requestFullscreen().catch(() => {});
      } else {
        if (env.act) ev.stopImmediatePropagation();     // Tab, Enter and so on still do their normal thing
        return;
      }
      ev.preventDefault();
      ev.stopImmediatePropagation();
    }, true);
    window.addEventListener('pagehide', () => stopVideo());

    function say(text) {
      if (toast) toast.remove();
      const t = toast = el('div', { className: 'toast', role: 'status' }, text);
      page.append(t);
      setTimeout(() => t.remove(), 7000);
    }
    let before = '';
    function open() {
      if (!page.hidden) return;
      before = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      page.hidden = false;
      render();
      page.focus({ preventScroll: true });
    }
    function close() {
      if (playing) back();
      removing = sure = null;
      page.hidden = true;
      document.documentElement.style.overflow = before;
      if (env.closed) env.closed();
    }
    return {
      open, close, play, say,
      isOpen: () => !page.hidden,
      dark: (on) => page.classList.toggle('gg-dark', on),
      update: (d) => { data = d; render(); }
    };
  }

  // The page that goes into the folder. The video files are next to it.
  function offlinePage(list) {
    const boot = function () {
      const list = JSON.parse(document.getElementById('gg-data').textContent);
      const url = (path) => path.map(encodeURIComponent).join('/');
      const ui = makeUi(document.body, {
        file: true, act: null,
        video: async (e) => ({ url: url(e.path) }),
        cover: (show, img) => { if (show.cover) img.src = url(show.cover); }
      });
      const mode = matchMedia('(prefers-color-scheme: dark)');
      const paint = () => ui.dark(mode.matches);
      mode.addEventListener('change', paint);
      paint();
      ui.update({ eps: list.eps, shows: list.shows, jobs: [], folder: '', access: 'granted' });
    };
    return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>GiriGiri · Downloaded</title></head><body style="margin:0">
<!-- Made by the "GiriGiri (Watch Offline)" script, and rewritten each time an episode is saved or deleted. Keep it next to the show folders. -->
<script id="gg-data" type="application/json">${JSON.stringify({ version: PAGE_VERSION, shows: list.shows, eps: list.eps }).replace(/</g, '\\u003c')}</script>
<script>
document.body.style.minHeight = '100vh';
${makeUi.toString().replace(/<\/script/gi, '<\\/script')}
(${boot.toString()})();
</script></body></html>
`;
  }

  // ---------------------------------------------------------------
  // 7. On the site: the panel
  // ---------------------------------------------------------------
  const host = document.createElement('div');
  host.id = 'gg-offline';
  const coverUrls = new Map();
  const ui = makeUi(host.attachShadow({ mode: 'open' }), {
    file: false,
    closed: () => draw(),
    video: async (e) => {
      if (access !== 'granted') {
        if (!folder || await folder.requestPermission({ mode: 'readwrite' }) !== 'granted') { ui.say('Allow the folder first.'); return null; }
        access = 'granted';
        folderReady();
      }
      const file = await fileAt(e.path);
      document.querySelectorAll('video').forEach((v) => v.pause());     // the site's own player
      const url = URL.createObjectURL(file);
      return { url, free: () => URL.revokeObjectURL(url) };
    },
    // The site's own cover, or the picture in the folder when that doesn't load
    cover: (show, img) => {
      const own = async () => {
        if (!show.cover || access !== 'granted') return;
        const k = show.cover.join('/');
        try {
          if (!coverUrls.has(k)) coverUrls.set(k, URL.createObjectURL(await fileAt(show.cover)));
          img.src = coverUrls.get(k);
        } catch (e) { /* no picture: an empty frame */ }
      };
      if (!show.pic) { own(); return; }
      img.addEventListener('error', own, { once: true });
      img.src = show.pic;
    },
    act: {
      choose: () => chooseFolder(),
      allow: () => allowFolder(),
      pause: (ids) => setState(ids, /queued|downloading/, 'paused'),
      resume: (ids) => setState(ids, /paused|error/, 'queued'),
      remove: (id) => removeEps([id]),
      removeShow: (vod) => removeEps([...eps.values()].filter((e) => e.state === 'done' && e.vod === vod).map((e) => e.id)),
      cancelAll: () => removeEps([...eps.values()].filter((e) => e.state !== 'done' && e.state !== 'saving').map((e) => e.id))
    }
  });
  const theme = () => ui.dark(document.documentElement.classList.contains('dark'));
  new MutationObserver(theme).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  theme();

  async function setState(ids, from, to) {
    for (const id of ids) {
      await patch(id, (e) => from.test(e.state) && { ...e, state: to, error: '' });
      if (to === 'paused') tell({ type: 'stop', id });
    }
    tell({ type: 'change' });
    tell({ type: 'go' });
  }

  async function removeEps(ids) {
    const saved = ids.map((id) => eps.get(id)).filter((e) => e && e.state === 'done');
    const jobs = ids.filter((id) => eps.has(id) && eps.get(id).state !== 'done');
    try {
      if (jobs.length) {
        await tx(['eps', 'parts', 'plans'], 'readwrite', async (s, parts, plans) => {
          for (const id of jobs) { s.delete(id); parts.delete(partsOf(id)); plans.delete(id); }
        });
        for (const id of jobs) tell({ type: 'stop', id });
      }
      if (saved.length) {
        for (const e of saved) {
          try { await (await dirAt(e.path.slice(0, -1))).removeEntry(e.path[e.path.length - 1]); }
          catch (x) { if (x.name !== 'NotFoundError') throw x; }
        }
        const gone = new Set(saved.map((e) => e.id));
        await editList((l) => {
          l.eps = l.eps.filter((e) => !gone.has(e.id));
        });
        // A show with nothing left: take its cover and its folder away too, if nothing else is in it
        for (const dir of new Set(saved.map((e) => e.path[0]))) {
          if ([...eps.values()].some((e) => e.state === 'done' && !gone.has(e.id) && e.path[0] === dir)) continue;
          try {
            const d = await dirAt([dir]);
            const left = [];
            for await (const name of d.keys()) left.push(name);
            if (left.every((n) => /^(cover\.\w+|\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(n))) await folder.removeEntry(dir, { recursive: true });
          } catch (x) { /* already gone */ }
        }
      }
    } catch (e) { warn(e); ui.say(`Couldn't delete it: ${e.message}`); }
    tell({ type: 'change' });
    tell({ type: 'go' });
  }

  async function add(list) {
    let turn = Math.max(0, ...[...eps.values()].map((e) => e.turn || 0));
    await tx(['eps'], 'readwrite', async (s) => {
      for (const e of list) {
        const old = await asked(s.get(e.id));
        if (!old) s.put({ ...e, state: 'queued', turn: ++turn, bytes: 0 });
        else if (old.state === 'paused' || old.state === 'error') s.put({ ...old, state: 'queued', error: '' });
      }
    });
    tell({ type: 'change' });
    tell({ type: 'go' });
  }

  async function openPanel() {
    ui.open();
    await refresh();
    if (access === 'granted') checkFiles().catch((e) => { warn(e); if (e.name === 'NotFoundError') ui.say('The folder is gone. Choose it again with "Change folder".'); });
  }

  // ---------------------------------------------------------------
  // 8. On the site: the buttons
  // ---------------------------------------------------------------
  const vods = new Map();         // show number -> { at, sources: [[episode, ...], ...] }
  const LANG = { cht: '繁體', chs: '简体' };
  function getVod(vod) {
    const old = vods.get(vod);
    if (old && Date.now() - old.at < 600000) return old.data;
    const data = (async () => {
      const res = await fetch(API + encodeURIComponent(vod));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      let info = (await res.json()).info;
      if (Array.isArray(info)) info = info[0];
      const from = String(info.vod_play_from || '').split('$$$');
      const lists = String(info.vod_play_url || '').split('$$$');
      return lists.map((text, n) => text.split('#').map((part, i) => {
        const at = part.indexOf('$');
        const url = at < 0 ? part : part.slice(at + 1).split('$')[0];
        if (!/^https?:\/\//i.test(url)) return null;
        return {
          id: url, vod: String(vod), show: info.vod_name || `Show ${vod}`,
          name: at < 0 ? String(i + 1) : part.slice(0, at).trim(), order: i,
          source: LANG[from[n]] || from[n] || String(n + 1), several: lists.length > 1,
          pic: info.vod_pic ? new URL(info.vod_pic, COVERS).href : ''
        };
      }));
    })();
    vods.set(vod, { at: Date.now(), data });
    data.catch((e) => { warn(e); setTimeout(() => { vods.delete(vod); scan(); }, 15000); });
    return data;
  }

  const style = document.createElement('style');
  style.textContent = `
    .gg-off-ep { position:relative; }
    .gg-off-b { position:absolute; right:5px; top:50%; width:24px; height:24px; margin-top:-12px; border-radius:50%; display:flex; align-items:center; justify-content:center;
      cursor:pointer; color:var(--muted-foreground,#6b6f83); font:700 11px/1 system-ui,sans-serif; --p:0; }
    [aria-current=true] > .gg-off-b { color:inherit; }
    .gg-off-b:hover, .gg-off-b:focus-visible { background:var(--primary,#ef4470); color:#fff; outline:none; }
    .gg-off-b svg { width:14px; height:14px; pointer-events:none; }
    .gg-off-b[data-s=done] { color:#23a26d; } .gg-off-b[data-s=done]:hover { color:#fff; }
    .gg-off-b[data-s=error] { color:var(--destructive,#d32f2f); }
    .gg-off-b[data-s=busy]::before { content:""; position:absolute; inset:2px; border-radius:50%;
      background:conic-gradient(var(--primary,#ef4470) calc(var(--p)*1%), var(--border,#ddd) 0); -webkit-mask:radial-gradient(circle,#0000 6.5px,#000 7px); mask:radial-gradient(circle,#0000 6.5px,#000 7px); }
    [aria-current=true] > .gg-off-b[data-s=busy]::before { background:conic-gradient(#fff calc(var(--p)*1%), #fff6 0); }
    .gg-off-row { display:flex; justify-content:flex-end; margin-bottom:10px; }
    .gg-off-all, .gg-off-top { display:inline-flex; align-items:center; gap:6px; border:1px solid var(--border,#e6e8f0); border-radius:999px; background:var(--card,#fff); color:var(--foreground,#252738);
      font-size:12px; font-weight:500; line-height:1; padding:0 12px; height:36px; cursor:pointer; white-space:nowrap; flex-shrink:0; }
    .gg-off-all:hover, .gg-off-top:hover { color:var(--primary,#ef4470); border-color:var(--primary,#ef4470); }
    .gg-off-all svg, .gg-off-top svg { width:16px; height:16px; }
    .gg-off-top b { background:var(--primary,#ef4470); color:#fff; border-radius:99px; font-size:11px; padding:3px 7px; }
    .gg-off-top.gg-off-loose { position:fixed; left:16px; bottom:76px; z-index:60; }
    @media (max-width:767px) { .gg-off-top span { display:none; } }`;
  const ICON = {
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>',
    done: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 13 4.5 4.5L19 7"/></svg>'
  };
  const badges = new WeakMap();   // download button -> episode
  const rows = new WeakMap();     // "Download all" button -> episodes

  const topButton = document.createElement('button');
  topButton.type = 'button';
  topButton.className = 'gg-off-top';
  topButton.innerHTML = ICON.down + '<span>Downloaded</span><b hidden></b>';
  topButton.title = 'Episodes saved on this computer';
  topButton.setAttribute('aria-label', 'Downloaded episodes');

  function setBadge(b, ep) {
    const rec = eps.get(ep.id);
    const L = live.get(ep.id);
    const s = !rec ? 'none' : rec.state === 'done' ? 'done' : rec.state === 'error' ? 'error' : 'busy';
    const share = rec && /ready|saving/.test(rec.state) ? 100 : L ? Math.round(L.share * 100) : 0;
    const text = { none: `Download ${ep.name}`, done: `${ep.name} is downloaded. Click to play it`, error: `${ep.name} didn't download. ${rec && rec.error} Click to try again`,
      busy: `${ep.name}: ${rec && rec.state === 'paused' ? 'paused' : rec && rec.state === 'queued' ? 'waiting its turn' : share + '%'}` }[s];
    const now = s + share + text;
    if (b.dataset.now === now) return;
    b.dataset.now = now;
    b.dataset.s = s;
    b.style.setProperty('--p', share);
    b.title = text;
    b.setAttribute('aria-label', text);
    b.innerHTML = s === 'none' ? ICON.down : s === 'done' ? ICON.done : s === 'error' ? '!' : '';
  }
  function setRow(b, list) {
    const left = list.filter((e) => !eps.has(e.id) || /paused|error/.test(eps.get(e.id).state)).length;
    b.parentElement.hidden = false;
    const text = b.dataset.sure ? `Download ${left} episodes? Click again` : left ? (left === list.length ? `Download all ${left}` : `Download the other ${left}`)
      : list.every((e) => eps.get(e.id).state === 'done') ? 'All downloaded' : 'All in the list';
    if (b.dataset.now !== text) { b.dataset.now = text; b.innerHTML = ICON[left ? 'down' : 'done'] + '<span></span>'; b.lastChild.textContent = text; }
  }

  let scanning = 0;
  function scan() {
    if (scanning) return;
    scanning = setTimeout(async () => {
      scanning = 0;
      if (!style.isConnected) document.head.append(style);
      if (!host.isConnected) document.body.append(host);
      const bar = document.querySelector('header .site-container');
      const right = bar && bar.lastElementChild;
      const place = right && right.tagName === 'DIV' ? right : document.body;
      if (topButton.parentElement !== place) { topButton.classList.toggle('gg-off-loose', place === document.body); place.prepend(topButton); }
      const m = /^\/(?:play|detail)\/(\d+)/.exec(location.pathname);
      if (!m) return;
      let sources;
      try { sources = await getVod(m[1]); } catch (e) { return; }
      if (!location.pathname.includes('/' + m[1])) return;
      for (const grid of document.querySelectorAll('.episode-grid')) addButtons(grid, sources);
      draw();
    }, 150);
  }

  function addButtons(grid, sources) {
    // Which language tab this list belongs to
    let index = 0;
    for (let e = grid, i = 0; e && i < 5; e = e.parentElement, i++) {
      const tabs = e.querySelector('.source-tabs');
      if (tabs) { index = Math.max(0, [...tabs.querySelectorAll('[role=tab]')].findIndex((t) => t.getAttribute('aria-selected') === 'true')); break; }
    }
    const items = [...grid.children];
    items.forEach((item, i) => {
      const link = /[?&]sourceIndex=(\d+).*?[?&]episodeIndex=(\d+)/.exec(item.getAttribute('href') || '');
      const from = sources[link ? +link[1] : index] || [];
      if (link) index = +link[1];
      const label = (item.title || item.textContent).trim();
      let ep = from[link ? +link[2] : i];
      if (!ep || ep.name !== label) ep = from.find((x) => x && x.name === label);
      let b = [...item.children].find((c) => c.classList.contains('gg-off-b'));
      if (!ep) { if (b) b.remove(); return; }
      if (!b) {
        b = document.createElement('span');
        b.className = 'gg-off-b';
        b.setAttribute('role', 'button');
        b.tabIndex = 0;
        item.append(b);
      }
      item.classList.add('gg-off-ep');       // the site may have put its own classes back
      badges.set(b, ep);
    });
    const list = (sources[index] || []).filter(Boolean);
    let row = grid.previousElementSibling;
    if (!row || !row.classList.contains('gg-off-row')) {
      row = document.createElement('div');
      row.className = 'gg-off-row';
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'gg-off-all';
      row.append(b);
      grid.before(row);
    }
    if (list.length) rows.set(row.firstChild, list);
  }

  // Our buttons sit inside the site's episode buttons and links. Clicks on them are
  // caught before the site (or the Open in Same Tab script) sees them.
  function onButton(ev) {
    const t = ev.target instanceof Element && ev.target.closest('.gg-off-b, .gg-off-all, .gg-off-top');
    if (!t) return;
    if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.stopImmediatePropagation();
    if (ev.type === 'keydown' && !t.classList.contains('gg-off-b')) return;   // the browser turns this into a click
    ev.preventDefault();
    if (ev.type !== 'click' && ev.type !== 'keydown') return;
    if (t === topButton) { openPanel(); return; }
    if (t.classList.contains('gg-off-all')) {
      const list = (rows.get(t) || []).filter((e) => !eps.has(e.id) || /paused|error/.test(eps.get(e.id).state));
      if (!list.length) { openPanel(); return; }
      if (!t.dataset.sure && list.length > 1) {
        t.dataset.sure = '1';
        setTimeout(() => { delete t.dataset.sure; draw(); }, 4000);
        draw();
        return;
      }
      delete t.dataset.sure;
      start(list);
      return;
    }
    const ep = badges.get(t);
    const rec = ep && eps.get(ep.id);
    if (!ep) return;
    if (!rec || rec.state === 'error') start([ep]);
    else {
      openPanel();
      if (rec.state === 'done') ui.play(rec);
    }
  }
  for (const type of ['click', 'keydown', 'pointerdown', 'mousedown', 'auxclick']) window.addEventListener(type, onButton, true);

  function start(list) {
    add(list).catch((e) => { warn(e); ui.open(); ui.say(`Couldn't start the download: ${e.message}`); });
    // The first time, or when Chrome wants to be asked again: say what is needed
    if (access !== 'granted') openPanel();
  }

  let drawing = 0;
  function draw() {
    if (drawing) return;
    drawing = setTimeout(() => {
      drawing = 0;
      const all = [...eps.values()];
      const jobs = all.filter((e) => e.state !== 'done').sort(byTurn);
      const count = topButton.lastChild;
      const text = jobs.length ? String(jobs.length) : '';
      if (count.textContent !== text) { count.textContent = text; count.hidden = !text; count.title = 'Still downloading'; }
      for (const b of document.querySelectorAll('.gg-off-b')) { const ep = badges.get(b); if (ep) setBadge(b, ep); }
      for (const b of document.querySelectorAll('.gg-off-all')) { const l = rows.get(b); if (l) setRow(b, l); }
      if (ui.isOpen()) {
        getKv('shows').then((shows) => ui.update({
          eps: all.filter((e) => e.state === 'done'), shows: shows || {}, folder: folder ? folder.name : '', access,
          jobs: jobs.map((e) => ({ ...e, live: live.get(e.id) || null }))
        })).catch(warn);
      }
    }, 60);
  }

  // Tell the tab that downloads when a video is playing here, and when it is about to run out
  setInterval(() => {
    if (![...eps.values()].some((e) => e.state === 'downloading')) return;
    const v = [...document.querySelectorAll('video')].find((x) => !x.paused && !x.ended);
    if (!v) return;
    let ahead = 0;
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime + 0.5) ahead = Math.max(ahead, v.buffered.end(i) - v.currentTime);
    }
    tell({ type: 'watching', low: ahead < Math.min(15, (v.duration || Infinity) - v.currentTime - 1) && v.networkState !== 1 });
  }, 2000);

  new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-selected', 'href', 'title', 'aria-current'] });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  scan();
  refresh();
  navigator.locks.request('ggOffline.downloads', work).catch(warn);
})();
