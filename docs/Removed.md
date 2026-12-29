# Removed features

What was taken out of StandBy, so that it can be found and brought back. No code is kept here: the pull requests show each line, and the commit named in each entry is the last one with the feature. Add an entry, newest first, in the pull request that removes something. Looks removed earlier (Night, Retro, Glass and Liquid) are under "Look" in `PROGRESS.md`, and the counter's goal is in its Changelog at `v1.6.0`.

## The stopwatch

- **What it was.** The second page of the main screen. One large number counted up from 0:00, with Start, then Pause and a cross that reset it in two taps. Everything around the number faded while it ran, and a tap brought it back for three seconds. On its side it had the timer's layout. It kept counting with the app closed. Its time was never added to `Today`.
- **How it worked.** `stopwatchState` in `app.js` held a start time and the time before the last pause, saved under `standby_stopwatch_state_v1`. `formatElapsed`, `getStopwatchElapsedMs` and `readStopwatchState` in `timer-core.js` turned it into text and checked it. `renderStopwatch` drew it, and `peek` brought the icons back for a moment.
- **Why it went.** The owner wants StandBy to do one thing: "let's be very hyper focused on what we want to do here. So it's a single purpose. That's just a Pomodoro timer."
- **Built in.** #19 and #20 (2026-12-21), #27 (v1.2.0, the page as the full screen), #30 to #32 (v1.5.0 to v1.5.2, on its side), #35 (v1.7.0), #36 (v1.7.1) and #38 (v1.8.0).
- **Removed in.** #42 (v1.11.0). Last version with it: v1.10.1, commit `0e82874`.
