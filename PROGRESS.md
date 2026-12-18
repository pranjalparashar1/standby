# StandBy — Project Progress

## Current State
- **Repo**: `https://github.com/pranjalparashar1/standby` (default branch: `main`)
- **Live URL**: `https://pranjalparashar1.github.io/standby/`
- **Latest Release**: `v7` — distilled 2-color bold station clock icon (~62% canvas, 180/192/512 PNGs + dynamic SVG)

## Next Steps
1. **[User]** Remove and re-add StandBy to iPhone Home Screen to verify the new bold 2-color icon at real Home Screen size.
2. **[Next Build]** Segment daily cumulative time by task/category.

## Working Rules
- **Auto-Merge on Green CI**: Branch from `origin/main`, open PR, wait for `ci.yml` to pass, squash-merge automatically, and verify Pages deploy.
- **Icon & Industrial Design Craft**: One bold shape in hand-written SVG (no text, gradients, sparkles, or 3D), full-bleed solid square background (no transparency), ~60% canvas centered by eye, two colors at most (app's own palette), export `180x180` (`apple-touch-icon`) plus `192x192` and `512x512` in manifest.

## Changelog
- **2026-12-18** (`polish/bold-two-color-icon-v7`): Distilled app icon to one bold 2-color (`#FFBE00` on `#000000`, light SVG `#141414` on `#F5F4F0`) retro station clock mark at ~62% of the full-bleed square canvas; added `192x192` PNG to `manifest.webmanifest` alongside `180x180` and `512x512`; bumped SW to `standby-v7`.
- **2026-12-18** (`feat/polish-cumulative-icon-v6`): Matched native Apple StandBy colors, larger buttons, silent 7-flash auto-exit, subtle `Today · Xm` cumulative total, and initial station clock icon.
- **2026-12-18** (`feat/retro-mode-v5`): Added Montreal / Swiss print Retro Mode checkbox alongside Night Mode.
- **2026-12-18** (`fix/standby-visual-parity-v4`): Added two-layer `clip-path` split-color sweep, sleek Medium numerals, ALL CAPS `TIMER`, larger buttons, and unclipped setup pickers.
- **2026-12-18** (`polish/typography-v3`): Added inline SVG `<text>` subtle corner rounding and frosted rounded `Timer` label.
- **2026-12-18** (`fix/minimal-standby-v2`): Overhauled UI to sharp San Francisco font, full-screen growing fill, minimal two-screen flow, direct `X` exit, and network-first SW.
- **2026-12-18** (`feat/standby-v1`): Initial StandBy PWA implementation, unit tests, CI, and GitHub Pages deploy.
