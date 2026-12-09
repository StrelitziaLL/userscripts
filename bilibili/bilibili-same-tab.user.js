// ==UserScript==
// @name         Bilibili: open in same tab
// @version      1.2
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili-same-tab.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili-same-tab.user.js
// @description  Bilibili links and pop-ups open in the current tab instead of a new one. Ctrl/Cmd/Shift/Alt-click and middle-click still open a new tab. Links to other sites, downloads and login/share pop-ups are left alone.
// @match        *://*.bilibili.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

/* 1.1 changes:
   - Only Bilibili pages are kept in the same tab. Links to other sites, and
     pop-ups such as login, QR-code and share windows, behave normally again,
     so you no longer lose the video you were on.
   - Alt-click and download links are left alone.
   - Runs only in the main page (@noframes), not inside embedded players or ads. */

(function () {
  'use strict';

  const isBilibili = (href) => {
    try {
      const u = new URL(href, location.href);
      return (u.protocol === 'https:' || u.protocol === 'http:') &&
        /(^|\.)bilibili\.com$/i.test(u.hostname);
    } catch (e) { return false; }
  };

  // Pop-ups that only work as a separate small window.
  const POPUP_PAGES = /passport\.bilibili\.com|\/login|\/share|qrcode/i;

  // 1. Normal links marked to open in a new tab
  document.addEventListener('click', function (e) {
    if (e.defaultPrevented || e.button !== 0) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab on purpose
    const a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a || a.target !== '_blank' || a.hasAttribute('download')) return;
    if (!isBilibili(a.href)) return;                                // other sites: leave alone
    a.target = '_self';
  }, true);

  // 2. Links that Bilibili opens with JavaScript
  const originalOpen = window.open;
  window.open = function (url, target, features) {
    const t = String(target || '_blank').toLowerCase();
    if (url && t === '_blank' && !features && isBilibili(url) && !POPUP_PAGES.test(String(url))) {
      location.href = new URL(url, location.href).href;
      return window;
    }
    return originalOpen.apply(this, arguments);
  };
})();
