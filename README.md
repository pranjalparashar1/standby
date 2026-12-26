# StandBy

A small, dependency-free web app (PWA) that copies the look of the iPhone StandBy timer, so you can use it without plugging your phone in.

## What it does
- **Main screen**: swipe or tap the icons to move between Timer, Stopwatch and Counter. A quiet `Today · Xm` line shows the time you have timed today; tap it twice to reset. Resetting the stopwatch or counter takes two taps as well.
- **Timer**: pick hours, minutes and seconds, then press Start. The screen fills with colour as time passes (from the left in landscape, from the bottom in portrait), and the digits switch colour where the fill passes over them. At the end the readout flashes ten times and stays, with buttons to run it again or close.
- **Looks**: on the timer's page, tap the word just above `Today` to change how the timer looks. Classic is the plain one. In Glass, the two buttons bend the color as it passes behind them. In Liquid, the color is a liquid that stays level when you tilt the phone; an iPhone asks for permission to sense motion first.
- **Stopwatch**: the page is the full screen. Everything but the number and Pause fades while it runs; tap the page to bring it back for a moment.
- **Counter**: the page is the full screen. Tap anywhere to count.
- **On its side**: the stopwatch and counter look like the timer: two round buttons at the bottom left and the number beside them. The cross resets (two taps), the same as upright, and brings the icons back.
- **Keeps running**: everything is stored with timestamps in `localStorage`, so it survives closing the app. Screen Wake Lock keeps the display on, and the layout shifts by a pixel or two each minute to limit OLED burn-in.
- **Offline**: the app opens from its own saved copy, with or without a connection.
- **Automatic updates**: a new version is picked up the next time you open the app or switch back to it, and it reloads into it when nothing is running. There is no need to remove it from the Home Screen and add it again.

## Add to iPhone Home Screen
1. Open `https://pranjalparashar1.github.io/standby/` in **Safari** on iPhone.
2. Tap the **Share** button → **Add to Home Screen** → **Add**.
3. Open **StandBy** from your Home Screen, start a timer, and place your iPhone on its side.

## Run Tests Locally
```bash
node --test tests/*.test.mjs
node scripts/check-app.mjs
```
