# Working fast on this app

| Command | What it does | Takes |
| --- | --- | --- |
| `npm run check` | Everything a pull request needs: scripts, unit tests, names and versions, touch flows. GitHub runs the same. `-- fast` leaves out the flows (1 s). | 8 s |
| `npm run touch -- undo` | Only the touch flows with "undo" in their name, by a real finger in Chromium | 2 to 8 s |

While you change something, run the flow it touches. Before the pull request, run `check` once.

- **A new feature or a fixed bug gets a flow** in `app.mjs`, in place of a script in `/tmp` that is gone tomorrow. `phone.mjs` says what a phone can do: `tap`, `hold`, `swipe`, `until`, `stored`, `skip` (its clock).
- **Wait for something to be so** (`until`), not for a time.
- **What this can't show**: the iPhone's keyboard, its ticks, 120 Hz, and how anything feels. Say so in the pull request.
- `phone.mjs`, `touch.mjs` and the other tools are the same in Scale and StandBy: change both. Only `app.mjs` is this app's own.
