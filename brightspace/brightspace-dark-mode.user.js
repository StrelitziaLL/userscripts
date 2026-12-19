// ==UserScript==
// @name         NYU Brightspace Dark Mode
// @namespace    linze.brightspace-dark
// @version      1.9
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/brightspace/brightspace-dark-mode.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/brightspace/brightspace-dark-mode.user.js
// @description  Dark mode for NYU Brightspace (every page, including course content, quizzes and the menus and cards drawn as web components). Follows Chrome's Light/Dark setting.
// @match        https://brightspace.nyu.edu/*
// @run-at       document-start
// @inject-into  page
// @require      https://cdn.jsdelivr.net/npm/darkreader@4.9.135/darkreader.js#sha256=6bc5cb7bc3dd4014902a73898cfad95e07474755d64abbfe9e7bac02c2f59937
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @connect      brightspace.com
// @connect      brightspace.nyu.edu
// @connect      d2l.com
// @connect      desire2learn.com
// @connect      d2l.my.site.com
// ==/UserScript==

/* 1.9: drawings that leave the page are no longer watched for size changes, so a
   long session doesn't keep every picture it ever showed in memory.
   1.8: the Add a File dialog (My Computer, My Locker, Group Locker, Google Drive)
   shows its labels and icons in light grey (they were dark grey, nearly invisible).
   1.7: big pictures are dim from the moment they appear on a new page or sub-page (they
   used to show bright for a couple of seconds first). Small icons are never dimmed.
   1.5: the ticks in NYU's "Email notifications" widget are white on violet (were a
   faint dark tick on dark green).
   1.4: checkboxes are NYU violet with a white tick when checked, with a clear
   border when not (were a muddy dark green).
   1.3: also dims pictures drawn by widgets like Work To Do (any SVG drawing at
   least 120 by 60px, anywhere on the page).
   1.2: the "nothing here" pictures (No Content Available, All Clear For Now) are
   dimmer and less colourful, so they don't glare on the dark page.
   1.1: the NYU logo keeps its normal NYU violet (was shown inverted, light pink).
   Dark Reader leaves pictures alone, so the logo is simply not touched. */

/* How it reaches everything:
   Most of Brightspace (the navigation bar, cards, menus, dropdowns, dialogs, lists)
   is built from web components, each drawing itself inside its own "shadow DOM"
   that ordinary page styles can't reach. Dark Reader walks into every open shadow
   root, recolours the styles inside it (including the shared style sheets the
   components adopt) and watches for new ones as they appear.

   @inject-into page on purpose: in the page itself Dark Reader can ask the browser
   when each web component gets defined, so new menus and cards turn dark the
   moment they draw. From the extension's separate "content" world it could only
   check now and then. (Brightspace's security policy allows this.)

   No @noframes on purpose: course files, quizzes and the text editor open inside
   embedded frames on brightspace.nyu.edu, so the script has to run there too. */

(function () {
  'use strict';

  const log = (...a) => console.info('[Brightspace Dark Mode]', location.pathname.slice(0, 30), ...a);
  const DR = window.DarkReader;
  if (!DR) { log('Dark Reader library did not load'); return; }

  const isTop = window.top === window.self;

  /* ---------------- look ---------------- */

  const THEME = {
    brightness: 100,
    contrast: 100,
    sepia: 0,
    darkSchemeBackgroundColor: '#1c1d21',
    darkSchemeTextColor: '#e6e6e6',
  };

  /* Fixes for Brightspace's components. Most come from Dark Reader's own fixes for
     D2L Brightspace sites (which the library doesn't carry built in); ":host" rules
     are put inside every component's shadow DOM. */
  const CSS = `
:host {
    --d2l-border-color: var(--darkreader-bg--d2l-color-gypsum) !important;
    --d2l-button-icon-background-color-hover: var(--darkreader-bg--d2l-color-gypsum) !important;
    --d2l-color-ferrite: var(--darkreader-neutral-text) !important;
    --d2l-color-sylvite: var(--darkreader-bg--d2l-color-sylvite) !important;
    --d2l-dropdown-background-color: var(--darkreader-neutral-background) !important;
    --d2l-dropdown-border-color: var(--darkreader-border--d2l-color-mica) !important;
    --d2l-input-backgroud-color: var(--darkreader-neutral-background) !important;
    --d2l-input-background-color: var(--darkreader-neutral-background) !important;
    --d2l-list-item-content-text-color: var(--darkreader-neutral-text) !important;
    --d2l-menu-background-color: var(--darkreader-neutral-background) !important;
    --d2l-menu-background-color-hover: var(--darkreader-bg--d2l-color-gypsum) !important;
    --d2l-menu-border-color: var(--darkreader-bg--d2l-color-gypsum) !important;
    --d2l-tabs-background-color: var(--darkreader-neutral-background) !important;
    --d2l-tooltip-background-color: var(--darkreader-neutral-background) !important;
    --d2l-tooltip-border-color: var(--darkreader-bg--d2l-color-gypsum) !important;
}
:host([_floating]) .d2l-floating-buttons-container {
    background-color: var(--darkreader-neutral-background) !important;
    border-top-color: var(--darkreader-border--d2l-color-mica) !important;
    opacity: 0.88 !important;
}
d2l-card,
.d2l-card-link-container,
.d2l-card-footer {
    background: var(--darkreader-neutral-background) !important;
    border-color: var(--darkreader-border--d2l-color-gypsum) !important;
}
d2l-dropdown-content > div,
d2l-menu-item,
.d2l-dialog-outer,
d2l-list-item-generic-layout,
.d2l-navigation-s-menu-item-root {
    background-color: var(--darkreader-neutral-background) !important;
}
d2l-empty-state-simple {
    border-color: var(--darkreader-bg--d2l-color-gypsum) !important;
}
.d2l-button-filter > ul > li > a.vui-button {
    border-color: var(--darkreader-border--d2l-color-mica) !important;
}
.d2l-label-text:has(.d2l-button-subtle-content):hover,
.d2l-label-text:has(.d2l-button-subtle-content):focus,
.d2l-label-text:has(.d2l-button-subtle-content):active {
    background-color: var(--darkreader-bg--d2l-color-gypsum) !important;
}
.d2l-navigation-centerer {
    color: inherit !important;
}
.d2l-tabs-layout {
    border-color: var(--darkreader-border--d2l-color-gypsum) !important;
}
.d2l-input,
.d2l-calendar-date,
.d2l-htmleditor-container {
    background-color: var(--darkreader-neutral-background) !important;
}
.d2l-collapsible-panel {
    border: 1px solid var(--darkreader-border--d2l-color-mica) !important;
    border-radius: 0.4rem !important;
}
.d2l-collapsible-panel-divider {
    border-bottom: 1px solid var(--darkreader-border--d2l-color-mica) !important;
}
.d2l-w2d-flex {
    border-bottom: 2px solid var(--darkreader-border--d2l-color-mica) !important;
}
.d2l-collapsible-panel scrolled,
.d2l-collapsible-panel-header,
.d2l-w2d-collection-fixed {
    background-color: var(--darkreader-neutral-background) !important;
}
.d2l-loading-spinner-bg {
    fill: var(--darkreader-bg--d2l-color-gypsum) !important;
}
.d2l-loading-spinner-bg-stroke {
    stroke: var(--darkreader-border--d2l-color-mica) !important;
}
.d2l-loading-spinner-wrapper svg path,
.d2l-loading-spinner-wrapper svg circle {
    fill: var(--darkreader-neutral-background) !important;
}
.d2l-twopanelselector-side {
    --d2l-color-regolith: var(--darkreader-bg--d2l-color-regolith) !important;
}
.d2l-twopanelselector-side.d2l-twopanelselector-side-sep {
    background: var(--darkreader-bg--d2l-color-mica) !important;
}
.d2l-le-TreeAccordionItem-anchor::before {
    background: var(--darkreader-bg--d2l-color-corundum) !important;
}
::placeholder {
    opacity: 0.5 !important;
}
/* "Nothing here" pictures (No Content Available, All Clear For Now, ...): Brightspace
   draws them as light drawings inside the d2l-…-state-illustrated components, which
   glare on a dark page, so dim them and tone down their colours. */
:host(d2l-empty-state-illustrated) svg,
:host(d2l-state-illustrated) svg,
:host(d2l-error-state-illustrated) svg,
:is(d2l-empty-state-illustrated, d2l-state-illustrated, d2l-error-state-illustrated) [slot="illustration"],
img[src*="illustration" i] {
    filter: brightness(0.6) saturate(0.5) !important;
}
/* Checkboxes: NYU violet with a white tick when checked, a clear grey border when not.
   accent-color covers the browser's own checkboxes; the rest covers Brightspace's
   home-made ones (drawn with a background picture). */
input[type="checkbox"], input[type="radio"] {
    accent-color: #57068c !important;
    color-scheme: dark !important;
}
input[type="checkbox"]:not(:checked):not(:indeterminate) {
    background-color: #26272c !important;
    border-color: #8b9098 !important;
}
input[type="checkbox"]:checked,
input[type="checkbox"]:indeterminate {
    background-color: #57068c !important;
    border-color: #8f5cc7 !important;
}
input[type="checkbox"]:checked {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath fill='white' d='M8.4 16.6c.6.6 1.5.6 2.1 0l8-8c.6-.6.6-1.5 0-2.1-.6-.6-1.5-.6-2.1 0l-6.9 7-1.9-1.9c-.6-.6-1.5-.6-2.1 0-.6.6-.6 1.5 0 2.1l2.9 2.9z'/%3E%3C/svg%3E") !important;
}
input[type="checkbox"]:indeterminate {
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'%3E%3Cpath fill='white' d='M7.5 11h9c.8 0 1.5.7 1.5 1.5s-.7 1.5-1.5 1.5h-9c-.8 0-1.5-.7-1.5-1.5S6.7 11 7.5 11z'/%3E%3C/svg%3E") !important;
}
input[type="checkbox"]:disabled {
    opacity: 0.5 !important;
}
/* NYU's "Are you receiving Email notifications" widget shows each setting as a small
   tick picture on a light green patch (not a real checkbox). Make it match the
   checkboxes: violet patch, white tick (any other status icon also turns white). */
span:has(> img[src*="notifications/icons/check.svg" i]) {
    background-color: #57068c !important;
    border-radius: 0.2rem !important;
}
img[src*="notifications/icons/" i] {
    filter: brightness(0) invert(1) !important;
}
/* Lists in Brightspace's older dialogs (like Add a File: My Computer, My Locker,
   Group Locker, Google Drive). Each row's label and icon end up flipped back to
   their original dark grey (the row is inverted twice), so give them light colours
   directly. Only D2L's own one-colour UI icons (images/tier1) are lightened. */
.d2l-datalist-item-content .d2l-textblock {
    color: #e6e6e6 !important;
}
.d2l-datalist-item-content img[src*="/images/tier1/" i] {
    filter: brightness(0) invert(0.9) !important;
}
/* Photos, course images and video keep their real colours. */
img, video {
    mix-blend-mode: normal !important;
}`;

  const FIX = {
    url: [location.hostname],
    invert: [
      '.d2l-iframe-loading-container',
    ],
    css: CSS,
    ignoreInlineStyle: [],
    ignoreImageAnalysis: [],
    ignoreCSSUrl: [],
    disableStyleSheetsProxy: false,
  };

  /* Let Dark Reader read Brightspace's style sheets, which mostly come from its
     file server (s.brightspace.com) instead of brightspace.nyu.edu. */
  DR.setFetchMethod(url => new Promise((resolve, reject) => {
    GM_xmlhttpRequest({
      method: 'GET', url, responseType: 'blob', timeout: 30000,
      anonymous: !/^https:\/\/brightspace\.nyu\.edu\//.test(url),   // only send your login to NYU's own site
      onload: r => (r.status >= 200 && r.status < 300)
        ? resolve(new Response(r.response, { status: r.status, statusText: r.statusText }))
        : reject(new Error(r.status + ' ' + url)),
      onerror: () => reject(new Error('Network error ' + url)),
      ontimeout: () => reject(new Error('Timeout ' + url)),
    });
  }));

  /* ---------------- other drawings ----------------
     Some widgets (like Work To Do) draw their pictures their own way, not with the
     components above. Every drawing (an SVG picture, inline or as an <img>) is dimmed
     by default, so none can ever show up bright. Then, the moment the browser knows
     each drawing's size but before it puts it on screen, the small ones (icons, the
     NYU logo: under 120 by 60px) are marked to be left alone, so they never show dim
     either. Photos aren't SVG, so they're never touched. The rule lives in its own
     style sheet, added to the page and to every component, and switched off while
     the page is light. */
  const MIN_WIDTH = 120, MIN_HEIGHT = 60;   // wide, flat logos (like "D2L Brightspace") stay as they are
  const DRAWING = 'svg:not(svg svg), img[src*=".svg" i], img[src^="data:image/svg" i]';
  const dimSheet = new CSSStyleSheet();
  dimSheet.replaceSync(`:is(${DRAWING}):not([data-bdm-keep]):not([src*="notifications/icons/" i]) {
    filter: brightness(0.6) saturate(0.5) !important;
}`);
  dimSheet.disabled = true;
  const withDim = list => (list.includes(dimSheet) ? list : [...list, dimSheet]);
  function addDimSheet(root) {
    try { root.adoptedStyleSheets = withDim(Array.from(root.adoptedStyleSheets)); } catch (e) { log('style sheet error', e); }
  }
  // Components (Brightspace's are built with Lit) replace their whole style sheet list
  // after they're created; put this sheet back in whenever that happens.
  for (const proto of [Document.prototype, ShadowRoot.prototype]) {
    const d = Object.getOwnPropertyDescriptor(proto, 'adoptedStyleSheets');
    if (!d || !d.set) continue;
    Object.defineProperty(proto, 'adoptedStyleSheets', {
      ...d, set(list) { d.set.call(this, withDim(Array.from(list))); },
    });
  }

  // Runs after layout, before paint: mark the small drawings to stay as they are.
  // A drawing taken off the page is let go (it is checked again if it comes back).
  const sizer = new ResizeObserver(entries => {
    for (const { target: el, borderBoxSize: [box] } of entries) {
      if (!el.isConnected) { sizer.unobserve(el); sized.delete(el); continue; }
      const small = box.inlineSize < MIN_WIDTH || box.blockSize < MIN_HEIGHT;
      if (small !== el.hasAttribute('data-bdm-keep')) el.toggleAttribute('data-bdm-keep', small);
    }
  });
  /* The size check can be held to the next frame when the page is busy resizing
     things, so an icon that says how big it is (width/height, as Brightspace's icons
     do) is marked straight away, without waiting for it. */
  const declared = (el, prop) => {
    const v = el.style[prop] || el.getAttribute(prop) || '';
    return /^\s*[\d.]+(px)?\s*$/i.test(v) ? parseFloat(v) : NaN;
  };
  const sized = new WeakSet();
  const size = el => {
    if (sized.has(el)) return;
    sized.add(el);
    if (declared(el, 'width') < MIN_WIDTH || declared(el, 'height') < MIN_HEIGHT) el.setAttribute('data-bdm-keep', '');
    sizer.observe(el);
  };
  function findDrawings(node) {
    if (node.nodeType === 1 && node.matches(DRAWING)) size(node);
    if (node.querySelectorAll) node.querySelectorAll(DRAWING).forEach(size);
  }
  const watcher = new MutationObserver(records => {
    for (const r of records) {
      if (r.type === 'attributes') { if (r.target.matches(DRAWING)) size(r.target); }
      else for (const n of r.addedNodes) findDrawings(n);
    }
  });
  function watchRoot(root) {
    addDimSheet(root);
    watcher.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
    findDrawings(root);
  }
  // Every component made from now on.
  const attachShadow = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) {
    const root = attachShadow.call(this, init);
    watchRoot(root);
    return root;
  };
  watchRoot(document);
  // Any component that already exists (normally none this early).
  document.querySelectorAll('*').forEach(el => { if (el.shadowRoot) watchRoot(el.shadowRoot); });

  /* ---------------- when to be dark ---------------- */

  /* Modes (Violentmonkey menu):
       follow – dark only while Chrome is set to dark (default)
       always – always dark
       off    – never dark                                          */
  const MODES = {
    follow: 'Follow Chrome (dark when Chrome is dark)',
    always: 'Always dark',
    off: 'Off',
  };
  const readMode = () => { const m = GM_getValue('mode', 'follow'); return MODES[m] ? m : 'follow'; };
  let mode = readMode();

  const chromeDark = matchMedia('(prefers-color-scheme: dark)');
  let on = false;

  /* Embedded frames can't always see Chrome's real Light/Dark setting (Chrome tells
     them the colour scheme of the page around them), so the top page shares it. */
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
    dimSheet.disabled = !on;
    log(on ? 'dark' : 'light', '(mode: ' + mode + ', Chrome dark: ' + systemDark() + ', frame: ' + !isTop + ')');
  }

  // Switch instantly when Chrome changes between Light and Dark.
  chromeDark.addEventListener('change', () => {
    if (isTop) GM_setValue('chromeDark', chromeDark.matches);
    apply();
  });

  // When the menu choice changes (in any tab or frame), every Brightspace page follows.
  if (typeof GM_addValueChangeListener === 'function') {
    GM_addValueChangeListener('mode', () => { mode = readMode(); apply(); if (isTop) buildMenu(); });
    GM_addValueChangeListener('chromeDark', () => { if (!isTop) apply(); });
  }

  /* ---------------- menu (top page only, so it isn't repeated per frame) ---------------- */

  let menuIds = [];
  function buildMenu() {
    if (typeof GM_unregisterMenuCommand === 'function') menuIds.forEach(id => GM_unregisterMenuCommand(id));
    menuIds = Object.keys(MODES).map(m =>
      GM_registerMenuCommand((m === mode ? '● ' : '○ ') + MODES[m], () => {
        mode = m;
        GM_setValue('mode', m);
        apply();
        buildMenu();
      }));
  }
  if (isTop) buildMenu();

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
