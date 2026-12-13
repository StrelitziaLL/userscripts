# GiriGiri Faster Video Control Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a live settings panel, opened from a draggable round button, to `girigiri/girigiri-fast-video.user.js`.

**Architecture:** One userscript file, three sections: settings (stored in the site's localStorage, applied live), the existing download engine (now reading settings live and reporting stats), and the panel UI (shadow DOM, themed from the site's `html.dark` class). Tests run the real script file inside jsdom with Node's built-in test runner.

**Tech Stack:** Vanilla JS userscript (Violentmonkey), Node 20+ `node:test`, `jsdom`.

**Spec:** `docs/superpowers/specs/2026-12-12-girigiri-fast-video-panel-design.md`

## Global Constraints

- Same file, `@version 1.3`; keep `@updateURL`/`@downloadURL` unchanged. No `@author` line.
- Header: `@grant GM_registerMenuCommand`, `@grant unsafeWindow`, `@inject-into page`, `@run-at document-start`, `@match *://ani.girigirilove.com/*`.
- All page objects through `const W = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;` (XHR prototype, fetch, localStorage, document).
- Settings key `ggFastVideo.settings` in `W.localStorage`, JSON.
- Stops and defaults (verbatim from spec): connections 4/8/16/32/64 (32); buffer ahead 30/60/120/180/300 s (180); fast start 15/30/60/90 s (60), never more than buffer ahead; part size 512 KB/1/2/4 MB (1 MB); round button on; debug off; speed-up on.
- Colors: light card #fff, bg #f8f9fc, border #e6e8f0, muted #6b6f83, primary #ef4470; dark card #1e1e1e, raised #242424, border #333, muted #a3a3a3, primary #d9325c; radius .75rem; font "Noto Sans Variable", sans-serif. Text #252738 light / #ededed dark.
- Button and panel only on paths starting `/play/`. Menu command text: `Open Faster Video panel`.
- Panel copy (exact): title `Faster Video`; rows `Downloads at once`, `Buffer ahead`, `Fast start`, `Part size`, `Round button`, `Debug log (console)`; button `Restore defaults`.
- Repo is kept to scripts only: `tests/` and `docs/superpowers/` are deleted after the final version is pushed (Task 4).

## Review Focus

1. Site navigates client-side from home/detail to `/play/...`: the button must appear without a reload, and disappear when leaving. (Task 3 test `appears after client-side navigation`.)
2. Lowering "Downloads at once" while more are running: no new download starts until active < new limit, and the counter never goes negative. (Task 2 test `lowering connections drains without going negative`.)
3. Lowering buffer ahead below fast start: fast start clamps down and the slider shows the clamped value. (Task 1 test `fast start clamps to buffer ahead`; Task 3 test `fast start slider follows clamp`.)
4. Stored settings from an older/hand-edited value (bad JSON, off-stop numbers, missing keys): fall back per key to the nearest stop or default. (Task 1 test `normalize repairs bad values`.)
5. Button dragged near an edge, then the window shrinks: it stays fully on screen. (Task 3 test `button stays inside viewport after resize`.)

---

### Task 1: Test harness and live settings

**Files:**
- Create: `tests/girigiri-fast-video/package.json` (devDependency `jsdom`, script `"test": "node --test"`)
- Create: `tests/girigiri-fast-video/load.js`
- Create: `tests/girigiri-fast-video/settings.test.js`
- Modify: `girigiri/girigiri-fast-video.user.js`

**Interfaces:**
- Produces (test helper) `load({ url = 'https://ani.girigirilove.com/play/1?sourceIndex=0&episodeIndex=0', stored } = {}) -> { window, api, menu: [] }`: builds a JSDOM at `url` (`runScripts: 'outside-only'`, `pretendToBeVisual: true`), seeds `localStorage['ggFastVideo.settings'] = stored` if given, defines `unsafeWindow = window`, `GM_registerMenuCommand = (name, fn) => menu.push({ name, fn })`, a stub `window.fetch`, then `window.eval(fileText)`. `api = window.__ggFastVideo`.
- Produces in script, exposed on `W.__ggFastVideo` (replacing today's stats object):
  - `DEFAULTS` (frozen): `{ enabled: true, connections: 32, aheadSeconds: 180, firstSeconds: 60, partBytes: 1048576, button: true, debug: false, buttonX: null, buttonY: null }`
  - `STOPS`: `{ connections: [4,8,16,32,64], aheadSeconds: [30,60,120,180,300], firstSeconds: [15,30,60,90], partBytes: [524288,1048576,2097152,4194304] }`
  - `normalize(raw: any) -> Settings`
  - `settings` getter -> current Settings
  - `update(patch: Partial<Settings>) -> Settings`: normalize merged, save, notify
  - `reset() -> Settings`: defaults, but keeps `buttonX/buttonY`
  - `onChange(fn: (s: Settings) => void) -> () => void`
  - `stats`: `{ served, fallback, prefetched, bytes }` (existing counters, kept)

- [ ] **Step 1: Write failing tests in `settings.test.js`**
  - `defaults when nothing stored`: `api.settings` deepEquals `api.DEFAULTS`.
  - `normalize repairs bad values`: stored `'{bad'` -> defaults; stored `{connections: 20, aheadSeconds: 'x', partBytes: 3000000}` -> `connections 16` (nearest stop), `aheadSeconds 180`, `partBytes 2097152`; unknown keys dropped; `buttonX: 2` -> `null` (must be 0..1).
  - `fast start clamps to buffer ahead`: `update({ aheadSeconds: 30 })` -> `firstSeconds === 30`; `update({ firstSeconds: 90 })` with ahead 60 -> `60`.
  - `update saves and notifies`: `onChange` spy called once with new settings; `JSON.parse(localStorage[...]).connections === 8` after `update({connections: 8})`.
  - `other tab change applies`: set localStorage and dispatch `StorageEvent('storage', { key: 'ggFastVideo.settings', newValue })` -> `api.settings.connections` updated and `onChange` fired.
  - `reset keeps button position`.

- [ ] **Step 2: Run** `cd tests/girigiri-fast-video && npm install && npm test` — Expected: FAIL (`api.DEFAULTS` undefined).

- [ ] **Step 3: Implement the settings section at the top of the script.** Nearest stop = smallest absolute difference (ties to the lower stop). `firstSeconds` value after normalizing = largest stop ≤ `aheadSeconds` when it exceeds it (30 when ahead is 30 → 30 is not a stop of firstSeconds; allow the clamp result to equal `aheadSeconds` exactly — firstSeconds is "min(stopValue, aheadSeconds)"). `DEBUG` constant replaced by `settings.debug` inside `log`. Storage errors (private mode) are swallowed; settings still work in memory.

- [ ] **Step 4: Run** `npm test` — Expected: all settings tests PASS.

- [ ] **Step 5: Commit** `git add -- tests/girigiri-fast-video girigiri/girigiri-fast-video.user.js && git commit -m "GiriGiri fast video: live settings"`

### Task 2: Download engine reads settings live, off switch, live stats

**Files:**
- Modify: `girigiri/girigiri-fast-video.user.js`
- Create: `tests/girigiri-fast-video/engine.test.js`

**Interfaces:**
- Consumes: Task 1 `api.settings`, `api.update`, `api.onChange`, `load()`.
- Produces on `api`:
  - `status() -> { active: number, queued: number, bytesPerSecond: number, readyAhead: number }` — `readyAhead` seconds = (video buffered range end containing `currentTime` minus `currentTime`, 0 if none or no `<video>`) + summed `dur` of consecutive finished cached segments after the last segment handed to the player.
  - `_addPlaylist(url, text)` and `_prefetchAfter(url)` exposed for tests (existing functions).
- Behavior changes: `MAX_CONNECTIONS`, `AHEAD_SECONDS`, `FIRST_SECONDS`, `CHUNK` constants become reads of `settings` at use time. `onChange` → if connections rose, start waiting downloads up to the new limit; if `enabled` became false, abort and clear every cached download not already handed to a player XHR (served-in-flight ones finish). `XHR.send` passes straight to the real send when `!settings.enabled`. `bytesPerSecond` = bytes received in the last 2 s / 2, counted as each part's body arrives.

- [ ] **Step 1: Write failing tests in `engine.test.js`** (fetch stub records `{url, range}` and resolves on demand; playlist fixture: 40 segments of 6 s at `https://ani.girigirilove.com/v/seg{i}.ts`)
  - `prefetch follows buffer ahead`: `update({ aheadSeconds: 60, firstSeconds: 30 })`, `_prefetchAfter(seg0)` -> requested segments are exactly seg1..seg5 (30 s) first; after resolving them, seg6..seg10 (to 60 s).
  - `part size used in Range`: `update({ partBytes: 524288 })` -> first request header `bytes=0-524287`.
  - `connection limit live`: `update({ connections: 4 })`, prefetch -> 4 in flight; `update({ connections: 8 })` -> 8 in flight without any download finishing.
  - `lowering connections drains without going negative`: 8 running, set 4, resolve 6 -> `status().active` goes 8→…→2 with no new starts until active < 4; never < 0.
  - `off passes to the player`: `update({ enabled: false })`; open+send an arraybuffer XHR for seg3 -> real send called (spy on saved prototype send), no stub fetch.
  - `turning off drops prefetched downloads`: after prefetch, `update({ enabled: false })` -> every pending stub request's signal is aborted.
  - `status reports speed`: resolve 2 MB within the window -> `bytesPerSecond` ≈ 1048576 (±10%), using fake timers (`mock.timers`).

- [ ] **Step 2: Run** `npm test` — Expected: engine tests FAIL.
- [ ] **Step 3: Implement** as described in Interfaces; `release()` must start as many waiting downloads as `limit - active` allows, and never decrement below 0.
- [ ] **Step 4: Run** `npm test` — Expected: all PASS.
- [ ] **Step 5: Commit** `git commit -m "GiriGiri fast video: engine follows settings, on/off, status" -- girigiri tests`

### Task 3: Round button and panel

**Files:**
- Modify: `girigiri/girigiri-fast-video.user.js`
- Create: `tests/girigiri-fast-video/panel.test.js`

**Interfaces:**
- Consumes: Task 1 settings API, Task 2 `api.status()`.
- Produces: `api.openPanel()`, `api.closePanel()`. DOM: one host element `#gg-fast-video` appended to `document.body` with an open shadow root (tests query `host.shadowRoot`). Inside: `button.gg-fab` (aria-label `Faster Video settings`), `section.gg-panel[role=dialog][aria-label="Faster Video"]` with `hidden` when closed; inputs `#gg-enabled`, `#gg-connections`, `#gg-ahead`, `#gg-first`, `#gg-part` (type range, value = stop index), `#gg-button`, `#gg-debug` (checkbox), `button.gg-reset`; status nodes `.gg-active`, `.gg-speed`, `.gg-ready`. Host carries `data-theme="dark"|"light"`.
- Display formats: speed `0 KB/s` under 1 MB/s else `4.8 MB/s`; ready `2:40 ready ahead`; slider labels `32`, `3 min`/`30 s`, `1 min`/`15 s`, `512 KB`/`1 MB`.

- [ ] **Step 1: Write failing tests in `panel.test.js`**
  - `button only on play pages`: `load({ url: '.../home' })` -> no `#gg-fast-video` after `DOMContentLoaded`; default url -> host present, `.gg-fab` visible.
  - `appears after client-side navigation`: from `/home`, `history.pushState({}, '', '/play/5')` -> host present (allow one animation frame/interval tick); `pushState` to `/detail/5` -> host removed or hidden; `popstate` handled the same.
  - `click opens and Escape closes`: click fab -> panel not hidden, focus inside panel; keydown Escape -> hidden.
  - `keys stay in the panel`: a `keydown` listener on `document` does not receive `ArrowRight`/space dispatched on `#gg-connections` (stopPropagation in the shadow root), but Escape closes.
  - `slider saves`: set `#gg-connections` value to index 1 and dispatch `input` -> `api.settings.connections === 8`, label shows `8`.
  - `fast start slider follows clamp`: set ahead to index 0 (30 s) -> `#gg-first` label `30 s`.
  - `theme follows site`: `document.documentElement.classList.add('dark')` -> host `data-theme` becomes `dark` after MutationObserver tick; remove -> `light`.
  - `round button switch hides`: uncheck `#gg-button` -> fab hidden, `api.settings.button === false`, panel stays open; reload with that stored -> fab hidden; menu has `Open Faster Video panel` and calling it opens the panel.
  - `restore defaults`: change two settings, click reset -> `api.settings` equals defaults (button position kept) and inputs reflect them.
  - `status refreshes while open`: stub `api.status` values -> `.gg-speed` text `4.8 MB/s`, `.gg-ready` `2:40 ready ahead` after one 1 s tick (`mock.timers`); no refresh timer while closed.
  - `button stays inside viewport after resize`: `update({ buttonX: 1, buttonY: 1 })`, set `innerWidth/innerHeight` smaller, dispatch `resize` -> fab rect within viewport.
  - `drag saves position`: pointerdown/move/up on fab by 100 px -> `buttonX/buttonY` saved as fractions; a drag of > 4 px does not open the panel.

- [ ] **Step 2: Run** `npm test` — Expected: panel tests FAIL.
- [ ] **Step 3: Implement the panel section.** Mount on `DOMContentLoaded` (script runs at document-start). Detect navigation by wrapping `history.pushState/replaceState` and listening to `popstate`. Panel is 300 px wide card, opens above/left of the fab and flips to stay on screen; switches are pill toggles in primary color; sliders' filled track in primary. All CSS lives in the shadow root, with the light/dark variables from Global Constraints on `:host([data-theme=...])`. Status refresh every 1 s only while open. Register the menu command once.
- [ ] **Step 4: Run** `npm test` — Expected: all PASS.
- [ ] **Step 5: Commit** `git commit -m "GiriGiri fast video: round button and settings panel" -- girigiri tests`

### Task 4: Release

**Files:**
- Modify: `girigiri/girigiri-fast-video.user.js` (header: `@version 1.3`, grants/inject-into per Global Constraints, `@description` mentions the panel; top comment gets a "1.3 changes" note)
- Modify: `README.md` (GiriGiri Faster Video row: add "Has a settings panel from a round button on episode pages")

- [ ] **Step 1:** `npm test` — Expected: all PASS. `node --check girigiri/girigiri-fast-video.user.js` — Expected: no output.
- [ ] **Step 2: Real-site check** in the browser pane on the user's computer: open a `/play/...` page, inject the script text through the page (after reload, before play) and confirm: fab shows, panel opens, both themes look right via the site's Appearance button, `.ts` segments are served (`__ggFastVideo.stats.served > 0`) and status shows non-zero speed. Screenshot light and dark for the user.
- [ ] **Step 3: Commit** `git commit -m "GiriGiri fast video 1.3: settings panel" -- girigiri README.md`
- [ ] **Step 4: Hand off and clean up:** remove `tests/` and `docs/superpowers/` in a final commit, then bundle the commits for the user's computer to push to main (cloud can't push).
