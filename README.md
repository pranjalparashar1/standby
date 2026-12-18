# StandBy

A small, dependency-free web app (PWA) that copies the look of the iPhone StandBy timer, so you can use it without plugging your phone in.

## What it does
- **Setup screen**: pick hours, minutes and seconds, then press Start. The pickers go back to 00:00:00 after each timer. Choose a look: Classic (Apple's amber), Night (red on black) or Retro (a dark Swiss print look). A quiet `Today · Xm` line shows the time you have timed today; tap it to reset.
- **Timer screen**: large numerals with Pause and Cancel buttons. The screen fills with colour as time passes (from the left in landscape, from the bottom in portrait), and the digits switch colour where the fill passes over them.
- **When it ends**: the readout flashes seven times and the app returns to the setup screen.
- **Keeps running**: the timer is stored with an end timestamp in `localStorage`, so it survives reloads; Screen Wake Lock keeps the display on, and the layout shifts by a pixel or two each minute to limit OLED burn-in.
- **Offline**: a network-first service worker caches the app so it still opens without a connection.
- **Automatic updates**: after a new version is deployed, the installed app picks it up the next time you open it or switch back to it, and reloads into it once no timer is running. There is no need to remove it from the Home Screen and add it again.

## Add to iPhone Home Screen
1. Open `https://pranjalparashar1.github.io/standby/` in **Safari** on iPhone.
2. Tap the **Share** button → **Add to Home Screen** → **Add**.
3. Open **StandBy** from your Home Screen, start a timer, and place your iPhone on its side.

## Run Tests Locally
```bash
node --test tests/timer.test.mjs
```
