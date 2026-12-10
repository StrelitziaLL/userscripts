# Brightspace Instant Dim Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Large SVG drawings on Brightspace are dim from their first painted frame and small icons are never painted dim.

**Architecture:** A constructed stylesheet dims every candidate drawing by default and is attached to the document and every shadow root. A MutationObserver finds candidates (page and shadow roots); a ResizeObserver, which runs after layout and before paint, marks small ones `data-bdm-keep`. Replaces the 2-second scan.

**Tech Stack:** Violentmonkey userscript (plain JS, page world), Dark Reader 4.9.135 (unchanged), Playwright 1.63 + system Chrome for the test.

**Spec:** `docs/superpowers/specs/2026-12-10-brightspace-instant-dim-design.md`

## Global Constraints
- Threshold stays `MIN_WIDTH = 120`, `MIN_HEIGHT = 60`; dim filter stays `brightness(0.6) saturate(0.5)`.
- Candidates: `<svg>` not inside another `<svg>`; `<img>` whose src is `.svg` (also with `?`/`#`) or `data:image/svg`.
- `img[src*="notifications/icons/" i]` keeps its own white-tick filter and is never default-dimmed.
- `@version` 1.6 → 1.7, changelog line at the top of the comment block, no `@author`.
- No change in light mode.

## Review Focus
- An `<img>` SVG that is 0x0 until it loads, then large: must be dim on its first visible frame (test: `late-img`).
- A component that assigns `shadowRoot.adoptedStyleSheets = [...]` after `attachShadow` (Lit does): default-dim must survive (test: `lit-like`).
- A drawing that grows from icon size to large after insertion: flips to dim before paint (test: `grows`).
- Mode Off: nothing dimmed (test: light run).
- Closed shadow roots: handled because `attachShadow` is wrapped (test: `closed-root`).

---

### Task 1: Frame-accurate test harness (RED against 1.6)

**Files:**
- Create: `brightspace/tests/mock.html`, `brightspace/tests/dim-test.mjs`

**Interfaces:**
- Produces: `node brightspace/tests/dim-test.mjs` exits 0 on pass, 1 on fail, printing each violation as `<id> frame <n>: <bright|dim>`.

- [ ] **Step 1: Write the harness.** `dim-test.mjs` serves `mock.html` via `page.route`, stubs `GM_*` and `window.DarkReader` (enable/disable/setFetchMethod no-ops) with `addInitScript`, then injects the userscript body with `addInitScript` (document-start). Chrome via `channel: 'chrome'`, `colorScheme: 'dark'`, mode `always`; a second run with mode `off`.
- [ ] **Step 2: Mock page.** Inserts, from `requestAnimationFrame` callbacks and timers: `big-svg` (300x150 inline), `icon-svg` (18x18), `big-in-shadow` and `icon-in-shadow` (open root), `closed-root` (big, closed root), `lit-like` (root that assigns `adoptedStyleSheets` after attaching), `late-img` (`<img>` of a 400x200 data-SVG set from a timer), `grows` (svg 18x18, resized to 300x150 two frames later). At the start of every rAF it records, per id, `getComputedStyle(el).filter !== 'none'` and size, for 60 frames.
- [ ] **Step 3: Assertions.** Dark run: every record with size ≥120x60 is dimmed, every record smaller is not. Light run: nothing dimmed.
- [ ] **Step 4: Run against 1.6.** `node brightspace/tests/dim-test.mjs` → FAIL (big drawings recorded bright).
- [ ] **Step 5: Commit** `Add a frame-by-frame test for Brightspace picture dimming`.

### Task 2: Default-dim stylesheet + observers (GREEN)

**Files:**
- Modify: `brightspace/brightspace-dark-mode.user.js` (header, changelog, CSS block, "other drawings" section, `apply()`)

**Interfaces:**
- Consumes: Task 1 command.
- Produces: `dimSheet: CSSStyleSheet` (`disabled = !on` in `apply()`), `watchRoot(root: Document|ShadowRoot)`, `isDrawing(el): boolean`.

- [ ] **Step 1:** Remove `markDrawings`/`scanDrawings`/`setInterval` and the `[data-bdm-dim]` selector from `CSS`.
- [ ] **Step 2:** Build `dimSheet` with the default-dim rule (candidates, `:not([data-bdm-keep])`, excluding notification icons), disabled until dark. Attach to `document` and every shadow root; wrap `Element.prototype.attachShadow` and the `adoptedStyleSheets` setters on `Document.prototype`/`ShadowRoot.prototype` to re-append it when missing.
- [ ] **Step 3:** `watchRoot` observes `childList, subtree, attributes (src)` and passes candidates (including existing ones) to one ResizeObserver; its callback toggles `data-bdm-keep` by `getBoundingClientRect()` against the threshold. Call `watchRoot(document)` at start and on every new shadow root.
- [ ] **Step 4:** Version 1.7 + changelog line. Run `node brightspace/tests/dim-test.mjs` → PASS both runs.
- [ ] **Step 5: Commit** `Brightspace dark mode 1.7: pictures are dim from the first frame`.
