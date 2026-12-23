// ==UserScript==
// @name         GiriGiri (Ad & Popup Blocker)
// @namespace    linze.userscripts
// @version      1.6
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-adblock.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-adblock.user.js
// @description  Blocks the pop-under / redirect ads on ani.girigirilove.com: empties the ad config file, refuses any script, iframe or request to outside sites, stops pop-up windows, and cancels jumps to outside sites that you didn't click yourself.
// @match        *://ani.girigirilove.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/* 1.6: an outside script or iframe is also refused when it is added inside a larger
   piece of HTML (before, the script was taken out only after it had started loading).

   1.5 changes:
   - Redirect ads are stopped: if a script tries to send this tab to an outside
     site (one you didn't click a link to), the jump is cancelled.
   - An iframe already on the page can no longer be pointed at an ad
     (setAttribute('src', ...) is checked too, and changed addresses are re-checked).
   - Background requests (XMLHttpRequest) to outside sites are refused, like fetch.
   - One page watcher instead of two.

   1.3 changes:
   - Also hides the "返回舊版" (old site) and "聯盟" (forum) links in the
     header. The site lists them with its sponsored links.

   1.2 changes:
   - Console logging is off by default (set DEBUG to true to see what was blocked).
   - The list of blocked items is capped, so it can't keep growing during a long
     binge session.
   - New switch ALLOW_TRACKERS: set it to false to also block the site's
     Google Analytics / Tag Manager / Cloudflare analytics. */

(function () {
  'use strict';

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

  const realFetch = window.fetch;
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
    return realFetch.apply(this, arguments);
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
})();
