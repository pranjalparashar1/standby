# StandBy — Project Progress

## Current State
- **Repo**: `https://github.com/pranjalparashar1/standby` (default branch: `main`)
- **Live URL**: `https://pranjalparashar1.github.io/standby/`
- **Latest Release**: `v3` — typography polish (subtly rounded San Francisco numerals + frosted rounded `Timer` label)

## Next Steps
1. **[User]** Reload `https://pranjalparashar1.github.io/standby/` on iPhone and check the subtle corner rounding on numerals (e.g., `1`, `4`, `7`) and the frosted rounded `Timer` label.

## Working Rules
- **Auto-Merge on Green CI**: Branch from `origin/main`, open PR, wait for `ci.yml` to pass, squash-merge automatically, and verify Pages deploy.
- **Design**: Minimalist, zero-clutter, native San Francisco typography, native HTML controls.

## Changelog
- **2026-12-18** (`polish/typography-v3`): Rendered San Francisco countdown numerals via inline SVG `<text>` with subtle `stroke-linejoin: round` (`4.5px` on `168px` cap) so sharp corners (such as the notch on `1`) are gently rounded without bubbling; styled `Timer` label in `ui-rounded` (`SF Pro Rounded`) with a frosted translucent gray tint; bumped SW to `standby-v3`.
- **2026-12-18** (`fix/minimal-standby-v2`): Overhauled UI to sharp San Francisco font, full-screen growing fill (vertical in portrait, horizontal in landscape), minimal two-screen flow, direct `X` exit, and network-first SW.
- **2026-12-18** (`feat/standby-v1`): Initial StandBy PWA implementation, unit tests, CI, and GitHub Pages deploy.
