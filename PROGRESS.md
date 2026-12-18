# StandBy — Project Progress

## Current State
- **Repo**: `https://github.com/pranjalparashar1/standby` (default branch: `main`)
- **Live URL**: `https://pranjalparashar1.github.io/standby/`
- **Latest Release**: `v2` — stripped-down pure OLED StandBy timer with full-screen growing fill

## Next Steps
1. **[User]** Reload `https://pranjalparashar1.github.io/standby/` on iPhone and verify v2:
   - Crisp San Francisco (`SF Pro Display`) numerals (no rounded font).
   - Full-screen progress fill growing vertically in portrait and horizontally across the full screen in landscape.
   - `Start` launches straight into StandBy; `X` cancels and returns cleanly to setup.
   - Clean setup picker with zero horizontal bleed.

## Working Rules
- **Auto-Merge on Green CI**: Branch from `origin/main`, open PR, wait for `ci.yml` to pass, squash-merge automatically, and verify Pages deploy.
- **Design**: Minimalist, zero-clutter, pure San Francisco (`-apple-system`), native HTML controls, zero fake CSS switches.

## Changelog
- **2026-12-18** (`fix/minimal-standby-v2`): Overhauled UI based on on-device iPhone feedback — switched from bubbly `ui-rounded` to crisp `-apple-system` (`SF Pro Display`), replaced draining left strip with full-screen growing progress fill (vertical in portrait, horizontal across entire screen in landscape), removed quick-timer grid, clock/calendar pane, 24h option, HUD pills, and fake CSS switches; `Start` now launches directly into StandBy and `X` exits back to setup; fixed picker overflow; bumped SW to network-first `standby-v2`.
- **2026-12-18** (`feat/standby-v1`): Initial StandBy PWA implementation, unit tests, CI, and GitHub Pages deploy.
