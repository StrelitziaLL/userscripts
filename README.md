# userscripts

My Violentmonkey userscripts. Click a script's **Install** link with Violentmonkey
installed and it will offer to install it; after that it updates itself from this repo.

| Script | What it does | Install |
|---|---|---|
| Google Dark Mode (Gmail, Chat, Meet) | Dark mode for Gmail, Google Chat and Meet that follows Chrome's light/dark setting | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/google-dark-mode.user.js) |
| NYU Brightspace Dark Mode | Dark mode for every page of brightspace.nyu.edu, including its menus, cards and course content; follows Chrome's light/dark setting | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/brightspace-dark-mode.user.js) |
| Bilibili: follow Chrome dark mode | Switches Bilibili's own dark mode on and off with Chrome | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili-dark-mode.user.js) |
| Bilibili: open in same tab | Bilibili links open in the current tab | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/bilibili-same-tab.user.js) |
| GiriGiri (Ad & Popup Blocker) | Blocks pop-unders, redirect ads and outside ad scripts on ani.girigirilove.com | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri-adblock.user.js) |
| GiriGiri (Region Check Blocker) | Skips the region redirect on ani.girigirilove.com | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri-region-check-blocker.user.js) |
| GiriGiri (Open in Same Tab) | GiriGiri links open in the current tab | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri-same-tab.user.js) |
| GiriGiri (Faster Video Loading) | Videos on ani.girigirilove.com buffer faster: downloads the next pieces of the video in parallel, like Bilibili Thread Ripper | [Install](https://raw.githubusercontent.com/StrelitziaLL/userscripts/main/girigiri-fast-video.user.js) |

## Releasing a change

1. Edit the `.user.js` file.
2. Raise its `@version` (for example 1.2 → 1.3). Without a higher version, Violentmonkey won't update.
3. Commit and push.
