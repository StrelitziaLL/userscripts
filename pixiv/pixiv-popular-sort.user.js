// ==UserScript==
// @name         Pixiv: sort by popularity
// @namespace    linze.pixiv-popular-sort
// @version      1.0
// @description  Tag searches and artist pages on pixiv sorted by bookmarks, like Premium's Popular sort, without Premium.
// @homepageURL  https://github.com/StrelitziaLL/userscripts
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/pixiv/pixiv-popular-sort.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/pixiv/pixiv-popular-sort.user.js
// @match        https://www.pixiv.net/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_listValues
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
  'use strict';

  // ---------- URL parsing ----------

  const TAG_TABS = { artworks: 'all', illustrations: 'illust_and_ugoira', manga: 'manga' };
  const ARTIST_TABS = { artworks: 'all', illustrations: 'illusts', manga: 'manga' };

  function pageParam(params) {
    const p = parseInt(params.get('p'), 10);
    return Number.isFinite(p) && p >= 1 ? p : 1;
  }

  const S_MODES = ['s_tag', 's_tag_full', 's_tc'];
  const EXTRA_PARAMS = ['ai_type', 'ecd', 'hgt', 'hlt', 'ratio', 'scd', 'tool', 'wgt', 'wlt'];

  function parseRoute(url) {
    let u;
    try { u = new URL(url, 'https://www.pixiv.net'); } catch { return null; }
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] && /^[a-z]{2}$/.test(parts[0])) parts.shift();
    if (parts[0] === 'tags' && parts.length === 3 && TAG_TABS[parts[2]]) {
      let tag;
      try { tag = decodeURIComponent(parts[1]); } catch { return null; }
      const mode = ['safe', 'r18'].includes(u.searchParams.get('mode')) ? u.searchParams.get('mode') : 'all';
      const extra = {};
      for (const k of EXTRA_PARAMS) if (u.searchParams.get(k)) extra[k] = u.searchParams.get(k);
      const sMode = u.searchParams.get('s_mode');
      return {
        kind: 'tag', tag, mode, type: TAG_TABS[parts[2]],
        sMode: S_MODES.includes(sMode) ? sMode : 's_tag', page: pageParam(u.searchParams), extra,
      };
    }
    if (parts[0] === 'users' && /^\d+$/.test(parts[1] || '') && parts.length === 3 && ARTIST_TABS[parts[2]]) {
      return { kind: 'artist', userId: parts[1], category: ARTIST_TABS[parts[2]], page: pageParam(u.searchParams) };
    }
    return null;
  }

  function routeKey(route) {
    const { page, ...rest } = route;
    return JSON.stringify(rest);
  }

  // ---------- bookmark-count cache ----------
  // One storage key per work ("c:<id>"), so a save only writes what changed.

  const CACHE_PREFIX = 'c:';
  const WORK_FIELDS = ['bookmarkCount', 'createDate', 'xRestrict', 'aiType', 'userId', 'tags', 'title', 'userName', 'url', 'pageCount', 'illustType'];

  // ~15,000 works is about 1.5 MB of userscript storage.
  function createCountCache({ store, now = Date.now, maxAgeMs = 7 * 86400e3, maxEntries = 15000 }) {
    const pending = new Map();
    let count = store.keys().filter((k) => k.startsWith(CACHE_PREFIX)).length;

    function decode(id, row) {
      if (!Array.isArray(row) || now() - row[0] > maxAgeMs) return undefined;
      const w = { id };
      WORK_FIELDS.forEach((f, i) => { w[f] = row[i + 1]; });
      return w;
    }

    return {
      get(id) {
        id = String(id);
        if (pending.has(id)) return decode(id, pending.get(id));
        const row = store.get(CACHE_PREFIX + id);
        const w = decode(id, row);
        if (row !== undefined && !w) { store.del(CACHE_PREFIX + id); count--; }
        return w;
      },
      set(w) {
        pending.set(String(w.id), [now(), ...WORK_FIELDS.map((f) => w[f])]);
      },
      flush() {
        for (const [id, row] of pending) {
          if (store.get(CACHE_PREFIX + id) === undefined) count++;
          store.set(CACHE_PREFIX + id, row);
        }
        pending.clear();
        if (count > maxEntries) {
          const all = store.keys().filter((k) => k.startsWith(CACHE_PREFIX))
            .map((k) => [k, (store.get(k) || [0])[0]])
            .sort((a, b) => a[1] - b[1]);
          const keep = Math.floor(maxEntries * 0.9);
          for (const [k] of all.slice(0, Math.max(0, all.length - keep))) store.del(k);
          count = Math.min(all.length, keep);
        }
      },
      clear() {
        pending.clear();
        for (const k of store.keys()) if (k.startsWith(CACHE_PREFIX)) store.del(k);
        count = 0;
      },
    };
  }

  // ---------- cross-tab pacing ----------
  // Only one pixiv tab scans at a time: a Web Lock, which the browser frees by itself when a
  // tab closes or crashes. Lookups from all tabs share, through storage, a rate (halved when
  // pixiv says "too many requests", recovering slowly and never above 1 per second), a cap
  // per 10 minutes, and a cool-down after each rate limit.

  const LOCK_NAME = 'pixiv-popular-sort-scan';
  const COOL_BASE_MS = 10 * 60000;
  const COOL_MAX_MS = 40 * 60000;
  const RATE_STEP_OKS = 200;
  const RATE_STEP = 0.25;
  const BUCKET_MS = 60000;
  const CANCEL_POLL_MS = 1000;

  function createPacer({ store, now = Date.now, sleep, locks, ratePerSec = 1, minRate = 0.25, maxRate = 1, windowMs = 600000, windowMax = 400 }) {
    let queued = false;
    let oks = 0;
    let nextSlot = 0;
    let chain = Promise.resolve();
    const rate = () => Math.min(maxRate, store.get('rate', ratePerSec));

    function buckets() {
      const cutoff = now() - windowMs;
      return (store.get('window', []) || []).filter(([t]) => t + BUCKET_MS > cutoff);
    }
    function windowCount() { return buckets().reduce((n, [, c]) => n + c, 0); }
    function countOne() {
      const b = buckets();
      const slot = Math.floor(now() / BUCKET_MS) * BUCKET_MS;
      const last = b[b.length - 1];
      if (last && last[0] === slot) last[1]++; else b.push([slot, 1]);
      store.set('window', b);
    }

    return {
      // Resolves to a release function once this scan may run, or null if cancelled first.
      async acquireLease({ isCancelled = () => false, onQueued = () => {} } = {}) {
        let release;
        const held = new Promise((r) => { release = r; });
        let granted = false;
        const grant = () => { granted = true; return held; };
        const free = await new Promise((resolve) => {
          locks.request(LOCK_NAME, { ifAvailable: true }, (lock) => { if (!lock) { resolve(false); return null; } resolve(true); return grant(); });
        });
        if (!free) {
          queued = true;
          onQueued();
          const ac = new AbortController();
          const waiting = locks.request(LOCK_NAME, { signal: ac.signal }, grant).catch(() => {});
          let done = false;
          waiting.then(() => { done = true; });
          while (!granted && !done) {
            if (isCancelled()) { ac.abort(); queued = false; return null; }
            await sleep(CANCEL_POLL_MS);
          }
          queued = false;
          if (!granted) return null;
        }
        let released = false;
        return () => { if (!released) { released = true; release(); } };
      },
      take() {
        const run = async () => {
          for (;;) {
            const cool = store.get('coolUntil', 0);
            if (now() < cool) { await sleep(cool - now()); continue; }
            if (now() < nextSlot) { await sleep(nextSlot - now()); continue; }
            const b = buckets();
            if (b.reduce((n, [, c]) => n + c, 0) >= windowMax) { await sleep(b[0][0] + BUCKET_MS + windowMs - now()); continue; }
            break;
          }
          nextSlot = now() + 1000 / rate();
          countOne();
        };
        const p = chain.then(run);
        chain = p.catch(() => {});
        return p;
      },
      // True when this starts a new cool-down; reports inside a running one are the same burst.
      reportRateLimited() {
        if (now() < store.get('coolUntil', 0)) return false;
        const streak = store.get('coolStreak', 0) + 1;
        store.set('coolStreak', streak);
        store.set('coolUntil', now() + Math.min(COOL_BASE_MS * 2 ** (streak - 1), COOL_MAX_MS));
        store.set('rate', Math.max(minRate, rate() / 2));
        oks = 0;
        return true;
      },
      reportOk() {
        if (store.get('coolStreak', 0)) store.set('coolStreak', 0);
        if (++oks >= RATE_STEP_OKS) {
          oks = 0;
          if (rate() < maxRate) store.set('rate', Math.min(maxRate, rate() + RATE_STEP));
        }
      },
      rate,
      windowCount,
      state() {
        return { queued, coolingUntil: store.get('coolUntil', 0) };
      },
    };
  }

  // ---------- pixiv API ----------

  class RateLimitError extends Error {}

  function thumbFromSearch(d) {
    return {
      id: String(d.id), createDate: d.createDate, xRestrict: d.xRestrict, aiType: d.aiType, userId: String(d.userId),
      tags: d.tags || [], title: d.title, userName: d.userName, url: d.url, pageCount: d.pageCount, illustType: d.illustType,
    };
  }

  function createApi(fetchFn) {
    async function get(url, { nullOnError = false } = {}) {
      const r = await fetchFn(url, { credentials: 'same-origin' });
      let j = null;
      try { j = await r.json(); } catch { /* not JSON */ }
      if (r.status === 429) throw new RateLimitError('pixiv rate limit (429)');
      if (j && j.error && nullOnError) return null; // deleted, private or restricted work
      if (r.status === 403) throw new RateLimitError('pixiv refused (403)');
      if (!r.ok || !j || j.error) throw new Error('pixiv request failed (' + r.status + '): ' + url);
      return j.body;
    }

    return {
      async search({ word, mode, type, sMode, p, extra }) {
        const q = new URLSearchParams({ word, order: 'date_d', mode, p: String(p), s_mode: sMode, type, lang: 'en', ...(extra || {}) });
        const b = await get(`/ajax/search/artworks/${encodeURIComponent(word)}?${q}`);
        const im = b.illustManga || { total: 0, data: [] };
        const pop = b.popular || {};
        return {
          total: im.total || 0,
          works: (im.data || []).filter((d) => d && d.id).map(thumbFromSearch),
          popular: [...(pop.permanent || []), ...(pop.recent || [])].filter((d) => d && d.id).map(thumbFromSearch),
        };
      },
      async illust(id) {
        const b = await get(`/ajax/illust/${id}?lang=en`, { nullOnError: true });
        if (!b) return null;
        return {
          id: String(b.id || b.illustId), bookmarkCount: b.bookmarkCount, createDate: b.createDate, xRestrict: b.xRestrict,
          aiType: b.aiType, userId: String(b.userId), tags: ((b.tags && b.tags.tags) || []).map((t) => t.tag),
          title: b.title || b.illustTitle, userName: b.userName, url: (b.urls && (b.urls.thumb || b.urls.small)) || '',
          pageCount: b.pageCount, illustType: b.illustType,
        };
      },
      async artistIds(userId, category) {
        const b = await get(`/ajax/user/${userId}/profile/all?lang=en`);
        const ids = (o) => (o && !Array.isArray(o) ? Object.keys(o) : []);
        const out = [];
        if (category !== 'manga') out.push(...ids(b.illusts));
        if (category !== 'illusts') out.push(...ids(b.manga));
        return out.sort((a, c) => Number(c) - Number(a));
      },
    };
  }

  // ---------- candidates ----------
  // Which works to look up, best guesses first. Small tags are read in full; big ones start
  // with pixiv's free popular picks and fan-made "Nusers入り" tags, which reach across the
  // whole history, then the newest works.

  const TIERS = [100000, 50000, 30000, 20000, 10000, 5000, 1000, 500, 100];
  const PAGE_SIZE = 60;
  const NEWEST_SHARE = 0.2;

  async function* searchPages(api, params, first) {
    for (let p = 1; ; p++) {
      const r = p === 1 && first ? first : await api.search({ ...params, p });
      if (!r.works.length) return;
      yield* r.works;
      if (p >= Math.ceil(r.total / PAGE_SIZE)) return;
    }
  }

  async function* tierPages(api, route) {
    for (const n of TIERS) {
      yield* searchPages(api, { word: `${route.tag} ${n}users入り`, mode: route.mode, type: route.type, sMode: 's_tag', extra: route.extra });
    }
  }

  async function* tagCandidates(api, route, budget) {
    const plain = { word: route.tag, mode: route.mode, type: route.type, sMode: route.sMode, extra: route.extra };
    const first = await api.search({ ...plain, p: 1 });
    const newest = searchPages(api, plain, first);
    // Tier tags only match tag searches; for title/caption or exact-tag searches they'd add works pixiv wouldn't show.
    if (first.total <= budget || route.sMode !== 's_tag') { yield* newest; return; }

    const seen = new Set();
    let count = 0;
    const fresh = (w) => { if (seen.has(w.id)) return false; seen.add(w.id); count++; return true; };
    async function* drain(it, until) {
      while (count < until) {
        const { value, done } = await it.next();
        if (done) return;
        if (fresh(value)) yield value;
      }
    }

    for (const w of first.popular) if (fresh(w)) yield w;
    const tiers = tierPages(api, route);
    yield* drain(tiers, Math.ceil(budget * (1 - NEWEST_SHARE)));
    yield* drain(newest, budget);
    yield* drain(tiers, Infinity);
    yield* drain(newest, Infinity);
  }

  // Search pages count against pixiv's limit too, so they wait their turn like lookups.
  function pacedSearch(api, pacer) {
    return async (query) => {
      for (;;) {
        await pacer.take();
        try {
          const r = await api.search(query);
          pacer.reportOk();
          return r;
        } catch (e) {
          if (!(e instanceof RateLimitError)) throw e;
          pacer.reportRateLimited();
        }
      }
    };
  }

  async function* artistCandidates(api, route) {
    for (const id of await api.artistIds(route.userId, route.category)) yield { id };
  }

  // ---------- scanning and ranking ----------

  function isHidden(w, prefs) {
    if (prefs.mode === 'safe' && w.xRestrict > 0) return true;
    if (prefs.mode === 'r18' && !(w.xRestrict > 0)) return true;
    if ((w.xRestrict || 0) > prefs.maxXRestrict) return true;
    if (prefs.hideAI && w.aiType === 2) return true;
    if (prefs.mutedUsers.has(String(w.userId))) return true;
    return (w.tags || []).some((t) => prefs.mutedTags.has(t));
  }

  function rank(works) {
    return [...works].sort((a, b) => (b.bookmarkCount - a.bookmarkCount) || (Date.parse(b.createDate) - Date.parse(a.createDate)));
  }

  const UPDATE_MS = 250;
  const MAX_TRIES = 2;

  const BLOCKED_AFTER = 3;

  function createScan({ candidates, api, cache, pacer, prefs, limit, concurrency = 2, onUpdate }) {
    const visible = [];
    const retry = [];
    let scanned = 0;
    let claimed = 0;
    let exhausted = false;
    let stopped = false;
    let phase = 'scanning';
    let coolDowns = 0;
    let timer = null;
    let sorted = [];
    let dirty = true;
    let donePromise;

    function ranked() {
      if (dirty) { sorted = rank(visible); dirty = false; }
      return sorted;
    }
    function status() {
      if (stopped) return 'stopped';
      if (phase === 'scanning') {
        const st = pacer.state();
        if (st.queued) return 'queued';
        if (st.coolingUntil > Date.now()) return 'cooling';
      }
      return phase;
    }
    function state() {
      return { ranked: ranked(), scanned, limit, exhausted, status: status(), coolingUntil: pacer.state().coolingUntil };
    }
    function update(now) {
      if (stopped) return;
      if (now) { clearTimeout(timer); timer = null; onUpdate(state()); return; }
      if (!timer) timer = setTimeout(() => { timer = null; if (!stopped) onUpdate(state()); }, UPDATE_MS);
    }
    function add(w) {
      scanned++;
      if (w && !isHidden(w, prefs)) { visible.push(w); dirty = true; }
      update(false);
    }
    const halted = () => stopped || phase === 'blocked';

    // A work, null (unavailable: skip it), or undefined (the scan halted: try it again later).
    async function lookUp(id) {
      let errors = 0;
      let limited = 0;
      for (;;) {
        await pacer.take();
        if (halted()) return undefined;
        try {
          const w = await api.illust(id);
          pacer.reportOk();
          coolDowns = 0;
          return w;
        } catch (e) {
          if (!(e instanceof RateLimitError)) { if (++errors >= MAX_TRIES) return null; continue; }
          if (pacer.reportRateLimited() && ++coolDowns >= BLOCKED_AFTER) { phase = 'blocked'; update(true); return undefined; }
          update(true);
          if (++limited >= BLOCKED_AFTER) return null;
        }
      }
    }

    async function worker() {
      while (!halted() && claimed < limit) {
        claimed++;
        let value;
        if (retry.length) value = retry.shift();
        else {
          let next;
          try { next = await candidates.next(); } catch (e) { next = { done: true }; console.warn('[pixiv popular sort]', e); }
          if (next.done) { exhausted = true; claimed--; return; }
          value = next.value;
        }
        if (halted()) { retry.push(value); claimed--; return; }
        const hit = cache.get(value.id);
        if (hit) { add(hit); continue; }
        const w = await lookUp(value.id);
        if (w === undefined) { retry.push(value); claimed--; return; }
        if (w) cache.set(w);
        add(w);
      }
    }

    async function run() {
      phase = 'scanning';
      coolDowns = 0;
      update(true);
      const release = await pacer.acquireLease({ isCancelled: () => stopped, onQueued: () => update(true) });
      if (!release) return;
      try {
        if (stopped) return;
        update(true);
        await Promise.all(Array.from({ length: concurrency }, worker));
      } finally {
        release();
        if (cache.flush) cache.flush();
      }
      if (stopped || phase === 'blocked') { update(true); return; }
      phase = exhausted && !retry.length ? 'done' : 'paused';
      update(true);
    }

    donePromise = Promise.resolve().then(run);
    return {
      get done() { return donePromise; },
      state,
      stop() {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        timer = null;
      },
      // Check more works; also resumes a scan that was stopped or blocked.
      extend(n) {
        limit += n;
        if (phase === 'done' && !stopped) return;
        if (phase === 'scanning' && !stopped) return;
        donePromise = donePromise.then(() => { stopped = false; return run(); });
      },
    };
  }

  // ---------- account preferences ----------

  // pixiv's own display settings: R-18 / R-18G (user_x_restrict 0, 1 or 2), hiding AI works,
  // and muted tags and users. Signed out, or if pixiv can't be asked, R-18 stays hidden.
  async function readPrefs(fetchFn, route) {
    const prefs = { mode: route.kind === 'tag' ? route.mode : 'all', hideAI: false, maxXRestrict: 0, mutedTags: new Set(), mutedUsers: new Set() };
    const getJson = async (url) => {
      try {
        const r = await fetchFn(url, { credentials: 'same-origin' });
        const j = await r.json();
        return j && !j.error ? j.body : null;
      } catch { return null; }
    };
    const [settings, mutes] = await Promise.all([getJson('/ajax/settings/self'), getJson('/ajax/mute/items?context=setting')]);
    const us = settings && settings.user_status;
    if (!us || !us.is_logged_in) return prefs;
    prefs.maxXRestrict = Math.max(0, Math.min(2, Number(us.user_x_restrict) || 0));
    prefs.hideAI = !!us.hide_ai_works;
    for (const m of (mutes && mutes.mute_items) || []) {
      if (!m || m.enabled === false) continue;
      if (m.type === 'tag') prefs.mutedTags.add(String(m.value));
      else if (m.type === 'user') prefs.mutedUsers.add(String(m.value));
    }
    return prefs;
  }

  // ---------- page ----------

  const ARTIST_CHUNK = 600;
  const DEFAULT_BUDGET = 600;

  const CSS = `
#pps-root{margin:16px 0 24px;font-size:14px;color:inherit}
#pps-root .pps-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;margin-bottom:16px;padding:8px 12px;border-radius:8px;background:rgba(0,150,250,.08)}
#pps-root .pps-bar b{color:#0096fa}
#pps-root .pps-status{flex:1;min-width:200px;opacity:.85}
#pps-root button{font:inherit;cursor:pointer;border:0;border-radius:999px;padding:6px 14px;background:rgba(0,0,0,.08);color:inherit}
#pps-root button.pps-primary{background:#0096fa;color:#fff}
#pps-root ul.pps-grid{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(184px,1fr));gap:24px}
#pps-root .pps-thumb{position:relative;display:block;aspect-ratio:1;border-radius:8px;overflow:hidden;background:rgba(0,0,0,.05)}
#pps-root .pps-thumb img{width:100%;height:100%;object-fit:cover;display:block}
#pps-root .pps-badges{position:absolute;top:4px;left:4px;right:4px;display:flex;gap:4px;pointer-events:none}
#pps-root .pps-badge{font-size:10px;font-weight:700;line-height:16px;padding:0 6px;border-radius:4px;background:rgba(0,0,0,.6);color:#fff}
#pps-root .pps-badge.pps-r18{background:#ff4060}
#pps-root .pps-badge.pps-pages{margin-left:auto}
#pps-root .pps-title,#pps-root .pps-user{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:inherit;text-decoration:none}
#pps-root .pps-title{font-weight:700;margin-top:4px}
#pps-root .pps-user{opacity:.7;font-size:12px}
#pps-root .pps-bm{font-size:12px;color:#ff4060;font-weight:700}
#pps-root .pps-pager{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin-top:24px}
#pps-root .pps-pager button[aria-current="page"]{background:#0096fa;color:#fff}
#pps-root .pps-empty{padding:32px;text-align:center;opacity:.7}
`;

  function el(tag, props = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) e.append(kid);
    return e;
  }

  // replaceChildren without the stray "null" text or stringified arrays.
  function put(parent, ...kids) {
    parent.replaceChildren(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  }

  function card(w) {
    const href = `/artworks/${w.id}`;
    const badges = el('div', { class: 'pps-badges' },
      w.xRestrict === 2 ? el('span', { class: 'pps-badge pps-r18' }, 'R-18G') : w.xRestrict > 0 ? el('span', { class: 'pps-badge pps-r18' }, 'R-18') : null,
      w.aiType === 2 ? el('span', { class: 'pps-badge' }, 'AI') : null,
      w.pageCount > 1 ? el('span', { class: 'pps-badge pps-pages' }, String(w.pageCount)) : null);
    return el('li', {},
      el('a', { class: 'pps-thumb', href }, el('img', { src: w.url, alt: w.title || '', loading: 'lazy' }), badges),
      el('a', { class: 'pps-title', href, title: w.title }, w.title || ''),
      el('a', { class: 'pps-user', href: `/users/${w.userId}` }, w.userName || ''),
      el('span', { class: 'pps-bm' }, '♥ ' + Number(w.bookmarkCount || 0).toLocaleString('en-US')));
  }

  function statusText(st, route) {
    const n = st.ranked.length.toLocaleString('en-US');
    const scanned = st.scanned.toLocaleString('en-US');
    switch (st.status) {
      case 'queued': return `Waiting: another pixiv tab is sorting. ${n} ranked so far.`;
      case 'cooling': {
        const min = Math.max(1, Math.ceil((st.coolingUntil - Date.now()) / 60000));
        return `pixiv asked us to slow down. Resuming in about ${min} min. ${n} ranked of ${scanned} checked.`;
      }
      case 'scanning': return `Checking bookmarks… ${n} ranked of ${scanned} checked so far.`;
      case 'done': return `Done. ${n} works ranked (all ${scanned} checked).`;
      case 'paused': return route.kind === 'artist'
        ? `Partial: newest ${scanned} works checked, ${n} ranked.`
        : `${n} ranked of ${scanned} checked, most popular first.`;
      case 'stopped': return `Stopped. ${n} ranked of ${scanned} checked.`;
      default: return '';
    }
  }

  function pageButtons(page, pages, go) {
    const nums = new Set([1, pages, page - 2, page - 1, page, page + 1, page + 2].filter((p) => p >= 1 && p <= pages));
    const out = [];
    let last = 0;
    for (const p of [...nums].sort((a, b) => a - b)) {
      if (p - last > 1) out.push(el('span', {}, '…'));
      out.push(el('button', { 'aria-current': p === page ? 'page' : null, onclick: () => go(p) }, String(p)));
      last = p;
    }
    return out;
  }

  function layout(view) {
    const { st, route, page } = view;
    const pages = Math.max(1, Math.ceil(st.ranked.length / PAGE_SIZE));
    const shown = Math.min(page, pages);
    const slice = st.ranked.slice((shown - 1) * PAGE_SIZE, shown * PAGE_SIZE);
    const canMore = !st.exhausted && (st.status === 'paused' || st.status === 'stopped');
    const canStop = ['scanning', 'queued', 'cooling'].includes(st.status);
    return { pages, shown, slice, canMore, canStop, kind: route.kind };
  }

  // What each part of the panel shows. A part is rebuilt only when its signature changes,
  // so the grid doesn't flicker or eat clicks while counts tick in the background.
  function viewSignature(view) {
    const l = layout(view);
    return {
      buttons: String(l.canStop),
      grid: l.slice.length ? l.slice.map((w) => w.id + ':' + w.bookmarkCount).join(',') : 'empty:' + (view.st.status === 'done'),
      pager: [l.shown, l.pages, l.canMore && l.shown === l.pages, l.kind].join('|'),
    };
  }

  function render(root, view) {
    const { st, route, onPage, onMore, onStop, onOriginal } = view;
    const l = layout(view);
    const sig = viewSignature(view);
    const old = root._pps || {};
    if (!old.status) {
      old.status = el('span', { class: 'pps-status' });
      old.bar = el('div', { class: 'pps-bar' });
      old.grid = el('div');
      old.pager = el('div', { class: 'pps-pager' });
      root.replaceChildren(old.bar, old.grid, old.pager);
      old.sig = {};
    }
    put(old.status, el('b', {}, 'Sorted by popularity. '), statusText(st, route));
    if (old.sig.buttons !== sig.buttons) {
      put(old.bar, old.status,
        l.canStop ? el('button', { onclick: () => old.onStop() }, 'Stop') : null,
        el('button', { onclick: () => old.onOriginal() }, "Pixiv's order"));
    }
    if (old.sig.grid !== sig.grid) {
      put(old.grid, l.slice.length ? el('ul', { class: 'pps-grid' }, l.slice.map(card))
        : el('div', { class: 'pps-empty' }, st.status === 'done' ? 'No works to show.' : 'Loading…'));
    }
    if (old.sig.pager !== sig.pager) {
      put(old.pager, 
        l.pages > 1 ? pageButtons(l.shown, l.pages, (p) => old.onPage(p)) : null,
        l.canMore && l.shown === l.pages ? el('button', { class: 'pps-primary', onclick: () => old.onMore() }, route.kind === 'artist' ? 'Scan more' : 'Scan deeper') : null);
    }
    Object.assign(old, { sig, onPage, onMore, onStop, onOriginal });
    root._pps = old;
  }

  // Pixiv's own results: the element whose children are the most artwork cards (a <ul> on
  // some pages, a grid <div> on others) and the page-number bar under it. Found by
  // structure, because pixiv's class names change.
  function findResults() {
    const cards = new Map();
    for (const a of document.querySelectorAll('a[href*="/artworks/"]')) {
      if (a.closest('#pps-root')) continue;
      let child = a;
      for (let up = 0; up < 6 && child.parentElement; up++) {
        const parent = child.parentElement;
        if (!cards.has(parent)) cards.set(parent, new Set());
        cards.get(parent).add(child);
        child = parent;
      }
    }
    let list = null;
    let most = 1;
    for (const [parent, kids] of cards) if (kids.size > most) { list = parent; most = kids.size; }
    if (!list) return null;
    const pager = [...document.querySelectorAll('nav')].find((n) => !n.closest('#pps-root') && (n.classList.contains('charcoal-pagination')
      || [...n.querySelectorAll('a[href]')].some((a) => /[?&]p=\d/.test(a.getAttribute('href')))));
    // Only the cards and the page bar are hidden; pixiv's filters and counts above stay usable.
    return { block: list, pager: pager || null };
  }

  function gmStore() {
    /* global GM_getValue, GM_setValue, GM_deleteValue, GM_listValues, GM_addValueChangeListener, GM_registerMenuCommand */
    return {
      get: (k, d) => GM_getValue(k, d),
      set: (k, v) => GM_setValue(k, v),
      del: (k) => GM_deleteValue(k),
      keys: () => GM_listValues(),
      onChange: (k, fn) => GM_addValueChangeListener(k, (_k, _o, v) => fn(v)),
    };
  }

  function main() {
    const store = gmStore();
    const cache = createCountCache({ store });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const pacer = createPacer({ store, sleep, locks: navigator.locks });
    const fetchFn = (u, o) => fetch(u, o);
    const api = createApi(fetchFn);
    const style = el('style', {}, CSS);
    let cur = null; // { key, route, scan, root, section, original }
    let startingKey = null;

    setInterval(() => cache.flush(), 2000);
    addEventListener('pagehide', () => cache.flush());
    // Waiting and cooling don't trigger updates, so refresh their text now and then.
    setInterval(() => { if (cur && cur.scan && ['queued', 'cooling'].includes(cur.scan.state().status)) paint(); }, 5000);

    function budget() { return Math.max(100, Math.min(5000, Number(store.get('budget', DEFAULT_BUDGET)) || DEFAULT_BUDGET)); }

    function setOriginal(on) {
      if (!cur) return;
      cur.original = on;
      showPixiv(on);
      cur.root.style.display = on ? 'none' : '';
      if (on) cur.root.before(cur.toggleBack);
      else cur.toggleBack.remove();
    }

    function showPixiv(on) {
      if (!cur || !cur.results) return;
      for (const e of [cur.results.block, cur.results.pager]) if (e) e.style.display = on ? '' : 'none';
    }

    function paint() {
      if (!cur || cur.original || !cur.scan) return;
      const route = parseRoute(location.href);
      render(cur.root, {
        st: cur.scan.state(), route: cur.route, page: route ? route.page : 1,
        onPage(p) {
          const u = new URL(location.href);
          if (p === 1) u.searchParams.delete('p'); else u.searchParams.set('p', p);
          history.pushState(history.state, '', u);
          paint();
          cur.root.scrollIntoView({ block: 'start' });
        },
        onMore() { cur.scan.extend(cur.route.kind === 'artist' ? ARTIST_CHUNK : budget()); paint(); },
        onStop() { cur.scan.stop(); paint(); },
        onOriginal() { setOriginal(true); },
      });
    }

    function teardown() {
      if (!cur) return;
      cur.scan.stop();
      showPixiv(true);
      cur.root.remove();
      cur.toggleBack.remove();
      cur = null;
    }

    async function start(route) {
      const key = routeKey(route);
      const root = el('div', { id: 'pps-root' });
      const toggleBack = el('div', { id: 'pps-root-back', style: 'margin:12px 0' },
        el('button', { style: 'font:inherit;cursor:pointer;border:0;border-radius:999px;padding:6px 14px;background:#0096fa;color:#fff', onclick: () => { setOriginal(false); paint(); } }, 'Sort by popularity'));
      startingKey = key;
      const prefs = await readPrefs(fetchFn, route);
      if (startingKey !== key) return;
      startingKey = null;
      const searchApi = { ...api, search: pacedSearch(api, pacer) };
      const candidates = route.kind === 'tag' ? tagCandidates(searchApi, route, budget()) : artistCandidates(api, route);
      const limit = route.kind === 'tag' ? budget() : ARTIST_CHUNK;
      cur = { key, route, root, toggleBack, results: null, original: false, scan: null };
      const mine = cur;
      cur.scan = createScan({ candidates, api, cache, pacer, prefs, limit, onUpdate: () => { if (cur === mine) paint(); } });
      attach();
      paint();
    }

    // Keep our grid in place of pixiv's results, even when pixiv re-renders them.
    function attach() {
      if (!cur) return;
      if (!style.isConnected) document.head.append(style);
      const found = findResults();
      if (found && (!cur.results || found.block !== cur.results.block || found.pager !== cur.results.pager)) {
        showPixiv(true);
        cur.results = found;
        found.block.before(cur.root);
        if (cur.original) found.block.before(cur.toggleBack);
      }
      if (cur.results && !cur.root.isConnected) cur.results.block.before(cur.root);
      if (cur.results) showPixiv(cur.original);
    }

    function check() {
      const route = parseRoute(location.href);
      const auto = store.get('auto', true);
      if (!route || !auto) { startingKey = null; teardown(); return; }
      const key = routeKey(route);
      if (startingKey === key) return;
      if (cur && cur.key === key) { attach(); if (cur.lastHref !== location.href) { cur.lastHref = location.href; paint(); } return; }
      teardown();
      startingKey = null;
      start(route).catch((e) => console.warn('[pixiv popular sort]', e));
    }

    for (const m of ['pushState', 'replaceState']) {
      const orig = history[m];
      history[m] = function (...args) { const r = orig.apply(this, args); setTimeout(check, 0); return r; };
    }
    addEventListener('popstate', () => setTimeout(check, 0));
    setInterval(check, 500);
    check();

    GM_registerMenuCommand(`Auto-sort: ${store.get('auto', true) ? 'on' : 'off'} (click to switch)`, () => {
      store.set('auto', !store.get('auto', true));
      location.reload();
    });
    GM_registerMenuCommand('Scan budget…', () => {
      const v = prompt('How many works to check on big tags (100–5000)?', String(budget()));
      if (v !== null && Number(v)) { store.set('budget', Math.max(100, Math.min(5000, Math.round(Number(v))))); location.reload(); }
    });
    GM_registerMenuCommand('Clear bookmark cache', () => { cache.clear(); location.reload(); });
  }

  // ---------- exports / start ----------

  const exported = {
    parseRoute, routeKey, createCountCache, createPacer, createApi, RateLimitError,
    TIERS, tagCandidates, artistCandidates, pacedSearch, isHidden, rank, createScan, readPrefs, viewSignature, render,
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  } else {
    main();
  }
})();
