// ==UserScript==
// @name         Bangumi
// @namespace    linze.userscripts
// @version      1.0
// @updateURL    https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bangumi/bangumi.user.js
// @downloadURL  https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bangumi/bangumi.user.js
// @description  A modern look for Bangumi (bgm.tv, bangumi.tv, chii.in): bigger covers, clearer pages, one-click episode marking, light and dark with Chrome. Can be switched off in the Violentmonkey menu.
// @match        *://bgm.tv/*
// @match        *://bangumi.tv/*
// @match        *://chii.in/*
// @run-at       document-start
// @grant        GM_registerMenuCommand
// @grant        GM_getValue
// @grant        GM_setValue
// ==/UserScript==

/* How it works: nearly everything is one style sheet over Bangumi's own pages, so all of the
   site's buttons, menus and forms are still the site's own. The few things a style sheet can't
   do (the other title, the progress bars, the "mark next episode" button, "/" for search) are
   the small functions at the end. They only press buttons that Bangumi already has. */

(function () {
'use strict';

const off = GM_getValue('off', {});      // { name of a part: true } for the parts that are off
function addSwitch(name, text) {
  if (window.top !== window.self) return;
  GM_registerMenuCommand((off[name] ? '⬜ ' : '✅ ') + text, () => {
    const now = GM_getValue('off', {});
    if (off[name]) delete now[name]; else now[name] = true;
    GM_setValue('off', now);
    setTimeout(() => location.reload(), 100);
  });
}
addSwitch('look', 'New look');
addSwitch('mascot', 'Mascot (Bangumi 娘)');
if (off.look) return;

// ===============================================================
// The style sheet
// ===============================================================
const CSS = `
html.bgx {
  --accent: oklch(from var(--primary-color, #f09199) .6 calc(c * 1.55) h);
  --on-accent: #fff;
  --bg: #f7f5f5; --card: #fff; --raise: #f3f0f0; --line: #e8e3e4;
  --ink: #211d1e; --soft: #5d5557; --mute: #7d7376;
  --star: #e8930c; --good: #2e8b57;
  --shadow: 0 1px 2px rgb(40 20 25 / .05), 0 6px 20px rgb(40 20 25 / .05);
  --tint: color-mix(in oklab, var(--accent) 11%, var(--card));
  --wide: 1400px; --gut: clamp(12px, 2.4vw, 32px); --r: 14px; --rs: 9px;
  --font: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans SC", sans-serif;
  scroll-padding-top: 76px;
}
html.bgx[data-theme="dark"] {
  --accent: oklch(from var(--primary-color, #f09199) .78 calc(c * 1.15) h);
  --on-accent: #221518;
  --bg: #161415; --card: #201d1f; --raise: #2b2729; --line: #363133;
  --ink: #f1edee; --soft: #c3babd; --mute: #9d9396;
  --star: #f5b041; --good: #6cc794;
  --shadow: 0 1px 2px rgb(0 0 0 / .3);
  --tint: color-mix(in oklab, var(--accent) 17%, var(--card));
}

html.bgx.bgx {
  background: var(--bg);

  & body { background: var(--bg); color: var(--ink); font-family: var(--font); }
  & .wrapperNeue { background: none; min-width: 0 !important; }
  & .homeBg { display: none; }
  & ::selection { background: color-mix(in oklab, var(--accent) 30%, transparent); }
  & :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  /* ---------- words and links ---------- */
  & a, & a:link, & a:visited { color: var(--ink); }
  & a.l, & a.l:link, & a.l:visited, & .message a.l { color: var(--accent); }
  & a:hover, & a.l:hover { color: var(--accent); }
  & a.l:hover { text-decoration: underline; text-underline-offset: 3px; }
  & .tip, & a.tip, & .tip_i, & .tip_j, & .grey, & small.grey, & .na, & .sub { color: var(--mute); }
  & h1, & h2, & h3 { color: var(--ink); text-shadow: none; font-family: inherit; }
  & h2.subtitle, & #columnInSubjectA > h2, & #columnSubjectA > h2, & h2.title, & h2.home_title {
    font-size: 19px; font-weight: 650; line-height: 1.4; color: var(--ink); background: none; border: 0;
  }
  & h2.subtitle a, & h2.title a, & h2.subtitle a.l, & h2.title a.l { color: var(--ink); }
  & .starlight, & .starstop-s { filter: saturate(1.15); }
  & small.fade, & .rateInfo .fade { color: var(--star); font-weight: 650; font-size: 13px; }
  & hr.board, & hr.inline { background: var(--line); color: var(--line); }
  & div.section_line, & .section_line { border-color: var(--line); }

  /* ---------- buttons and boxes to type in ---------- */
  & a.btnPink, & a.btnPinkSmall, & a.btnBlue, & a.btnBlueSmall, & a.btnGreen, & a.btnGreenSmall,
  & a.btnRed, & a.btnRedSmall, & input.btnPink, & input.inputBtn, & .btn.primary, & a.chiiBtn.primary {
    background: var(--accent); color: var(--on-accent); border: 0; border-radius: 99px; box-shadow: none; text-shadow: none;
    font-weight: 600;
  }
  & a.btnPinkSmall, & a.btnBlueSmall, & a.btnGreenSmall, & a.btnRedSmall, & a.btnGraySmall { padding: 5px 14px; font-size: 13px; line-height: 1.5; }
  & a.btnGray, & a.btnGraySmall, & a.chiiBtn {
    background: var(--raise); color: var(--ink); border: 0; border-radius: 99px; box-shadow: none; text-shadow: none;
  }
  & a.chiiBtn { padding: 5px 14px; }
  & a.chiiBtn span { color: inherit; background: none; padding: 0; }
  & a[class*="btn"]:hover, & a.chiiBtn:hover, & input.inputBtn:hover, & input.btnPink:hover { filter: brightness(1.07); text-decoration: none; }
  & input[type="text"], & input[type="password"], & input[type="email"], & input.inputtext, & textarea, & select {
    background-color: var(--card); color: var(--ink); border-color: var(--line);
  }
  & textarea, & input.inputtext { border: 1px solid var(--line); border-radius: var(--rs); }

  /* ---------- page width and columns ---------- */
  & #main, & .mainWrapper, &  .wrapperNeue.mainXL #main, & .wrapperNeue.mainXL .mainWrapper {
    width: auto; max-width: var(--wide); padding: 0 var(--gut); margin: 0 auto;
  }
  & .mainWrapper .mainWrapper, & #main .mainWrapper { padding: 0; }
  & #main.mainWrapper:empty { display: none; }
  & .columns, & .wrapperNeue.mainXL .columns { width: 100% !important; padding: 18px 0 32px; }
  /* pages not laid out here (settings, search, messages) keep Bangumi's own 1000px layout, centred */
  & .wrapperNeue:not(.mainXL) .columns:not(:has(> #columnA, > #columnHomeA, > #columnSubjectBrowserA, > #columnInSubjectA, > #columnEpA, > #columnTimelineA, > #columnCrtA, > #columnSearchB, > #colunmSingle)) { width: 1000px !important; max-width: 100%; margin: 0 auto; }
  & .columns:has(> #columnSearchB) { display: flex; gap: 28px; align-items: flex-start; }
  & .columns > #columnSearchA { flex: 0 0 130px; width: 130px; float: none; margin: 0; padding: 0; background: none; border: 0; box-shadow: none; }
  & .columns > #columnSearchB { flex: 1 1 0; min-width: 0; width: auto; float: none; margin: 0; padding: 0; }
  & .columns > #columnSearchC { flex: 0 0 280px; width: 280px; float: none; margin: 0; padding: 0; }
  & #columnSearchA ul { background: none; border: 0; box-shadow: none; }
  & #columnSearchA li { border: 0; background: none; }
  & #columnSearchA li.root { color: var(--mute); font-size: 13px; padding: 10px 12px 4px; }
  & #columnSearchA li a { display: block; border-radius: 99px; padding: 6px 12px; font-size: 14px; color: var(--soft); background: none; }
  & #columnSearchA li a span { color: inherit; background: none; }
  & #columnSearchA li a:hover { background: var(--raise); color: var(--ink); }
  & #columnSearchA li a.selected { background: var(--tint); color: var(--accent); font-weight: 600; }
  & #columnSearch { background: none; }
  & #columnSearch .searchBox { width: auto; max-width: var(--wide); margin: 0 auto; padding: 24px var(--gut) 0; box-sizing: border-box; background: none; border: 0; box-shadow: none; display: flex; flex-wrap: wrap; align-items: center; gap: 18px; }
  & #columnSearch { width: auto; max-width: none; margin: 0; padding: 0; float: none; }
  & #columnSearch .searchBox h1 { width: auto; flex: none; white-space: nowrap; font-size: 27px; font-weight: 700; margin: 0; padding: 0; float: none; }
  & #columnSearch .searchBox form { display: flex; gap: 8px; flex: 1; max-width: 560px; margin: 0; float: none; }
  & #columnSearch input.searchInputL { flex: 1; min-width: 0; border: 1px solid var(--line); border-radius: 99px; padding: 8px 16px; font-size: 15px; box-shadow: none; }
  & #columnSearch input.searchBtnL { background: var(--accent); color: var(--on-accent); border-radius: 99px; padding: 8px 20px; font-weight: 600; font-size: 14px; }
  & .columns:has(> #columnCrtA, > #columnCrtB) { display: flex; gap: 28px; align-items: flex-start; }
  & .columns > #columnCrtA { flex: 0 0 250px; width: 250px; float: none; margin: 0; padding: 0; }
  & .columns > #columnCrtB { flex: 1 1 0; min-width: 0; width: auto; float: none; margin: 0; padding: 0; }
  & .columns:has(> #columnA, > #columnHomeA, > #columnSubjectBrowserA, > #columnInSubjectA, > #columnEpA, > #columnTimelineA) { display: flex; gap: 28px; align-items: flex-start; }
  & .columns > #columnA, & .columns > #columnHomeA, & .columns > #columnSubjectBrowserA,
  & .columns > #columnInSubjectA, & .columns > #columnEpA, & .columns > #columnTimelineA {
    flex: 1 1 0 !important; min-width: 0; width: auto; float: none; margin: 0; padding: 0;
  }
  & .columns > #columnB, & .columns > #columnHomeB, & .columns > #columnSubjectBrowserB,
  & .columns > #columnInSubjectB, & .columns > #columnEpB, & .columns > #columnTimelineB {
    flex: 0 0 300px !important; width: 300px !important; float: none; margin: 0 !important; padding: 0; box-sizing: border-box;
  }
  & .columns:has(> #columnA, > #columnHomeA, > #columnSubjectBrowserA, > #columnInSubjectA, > #columnEpA, > #columnTimelineA, > #columnSubjectHomeA)::before, & .columns:has(> #columnA, > #columnHomeA, > #columnSubjectBrowserA, > #columnInSubjectA, > #columnEpA, > #columnTimelineA, > #columnSubjectHomeA)::after, & #columnSubjectInHomeB::before, & #columnSubjectInHomeB::after { display: none !important; }
  & .wrapperNeue.mainXL #main .columns-center, & .wrapperNeue.mainXL .mainWrapper .columns-center { justify-content: center; }
  & .wrapperNeue.mainXL #main .columns-center > .column-main, & .wrapperNeue.mainXL .mainWrapper .columns-center > .column-main { max-width: 860px !important; }

  /* ---------- top bar ---------- */
  & #headerNeue2 {
    position: sticky; top: 0; z-index: 95; height: auto; min-width: 0; border: 0; box-shadow: none;
    border-bottom: 1px solid var(--line); background: color-mix(in oklab, var(--card) 90%, transparent);
  }
  & #headerNeue2::before { content: ""; position: absolute; inset: 0; z-index: -1; backdrop-filter: blur(14px); background: none; }
  & #headerNeue2 .headerNeueInner { max-width: var(--wide); padding: 0 var(--gut); height: 60px; gap: 6px; }
  & #headerNeue2 div.bg { display: none; }
  & #headerNeue2 a.logo { width: 112px; height: 44px; margin: 0 10px 0 0; flex: none; }
  & #navNeue2 { flex: none; margin: 0; }
  & #navNeue2 #navMenuNeue { gap: 2px; padding: 0; overflow: visible; }
  & #navNeue2 #navMenuNeue > li > a.top, & #navNeue2 #navMenuNeue > li > a.chl, & #navNeue2 #navMenuNeue > li > a.top_lite {
    background: none; color: var(--soft); border: 0; border-radius: 99px; box-shadow: none; margin: 0;
    padding: 4px 12px; font-size: 15px; font-weight: 550; line-height: 26px;
  }
  & #navNeue2 #navMenuNeue > li > a span { color: inherit; text-shadow: none; }
  & #navNeue2 #navMenuNeue > li:hover > a { background: var(--raise); color: var(--ink); }
  & #navNeue2 #navMenuNeue > li > a.focus, & #navNeue2 #navMenuNeue > li:hover > a.focus { background: var(--tint); color: var(--accent); }
  & #navNeue2 #navMenuNeue li ul, & div.idBadgerNeue ul, & div.idBadgerNeue #badgeUserPanel, & .dropdown ul, & .navTabs > li.dropdown ul {
    background: var(--card); border: 1px solid var(--line); border-radius: var(--r); box-shadow: 0 10px 34px rgb(0 0 0 / .16); backdrop-filter: none; overflow: hidden;
  }
  & #navMenuNeue li ul li, & #navMenuNeue li ul.explore li, & #badgeUserPanel li { border-color: var(--line); }
  & #navMenuNeue li ul li a, & #navMenuNeue li ul.explore li.group a.root, & #badgeUserPanel li a { background: none; color: var(--ink); text-shadow: none; }
  & #navMenuNeue li ul li a:hover, & #navMenuNeue li ul.explore li.group a.root:hover, & #badgeUserPanel li a:hover, & .dropdown ul a:hover { background: var(--tint); color: var(--accent); }
  & #navMenuNeue li ul li .sep { background: var(--raise); color: var(--mute); }

  & #headerSearchWrapper { flex: 1 1 auto; display: flex; justify-content: flex-end; min-width: 0; padding: 0 10px; }
  & #headerSearch { box-sizing: border-box; width: 100%; max-width: 420px; margin: 0; background: var(--raise); border: 1px solid transparent; border-radius: 99px; box-shadow: none; }
  & #headerSearch:focus-within { background: var(--card); border-color: var(--accent); box-shadow: 0 0 0 3px var(--tint); }
  & #headerSearch .inner { padding: 3px 12px 3px 6px; }
  & #headerSearch select { background: none; color: var(--soft); border: 0; border-right: 1px solid var(--line); font-size: 14px; }
  & #headerSearch input.textfield { max-width: none; flex: 1; min-width: 0; font-size: 15px; line-height: 26px; color: var(--ink); background: none; border: 0; padding: 0 10px; }
  & #headerSearch input.textfield::placeholder { color: var(--mute); }
  & #headerSearch .search-suggestions { background: var(--card); border: 1px solid var(--line); border-radius: var(--r); top: calc(100% + 6px); box-shadow: 0 10px 34px rgb(0 0 0 / .16); }
  & #headerSearch .suggestion-item .suggestion-keyword { color: var(--ink); }
  & #headerSearch .suggestion-item.active, & #headerSearch .suggestion-item:hover { background: var(--tint); }
  & #headerSearch .suggestion-item.active .suggestion-keyword, & #headerSearch .suggestion-item:hover .suggestion-keyword { color: var(--accent); }
  & #headerNeue2 div.idBadgerNeue { background: none; border: 0; box-shadow: none; margin: 0; flex: none; }
  & #headerNeue2 div.idBadgerNeue div.guest { background: none; display: flex; gap: 6px; }
  & #headerNeue2 div.idBadgerNeue div.guest a, & #headerNeue2 div.idBadgerNeue div.guest a.login { padding: 5px 15px; border-radius: 99px; color: var(--ink); font-size: 14px; line-height: 1.5; }
  & #headerNeue2 div.idBadgerNeue div.guest a:hover { background: var(--raise); }
  & #headerNeue2 div.idBadgerNeue div.guest a.signup { background: var(--accent); color: var(--on-accent); padding: 5px 15px; }

  /* ---------- page titles ---------- */
  & #header { padding: 24px 0 0; border: 0; background: none; }
  & #header h1, & #pageHeader h1 { font-size: 27px; font-weight: 700; line-height: 1.3; color: var(--ink); }
  & #header h1 a.l { color: var(--ink); }
  & #header h1 small { font-size: 15px; color: var(--mute); font-weight: 400; }

  & #headerSubject, & #headerProfile { position: relative; background: none; border: 0; margin: 0; z-index: 3; }
  & #headerSubject h1 { max-width: var(--wide); margin: 0 auto; padding: 24px var(--gut) 12px; font-size: 27px; font-weight: 700; line-height: 1.3; }
  & #headerSubject h1 a { color: var(--ink); }
  & #headerSubject h1 small { font-size: 14px; color: var(--mute); }
  & #headerSubject .subjectNav, & #headerProfile div.subjectNav { background: none; border: 0; border-bottom: 1px solid var(--line); position: static; box-shadow: none; }
  & .navTabs { max-width: var(--wide); padding: 0 var(--gut); gap: 4px; }
  & .navTabs > li > a, & .navTabs > li:hover > a { font-size: 15px; color: var(--soft); padding: 10px 12px; border-bottom: 2px solid transparent; }
  & .navTabs > li > a:hover, & .navTabs > li:hover > a { color: var(--ink); border-bottom-color: var(--line); }
  & .navTabs > li > a.focus, & .navTabs > li:hover > a.focus { color: var(--accent); border-bottom-color: var(--accent); font-weight: 650; }

  /* the picture behind a show's title */
  &.bgx-cover #headerSubject { overflow: clip; }
  &.bgx-cover #headerSubject::before {
    content: ""; position: absolute; inset: -40px; z-index: -1; background: var(--bgx-cover) center 30% / cover; filter: blur(34px) saturate(1.25); opacity: .3;
  }
  &.bgx-cover #headerSubject::after { content: ""; position: absolute; inset: 0; z-index: -1; background: linear-gradient(transparent, var(--bg)); }
  & #headerSubject h1 .bgx-other { display: block; font-size: 17px; font-weight: 450; color: var(--soft); margin-top: 2px; }
  & .bgx-facts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; font-size: 13px; font-weight: 500; line-height: 1.5; }
  & #headerSubject h1 .bgx-facts span { font-size: 13px; line-height: 1.5; font-weight: 500; color: var(--ink); background: color-mix(in oklab, var(--card) 72%, transparent); border-radius: 99px; padding: 3px 12px; }
  & #headerSubject h1 .bgx-facts .bgx-score { background: var(--accent); color: var(--on-accent); font-weight: 700; }

  /* ---------- a show's page ---------- */
  & #columnSubjectHomeA { flex: 0 0 250px !important; width: 250px; padding: 0; margin: 0; box-sizing: border-box; }
  & #columnSubjectHomeB { flex: 1 1 0 !important; min-width: 0; padding: 0; margin: 0; }
  & .columns:has(> #columnSubjectHomeA) { display: flex; gap: 32px; align-items: flex-start; }
  & #columnSubjectHomeB > .subject_section { padding: 0; margin: 30px 0 0; }
  & #columnSubjectHomeB > #columnSubjectInHomeB { padding: 0 !important; gap: 28px; }
  & #columnSubjectInHomeB #subject_detail { flex: 1 1 0 !important; min-width: 0; width: auto; padding: 0 !important; }
  & #columnSubjectInHomeB #panelInterestWrapper { flex: 0 0 300px !important; width: 300px; }
  & #bangumiInfo .infobox { background: none; border: 0; padding: 0; }
  & #bangumiInfo .infobox img.cover { width: 100%; max-width: none; border: 0; padding: 0; border-radius: var(--r); box-shadow: 0 10px 30px rgb(0 0 0 / .22); background: none; }
  & #bangumiInfo .infobox .cover { max-width: none; }
  & .infobox_container { margin-top: 16px; }
  & ul#infobox li, & ul#infobox li.sub, & ul#infobox li.sub_section, & ul#infobox li.group_section { border-color: var(--line); background: none; color: var(--ink); font-size: 14px; line-height: 1.55; padding: 7px 0; }
  & ul#infobox li.sub { margin-left: 0; padding-left: 0; }
  & ul#infobox li.sub_container { padding: 0; }
  & ul#infobox li .tip { color: var(--mute); }
  & ul#infobox li a { color: var(--accent); }
  & ul#infobox li.bgx-long { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; cursor: pointer; padding-bottom: 0; margin-bottom: 7px; }
  & .infobox_container .infobox_expand { background: var(--bg); border-color: var(--line); backdrop-filter: none; }
  & .infobox_container .infobox_expand a { color: var(--accent); padding: 8px 0; border-radius: var(--rs); }
  & .infobox_container .infobox_expand a:hover { background: none; text-decoration: underline; }
  @media (min-width: 900px) {
    &.bgx-hero #headerSubject h1 { padding-left: calc(var(--gut) + 282px); padding-top: 34px; min-height: 148px; box-sizing: border-box; }
    &.bgx-hero #headerSubject .navTabs { padding-left: calc(var(--gut) + 270px); }
    &.bgx-hero #columnSubjectHomeA { margin-top: -176px; position: relative; z-index: 4; }
  }

  /* episodes */
  & #subject_detail .subject_prg { background: var(--card); border-radius: var(--r); box-shadow: var(--shadow); padding: 16px 18px; margin: 0 0 20px; border: 0; }
  & ul.prg_list { gap: 6px; margin-top: 10px; align-items: center; }
  & ul.prg_list li { font-family: inherit; }
  & ul.prg_list a.load-epinfo, & ul.prg_list a[class*="epBtn"] {
    box-sizing: border-box; min-width: 38px; height: 34px; line-height: 32px; padding: 0 7px; margin: 0; border-radius: 8px; border: 1px solid var(--line);
    font-size: 14px; font-weight: 550; font-variant-numeric: tabular-nums; background: var(--raise); color: var(--ink); text-decoration: none; box-shadow: none; text-align: center; display: block;
  }
  & ul.prg_list a.load-epinfo:hover { border-color: var(--accent); color: var(--accent); box-shadow: none; padding: 0 7px; }
  & ul.prg_list a.epBtnWatched, & ul.prg_list a.epBtnWatched:hover { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
  & ul.prg_list a.epBtnQueue { background: var(--tint); border: 1px dashed var(--accent); color: var(--accent); }
  & ul.prg_list a.epBtnToday { background: color-mix(in oklab, var(--good) 15%, var(--card)); border-color: var(--good); color: var(--good); }
  & ul.prg_list a.epBtnNA { background: none; border-style: dashed; color: var(--mute); font-weight: 400; }
  & ul.prg_list a.epBtnDrop { background: none; color: var(--mute); text-decoration: line-through; }
  & ul.prg_list li.subtitle span { border: 0; color: var(--mute); font-size: 13px; font-weight: 600; padding: 0 2px 0 10px; margin: 0; height: auto; max-height: none; }
  & .bgx-next { float: right; margin: -4px 0 0; }
  & #subject_summary { font-size: 15.5px; line-height: 1.8; color: var(--ink); max-width: 46em; }
  & div.subject_tag_section { background: none; padding: 0; margin: 20px 0 0; }
  & div.subject_tag_section h2.subtitle { font-size: 14px; font-weight: 600; color: var(--mute); }
  & div.subject_tag_section .inner { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  & div.subject_tag_section a.l, & div.subject_tag_section a.l.meta { margin: 0; padding: 4px 11px; border: 1px solid var(--line); border-radius: 99px; background: var(--card); color: var(--ink); font-size: 13px; }
  & div.subject_tag_section a.l.meta { border-color: color-mix(in oklab, var(--accent) 45%, var(--line)); }
  & div.subject_tag_section a.l:hover, & div.subject_tag_section a.l:hover small { background: var(--tint); color: var(--accent); }

  /* score */
  & .global_rating { display: flow-root; }
  & .global_rating .rateEmo { float: right; padding: 0; margin: 8px 0 0; }
  & .global_score .number { color: var(--ink); font-size: 40px; font-weight: 700; line-height: 1.1; letter-spacing: -.02em; }
  & .global_score .description { color: var(--accent); font-size: 15px; font-weight: 600; margin-left: 4px; }
  & .global_score small.alarm { color: var(--ink); font-weight: 650; margin-left: 3px; }
  & .chartWrapper { background: none; margin-top: 14px; text-align: left; }
  & .chartWrapper .chart_desc { position: static; background: none; opacity: 1; padding: 0 0 8px; }
  & .horizontalChart { width: 100%; font-size: 12px; display: flex; gap: 5px; height: auto; padding-bottom: 24px; overflow: visible; }
  & .horizontalChart li { flex: 1; float: none; margin: 0; width: auto; height: 92px; border: 0; background: var(--raise); border-radius: 5px; }
  & .horizontalChart li a .count { background: color-mix(in oklab, var(--accent) 75%, var(--card)); border-radius: 5px; }
  & .horizontalChart li a:hover .count { background: var(--accent); }
  & .horizontalChart li .label { color: var(--mute); }

  /* ---------- cards at the side ---------- */
  & div.SidePanel, & div.SidePanelLow, & div.SidePanelMini, & div.menu_inner, & div.sidePanelHome,
  & #columnSubjectBrowserB .sideInner, & div.userStats, & div[class*="menu_inner_"]:not(.menu_inner_noborder) {
    background: var(--card); border: 0; border-radius: var(--r); box-shadow: var(--shadow); padding: 16px; margin: 0 0 18px; box-sizing: border-box; color: var(--ink);
  }
  & div.SidePanel h2, & div.SidePanelLow h2, & div.sidePanelHome h2, & div.SimpleSidePanel h2, & #columnSubjectBrowserB .sideInner h2, & div.menu_inner h3.title {
    font-size: 15px; font-weight: 650; line-height: 1.4; height: auto; padding: 0 0 10px; margin: 0; border: 0; background: none; color: var(--ink); box-shadow: none; text-shadow: none;
  }
  & #columnHomeB .sideInner { background: none; margin: 0; }
  & div.SimpleSidePanel { margin-bottom: 24px; }
  & ul.groupsLine li, & ul.timeline_img li, & ul.timeline li { border-color: var(--line) !important; }
  & #columnSubjectBrowserB .sideInner div.side { margin: 0 0 14px; }
  & #columnSubjectBrowserB .sideInner h2 { padding: 4px 9px 6px; }
  & #columnSubjectBrowserB ul.grouped { padding: 0; line-height: 1.4; }
  & #columnSubjectBrowserB ul.grouped li a { padding: 4px 9px; margin: 0 1px 3px 0; border-radius: 99px; font-size: 13px; color: var(--soft); background: none; min-width: 0; }
  & #columnSubjectBrowserB ul.grouped li a:hover { background: var(--raise); color: var(--ink); text-decoration: none; }
  & #columnSubjectBrowserB ul.grouped li a.focus { background: var(--accent); color: var(--on-accent); }

  /* ---------- lists of shows ---------- */
  & #browserTools { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0; margin: 0 0 16px; background: none; border: 0; box-shadow: none; }
  & #browserTools::before, & #browserTools::after { display: none; }
  & #browserTools .filters { color: var(--mute); font-size: 14px; display: flex; flex-wrap: wrap; align-items: center; gap: 2px; }
  & #browserTools .filters a { padding: 4px 12px; border-radius: 99px; color: var(--soft); font-size: 14px; }
  & #browserTools .filters a:hover { background: var(--raise); color: var(--ink); }
  & #browserTools .filters a.focus { background: var(--accent); color: var(--on-accent); }
  & #browserTools .filters a.focus small { color: inherit; }
  & ul.browserTypeSelector { float: none; height: auto; display: flex; flex: none; background: var(--raise); border-radius: 99px; padding: 3px; }
  & ul.browserTypeSelector li { height: auto; float: none; font-size: 0; }
  & ul.browserTypeSelector li a { background: none; text-indent: 0; width: auto; height: auto; padding: 4px 13px; border-radius: 99px; font-size: 0; line-height: 1.5; color: var(--soft); }
  & ul.browserTypeSelector li a span { font-size: 13px; }
  & ul.browserTypeSelector li a.active { background: var(--card); color: var(--ink); font-weight: 600; box-shadow: 0 1px 3px rgb(0 0 0 / .12); }

  & ul.browserFull { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 400px), 1fr)); gap: 14px; }
  & ul.browserFull li.item, & ul.browserFull li.item.even {
    display: flex; gap: 16px; background: var(--card); border: 0; border-radius: var(--r); box-shadow: var(--shadow); padding: 12px; margin: 0;
  }
  & ul.browserFull li.item a.subjectCover { float: none; flex: 0 0 96px; margin: 0; }
  & ul.browserFull li.item a.subjectCover .image { display: block; margin: 0; padding: 0; border: 0; box-shadow: none; background: none; }
  & ul.browserFull li.item img.cover { display: block; width: 96px; max-width: none; height: auto; aspect-ratio: 3 / 4; object-fit: cover; object-position: top; border: 0; padding: 0; margin: 0; border-radius: var(--rs); background: var(--raise); box-shadow: none; }
  & ul.browserFull li.item a.subjectCover:not(.coverPortrait) img.cover { aspect-ratio: 1; }
  & ul.browserFull li.item div.inner { flex: 1; min-width: 0; margin: 2px 0 0; }
  & ul.browserFull li.item h3 { font-size: 16px; font-weight: 650; line-height: 1.4; padding-right: 62px; }
  & ul.browserFull li.item h3 a.l { color: var(--ink); }
  & ul.browserFull li.item h3 a.l:hover { color: var(--accent); }
  & ul.browserFull li.item h3 small { display: block; font-weight: 400; font-size: 13px; margin-top: 1px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  & ul.browserFull li.item p.info { padding: 6px 0 0; font-size: 13px; line-height: 1.6; min-height: 0; color: var(--mute); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  & ul.browserFull li.item p.rateInfo, & ul.browserFull li.item p.collectInfo { padding: 6px 0 0; font-size: 13px; }
  & ul.browserFull li.item span.rank, & ul.browserList li.item span.rank {
    position: absolute; top: 14px; right: 12px; background: var(--tint); color: var(--accent); font-size: 13px; font-weight: 700; line-height: 1.4; padding: 1px 9px; border-radius: 99px; font-variant-numeric: tabular-nums;
  }
  & ul.browserFull li.item span.rank small { font-size: 0; }
  & ul.browserFull li.item span.rank small::before { content: "#"; font-size: 13px; color: var(--accent); }
  & ul.browserFull li.item div.inner div.collectBlock { top: auto; bottom: 12px; right: 12px; }

  & ul.browserList li.item, & ul.browserList li.even { background: none; border: 0; border-bottom: 1px solid var(--line); padding: 10px 6px; }
  & ul.browserList li.item h3 a.l { color: var(--ink); font-weight: 600; }

  & ul.browserGrid { grid-template-columns: repeat(auto-fill, minmax(138px, 1fr)); gap: 20px 14px; padding: 0; }
  & ul.browserGrid li.item { min-width: 0; max-width: none; background: none; border: 0; padding: 0; }
  & ul.browserGrid li.item a.subjectCover { border-radius: var(--rs); background: var(--raise); min-width: 0; box-shadow: var(--shadow); }
  & ul.browserGrid li.item a.subjectCover .image { border: 0; padding: 0; margin: 0; box-shadow: none; height: 100%; }
  & ul.browserGrid li.item a.subjectCover img.cover { transition: transform .25s; }
  & ul.browserGrid li.item:hover a.subjectCover img.cover { transform: scale(1.04); }
  & ul.browserGrid li.item div.inner h3 { font-size: 14px; font-weight: 600; line-height: 1.45; max-height: 41px; margin-top: 8px; }
  & ul.browserGrid li.item div.inner h3 a.l { color: var(--ink); }
  & ul.browserGrid li.item p.rateInfo { display: block; order: 2; padding: 3px 0 0; }
  & ul.browserGrid li.item p.rateInfo .starstop-s, & ul.browserGrid li.item p.rateInfo .tip_j { display: none; }
  & ul.browserGrid li.item p.rateInfo .fade::before { content: "★ "; }

  & .page_inner { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; padding: 22px 0 10px; }
  & .page_inner a.p, & .page_inner strong.p_cur { min-width: 36px; box-sizing: border-box; text-align: center; padding: 6px 11px; margin: 0; border: 0; border-radius: var(--rs); font-size: 14px; line-height: 1.5; background: var(--card); color: var(--ink); box-shadow: var(--shadow); }
  & .page_inner a.p:hover { background: var(--tint); color: var(--accent); }
  & .page_inner strong.p_cur { background: var(--accent); color: var(--on-accent); }

  /* ---------- rows of covers ---------- */
  & ul.browserCoverMedium { gap: 14px; margin-top: 12px; }
  & ul.browserCoverMedium li { padding: 0; margin: 0; border: 0; width: 104px; }
  & ul.browserCoverMedium li a.title { width: 100%; font-size: 13px; line-height: 1.45; margin-top: 6px; color: var(--ink); max-height: 38px; overflow: hidden; word-break: break-word; }
  & ul.browserCoverMedium li .sub { color: var(--mute); height: 20px; line-height: 20px; }
  & ul.browserCoverMedium li .coverNeue, & ul.browserCoverMedium.coverList li img { box-sizing: border-box; width: 100%; height: auto; aspect-ratio: 3 / 4; object-fit: cover; background-size: cover; background-position: top center; border: 0; padding: 0; margin: 0; border-radius: var(--rs); background-color: var(--raise); box-shadow: none; display: block; }
  & .subject_section ul.browserCoverMedium:not(.oneLine, .grid) { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); }
  & .subject_section ul.browserCoverMedium:not(.oneLine, .grid) li, & ul.browserCoverMedium.oneLine li { width: auto; }
  & ul.browserCoverMedium.oneLine { gap: 12px; }
  & ul.browserCoverMedium.crtList.scrollable { padding: 2px 2px 10px; gap: 14px; }
  & ul.browserCoverMedium.crtList.scrollable li { flex: 0 0 108px; }
  & ul.browserCoverMedium.crtList li .avatarNeue { width: 100%; border-radius: var(--rs); box-shadow: none; border: 0; background-color: var(--raise); }
  & ul.browserCoverMedium.crtList .info { font-size: 12px; }
  & span.badge_job, & span.badge_job_tip, & span.badge_tag { border: 0; background: var(--raise) !important; color: var(--soft) !important; border-radius: 5px; padding: 1px 6px; box-shadow: none; text-shadow: none; }
  & ul.coversSmall a.l, & #chl_subitem a.l { color: var(--ink); font-weight: 600; }
  & a.more { color: var(--accent); background: none; border: 0; }

  /* ---------- front page ---------- */
  & #introWrapper { display: none; }
  & #featuredItems > li { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 12px; padding: 0 0 30px; }
  & #featuredItems > li::before, & #featuredItems > li::after { display: none; }
  & #featuredItems > li > h2.title { grid-column: 1 / -1; font-size: 21px; margin: 0; padding: 0; }
  & #featuredItems div.mainItem, & #featuredItems div.subitem { float: none; width: auto; margin: 0; position: relative; border: 0; padding: 0; height: auto; max-height: none; overflow: visible; }
  & #featuredItems div.mainItem .image, & #featuredItems div.subitem a.grid {
    display: block; float: none; width: 100%; height: auto; aspect-ratio: 3 / 4; border: 0; border-radius: var(--rs); background-color: var(--raise); background-size: cover; background-position: top center; overflow: hidden; position: relative; margin: 0; box-shadow: var(--shadow); transition: transform .2s;
  }
  & #featuredItems div.mainItem:hover .image, & #featuredItems div.subitem:hover a.grid { transform: translateY(-3px); }
  & #featuredItems .overlay { display: none; }
  & #featuredItems div.subitem .inner { margin: 0; padding: 0; }
  & #featuredItems div.subitem .inner p.title { margin: 0; height: auto; max-height: none; }
  & #featuredItems .bgx-name, & #featuredItems div.subitem .inner p.title a.l {
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; margin-top: 8px; font-size: 14px; font-weight: 600; line-height: 1.45; color: var(--ink);
  }
  & #featuredItems a:hover .bgx-name { color: var(--accent); }
  & #featuredItems p.info small, & #featuredItems div.subitem small { font-size: 12px; color: var(--mute); }

  & ul.calendarMini li.week { background: none; border: 0; padding: 0 0 12px; margin: 0; }
  & ul.calendarMini li.week h3 { float: none; width: auto; height: auto; background: none; color: var(--ink); font-size: 14px; font-weight: 650; padding: 0 0 8px; margin: 0; text-align: left; display: flex; gap: 6px; align-items: baseline; }
  & ul.calendarMini li.week h3 small { color: var(--mute); font-size: 12px; }
  & ul.calendarMini .coverList { margin: 0; padding: 0; float: none; width: auto; display: grid; grid-template-columns: repeat(5, 1fr); gap: 7px; }
  & ul.calendarMini .coverList a { margin: 0; float: none; }
  & ul.calendarMini .coverList img { width: 100%; height: auto; aspect-ratio: 3 / 4; object-fit: cover; border-radius: 6px; display: block; }

  /* ---------- your progress (front page, signed in) ---------- */
  & #prgManager { background: none; border: 0; box-shadow: none; border-radius: 0; margin: 0 0 28px; }
  & #prgManagerHeader { background: none; border: 0; padding: 0 0 14px; }
  & #prgManagerHeader ul.categoryTab li { padding: 0 4px 0 0; }
  & #prgManagerHeader ul.categoryTab li a { padding: 5px 15px; font-size: 14px; color: var(--soft); }
  & #prgManagerHeader ul.categoryTab li a:hover { background: var(--raise); }
  & #prgManagerHeader ul.categoryTab li a.focus { background: var(--accent); color: var(--on-accent); }
  & #prgManagerMain { background: var(--card); border-radius: var(--r); box-shadow: var(--shadow); }
  & #prgManagerMain div.cloumnSubjects, & #cloumnSubjectInfo div.header, & #cloumnSubjectInfo div.moreEp { border-color: var(--line); background: var(--card); }
  & #cloumnSubjectInfo div.header h3 { color: var(--ink); text-shadow: none; }
  & #prgManagerMain.tinyModeWrapper { background: none; box-shadow: none; overflow: visible; height: auto !important; border-radius: 0; }
  & #prgManagerMain.tinyModeWrapper #cloumnSubjectInfo { float: none; width: 100% !important; }
  & #prgManagerMain.tinyModeWrapper .infoWrapperContainer { grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr)); gap: 14px; }
  & #cloumnSubjectInfo .tinyMode, & #prgManagerMain.tinyModeWrapper #cloumnSubjectInfo .infoWrapper_book.tinyMode {
    margin: 0; padding: 14px; min-height: 124px; box-sizing: border-box; background: var(--card); border: 0; border-radius: var(--r); box-shadow: var(--shadow); overflow: visible;
  }
  & #cloumnSubjectInfo .tinyMode:hover { background: var(--card); box-shadow: var(--shadow); }
  & #cloumnSubjectInfo .tinyMode a.tinyCover img { width: 82px; height: auto; aspect-ratio: 3 / 4; object-fit: cover; border: 0; padding: 0; border-radius: var(--rs); }
  & #cloumnSubjectInfo .tinyMode div.tinyHeader, & #cloumnSubjectInfo .tinyMode div.epGird, & #cloumnSubjectInfo .tinyMode .bgx-bar, & #cloumnSubjectInfo .tinyMode div.tinyManager { margin-left: 98px; }
  & #cloumnSubjectInfo .tinyMode div.tinyHeader { display: block; margin-bottom: 8px; line-height: 1.5; }
  & #cloumnSubjectInfo .tinyMode div.tinyHeader a.textTip { font-size: 15.5px; font-weight: 650; color: var(--ink); }
  & #cloumnSubjectInfo .tinyMode div.tinyHeader a.prgCheckIn, & #cloumnSubjectInfo .tinyMode:hover div.tinyHeader a.prgCheckIn {
    display: inline-block; position: static; float: none; width: auto; height: auto; text-indent: 0; background: var(--accent); color: var(--on-accent); border: 0; border-radius: 99px; padding: 3px 13px; margin: 0 0 0 6px; font-size: 13px; font-weight: 600; line-height: 1.5;
  }
  & #cloumnSubjectInfo a.prgCheckIn, & #prgSubjectList li a.prgCheckIn { background-color: var(--accent); color: var(--on-accent); border: 0; border-radius: 99px; }
  & #cloumnSubjectInfo a.prgCheckIn span, & #cloumnSubjectInfo a.prgCheckIn:hover span { color: inherit; font-size: inherit; }
  & #cloumnSubjectInfo .tinyMode ul.prg_list { margin: 0; gap: 4px; }
  & #cloumnSubjectInfo .tinyMode ul.prg_list a { margin: 0; min-width: 29px; height: 26px; line-height: 24px; padding: 0 4px; font-size: 12.5px; border-radius: 6px; }
  & .bgx-bar { height: 5px; border-radius: 9px; background: var(--raise); overflow: hidden; margin: 0 0 10px; }
  & .bgx-bar i { display: block; height: 100%; background: var(--accent); border-radius: 9px; transition: width .3s; }

  /* ---------- this week's shows ---------- */
  & #colunmSingle { width: 100%; float: none; margin: 0; padding: 0; }
  & .BgmCalendar { background: none; width: auto; }
  & .BgmCalendar > ul.large { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 10px; width: auto; align-items: start; }
  & .BgmCalendar > ul.large::before, & .BgmCalendar > ul.large::after { display: none; }
  & .BgmCalendar li.week { width: auto; float: none; margin: 0; padding: 8px; border-radius: var(--r); background: none; box-sizing: border-box; }
  & .BgmCalendar li.week dt { background: none; height: auto; width: auto; padding: 0 2px 8px; margin: 0; text-align: left; }
  & .BgmCalendar li.week dt div { background: none; height: auto; }
  & .BgmCalendar li.week dt h3 { text-indent: 0; font-size: 16px; font-weight: 650; color: var(--ink); text-align: left; padding: 0; line-height: 1.4; }
  & .BgmCalendar li.week dd, & .BgmCalendar li.week ul.coverList { background: none; width: auto; margin: 0; padding: 0; border: 0; }
  & .BgmCalendar li.week ul.coverList { display: grid; gap: 10px; }
  & .BgmCalendar li.week ul.coverList li { float: none; width: auto; height: auto; aspect-ratio: 3 / 4; margin: 0; padding: 0; border-radius: var(--rs); overflow: hidden; background-position: top center !important; position: relative; box-shadow: var(--shadow); }
  & .BgmCalendar ul.coverList li .info_bg { position: absolute; inset: auto 0 0; width: auto; height: auto; margin: 0; padding: 46px 10px 9px; background: linear-gradient(transparent, rgb(0 0 0 / .82)); opacity: 1; }
  & .BgmCalendar ul.coverList li .info { margin: 0; padding: 0; width: auto; height: auto; }
  & .BgmCalendar ul.coverList li .info p { margin: 0; line-height: 1.4; }
  & .BgmCalendar ul.coverList li .info a { color: #fff; font-size: 14px; font-weight: 600; text-shadow: 0 1px 2px rgb(0 0 0 / .6); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  & .BgmCalendar ul.coverList li .info p + p { display: none; }
  & .BgmCalendar ul.coverList li .info p:first-child a::after { content: ""; position: absolute; inset: 0; }
  & .BgmCalendar li.week.bgx-today { background: var(--tint); }
  & .BgmCalendar li.week.bgx-today dt h3 { color: var(--accent); }
  & .BgmCalendar li.week.bgx-today dt h3::after { content: "今天"; font-size: 12px; background: var(--accent); color: var(--on-accent); border-radius: 99px; padding: 2px 9px; margin-left: 7px; }

  /* ---------- talk: comments, replies, reviews, topics ---------- */
  & .comment_box_lr > .item:nth-child(n) { justify-content: flex-start; flex-direction: row; }
  & .comment_box_lr > .item:nth-child(n)::before, & .comment_box_lr > .item:nth-child(n)::after { display: none; }
  & .comment-box .text_container, & .comment_box_lr > .item:nth-child(2n) .text_container { max-width: none; margin: 0; justify-content: flex-start; flex: 1; }
  & .comment-box > .item { border-bottom: 1px solid var(--line); padding: 14px 0; margin: 0; gap: 10px; }
  & .comment-box > .item > a.avatar, & .comment-box > .item > a.avatar .avatarNeue { margin: 0; }
  & .comment-box .text, & .comment_box_lr > .item:nth-child(n) .text_container .text { background: none; box-shadow: none; border: 0; border-radius: 0 !important; margin: 0; padding: 0; color: var(--ink); width: 100%; }
  & .comment-box .text_container .comment { font-size: 15px; line-height: 1.7; padding: 4px 0 0; }
  & ul.browserFull .comment-box > .item, & ul.browserList .comment-box > .item { border: 0; padding: 0; }
  & ul.browserFull .comment-box div.text { background: var(--raise); border-radius: var(--rs) !important; padding: 8px 12px; margin-top: 8px; font-size: 14px; line-height: 1.6; box-sizing: border-box; }
  & .comment-list, & .commentList.borderNeue { background: var(--card); border: 0; border-radius: var(--r); box-shadow: var(--shadow); }
  & .comment-list div.row_reply { background: none; border-color: var(--line); padding: 16px 18px; }
  & .light_odd, & .light_even, & .line_odd, & .line_even, & .postTopic { background: none; }
  & .reply_content .message, & .topic_content { font-size: 15px; line-height: 1.75; color: var(--ink); }
  & .sub_reply_bg { background: none; border-color: var(--line); }
  & .quote q, & div.quote { background: var(--raise); border: 0; border-radius: var(--rs); color: var(--soft); }
  & .postTopic { background: var(--card); border-radius: var(--r); box-shadow: var(--shadow); padding: 18px; margin-bottom: 18px; border: 0; }
  & .entry-list > .item, & .entry-list.grid .item { border-color: var(--line); background: none; }
  & .entry-list > .item .content, & .entry-list > .item .content a { color: var(--soft); }
  & .entry-list > .item h2.title, & .entry-list > .item h2.title a.l { font-size: 16px; font-weight: 650; color: var(--ink); }
  & .entry-list > .item p.cover img, & .avatarCover { border: 0; border-radius: var(--rs); padding: 0; }
  & table.topic_list tr.even, & table.topic_list tr.odd, & table.topic_list tr.header { background: none; }
  & table.topic_list td { border-bottom: 1px solid var(--line); padding: 11px 6px 11px 0; font-size: 14px; }
  & table.topic_list td.subject { font-size: 15px; }
  & table.topic_list th { color: var(--mute); }

  /* list of episodes */
  & ul.line_list { background: var(--card); border-radius: var(--r); box-shadow: var(--shadow); padding: 6px 18px; }
  & ul.line_list li { background: none; border: 0; border-bottom: 1px solid var(--line); padding: 12px 0; }
  & ul.line_list li:last-child { border: 0; }
  & ul.line_list li.cat { font-size: 15px; font-weight: 650; color: var(--mute); }
  & ul.line_list li h6 { font-size: 15.5px; font-weight: 600; line-height: 1.5; }
  & ul.line_list li h6 a { color: var(--ink); }
  & ul.line_list li h6 a:hover { color: var(--accent); }
  & ul.sideEpList li { background: none; border-color: var(--line); }
  & ul.sideEpList li.cur { background: var(--tint); border-radius: 6px; }
  & ul.secTab { gap: 4px; }
  & ul.secTab li a, & ul.secTab li:first-child a, & ul.secTab li:last-child a { background: none; border: 0; border-radius: 99px; padding: 5px 14px; color: var(--soft); font-size: 14px; box-shadow: none; text-shadow: none; }
  & ul.secTab li a:hover { background: var(--raise); color: var(--ink); }
  & ul.secTab li a.selected, & ul.secTab li a.focus { background: var(--accent); color: var(--on-accent); }
  & ul.secTab li a span { background: none; color: inherit; }

  /* 超展开: the list of talk on the left, the talk itself on the right */
  & #eden_tpc_list li.item_list, & #eden_tpc_list li.item_list:hover { background: none; border: 0; border-bottom: 1px solid var(--line); padding: 11px 12px; }
  & #eden_tpc_list li.item_list:hover { background: var(--raise); }
  & #eden_tpc_list li.item_list a.title { color: var(--ink); font-size: 14.5px; font-weight: 600; line-height: 1.5; }
  & #eden_tpc_list li.item_list a.title:hover { color: var(--accent); text-decoration: none; }
  & #eden_tpc_list li.item_list .row, & #eden_tpc_list li.item_list .row a { color: var(--mute); font-size: 12.5px; }
  & #rakuen_infobox { background: none; border: 0; box-shadow: none; opacity: 1; margin: 6px 0; }
  & #rakuen_infobox h2.title { color: var(--ink); font-weight: 650; }
  & ul.timelineTabs { background: none; border-color: var(--line); }
  & ul.timelineTabs > li > a { color: var(--soft); background: none; border: 0; border-radius: 99px; }
  & ul.timelineTabs > li > a:hover { background: var(--raise); color: var(--ink); }
  & ul.timelineTabs > li > a.focus { background: var(--accent); color: var(--on-accent); }
  & .eden_rec_box { background: var(--card); border: 0; border-radius: var(--r); box-shadow: var(--shadow); }

  /* ---------- a person's page ---------- */
  & #headerProfile .headerContainer { background: none; }
  & #headerProfile h1 { max-width: var(--wide); padding: 0 var(--gut); }
  & #headerProfile h1 .inner .name a { font-size: 22px; font-weight: 700; color: var(--ink); }
  & .navSubTabsWrapper { background: none; border: 0; }
  & .navSubTabs { max-width: var(--wide); padding: 6px var(--gut); }
  & .navSubTabs li a { font-size: 14px; color: var(--soft); border-radius: 99px; padding: 5px 13px; }
  & .navSubTabs li a.focus { background: var(--tint); color: var(--accent); font-weight: 600; }
  & blockquote.intro, & .user_box .intro { background: none; border-color: var(--line); color: var(--soft); }
  & .horizontalOptions ul li a { border-radius: 99px; background: var(--card); color: var(--soft); border-color: var(--line); }
  & .horizontalOptions ul li a:hover { background: var(--tint); color: var(--accent); border-color: var(--accent); }
  & .horizontalOptions ul li.title h2, & .horizontalOptions ul li.title h2 a.l { font-size: 19px; font-weight: 650; background: none; color: var(--ink); }
  & .epDesc { font-size: 15px; line-height: 1.75; }
  & ul.timeline_img .info { overflow-wrap: anywhere; }

  /* ---------- pop-ups, footer, mascot ---------- */
  & #cluetip, & #TB_window, & .prg_popup { color: var(--ink); }
  & #TB_window, & #cluetip-outer, & .cluetip-outer { background: var(--card); border: 1px solid var(--line); border-radius: var(--r); box-shadow: 0 16px 50px rgb(0 0 0 / .28); }
  & #cluetip-inner { background: var(--card); border-radius: 0 0 var(--r) var(--r); }
  & #cluetip h3#cluetip-title { background: var(--accent); color: var(--on-accent); border-radius: var(--r) var(--r) 0 0; }
  & #cluetip h3#cluetip-title a { color: inherit; }
  & #dock .content { background: color-mix(in oklab, var(--card) 88%, transparent); box-shadow: 0 0 0 1px var(--line), 0 4px 18px rgb(0 0 0 / .1); }
  & #footer { background: none; border: 0; border-top: 1px solid var(--line); margin: 30px auto 0; padding: 24px 0 70px; width: auto; max-width: none; color: var(--mute); }
  & #footer #footerLinks, & #footer #footerLinks li { background: none; border: 0; box-shadow: none; }
  & #footer a { color: var(--soft); }
  &:has(.idBadgerNeue .guest) #robot_balloon { display: none; }
  & #robot { transform: scale(.5); transform-origin: right bottom; }

  /* ---------- narrow windows ---------- */
  @media (max-width: 1100px) {
    & #navNeue2 #navMenuNeue > li > a.top, & #navNeue2 #navMenuNeue > li > a.chl { padding: 4px 8px; font-size: 14px; }
    & #columnSubjectHomeB > #columnSubjectInHomeB { flex-direction: column; }
    & #columnSubjectInHomeB #panelInterestWrapper { order: -1; width: 100%; flex: none !important; }
    & .columns > #columnB, & .columns > #columnHomeB, & .columns > #columnSubjectBrowserB, & .columns > #columnInSubjectB, & .columns > #columnEpB, & .columns > #columnTimelineB { flex-basis: 250px !important; width: 250px !important; }
    & .columns > #columnSearchC { flex-basis: 220px; width: 220px; }
    & #featuredItems > li { grid-template-columns: repeat(5, minmax(0, 1fr)); }
    & #featuredItems > li > div:nth-of-type(n + 6) { display: none; }
  }
  @media (max-width: 900px) {
    & .BgmCalendar > ul.large { display: flex; flex-direction: column; align-items: stretch; }
    & .BgmCalendar li.week.bgx-today { order: -1; }
    & .BgmCalendar li.week ul.coverList { display: flex; overflow-x: auto; padding-bottom: 6px; }
    & .BgmCalendar li.week ul.coverList li { flex: 0 0 132px; }
  }
  @media (max-width: 760px) {
    & .columns, & .wrapperNeue.mainXL .columns { flex-direction: column !important; }
    & .columns > * { flex: none !important; width: 100% !important; max-width: none !important; }
    & #featuredItems > li { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    & #featuredItems > li > div:nth-of-type(n) { display: block; }
    & #featuredItems > li > div:nth-of-type(n + 7) { display: none; }
    & #bangumiInfo .infobox > div:first-child { max-width: 200px; margin: 0 auto; }
  }
}
html.bgx.bgx-nomascot #robot { display: none !important; }
@media (prefers-reduced-motion: reduce) { html.bgx * { transition: none !important; } }
`;

// ===============================================================
// Start: before the page is drawn, so the old look doesn't flash
// ===============================================================
const root = document.documentElement;
const style = document.createElement('style');
style.id = 'bgx-style';
style.textContent = CSS;
root.append(style);
root.classList.add('bgx');
if (off.mascot) root.classList.add('bgx-nomascot');

// Bangumi follows Chrome's light/dark by itself, but only once its scripts have loaded. Set it now,
// unless a fixed theme was picked in Bangumi's own settings (个性化).
if (!/(?:^|; )chii_theme_choose=[^;]/.test(document.cookie)) {
  root.dataset.theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

const $ = (s, from = document) => from.querySelector(s);
const $$ = (s, from = document) => [...from.querySelectorAll(s)];
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

// ===============================================================
// The small extras
// ===============================================================
// A show's page: the cover behind the title, its other name, and the main facts under it
function showHeader() {
  const head = $('#headerSubject'), h1 = head && $('h1.nameSingle', head);
  if (!h1) return;
  const img = $('#bangumiInfo img.cover, #subject_inner_info img');
  if (img) {
    const big = img.src.replace(/\/r\/\d+(x\d+)?\/pic/, '/pic').replace(/\/pic\/cover\/[a-z]\//, '/r/400/pic/cover/l/');
    root.style.setProperty('--bgx-cover', `url(${JSON.stringify(big)})`);
    root.classList.add('bgx-cover');
  }
  const a = $('a', h1);
  const other = a && a.title.trim();
  const small = $('small', h1);          // characters already have it there
  if (other && other !== a.textContent.trim() && !(small && small.textContent.includes(other))) h1.append(el('span', 'bgx-other', other));
  if (!head.classList.contains('headerHero')) return;
  if ($('#bangumiInfo img.cover')) root.classList.add('bgx-hero');

  const facts = el('div', 'bgx-facts');
  const score = $('.global_score .number');
  if (score && parseFloat(score.textContent) > 0) facts.append(el('span', 'bgx-score', '★ ' + score.textContent.trim()));
  const want = [[/^话数$/, v => v + ' 话'], [/^(放送开始|上映年度|发售日期|发售日|发行日期|开始)$/, v => v], [/^放送星期$/, v => v], [/^(动画制作|开发|出版社)$/, v => v]];
  const rows = $$('#infobox > li').map(li => {
    const tip = $('.tip', li);
    return tip ? [tip.textContent.replace(/[:：\s]/g, ''), li.textContent.replace(tip.textContent, '').trim()] : ['', ''];
  });
  for (const [name, show] of want) {
    const row = rows.find(r => name.test(r[0]));
    if (row && row[1] && row[1].length < 30) facts.append(el('span', '', show(row[1])));
  }
  if (facts.children.length) h1.append(facts);
}

// A show's page: very long staff rows show three lines until clicked
function longRows() {
  for (const li of $$('#infobox > li:not(.sub_container)')) {
    if (li.textContent.length < 90) continue;
    li.classList.add('bgx-long');
    li.title = '点击展开';
    li.addEventListener('click', e => {
      if (e.target.closest('a')) return;
      li.title = li.classList.toggle('bgx-long') ? '点击展开' : '';
    });
  }
}

// A show's page, signed in: one button that marks the next episode as watched
function nextEpisode() {
  const box = $('.subject_prg');
  if (!box) return;
  const b = el('a', 'bgx-next btnPinkSmall');
  b.href = 'javascript:void(0)';
  const find = () => {
    for (const a of $$('ul.prg_list a.load-epinfo', box)) {
      if (/epBtn(Watched|Drop)/.test(a.className)) continue;
      if (/epBtnNA/.test(a.className)) return null;            // not aired yet
      const mark = document.getElementById(a.id.replace('prg_', 'Watched_'));
      return mark && { mark, n: a.textContent.trim() };
    }
    return null;
  };
  const paint = () => {
    const next = find();
    b.hidden = !next;
    b.style.display = next ? '' : 'none';
    if (next) b.textContent = '看过第 ' + next.n + ' 话';
  };
  b.addEventListener('click', e => { e.preventDefault(); const next = find(); if (next) next.mark.click(); });
  paint();
  box.prepend(b);
  const list = $('ul.prg_list', box);
  if (list) new MutationObserver(paint).observe(list, { subtree: true, attributes: true, attributeFilter: ['class'] });
}

// Front page, signed in: progress bars on your shows
function progressBars() {
  for (const card of $$('#cloumnSubjectInfo .infoWrapper_tv')) {
    const list = $('ul.prg_list', card), grid = $('div.epGird', card);
    if (!list || !grid || $('.bgx-bar', card)) continue;
    const bar = el('div', 'bgx-bar'), fill = el('i');
    bar.append(fill);
    const paint = () => {
      const eps = $$('a.load-epinfo', list);
      const seen = eps.filter(a => /epBtn(Watched|Drop)/.test(a.className)).length;
      fill.style.width = (eps.length ? seen / eps.length * 100 : 0) + '%';
      bar.title = seen + ' / ' + eps.length;
    };
    paint();
    grid.before(bar);
    new MutationObserver(paint).observe(list, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }
  // Bangumi has two layouts here. Start with the one that shows every show as a card; its own
  // buttons still switch, and the choice is then left alone.
  const cards = $('#switchTinyManager');
  try {
    if (cards && !localStorage.getItem('bgx-cards')) {
      localStorage.setItem('bgx-cards', '1');
      if (!$('#prgManagerMain.tinyModeWrapper')) cards.click();
    }
  } catch (e) { /* storage blocked */ }
}

// Front page: names under the covers, and sharper pictures for the small ones
function featured() {
  for (const a of $$('#featuredItems div.mainItem > a')) a.append(el('span', 'bgx-name', a.title));
  for (const a of $$('#featuredItems div.subitem a.grid')) a.style.backgroundImage = a.style.backgroundImage.replace('/r/100x100/', '/r/400/');
  for (const i of $$('.calendarMini img')) i.src = i.src.replace('/r/100x100/', '/r/200/');
}

// This week's shows: point out today (by Bangumi's own date at the top)
function today() {
  const day = $('#header h1 small');
  const m = day && day.textContent.match(/星期[日一二三四五六]/);
  if (!m) return;
  for (const li of $$('.BgmCalendar li.week')) {
    const h = $('dt h3', li);
    if (h && h.textContent.trim() === m[0]) li.classList.add('bgx-today');
  }
}

// "/" puts the cursor in the search box
function searchKey() {
  const box = $('#search_text');
  if (!box) return;
  box.placeholder = '搜索（按 / 键）';
  document.addEventListener('keydown', e => {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (e.target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
    e.preventDefault();
    box.focus();
    box.select();
  });
}

function ready() {
  root.append(style);                    // after Bangumi's own style sheet, so this one wins
  for (const part of [showHeader, longRows, nextEpisode, progressBars, featured, today, searchKey]) {
    try { part(); } catch (e) { console.warn('[Bangumi new look]', part.name, e); }
  }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
else ready();
})();
