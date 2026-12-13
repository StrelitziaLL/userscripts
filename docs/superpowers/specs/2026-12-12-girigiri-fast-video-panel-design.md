# GiriGiri Faster Video: control panel (design)

Approved by Linze in chat, 2026-12-12.

## Intent
GiriGiri (Faster Video Loading) has all its settings fixed in code and nothing on screen.
Linze wants a panel, like the one Bilibili Thread Ripper has, to see what the script is doing and
tune it (for example more connections when it still stalls, a shorter buffer to save memory)
without editing the script.

## Goals
- A round floating button on episode pages that opens a settings panel.
- The panel has its own design matching the GiriGiri site, in light and dark.
- Full control over the knobs the script already has, plus a live status readout.
- A switch that hides the round button.

## Non-goals
- Copying Thread Ripper's look.
- New download behavior (auto connection count, stall retries): option B, declined in favor of A.
- A separate theme toggle in the panel.

## Approaches
- **A. Panel over existing knobs** (picked): on/off, connections, buffer ahead, fast start, part size,
  debug log, live status. Download logic only changes to read settings live.
- **B. A plus Thread Ripper's automatic behavior** (auto connections, stall retry): closer to Thread
  Ripper but changes how videos download and needs more testing. Not picked.
- Copying Thread Ripper's panel look: Linze asked for an original design instead.

## Design
**Round button.** Small pink circle (site primary color), bottom-right of `/play/...` pages only.
Draggable; position remembered. Click opens the panel next to it. Hidden when the "Round button"
switch is off; the panel can then be opened from the Violentmonkey menu ("Open Faster Video panel").

**Panel contents**
- Header: "Faster Video" + on/off switch for the speed-up.
- Status: downloads running, current speed, seconds buffered ahead of the playhead.
- Sliders with stops:
  - Downloads at once: 4 / 8 / 16 / 32 / 64 (default 32)
  - Buffer ahead: 30 s / 1 / 2 / 3 / 5 min (default 3 min)
  - Fast start: 15 / 30 / 60 / 90 s (default 60 s), never more than buffer ahead
  - Part size: 512 KB / 1 / 2 / 4 MB (default 1 MB)
- Switches: Round button (default on), Debug log in console (default off).
- Restore defaults.

**Look.** Uses the site's theme values: light card #fff, bg #f8f9fc, border #e6e8f0, muted text
#6b6f83, primary #ef4470; dark card #1e1e1e/#242424, border #333, muted text #a3a3a3, primary
#d9325c; radius .75rem; "Noto Sans Variable". Light/dark follows the site's own Appearance
setting (`html.dark` class), watched live.

**Behavior.** Changes apply immediately and are saved across tabs. Turning the speed-up off stops
handling new segments; the player loads normally from then on. Version goes to 1.3, same file.

## Constraints
- Must run at document-start before the player (unchanged); the panel UI waits for the body.
- The panel must not leak keystrokes to the player's keyboard shortcuts while focused.

## Left to the builder
Storage mechanism, exact layout spacing, how speed is measured, panel placement relative to button.
