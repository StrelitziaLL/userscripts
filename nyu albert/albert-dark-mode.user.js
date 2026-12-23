// ==UserScript==
// @name         NYU Albert Dark Mode
// @namespace    linze.albert-dark
// @version      1.0
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/nyu%20albert/albert-dark-mode.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/nyu%20albert/albert-dark-mode.user.js
// @description  Dark mode for NYU Albert (the sign-in page, the student portal, the course search, enrollment and other pages it opens, and the new class search it links to). Follows Chrome's Light/Dark setting. Changes colours only.
// @match        https://albert.nyu.edu/*
// @match        https://sis.portal.nyu.edu/*
// @match        https://sis.nyu.edu/*
// @match        https://bulletins.nyu.edu/class-search/*
// @run-at       document-start
// @inject-into  content
// @sandbox      DOM
// @require      https://cdn.jsdelivr.net/npm/darkreader@4.9.135/darkreader.js#sha256=6bc5cb7bc3dd4014902a73898cfad95e07474755d64abbfe9e7bac02c2f59937
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_registerMenuCommand
// @grant        GM_unregisterMenuCommand
// @connect      nyu.edu
// @connect      googleapis.com
// @connect      gstatic.com
// ==/UserScript==

/* 1.0: first version. Written without seeing Albert's signed-in pages, so nothing
   here depends on guessed names of page parts: the colours come from Dark Reader,
   which works them out from the page's own style sheets, and two checks below look
   at the finished page and repair text or icons that came out too hard to see. */

/* How it runs:
   Albert is an Oracle PeopleSoft site. The portal (sis.portal.nyu.edu) shows course
   search and enrollment in embedded frames from sis.nyu.edu, so there is no @noframes:
   the script has to run in every frame.

   @inject-into content and @sandbox DOM on purpose (the first is for Violentmonkey, the
   second for Tampermonkey): both keep the script apart from the page's own code. Albert's
   course search has used an old library (Prototype 1.7, seen in a copy from 2015) that
   replaces built-in functions such as Array.from. Mixed in with it, Dark Reader stopped
   darkening anything the page loaded later.

   It only changes how things look. It never clicks, fills in or sends anything, doesn't
   read or store what the pages say, and never asks Albert for a page, only for style
   sheets and pictures. Printing is not affected: the dark colours are for screens only. */

(function () {
  'use strict';

  const log = (...a) => console.info('[Albert Dark Mode]', location.hostname, ...a);
  const DR = window.DarkReader;
  if (!DR) { log('Dark Reader library did not load'); return; }

  const isTop = window.top === window.self;

  /* ---------------- look ---------------- */

  const BACK = '#1c1d21', TEXT = '#e6e6e6';   // the same greys as the Brightspace script

  const THEME = {
    brightness: 100,
    contrast: 100,
    sepia: 0,
    darkSchemeBackgroundColor: BACK,
    darkSchemeTextColor: TEXT,
  };

  const CSS = `
/* Ticked boxes in NYU violet, like the Brightspace script. */
input[type="checkbox"], input[type="radio"] {
    accent-color: #8f5cc7 !important;
}
/* Photos and video keep their real colours. */
img, video {
    mix-blend-mode: normal !important;
}`;

  const FIX = {
    url: [location.hostname],
    invert: [],
    css: CSS,
    ignoreInlineStyle: [],
    ignoreImageAnalysis: [],
    ignoreCSSUrl: [],
    disableStyleSheetsProxy: false,
  };

  /* Dark Reader sometimes needs to download a style sheet or a background picture to
     read its colours. Addresses under /psp/ and /psc/ are Albert's pages, not files:
     loading one could disturb what you are doing or keep your session alive, so those
     are always refused. */
  const isPage = url => {
    try { return /^\/ps[pc]\//i.test(new URL(url, location.href).pathname); } catch (e) { return true; }
  };
  DR.setFetchMethod(url => {
    if (isPage(url)) return Promise.reject(new Error('Not a file: ' + url));
    if (new URL(url, location.href).origin === location.origin) return fetch(url, { credentials: 'same-origin' });
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'GET', url, responseType: 'blob', timeout: 30000,
        anonymous: true,   // files from other sites never get your login
        onload: r => (r.status >= 200 && r.status < 300)
          ? resolve(new Response(r.response, { status: r.status, statusText: r.statusText }))
          : reject(new Error(r.status + ' ' + url)),
        onerror: () => reject(new Error('Network error ' + url)),
        ontimeout: () => reject(new Error('Timeout ' + url)),
      });
    });
  });

  /* ---------------- checking the result ----------------
     After Dark Reader has done its work, look at the page as it really is:
       - text too close in colour to what is behind it is made lighter (or darker),
         keeping its hue, so a red warning stays red;
       - dark icons and logos on a see-through background are made visible.
     Fixes are only a data-adm-… mark on the element plus a rule in the style sheet
     below, and all of them are taken off again when the page goes light. */

  const MIN_CONTRAST = 4.5;     // text below this is repaired (4.5 is the usual accessibility limit)
  const GOOD_CONTRAST = 5.5;    // ... to at least this
  const MIN_ICON_CONTRAST = 2.5;
  const TEXT_MARK = 'data-adm-text', IMAGE_MARK = 'data-adm-image';

  // rgb(…), rgba(…) and color(srgb …), as the browser reports them; null for anything else.
  function parse(color) {
    const m = /^(rgba?|color)\((srgb )?([^)]+)\)$/.exec(color);
    if (!m || (m[1] === 'color' && !m[2])) return null;
    const n = m[3].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    if (n.length < 3 || n.some(Number.isNaN)) return null;
    const k = m[1] === 'color' ? 255 : 1;
    return [n[0] * k, n[1] * k, n[2] * k, n.length > 3 ? n[3] : 1];
  }
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  function luminance(c) {
    const [r, g, b] = c.map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  // Mix towards white or black, whichever reads better on this background, in small steps.
  function readable(color, back) {
    const goal = contrast([255, 255, 255], back) >= contrast([0, 0, 0], back) ? 255 : 0;
    for (let t = 0.1; t < 1; t += 0.1) {
      const c = color.slice(0, 3).map(v => Math.round(v + (goal - v) * t));
      if (contrast(c, back) >= GOOD_CONTRAST) return c;
    }
    return [goal, goal, goal];
  }
  const hex = c => c.slice(0, 3).map(v => Math.round(v).toString(16).padStart(2, '0')).join('');

  // What is behind an element: its own background over its parents'. null = a picture or
  // gradient, which can't be judged from its colour. `seen` remembers answers for one pass.
  function backdrop(el, seen) {
    if (!el) return parse('rgb(28, 29, 33)');
    if (seen.has(el)) return seen.get(el);
    const style = getComputedStyle(el);
    const own = parse(style.backgroundColor);
    let result;
    if (style.backgroundImage !== 'none' || !own) result = null;
    else if (own[3] >= 1) result = own;
    else {
      const root = el.getRootNode();
      const behind = backdrop(el.parentElement || root.host || null, seen);
      result = behind && over(own, behind);
    }
    seen.set(el, result);
    return result;
  }

  /* Marks and rules live in this style element. The "darkreader" class tells Dark Reader
     to leave it alone, and it is only on the page while the page is dark. */
  const sheet = document.createElement('style');
  sheet.className = 'darkreader adm-fixes';
  sheet.media = 'screen';
  const BASE_RULES = `
[${IMAGE_MARK}="invert"] { filter: invert(1) hue-rotate(180deg) !important; }
[${IMAGE_MARK}="light"] { fill: ${TEXT} !important; }
[${IMAGE_MARK}="plate"] { background-color: ${TEXT} !important; border-radius: 3px !important; }
`;
  const colours = new Set();
  function rule(code) {
    if (colours.has(code)) return;
    colours.add(code);
    const s = `[${TEXT_MARK}="${code}"]`;
    sheet.append(`${s}${s}${s} { color: #${code} !important; }\n`);
  }

  const FIELDS = 'input:not([type="hidden"]):not([type="image"]):not([type="checkbox"]):not([type="radio"]), select, textarea';
  const hasText = el => {
    for (const n of el.childNodes) if (n.nodeType === 3 && n.data.trim()) return true;
    return false;
  };
  function checkText(el, seen) {
    if (el.closest('[disabled], [aria-disabled="true"]')) return;   // meant to look faint
    const color = parse(getComputedStyle(el).color);
    if (!color || color[3] < 0.3) return;                           // meant to be invisible
    const back = backdrop(el, seen);
    if (!back || contrast(over(color, back), back) >= MIN_CONTRAST) return;
    return hex(readable(color, back));
  }

  // Look at a picture's pixels: is it a dark drawing on a see-through background?
  const canvas = document.createElement('canvas');
  const SIZE = canvas.width = canvas.height = 48;
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  const looks = new Map();   // picture address → its average colour, or null to leave it alone
  function look(img) {
    const key = img.currentSrc || img.src;
    if (looks.has(key)) return looks.get(key);
    let result = null;
    try {
      pen.clearRect(0, 0, SIZE, SIZE);
      pen.drawImage(img, 0, 0, SIZE, SIZE);
      const px = pen.getImageData(0, 0, SIZE, SIZE).data;   // throws for pictures from other sites
      let clear = 0, solid = 0, r = 0, g = 0, b = 0, light = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] < 32) { clear++; continue; }
        if (px[i + 3] < 128) continue;
        solid++; r += px[i]; g += px[i + 1]; b += px[i + 2];
        if (luminance([px[i], px[i + 1], px[i + 2]]) > 0.25) light++;
      }
      // Pictures with their own background, or with light parts, can already be seen.
      if (clear > SIZE * SIZE * 0.1 && solid && light < solid * 0.2) result = [r / solid, g / solid, b / solid, 1];
    } catch (e) { /* can't be read: leave it alone */ }
    looks.set(key, result);
    return result;
  }
  function checkImage(img, seen) {
    if (!img.complete || !img.naturalWidth) return;
    const colour = look(img);
    if (!colour) return;
    const back = backdrop(img, seen);
    if (!back || contrast(colour, back) >= MIN_ICON_CONTRAST) return;
    const grey = Math.max(...colour.slice(0, 3)) - Math.min(...colour.slice(0, 3)) < 40;
    return grey ? 'invert' : 'plate';   // a coloured logo keeps its colours, on a light patch
  }

  // Icons drawn in the page itself are black unless they say otherwise; Dark Reader only
  // recolours the ones that do.
  function checkDrawing(svg, seen) {
    const fill = parse(getComputedStyle(svg).fill), back = fill && backdrop(svg, seen);
    if (back && contrast(fill, back) < MIN_ICON_CONTRAST) return 'light';
  }

  /* Work through the changed parts of the page a slice at a time, so a long list of
     courses never holds up the page. */
  let queue = new Set(), timer = 0;
  const SKIP = 'script, style, noscript, template, option, head *, svg *';
  function collect(root) {
    if (root.nodeType !== 1 && root.nodeType !== 9) return;
    if (root.nodeType === 1) queue.add(root);
    for (const el of root.querySelectorAll('*')) queue.add(el);
  }
  function later(delay) { if (!timer) timer = setTimeout(work, delay); }
  function work() {
    timer = 0;
    if (!on) { queue.clear(); return; }
    const slice = [];
    for (const el of queue) {
      queue.delete(el);
      if (el.isConnected && !el.matches(SKIP)) slice.push(el);
      if (slice.length >= 400) break;
    }
    // Take old marks off first, so the colours read are the page's own; then read; then write.
    for (const el of slice) {
      if (el.hasAttribute(TEXT_MARK)) el.removeAttribute(TEXT_MARK);
      if (el.hasAttribute(IMAGE_MARK)) el.removeAttribute(IMAGE_MARK);
    }
    const seen = new Map(), fixes = [];
    for (const el of slice) {
      if (el.localName === 'img') { const f = checkImage(el, seen); if (f) fixes.push([el, IMAGE_MARK, f]); }
      else if (el.localName === 'svg') { const f = checkDrawing(el, seen); if (f) fixes.push([el, IMAGE_MARK, f]); }
      else if (el.matches(FIELDS) || hasText(el)) { const f = checkText(el, seen); if (f) fixes.push([el, TEXT_MARK, f]); }
    }
    for (const [el, mark, value] of fixes) {
      if (mark === TEXT_MARK) rule(value);
      el.setAttribute(mark, value);
    }
    if (queue.size) later(16);
  }

  const watcher = new MutationObserver(records => {
    for (const r of records) {
      if (r.type === 'childList') {
        r.addedNodes.forEach(collect);
        if (r.addedNodes.length && r.target.nodeType === 1) queue.add(r.target);
      } else collect(r.target);   // a new class or colour can change everything inside
    }
    if (queue.size) later(300);
  });
  const onLoad = e => {
    const el = e.target;
    if (!on) return;
    if (el === document || el === window || el.localName === 'link') collect(document);   // new style sheet
    else if (el.localName === 'img') queue.add(el);
    if (queue.size) later(300);
  };
  function startChecks() {
    sheet.textContent = BASE_RULES;
    colours.clear();
    document.head.append(sheet);
    watcher.observe(document, {
      childList: true, subtree: true, attributes: true,
      attributeFilter: ['class', 'style', 'bgcolor', 'color', 'src', 'disabled'],
    });
    document.addEventListener('load', onLoad, true);   // pictures and style sheets
    window.addEventListener('load', onLoad);
    collect(document);
    later(300);
  }
  function stopChecks() {
    watcher.disconnect();
    document.removeEventListener('load', onLoad, true);
    window.removeEventListener('load', onLoad);
    clearTimeout(timer); timer = 0; queue.clear();
    sheet.remove();
    for (const mark of [TEXT_MARK, IMAGE_MARK]) {
      document.querySelectorAll(`[${mark}]`).forEach(el => el.removeAttribute(mark));
    }
  }

  /* ---------------- when to be dark ---------------- */

  /* Modes (script manager menu):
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
    try {
      if (on) { DR.enable(THEME, FIX); startChecks(); }
      else { stopChecks(); DR.disable(); }
    } catch (e) { log('error', e); }
    log(on ? 'dark' : 'light', '(mode: ' + mode + ', Chrome dark: ' + systemDark() + ', frame: ' + !isTop + ')');
  }

  // Switch instantly when Chrome changes between Light and Dark.
  chromeDark.addEventListener('change', () => {
    if (isTop) GM_setValue('chromeDark', chromeDark.matches);
    apply();
  });

  // When the menu choice changes (in any tab or frame), every Albert page follows.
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
