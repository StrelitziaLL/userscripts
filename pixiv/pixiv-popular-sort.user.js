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

  // ---------- exports / start ----------

  const exported = { parseRoute, routeKey, createCountCache };
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
})();
