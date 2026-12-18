# StandBy — Project Progress

## Current State
- **Repo**: `https://github.com/pranjalparashar1/standby` (default branch: `main`)
- **Live URL**: `https://pranjalparashar1.github.io/standby/` (pending initial PR merge & Pages deploy)
- **Active Branch / PR**: `feat/standby-v1` (initial implementation)

## Next Steps
1. **[User]** Review PR #1 and reply `"merge"` to deploy v1 to GitHub Pages.
2. **[User]** Open `https://pranjalparashar1.github.io/standby/` in iPhone Safari, Add to Home Screen, and verify:
   - Landscape auto-switch & Dynamic Island safe-area alignment.
   - Screen Wake Lock stays active without charging.
   - Timer completion chime plays (note: iPhone physical Silent switch mutes Web Audio).
3. **[Assistant]** Iterate on layout tweaks, additional presets, or audio/visual refinements based on on-device testing.

## Working Rules
- **Merge Gate**: Never merge to `main` until explicitly approved (`"merge"` or `"deploy"`).
- **Architecture**: Zero external frameworks, zero webfont downloads (use native Apple San Francisco / `ui-rounded`), native HTML controls (`<select>`, CSS `scroll-snap`), and minimal payload for instant launch.
- **Verification**: Every PR must pass `ci.yml` (`node --test tests/timer.test.mjs` + manifest/asset validation) and explicitly note what still requires physical iPhone Safari verification.

## Changelog
- **2026-12-18** (`feat/standby-v1`): Initial StandBy PWA implementation — OLED Timer mode with draining left-edge amber bar, Pause/Cancel circular buttons, quick presets & native `<select>` custom picker, swipeable Digital/Analog Clock mode, Night Mode, Wake Lock, Web Audio chime, offline Service Worker, unit tests, CI, and GitHub Pages workflow.
