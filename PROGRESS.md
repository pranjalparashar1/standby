# StandBy — Project Progress

## Current State
- **Repo**: `https://github.com/pranjalparashar1/standby` (default branch: `main`)
- **Live URL**: `https://pranjalparashar1.github.io/standby/`
- **Latest Release**: `v4` — exact Apple StandBy split-color sweep, sleek Medium numerals, and fixed setup `<select>` layout

## Next Steps
1. **[User]** Reload `https://pranjalparashar1.github.io/standby/` on iPhone and verify all v4 visual fixes against native iPhone StandBy.

## Working Rules
- **Auto-Merge on Green CI**: Branch from `origin/main`, open PR, wait for `ci.yml` to pass, squash-merge automatically, and verify Pages deploy.
- **Design**: Minimalist, zero-clutter, native San Francisco typography, native HTML controls.

## Changelog
- **2026-12-18** (`fix/standby-visual-parity-v4`): Matched real iPhone StandBy screenshots — added two-layer `clip-path` split-color inversion (white numerals & gray `TIMER` on black seamlessly invert to black numerals & deep amber `TIMER` as the golden-amber `#FFC400` fill sweeps across them), slimmed numerals from chunky `700`/`4.5px` stroke to sleek Medium `500`/`2.2px` round join, uppercased `TIMER` label, enlarged Pause/Cancel buttons with warm amber fill state, stacked `hr`/`min`/`sec` labels below native `<select>` so iOS chevrons never clip `00`, and bumped SW to `standby-v4`.
- **2026-12-18** (`polish/typography-v3`): Added inline SVG `<text>` subtle corner rounding and frosted rounded `Timer` label.
- **2026-12-18** (`fix/minimal-standby-v2`): Overhauled UI to sharp San Francisco font, full-screen growing fill, minimal two-screen flow, direct `X` exit, and network-first SW.
- **2026-12-18** (`feat/standby-v1`): Initial StandBy PWA implementation, unit tests, CI, and GitHub Pages deploy.
