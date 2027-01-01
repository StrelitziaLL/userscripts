// ==UserScript==
// @name         GiriGiri
// @namespace    linze.userscripts
// @version      1.3
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri.user.js
// @description  Everything for ani.girigirilove.com in one script: blocks ads and pop-ups, skips the region block, opens links in the same tab, loads videos faster, skips openings and downloads episodes. Each part can be switched off in the Violentmonkey menu.
// @match        *://ani.girigirilove.com/*
// @match        *://502.girigirilove.com/*
// @run-at       document-start
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// @inject-into  page
// ==/UserScript==

/* 1.3: older shows start sooner. Their episodes are one .mp4 file each, which Faster video
   didn't touch until now, and the next episode is made ready while you watch: see "5. Older shows" in that part.
   1.2: fixes.
   - Downloads: a piece of video that arrived cut short was saved as it was, leaving a broken
     spot in the .mp4. It is now downloaded again. In a browser that can't save to a folder
     (Firefox), the button says so instead of downloading something it can't save.
   - Faster video: stops downloading, and frees the memory, when you leave the episode page.
     When a piece fails, the rest of it is no longer downloaded twice. Pieces the server sends
     without saying where they belong are used now, instead of being thrown away.
   - Skip openings: finds the opening of an episode that came out while the tab was open.
   1.1: the 影片加速 switch in the Violentmonkey menu now turns the whole part off, round button
   included. The switch in its panel still pauses it.
   1.0: the six GiriGiri scripts in one file. What each part does is explained above it:
     1. regionBlock   gets past the region check
     2. adBlocker     blocks ads and pop-ups
     3. sameTab       opens the site's links in the tab you're in
     4. fastVideo     loads videos faster, with a round button and a panel
     5. skipOpenings  skips the opening song
     6. watchOffline  saves episodes as .mp4 files
   Settings, remembered openings, the chosen folder and unfinished downloads of the
   separate scripts carry over. All text is in Chinese like the site and follows its
   繁中 / 简中 button.
   New: with the ad blocker on, Skip Openings can look opening times up online again.
   As separate scripts, the ad blocker refused that lookup. */

(function () {
'use strict';

const W = unsafeWindow;
// The browser's own fetch, taken before anything below (or the site) replaces it.
const realFetch = W.fetch.bind(W);
const mainPage = W.top === W.self;
const blockPage = location.hostname === '502.girigirilove.com';

// The site's two languages: 繁中 (zh-TW) and 简中 (zh-CN)
const lang = () => document.documentElement.lang === 'zh-CN' ? 'zh-CN' : 'zh-TW';
const say = (tw, cn) => lang() === 'zh-CN' ? cn : tw;

// ---------------------------------------------------------------
// The switches in the Violentmonkey menu
// ---------------------------------------------------------------
const off = GM_getValue('off', {});      // { name of a part: true } for the parts that are off
const PARTS = [
  ['ads', '封鎖廣告與彈出視窗', '拦截广告和弹出窗口'],
  ['region', '略過地區限制', '跳过地区限制'],
  ['sameTab', '在同一個分頁開啟連結', '在同一个标签页打开链接'],
  ['fastVideo', '影片加速', '视频加速'],
  ['skip', '跳過片頭', '跳过片头'],
  ['offline', '下載劇集', '下载剧集']
];
// Parts can add their own lines: { after: name of a part, text(), on() (for a switch), click() }
const extras = [];
const menuIds = [];

function drawMenu() {
  if (!mainPage) return;
  for (const id of menuIds.splice(0)) GM_unregisterMenuCommand(id);
  const line = (text, click) => menuIds.push(GM_registerMenuCommand(text, click));
  const box = (on) => on ? '✅ ' : '⬜ ';
  for (const [name, tw, cn] of PARTS) {
    if (blockPage && name !== 'region') continue;
    line(box(!off[name]) + say(tw, cn), () => flip(name));
    for (const x of extras) if (x.on && x.after === name) line('　' + box(x.on()) + x.text(), x.click);
  }
  for (const x of extras) if (!x.on) line(x.text(), x.click);
}
// These parts work from the moment the page starts loading, so the page has to load again
function flip(name) {
  const now = GM_getValue('off', {});    // another tab may have changed it since
  if (off[name]) delete now[name]; else now[name] = true;
  GM_setValue('off', now);
  // Switching the speed-up on also ends a pause made in its panel
  if (name === 'fastVideo' && off[name]) {
    try {
      const saved = JSON.parse(W.localStorage.getItem('ggFastVideo.settings')) || {};
      W.localStorage.setItem('ggFastVideo.settings', JSON.stringify({ ...saved, enabled: true }));
    } catch (e) {}
  }
  setTimeout(() => location.reload(), 100);
}

// ===============================================================
// 1. Region check
// ===============================================================
/* The site asks cloudflare.com/cdn-cgi/trace for your country and sends visitors from the
   US, Japan and Europe to 502.girigirilove.com. This fakes that lookup and cancels the
   redirect. If you still end up on the block page, it takes you back to the page you were
   on (Chrome only tells the block page which site you came from, so it is remembered). */
function regionBlock(window) {
  const FAKE_COUNTRY = 'TW';          // any code except US, JP or a European one
  const BLOCK_HOST   = '502.girigirilove.com';
  const log = (...a) => console.log('%c[RegionBypass]', 'color:#e91e63', ...a);
  const HOME = 'https://ani.girigirilove.com/';
  const RETURN_COOKIE = 'gg-region-return';
  const FAKE_TRACE = `ip=0.0.0.0\nloc=${FAKE_COUNTRY}\ncolo=TPE\n`;

  // ---------------------------------------------------------------
  // Fallback: if we still ended up on the block page, go back once.
  // ---------------------------------------------------------------
  if (location.hostname === BLOCK_HOST) {
    // The page you were on (remembered below), else the site you came from, else the home page.
    const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + RETURN_COOKIE + '=([^;]*)'));
    let back = '';
    try { back = m ? decodeURIComponent(m[1]) : ''; } catch (e) {}
    const isSite = (u) => /^https?:\/\/ani\.girigirilove\.com\//i.test(u);
    if (!isSite(back)) back = isSite(document.referrer) ? document.referrer : HOME;
    let last = 0;
    try { last = +sessionStorage.getItem('gg-region-back') || 0; } catch (e) {}
    if (Date.now() - last > 15000) {
      try { sessionStorage.setItem('gg-region-back', String(Date.now())); } catch (e) {}
      log('landed on block page, returning to', back);
      location.replace(back);
    }
    return;
  }

  // Remember the page you're on, in a cookie the block page (another
  // girigirilove.com address) can read, so it can send you back to it.
  const remember = () => {
    if (window.top !== window.self) return;   // the tab's page, not an embedded player
    try {
      document.cookie = RETURN_COOKIE + '=' + encodeURIComponent(location.href) +
        '; domain=.girigirilove.com; path=/; max-age=600; SameSite=Lax' +
        (location.protocol === 'https:' ? '; Secure' : '');
    } catch (e) {}
  };
  remember();

  // ---------------------------------------------------------------
  // Layer 1: fake the country lookup
  // ---------------------------------------------------------------
  const realFetch = window.fetch;
  window.fetch = function (input, init) {
    const url = String((input && input.url) || input);
    if (/\/cdn-cgi\/trace/i.test(url)) {
      log('region lookup faked →', FAKE_COUNTRY);
      return Promise.resolve(new Response(FAKE_TRACE, { status: 200 }));
    }
    return realFetch.apply(this, arguments);
  };

  const realXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    if (/\/cdn-cgi\/trace/i.test(String(url))) {
      log('region lookup faked (xhr) →', FAKE_COUNTRY);
      arguments[1] = 'data:text/plain,' + encodeURIComponent(FAKE_TRACE);
    }
    return realXhrOpen.apply(this, arguments);
  };

  // ---------------------------------------------------------------
  // Layer 2: cancel any redirect to the block page
  // (works even if layer 1 was installed too late)
  // ---------------------------------------------------------------
  if (window.navigation) {
    // The site changes pages without reloading: keep the remembered page current.
    window.navigation.addEventListener('currententrychange', remember);
    window.navigation.addEventListener('navigate', (e) => {
      try {
        if (new URL(e.destination.url).hostname === BLOCK_HOST && e.cancelable) {
          e.preventDefault();
          log('redirect to block page cancelled');
        }
      } catch (err) {}
    });
  }
}

// ===============================================================
// 2. Ads and pop-ups
// ===============================================================
/* Empties the site's ad config file, refuses scripts, iframes and requests to outside
   sites, stops pop-up windows, and cancels jumps to outside sites that you didn't click
   yourself. Also hides the "返回舊版" (old site) and "聯盟" (forum) links in the header,
   which the site lists with its sponsored links. */
function adBlocker(window) {
  const DEBUG = false;          // true = log every blocked item to the console
  const ALLOW_TRACKERS = true;  // false = also block the site's analytics scripts

  // Hosts the site really needs. Everything else that tries to load a
  // script or iframe is treated as an ad (the ad domains change often,
  // so an allow-list is more reliable than a block-list).
  const ALLOWED_HOSTS = [
    /(^|\.)girigirilove\.(com|net)$/i,
    /(^|\.)cloudflare\.com$/i
  ];
  if (ALLOW_TRACKERS) {
    ALLOWED_HOSTS.push(
      /(^|\.)googletagmanager\.com$/i,
      /(^|\.)google-analytics\.com$/i,
      /(^|\.)cloudflareinsights\.com$/i
    );
  }

  const log = (...a) => DEBUG && console.log('%c[AdBlock]', 'color:#ff5722', ...a);
  const MAX_NOTES = 200;
  window.__adblockBlocked = [];
  const note = (what, url) => {
    const list = window.__adblockBlocked;
    list.push(what + ' ' + url);
    if (list.length > MAX_NOTES) list.splice(0, list.length - MAX_NOTES);
    log('blocked', what, url);
  };

  const hostOf = (url) => {
    try { return new URL(url, location.href).hostname; } catch (e) { return ''; }
  };
  const isAllowed = (url) => {
    if (!url) return true;
    if (/^(data|blob|about|javascript):/i.test(url)) return true;
    const h = hostOf(url);
    return !h || ALLOWED_HOSTS.some((re) => re.test(h));
  };

  // ---------------------------------------------------------------
  // 1. Empty the site's ad config file (detail-scripts-*.json)
  // ---------------------------------------------------------------
  const AD_CONFIG = /detail-scripts[^/]*\.json/i;
  const EMPTY_CONFIG = '{"scripts":""}';

  const nextFetch = window.fetch;
  window.fetch = function (input, init) {
    const url = String((input && input.url) || input);
    if (AD_CONFIG.test(url)) {
      note('ad-config', url);
      return Promise.resolve(new Response(EMPTY_CONFIG, {
        status: 200, headers: { 'Content-Type': 'application/json' }
      }));
    }
    if (!isAllowed(url) && !/\/cdn-cgi\/trace/i.test(url)) {
      note('fetch', url);
      return Promise.reject(new TypeError('blocked by AdBlock'));
    }
    return nextFetch.apply(this, arguments);
  };

  const XHR = window.XMLHttpRequest.prototype;
  const realOpen = XHR.open;
  XHR.open = function (method, url) {
    const u = String(url);
    if (AD_CONFIG.test(u)) {
      note('ad-config(xhr)', url);
      arguments[1] = 'data:application/json,' + encodeURIComponent(EMPTY_CONFIG);
    } else if (!isAllowed(u) && !/\/cdn-cgi\/trace/i.test(u)) {
      note('xhr', url);
      arguments[1] = 'data:text/plain,';   // answer with nothing instead
    }
    return realOpen.apply(this, arguments);
  };

  // ---------------------------------------------------------------
  // 2. Refuse outside <script> and <iframe> elements
  // ---------------------------------------------------------------
  const badElement = (el) => {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (tag === 'SCRIPT' || tag === 'IFRAME') {
      const src = el.getAttribute('src') || '';
      return src !== '' && !isAllowed(src);
    }
    return false;
  };

  // Take outside scripts and iframes out of a larger piece before it goes on the page
  const cleanInside = (node) => {
    if (!node || !node.firstElementChild) return;
    node.querySelectorAll('script[src],iframe[src]').forEach((el) => {
      if (badElement(el)) { note(el.tagName.toLowerCase(), el.src); el.remove(); }
    });
  };

  // block at insertion time
  ['appendChild', 'insertBefore', 'replaceChild'].forEach((fn) => {
    const real = Node.prototype[fn];
    Node.prototype[fn] = function (node) {
      if (badElement(node)) { note(node.tagName.toLowerCase(), node.src); return node; }
      cleanInside(node);
      return real.apply(this, arguments);
    };
  });
  ['append', 'prepend', 'after', 'before', 'replaceWith', 'replaceChildren'].forEach((fn) => {
    [Element.prototype, Document.prototype, DocumentFragment.prototype].forEach((proto) => {
      const real = proto[fn];
      if (!real) return;
      proto[fn] = function (...nodes) {
        return real.apply(this, nodes.filter((n) => {
          if (badElement(n)) { note(n.tagName.toLowerCase(), n.src); return false; }
          if (n && n.nodeType) cleanInside(n);
          return true;
        }));
      };
    });
  });

  // block when src is set on a script/iframe afterwards
  [HTMLScriptElement.prototype, HTMLIFrameElement.prototype].forEach((proto) => {
    const desc = Object.getOwnPropertyDescriptor(proto, 'src');
    Object.defineProperty(proto, 'src', {
      configurable: true, enumerable: desc.enumerable,
      get() { return desc.get.call(this); },
      set(v) {
        if (!isAllowed(String(v))) { note(this.tagName.toLowerCase() + '.src', v); return; }
        desc.set.call(this, v);
      }
    });
  });

  // ---------------------------------------------------------------
  // 3. Hide the site's own banner ads and sponsored menu links
  //    (the home-page slideshow also lives in /upload/banner/, so
  //    only banners inside the ad section / sponsored links are hidden)
  // ---------------------------------------------------------------
  const css = `
    .banner-ads,
    section[class*="banner-ad"],
    a[rel~="sponsored"] {
      display: none !important;
    }`;
  const addStyle = () => {
    if (document.getElementById('gg-adblock-style')) return;
    const st = document.createElement('style');
    st.id = 'gg-adblock-style';
    st.textContent = css;
    (document.head || document.documentElement).appendChild(st);
  };
  addStyle();
  document.addEventListener('DOMContentLoaded', addStyle);

  // ---------------------------------------------------------------
  // 4. Fix broken covers: jpg.girigirilove.net answers with a
  //    Cloudflare bot check instead of the picture, so load the same
  //    file from the site's working image servers instead.
  // ---------------------------------------------------------------
  const BROKEN_IMG_HOST = /^(https?:)?\/\/jpg\.girigirilove\.net\//i;
  const IMG_MIRRORS = ['jpg.girigirilove.com', 'anime.girigirilove.com'];
  const fixImgUrl = (v) => (typeof v === 'string' && BROKEN_IMG_HOST.test(v))
    ? v.replace(/jpg\.girigirilove\.net/i, IMG_MIRRORS[0]) : v;
  const fixSrcset = (v) => (typeof v === 'string')
    ? v.replace(/jpg\.girigirilove\.net/gi, IMG_MIRRORS[0]) : v;

  // rewrite the address before the picture is requested
  const imgSrc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    configurable: true, enumerable: imgSrc.enumerable,
    get() { return imgSrc.get.call(this); },
    set(v) { imgSrc.set.call(this, fixImgUrl(String(v))); }
  });
  const realSetAttr = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    const tag = this.tagName;
    if (tag === 'IMG' || tag === 'SOURCE') {
      const n = String(name).toLowerCase();
      if (n === 'src') value = fixImgUrl(String(value));
      else if (n === 'srcset') value = fixSrcset(String(value));
    } else if ((tag === 'SCRIPT' || tag === 'IFRAME') && String(name).toLowerCase() === 'src' &&
               !isAllowed(String(value))) {
      note(tag.toLowerCase() + '.setAttribute', value);
      return;
    }
    return realSetAttr.call(this, name, value);
  };

  // catch anything that still slipped through (e.g. server-rendered HTML)
  const fixImgEl = (img) => {
    const s = img.getAttribute('src');
    if (s && BROKEN_IMG_HOST.test(s)) realSetAttr.call(img, 'src', fixImgUrl(s));
    const ss = img.getAttribute('srcset');
    if (ss && /jpg\.girigirilove\.net/i.test(ss)) realSetAttr.call(img, 'srcset', fixSrcset(ss));
  };
  // One watcher for the whole page: removes outside scripts and iframes that
  // slipped in (e.g. via innerHTML, or an address changed later) and fixes covers.
  const removeBad = (el) => {
    if (badElement(el)) { note('removed ' + el.tagName.toLowerCase(), el.src); el.remove(); return true; }
    return false;
  };
  const checkAdded = (n) => {
    if (n.nodeType !== 1) return;
    if (n.tagName === 'IMG') { fixImgEl(n); return; }
    if (removeBad(n)) return;
    if (n.firstElementChild) {
      n.querySelectorAll('script[src],iframe[src]').forEach(removeBad);
      n.querySelectorAll('img').forEach(fixImgEl);
    }
  };
  new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'attributes') {
        const t = m.target;
        if (t.tagName === 'IMG') fixImgEl(t);
        else removeBad(t);
      } else m.addedNodes.forEach(checkAdded);
    }
  }).observe(document.documentElement, {
    childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcset']
  });

  // last resort: if a cover still fails, try the next mirror
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (!img || img.tagName !== 'IMG') return;
    const s = img.getAttribute('src') || '';
    for (let i = 0; i < IMG_MIRRORS.length - 1; i++) {
      if (s.includes('//' + IMG_MIRRORS[i] + '/')) {
        realSetAttr.call(img, 'src', s.replace(IMG_MIRRORS[i], IMG_MIRRORS[i + 1]));
        return;
      }
    }
  }, true);

  // ---------------------------------------------------------------
  // 5. Stop pop-ups / pop-unders / tab-unders
  // ---------------------------------------------------------------
  const realWinOpen = window.open;
  window.open = function (url) {
    if (url && isAllowed(String(url))) return realWinOpen.apply(this, arguments);
    note('popup', url);
    return null;
  };

  // ---------------------------------------------------------------
  // 6. Stop redirect ads: cancel jumps to an outside site that you
  //    didn't start yourself (by clicking a link or using the address bar)
  // ---------------------------------------------------------------
  if (window.navigation) {
    window.navigation.addEventListener('navigate', (e) => {
      try {
        if (e.userInitiated || !e.cancelable || e.navigationType === 'traverse') return;
        const url = e.destination.url;
        if (isAllowed(url)) return;
        e.preventDefault();
        note('redirect', url);
      } catch (err) { /* leave it alone */ }
    });
  }

  log('loaded');
}

// ===============================================================
// 3. Same tab
// ===============================================================
/* Links to pages of the site ("Start Watching", episodes, posters) open in the tab you're in.
   Ctrl/Cmd/Shift/middle-click still open a new tab, and so do outside sites. */
function sameTab(window) {
  const SITE_HOST = 'ani.girigirilove.com';
  const log = (...a) => console.log('%c[SameTab]', 'color:#3f51b5', ...a);

  const toSiteUrl = (href) => {
    try {
      const u = new URL(href, location.href);
      return u.hostname === SITE_HOST ? u : null;
    } catch (e) { return null; }
  };

  // Go to a page of the site in this tab. Uses the site's own router
  // (no page reload, so the player and other scripts keep working);
  // falls back to a normal page load if the router isn't available.
  const goHere = (u) => {
    const path = u.pathname + u.search + u.hash;
    const router = window.__TSR_ROUTER__;
    try {
      if (router && router.history && typeof router.history.push === 'function') {
        router.history.push(path);
        window.scrollTo(0, 0);
        log('opened in same tab →', path);
        return;
      }
    } catch (e) { /* fall through */ }
    location.assign(u.href);
  };

  // 1. Links with target="_blank" ("Start Watching" button, episode list, posters...)
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // user wants a new tab/window
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const target = (a.getAttribute('target') ||
      (document.querySelector('base[target]') || {}).target || '').toLowerCase();
    if (!target || target === '_self' || target === '_top' || target === '_parent') return;
    if (a.hasAttribute('download')) return;
    const u = toSiteUrl(a.href);
    if (!u) return; // outside site → leave it alone
    e.preventDefault();
    goHere(u);
  }, true);

  // 2. Scripts that call window.open() for a page of the site
  const prevOpen = window.open;
  window.open = function (url, name) {
    const u = url ? toSiteUrl(String(url)) : null;
    const n = String(name || '_blank').toLowerCase();
    if (u && n !== '_self') {
      goHere(u);
      return window;
    }
    return prevOpen.apply(this, arguments);
  };

  // 3. Forms that submit into a new tab
  document.addEventListener('submit', (e) => {
    const f = e.target;
    if (f && f.target && f.target.toLowerCase() === '_blank' && toSiteUrl(f.action)) {
      f.target = '_self';
    }
  }, true);

  log('loaded');
}

// ===============================================================
// 4. Faster video
// ===============================================================
/* The site's player (hls.js) asks for the video one segment (a 1-10 second .ts file) at a
   time and waits for each before asking for the next, so most of the time is spent waiting
   on the server, not downloading. When the player asks for a segment, this also downloads
   the next 3 minutes in parallel, so they are already in memory when the player gets to them.
   - It starts with one download and runs more at once only while that makes things faster
     or enough video is buffered, and always finishes the nearest piece first. Otherwise the
     extra downloads would slow down the piece the player is waiting for.
   - When the server refuses downloads it pauses, then runs fewer at once and builds back up.
   - Only segments listed in a playlist the player loaded are touched, and if a download
     fails the player just loads that segment itself as usual.
   - Older shows are one .mp4 file per episode, without segments. Those are loaded by the
     browser itself, but asked for in the way the server answers soonest (see 5).
   A round button on episode pages opens a panel with the settings. They apply straight
   away and are shared by every tab. */
function fastVideo(window) {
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
      const res = await realFetch(url, {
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

  // A download can end early without an error, so check that everything came in.
  async function complete(body, length) {
    const buf = await body;
    if (buf.byteLength < length) throw new Error('piece was cut short');
    return buf;
  }

  // Download one whole segment, in parallel 1 MB parts if it is big.
  async function download(entry, url) {
    const CHUNK = settings.partBytes;
    const first = await request(url, 0, CHUNK - 1, entry);
    entry.replied = true;
    entry.answered();
    const length = +first.res.headers.get('Content-Length') || 0;
    if (first.res.status === 200) return complete(first.body, length);   // server sent the whole file

    const r0 = parseRange(first.res);
    // Now and then the server leaves out which part this is. Less than what was asked for is
    // then the whole piece, if it is a whole number of .ts packets (188 bytes each).
    if (!r0 && length && length < CHUNK && length % 188 === 0) return complete(first.body, length);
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
    if (bufs.length === 1) return complete(bufs[0], total);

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
      entry.ctrl.abort();      // the player loads this piece itself now: stop the rest of it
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
  // You left the episode page: stop, and once its player is gone, free the memory too.
  function leave() {
    stopAhead();
    setTimeout(() => {
      if (onPlayPage() || W.document.querySelector('video')) return;
      lastUrl = null;
      for (const u of [...cache.keys()]) drop(u);
    }, 2000);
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
  // 5. Older shows: one .mp4 file per episode
  // ---------------------------------------------------------------
  // The site's player marks its video crossorigin="anonymous". The server keeps a separate
  // copy of the file for such requests, usually not at hand: measured Jan 2027 on 11
  // shows, episodes started after about 9 seconds with the mark and 3.5 without. Only the sound effects
  // in the player's menu need the mark (without it the browser mutes them), so leave it
  // out until one of them is used.
  const MEDIA = W.HTMLMediaElement.prototype;
  const realLoad = MEDIA.load;
  const unmarked = new WeakSet();   // videos we took the mark off
  const effects = new WeakSet();    // videos with sound effects
  const isFile = (url) => sameHost(url) && /\.mp4([?#]|$)/i.test(url);

  MEDIA.load = function () {
    try {
      const source = this.querySelector('source');
      const url = this.src || (source && source.src) || '';
      if (isFile(url) && settings.enabled && !effects.has(this)) {
        if (this.crossOrigin === 'anonymous') {
          this.removeAttribute('crossorigin');
          unmarked.add(this);
        }
      } else if (unmarked.delete(this)) this.crossOrigin = 'anonymous';
    } catch (e) { /* load it as usual */ }
    return realLoad.apply(this, arguments);
  };

  const AUDIO = W.AudioContext && W.AudioContext.prototype;
  const realSource = AUDIO && AUDIO.createMediaElementSource;
  if (realSource) AUDIO.createMediaElementSource = function (v) {
    const node = realSource.apply(this, arguments);
    effects.add(v);
    if (unmarked.has(v)) {
      // Load it again with the mark, and carry on from the same spot
      const at = v.currentTime, playing = !v.paused, rate = v.playbackRate;
      v.addEventListener('loadedmetadata', () => {
        v.currentTime = at;
        v.playbackRate = rate;
        if (playing) v.play().catch(() => {});
      }, { once: true });
      v.load();
    }
    return node;
  };

  // The server needs those seconds to find the file's index (1-3 MB), so once you have
  // watched an episode for half a minute, load the index of the next one. It then starts at once.
  let page = '', watched = 0, prepared = '';
  W.setInterval(() => {
    const m = /^\/play\/(\d+)/.exec(W.location.pathname);
    const v = m && W.document.querySelector('[data-media-player] video');
    const here = W.location.pathname + W.location.search;
    if (here !== page) { page = here; watched = 0; }
    if (!v || v.paused || prepared === here || !settings.enabled || !isFile(v.currentSrc)) return;
    if (++watched < 6 || readyAhead() < 12) return;      // this episode comes first
    prepared = here;
    const q = new URLSearchParams(W.location.search);
    prepareFile(m[1], +q.get('sourceIndex') || 0, (+q.get('episodeIndex') || 0) + 1, v.crossOrigin)
      .catch((e) => log('next episode not prepared:', e.message));
  }, 5000);

  async function prepareFile(id, source, index, mark) {
    const res = await realFetch('https://m3u8.girigirilove.com/api.php/Vod/get_detail?vod_id=' + id);
    const { info } = await res.json();
    const line = String((Array.isArray(info) ? info[0] : info).vod_play_url).split('$$$')[source] || '';
    const url = (line.split('#').filter(Boolean)[index] || '').split('$').pop().trim();
    if (!isFile(url)) return;
    const next = W.document.createElement('video');
    next.muted = true;
    next.preload = 'metadata';
    next.crossOrigin = mark;       // the same way the player will ask for it
    const done = () => { clearTimeout(timer); next.onloadedmetadata = next.onerror = null; next.removeAttribute('src'); next.load(); };
    const timer = setTimeout(done, 60000);
    next.onloadedmetadata = () => { log('next episode is ready to start', url); done(); };
    next.onerror = done;
    next.src = url;
  }

  // ---------------------------------------------------------------
  // 6. Follow setting changes, and report what is happening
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

  // true when the episode here is one .mp4 file that was asked for the faster way
  const fileHere = () => unmarked.has(W.document.querySelector('[data-media-player] video'));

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
      handled: handledHere(), file: fileHere()
    }),
    _addPlaylist: addPlaylist,
    _prefetchAfter: prefetchAfter
  });

  // ---------------------------------------------------------------
  // 7. Round button and settings panel (episode pages only)
  // ---------------------------------------------------------------
  const doc = W.document;
  const HOST_ID = 'gg-fast-video';
  const FAB = 44;          // round button size
  const EDGE = 16;         // gap to the window edge
  const SLIDERS = [
    { id: 'gg-connections', key: 'connections', name: ['同時下載數', '同时下载数'], hint: ['越多通常越快，越少對網站的負擔越小。', '越多通常越快，越少对网站的负担越小。'] },
    { id: 'gg-ahead', key: 'aheadSeconds', name: ['預先緩衝', '预先缓冲'], hint: ['預先準備多長的影片。3 分鐘約使用 50–100 MB 記憶體。', '预先准备多长的视频。3 分钟约占用 50–100 MB 内存。'] },
    { id: 'gg-first', key: 'firstSeconds', name: ['優先緩衝', '优先缓冲'], hint: ['先下載這一段，開始播放和跳轉會更快。', '先下载这一段，开始播放和跳转会更快。'] },
    { id: 'gg-part', key: 'partBytes', name: ['分段大小', '分段大小'], hint: ['較大的片段會切成這個大小，同時下載。', '较大的片段会切成这个大小，同时下载。'] }
  ];
  const SWITCHES = [
    { id: 'gg-button', key: 'button', name: ['圓形按鈕', '圆形按钮'], hint: ['關閉後，可從 Violentmonkey 選單打開這個面板。', '关闭后，可从 Violentmonkey 菜单打开这个面板。'] },
    { id: 'gg-debug', key: 'debug', name: ['除錯記錄（主控台）', '调试日志（控制台）'], hint: ['在瀏覽器主控台列出每次下載。', '在浏览器控制台列出每次下载。'] }
  ];
  const secondsText = (s) => s < 60 ? `${s} 秒` : `${s / 60} ${say('分鐘', '分钟')}`;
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
          <div class="gg-row-head"><label for="${s.id}">${say(...s.name)}</label><output for="${s.id}"></output></div>
          <input id="${s.id}" type="range" min="0" max="${STOPS[s.key].length - 1}" step="1">
          <p class="gg-hint">${say(...s.hint)}</p>
        </div>`;
  const switchHtml = (s) => `
        <div class="gg-row">
          <div class="gg-row-head"><label for="${s.id}">${say(...s.name)}</label>
            <span class="gg-switch"><input id="${s.id}" type="checkbox"><span></span></span></div>
          <p class="gg-hint">${say(...s.hint)}</p>
        </div>`;
  const html = () => `
    <style>${CSS}</style>
    <button class="gg-fab" type="button" aria-label="${say('影片加速設定', '视频加速设置')}" aria-expanded="false">${ICON_FAST}</button>
    <section class="gg-panel" role="dialog" aria-label="${say('影片加速', '视频加速')}" hidden>
      <div class="gg-head">
        <span class="gg-logo">${ICON_FAST}</span>
        <span class="gg-title">${say('影片加速', '视频加速')}</span>
        <span class="gg-switch" title="${say('開啟或關閉加速', '开启或关闭加速')}"><input id="gg-enabled" type="checkbox" aria-label="${say('影片加速', '视频加速')}"><span></span></span>
      </div>
      <div class="gg-status" role="status">
        <div class="gg-on-status">
          <div class="gg-status-line"><span class="gg-active"></span><span class="gg-dot">·</span><span class="gg-speed"></span></div>
          <div class="gg-ready"></div>
          <div class="gg-ready gg-counts"></div>
          <p class="gg-warn" hidden></p>
        </div>
        <p class="gg-off-note">${say('加速已關閉，影片會以一般方式載入。', '加速已关闭，视频会以普通方式加载。')}</p>
      </div>
      <div class="gg-group gg-tunes">${SLIDERS.map(sliderHtml).join('')}
      </div>
      <div class="gg-group">${SWITCHES.map(switchHtml).join('')}
      </div>
      <div class="gg-foot"><button class="gg-reset" type="button">${say('恢復預設值', '恢复默认设置')}</button></div>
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
    ui.root.querySelector('.gg-active').textContent = say(`${st.active} 個下載中`, `${st.active} 个下载中`);
    ui.root.querySelector('.gg-speed').textContent = speedText(st.bytesPerSecond);
    ui.root.querySelector('.gg-ready').textContent = say('已緩衝 ', '已缓冲 ') + clockText(st.readyAhead);
    ui.root.querySelector('.gg-counts').textContent = 
      say(`${st.served} 段預先下載 · ${st.fallback} 段一般載入`, `${st.served} 段预先下载 · ${st.fallback} 段普通加载`);
    const warn = ui.root.querySelector('.gg-warn');
    const text = st.pausedFor > 0
      ? say(`伺服器要求放慢速度：暫停 ${Math.ceil(st.pausedFor)} 秒，之後同時下載 ${st.limit} 個。`,
        `服务器要求放慢速度：暂停 ${Math.ceil(st.pausedFor)} 秒，之后同时下载 ${st.limit} 个。`)
      : st.file
        ? say('這一集是單一檔案：開始播放會更快，並會先準備好下一集。', '这一集是单个文件：开始播放会更快，并会先准备好下一集。')
      : !st.handled
        ? say('這部影片無法加速（播放器或伺服器不同），會以一般方式載入。', '这个视频无法加速（播放器或服务器不同），会以普通方式加载。')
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
    justDragged = false;      // after a drag on a touch screen there was no click to clear it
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
    root.innerHTML = html();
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

  let wasHere = false;
  function route() {
    const here = onPlayPage();
    if (here) { mount(); render(); } else unmount();
    if (wasHere && !here) leave();
    wasHere = here;
  }

  onChange(render);
  W.addEventListener('resize', () => render());
  // Click anywhere else closes the panel.
  doc.addEventListener('pointerdown', (e) => {
    if (ui && !ui.panel.hidden && !e.composedPath().includes(host)) closePanel();
  }, true);
  // Follow the site's own light/dark Appearance setting and its language.
  let drawnIn = lang();
  new W.MutationObserver(() => {
    if (host) host.dataset.theme = themeNow();
    if (drawnIn === lang()) return;
    drawnIn = lang();
    const open = ui && !ui.panel.hidden;
    unmount();
    route();
    if (open) openPanel();
  }).observe(doc.documentElement, { attributes: true, attributeFilter: ['class', 'lang'] });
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

  extras.push({ text: () => say('打開影片加速面板', '打开视频加速面板'), click: () => openPanel() });
  Object.assign(api, { openPanel, closePanel });

  log('loaded');
}

// ===============================================================
// 5. Skip openings
// ===============================================================
/* The site doesn't say where openings are, and a fixed "jump 90 seconds" would cut story.
   - First it looks in the public AniSkip list. The show's title goes to anilist.co (to get
     its number in the list) and that number with the episode number to aniskip.com. The
     times are only used after a few seconds of sound prove that the same song plays there
     in another episode too.
   - Without a usable entry it listens for the song: it downloads the first minutes of this
     episode and of the one next to it (more nearby ones if needed) and looks for a long
     stretch (55 to 160 seconds) that sounds the same in both. Later episodes are searched
     for that saved song, so nothing extra has to be downloaded for them.
   Only the first 10 minutes (and never more than the first half) are checked, so ending
   songs are left alone. No match means no skip. Its downloads wait until enough of the
   video is buffered.

   Undo goes back to where the skip happened and stops skipping in that episode. If you
   jump into the middle of an opening yourself it isn't skipped; a button appears instead. */
function skipOpenings(window) {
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
  W.addEventListener('storage', (e) => { if (e.key === KEY) { store = load(); drawMenu(); } });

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
          const res = await realFetch(url, {
            signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]), priority: 'low',
            headers: range ? { Range: `bytes=${range[0]}-${range[1]}` } : {}
          });
          if (!res.ok || (range && res.status !== 206)) throw new Error(`HTTP ${res.status} ${url}`);
          const bytes = new Uint8Array(await res.arrayBuffer());
          // Part of a piece would put everything after it at the wrong time
          if (!range && !/\.m3u8(\?|$)/i.test(url) && bytes.length < +res.headers.get('content-length')) throw new TypeError(`cut short: ${url}`);
          return bytes;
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
      const { sound, out } = await decode([...this.tail, ...frames], 8).catch((e) => {
        if (tracks.get(this.url) === this) tracks.delete(this.url);   // these seconds are lost: start over next time
        throw e;
      });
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
      const p = realFetch(API + id).then((r) => {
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
    const res = await realFetch('https://graphql.anilist.co', {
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
      const p = realFetch(`https://api.aniskip.com/v2/skip-times/${mal}/${episode}?types=op&episodeLength=0`, { signal: AbortSignal.timeout(12000) }).then(async (r) => {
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
      let list = await episodesOf(ep.id, ep.source);
      if (!list[ep.index]) {           // came out after this tab was opened
        lists.delete(`${ep.id}|${ep.source}`);
        list = await episodesOf(ep.id, ep.source);
      }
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
      showNote('done', say('已跳過片頭', '已跳过片头'), say('復原', '撤销'), () => {
        ep.undone = true;
        saveEpisode(ep.id, ep.list[ep.index], { ...op, undone: true });
        jump(v, back);
      }, 10000);
    } else if (!note) {
      showNote('offer', '', say('跳過片頭', '跳过片头'), () => jump(v, op.end));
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
  // 8. Lines in the Violentmonkey menu
  // ---------------------------------------------------------------
  extras.push({
    after: 'skip',
    text: () => say('自動跳過（關閉後改為顯示按鈕）', '自动跳过（关闭后改为显示按钮）'),
    on: () => store.auto,
    click: () => { save((s) => { s.auto = !s.auto; }); drawMenu(); }
  }, {
    text: () => say('重新尋找這部作品的片頭', '重新查找这部作品的片头'),
    click: () => {
      const ep = pageEpisode();
      if (!ep) return;
      save((s) => { delete s.shows[ep.id]; });
      if (now) now.stop.abort();
      hideNote();
      now = null;
      follow();
    }
  });
}

// ===============================================================
// 6. Watch offline
// ===============================================================
/* Puts a download button on every episode and saves episodes as normal .mp4 files in a
   folder you choose, and nothing else.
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
   - It downloads with the browser's own fetch (realFetch), so the parts above don't see
     its downloads and it doesn't touch the site's player.
   - Safety: only .mp4 and .m3u8 addresses are accepted. A ready .mp4 is refused before it
     is downloaded if it doesn't start like one, and checked from start to end before it is
     saved (mp4Fault below). Newer shows are rebuilt from their picture and sound alone, so
     nothing else in the download gets into the file. This is not a virus scan.
   Choosing a folder needs Chrome or Edge. */
function watchOffline(window) {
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
  // The text, in 繁中 and 简中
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
  // piece: this is a piece of video, which has to be complete.
  async function get(url, signal, range, onBytes, piece) {
    const ctl = new AbortController();
    const stop = () => ctl.abort(signal.reason);
    if (signal.aborted) stop(); else signal.addEventListener('abort', stop);
    let timer;
    const alive = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(new DOMException('no answer', 'TimeoutError')), SILENT_MS); };
    let got = 0;
    try {
      alive();
      const res = await realFetch(url, {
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
      // A download can end early without an error
      if (piece && got < +res.headers.get('content-length')) throw Object.assign(new Error('cut short'), { busy: true });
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
              ? await get(plan.segs[i].url, signal, null, count, true)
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
      const res = await realFetch(API + encodeURIComponent(vod));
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
  // caught before the site (or the same tab part) sees them.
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
    // Nothing could ever be saved, so don't download it either
    if (typeof window.showDirectoryPicker !== 'function') { openPanel(); ui.say('noPicker'); return; }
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
}

// ---------------------------------------------------------------
// Start the parts that are on
// ---------------------------------------------------------------
// One part failing shouldn't stop the others
function run(name, part) {
  if (off[name]) return;
  try { part(W); } catch (e) { console.error('[GiriGiri]', name, e); }
}
run('region', regionBlock);
if (!blockPage) {
  run('ads', adBlocker);
  run('sameTab', sameTab);
  run('fastVideo', fastVideo);
  run('skip', skipOpenings);
  if (mainPage) {
    const start = () => run('offline', watchOffline);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
}
drawMenu();
new MutationObserver(drawMenu).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
})();
