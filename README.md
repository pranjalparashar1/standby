# StandBy

A small, dependency-free web app (PWA) that copies the look of the iPhone StandBy timer, so you can use it without plugging your phone in.

## What it does
- **Activities**: tap the name above the time to pick what the timer is for, or to make an activity: a name and, if you like, one or more anchors (P1 Personal, P2 Physical, P3 Professional, P0 Maintenance). Each day's time is kept per activity, on the phone only.
- **Main screen**: one timer. A quiet `Today · Xm` line shows the time you have timed today.
- **Graph**: swipe up, or tap `Today`. Each activity or anchor has a line, which breaks on a day without any time. Tap `Each day` for running totals. Drag along the graph to read a day, hold it to correct one, and tap the month's name for the whole year. Tap an activity to see it alone, and hold it to change it.
- **Timer**: pick hours, minutes and seconds, then press Start. The screen fills with the activity's colour as time passes (from the left in landscape, from the bottom in portrait), and the digits switch colour where the fill passes over them. Tap the activity's name to change it while the timer runs. At the end the readout flashes ten times and stays, with buttons to run it again or close.
- **Keeps running**: everything is stored with timestamps in `localStorage`, so it survives closing the app. Screen Wake Lock keeps the display on, and the layout shifts by a pixel or two each minute to limit OLED burn-in.
- **Offline**: the app opens from its own saved copy, with or without a connection.
- **Automatic updates**: a new version is picked up the next time you open the app or switch back to it, and it reloads into it when no timer is running. There is no need to remove it from the Home Screen and add it again.

## Add to iPhone Home Screen
1. Open `https://pranjalparashar1.github.io/standby/` in **Safari** on iPhone.
2. Tap the **Share** button → **Add to Home Screen** → **Add**.
3. Open **StandBy** from your Home Screen, start a timer, and place your iPhone on its side.

## Run Tests Locally
```bash
node --test tests/*.test.mjs
node scripts/check-app.mjs
```
