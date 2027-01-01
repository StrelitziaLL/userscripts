# userscripts

My Violentmonkey userscripts, one script per site. Click a script's **Install** link with
Violentmonkey installed and it will offer to install it; after that it updates itself from this repo.

The GiriGiri, Bilibili, Bangumi and HLTV scripts do several things each. Every part has an on/off switch: click
the Violentmonkey icon while you're on the site.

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

[Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili/bilibili.user.js)

| Part | What it does |
|---|---|
| Dark mode | Switches Bilibili's own dark mode on and off with Chrome |
| Same tab | Bilibili links open in the current tab |
| Thread Ripper | Videos load faster outside China by downloading each piece over several connections at once. English version, based on [Bilibili 线程撕裂者](https://github.com/MrTangLuyao/Bilibili-thread-ripper) by MrTangLuyao (MIT) |

## GiriGiri (`girigiri/`)

[Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri/girigiri.user.js)

Its text is in Chinese like the site, and follows the site's 繁中 / 简中 button.

| Part | What it does |
|---|---|
| 封鎖廣告與彈出視窗 (ads) | Blocks pop-unders, redirect ads and outside ad scripts |
| 略過地區限制 (region) | Skips the region redirect |
| 在同一個分頁開啟連結 (same tab) | Links open in the current tab |
| 影片加速 (faster video) | Downloads the next pieces of the video in parallel, like Bilibili Thread Ripper. Older shows, which are one big file per episode, start sooner, and the next episode is made ready while you watch. A round button on episode pages opens a settings panel (on/off, downloads at once, buffer ahead, live speed) |
| 跳過片頭 (skip openings) | Skips the opening song of each episode. It looks the opening up in the public AniSkip list and confirms it by sound, or finds it by sound alone (the same song in two episodes), and does nothing when there isn't one. For the lookup, the show's title goes to anilist.co and its number and episode to aniskip.com. Every skip shows an undo button |
| 下載劇集 (watch offline) | A download button on every episode, plus "Download all". Episodes are saved as .mp4 files in a folder you choose, to watch in any video player with or without internet. The 已下載 (Downloaded) button at the top of the site shows what is downloading and what is saved. Downloads carry on where they stopped. Files that are not a normal video are refused. Needs Chrome or Edge |

## Bangumi (`bangumi/`)

[Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bangumi/bangumi.user.js)

| Part | What it does |
|---|---|
| New look | A modern design for every page of bgm.tv (also bangumi.tv and chii.in): big covers and short titles first, with filters, details and long lists one click or hover away, today marked in the weekly schedule, one button to mark the next episode as watched, and `/` to search. Light and dark follow Chrome, and the theme colour picked in Bangumi's own settings is kept |
| Mascot | Bangumi 娘 in the corner, smaller than before. Switch off to hide her |

## HLTV (`hltv/`)

[Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/hltv/hltv.user.js)

| Part | What it does |
|---|---|
| Remove ads | Hides the ads on hltv.org (banners, sidebar and in-article ads, the clickable background skin, sticky footer ads, betting/odds promos, sponsor slots), so matches, the live scorebot, news, forums, stats, login and comments keep working. Also lays the page out in readable, window-sized columns |
| New look | A new design: today's matches and results in a strip across the top, big stories next to a clean list of headlines, rankings, events and forum in side panels, larger text and new colours on every page, for both the day and night theme. The gear in the top bar also turns it off |

## Moving from the separate scripts

GiriGiri, Bilibili and HLTV used to be 11 separate scripts. Install the new one for a site, then remove
its old ones in Violentmonkey, or everything runs twice. Settings and unfinished downloads carry over;
for Thread Ripper's settings, open www.bilibili.com once before you change anything in them. The old
scripts get no more updates.

## Releasing a change

1. Edit the `.user.js` file in its site folder.
2. Raise its `@version` (for example 1.2 → 1.3). Without a higher version, Violentmonkey won't update.
3. Commit and push.

A new feature goes into its site's script. A script for a new site gets its own folder, and its `@updateURL` and
`@downloadURL` must include the folder, for example
`https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/google/google-dark-mode.user.js`.
Don't move or rename a script once it's installed: Violentmonkey checks the old address and
stops updating if nothing is there.

If a Google, Brightspace or Albert script installed before the move to folders stops updating,
install it again from its link above; that replaces the old copy and keeps its settings.
