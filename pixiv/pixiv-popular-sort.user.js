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

  // ---------- exports / start ----------

  const exported = { parseRoute, routeKey };
  if (typeof module === 'object' && module.exports) {
    module.exports = exported;
  }
})();
