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

  function parseRoute(url) {
    let u;
    try { u = new URL(url, 'https://www.pixiv.net'); } catch { return null; }
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] && /^[a-z]{2}$/.test(parts[0])) parts.shift();
    if (parts[0] === 'tags' && parts.length === 3 && TAG_TABS[parts[2]]) {
      let tag;
      try { tag = decodeURIComponent(parts[1]); } catch { return null; }
      const mode = ['safe', 'r18'].includes(u.searchParams.get('mode')) ? u.searchParams.get('mode') : 'all';
      return {
        kind: 'tag', tag, mode, type: TAG_TABS[parts[2]],
        sMode: u.searchParams.get('s_mode') || 's_tag', page: pageParam(u.searchParams),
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

  function createCountCache({ store, now = Date.now, maxAgeMs = 3 * 86400e3, maxEntries = 50000 }) {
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
        return decode(id, pending.has(id) ? pending.get(id) : store.get(CACHE_PREFIX + id));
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
          for (const [k] of all.slice(0, all.length - maxEntries)) store.del(k);
          count = Math.min(all.length, maxEntries);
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
  // Only one pixiv tab scans at a time (a lease kept fresh by a heartbeat), lookups are
  // spaced to ratePerSec, and a rate-limit answer from pixiv pauses every tab.

  const COOL_BASE_MS = 60000;
  const COOL_MAX_MS = 600000;
  const LEASE_POLL_MS = 1000;

  function createPacer({ store, now = Date.now, sleep, tabId, ratePerSec = 5, leaseMs = 10000 }) {
    let queued = false;
    let holding = false;
    let lastBeat = 0;
    let nextSlot = 0;
    let chain = Promise.resolve();

    function beat() {
      if (!holding) return;
      lastBeat = now();
      store.set('scanLease', { tabId, heartbeat: lastBeat });
    }

    return {
      async acquireLease(isCancelled = () => false) {
        for (;;) {
          if (isCancelled()) { queued = false; return false; }
          const lease = store.get('scanLease');
          if (!lease || lease.tabId === tabId || now() - lease.heartbeat > leaseMs) {
            holding = true;
            beat();
            queued = false;
            return true;
          }
          queued = true;
          await sleep(LEASE_POLL_MS);
        }
      },
      releaseLease() {
        const lease = store.get('scanLease');
        if (holding && lease && lease.tabId === tabId) store.del('scanLease');
        holding = false;
      },
      heartbeat() {
        if (now() - lastBeat >= leaseMs / 2) beat();
      },
      take() {
        const run = async () => {
          for (;;) {
            const cool = store.get('coolUntil', 0);
            if (now() < cool) { this.heartbeat(); await sleep(Math.min(cool - now(), leaseMs / 2)); continue; }
            if (now() < nextSlot) { await sleep(nextSlot - now()); continue; }
            break;
          }
          nextSlot = now() + 1000 / ratePerSec;
          this.heartbeat();
        };
        const p = chain.then(run);
        chain = p.catch(() => {});
        return p;
      },
      reportRateLimited() {
        const streak = store.get('coolStreak', 0) + 1;
        store.set('coolStreak', streak);
        store.set('coolUntil', now() + Math.min(COOL_BASE_MS * 2 ** (streak - 1), COOL_MAX_MS));
      },
      reportOk() {
        if (store.get('coolStreak', 0)) store.set('coolStreak', 0);
      },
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
      if (r.status === 429 || r.status === 403) throw new RateLimitError('pixiv rate limit (' + r.status + ')');
      let j = null;
      try { j = await r.json(); } catch { /* not JSON */ }
      if (j && j.error && nullOnError) return null;
      if (!r.ok || !j || j.error) throw new Error('pixiv request failed (' + r.status + '): ' + url);
      return j.body;
    }

    return {
      async search({ word, mode, type, sMode, p }) {
        const w = encodeURIComponent(word);
        const b = await get(`/ajax/search/artworks/${w}?word=${w}&order=date_d&mode=${mode}&p=${p}&s_mode=${sMode}&type=${type}&lang=en`);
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
      yield* searchPages(api, { word: `${route.tag} ${n}users入り`, mode: route.mode, type: route.type, sMode: 's_tag' });
    }
  }

  async function* tagCandidates(api, route, budget) {
    const plain = { word: route.tag, mode: route.mode, type: route.type, sMode: route.sMode };
    const first = await api.search({ ...plain, p: 1 });
    const newest = searchPages(api, plain, first);
    if (first.total <= budget) { yield* newest; return; }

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

  async function* artistCandidates(api, route) {
    for (const id of await api.artistIds(route.userId, route.category)) yield { id };
  }

  // ---------- scanning and ranking ----------

  function isHidden(w, prefs) {
    if (prefs.mode === 'safe' && w.xRestrict > 0) return true;
    if (prefs.mode === 'r18' && !(w.xRestrict > 0)) return true;
    if (!prefs.showR18 && w.xRestrict > 0) return true;
    if (prefs.hideAI && w.aiType === 2) return true;
    if (prefs.mutedUsers.has(String(w.userId))) return true;
    return (w.tags || []).some((t) => prefs.mutedTags.has(t));
  }

  function rank(works) {
    return [...works].sort((a, b) => (b.bookmarkCount - a.bookmarkCount) || (Date.parse(b.createDate) - Date.parse(a.createDate)));
  }

  const UPDATE_MS = 250;
  const MAX_TRIES = 2;

  function createScan({ candidates, api, cache, pacer, prefs, limit, concurrency = 4, onUpdate }) {
    const visible = [];
    let scanned = 0;
    let claimed = 0;
    let exhausted = false;
    let stopped = false;
    let phase = 'scanning';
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
      return { ranked: ranked(), scanned, limit, exhausted, status: status() };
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

    async function lookUp(id) {
      for (let tries = 0; ; ) {
        await pacer.take();
        if (stopped) return undefined;
        try {
          const w = await api.illust(id);
          pacer.reportOk();
          return w;
        } catch (e) {
          if (e instanceof RateLimitError) { pacer.reportRateLimited(); update(true); continue; }
          if (++tries >= MAX_TRIES) return null;
        }
      }
    }

    async function worker() {
      while (!stopped && claimed < limit) {
        claimed++;
        const { value, done } = await candidates.next();
        if (stopped) return;
        if (done) { exhausted = true; claimed--; return; }
        const hit = cache.get(value.id);
        if (hit) { add(hit); continue; }
        const w = await lookUp(value.id);
        if (stopped) return;
        if (w) cache.set(w);
        add(w);
      }
    }

    async function run() {
      phase = 'scanning';
      update(true);
      const got = await pacer.acquireLease(() => stopped);
      if (stopped || !got) { if (got) pacer.releaseLease(); return; }
      update(true);
      await Promise.all(Array.from({ length: concurrency }, worker));
      pacer.releaseLease();
      if (cache.flush) cache.flush();
      if (stopped) return;
      phase = exhausted ? 'done' : 'paused';
      update(true);
    }

    donePromise = run();
    return {
      get done() { return donePromise; },
      state,
      stop() {
        if (stopped) return;
        stopped = true;
        clearTimeout(timer);
        timer = null;
      },
      extend(n) {
        limit += n;
        if (!stopped && (phase === 'paused')) donePromise = run();
      },
    };
  }

  // ---------- exports / start ----------

  const exported = {
    parseRoute, routeKey, createCountCache, createPacer, createApi, RateLimitError,
    TIERS, tagCandidates, artistCandidates, isHidden, rank, createScan,
  };
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
})();
