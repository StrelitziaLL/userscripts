// ==UserScript==
// @name         GiriGiri (Open in Same Tab)
// @namespace    linze.userscripts
// @version      1.2
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-same-tab.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-same-tab.user.js
// @description  Makes links to ani.girigirilove.com pages (the "Start Watching" button, episode buttons, etc.) open in the current tab instead of a new one. Ctrl/Cmd/Shift/middle-click still open a new tab if you want one. Outside sites keep opening in a new tab.
// @match        *://ani.girigirilove.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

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
})();
