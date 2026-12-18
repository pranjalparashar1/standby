# StandBy — Project Progress

## Current State
- **Repo**: `https://github.com/pranjalparashar1/standby` (default branch: `main`)
- **Live URL**: `https://pranjalparashar1.github.io/standby/`
- **Latest Release**: `v6` — Apple StandBy color/spacing parity, silent 7x flash auto-exit, daily cumulative total, and Swiss retro station clock icons

## Next Steps
1. **[User]** Reload `https://pranjalparashar1.github.io/standby/` on iPhone (and re-add to Home Screen to pick up the new dark Swiss station clock icon).
2. **[Next Build]** Segment daily cumulative time by task/category once total-time tracking is verified.

## Working Rules
- **Auto-Merge on Green CI**: Branch from `origin/main`, open PR, wait for `ci.yml` to pass, squash-merge automatically, and verify Pages deploy.
- **Design**: Minimalist, zero-clutter, native system font, native HTML controls, silent visual completion.

## Changelog
- **2026-12-18** (`feat/polish-cumulative-icon-v6`): Matched native Apple StandBy colors (`#FFBE00` fill, `#FFA000` buttons, `#CC6D00` filled label), larger buttons and thicker Pause/X icons, and tighter landscape spacing; removed audio chime completely and added 7-flash auto-return to home screen; added subtle `Today · Xm` daily cumulative tracker on home screen (accurately logging partial elapsed time on early stop and excluding paused time); replaced dog-ear icon with a Swiss retro station clock (dark mode default + dynamic Light/Dark SVG & media icons); bumped SW to `standby-v6`.
- **2026-12-18** (`feat/retro-mode-v5`): Added Montreal / Swiss print Retro Mode checkbox alongside Night Mode.
- **2026-12-18** (`fix/standby-visual-parity-v4`): Added two-layer `clip-path` split-color sweep, sleek Medium numerals, ALL CAPS `TIMER`, larger buttons, and unclipped setup pickers.
- **2026-12-18** (`polish/typography-v3`): Added inline SVG `<text>` subtle corner rounding and frosted rounded `Timer` label.
- **2026-12-18** (`fix/minimal-standby-v2`): Overhauled UI to sharp San Francisco font, full-screen growing fill, minimal two-screen flow, direct `X` exit, and network-first SW.
- **2026-12-18** (`feat/standby-v1`): Initial StandBy PWA implementation, unit tests, CI, and GitHub Pages deploy.
