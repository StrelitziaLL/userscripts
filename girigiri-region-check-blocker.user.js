// ==UserScript==
// @name         GiriGiri (Region Check Blocker)
// @namespace    linze.userscripts
// @version      3.1
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-region-check-blocker.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-region-check-blocker.user.js
// @description  ani.girigirilove.com asks cloudflare.com/cdn-cgi/trace for your country and redirects US / JP / Europe visitors to 502.girigirilove.com. This fakes that lookup AND cancels the redirect, so it works even if the script starts a little late.
// @match        *://ani.girigirilove.com/*
// @match        *://502.girigirilove.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const FAKE_COUNTRY = 'TW';          // any code except US, JP or a European one
  const BLOCK_HOST   = '502.girigirilove.com';
  const log = (...a) => console.log('%c[RegionBypass]', 'color:#e91e63', ...a);

  // ---------------------------------------------------------------
  // Fallback: if we still ended up on the block page, go back once.
  // ---------------------------------------------------------------
  if (location.hostname === BLOCK_HOST) {
    const ref = document.referrer;
    let last = 0;
    try { last = +sessionStorage.getItem('gg-region-back') || 0; } catch (e) {}
    if (/^https?:\/\/ani\.girigirilove\.com\//i.test(ref) && Date.now() - last > 15000) {
      try { sessionStorage.setItem('gg-region-back', String(Date.now())); } catch (e) {}
      log('landed on block page, returning to', ref);
      location.replace(ref);
    }
    return;
  }

  // ---------------------------------------------------------------
  // Layer 1: fake the country lookup
  // ---------------------------------------------------------------
  const realFetch = window.fetch;
  window.fetch = function (input, init) {
    const url = String((input && input.url) || input);
    if (/\/cdn-cgi\/trace/i.test(url)) {
      log('region lookup faked →', FAKE_COUNTRY);
      return Promise.resolve(
        new Response(`ip=0.0.0.0\nloc=${FAKE_COUNTRY}\ncolo=TPE\n`, { status: 200 })
      );
    }
    return realFetch.apply(this, arguments);
  };

  // ---------------------------------------------------------------
  // Layer 2: cancel any redirect to the block page
  // (works even if layer 1 was installed too late)
  // ---------------------------------------------------------------
  if (window.navigation) {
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
