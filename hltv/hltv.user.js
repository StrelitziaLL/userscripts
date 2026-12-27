// ==UserScript==
// @name         HLTV
// @namespace    linze.userscripts
// @version      1.0
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/hltv/hltv.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/hltv/hltv.user.js
// @description  Everything for hltv.org in one script: removes the ads and betting promos, lays the page out in readable columns, and gives the site a new look. Each part can be switched off in the Violentmonkey menu.
// @match        *://hltv.org/*
// @match        *://*.hltv.org/*
// @run-at       document-start
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        unsafeWindow
// ==/UserScript==

/* 1.0: the two HLTV scripts in one file:
     1. adRemover  hides the ads and sets the column widths
     2. newLook    the new design, which can also be switched in the gear in the top bar */

(function () {
'use strict';

const LOOK_KEY = 'lz-hltv-look';         // shared with the switch in HLTV's own settings menu
// ---------------------------------------------------------------
// The switches in the Violentmonkey menu
// ---------------------------------------------------------------
const off = GM_getValue('off', {});      // { name of a part: true } for the parts that are off
const topFrame = window.top === window.self;
function addSwitch(on, text, flip) {
  if (!topFrame) return;
  GM_registerMenuCommand((on ? '✅ ' : '⬜ ') + text, () => {
    flip();
    setTimeout(() => location.reload(), 100);   // the parts start with the page, so load it again
  });
}
function flipPart(name) {
  const now = GM_getValue('off', {});    // another tab may have changed it since
  if (off[name]) delete now[name]; else now[name] = true;
  GM_setValue('off', now);
}

let lookOff = false;
try { lookOff = localStorage.getItem(LOOK_KEY) === 'off'; } catch (e) { /* storage blocked */ }
addSwitch(!off.ads, 'Remove ads', () => flipPart('ads'));
addSwitch(!lookOff, 'New look', () => localStorage.setItem(LOOK_KEY, lookOff ? 'on' : 'off'));

// ===============================================================
// 1. Ads and column widths
// ===============================================================
/* How it finds ads:
   HLTV renames its ad classes and attributes often (e.g. class "BZ4Bl4KkTN",
   attribute data-zgngwdinlm="TopCenter"), but every ad slot carries a random
   10-letter data attribute whose value is the slot's name ("TopCenter",
   "FirstColumnTop", "NewsBottom", "DESKTOP_STICKY_FOOTER", ...). The script
   looks for that pattern instead of fixed names, so it keeps working when the
   names change. Fixed CSS rules below cover the ad wrappers that have stable
   names. Nothing is blocked from loading, so the site can't break or show an
   "ad blocker detected" wall. */
function adRemover(window) {
  const DEBUG = false;          // true = log each hidden ad slot to the console
  const HIDE_BETTING_MENU = false; // true = also hide the "Betting" menu in the top bar
  const FULL_WIDTH = true;      // false = keep HLTV's fixed 1000px page width
  const MAX_PAGE_WIDTH = 0;     // 0 = no limit; e.g. 1600 = stop stretching at 1600px
  // Column sizes. The columns share the width in this ratio
  // (left : middle : each right column) and grow and shrink together with
  // the window, until the middle column reaches CONTENT_MAX_WIDTH; past that
  // the whole page stops growing and sits centred.
  const LEFT_SHARE = 1.2;
  const CONTENT_SHARE = 3.6;
  const RIGHT_SHARE = 1.1;
  const CONTENT_MAX_WIDTH = 720;  // widest the middle column gets: news text then runs about 90 characters a line
  const ONE_COLUMN_MAX_WIDTH = 1000; // pages with only a middle column (live, media, fantasy, Top 20)
  const PHOTO_MAX_WIDTH = 625;  // widest the front-page news photo and Top 20 banner get

  const HIDDEN = 'lz-hltv-ad-hidden';

  // Grid columns for one of HLTV's layouts, e.g. ['left', 'content', 'right',
  // 'right']. Each column is a share of the width (fr) with HLTV's own sizes
  // as the smallest it gets; the page stops growing once the middle column
  // is CONTENT_MAX_WIDTH wide.
  const GAP = 16; // HLTV's gap between columns
  const SHARES = { left: LEFT_SHARE, content: CONTENT_SHARE, right: RIGHT_SHARE };
  const MIN = { left: 160, content: 0, right: 145 };
  function columns(cols) {
    const unit = CONTENT_MAX_WIDTH / CONTENT_SHARE;
    const max = cols.reduce((sum, c) => sum + SHARES[c] * unit, 0) + GAP * (cols.length - 1);
    return `
      grid-template-columns: ${cols.map((c) => `minmax(${MIN[c]}px, ${SHARES[c]}fr)`).join(' ')} !important;
      max-width: ${Math.round(max)}px !important;
      margin-left: auto !important;
      margin-right: auto !important;`;
  }

  /* ---------- 1. Stylesheet (applies before the page draws) ---------- */

  const css = `
    .${HIDDEN},
    /* ad slot wrappers */
    .centered-placement,
    .centered-placement-bottom-spacing,
    .placement-placeholder,
    .forum-bottom-placement,
    .aditude-placement,
    [id^="aditude-placement"],
    [id^="google_ads_iframe"],
    [id^="div-gpt-ad"],
    iframe[id^="google_ads"],
    iframe[src*="doubleclick.net"],
    iframe[src*="googlesyndication.com"],
    .desktop-bottom-overlay-placeholder,
    .insight-sponsor-slot,
    /* sticky phone-size footer ad (Ogury) */
    #ogy-ad-slot,
    [id^="ogy-root-container"],
    [class*="ogy_ad_slot"],
    .ogy-footer-ad,
    iframe[data-ogy-id],
    /* background skin */
    .bg-enabler,
    .bg-enabler-child,
    .bg-sidebar,
    /* banners linked through HLTV's ad redirect */
    a[href^="/out2/"]:has(img),
    /* betting / odds promos */
    #betting.betting-section,
    .teamodds,
    a[class*="odds"],
    .world-ranking-banner,
    .gen-firstcol-box,
    .matchesTallWidget-reset,
    csmoney-skins-widget,
    /* merch shop and app-store promo box at the top of the footer */
    .footer .footer-content,
    .footer-shop,
    .footer-app,
    /* sponsor banner on the /media page */
    .media-page .media-ad,
    /* "Trusted HLTV Partner" skin-shop banner in the player inventory box */
    a.skins-partner-wrapper {
      display: none !important;
    }

    /* the background skin's picture */
    body { background-image: none !important; cursor: auto !important; }

    /* empty gaps left where an ad used to be */
    .section-spacer + .section-spacer,
    .section-spacer:has(+ .${HIDDEN}),
    .section-spacer:has(+ #betting.betting-section) {
      display: none !important;
    }

    ${FULL_WIDTH ? `
    /* full-width page: HLTV caps the page at 1000px and centres it */
    .bgPadding {
      max-width: ${MAX_PAGE_WIDTH ? MAX_PAGE_WIDTH + 'px' : 'none'} !important;
      width: auto !important;
      ${MAX_PAGE_WIDTH ? 'margin: 0 auto !important;' : 'margin: 0 !important;'}
    }
    .widthControl {
      max-width: none !important;
      padding-left: 16px !important;
      padding-right: 16px !important;
    }

    /* front-page news photo and Top 20 banner: HLTV's pictures are small,
       so stop them growing and centre them. The photo's height comes from a
       percentage padding on its link, which follows .hero-con's width. */
    .index .hero-con,
    .index .top20-cta-index {
      max-width: ${PHOTO_MAX_WIDTH}px !important;
      margin-left: auto !important;
      margin-right: auto !important;
    }

    /* event page banner: its picture is 1276px wide, so the banner stops
       there and sits centred; its height follows its own width */
    .event-hub > .event-hub-top {
      max-width: 1276px !important;
      margin-left: auto !important;
      margin-right: auto !important;
      padding-top: 0 !important;
      padding-bottom: 0 !important;
      height: auto !important;
      aspect-ratio: 100 / 21.45;
    }

    /* column widths (975px and up, where HLTV shows its side columns): the
       columns share the width in a fixed ratio, so they all grow and shrink
       with the window, never below HLTV's own sizes. Once the middle column
       reaches CONTENT_MAX_WIDTH the page stops growing and sits centred.
       Narrower windows keep HLTV's own one- and two-column layouts. */
    @media (min-width: 975px) {
      .cols1111 .colCon,
      .colsCustom1111 .colCon {${columns(['left', 'content', 'right', 'right'])}
      }
      .cols1101 .colCon,
      .colsCustom1101 .colCon {${columns(['left', 'content', 'right'])}
      }
      .cols0101 .colCon {${columns(['content', 'right'])}
      }
    }
    .cols0100 .colCon {
      grid-template-columns: minmax(0, 1fr) !important;
      max-width: ${ONE_COLUMN_MAX_WIDTH}px !important;
      margin-left: auto !important;
      margin-right: auto !important;
    }

    /* Top 20 page: four award cards a row once there is room, so their
       243px pictures aren't stretched */
    .index-top-20-overview {
      grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)) !important;
    }

    /* live match: the map picture behind the scoreboard is 594px wide */
    .match-page .scorebot {
      max-width: 740px !important;
      margin-left: auto !important;
      margin-right: auto !important;
    }` : ''}

    ${HIDE_BETTING_MENU ? `
    #navBarContainerFull .nav-link[href^="/betting"],
    #navBarContainerFull .nav-link[href^="/betting"] + *,
    #navBarSmartphone a[href^="/betting"] { display: none !important; }` : ''}
  `;

  function addStyle() {
    if (document.getElementById('lz-hltv-noads')) return;
    const style = document.createElement('style');
    style.id = 'lz-hltv-noads';
    style.textContent = css;
    (document.head || document.documentElement).appendChild(style);
  }
  addStyle();

  /* ---------- 2. Find ad slots by their random attribute ---------- */

  // A random 10-letter data attribute, e.g. data-zgngwdinlm
  const RANDOM_ATTR = /^data-[a-z]{10}$/;
  // Its value: a slot name like TopCenter, IN_ARTICLE_AD_REPEATING or background
  const SLOT_NAME = /^(?:[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*|[A-Z][A-Z0-9_]+|background)$/;
  // Containers that hold real site content and must never be hidden
  const LAYOUT = /\b(?:colCon|leftCol|rightCol|right2Col|contentCol|widthControl|bgPadding|match-page|index|logoCon|mainContent|results|matches-list|newsitem|forum)\b/;

  function isSlot(el) {
    if (!el.attributes || el === document.body || el === document.documentElement) return false;
    for (const a of el.attributes) {
      if (RANDOM_ATTR.test(a.name) && SLOT_NAME.test(a.value)) {
        // Safety net: never hide anything that holds a form or the scorebot
        return !el.querySelector('form, input, textarea, #scoreboardElement');
      }
    }
    return false;
  }

  function hide(el) {
    if (el.classList.contains(HIDDEN)) return;
    el.classList.add(HIDDEN);
    if (DEBUG) console.log('[HLTV ads] hid', el);
    // If the slot's wrapper held nothing else, hide the wrapper too, so no
    // empty box or margin is left behind.
    let parent = el.parentElement;
    while (parent && parent !== document.body) {
      const cls = typeof parent.className === 'string' ? parent.className : '';
      if (LAYOUT.test(cls) || parent.tagName === 'ASIDE' || parent.id) break;
      const visibleKids = [...parent.children].filter(
        (c) => !c.classList.contains(HIDDEN) && getComputedStyle(c).display !== 'none'
      );
      if (visibleKids.length || parent.textContent.trim() !== '') break;
      parent.classList.add(HIDDEN);
      parent = parent.parentElement;
    }
  }

  // Ad frames from ad networks that don't use HLTV's slots (sticky footers,
  // pop-in video). Their outer box is hidden, as far up as it holds no text.
  const AD_FRAME = /google_ads|doubleclick|googlesyndication|amazon-adsystem|adnxs|criteo|pubmatic|rubiconproject|taboola|outbrain|teads|(?:^|[-_])ogy[-_]|(?:^|[-_])ads?(?:slot|unit|frame)?(?:[-_]|$)/i;

  function isAdFrame(f) {
    return AD_FRAME.test(f.id || '') || AD_FRAME.test(f.name || '') ||
      AD_FRAME.test(f.getAttribute('src') || '');
  }

  const MEDIA = 'img, video, iframe, canvas';

  function hideFrame(f) {
    let box = f;
    for (;;) {
      const parent = box.parentElement;
      if (!parent || parent === document.body || parent.textContent.trim() !== '') break;
      if (LAYOUT.test(typeof parent.className === 'string' ? parent.className : '')) break;
      // Stop if the wrapper also holds some other picture or player
      const other = [...parent.children].some(
        (c) => c !== box && (c.matches(MEDIA) || c.querySelector(MEDIA))
      );
      if (other) break;
      box = parent;
    }
    hide(box);
  }

  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (isSlot(root)) hide(root);
    for (const el of root.querySelectorAll('div, section, aside, a, span, ins')) {
      if (isSlot(el)) hide(el);
    }
    const frames = root.tagName === 'IFRAME' ? [root] : root.querySelectorAll('iframe');
    for (const f of frames) {
      if (!f.classList.contains(HIDDEN) && isAdFrame(f)) hideFrame(f);
    }
  }

  /* ---------- 3. Background skin (clickable page background) ---------- */

  const BG_PROPS = ['background', 'background-image', 'background-color',
    'background-repeat', 'background-position', 'background-attachment', 'background-size'];

  function cleanBody() {
    const body = document.body;
    if (!body) return;
    // The skin's click-through link
    if (body.hasAttribute('data-href')) body.removeAttribute('data-href');
    // The skin's picture is set inline with !important, which a stylesheet
    // can't override, so take it out of the inline style.
    const inline = body.getAttribute('style') || '';
    if (/url\(/i.test(inline)) {
      for (const p of BG_PROPS) body.style.removeProperty(p);
    }
  }

  /* ---------- 4. Pop-ups to ad redirects ---------- */

  // The background skin and some banners open the sponsor through HLTV's
  // /out2/ redirect in a new window. Only those are stopped; every other
  // window.open (stream pop-outs, sharing) works as before.

  const realOpen = window.open;
  window.open = function (url, ...rest) {
    if (typeof url === 'string' && /\/out2\//.test(url)) {
      if (DEBUG) console.log('[HLTV ads] blocked pop-up', url);
      return null;
    }
    return realOpen.call(this, url, ...rest);
  };

  /* ---------- 5. Watch for ads added later ---------- */

  let pending = new Set();
  let scheduled = false;
  function flush() {
    scheduled = false;
    const nodes = pending;
    pending = new Set();
    for (const n of nodes) {
      if (n.isConnected) scan(n);
    }
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const n of m.addedNodes) if (n.nodeType === 1) pending.add(n);
    }
    if (pending.size && !scheduled) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  });

  function start() {
    // Cloudflare's "Just a moment..." check page: leave it alone. (Cloudflare
    // also sets _cf_chl_opt on normal pages, so check for HLTV's own layout.)
    if (window._cf_chl_opt && !document.querySelector('.bgPadding')) return;
    addStyle();
    cleanBody();
    scan(document.body);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    // The skin can be put back on <body> after load
    new MutationObserver(cleanBody).observe(document.body, {
      attributes: true,
      attributeFilter: ['style', 'data-href'],
    });
  }

  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
}

// ===============================================================
// 2. New look
// ===============================================================
/* How it works:
   - HLTV draws every page from one set of colour variables. Section 1 swaps
     those for new ones, for both the night and the day theme, so pages this
     script has no special rules for still match.
   - Section 2 restyles the parts all pages share, then the front page, the
     news articles and the match, ranking and forum pages.
   - Section 3 rearranges the front page. It only moves HLTV's own boxes, so
     live scores, the star filter and read marks keep working.
   - To switch it off: the gear in the top bar, "New look", Off.
   - Phone-size windows (under 975px) keep HLTV's own layout, in the new
     colours. */
function newLook(window) {
  const PAGE_WIDTH = 1800;  // widest the page gets
  const PHOTO_WIDTH = 625;  // widest the front-page photo gets (the file is 500px wide)

  const off = lookOff;

  /* ---------- 1. Colours ---------- */

  const NIGHT = {
    'background-color': '#10151c',
    'text-color': '#c3ccd6',
    'contrast-text-color': '#eef2f6',
    'night-text': '#e3e8ee',
    'darkText': '#e3e8ee',
    'newsread-color': '#7f8b99',
    'text-color-faded': 'rgba(195,204,214,.68)',
    'text-faded': 'rgba(195,204,214,.68)',
    'nav-dropdown-color-faded': '#c3ccd6',
    'link-color-hover': '#ffffff',
    'news-time-color': 'rgba(195,204,214,.68)',
    'week-text-on-background-color': 'rgba(195,204,214,.6)',
    'boxed-faded-color': 'rgba(195,204,214,.78)',
    'header-text': '#eef2f6',
    'box-headline-color': '#212b37',
    'boxed-background-color': '#19212b',
    'boxed-hover-background-color': '#212b37',
    'boxed-background-hover-color': '#212b37',
    'boxed-background-hover-color-darker': '#1d2631',
    'boxed-border-color': '#2b3643',
    'expanded-boxed-background-solid': '#1d2631',
    'col-box-con-border-color': '#26303c',
    'col-box-con-background-color-faded': '#19212b',
    'col-box-con-background-color-bright': '#19212b',
    'header-background-color': '#1f2833',
    'popup-header-color': '#1f2833',
    'row-background': '#1f2833',
    'table-header': '#1f2833',
    'table-head': '#1f2833',
    'table-row': '#1d2631',
    'table-color-even': '#19212b',
    'sub-level-background-color': '#26303c',
    'sidebar-submenu-color': '#1f2833',
    'tooltip-background': '#212b37',
    'text-area-background': '#19212b',
    'hover': '#26313e',
    'scrollbar-color': '#33404f',
    'news-match-stats-row-odd-color': '#19212b',
    'news-match-stats-row-even-color': '#1f2833',
    'news-components-header-color': '#1f2833',
    'news-match-result-row-odd-color': '#19212b',
    'news-match-result-row-even-color': '#1f2833',
    'sticky-thread-color': '#22364c',
    'feedback-bg-color': '#10151c',
    'feedback-bg-color-hover': '#19212b',
    'a-color': '#8dbdf0',
    'a-color-hover': '#b7d6f7',
    'highlight-text': '#8dbdf0',
    'hltv-color': '#2f6fae',
    'forum-target-color': '#4e97dd',
    'map-played-color': '#8dbdf0',
    'deselect-box-color': '#8dbdf0',
    'deselect-box-hover-color': '#b7d6f7',
    'results-box-active': '#1f2833',
    'button-background-color': '#2a5c8e',
    'button-background-color-hover': '#3570aa',
    'button-text-color': '#ffffff',
    'button-color': '#ffffff',
    'button-color-hover': '#ffffff',
    'button-neutral-color': '#26313e',
    'button-neutral-text-color': '#c3ccd6',
    'button-neutral-hover-color': '#303d4c',
    'button-neutral-hover-text-color': '#ffffff',
    'filterButtonSelected': '#2a5c8e',
    'filterButtonSelectedText': '#ffffff',
    'filterButtonNotSelected': '#19212b',
    'sub-navigation-background': '#19212b',
    'sub-navigation-hover': '#212b37',
    'sub-navigation-background-active': '#2a5c8e',
    'sub-navigation-background-active-hover': '#3570aa',
    'sub-navigation-border': '#2b3643',
    'slider-background': '#26313e',
    'login-outlined-background': '#19212b',
    'login-outlined-background-hover': '#212b37',
    'result-won-color': '#4cc985',
    'result-lost-color': '#f3707a',
    'live-plus-points': '#4cc985',
    'live-indicator-on-background': '#d03a45',
    'warning-color': '#d9535d',
    'events-major-text-color': '#f3b553',
    'vrs-color': '#d98a1f',
  };

  const DAY = {
    'background-color': '#eceff3',
    'text-color': '#2a333d',
    'newsread-color': '#6d7884',
    'text-color-faded': 'rgba(42,51,61,.74)',
    'text-faded': 'rgba(42,51,61,.74)',
    'news-time-color': 'rgba(42,51,61,.74)',
    'boxed-border-color': '#d9dfe6',
    'col-box-con-border-color': '#e4e8ed',
    'col-box-con-background-color-faded': '#ffffff',
    'col-box-con-background-color-bright': '#ffffff',
    'boxed-hover-background-color': '#f1f5f9',
    'hover': '#eaf0f6',
    'a-color': '#1f629f',
    'a-color-hover': '#123f69',
    'hltv-color': '#1f629f',
    'highlight-text': '#1f629f',
    'header-text': '#16202b',
    'button-background-color': '#1f629f',
    'button-background-color-hover': '#174d7e',
    'result-won-color': '#187f47',
    'result-lost-color': '#c4303c',
    'live-indicator-on-background': '#c22b37',
  };

  // Names only this script uses: strong text, second accent (the T-side
  // yellow, for "now" and "new"), raised surface
  const OWN_NIGHT = 'color-scheme:dark;--lz-strong:#eef2f6;--lz-gold:#f3b553;--lz-raise:#212b37;--lz-bar:#0c1016;';
  const OWN_DAY = '--lz-strong:#16202b;--lz-gold:#9a5b00;--lz-raise:#f1f5f9;--lz-bar:#ffffff;';

  // HLTV pairs each colour with a "-rgb" copy for see-through versions
  function vars(table) {
    return Object.entries(table).map(([name, value]) => {
      const hex = /^#(..)(..)(..)$/.exec(value);
      const rgb = hex
        ? hex.slice(1).map((x) => parseInt(x, 16)).join(',')
        : value.replace(/^rgba?\(([^,]+,[^,]+,[^,)]+).*$/, '$1');
      return `--${name}:${value};--${name}-rgb:${rgb};`;
    }).join('');
  }

  const SHARED = `
    --col-box-con-shadow: none;
    --popup-shadow: 0 12px 32px rgba(0,0,0,.35);
    --logo-dropshadow: none;
    --lz-text: "Barlow", "Open Sans", "Segoe UI", sans-serif;
    --lz-head: "Barlow Semi Condensed", "Barlow", "Open Sans", sans-serif;
    --lz-r: 8px;`;

  /* ---------- 2. Styles ---------- */

  // R is put in front of every rule so it wins over HLTV's own rules and
  // over the layout rules of the ad remover above.
  const R = 'html:root:root';
  const FRONT = `${R} body.cols1111`;

  const css = `
  ${R} { ${vars(DAY)} ${OWN_DAY} ${SHARED} }
  ${R}.night-theme { ${vars(NIGHT)} ${OWN_NIGHT} }

  /* ----- every page: type, page width, boxes ----- */
  ${R} body { font-family: var(--lz-text); background-color: var(--background-color) !important; }
  ${R} body :is(input, button, select, textarea) { font-family: inherit; }
  ${R} :focus-visible { outline: 2px solid var(--a-color); outline-offset: 2px; }
  ${R} .bgPadding { background: var(--background-color); overflow-x: clip; }
  ${R} .standard-box, ${R} .col-box-con { border-radius: var(--lz-r); }
  ${R} .flag { border-radius: 2px; }

  @media (min-width: 975px) {
    ${R} .bgPadding { max-width: none !important; margin: 0 !important; padding-top: 24px; }
    ${R} .bgPadding > .widthControl {
      max-width: ${PAGE_WIDTH}px !important; margin: 0 auto !important;
      padding-left: 24px !important; padding-right: 24px !important; box-sizing: border-box;
    }
    /* the logo moves into the top bar */
    ${R} .logoCon { display: none !important; }

    /* ----- top bar ----- */
    ${R} body { padding-top: 56px; }
    ${R} .navbar { height: 56px; background: var(--lz-bar); box-shadow: 0 1px 0 var(--boxed-border-color); font-size: 15px; font-weight: 500; }
    ${R} .navbar.hide-navcon { max-height: 56px; }
    ${R} .navbar .navcon { max-width: ${PAGE_WIDTH}px; height: 56px; padding: 0 24px; box-sizing: border-box; background: none; align-items: center; }
    ${R} .navbar .nav-content { height: 56px; flex: 1 1 auto; }
    ${R} .navbar .nav-logo { display: block !important; margin-right: 12px; }
    ${R} .navbar .nav-logo .small-logo { display: block; width: 36px !important; height: 36px; border-radius: 6px; overflow: hidden; }
    ${R} .navbar .nav-logo .small-logo-img { width: 36px; height: 36px; }
    ${R} .navbar .nav-item, ${R} .navbar .nav-extras { height: 56px; }
    ${R} .navbar .nav-content > .nav-item:hover, ${R} .navbar .nav-extras:hover { background: none; }
    ${R} .navbar .nav-link, ${R} .navbar .dot-menu { height: 56px; color: var(--text-color); }
    ${R} .navbar .nav-content > .nav-item:hover > .nav-link { color: var(--lz-strong); }
    ${R} .navbar .nav-link[aria-current] { color: var(--lz-strong); background: linear-gradient(var(--a-color), var(--a-color)) bottom / 100% 3px no-repeat; }
    ${R} .navbar .dropdown-menu { top: 52px; border-radius: var(--lz-r); padding: 6px; background: var(--tooltip-background); box-shadow: var(--popup-shadow); }
    ${R} .navbar .dropdown-menu li { border: 0; }
    ${R} .navbar .dropdown-link { font-size: 14px; height: 36px; border-radius: 5px; color: var(--text-color); }
    ${R} .navbar .dropdown-link:hover { color: var(--lz-strong); }
    ${R} .navbar .dropdown-link:hover::before, ${R} .navbar .dropdown-arrow, ${R} .navbar .dropdown-arrow2 { display: none !important; }

    ${R} .navbar .navsignin { white-space: nowrap; }
    /* the Brain and Duel buttons sit in the bar instead of floating over it */
    ${R} .navbar .nav-pinned { display: none; }
    ${R} .navbar .nav-brain-inline { display: inline-flex; margin: 0 4px 0 0; }
    ${R} .navbar .nav-duel-inline { display: block; margin: 0 4px 0 0; }

    /* ----- column widths ----- */
    ${R} body:is(.cols1101, .colsCustom1101) .colCon {
      grid-template-columns: 240px minmax(0, 860px) 300px !important;
      grid-gap: 0 32px !important; justify-content: center; max-width: none !important;
    }
    ${R} body.cols0101 .colCon {
      grid-template-columns: minmax(0, 1160px) 300px !important;
      grid-gap: 0 32px !important; justify-content: center; max-width: none !important;
    }
  }
  @media (min-width: 975px) and (max-width: 1299px) {
    ${R} body:is(.cols1101, .colsCustom1101) .colCon { grid-template-columns: 180px minmax(0, 1fr) 220px !important; grid-gap: 0 20px !important; }
    ${R} body.cols0101 .colCon { grid-template-columns: minmax(0, 1fr) 220px !important; grid-gap: 0 20px !important; }
  }

  /* ----- side panels ----- */
  @media (min-width: 975px) {
    ${R} :is(.leftCol, .right2Col) > aside { margin-bottom: 28px; }
    ${R} :is(.leftCol, .right2Col) > .section-spacer { display: none; }
    ${R} :is(.leftCol, .right2Col) aside h1 {
      font: 600 18px/24px var(--lz-head); color: var(--lz-strong); text-transform: none;
      padding: 0; margin: 0 0 10px; opacity: 1; background: none;
    }
    ${R} :is(.leftCol, .right2Col) aside h1 a { font: inherit; color: inherit; }
    ${R} :is(.leftCol, .right2Col) aside h1 a:hover { color: var(--a-color) !important; }
    ${R} :is(.leftCol, .right2Col) .col-box-con { overflow: hidden; }
    ${R} :is(.leftCol, .right2Col) aside > .button, ${R} :is(.leftCol, .right2Col) .col-box-con > .button {
      height: auto; background: none; border: 0; box-shadow: none; text-align: left; font-size: 14px;
      line-height: 20px; padding: 10px 14px; color: var(--a-color); font-weight: 500; text-align: left !important;
    }
    ${R} :is(.leftCol, .right2Col) .button:hover { color: var(--a-color-hover) !important; text-decoration: underline; }
    ${R} .leftCol aside > .button .normal-weight { color: var(--text-faded); font-size: 13px; }

    /* ranking */
    ${R} .leftCol .rank { display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 14px; box-sizing: border-box; font-size: 16px; font-weight: 500; }
    ${R} .leftCol .rank .rankNum { margin: 0; width: 20px; font: 600 16px/1 var(--lz-head); color: var(--text-faded); }
    ${R} .leftCol .rank .teamImg { width: 24px; height: 24px; margin: 0; object-fit: contain; }
    ${R} .leftCol .rank a.text-ellipsis { color: var(--lz-strong); flex: 0 1 auto; max-width: none; }
    ${R} .leftCol .rank .lz-points { margin-left: auto; font: 500 14px/1 var(--lz-head); color: var(--text-faded); font-variant-numeric: tabular-nums; }

    /* events */
    ${R} .leftCol .event { height: auto; padding: 10px 14px; display: grid; grid-template-columns: 32px minmax(0, 1fr); column-gap: 12px; align-items: center; }
    ${R} .leftCol .event .eventlogo { position: static; width: 32px; height: 32px; margin: 0; padding: 0; object-fit: contain; grid-row: 1 / 3; grid-column: 1; }
    ${R} .leftCol .event :is(.upcomingeventname, .ongoing-event-name, .eventcountdown) { position: static; grid-column: 2; margin: 0; padding: 0; width: auto; height: auto; }
    ${R} .leftCol .event .upcomingeventname { font-size: 15px; line-height: 20px; font-weight: 600; color: var(--lz-strong); }
    ${R} .leftCol .event .eventcountdown { font-size: 13px; line-height: 18px; color: var(--text-faded); }

    /* pro league (FPL) ranking */
    ${R} .leftCol .fpl-player { height: 46px; padding: 0 14px; font-size: 15px; gap: 10px; }
    ${R} .leftCol .fpl-rank { margin: 0; width: 20px; font: 600 16px/1 var(--lz-head); color: var(--text-faded); }

    /* player of the week */
    ${R} .playerOfTheWeekContainer { border-radius: var(--lz-r); overflow: hidden; background: var(--boxed-background-color); }
    ${R} .playerOfTheWeekContainer .playerOfTheWeekPlayerName { font: 700 24px/28px var(--lz-head); color: var(--lz-strong); max-width: 60%; }
    ${R} .playerOfTheWeekContainer .playerOfTheWeekData { font: 700 34px/36px var(--lz-head); color: var(--lz-strong); bottom: 30px; }
    ${R} .playerOfTheWeekContainer h1.playerOfTheWeekTitle { font: 500 14px/18px var(--lz-text); color: var(--text-faded); margin: 0; }

    ${R} .playerOfTheWeekContainer .playerOfTheWeekBodyshotContainer::before,
    ${R} .playerOfTheWeekContainer .playerOfTheWeekBodyshotContainer::after { display: none; }
    ${R} .playerOfTheWeekContainer .playerOfTheWeekCategory { font-size: 13px; top: 38px; color: var(--text-faded); }
    ${R} .playerOfTheWeekContainer { text-shadow: none; }

    /* forum activity */
    ${R} .recent-activity { display: flex; justify-content: space-between; align-items: flex-start; }
    ${R} .activitylist .activity { height: auto; min-height: 36px; padding: 7px 14px 7px 12px; gap: 12px; font-size: 13px; line-height: 20px; box-sizing: border-box; justify-content: space-between; box-shadow: none; border-left: 0; }
    /* a dot for the kind of thread: news, match, Counter-Strike, HLTV */
    ${R} .activitylist .activity::before { content: ""; flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--text-faded); }
    ${R} .activitylist .newsCat::before { background: var(--result-won-color); }
    ${R} .activitylist .matchCat::before { background: var(--result-lost-color); }
    ${R} .activitylist .csCat::before { background: var(--lz-gold); }
    ${R} .activitylist .hltvCat::before { background: var(--a-color); }
    ${R} .activitylist .activity .topic { font-size: 14px; color: var(--text-color); flex: 1 1 auto; }
    ${R} .activitylist .activity:hover .topic { color: var(--lz-strong); }

    /* minigames and transfers */
    ${R} .sidebar-minigames-wrapper > a { padding: 9px 14px; font-size: 14px; }
    ${R} .transfer-sidebar .transfer-row { padding: 6px 8px; }
  }

  /* ----- news lists (front page, archive) ----- */
  ${R} .newsline.article { font-family: var(--lz-text); }
  ${R} .newsline.article:not(.featured) {
    display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 8px; row-gap: 3px;
    height: auto; padding: 11px 16px; align-items: center;
  }
  ${R} .newsline.article:not(.featured) .newstext {
    grid-column: 1 / 3; grid-row: 1; width: auto; margin: 0; padding: 0; float: none;
    font-size: 17px; line-height: 23px; font-weight: 600; color: var(--lz-strong); text-wrap: pretty;
  }
  ${R} .newsline.article:not(.featured) .newsflag { grid-column: 1; grid-row: 2; margin: 0; float: none; position: static; }
  ${R} .newsline.article:not(.featured) .newstc {
    grid-column: 2; grid-row: 2; display: flex; gap: 12px; width: auto; margin: 0; padding: 0; float: none; text-align: left;
    font-size: 13px; line-height: 18px; color: var(--text-faded);
  }
  ${R} .newsline.article .newstc > * { width: auto; font-size: inherit; line-height: inherit; color: inherit; opacity: 1; }
  ${R} .newsline.article:hover :is(.newstext, .featured-newstext) { color: var(--a-color); }
  ${R} .newsline.article:is(.newsread, :visited) .newstext { color: var(--newsread-color); }

  /* ----- front page ----- */
  @media (min-width: 975px) {
    ${FRONT} .colCon {
      grid-template-columns: minmax(0, 1fr) 280px !important;
      grid-template-areas: "strip strip" "main left" "main right" !important;
      grid-template-rows: auto auto 1fr !important;
      grid-gap: 0 28px !important; max-width: none !important;
    }
    ${FRONT} .contentCol { grid-area: main; container: lz-main / inline-size; }
    ${FRONT} .leftCol { grid-area: left; }
    ${FRONT} .right2Col { grid-area: right; }
    ${FRONT} .colCon > .rightCol { grid-area: strip; min-width: 0; margin-bottom: 28px; }

    /* match strip */
    ${FRONT} .rightCol > :is(aside, div):empty { display: none; }
    ${FRONT} .lz-striphead { display: flex; align-items: center; gap: 24px; height: 36px; margin-bottom: 10px; }
    ${FRONT} .lz-striphead h1 {
      display: flex; align-items: center; gap: 8px; margin: 0; padding: 0; background: none; cursor: pointer; opacity: 1;
      font: 600 20px/36px var(--lz-head); color: var(--text-faded); width: auto; height: 36px; box-sizing: border-box;
    }
    ${FRONT} .lz-striphead h1 a { font: inherit; color: inherit !important; }
    ${FRONT} .lz-striphead h1 i { float: none; margin: 0; font-size: 15px; color: var(--lz-gold) !important; }
    ${FRONT} .lz-striphead h1.lz-on { color: var(--lz-strong); background: linear-gradient(var(--a-color), var(--a-color)) bottom / 100% 2px no-repeat; }
    ${FRONT} .lz-striphead h1:not(.lz-on) i { display: none !important; }
    ${FRONT} .lz-striphead h1:not(.lz-on):hover { color: var(--text-color); }
    ${FRONT} .lz-all { margin-left: auto; font-size: 14px; font-weight: 500; color: var(--a-color); }
    ${FRONT} .lz-arrows { display: flex; gap: 6px; }
    ${FRONT} .lz-arrows button {
      width: 34px; height: 34px; border-radius: 6px; border: 1px solid var(--boxed-border-color);
      background: var(--boxed-background-color); color: var(--text-color); font-size: 14px; cursor: pointer; padding: 0;
    }
    ${FRONT} .lz-arrows button:hover:not(:disabled) { background: var(--lz-raise); color: var(--lz-strong); }
    ${FRONT} .lz-arrows button:disabled { opacity: .35; cursor: default; }
    ${FRONT} .lz-row { display: flex; gap: 8px; overflow-x: auto; scrollbar-width: none; background: none; border: 0; box-shadow: none; }
    ${FRONT} .lz-row::-webkit-scrollbar { display: none; }
    ${FRONT} .lz-row[hidden] { display: none; }
    ${FRONT} .lz-row > .section-spacer { display: none; }
    ${FRONT} .lz-row > :is(.hotmatch-box, .result-box:not(.hidden)) {
      flex: 0 0 216px; display: block; box-sizing: border-box; padding: 9px 12px 10px; margin: 0; min-width: 0;
      background: var(--boxed-background-color); border-radius: var(--lz-r); overflow: hidden;
    }
    ${FRONT} .lz-row > .hotmatch-box:has(> .match:is(.hidden, [style*="display: none"])) { display: none; }
    ${FRONT} .lz-none { margin: 0; padding: 26px 0; font-size: 15px; line-height: 23px; color: var(--text-faded); }
    ${FRONT} .lz-none[hidden] { display: none; }
    ${FRONT} .lz-row > :is(.hotmatch-box, .result-box):hover { background: var(--lz-raise); }
    ${FRONT} .lz-row > .hotmatch-box::before { content: attr(title); }
    ${FRONT} .lz-row > .hotmatch-box::before, ${FRONT} .lz-row .eventname {
      display: block; font-size: 12px; line-height: 16px; height: 16px; margin: 0 0 5px; padding: 0; color: var(--text-faded);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 400; background: none; border: 0;
    }
    ${FRONT} .lz-row .teambox { padding: 0; border: 0 !important; font-size: 14px; gap: 10px; }
    ${FRONT} .lz-row .teamrow { font-size: 15px; line-height: 23px; height: 23px; font-weight: 600; color: var(--lz-strong); }
    ${FRONT} .lz-row .teamrow .flag { margin-right: 4px; }
    ${FRONT} .lz-row .teamrow.teamLost { color: var(--text-faded); opacity: 1; font-weight: 500; }
    ${FRONT} .lz-row .placeholderrow { height: 46px; font-size: 14px; line-height: 19px; color: var(--text-color); white-space: normal; }
    ${FRONT} .lz-row .middleExtra { font: 600 17px/1 var(--lz-head); color: var(--lz-gold); font-variant-numeric: tabular-nums; }
    ${FRONT} .lz-row .twoRowExtraRow { font: 600 17px/23px var(--lz-head); height: 23px; }

    /* stories next to headlines */
    ${FRONT} .index { display: flex; flex-direction: column; gap: 28px; }
    ${FRONT} .index > * { order: 9; }
    ${FRONT} .index > .lz-lead { order: 1; }
    ${FRONT} .index > .lz-wire { order: 2; }
    ${FRONT} .index > .lz-stories { order: 3; }
    ${FRONT} .lz-lead { display: flex; flex-direction: column; gap: 16px; min-width: 0; }
    ${FRONT} .index :is(.hero-con, .top20-cta-index) { max-width: ${PHOTO_WIDTH}px !important; margin: 0 !important; width: 100%; border-radius: var(--lz-r); overflow: hidden; }
    ${FRONT} .index .hero-con { order: -1; }
    ${FRONT} .big-image-news { margin: 0; }

    ${FRONT} .lz-wire { min-width: 0; }
    ${FRONT} .lz-wire .newsheader, ${FRONT} .lz-wire .newsgrouping-header, ${FRONT} .lz-title {
      font: 600 20px/26px var(--lz-head); color: var(--lz-strong); text-transform: none; padding: 0; margin: 0 0 10px;
      background: none; opacity: 1; display: block; border: 0;
    }
    ${FRONT} .lz-wire .newsgrouping-header { color: var(--lz-gold); }
    ${FRONT} .lz-wire :is(.standard-box, .newsgrouping) { margin: 0 0 24px; }
    ${FRONT} .lz-wire .newsgrouping .standard-box { margin: 0; }
    ${FRONT} .lz-wire .standard-box { overflow: hidden; }
    ${FRONT} .lz-wire .newsline + .newsline { border-top: 1px solid var(--col-box-con-border-color); }
    ${FRONT} .lz-empty { display: none !important; }

    ${FRONT} .lz-stories .newsline.featured {
      display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 18px; align-items: start; height: auto;
      padding: 16px 0; margin: 0; background: none; border: 0; border-top: 1px solid var(--boxed-border-color);
    }
    ${FRONT} .lz-stories .newsline.featured .featured-newsimage { width: 200px; height: 133px; object-fit: cover; border-radius: 6px; margin: 0; float: none; }
    ${FRONT} .lz-stories .featured-newstext { font: 600 21px/26px var(--lz-head); color: var(--lz-strong); margin: 0 0 6px; text-wrap: balance; }
    ${FRONT} .lz-stories .featured-small-newstext { font-size: 15px; line-height: 22px; color: var(--text-color); }
    ${FRONT} .lz-stories .breaking-featured .featured-newstext::before {
      content: "Breaking"; display: table; font: 600 13px/20px var(--lz-text); color: #fff; background: var(--live-indicator-on-background);
      border-radius: 4px; padding: 0 7px; margin-bottom: 6px;
    }

    @container lz-main (min-width: 820px) {
      ${FRONT} .index { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); grid-template-rows: auto 1fr; column-gap: 32px; row-gap: 28px; align-items: start; }
      ${FRONT} .index > * { grid-column: 1 / 3; }
      ${FRONT} .index > .lz-lead { grid-column: 1; grid-row: 1; }
      ${FRONT} .index > .lz-stories { grid-column: 1; grid-row: 2; }
      ${FRONT} .index > .lz-wire { grid-column: 2; grid-row: 1 / 3; }
    }
  }
  @media (min-width: 1640px) {
    ${FRONT} .colCon {
      grid-template-columns: minmax(0, 1fr) 280px 280px !important;
      grid-template-areas: "strip strip strip" "main left right" !important;
      grid-template-rows: auto 1fr !important;
      grid-gap: 0 32px !important;
    }
  }

  /* ----- filters beside the results, events, ranking and stats lists ----- */
  @media (min-width: 975px) {
    ${R} .sidebar-headline { background: none; color: var(--lz-strong); font: 600 18px/24px var(--lz-head); text-transform: none; padding: 0; margin: 20px 0 10px; }
    ${R} .sidebar-con .sidebar-first-level { border-radius: var(--lz-r); overflow: hidden; }
    ${R} .sidebar-con :is(.sidebar-single-line-item, .filter-column-header) { padding: 8px 14px; line-height: 20px; border-top-style: solid; }
    ${R} .sidebar-con .sidebar-single-line-item { font-size: 14px; }
    ${R} .star-filter .sidebar-single-line-item:not(:first-child) { font-size: 10px; }

    /* ----- results ----- */
    ${R} .standard-headline { font-family: var(--lz-head); font-weight: 600; color: var(--lz-strong); }
    ${R} .results-sublist .result { font-size: 15px; }
    ${R} .results-sublist .result :is(table, td, .team, .event-name) { font-size: 15px; }
    ${R} .results-sublist .result .team { height: auto; line-height: 22px; }
    ${R} .results-sublist .result .team.team-won { color: var(--lz-strong); }
    ${R} .results-sublist .result .team-logo { width: 20px; height: 20px; object-fit: contain; }
    ${R} .results-sublist .result .result-score { font: 600 18px/22px var(--lz-head); }
    ${R} .results-sublist .result .result-score span { font-size: inherit; }
    ${R} .results-sublist .result .event-name { color: var(--text-faded); font-size: 14px; }
    ${R} .results-sublist .result .map-text { font-size: 13px; }

    /* ----- match list ----- */
    ${R} .matches-v4 .matches-sidebar :is(.matches-filter-name-text, .matches-sidebar-filter-clear-all, .matches-filter-clear-all) { font-size: 13px; }
    ${R} .matches-v4 .upcoming-headline { font: 600 26px/32px var(--lz-head); color: var(--lz-strong); }
    ${R} .matches-v4 .event-headline-text { font-size: 16px; font-weight: 600; color: var(--lz-strong); }
    ${R} .matches-v4 .match-teamname { font-size: 16px; font-weight: 600; color: var(--lz-strong); }
    ${R} .matches-v4 .match-team-logo { width: 18px; height: 18px; object-fit: contain; }
    ${R} .matches-v4 .match-team-logo-container { width: 18px; }
    ${R} .matches-v4 .match-time { font: 600 17px/18px var(--lz-head); color: var(--lz-gold); }
    ${R} .matches-v4 .match-meta { font-size: 12px; }

    /* ----- ranking ----- */
    ${R} .ranking .ranked-team { border-radius: var(--lz-r); overflow: hidden; }
    ${R} .ranking .ranked-team .ranking-header { height: 52px; }
    ${R} .ranking .ranked-team .ranking-header .name { font-size: 18px; font-weight: 600; color: var(--lz-strong); }
    ${R} .ranking .ranked-team .ranking-header .points { font-size: 13px; color: var(--text-faded); }
    ${R} .ranking .ranked-team .ranking-header .position { font: 600 18px/1 var(--lz-head); width: 30px; }
    ${R} .ranking .ranked-team .ranking-header .playersLine { bottom: -25px; }
    ${R} .ranking .ranked-team .ranking-header .playersLine.fadedDown { bottom: -32px; }
    ${R} .ranking .ranked-team .ranking-header .rankingNicknames { font-size: 12.5px; opacity: .8; }
  }

  /* ----- news articles ----- */
  @media (min-width: 975px) {
    ${R} .newsitem.standard-box { padding: 32px 40px; }
    ${R} .newsitem .headline { font: 700 40px/44px var(--lz-head); text-transform: none; color: var(--lz-strong); letter-spacing: -.005em; text-wrap: balance; margin: 6px 0 12px; }
    ${R} .newsitem .headertext { font-size: 20px; line-height: 30px; font-weight: 500; color: var(--lz-strong); }
    ${R} .newsitem .news-block { font-size: 18px; line-height: 30px; }
    ${R} .newsitem .newstext-con > :is(p, ul, ol, h2, h3) { max-width: 70ch; }
    ${R} .forum .forum-middle { font-size: 15px; line-height: 23px; }
  }
  `;

  function addStyle() {
    const root = document.head || document.documentElement;
    if (!document.getElementById('lz-hltv-look')) {
      const style = document.createElement('style');
      style.id = 'lz-hltv-look';
      style.textContent = css;
      root.appendChild(style);
    }
    if (!document.getElementById('lz-hltv-font')) {
      const link = document.createElement('link');
      link.id = 'lz-hltv-font';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600;700&family=Barlow+Semi+Condensed:wght@500;600;700&display=swap';
      root.appendChild(link);
    }
  }
  if (!off) addStyle();

  /* ---------- 3. Rearranging ---------- */

  function make(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  // Top bar: a Ranking link (HLTV only has one on phones), and a mark under
  // the section you're in
  function topBar() {
    const nav = document.querySelector('#navBarContainerFull .nav-content');
    if (!nav) return;
    const results = nav.querySelector(':scope > .nav-item > .nav-link[href="/results"]');
    if (results) {
      const item = make('ul', 'nav-item gtSmartphone-only');
      const link = make('a', 'nav-link', 'Ranking');
      link.href = '/ranking/teams';
      item.append(link);
      results.parentElement.after(item);
    }
    const path = location.pathname;
    for (const link of nav.querySelectorAll(':scope > .nav-item > .nav-link[href]')) {
      const section = link.getAttribute('href').split(/[?#]/)[0];
      const here = section === '/' ? path === '/' || path.startsWith('/news')
        : path.startsWith('/' + section.split('/')[1].replace(/s$/, ''));
      if (here) link.setAttribute('aria-current', 'page');
    }
  }

  // Side panel titles: "FPL RANKING" becomes "FPL ranking"
  const ACRONYMS = /\b(?:fpl|hltv|vrs|cs2|cs|ai)\b/g;
  function panelTitles() {
    for (const h of document.querySelectorAll(':is(.leftCol, .rightCol, .right2Col) aside h1:not([class*="playerOf"]), .sidebar-headline')) {
      const texts = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const t = texts.currentNode;
        if (!/[A-Z]{3}/.test(t.data)) continue;
        t.data = t.data.toLowerCase().replace(ACRONYMS, (w) => w.toUpperCase())
          .replace(/[a-z]/i, (c) => c.toUpperCase());
      }
    }
  }

  // Front page: today's matches and the latest results become one strip
  // with two tabs. The boxes stay inside HLTV's own column, so its live
  // scores and star filter still find them.
  function matchStrip() {
    const col = document.querySelector('.colCon > .rightCol');
    const matchesTitle = col && col.querySelector('.todaysMatches');
    const matches = matchesTitle && matchesTitle.nextElementSibling;
    const resultsLink = col && col.querySelector('aside h1 a[href^="/results"]');
    if (!matches || !resultsLink) return;
    const resultsTitle = resultsLink.closest('h1');

    const results = make('div', 'lz-row');
    results.append(...col.querySelectorAll(':scope > .result-box'));
    matches.classList.add('lz-row');

    const head = make('div', 'lz-striphead');
    const all = make('a', 'lz-all');
    const arrows = make('div', 'lz-arrows');
    const back = make('button', '', '‹');
    const next = make('button', '', '›');
    back.type = next.type = 'button';
    back.setAttribute('aria-label', 'Scroll back');
    next.setAttribute('aria-label', 'Scroll on');
    arrows.append(back, next);
    head.append(matchesTitle, resultsTitle, all, arrows);
    const none = make('p', 'lz-none', 'Nothing with a star right now. Click the star to show everything.');
    col.prepend(head, matches, results, none);

    let row = matches;
    function updateArrows() {
      none.hidden = [...row.children].some((box) => box.offsetWidth);
      back.disabled = row.scrollLeft < 2;
      next.disabled = row.scrollLeft + row.clientWidth > row.scrollWidth - 2;
    }
    function show(which) {
      const isMatches = which === matches;
      row = which;
      matches.hidden = !isMatches;
      results.hidden = isMatches;
      matchesTitle.classList.toggle('lz-on', isMatches);
      resultsTitle.classList.toggle('lz-on', !isMatches);
      all.textContent = isMatches ? 'All matches' : 'All results';
      all.href = isMatches ? '/matches' : '/results';
      updateArrows();
    }
    for (const [title, target] of [[matchesTitle, matches], [resultsTitle, results]]) {
      title.addEventListener('click', (e) => {
        if (e.target.closest('i')) { setTimeout(updateArrows, 50); return; } // star filter
        if (e.ctrlKey || e.metaKey || e.shiftKey) return;
        e.preventDefault();
        show(target);
      });
    }
    for (const r of [matches, results]) r.addEventListener('scroll', updateArrows, { passive: true });
    back.addEventListener('click', () => row.scrollBy({ left: -row.clientWidth * 0.8, behavior: 'smooth' }));
    next.addEventListener('click', () => row.scrollBy({ left: row.clientWidth * 0.8, behavior: 'smooth' }));
    addEventListener('resize', updateArrows);
    show(matches.querySelector('.match:not(.hidden)') ? matches : results);
  }

  // Front page: the photo and the illustrated stories go on the left, the
  // plain headlines (today, yesterday, earlier) in one list on the right
  function newsColumns() {
    const index = document.querySelector('.contentCol > .index');
    if (!index || !index.querySelector('.newsline')) return;
    const lead = make('div', 'lz-lead');
    const wire = make('div', 'lz-wire');
    const stories = make('div', 'lz-stories');
    for (const el of [...index.children]) {
      if (el.matches('.hero-con, .top20-cta-index')) lead.append(el);
      else if (el.matches('.newsgrouping, .newsheader, .standard-box, .old-news-con, .button-more')) wire.append(el);
    }
    stories.append(make('h2', 'lz-title', 'Stories'), ...wire.querySelectorAll('.newsline.featured'));
    for (const box of wire.querySelectorAll('.standard-box')) {
      if (box.querySelector('.newsline')) continue;
      box.classList.add('lz-empty');
      const title = box.previousElementSibling;
      if (title && title.matches('.newsheader')) title.classList.add('lz-empty');
    }
    index.prepend(lead, wire);
    if (stories.children.length > 1) wire.after(stories);
  }

  // Front page: ranking points, which HLTV only shows on phones
  function rankingPoints() {
    const points = new Map();
    for (const team of document.querySelectorAll('.ranking-container .ranking-team')) {
      const name = team.querySelector('.ranking-team-name .text-ellipsis');
      const value = team.querySelector('.ranking-team-points');
      if (name && value) points.set(name.textContent.trim(), parseInt(value.textContent, 10));
    }
    for (const row of document.querySelectorAll('.leftCol .rank')) {
      const name = row.querySelector('a.text-ellipsis');
      const value = name && points.get(name.textContent.trim());
      if (value) row.append(make('span', 'lz-points', value + ' pts'));
    }
  }

  // On/off switch in HLTV's own settings menu
  function settingsSwitch() {
    const menu = document.getElementById('popupsettings');
    const first = menu && menu.querySelector('.nav-popup-elm');
    if (!first) return;
    const line = make('div', 'nav-popup-elm');
    const slider = make('span', 'right slider');
    for (const [label, value] of [['On', 'on'], ['Off', 'off']]) {
      const option = make('span', (value === 'off') === off ? 'selected' : '', label);
      option.style.cssText = 'cursor:pointer;padding:3px 8px';
      option.addEventListener('click', () => {
        if ((value === 'off') === off) return;
        try { localStorage.setItem(LOOK_KEY, value); } catch (e) { return; }
        location.reload();
      });
      slider.append(option);
    }
    line.append(make('span', '', 'New look'), slider);
    first.before(line);
  }

  function start() {
    if (!document.querySelector('.bgPadding')) { // Cloudflare's check page: leave it as it was
      for (const id of ['lz-hltv-look', 'lz-hltv-font']) document.getElementById(id)?.remove();
      return;
    }
    const steps = [settingsSwitch];
    if (!off) {
      addStyle();
      steps.push(topBar, panelTitles);
      if (document.body.classList.contains('cols1111')) steps.push(matchStrip, newsColumns, rankingPoints);
    }
    // One step failing after an HLTV update shouldn't stop the others
    for (const step of steps) {
      try { step(); } catch (e) { console.warn('[HLTV new look]', step.name, e); }
    }
  }

  if (document.readyState !== 'loading') start();
  else document.addEventListener('DOMContentLoaded', start, { once: true });
}

// One part failing shouldn't stop the other
for (const part of off.ads ? [newLook] : [adRemover, newLook]) {
  try { part(unsafeWindow); } catch (e) { console.error('[HLTV]', part.name, e); }
}
})();
