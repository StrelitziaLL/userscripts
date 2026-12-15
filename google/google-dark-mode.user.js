// ==UserScript==
// @name         Google Dark Mode (Gmail, Chat, Meet)
// @namespace    linze.gmail-dark
// @version      2.9
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/google/google-dark-mode.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/google/google-dark-mode.user.js
// @description  Dark mode for Gmail (including its built-in Chat panel), Google Chat and Google Meet, plus the account switcher and apps menu inside them. Follows Chrome's Light/Dark setting, uses Google's dark grey, and makes unread emails stand out clearly.
// @match        https://mail.google.com/*
// @match        https://chat.google.com/*
// @match        https://meet.google.com/*
// @match        https://ogs.google.com/*
// @run-at       document-start
// @inject-into  content
// @require      https://cdn.jsdelivr.net/npm/darkreader@4.9.135/darkreader.js#sha256=6bc5cb7bc3dd4014902a73898cfad95e07474755d64abbfe9e7bac02c2f59937
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @connect      gstatic.com
// @connect      googleapis.com
// @connect      google.com
// @connect      googleusercontent.com
// ==/UserScript==

/* 2.9: the account switcher works again ("Something went wrong" most likely came from 2.7's
   white-edge fix); the white edge is now fixed inside the switcher instead.

   2.8: Gmail, Chat and Meet ask for the dark account switcher when they open it,
   so it loads once instead of reloading itself, which could end in "Something went
   wrong".

   2.7: no white edge around the account switcher.

   2.6: the account switcher (click your profile picture) and the Google apps menu
   are dark too, using Google's own dark version of them, as on Google Search.

   2.4 changes:
   - The script may only fetch style sheets and images from Google's own servers
     (was: any website), and those requests no longer carry your Google cookies.
   - The Dark Reader address now carries a fingerprint (sha256) of the official
     4.9.135 release; script managers that check it will refuse a tampered copy,
     and ones that don't simply ignore it.
   - The once-a-second Gmail-logo check only runs in the main Gmail page,
     instead of in every Gmail, Chat and Meet page and frame. */

/* No @noframes on purpose: Gmail shows Chat (and parts of Meet) inside embedded
   frames, so the script has to run inside those frames too. */

(function () {
  'use strict';

  const log = (...a) => console.info('[Google Dark Mode]', location.hostname + location.pathname.slice(0, 15), ...a);

  /* ---------------- account switcher and apps menu ----------------
     The popups under your profile picture and the apps grid come from ogs.google.com
     in an embedded frame. Google has a dark version of them: Google Search asks for it
     by adding "dm=" to the frame's address while it is dark, and Gmail never does.
     Gmail, Chat and Meet add "dm=" to the frame's address before it loads (see
     askForDark below), so it loads once, like on Google Search. This part is only a
     backup for a frame that slipped past: it reloads itself once with "dm=".
     Frames on other Google pages are left alone. */
  if (location.hostname === 'ogs.google.com') {
    const params = new URLSearchParams(location.search);
    const parent = (location.ancestorOrigins && location.ancestorOrigins[0]) || params.get('origin') || '';
    if (!/^https:\/\/(mail|chat|meet)\.google\.com$/.test(parent)) return;
    if (params.has('dm')) {
      /* Dark Reader marks Gmail's frames as dark, and this page doesn't say it is
         dark, so Chrome paints a white box behind the popup's rounded corners. Say
         it is dark here too. (2.7 marked the frame light from Gmail's side instead,
         which made the switcher show "Something went wrong".) */
      const markDark = () => document.documentElement.style.setProperty('color-scheme', 'dark', 'important');
      if (document.documentElement) markDark();
      else new MutationObserver((_, mo) => {
        if (document.documentElement) { mo.disconnect(); markDark(); }
      }).observe(document, { childList: true });
      return;
    }
    const m = GM_getValue('mode', 'follow');
    const shared = GM_getValue('chromeDark', null);
    const dark = m === 'always' || (m !== 'off' &&
      (shared === null ? matchMedia('(prefers-color-scheme: dark)').matches : shared));
    if (dark) location.replace(location.origin + location.pathname +
      (location.search ? location.search + '&' : '?') + 'dm=' + location.hash);
    return;
  }

  const DR = window.DarkReader;
  if (!DR) { log('Dark Reader library did not load'); return; }

  const isTop = window.top === window.self;
  const host = location.hostname;

  /* ---------------- look ---------------- */

  const THEME = {
    brightness: 100,
    contrast: 100,
    sepia: 0,
    darkSchemeBackgroundColor: '#202124',   // Google's dark-mode grey
    darkSchemeTextColor: '#e8eaed',         // Google's dark-mode text colour
  };

  /* Dark Reader's own fixes for each site (icons, sidebars, buttons), built in so
     nothing has to be downloaded. */
  const SITE_FIXES = {
    "chat.google.com": {
      "url": [
        "chat.google.com"
      ],
      "invert": [],
      "css": ":root {\n    --gm3-color-primary-container: var(--darkreader-bg--message-send-upgrade-background-color) !important;\n    --gm3-sys-color-primary-container: var(--darkreader-bg--gm3-sys-color-primary-container) !important;\n    --pkw-background: var(--darkreader-neutral-background) !important;\n}\n.nF6pT.yqoUIf.Pxe3Yd:not(.xOWoLe) .rogmqd {\n    background-color: var(--darkreader-bg--message-send-upgrade-background-color) !important;\n}",
      "ignoreInlineStyle": [],
      "ignoreImageAnalysis": [],
      "ignoreCSSUrl": [],
      "disableStyleSheetsProxy": false
    },
    "mail.google.com": {
      "url": [
        "mail.google.com"
      ],
      "invert": [
        ".asor_t0",
        ".asor_i1 > img",
        ".asor_i4",
        ".d-Na-Jo.d-Na-N-ax3",
        ".RK-QJ-Jk",
        ".RK-Mo.RK-Qq-LF",
        "#ita-st-id-cs",
        ".d-Na-N-M7-JX.d-Na-J3",
        ".ita-icon-0",
        ".ita-icon-1",
        "img[src$=\"profile_mask2.png\"]",
        ".rY>.sa",
        ".buh",
        ".asor",
        ".mixmax-flyout__wrapper",
        "div[aria-label=\"Hangouts\"] > div[role=\"tablist\"] > div[tabid=\"chat\"] > div",
        "form[method=\"POST\"] ~ table div[style] > div > :first-child button:not([string]):not([id])",
        "img[src^=\"//ssl.gstatic.com/ui/v1/icons/common/x\"]",
        "div[style$=\"gm_add_black_24dp.png)\"]",
        ".WR .z0>.L3::before",
        ".WR.anZ .z0>.L3::before",
        ":is([data-control-type^=\"bti+\"], [data-control-type^=\"toggleaccountscallout+\"])",
        ":is([data-control-type^=\"bti+\"], [data-control-type^=\"toggleaccountscallout+\"]) > :first-child"
      ],
      "css": "@media (min-resolution: 144dpi), (-webkit-min-device-pixel-ratio: 1.5) {\n    .buk {\n        background-image: url(//ssl.gstatic.com/ui/v1/icons/mail/rfr/density_default_v1_2x.png) !important;\n    }\n    .bui {\n        background-image: url(//ssl.gstatic.com/ui/v1/icons/mail/rfr/density_comfortable_v1_2x.png) !important;\n    }\n    .buj {\n        background-image: url(//ssl.gstatic.com/ui/v1/icons/mail/rfr/density_compact_v1_2x.png) !important;\n    }\n}\n.buk {\n    background-image: url(//ssl.gstatic.com/ui/v1/icons/mail/rfr/density_default_v1_1x.png) !important;\n}\n.bui {\n    background-image: url(//ssl.gstatic.com/ui/v1/icons/mail/rfr/density_comfortable_v1_1x.png) !important;\n}\n.buj {\n    background-image: url(//ssl.gstatic.com/ui/v1/icons/mail/rfr/density_compact_v1_1x.png) !important;\n}\ndiv[class*=\"bym\"][role=\"navigation\"],\n.afC,\n.agJ {\n    background-color: var(--darkreader-neutral-background) !important;\n}\n.agJ:hover,\n.ag5 {\n    background-color: ${#E8E6E5} !important;\n}\n.agJ.bjE {\n    background-color: ${#E3E1E0} !important;\n}\n.ain .TO,\n.TO.ol {\n    background-color: rgba(255,255,255,0.05) !important;\n}\n.agh,\n.afV,\n.afA,\n.bbV {\n    background-color: transparent !important;\n}\n.aRg,\n.aRj {\n    color: ${white} !important;\n}\n.gb_3e {\n    color: ${white} !important;\n}\ntable {\n    color: ${black} !important;\n}\n#mutbb {\n    background-color: var(--darkreader-background-f1f1f1) !important;\n    background-image: none !important;\n}",
      "ignoreInlineStyle": [
        ".at",
        ".au",
        ".av",
        ".qj",
        ".hU.hM",
        ".hV.hM",
        ".ajZ-Jt",
        ".aH5",
        ".JA-Kn-Jr-Kw-Jt"
      ],
      "ignoreImageAnalysis": [
        ".WR .z0 > .L3::before",
        ".WR.anZ .z0>.L3::before",
        ".d-Na-J3",
        ".aBS .d-Na-JX-I .d-Na-J3",
        ".AGlBub",
        ".dAzsef"
      ],
      "ignoreCSSUrl": [],
      "disableStyleSheetsProxy": false
    },
    "meet.google.com": {
      "url": [
        "meet.google.com"
      ],
      "invert": [],
      "css": "",
      "ignoreInlineStyle": [
        "svg[preserveAspectRatio*=\"meet\"] *"
      ],
      "ignoreImageAnalysis": [],
      "ignoreCSSUrl": [],
      "disableStyleSheetsProxy": false
    }
  };

  /* Gmail inbox rows: unread = lighter row, bright bold text, blue bar on the left;
     read = darker row, grey text; ticked = blue-tinted row. */
  const INBOX_CSS = `
tr.zA.zE { background-color: #303236 !important; }
tr.zA.zE > td:first-child { box-shadow: inset 4px 0 0 #8ab4f8 !important; }
tr.zA.zE :is(.yX, .bog, .xW), tr.zA.zE :is(.yX, .bog, .xW) * {
  color: #ffffff !important; font-weight: 700 !important;
}
tr.zA.yO { background-color: #1b1c1f !important; }
tr.zA.yO :is(.yX, .bog, .xW), tr.zA.yO :is(.yX, .bog, .xW) * {
  color: #9aa0a6 !important; font-weight: 400 !important;
}
tr.zA.yO .y2, tr.zA.yO .y2 * { color: #7d8288 !important; }
tr.zA.x7 { background-color: #3c4b63 !important; }
tr.zA:hover { box-shadow: inset 0 -1px 0 #5f6368, inset 0 1px 0 #5f6368 !important; }
/* Backup for the Gmail logo if Google's light-lettered logo can't load */
img.gdm-logo-flip { filter: invert(1) hue-rotate(180deg) !important; }`;

  /* Photos, attachments and video keep their real colours everywhere. */
  const COMMON_CSS = `
img, video { mix-blend-mode: normal !important; }`;

  /* Pick the fix for this page. Gmail's Chat frames (mail.google.com/chat/...)
     use the Google Chat fix, since they show the Chat app. */
  function fixFor() {
    const empty = { url: [host], invert: [], css: '', ignoreInlineStyle: [], ignoreImageAnalysis: [], ignoreCSSUrl: [], disableStyleSheetsProxy: false };
    let key = host;
    if (host === 'mail.google.com' && /^\/chat\b/.test(location.pathname)) key = 'chat.google.com';
    const base = { ...empty, ...(SITE_FIXES[key] || {}) };
    let css = (base.css || '') + '\n' + COMMON_CSS;
    if (key === 'mail.google.com') css += '\n' + ((SITE_FIXES['chat.google.com'] || {}).css || '') + '\n' + INBOX_CSS;
    return { ...base, css };
  }
  const FIX = fixFor();

  /* Let Dark Reader read the sites' style sheets from Google's other servers. */
  DR.setFetchMethod(url => new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: 'GET', url, responseType: 'blob', timeout: 30000,
      anonymous: true,   // style sheets and pictures don't need your Google login
      onload: r => (r.status >= 200 && r.status < 300)
        ? resolve(new Response(r.response, { status: r.status, statusText: r.statusText }))
        : reject(new Error(r.status + ' ' + url)),
      onerror: () => reject(new Error('Network error ' + url)),
      ontimeout: () => reject(new Error('Timeout ' + url)),
    });
  }));

  /* ---------------- Gmail logo ----------------
     The "Gmail" letters are part of the logo picture (dark grey). Gmail has a version
     with light letters for its own dark themes, so swap to it while dark, and back
     when light. If it ever fails to load, recolour the normal logo instead. */
  function fixLogo() {
    if (host !== 'mail.google.com' || !isTop) return;
    for (const img of document.querySelectorAll('img[src*="logo_gmail_lockup_"]')) {
      if (!img.dataset.gdmSrc) {
        if (!/logo_gmail_lockup_default/.test(img.src)) continue;
        img.dataset.gdmSrc = img.src;
        img.dataset.gdmSrcset = img.getAttribute('srcset') || '';
        img.addEventListener('error', () => {
          if (!img.dataset.gdmSrc || img.src === img.dataset.gdmSrc) return;
          img.dataset.gdmFailed = '1';
          img.src = img.dataset.gdmSrc;
          if (img.dataset.gdmSrcset) img.setAttribute('srcset', img.dataset.gdmSrcset);
          if (on) img.classList.add('gdm-logo-flip');
        });
      }
      const toDark = u => u.replace(/logo_gmail_lockup_default/g, 'logo_gmail_lockup_dark');
      if (on && !img.dataset.gdmFailed) {
        const want = toDark(img.dataset.gdmSrc);
        if (img.src !== want) {
          img.src = want;
          if (img.dataset.gdmSrcset) img.setAttribute('srcset', toDark(img.dataset.gdmSrcset));
        }
      } else if (on) {
        img.classList.add('gdm-logo-flip');
      } else {
        img.classList.remove('gdm-logo-flip');
        if (img.src !== img.dataset.gdmSrc) {
          img.src = img.dataset.gdmSrc;
          if (img.dataset.gdmSrcset) img.setAttribute('srcset', img.dataset.gdmSrcset);
        }
      }
    }
  }

  // Gmail redraws its header now and then, so keep checking the logo â€” but only
  // in the main Gmail page; Chat/Meet and embedded frames have no Gmail logo.
  if (host === 'mail.google.com' && isTop) setInterval(fixLogo, 1000);

  /* ---------------- when to be dark ---------------- */

  /* Modes (Violentmonkey menu), shared by Gmail, Chat and Meet:
       follow â€“ dark only while Chrome is set to dark (default)
       always â€“ always dark
       off    â€“ never dark                                          */
  const MODES = {
    follow: 'Follow Chrome (dark when Chrome is dark)',
    always: 'Always dark',
    off: 'Off',
  };
  const readMode = () => { const m = GM_getValue('mode', 'follow'); return MODES[m] ? m : 'follow'; };
  let mode = readMode();

  const chromeDark = matchMedia('(prefers-color-scheme: dark)');
  let on = false;

  /* Embedded pages (like Gmail's Chat panel, which comes from chat.google.com) can't
     see Chrome's real Light/Dark setting: Chrome tells them the colour scheme of the
     page around them instead. So the top page shares the real setting with them. */
  if (isTop) GM_setValue('chromeDark', chromeDark.matches);
  function systemDark() {
    if (isTop) return chromeDark.matches;
    const shared = GM_getValue('chromeDark', null);
    return shared === null ? chromeDark.matches : shared;
  }
  let ready = false;

  function wanted() {
    if (mode === 'always') return true;
    if (mode === 'off') return false;
    return systemDark();
  }

  function apply() {
    if (!ready) return;
    const want = wanted();
    if (want === on) return;
    on = want;
    try { if (on) DR.enable(THEME, FIX); else DR.disable(); }
    catch (e) { log('error', e); }
    log(on ? 'dark' : 'light', '(mode: ' + mode + ', Chrome dark: ' + systemDark() + ', frame: ' + !isTop + ')');
    fixLogo();
  }

  // Switch instantly when Chrome changes between Light and Dark.
  chromeDark.addEventListener('change', () => {
    if (isTop) GM_setValue('chromeDark', chromeDark.matches);
    apply();
  });

  // When the menu choice changes (in any tab or frame), every Gmail/Chat/Meet page follows.
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener('mode', () => { mode = readMode(); apply(); if (isTop) buildMenu(); });
    GM_addValueChangeListener('chromeDark', () => { if (!isTop) apply(); });
  }

  /* ---------------- menu (top page only, so it isn't repeated per frame) ---------------- */

  let menuIds = [];
  function buildMenu() {
    if (typeof GM_unregisterMenuCommand === 'function') menuIds.forEach(id => GM_unregisterMenuCommand(id));
    menuIds = Object.keys(MODES).map(m =>
      GM_registerMenuCommand((m === mode ? 'â— ' : 'â—‹ ') + MODES[m], () => {
        mode = m;
        GM_setValue('mode', m);
        apply();
        buildMenu();
      }));
  }
  if (isTop) buildMenu();

  /* ---------------- dark account switcher, asked for by the page ----------------
     When Gmail, Chat or Meet adds the account switcher or apps menu frame, put "dm="
     in its address before it has loaded. The frame then loads once, started by Gmail
     itself, instead of loading and reloading itself (which could leave it showing
     "Something went wrong"). */
  const OGS = /^https:\/\/ogs\.google\.com\//;
  function askForDark(f) {
    const src = f.getAttribute('src') || '';
    if (!OGS.test(src) || !wanted()) return;
    const hashAt = src.indexOf('#');
    const base = hashAt < 0 ? src : src.slice(0, hashAt);
    const hash = hashAt < 0 ? '' : src.slice(hashAt);
    if (/[?&]dm=/.test(base)) return;
    f.setAttribute('src', base + (base.includes('?') ? '&' : '?') + 'dm=' + hash);
  }
  new MutationObserver(muts => {
    for (const m of muts) {
      if (m.type === 'attributes') { if (m.target.tagName === 'IFRAME') askForDark(m.target); continue; }
      for (const n of m.addedNodes) {
        if (n.nodeType !== 1) continue;
        if (n.tagName === 'IFRAME') askForDark(n);
        else if (n.firstElementChild) for (const f of n.getElementsByTagName('iframe')) askForDark(f);
      }
    }
  }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });

  // Start as early as possible (no white flash), but only once the page has a <head>.
  function start() { ready = true; apply(); }
  if (document.head) start();
  else {
    const mo = new MutationObserver(() => {
      if (document.head) { mo.disconnect(); start(); }
    });
    mo.observe(document, { childList: true, subtree: true });
  }
})();
