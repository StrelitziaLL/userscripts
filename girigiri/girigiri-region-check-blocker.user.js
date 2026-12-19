// ==UserScript==
// @name         GiriGiri (Region Check Blocker)
// @namespace    linze.userscripts
// @version      3.2
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-region-check-blocker.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-region-check-blocker.user.js
// @description  ani.girigirilove.com asks cloudflare.com/cdn-cgi/trace for your country and redirects US / JP / Europe visitors to 502.girigirilove.com. This fakes that lookup AND cancels the redirect, so it works even if the script starts a little late.
// @match        *://ani.girigirilove.com/*
// @match        *://502.girigirilove.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/* 3.2: if you still end up on the block page, it now takes you back to the episode
   you were on, not just the home page (Chrome only tells the block page which site
   you came from, not which page, so the script remembers the page itself). The
   country lookup is also faked when the site asks for it with XMLHttpRequest. */

(function () {
  'use strict';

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
})();
