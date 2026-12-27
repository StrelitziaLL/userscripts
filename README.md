# userscripts

My Violentmonkey userscripts, one folder per site. Click a script's **Install** link with
Violentmonkey installed and it will offer to install it; after that it updates itself from this repo.

## Google (`google/`)

| Script | What it does | Install |
|---|---|---|
| Google Dark Mode (Gmail, Chat, Meet) | Dark mode for Gmail, Google Chat and Meet (account switcher, apps menu and Gmail's Calendar, Keep, Tasks and Contacts side panel included) that follows Chrome's light/dark setting | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/google/google-dark-mode.user.js) |

## NYU Brightspace (`brightspace/`)

| Script | What it does | Install |
|---|---|---|
| NYU Brightspace Dark Mode | Dark mode for every page of brightspace.nyu.edu, including its menus, cards and course content; follows Chrome's light/dark setting | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/brightspace/brightspace-dark-mode.user.js) |

## NYU Albert (`nyu albert/`)

| Script | What it does | Install |
|---|---|---|
| NYU Albert Dark Mode | Dark mode for Albert (sign-in page, student portal, course search and enrollment) and the new class search; follows Chrome's light/dark setting and changes colours only | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/nyu%20albert/albert-dark-mode.user.js) |

## Bilibili (`bilibili/`)

| Script | What it does | Install |
|---|---|---|
| Bilibili: follow Chrome dark mode | Switches Bilibili's own dark mode on and off with Chrome | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili-dark-mode.user.js) |
| Bilibili: open in same tab | Bilibili links open in the current tab | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili-same-tab.user.js) |
| Bilibili Thread Ripper | Bilibili videos load faster outside China by downloading each piece over several connections at once. English version, based on [Bilibili 线程撕裂者](https://github.com/MrTangLuyao/Bilibili-thread-ripper) by MrTangLuyao (MIT) | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili-thread-ripper.user.js) |

## GiriGiri (`girigiri/`)

| Script | What it does | Install |
|---|---|---|
| GiriGiri (Ad & Popup Blocker) | Blocks pop-unders, redirect ads and outside ad scripts on ani.girigirilove.com | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-adblock.user.js) |
| GiriGiri (Region Check Blocker) | Skips the region redirect on ani.girigirilove.com | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-region-check-blocker.user.js) |
| GiriGiri (Open in Same Tab) | GiriGiri links open in the current tab | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-same-tab.user.js) |
| GiriGiri (Faster Video Loading) | Videos on ani.girigirilove.com buffer faster: downloads the next pieces of the video in parallel, like Bilibili Thread Ripper. A round button on episode pages opens a settings panel (on/off, downloads at once, buffer ahead, live speed) | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-fast-video.user.js) |
| GiriGiri (Skip Openings) | Skips the opening song of each episode. It looks the opening up in the public AniSkip list and confirms it by sound, or finds it by sound alone (the same song in two episodes), and does nothing when there isn't one. For the lookup, the show's title goes to anilist.co and its number and episode to aniskip.com. Every skip shows an Undo button; the Violentmonkey menu turns automatic skipping on and off | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-skip-opening.user.js) |
| GiriGiri (Watch Offline) | A download button on every episode, plus "Download all". Episodes are saved as .mp4 files in a folder you choose, to watch in any video player with or without internet. In Chinese like the site, and follows its 繁中 / 简中 button. The 已下載 (Downloaded) button at the top of the site shows what is downloading and what is saved. Downloads carry on where they stopped. Files that are not a normal video are refused. Needs Chrome or Edge | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri-offline.user.js) |

## HLTV (`hltv/`)

| Script | What it does | Install |
|---|---|---|
| HLTV (Ad Remover) | Removes the ads on hltv.org (banners, sidebar and in-article ads, the clickable background skin, sticky footer ads, betting/odds promos, sponsor slots) by hiding them only, so matches, the live scorebot, news, forums, stats, login and comments keep working. Also stretches the page to the full window width instead of leaving dark bands at the sides | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/hltv/hltv-adblock.user.js) |
| HLTV (New Look) | A new design for hltv.org: today's matches and results in a strip across the top, big stories next to a clean list of headlines, rankings, events and forum in side panels, larger text and new colours on every page, for both the day and night theme. Works with or without the Ad Remover; the gear in the top bar turns it off | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/hltv/hltv-redesign.user.js) |

## Releasing a change

1. Edit the `.user.js` file in its site folder.
2. Raise its `@version` (for example 1.2 → 1.3). Without a higher version, Violentmonkey won't update.
3. Commit and push.

A new script goes in its site's folder (make one for a new site), and its `@updateURL` and
`@downloadURL` must include the folder, for example
`https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/google/google-dark-mode.user.js`.
Don't move or rename a script once it's installed: Violentmonkey checks the old address and
stops updating if nothing is there.

If a script installed before the move to folders stops updating, install it again from its
link above; that replaces the old copy and keeps its settings.
