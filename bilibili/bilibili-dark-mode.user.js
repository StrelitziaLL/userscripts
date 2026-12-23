// ==UserScript==
// @name         Bilibili: follow Chrome dark mode
// @namespace    bilibili-follow-dark-mode
// @version      1.3
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili-dark-mode.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili-dark-mode.user.js
// @description  Turns on Bilibili's own dark mode when Chrome is dark, and light mode when Chrome is light.
// @match        *://*.bilibili.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

/* 1.3: with several Bilibili tabs open, every tab switches with Chrome again. The theme
   is saved in one cookie for all tabs, so once the first tab had switched, the others
   thought they already had too and stayed in the old theme. Each tab now remembers
   which theme it was drawn in.

   1.2: when Chrome switches between light and dark, a tab where a video is playing
   (or a tab in the background) no longer reloads straight away. It switches once the
   video is paused or over, or when you come back to the tab. */

(function () {
  'use strict';

  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const FLAG = 'biliThemeReloaded';

  // Bilibili remembers its theme in a cookie called theme_style ("dark" or "light").
  function currentTheme() {
    const match = document.cookie.match(/(?:^|;\s*)theme_style=([^;]*)/);
    return match ? match[1] : 'light';
  }

  // The theme this tab was drawn in. All tabs share the cookie, so later on it can
  // already say something else because another tab switched first.
  const drawn = currentTheme();

  function sync() {
    const wanted = media.matches ? 'dark' : 'light';

    if (currentTheme() !== wanted) {
      document.cookie =
        'theme_style=' + wanted + '; domain=.bilibili.com; path=/; max-age=31536000';
    }
    if (drawn === wanted) {
      sessionStorage.removeItem(FLAG);
      return;
    }

    // Reload once so Bilibili redraws the page in the new theme.
    // The flag prevents an endless reload loop if Bilibili ever ignores the cookie.
    if (!sessionStorage.getItem(FLAG)) {
      sessionStorage.setItem(FLAG, '1');
      location.reload();
    }
  }

  // A video that is playing right now (so a reload would interrupt it).
  function videoPlaying() {
    return Array.from(document.querySelectorAll('video'))
      .some((v) => !v.paused && !v.ended && v.readyState > 2);
  }

  // Chrome switched while this tab was hidden or a video was playing: wait until
  // the tab is in front again with no video playing, then switch.
  let waiting = false;
  function syncWhenFree() {
    if (document.visibilityState !== 'visible' || videoPlaying()) {
      if (!waiting) {
        waiting = true;
        document.addEventListener('visibilitychange', syncWhenFree);
        // pause and ended don't bubble, so listen in the capture phase
        document.addEventListener('pause', syncWhenFree, true);
        document.addEventListener('ended', syncWhenFree, true);
      }
      return;
    }
    if (waiting) {
      waiting = false;
      document.removeEventListener('visibilitychange', syncWhenFree);
      document.removeEventListener('pause', syncWhenFree, true);
      document.removeEventListener('ended', syncWhenFree, true);
    }
    sessionStorage.removeItem(FLAG);
    sync();
  }

  // Check when the page opens...
  sync();

  // ...and again whenever Chrome switches between light and dark, without
  // reloading a tab in the middle of a video.
  media.addEventListener('change', syncWhenFree);
})();
