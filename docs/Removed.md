# Removed features

What was taken out of StandBy, so that it can be found and brought back. No code is kept here: the pull requests show each line, and the commit named in each entry is the last one with the feature. Add an entry, newest first, in the pull request that removes something. Looks removed earlier (Night, Retro, Glass and Liquid) are under "Look" in `PROGRESS.md`, and the counter's goal is in its Changelog at `v1.6.0`.

## The month's arrows, the Activities menu in the header and the year as twelve large tiles

- **What it was.** An arrow on each side of the month's name went a month back or on. `Activities` beside it opened a menu to show anchors instead. The year was twelve tiles, three across, each filled with its month's time.
- **How it worked.** `move` and `openChoice` in `graph.js`; `drawTiles` in `calendar.js` drew both the days and the months.
- **Why it went.** The owner asked for Scale's calendar: "The issue is the navigation style of it", "very convoluted". Months are reached through the year, as in Scale, and Activities and Anchors are in the menu behind the three dots.
- **Built in.** #45 (v1.14.0, the arrows), #57 (v1.20.1, the menu) and #62 (v1.22.0, the year's tiles).
- **Removed in.** The pull request of v1.29.0. Last version with it: v1.28.2.

## The month as the first screen, with the timer growing out of today

- **What it was.** StandBy opened on the calendar. A bar under it had the activity with its color, how long (the phone's own list, 1 minute to 3 hours, and "Another length…"), and Start in the activity's color. Start made the timer grow out of today's tile, and the cross shrank it back into today.
- **How it worked.** `syncView` in `app.js` with `showToday` and `placeOfToday` in `graph.js`, and `zoom` in `day.js`, which is still what opens a day.
- **Why it went.** The timer's own page was gone with it, and the owner wanted that home screen back: "I can't go back to where the home screen was."
- **Built in.** #66 (v1.26.0).
- **Removed in.** The pull request of v1.28.0. Last version with it: v1.27.0, commit `1d0d7d8`.

## The card with every activity's time on a day

- **What it was.** Holding a day on the graph, or Change time while a day was picked, opened a card with hours and minutes to choose for each activity. Any day could be set to an exact time there, also from nothing.
- **How it worked.** `openHoldMenu` and `openDayCard` in `graph.js`; `onHold` and `ignoreRelease` told a hold from a tap.
- **Why it went.** The day itself now opens full screen (`day.js`), where time is added, sorted and removed, with Undo. That is the design the owner chose on 2026-12-29.
- **Built in.** #46 (v1.15.0) and #59 (v1.21.1).
- **Removed in.** The pull request of v1.23.0. Last version with it: v1.22.0.

## Goals and the goal calendar

- **What it was.** A goal was a name and an amount of time a day. Under the timer, a calendar showed one goal at a time: a day was grey with no time, in one of three dark yellows on the way, and bright yellow once the goal was reached. A bullseye counted the days that reached it ("3 of 14"), and the month's name opened a year of small months.
- **How it worked.** `goal-log.js` kept each goal's amount with the date it counted from (`amountOn`) and turned a day into a shade (`shadeOn`). `goals.js` drew the menu and the card with the amount. `calendar.js` drew the month and the year, with `wave` fading the days that changed color.
- **Why it went.** The owner wants to see where time went without having to meet anything: "let's remove the goals", "I want to just have fun". Activities and a graph took their place. The amounts are still on the phone in `standby_log_v1`, which is no longer changed.
- **Built in.** #44 (v1.13.0, goals) and #45 (v1.14.0, the calendar).
- **Removed in.** #46 (v1.15.0). Last version with it: v1.14.0, commit `fbc67aa`.

## Tapping `Today` twice to reset the day

- **What it was.** A first tap on `Today` asked "Tap again to reset", and a second within four seconds set the day's total to 0.
- **How it worked.** `setArmedReset` and `confirmReset` in `app.js`, shared with the stopwatch and the counter.
- **Why it went.** A tap on `Today` now opens the calendar, where holding a day corrects its time, today's included.
- **Built in.** #21 (v1.1.0).
- **Removed in.** #45 (v1.14.0). Last version with it: v1.13.0, commit `f51d651`.

## The counter, the icon bar and the swipe between pages

- **What it was.** A page beside the timer. A tap anywhere added one, a minus took one back, and a cross reset it in two taps. The number was as large as the screen allowed, everything around it faded while counting, and on its side it had the timer's layout. It kept the screen on for ten minutes after the last tap. Two icons at the top, or a sideways swipe, moved between Timer and Counter, and the app opened on the page used last.
- **How it worked.** `counterState` in `app.js` was saved under `standby_counter_state_v1`, and the page used last under `standby_prefs_v2`. `renderCounter` and `sizeDigits` drew it, and `setCounting` and `syncChrome` faded the rest. The pages were a sideways scroller with `scroll-snap`, kept in step with the icons by `selectMode` and `scrollPagerToMode`.
- **Why it went.** With the stopwatch, below: StandBy is one simple timer. With one page left, the icon bar and the swipe had nothing to choose between.
- **Built in.** #19 and #20 (2026-12-21), #28 (v1.3.0, tap anywhere), #35 (v1.7.0, on its side), #37 (v1.7.2) and #38 (v1.8.0). Its goal (#29, v1.4.0) had already gone in #34 (v1.6.0).
- **Removed in.** #43 (v1.12.0). Last version with it: v1.11.0, commit `bce67ab`.

## The stopwatch

- **What it was.** The second page of the main screen. One large number counted up from 0:00, with Start, then Pause and a cross that reset it in two taps. Everything around the number faded while it ran, and a tap brought it back for three seconds. On its side it had the timer's layout. It kept counting with the app closed. Its time was never added to `Today`.
- **How it worked.** `stopwatchState` in `app.js` held a start time and the time before the last pause, saved under `standby_stopwatch_state_v1`. `formatElapsed`, `getStopwatchElapsedMs` and `readStopwatchState` in `timer-core.js` turned it into text and checked it. `renderStopwatch` drew it, and `peek` brought the icons back for a moment.
- **Why it went.** The owner wants StandBy to do one thing: "let's be very hyper focused on what we want to do here. So it's a single purpose. That's just a Pomodoro timer."
- **Built in.** #19 and #20 (2026-12-21), #27 (v1.2.0, the page as the full screen), #30 to #32 (v1.5.0 to v1.5.2, on its side), #35 (v1.7.0), #36 (v1.7.1) and #38 (v1.8.0).
- **Removed in.** #42 (v1.11.0). Last version with it: v1.10.1, commit `0e82874`.
