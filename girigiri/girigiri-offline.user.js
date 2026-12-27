// ==UserScript==
// @name         GiriGiri (Watch Offline)
// @namespace    linze.userscripts
// @version      1.2
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-offline.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-offline.user.js
// @description  Puts a download button on every episode on ani.girigirilove.com and saves episodes as normal .mp4 files in a folder you choose, and nothing else. Watch them with any video player, with or without internet. A Downloaded button at the top of the site shows what is downloading and what is saved.
// @match        *://ani.girigirilove.com/*
// @run-at       document-end
// @noframes
// @grant        none
// @inject-into  content
// ==/UserScript==

/* 1.2: a safety check. Nothing is saved to your folder unless it really is a video, see
   "Safety" below.
   1.1: everything is in Chinese like the site, and follows its 繁中 / 简中 button.
   Only the video files go into the folder. The page "Watch offline.html" and the
   cover pictures that 1.0 put there are gone, and are removed if you still have them.
   The site's Downloaded list has no covers and no player any more: watch the files in
   your own video player.

   How it works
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
   - The folder holds a folder per show with its .mp4 files. The Downloaded list follows
     those files: delete one by hand and it leaves the list, choose a folder that already
     has episodes in it (after clearing Chrome's data, say) and they are listed again.
   - It runs separately from the page's own code ("inject-into content"), so the other
     GiriGiri scripts don't see its downloads and it doesn't touch the site's player.
   - Safety: only .mp4 and .m3u8 addresses are accepted. A ready .mp4 is refused before it
     is downloaded if it doesn't start like one, and checked from start to end before it is
     saved (mp4Fault below). Newer shows are rebuilt from their picture and sound alone, so
     nothing else in the download gets into the file. This is not a virus scan.
   Choosing a folder needs Chrome or Edge. */

(function () {
  'use strict';

  const API = 'https://m3u8.girigirilove.com/api.php/Vod/get_detail?vod_id=';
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
  // The site's two languages: 繁中 (zh-TW) and 简中 (zh-CN)
  // ---------------------------------------------------------------
  const TEXT = {
    downloaded: ['已下載', '已下载'],
    topTitle: ['儲存在這台電腦上的劇集', '保存在这台电脑上的剧集'],
    nothing: ['還沒有儲存任何劇集', '还没有保存任何剧集'],
    count: ['{0} 集 · {1}', '{0} 集 · {1}'],
    close: ['關閉', '关闭'],
    inFolder: ['儲存在「{0}」資料夾', '保存在“{0}”文件夹'],
    change: ['變更資料夾', '更改文件夹'],
    chooseTitle: ['選擇儲存位置', '选择保存位置'],
    chooseText: ['建議新增一個資料夾，例如在「影片」裡建立「Anime」。Chrome 不能直接使用整個「文件」、「下載」或「桌面」，請選擇其中的資料夾。',
      '建议新建一个文件夹，例如在“影片”里建立“Anime”。Chrome 不能直接使用整个“文稿”、“下载”或“桌面”，请选择其中的文件夹。'],
    choose: ['選擇資料夾', '选择文件夹'],
    chooseOther: ['選擇其他資料夾', '选择其他文件夹'],
    allowTitle: ['允許繼續使用「{0}」資料夾', '允许继续使用“{0}”文件夹'],
    allowText: ['在 Chrome 的提示中選擇「每次造訪時都允許」（Allow on every visit），以後就不會再詢問。',
      '在 Chrome 的提示中选择“每次访问时都允许”（Allow on every visit），以后就不会再询问。'],
    allow: ['允許', '允许'],
    downloading: ['下載中', '下载中'],
    keepOpen: ['請保持網站分頁開啟。如果關閉，下次打開網站時會繼續下載。', '请保持网站标签页打开。如果关闭，下次打开网站时会继续下载。'],
    pause: ['暫停', '暂停'], pauseAll: ['全部暫停', '全部暂停'],
    resume: ['繼續', '继续'], resumeAll: ['全部繼續', '全部继续'],
    retry: ['重試', '重试'],
    cancel: ['取消下載', '取消下载'], cancelSure: ['確定取消？', '确定取消？'],
    cancelAll: ['全部取消', '全部取消'], cancelAllSure: ['確定全部取消？', '确定全部取消？'],
    hours: ['剩餘 {0} 小時 {1} 分鐘', '剩余 {0} 小时 {1} 分钟'], minutes: ['剩餘 {0} 分鐘', '剩余 {0} 分钟'], seconds: ['剩餘不到 1 分鐘', '剩余不到 1 分钟'],
    queued: ['等待中', '等待中'], paused: ['已暫停', '已暂停'], saving: ['正在儲存到資料夾', '正在保存到文件夹'],
    readyChoose: ['下載完成，選擇資料夾後即可儲存', '下载完成，选择文件夹后即可保存'],
    readyAllow: ['下載完成，允許使用資料夾後即可儲存', '下载完成，允许使用文件夹后即可保存'],
    slow: ['網站回應緩慢，正在重試', '网站响应缓慢，正在重试'], offline: ['等待網路連線', '等待网络连接'],
    delete: ['刪除劇集', '删除剧集'], deleteOne: ['從資料夾刪除 {0}', '从文件夹删除 {0}'], finish: ['完成', '完成'],
    deleteAll: ['全部刪除', '全部删除'], deleteAllSure: ['確定刪除 {0} 集？', '确定删除 {0} 集？'],
    emptyTitle: ['還沒有下載的劇集', '还没有下载的剧集'], emptyText: ['打開一部作品，點集數旁的箭頭即可下載。', '打开一部作品，点集数旁的箭头即可下载。'],
    // The buttons on the episodes and above them
    get: ['下載 {0}', '下载 {0}'], got: ['{0} 已下載', '{0} 已下载'], failed: ['{0} 下載失敗，點擊重試。{1}', '{0} 下载失败，点击重试。{1}'], busy: ['{0} · {1}', '{0} · {1}'],
    all: ['下載全部 {0} 集', '下载全部 {0} 集'], others: ['下載其餘 {0} 集', '下载其余 {0} 集'], allSure: ['確定下載 {0} 集？', '确定下载 {0} 集？'],
    allGot: ['已全部下載', '已全部下载'], allBusy: ['已全部加入下載', '已全部加入下载'], still: ['尚未完成的下載', '尚未完成的下载'],
    // What can go wrong
    noPicker: ['這個瀏覽器無法儲存到資料夾，請使用 Chrome 或 Edge。', '这个浏览器无法保存到文件夹，请使用 Chrome 或 Edge。'],
    cantOpen: ['無法打開這個資料夾（{0}）', '无法打开这个文件夹（{0}）'], cantRead: ['無法讀取這個資料夾（{0}）', '无法读取这个文件夹（{0}）'],
    folderGone: ['找不到原來的資料夾，請點「變更資料夾」重新選擇。', '找不到原来的文件夹，请点“更改文件夹”重新选择。'],
    cantDelete: ['無法刪除（{0}）', '无法删除（{0}）'], cantStart: ['無法開始下載（{0}）', '无法开始下载（{0}）'],
    gone: ['網站上已經沒有這個影片。', '网站上已经没有这个视频。'], refused: ['網站拒絕了下載（{0}）。', '网站拒绝了下载（{0}）。'],
    badData: ['網站傳回的影片資料不完整，請稍後重試。', '网站返回的视频数据不完整，请稍后重试。'],
    locked: ['這個影片有加密保護，無法儲存。', '这个视频有加密保护，无法保存。'], format: ['暫不支援儲存這種格式的影片。', '暂不支持保存这种格式的视频。'],
    unsafe: ['安全檢查未通過：這不是正常的影片檔案，所以沒有儲存。', '安全检查未通过：这不是正常的视频文件，所以没有保存。'],
    damaged: ['下載的資料已損壞，請重試。', '下载的数据已损坏，请重试。'], noFolder: ['找不到資料夾，請重新選擇後再重試。', '找不到文件夹，请重新选择后再重试。'],
    full: ['磁碟空間不足，請清出空間後再重試。', '磁盘空间不足，请清理空间后再重试。'], other: ['發生錯誤（{0}），請重試。', '出现错误（{0}），请重试。']
  };
  const lang = () => document.documentElement.lang === 'zh-CN' ? 'zh-CN' : 'zh-TW';
  const t = (key, ...values) => TEXT[key][lang() === 'zh-CN' ? 1 : 0].replace(/\{(\d)\}/g, (m, n) => values[n]);
  // Errors are remembered as [key, value], so they follow the language too (1.0 kept English text)
  const errorText = (e) => Array.isArray(e) && TEXT[e[0]] ? t(...e) : t('other', '1.0');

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
  // 3. The folder: "Show/Show - 01.mp4"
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
    const file = await dir.getFileHandle(name, { create: true });
    const out = await file.createWritable();
    try { await fill(out); await out.close(); }
    catch (e) {
      try { await out.abort(); } catch (x) { /* already closed */ }
      // Nothing was written, so don't leave an empty file (and folder) behind
      try {
        if (!(await file.getFile()).size) { await dir.removeEntry(name); await folder.removeEntry(dir.name); }
      } catch (x) { /* the folder has other files in it, or is gone */ }
      throw e;
    }
  }

  const placeOf = (ep) => [safeName(ep.show), `${safeName(ep.show)} - ${safeName(ep.name)}${ep.several ? ` [${safeName(ep.source)}]` : ''}.mp4`];
  const samePath = (a, b) => a.join('/') === b.join('/');

  // Make the list match the files that are in the folder. A file this browser doesn't
  // know is listed by its name, with "file:..." as its id until its show is opened (see adopt).
  async function checkFiles() {
    if (access !== 'granted') return;
    await cleanUp10().catch(warn);
    const found = new Map();
    for await (const [dir, d] of folder.entries()) {
      if (d.kind !== 'directory') continue;
      for await (const [name, f] of d.entries()) {
        if (f.kind === 'file' && name.startsWith(dir + ' - ') && name.endsWith('.mp4')) found.set(dir + '/' + name, [dir, name, f]);
      }
    }
    const done = (await tx(['eps'], 'readonly', (s) => asked(s.getAll()))).filter((e) => e.state === 'done');
    const gone = [];
    for (const e of done) {
      if (found.delete(e.path.join('/'))) continue;
      try { await fileAt(e.path); } catch (x) { if (x.name === 'NotFoundError') gone.push(e.id); else throw x; }
    }
    const fresh = [];
    for (const [key, [dir, name, f]] of found) {
      const file = await f.getFile();
      if (!file.size) continue;                      // being saved right now
      const m = /^(.*?)(?: \[([^\]]+)\])?(?: \(\d+\))?$/.exec(name.slice(dir.length + 3, -4));
      fresh.push({ id: 'file:' + key, vod: 'dir:' + dir, show: dir, name: m[1], order: parseFloat(m[1]) || 0, source: m[2] || '', several: !!m[2],
        path: [dir, name], size: file.size, savedAt: file.lastModified, state: 'done' });
    }
    if (!gone.length && !fresh.length) return;
    await tx(['eps'], 'readwrite', async (s) => {
      for (const id of gone) s.delete(id);
      const known = new Set((await asked(s.getAll())).filter((e) => e.path).map((e) => e.path.join('/')));
      for (const e of fresh) if (!known.has(e.path.join('/'))) s.put(e);
    });
    tell({ type: 'change' });
  }

  // Match files that were listed by name with the episodes of the show that is open
  async function adopt(episodes) {
    const loose = [...eps.values()].filter((e) => e.state === 'done' && e.id.startsWith('file:'));
    if (!loose.length) return;
    const pairs = [];
    for (const old of loose) {
      const ep = episodes.find((e) => !eps.has(e.id) && samePath(placeOf(e), old.path));
      if (ep) pairs.push([old, ep]);
    }
    if (!pairs.length) return;
    await tx(['eps'], 'readwrite', async (s) => {
      for (const [old, ep] of pairs) {
        const now = await asked(s.get(old.id));
        if (!now || await asked(s.get(ep.id))) continue;
        s.delete(old.id);
        s.put({ ...now, ...ep });
      }
    });
    tell({ type: 'change' });
  }

  // Version 1.0 also put a page and cover pictures into the folder
  async function cleanUp10() {
    let text;
    try { text = await (await (await folder.getFileHandle('Watch offline.html')).getFile()).text(); }
    catch (e) { return; }
    const m = /<script id="gg-data" type="application\/json">([\s\S]*?)<\/script>/.exec(text);
    if (!m) return;                                    // not ours
    for (const show of Object.values(JSON.parse(m[1]).shows)) {
      if (show.cover) await (await dirAt(show.cover.slice(0, -1))).removeEntry(show.cover[1]).catch(() => {});
    }
    await folder.removeEntry('Watch offline.html');
  }

  async function chooseFolder() {
    if (typeof window.showDirectoryPicker !== 'function') {
      ui.say('noPicker');
      return;
    }
    let dir;
    try { dir = await window.showDirectoryPicker({ id: 'gg-offline', mode: 'readwrite', startIn: 'videos' }); }
    catch (e) { if (e.name !== 'AbortError') { warn(e); ui.say('cantOpen', e.message); } return; }
    const same = folder && await folder.isSameEntry(dir).catch(() => false);
    await tx(['kv'], 'readwrite', (kv) => { kv.put(dir, 'folder'); });
    folder = dir; access = 'granted';
    try {
      // The list belongs to the folder, so a different folder starts with its own
      if (!same) await tx(['eps'], 'readwrite', async (s) => { for (const e of await asked(s.getAll())) if (e.state === 'done') s.delete(e.id); });
      await checkFiles();
    } catch (e) { warn(e); ui.say('cantRead', e.message); }
    folderReady();
  }
  // Chrome may want a click before a page may use the folder again
  async function allowFolder() {
    if (!folder) return chooseFolder();
    if (await folder.requestPermission({ mode: 'readwrite' }) !== 'granted') return refresh();
    access = 'granted';
    try { await checkFiles(); }
    catch (e) { warn(e); if (e.name === 'NotFoundError') ui.say('folderGone'); }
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

  class Refused extends Error {        // trying again won't help
    constructor(why, ...text) { super(why); this.text = text; }
  }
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
      if (!res.ok) throw new Refused(`HTTP ${res.status}`, ...(res.status === 404 ? ['gone'] : ['refused', res.status]));
      if (range && res.status !== 206) throw new Refused("The site didn't send the part that was asked for.", 'badData');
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
      if (!r.size || r.size > to - at + 1) throw new Refused('The site sent the wrong amount of data.', 'badData');
      parts.push(...r.parts);
      at += r.size;
      total = r.total;
    }
    return { parts, total };
  }

  // The safety check for episodes that come as a ready .mp4. A video file is a row of
  // labelled boxes that fill it exactly: this looks at every one of them, so a program,
  // a web page or a video with something else stuck onto it doesn't pass.
  // read(from, length) gives bytes of the file. Returns what is wrong, or '' if nothing is.
  const looksLikeMp4 = (b) => b.length >= 8 && String.fromCharCode(...b.subarray(4, 8)) === 'ftyp';
  async function mp4Fault(size, read) {
    const KNOWN = /^(ftyp|moov|mdat|free|skip|wide|pdin|udta|meta|uuid|sidx|ssix|styp|moof|mfra|prft|emsg)$/;
    const boxAt = (b, at, end) => {
      if (end - at < 8 || b.length < 8) return null;
      const d = new DataView(b.buffer, b.byteOffset, b.length);
      let len = d.getUint32(0), head = 8;
      if (len === 1) { if (b.length < 16) return null; len = d.getUint32(8) * 2 ** 32 + d.getUint32(12); head = 16; }
      else if (len === 0) len = end - at;            // up to the end of the file
      return len < head || at + len > end ? null : { type: String.fromCharCode(...b.subarray(4, 8)), len, head };
    };
    let moov = null, media = false;
    for (let at = 0; at < size;) {
      const b = await read(at, Math.min(16, size - at));
      if (!at && !looksLikeMp4(b)) return 'not an mp4';
      const x = boxAt(b, at, size);
      if (!x || !KNOWN.test(x.type)) return `unknown data at ${at}`;
      if (x.type === 'mdat' && x.len > x.head) media = true;
      if (x.type === 'moov') {
        if (moov || x.len > 64 * 1048576) return 'bad index';
        moov = await read(at + x.head, x.len - x.head);
      }
      at += x.len;
    }
    if (!moov || !media) return 'no video data';
    // moov > trak > mdia > hdlr says what kind of track it is
    const kinds = [];
    const walk = (b, path) => {
      for (let at = 0; at < b.length;) {
        const x = boxAt(b.subarray(at), at, b.length);
        if (!x) return;
        const body = b.subarray(at + x.head, at + x.len);
        if (x.type === path[0]) {
          if (path.length > 1) walk(body, path.slice(1));
          else kinds.push(String.fromCharCode(...body.subarray(8, 12)));
        }
        at += x.len;
      }
    };
    walk(moov, ['trak', 'mdia', 'hdlr']);
    return kinds.includes('vide') ? '' : 'no picture';
  }

  async function makePlan(ep, signal) {
    const kind = /\.(m3u8|mp4)$/i.exec(new URL(ep.id).pathname);
    if (!kind) throw new Refused('not a video address', 'unsafe');
    if (kind[1].toLowerCase() === 'mp4') {
      const { parts, total } = await getRange(ep.id, signal, 0, 15);
      if (!looksLikeMp4(new Uint8Array(await new Blob(parts).arrayBuffer()))) throw new Refused('not an mp4', 'unsafe');
      if (!total) throw new Refused("The site doesn't say how big this video is.", 'badData');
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
    if (/#EXT-X-KEY:(?!METHOD=NONE)|#EXT-X-SESSION-KEY/.test(text)) throw new Refused('protected', 'locked');
    if (/#EXT-X-(MAP|BYTERANGE)/.test(text) || !/#EXT-X-ENDLIST/.test(text)) throw new Refused("This kind of video can't be saved.", 'format');
    const segs = [];
    let dur = 0, jump = false;
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (line.startsWith('#EXTINF:')) dur = parseFloat(line.slice(8)) || 0;
      else if (line.startsWith('#EXT-X-DISCONTINUITY') && !line.startsWith('#EXT-X-DISCONTINUITY-')) jump = true;
      else if (line && line[0] !== '#') { segs.push({ url: new URL(line, url).href, dur, jump }); jump = false; }
    }
    if (!segs.length) throw new Refused('The site sent an empty video.', 'badData');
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
          show.note = navigator.onLine ? 'slow' : 'offline';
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
            if (plan.kind === 'mp4' && r.total && r.total !== plan.size) throw Object.assign(new Refused('The site replaced this video.', 'damaged'), { changed: true });
            return r;
          });
          const blob = new Blob(got.parts);
          if (!blob.size) throw new Refused('The site sent an empty piece of video.', 'badData');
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
    if (plan.kind === 'mp4') {
      const fault = await mp4Fault(plan.size, async (from, length) => {
        const pieces = [];
        for (let at = from; at < from + length;) {
          const i = Math.floor(at / PART), start = at - i * PART;
          const b = (await part(i)).slice(start, start + from + length - at);
          if (!b.size) throw Object.assign(new Error('wrong size'), { missing: true });
          pieces.push(b);
          at += b.size;
        }
        return new Uint8Array(await new Blob(pieces).arrayBuffer());
      });
      if (fault) throw Object.assign(new Refused(fault, 'unsafe'), { unsafe: true });
    }
    const taken = new Set([...eps.values()].filter((e) => e.state === 'done' && e.id !== id).map((e) => e.path.join('/')));
    const [dirName, first] = placeOf(ep);
    let name = first;
    for (let n = 2; taken.has(dirName + '/' + name); n++) name = first.replace(/\.mp4$/, ` (${n}).mp4`);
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
    await tx(['eps', 'parts', 'plans'], 'readwrite', async (s, parts, plans) => {
      const { state, turn, bytes, error, again, ...rest } = ep;
      // Listed by its name in the meantime (see checkFiles)
      for (const e of await asked(s.getAll())) if (e.state === 'done' && samePath(e.path, [dirName, name])) s.delete(e.id);
      s.put({ ...rest, state: 'done', path: [dirName, name], size, dur, savedAt: Date.now() });
      parts.delete(partsOf(id)); plans.delete(id);
    });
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
        s.put({ ...rec, bytes: 0, again: true, state: rec.again ? 'error' : 'queued', error: ['damaged'] });
      });
      return;
    }
    if (ep.state === 'saving' && (e.name === 'NotAllowedError' || e.name === 'NotFoundError')) {
      // The folder was moved or deleted, or Chrome took the permission back
      const allowed = await folder.queryPermission({ mode: 'readwrite' }) === 'granted';
      await patch(ep.id, (r) => ({ ...r, state: allowed ? 'error' : 'ready', error: ['noFolder'] }));
      return;
    }
    // Don't keep what didn't pass the safety check
    if (e.unsafe) await tx(['parts', 'plans'], 'readwrite', (parts, plans) => { parts.delete(partsOf(ep.id)); plans.delete(ep.id); });
    const text = e.name === 'QuotaExceededError' ? ['full'] : e instanceof Refused ? e.text : ['other', e.message];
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
          if (!audio.rate) throw new Refused("The sound of this video can't be saved.", 'format');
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
            else if (b[q] === 0x24) throw new Refused("This kind of video (HEVC) can't be saved yet.", 'format');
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
    if (!video.size.length || !video.sps || !video.pps) throw Object.assign(new Refused('No picture was found in this video.', 'unsafe'), { unsafe: true });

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
  // 6. The panel on the site: what is downloading and what is saved
  //    env: { t(key, ...values), lang(), name(text), closed(), act: {...} }
  // ---------------------------------------------------------------
  const svg = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    down: svg('<path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/>'),
    done: svg('<path d="m5 13 4.5 4.5L19 7"/>', 2.6),
    close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
    pause: svg('<path d="M9 6v12M15 6v12"/>', 2.6),
    resume: svg('<path d="M8 5.5v13l10.5-6.5z"/>'),
    retry: svg('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 3.5V8H15"/>'),
    folder: svg('<path d="M3.5 7.5v10a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2H12l-2-2.5H5.5a2 2 0 0 0-2 2z"/>'),
    bin: svg('<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10.2 11v5M13.8 11v5"/>', 1.8)
  };

  function makeUi(root, env) {
    const { t } = env;
    const CSS = `
      .gg-page { --bg:#f8f9fc; --fg:#252738; --card:#fff; --pink:#ef4470; --line:#e6e8f0; --soft:#eef0f5; --dim:#6b6f83; --tint:#fce8ee; --bad:#d32f2f; --good:#1f9565; }
      .gg-dark { --bg:#151515; --fg:#ededed; --card:#1e1e1e; --pink:#d9325c; --line:#333; --soft:#292929; --dim:#a3a3a3; --tint:#3a2028; --bad:#f58a8a; --good:#4cc38a; color-scheme:dark; }
      .gg-page { position:fixed; inset:0; z-index:2147483000; color:var(--fg); text-align:left;
        font:14px/1.5 "Noto Sans Variable","Noto Sans","PingFang TC","PingFang SC","Microsoft JhengHei","Microsoft YaHei",system-ui,sans-serif; }
      [hidden] { display:none !important; }
      * { box-sizing:border-box; }
      svg { width:18px; height:18px; flex:none; display:block; }
      .shade { position:absolute; inset:0; background:#0007; animation:fade .18s; }
      .panel { position:absolute; top:12px; right:12px; bottom:12px; width:min(460px,calc(100vw - 24px)); display:flex; flex-direction:column; overflow:hidden;
        background:var(--bg); border:1px solid var(--line); border-radius:32px; outline:none; animation:slide .22s cubic-bezier(.2,.8,.3,1); }
      @keyframes fade { from { opacity:0; } } @keyframes slide { from { opacity:0; transform:translateX(32px); } }
      @media (prefers-reduced-motion:reduce) { .shade, .panel { animation:none; } }
      .top { display:flex; align-items:center; gap:12px; padding:20px 16px 14px 24px; }
      .scroll { flex:1; min-height:0; overflow:auto; overscroll-behavior:contain; scrollbar-width:thin; padding:2px 16px 16px; }
      .foot { display:flex; align-items:center; gap:10px; padding:10px 12px 10px 24px; border-top:1px solid var(--line); background:var(--card); }
      .foot:empty { display:none; } .foot svg { color:var(--dim); }
      h1 { font-size:20px; line-height:1.3; font-weight:700; margin:0; } h2 { font-size:15px; line-height:1.4; font-weight:600; margin:0; overflow-wrap:anywhere; }
      .dim { color:var(--dim); font-size:12px; } .grow { flex:1; min-width:0; }
      .cut { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      button { font:inherit; font-size:13px; font-weight:500; color:inherit; background:var(--card); border:1px solid var(--line); border-radius:999px;
        height:36px; padding:0 14px; cursor:pointer; white-space:nowrap; flex:none; transition:background .15s,border-color .15s,color .15s; }
      button:hover { border-color:var(--pink); color:var(--pink); } button:focus-visible { outline:2px solid var(--pink); outline-offset:2px; }
      button.main { background:var(--pink); border-color:var(--pink); color:#fff; } button.main:hover { filter:brightness(1.07); color:#fff; }
      button.plain { background:none; border-color:transparent; color:var(--dim); padding:0 10px; } button.plain:hover { background:var(--soft); color:var(--fg); }
      button.icon { width:36px; padding:0; display:inline-flex; align-items:center; justify-content:center; }
      .card { background:var(--card); border:1px solid var(--line); border-radius:24px; padding:16px; margin-bottom:12px; }
      .head { display:flex; align-items:flex-start; gap:8px; margin-bottom:12px; } .head .btns { margin:-6px -6px 0 0; }
      .btns { display:flex; align-items:center; gap:2px; }
      .note { background:var(--tint); border-color:transparent; padding:18px 20px; } .note p { margin:6px 0 14px; color:var(--fg); font-size:13px; opacity:.85; }
      .note .btns { gap:8px; }
      .tip { margin:0 0 4px; } .group { font-size:13px; font-weight:600; padding:12px 0 2px; border-top:1px solid var(--line); margin-top:8px; overflow-wrap:anywhere; }
      .group small { font-size:12px; font-weight:400; color:var(--dim); margin-left:6px; white-space:nowrap; }
      .job { display:flex; align-items:center; gap:12px; min-height:44px; padding:3px 0; margin-right:-6px; }
      .job b { flex:none; min-width:36px; max-width:120px; font-weight:600; font-size:14px; font-variant-numeric:tabular-nums; }
      .job .dim { display:block; font-variant-numeric:tabular-nums; }
      .bar { height:4px; border-radius:9px; background:var(--soft); overflow:hidden; margin-top:5px; } .bar i { display:block; height:100%; width:0; background:var(--pink); border-radius:9px; transition:width .3s; }
      .err { color:var(--bad); }
      .eps { display:grid; grid-template-columns:repeat(auto-fill,minmax(76px,1fr)); gap:8px; }
      .ep { display:flex; align-items:center; justify-content:center; gap:4px; height:36px; min-width:0; padding:0 10px; font-size:13px; font-weight:500; line-height:1;
        background:var(--bg); border:1px solid var(--line); border-radius:999px; }
      .ep svg { width:13px; height:13px; } .source { margin:12px 0 6px; } .head + .source { margin-top:0; }
      .ep.del { border-color:var(--bad); color:var(--bad); } .ep.del:hover { background:var(--bad); color:var(--card); }
      .empty { text-align:center; padding:72px 24px; } .empty svg { width:40px; height:40px; margin:0 auto 14px; color:var(--dim); } .empty p { margin:6px 0 0; font-size:13px; }
      .toast { position:absolute; left:16px; right:16px; bottom:72px; background:var(--fg); color:var(--bg); border-radius:18px; padding:12px 18px; font-size:13px; z-index:3; }
      @media (max-width:560px) { .panel { inset:auto 0 0 0; width:100%; height:88%; border-radius:28px 28px 0 0; border-width:1px 0 0; animation-name:rise; } .top { padding-left:20px; } }
      @keyframes rise { from { opacity:0; transform:translateY(48px); } }`;
    const el = (tag, props, ...kids) => {
      const n = document.createElement(tag);
      for (const k in props || {}) {
        if (k === 'on') n.addEventListener('click', props.on);
        else if (k === 'icon') n.innerHTML = ICON[props.icon];
        else if (k in n && k !== 'style') n[k] = props[k];
        else n.setAttribute(k, props[k]);
      }
      n.append(...kids.filter((x) => x !== null && x !== undefined && x !== false));
      return n;
    };
    const iconButton = (icon, label, on) => el('button', { className: 'plain icon', icon, title: label, 'aria-label': label, on });
    const size = (b) => b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : Math.max(b ? 1 : 0, Math.round(b / 1e6)) + ' MB';
    const time = (s) => {
      const min = Math.round(s / 60);
      return min >= 60 ? t('hours', Math.floor(min / 60), min % 60) : min ? t('minutes', min) : t('seconds');
    };
    const page = el('div', { className: 'gg-page' });
    const panel = el('div', { className: 'panel', role: 'dialog', 'aria-modal': 'true', tabIndex: -1 });
    const top = el('div', { className: 'top' }), foot = el('div', { className: 'foot' });
    const notes = el('div'), work = el('div'), shows = el('div');
    panel.append(top, el('div', { className: 'scroll' }, notes, work, shows), foot);
    page.append(el('div', { className: 'shade', on: () => close() }), panel);
    root.append(el('style', { textContent: CSS }), page);
    page.hidden = true;

    let data = { eps: [], jobs: [], folder: '', access: 'granted' };
    let removing = null, sure = null, toast = null;

    // A button that must be clicked twice. Until the first click it can be just an icon.
    const twice = (id, label, ask, go, icon) => {
      const click = () => {
        if (sure === id) { sure = null; go(); }
        else { sure = id; setTimeout(() => { if (sure === id) { sure = null; render(); } }, 4000); }
        render();
      };
      return sure === id ? el('button', { className: 'main', on: click }, ask)
        : icon ? iconButton(icon, label, click) : el('button', { className: 'plain', on: click }, label);
    };

    const epPill = (e) => {
      const del = removing === e.vod;
      const n = el(del ? 'button' : 'span', del ? { className: 'ep del', icon: 'close', title: t('deleteOne', e.name), 'aria-label': t('deleteOne', e.name), on: () => env.act.remove(e.id) }
        : { className: 'ep', title: `${e.path.join(' / ')} (${size(e.size)})` });
      n.append(el('span', { className: 'cut' }, env.name(e.name)));
      return n;
    };
    const inOrder = (vod) => data.eps.filter((e) => e.vod === vod).sort((a, b) => a.source < b.source ? -1 : a.source > b.source ? 1 : a.order - b.order);

    // What a download is doing right now
    function jobText(j) {
      const L = j.live || {};
      const left = L.speed > 1000 && L.size ? (L.size - L.bytes) / L.speed : 0;
      if (j.state === 'downloading') {
        return L.note ? t(L.note) : [L.size ? `${size(L.bytes)} / ${size(L.size)}` : size(j.bytes || 0),
          L.speed > 1000 ? (L.speed / 1e6).toFixed(1) + ' MB/s' : '', left ? time(left) : ''].filter(Boolean).join(' · ');
      }
      if (j.state === 'queued') return t('queued');
      if (j.state === 'paused') return t('paused') + (j.bytes ? ` · ${size(j.bytes)}` : '');
      if (j.state === 'error') return errorText(j.error);
      return t(data.access === 'granted' ? 'saving' : data.access === 'none' ? 'readyChoose' : 'readyAllow');
    }
    function jobRow(j) {
      const text = el('span', { className: 'dim' + (j.state === 'error' ? ' err' : '') });
      const fill = el('i');
      moving.set(j.id, { text, fill });
      return el('div', { className: 'job' },
        el('b', { className: 'cut', title: j.name }, env.name(j.name)),
        el('div', { className: 'grow' }, text, j.state === 'downloading' && el('div', { className: 'bar' }, fill)),
        el('div', { className: 'btns' },
          /queued|downloading/.test(j.state) && iconButton('pause', t('pause'), () => env.act.pause([j.id])),
          j.state === 'paused' && iconButton('resume', t('resume'), () => env.act.resume([j.id])),
          j.state === 'error' && iconButton('retry', t('retry'), () => env.act.resume([j.id])),
          j.state !== 'saving' && twice('x' + j.id, t('cancel'), t('cancelSure'), () => env.act.remove(j.id), 'close')));
    }
    // Episodes of one show together, in the order they will be downloaded
    function jobRows(jobs) {
      const groups = new Map();
      for (const j of jobs) {
        const k = j.vod + '|' + j.source;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(j);
      }
      return [...groups.values()].flatMap((g) => [
        el('div', { className: 'group' }, env.name(g[0].show), g[0].several ? el('small', {}, env.name(g[0].source)) : null), ...g.map(jobRow)]);
    }

    // Each part of the panel is only rebuilt when something in it changed, so a button
    // isn't replaced under the mouse every time the progress moves.
    const moving = new Map();      // download -> the text and bar that move
    const shown = new Map();
    const labelOf = (b) => b.getAttribute('aria-label') || b.textContent;
    function part(box, key, build) {
      const now = JSON.stringify([env.lang(), key]);
      if (shown.get(box) === now) return;
      shown.set(box, now);
      const f = root.activeElement;
      const label = f && box.contains(f) ? labelOf(f) : null;
      box.replaceChildren(...build().filter(Boolean));
      if (label !== null) ([...box.querySelectorAll('button')].find((x) => labelOf(x) === label) || panel).focus({ preventScroll: true });
    }
    const names = (list) => list.map((e) => [env.name(e.show), env.name(e.name), e.source && env.name(e.source)]);

    function render() {
      if (page.hidden) return;
      const { access, jobs } = data;
      const total = data.eps.reduce((n, e) => n + (e.size || 0), 0);
      panel.setAttribute('aria-label', t('downloaded'));
      page.lang = env.lang();
      part(top, [data.eps.length, total], () => [
        el('div', { className: 'grow' }, el('h1', {}, t('downloaded')),
          el('div', { className: 'dim' }, data.eps.length ? t('count', data.eps.length, size(total)) : t('nothing'))),
        iconButton('close', t('close'), close)
      ]);
      part(foot, [data.folder, access], () => data.folder && access === 'granted' ? [
        el('span', { icon: 'folder' }), el('div', { className: 'grow cut dim', title: data.folder }, t('inFolder', data.folder)),
        el('button', { className: 'plain', on: env.act.choose }, t('change'))
      ] : []);
      part(notes, [access, data.folder], () => [
        access === 'none' && el('div', { className: 'card note' }, el('h2', {}, t('chooseTitle')), el('p', {}, t('chooseText')),
          el('div', { className: 'btns' }, el('button', { className: 'main', on: env.act.choose }, t('choose')))),
        access === 'prompt' && el('div', { className: 'card note' }, el('h2', {}, t('allowTitle', data.folder)), el('p', {}, t('allowText')),
          el('div', { className: 'btns' }, el('button', { className: 'main', on: env.act.allow }, t('allow')), el('button', { on: env.act.choose }, t('chooseOther'))))
      ]);
      part(work, [access, sure, names(jobs), jobs.map((j) => [j.id, j.state, j.error])], () => {
        moving.clear();
        const run = jobs.filter((j) => /queued|downloading/.test(j.state)), held = jobs.filter((j) => /paused|error/.test(j.state));
        return [jobs.length > 0 && el('div', { className: 'card' },
          el('div', { className: 'head', style: 'margin-bottom:0' }, el('h2', { className: 'grow' }, t('downloading')),
            jobs.length > 1 && el('div', { className: 'btns' },
              run.length > 0 && el('button', { className: 'plain', on: () => env.act.pause(run.map((j) => j.id)) }, t('pauseAll')),
              !run.length && held.length > 0 && el('button', { className: 'plain', on: () => env.act.resume(held.map((j) => j.id)) }, t('resumeAll')),
              twice('all', t('cancelAll'), t('cancelAllSure'), () => env.act.cancelAll()))),
          el('p', { className: 'dim tip' }, t('keepOpen')), ...jobRows(jobs))];
      });
      for (const j of jobs) {
        const m = moving.get(j.id);
        if (!m) continue;
        const text = jobText(j);
        if (m.text.textContent !== text) m.text.textContent = text;
        m.fill.style.width = (j.live ? j.live.share * 100 : 0) + '%';
      }
      part(shows, [access, removing, sure, data.eps, names(data.eps), !jobs.length], () => {
        const newest = {};
        for (const e of data.eps) newest[e.vod] = Math.max(newest[e.vod] || 0, e.savedAt || 0);
        const cards = Object.keys(newest).sort((a, b) => newest[b] - newest[a]).map((vod) => {
          const all = inOrder(vod);
          const several = new Set(all.map((e) => e.source)).size > 1;
          const may = access === 'granted', on = removing === vod;
          return el('div', { className: 'card' },
            el('div', { className: 'head' },
              el('div', { className: 'grow' }, el('h2', {}, env.name(all[0].show)), el('div', { className: 'dim' }, t('count', all.length, size(all.reduce((n, e) => n + (e.size || 0), 0))))),
              may && el('div', { className: 'btns' },
                on && twice('v' + vod, t('deleteAll'), t('deleteAllSure', all.length), () => { removing = null; env.act.removeShow(vod); }),
                on ? el('button', { className: 'plain', on: () => { removing = null; render(); } }, t('finish'))
                  : iconButton('bin', t('delete'), () => { removing = vod; render(); }))),
            ...[...new Set(all.map((e) => e.source))].flatMap((source) => [several && el('div', { className: 'dim source' }, env.name(source)),
              el('div', { className: 'eps' }, ...all.filter((e) => e.source === source).map(epPill))]));
        });
        if (!cards.length && !jobs.length) {
          cards.push(el('div', { className: 'empty', icon: 'down' }, el('h2', {}, t('emptyTitle')), el('p', { className: 'dim' }, t('emptyText'))));
        }
        return cards;
      });
    }

    // While the panel is open, keys don't reach the site's player behind it.
    // Enter and so on still do their normal thing, and Tab stays in the panel.
    window.addEventListener('keydown', (ev) => {
      if (page.hidden || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (ev.key === 'Escape') { close(); ev.preventDefault(); }
      if (ev.key === 'Tab') {
        const all = [...panel.querySelectorAll('button')];
        const at = all.indexOf(root.activeElement);
        if (at < 0 || at === (ev.shiftKey ? 0 : all.length - 1)) { all[ev.shiftKey ? all.length - 1 : 0].focus(); ev.preventDefault(); }
      }
      ev.stopImmediatePropagation();
    }, true);

    function say(...text) {
      if (toast) toast.remove();
      const n = toast = el('div', { className: 'toast', role: 'status' }, t(...text));
      panel.append(n);
      setTimeout(() => n.remove(), 7000);
    }
    const html = document.documentElement;
    let before = null;
    function open() {
      if (!page.hidden) return;
      before = [html.style.overflow, html.style.scrollbarGutter];
      if (window.innerWidth > html.clientWidth) html.style.scrollbarGutter = 'stable';   // so the page doesn't jump sideways
      html.style.overflow = 'hidden';
      page.hidden = false;
      render();
      panel.focus({ preventScroll: true });
    }
    function close() {
      if (page.hidden) return;
      removing = sure = null;
      page.hidden = true;
      [html.style.overflow, html.style.scrollbarGutter] = before;
      env.closed();
    }
    return {
      open, close, say,
      isOpen: () => !page.hidden,
      dark: (on) => page.classList.toggle('gg-dark', on),
      update: (d) => { data = d; render(); }
    };
  }

  // ---------------------------------------------------------------
  // 7. On the site: the panel
  // ---------------------------------------------------------------
  const host = document.createElement('div');
  host.id = 'gg-offline';
  // The site shows names in the language you picked by converting all text on its pages.
  // Names from its server are in one script only, so they are put where the site converts
  // them (inside our element, where they aren't visible) and read back from there.
  const names = new Map();
  function nameOf(text) {
    if (!/[\u3400-\u9fff]/.test(text)) return text;
    let n = names.get(text);
    if (!n) { names.set(text, n = document.createElement('span')); n.textContent = text; host.append(n); }
    return n.textContent;
  }
  new MutationObserver(() => { draw(); scan(); }).observe(host, { childList: true, characterData: true, subtree: true });

  const ui = makeUi(host.attachShadow({ mode: 'open' }), {
    t, lang, name: nameOf,
    closed: () => draw(),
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
  new MutationObserver(() => { theme(); draw(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'lang'] });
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
        await tx(['eps'], 'readwrite', (s) => { for (const id of gone) s.delete(id); });
        // A show with nothing left: take its folder away too, if nothing else is in it
        for (const dir of new Set(saved.map((e) => e.path[0]))) {
          if ([...eps.values()].some((e) => e.state === 'done' && !gone.has(e.id) && e.path[0] === dir)) continue;
          try {
            const d = await dirAt([dir]);
            const left = [];
            for await (const name of d.keys()) left.push(name);
            if (left.every((n) => /^(\.DS_Store|Thumbs\.db|desktop\.ini)$/i.test(n))) await folder.removeEntry(dir, { recursive: true });
          } catch (x) { /* already gone */ }
        }
      }
    } catch (e) { warn(e); ui.say('cantDelete', e.message); }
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
    if (access === 'granted') checkFiles().catch((e) => { warn(e); if (e.name === 'NotFoundError') ui.say('folderGone'); });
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
          id: url, vod: String(vod), show: info.vod_name || `GiriGiri ${vod}`,
          name: at < 0 ? String(i + 1) : part.slice(0, at).trim(), order: i,
          source: LANG[from[n]] || from[n] || String(n + 1), several: lists.length > 1
        };
      }));
    })();
    vods.set(vod, { at: Date.now(), data });
    data.catch((e) => { warn(e); setTimeout(() => { vods.delete(vod); scan(); }, 15000); });
    return data;
  }

  const style = document.createElement('style');
  style.textContent = `
    .gg-off-ep { position:relative; padding-left:8px !important; padding-right:30px !important; }
    .gg-off-b { position:absolute; right:6px; top:50%; width:24px; height:24px; margin-top:-12px; border-radius:50%; display:flex; align-items:center; justify-content:center;
      cursor:pointer; color:var(--muted-foreground,#6b6f83); font:700 11px/1 system-ui,sans-serif; --p:0; }
    .gg-off-b:hover, .gg-off-b:focus-visible { background:var(--primary,#ef4470); color:#fff; outline:none; }
    .gg-off-b svg { width:14px; height:14px; pointer-events:none; }
    .gg-off-b[data-s=done] { color:#23a26d; } .gg-off-b[data-s=done]:hover { color:#fff; }
    .gg-off-b[data-s=error] { color:var(--destructive,#d32f2f); }
    [aria-current=true] > .gg-off-b { color:#fff !important; } [aria-current=true] > .gg-off-b:hover { background:#fff3; }
    .gg-off-b[data-s=busy]::before { content:""; position:absolute; inset:2px; border-radius:50%;
      background:conic-gradient(var(--primary,#ef4470) calc(var(--p)*1%), color-mix(in srgb,var(--muted-foreground,#6b6f83) 30%,transparent) 0); -webkit-mask:radial-gradient(circle,#0000 6.5px,#000 7px); mask:radial-gradient(circle,#0000 6.5px,#000 7px); }
    [aria-current=true] > .gg-off-b[data-s=busy]::before { background:conic-gradient(#fff calc(var(--p)*1%), #fff6 0); }
    .gg-off-row { display:flex; justify-content:flex-end; margin-bottom:10px; }
    .gg-off-all, .gg-off-top { display:inline-flex; align-items:center; gap:6px; border:1px solid var(--border,#e6e8f0); border-radius:999px; background:var(--background,#f8f9fc); color:var(--foreground,#252738);
      font-size:12px; font-weight:500; line-height:1; padding:0 14px 0 12px; height:36px; cursor:pointer; white-space:nowrap; flex-shrink:0; transition:color .15s,border-color .15s; }
    .gg-off-top { border-color:transparent; background:var(--muted,#eef0f5); padding:0 12px; }
    .gg-off-all:hover, .gg-off-top:hover, .gg-off-all:focus-visible, .gg-off-top:focus-visible { color:var(--primary,#ef4470); border-color:var(--primary,#ef4470); outline:none; }
    .gg-off-all svg, .gg-off-top svg { width:16px; height:16px; }
    .gg-off-top b { background:var(--primary,#ef4470); color:#fff; border-radius:99px; font-size:11px; padding:3px 7px; }
    .gg-off-top.gg-off-loose { position:fixed; left:16px; bottom:76px; z-index:60; }
    @media (max-width:767px) { .gg-off-top span { display:none; } }`;
  const badges = new WeakMap();   // download button -> episode
  const rows = new WeakMap();     // "Download all" button -> episodes

  const topButton = document.createElement('button');
  topButton.type = 'button';
  topButton.className = 'gg-off-top';
  topButton.innerHTML = ICON.down + '<span></span><b hidden></b>';

  function setBadge(b, ep) {
    const rec = eps.get(ep.id);
    const L = live.get(ep.id);
    const s = !rec ? 'none' : rec.state === 'done' ? 'done' : rec.state === 'error' ? 'error' : 'busy';
    const share = rec && /ready|saving/.test(rec.state) ? 100 : L ? Math.round(L.share * 100) : 0;
    const text = s === 'none' ? t('get', ep.name) : s === 'done' ? t('got', ep.name) : s === 'error' ? t('failed', ep.name, errorText(rec.error))
      : t('busy', ep.name, rec.state === 'paused' ? t('paused') : rec.state === 'queued' ? t('queued') : share + '%');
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
    const text = b.dataset.sure ? t('allSure', left) : left ? t(left === list.length ? 'all' : 'others', left)
      : t(list.every((e) => eps.get(e.id).state === 'done') ? 'allGot' : 'allBusy');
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
      draw();
      const m = /^\/(?:play|detail)\/(\d+)/.exec(location.pathname);
      if (!m) return;
      let sources;
      try { sources = await getVod(m[1]); } catch (e) { return; }
      if (!location.pathname.includes('/' + m[1])) return;
      adopt(sources.flat().filter(Boolean)).catch(warn);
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
      // The site shows names converted to the language you picked
      const same = (x) => x && (x.name === label || nameOf(x.name) === label);
      if (!link && !same(ep)) ep = from.find(same);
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
    else openPanel();
  }
  for (const type of ['click', 'keydown', 'pointerdown', 'mousedown', 'auxclick']) window.addEventListener(type, onButton, true);

  function start(list) {
    add(list).catch((e) => { warn(e); ui.open(); ui.say('cantStart', e.message); });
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
      const count = topButton.lastChild, name = topButton.children[1];
      if (topButton.dataset.now !== lang()) {
        topButton.dataset.now = lang();
        name.textContent = t('downloaded');
        topButton.title = t('topTitle');
        topButton.setAttribute('aria-label', t('downloaded'));
        count.title = t('still');
      }
      const text = jobs.length ? String(jobs.length) : '';
      if (count.textContent !== text) { count.textContent = text; count.hidden = !text; }
      for (const b of document.querySelectorAll('.gg-off-b')) { const ep = badges.get(b); if (ep) setBadge(b, ep); }
      for (const b of document.querySelectorAll('.gg-off-all')) { const l = rows.get(b); if (l) setRow(b, l); }
      if (ui.isOpen()) {
        ui.update({
          eps: all.filter((e) => e.state === 'done'), folder: folder ? folder.name : '', access,
          jobs: jobs.map((e) => ({ ...e, live: live.get(e.id) || null }))
        });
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
