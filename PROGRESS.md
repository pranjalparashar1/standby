# StandBy — Project Progress

## Current State
- **Repo**: `https://github.com/pranjalparashar1/standby` (default branch: `main`)
- **Live URL**: `https://pranjalparashar1.github.io/standby/`
- **Latest Release**: automatic updates — installed Home Screen copies update themselves after each deploy (no more removing and re-adding the app)

## Next Steps
1. **[User]** Close StandBy fully once (swipe it away) and reopen it to pick up the auto-update code; after that, new deploys arrive on their own.
2. **[Next Build]** Segment daily cumulative time by task/category.

## Working Rules
- **Auto-Merge on Green CI**: Branch from `origin/main`, open PR, wait for `ci.yml` to pass, squash-merge automatically, and verify Pages deploy.
- **Layout guardrails (landscape timer)**: The buttons keep a fixed size and the readout takes the rest of the row (`flex: 1 1 0; min-width: 0`). The digits SVG is `width: 100%` with only a `max-height`, so it scales down to fit. Never give the digits a fixed `height` plus a `vw` cap, and never size buttons, padding and digits separately so they can add up to more than the screen width. On a 852×393 iPhone in landscape (59px side safe areas) the readout gets about 460px.
- **Automatic updates**: `pages.yml` stamps the commit SHA into `sw.js` (`__BUILD__`) on every deploy, which makes installed copies install the new service worker; `app.js` then reloads into it once no timer is on screen. Never bump a cache version by hand, and keep `__BUILD__` in `sw.js`. Same idea as Owl (vite-plugin-pwa `registerType: 'autoUpdate'`), written by hand because this repo has no build step.
- **Icon & Industrial Design Craft**: One bold shape in hand-written SVG (no text, gradients, sparkles, or 3D), full-bleed solid square background (no transparency), ~60% canvas centered by eye, two colors at most (app's own palette), export `180x180` (`apple-touch-icon`) plus `192x192` and `512x512` in manifest.

## Changelog
- **2026-12-18** (`claude/project-thread-vq0t83`, auto-update): Added automatic updates. The deploy stamps the commit into `sw.js`; the app checks for a new version on launch, when it returns to the foreground, and every 30 minutes on the setup screen, then reloads quietly once no timer is running. The service worker now revalidates files with the server instead of the HTTP cache.
- **2026-12-18** (`claude/project-thread-vq0t83`): Fixed the landscape timer running off the right edge (digits and `TIMER` label were clipped). The buttons, padding and a fixed digit height added up to more than the screen width; the readout now takes the remaining width and the digits scale to fit it. Merged the duplicate landscape media block, rewrote the README to match what the app actually does, bumped SW to `standby-v8`.
- **2026-12-18** (`polish/bold-two-color-icon-v7`): Distilled app icon to one bold 2-color (`#FFBE00` on `#000000`, light SVG `#141414` on `#F5F4F0`) retro station clock mark at ~62% of the full-bleed square canvas; added `192x192` PNG to `manifest.webmanifest` alongside `180x180` and `512x512`; bumped SW to `standby-v7`.
- **2026-12-18** (`feat/polish-cumulative-icon-v6`): Matched native Apple StandBy colors, larger buttons, silent 7-flash auto-exit, subtle `Today · Xm` cumulative total, and initial station clock icon.
- **2026-12-18** (`feat/retro-mode-v5`): Added Montreal / Swiss print Retro Mode checkbox alongside Night Mode.
- **2026-12-18** (`fix/standby-visual-parity-v4`): Added two-layer `clip-path` split-color sweep, sleek Medium numerals, ALL CAPS `TIMER`, larger buttons, and unclipped setup pickers.
- **2026-12-18** (`polish/typography-v3`): Added inline SVG `<text>` subtle corner rounding and frosted rounded `Timer` label.
- **2026-12-18** (`fix/minimal-standby-v2`): Overhauled UI to sharp San Francisco font, full-screen growing fill, minimal two-screen flow, direct `X` exit, and network-first SW.
- **2026-12-18** (`feat/standby-v1`): Initial StandBy PWA implementation, unit tests, CI, and GitHub Pages deploy.
