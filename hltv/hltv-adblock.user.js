// ==UserScript==
// @name         HLTV (Ad Remover)
// @namespace    linze.userscripts
// @version      1.3
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/hltv/hltv-adblock.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/hltv/hltv-adblock.user.js
// @description  Removes the ads on hltv.org: banners, sidebar and in-article ads, the clickable background skin, sticky footer ads, betting/odds promos and sponsor slots, and stretches the page to the full window width. Only hides things; the site's own scripts keep running, so matches, the live scorebot, news, forums, rankings, stats, login and comments all work as before.
// @match        *://hltv.org/*
// @match        *://*.hltv.org/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/* 1.3 changes:
   - Big pictures stay sharp on large screens. HLTV only ships its photos
     in small sizes (the front-page news photo is 500px wide), so stretching
     them across a wide window made them blurry. Now:
       - the front-page news photo and the Top 20 banner stop growing at
         PHOTO_MAX_WIDTH (800px) and sit centred in the middle column;
       - any other photo in the middle column (news articles, match pages)
         is never drawn more than 2 times its real size (HLTV's own page
         does about that on a Retina screen); player photos in match
         line-ups are left alone, since they fill fixed-size cards;
       - on wide windows (1400px and up) the side columns grow a little too,
         so the middle column doesn't get so wide in the first place.
   - Fixed: the check that skips Cloudflare's "Just a moment..." page could
     also match normal HLTV pages, which stopped the ad hiding on them.

   1.2 changes:
   - Hides the "HLTV merchandise" / "Download the HLTV app" promo box at the
     top of the footer. The footer links below it stay.

   1.1 changes:
   - The page now stretches to the full width of the window instead of
     staying 1000px wide with empty dark bands at the sides. The middle
     column (news, match page, forum) takes the extra room; the side columns
     keep their size. Set FULL_WIDTH to false to get the old fixed width, or
     MAX_PAGE_WIDTH to a number (e.g. 1600) to stop it growing past that.

   How it finds ads:
   HLTV renames its ad classes and attributes often (e.g. class "BZ4Bl4KkTN",
   attribute data-zgngwdinlm="TopCenter"), but every ad slot carries a random
   10-letter data attribute whose value is the slot's name ("TopCenter",
   "FirstColumnTop", "NewsBottom", "DESKTOP_STICKY_FOOTER", ...). The script
   looks for that pattern instead of fixed names, so it keeps working when the
   names change. Fixed CSS rules below cover the ad wrappers that have stable
   names. Nothing is blocked from loading, so the site can't break or show an
   "ad blocker detected" wall. */

(function () {
  'use strict';

  const DEBUG = false;          // true = log each hidden ad slot to the console
  const HIDE_BETTING_MENU = false; // true = also hide the "Betting" menu in the top bar
  const FULL_WIDTH = true;      // false = keep HLTV's fixed 1000px page width
  const MAX_PAGE_WIDTH = 0;     // 0 = no limit; e.g. 1600 = stop stretching at 1600px
  const PHOTO_MAX_WIDTH = 800;  // widest the front-page news photo and Top 20 banner get
  const PHOTO_MAX_ZOOM = 2;     // other photos: never drawn bigger than this times their real size

  const HIDDEN = 'lz-hltv-ad-hidden';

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
    .footer-app {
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

    /* wide windows: give the side columns some of the extra room */
    @media (min-width: 1400px) {
      .cols1111 .colCon,
      .colsCustom1111 .colCon {
        grid-template-columns: clamp(160px, 10vw, 240px) minmax(0, 1fr)
          clamp(145px, 12vw, 300px) clamp(145px, 12vw, 300px) !important;
      }
      .cols1101 .colCon,
      .colsCustom1101 .colCon {
        grid-template-columns: clamp(160px, 10vw, 240px) minmax(0, 1fr)
          clamp(145px, 12vw, 300px) !important;
      }
      .cols0101 .colCon {
        grid-template-columns: minmax(0, 1fr) clamp(145px, 12vw, 300px) !important;
      }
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
    if (DEBUG) console.log('[HLTV Ad Remover] hid', el);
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

  /* ---------- Photos: never blow them up past their real size ---------- */

  // Only in full-width mode. Pictures that sit in the page flow get a
  // max-width of PHOTO_MAX_ZOOM times their real width. Pictures placed on
  // top of a box (position absolute, like the front-page photo) are left to
  // the CSS above, because shrinking them alone would leave an empty box.
  function capPhoto(img) {
    if (!FULL_WIDTH || img.dataset.lzPhoto) return;
    img.dataset.lzPhoto = '1';
    const apply = () => {
      const natural = img.naturalWidth;
      if (!natural || natural < 120) return; // icons and logos
      const cs = getComputedStyle(img);
      if (cs.position === 'absolute' || cs.position === 'fixed') return;
      img.style.maxWidth = Math.round(natural * PHOTO_MAX_ZOOM) + 'px';
      if (cs.display === 'block') {
        img.style.marginLeft = 'auto';
        img.style.marginRight = 'auto';
      }
    };
    if (img.complete) apply();
    else img.addEventListener('load', apply, { once: true });
  }

  function scanPhotos(root) {
    if (!FULL_WIDTH) return;
    const imgs = root.tagName === 'IMG' ? [root] : root.querySelectorAll('img');
    for (const img of imgs) {
      // Line-up player photos fill fixed-size cards; capping them leaves a gap
      if (img.closest('.contentCol') && !img.closest('.lineups')) capPhoto(img);
    }
  }

  function scan(root) {
    if (!root || root.nodeType !== 1) return;
    scanPhotos(root);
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
      if (DEBUG) console.log('[HLTV Ad Remover] blocked pop-up', url);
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
})();
