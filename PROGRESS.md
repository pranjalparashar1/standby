# StandBy — Project Progress

## Current State
- **Repo**: `https://github.com/pranjalparashar1/standby` (default branch: `main`)
- **Live URL**: `https://pranjalparashar1.github.io/standby/`
- **Latest Release**: `v5` — added Retro Mode (Montreal Swiss-International print aesthetic) alongside Night Mode

## Next Steps
1. **[User]** Reload `https://pranjalparashar1.github.io/standby/` and test Retro Mode on desktop and iPhone.

## Working Rules
- **Auto-Merge on Green CI**: Branch from `origin/main`, open PR, wait for `ci.yml` to pass, squash-merge automatically, and verify Pages deploy.
- **Design**: Minimalist, zero-clutter, native system font (zero external webfonts), native HTML controls.

## Changelog
- **2026-12-18** (`feat/retro-mode-v5`): Added minimal **Retro Mode** checkbox alongside Night Mode (mutually exclusive) inspired by Neue Montreal / Swiss International print design — matte charcoal `#141414` base, off-white `#F2EFE9` ink, vermilion red `#D93829` sweeping fill inverting digits and hairline-underlined `TIMER` to print black `#141414`, sharp architectural rectangular buttons, and tight Neo-Grotesk tracking; bumped SW to `standby-v5`.
- **2026-12-18** (`fix/standby-visual-parity-v4`): Added two-layer `clip-path` split-color sweep, sleek Medium numerals, ALL CAPS `TIMER`, larger buttons, and unclipped setup pickers.
- **2026-12-18** (`polish/typography-v3`): Added inline SVG `<text>` subtle corner rounding and frosted rounded `Timer` label.
- **2026-12-18** (`fix/minimal-standby-v2`): Overhauled UI to sharp San Francisco font, full-screen growing fill, minimal two-screen flow, direct `X` exit, and network-first SW.
- **2026-12-18** (`feat/standby-v1`): Initial StandBy PWA implementation, unit tests, CI, and GitHub Pages deploy.
