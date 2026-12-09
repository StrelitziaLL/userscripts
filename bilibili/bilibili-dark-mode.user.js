// ==UserScript==
// @name         Bilibili: follow Chrome dark mode
// @namespace    bilibili-follow-dark-mode
// @version      1.1
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili-dark-mode.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili-dark-mode.user.js
// @description  Turns on Bilibili's own dark mode when Chrome is dark, and light mode when Chrome is light.
// @match        *://*.bilibili.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const FLAG = 'biliThemeReloaded';

  // Bilibili remembers its theme in a cookie called theme_style ("dark" or "light").
  function currentTheme() {
    const match = document.cookie.match(/(?:^|;\s*)theme_style=([^;]*)/);
    return match ? match[1] : 'light';
  }

  function sync() {
    const wanted = media.matches ? 'dark' : 'light';

    if (currentTheme() === wanted) {
      sessionStorage.removeItem(FLAG);
      return;
    }

    document.cookie =
      'theme_style=' + wanted + '; domain=.bilibili.com; path=/; max-age=31536000';

    // Reload once so Bilibili redraws the page in the new theme.
    // The flag prevents an endless reload loop if Bilibili ever ignores the cookie.
    if (!sessionStorage.getItem(FLAG)) {
      sessionStorage.setItem(FLAG, '1');
      location.reload();
    }
  }

  // Check when the page opens...
  sync();

  // ...and again whenever Chrome switches between light and dark.
  media.addEventListener('change', function () {
    sessionStorage.removeItem(FLAG);
    sync();
  });
})();
