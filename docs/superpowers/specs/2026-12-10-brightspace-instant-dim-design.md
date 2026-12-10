# Brightspace Dark Mode: dim pictures with no delay (design)

Approved by Linze, 2026-12-10.

## Why
On a new Brightspace page or sub-page (embedded frame), some large drawings (Work To Do
pictures and the like) show at full brightness for a few seconds before they dim. Cause:
`brightspace-dark-mode.user.js` 1.6 marks drawings from a `setInterval` scan every 2 s, and
the first scan runs at document-start before anything has loaded.

## Goals
- Large drawings (inline `<svg>` that isn't inside another svg, or an `<img>` showing an SVG)
  of at least 120 x 60 px are dim (`brightness(0.6) saturate(0.5)`) from the first painted frame,
  on the page, in embedded frames and inside web components (shadow DOM).
- Drawings smaller than that (icons, the NYU logo) are never painted dim, not even for a frame.
- Light mode (mode Off, or Follow while Chrome is light) looks exactly as before.

## Non-goals
- Photos and video (not SVG) stay untouched, as now.
- Dark Reader's own speed at darkening the page is out of scope.

## Anti-goals
- A visible flicker in either direction (bright-then-dim, or icon dim-then-normal).

## Approaches considered
1. Watch the page and dim drawings as they appear (MutationObserver). Fast, but a drawing can be
   painted bright for one frame before it's measured. Rejected: Linze wants no flicker at all.
2. Dim every drawing by default, brighten the icons. No bright frame, but icons could show dim.
3. **Chosen:** 2, with the measuring done in a ResizeObserver, which runs after layout and before
   paint, so icons are put back to normal before their first frame.

## Design
- A constructed stylesheet holds the default-dim rule for every candidate drawing not marked
  `data-bdm-keep`. It is attached to the document and to every shadow root (by wrapping
  `attachShadow` and the `adoptedStyleSheets` setter so component frameworks such as Lit can't
  drop it). It is `disabled` whenever the page is light.
- A MutationObserver on the document and on every shadow root finds new candidates and hands them
  to one ResizeObserver. Its callback sets `data-bdm-keep` on candidates smaller than 120 x 60 and
  removes it from larger ones.
- The 2-second scan goes away. Version 1.7, with a changelog line.
- Tested on a mock page in headless Chrome with a stand-in for Dark Reader; the real-site check
  is Linze's.
