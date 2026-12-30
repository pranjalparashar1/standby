# Working fast on this app

| Command | What it does | Takes |
| --- | --- | --- |
| `npm run check` | Everything a pull request needs: scripts, unit tests, names and versions, touch flows. GitHub runs the same. `-- fast` leaves out the flows (1 s). | 8 s |
| `npm run touch -- calendar` | Only the touch flows with "calendar" in their name, by a real finger in Chromium | 2 to 8 s |
| `npm run look` | Pictures of every screen, before (main) and after (your files), and which ones changed, with the changed parts in red: `.tmp/look/changes.png`. `-- calendar` for some of them, `-- --size 375x667` for another phone, `-- --against v1.200.0` for an older version, `-- --all` for a sheet of every screen. | 9 s |
| `npm run safari` | The app's main steps in WebKit, Safari's engine, with a picture of each in `.tmp/safari/`. For anything a Chromium pass can hide: new CSS, animations, layout. | 10 s |
| `npm run bump -- fix "Title." "What changed."` | The next version (`fix` or `new`), written everywhere it stands, with its Changelog entry. `--check "..."` adds something for the owner to try. | 1 s |
| `npm run live` | Is the app that is online whole, and does it work? Every file, then the touch flows on the live address. GitHub runs it after every deploy: a red "live" means revert or fix at once. | 11 s |

While you change something, run the flow it touches. Before the pull request, run `check` once, and `look` if anything on the screen could have moved.

- **A new feature or a fixed bug gets a flow** in `app.mjs`, in place of a script in `/tmp` that is gone tomorrow. `phone.mjs` says what a phone can do: `tap`, `hold`, `swipe`, `until`, `stored`, `skip` (its clock).
- **Wait for something to be so** (`until`), not for a time.
- **"But only the second time"**: a flow gets a second try, alone, as a busy machine can miss a swipe. If one needs it often, find out why.
- **What this can't show**: the iPhone's keyboard, its ticks, 120 Hz, and how anything feels. Say so in the pull request.
- `phone.mjs`, `touch.mjs` and the other tools are the same in Scale and StandBy: change both. Only `app.mjs` is this app's own.
