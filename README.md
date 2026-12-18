# StandBy

Lightweight, zero-dependency iOS-native StandBy mode web app (PWA) that runs without plugging in your iPhone.

## Features
- **Automatic Landscape StandBy**: Hold upright to pick a timer or adjust settings; rotate to landscape to launch pure OLED black StandBy mode.
- **StandBy Timer**: Left-edge amber progress bar that drains smoothly, large circular Pause/Cancel buttons, massive `SF Pro Rounded` tabular numerals, quick landscape presets, timestamp-accurate countdown, `localStorage` persistence, and a Web Audio completion chime.
- **StandBy Clock**: Swipe horizontally (native CSS scroll-snap) to switch between Timer and Clock (tap clock to toggle between Digital and Analog).
- **Night Mode & OLED Safety**: Optional red OLED Night Mode, Screen Wake Lock (`navigator.wakeLock`), and subtle 60-second pixel drift.
- **Instant Offline Launch**: Pure HTML/CSS/JS with a cache-first Service Worker and iOS Home Screen manifest.

## Add to iPhone Home Screen
1. Open `https://pranjalparashar1.github.io/standby/` in **Safari** on iPhone.
2. Tap the **Share** button → **Add to Home Screen** → **Add**.
3. Open **StandBy** from your Home Screen, start a timer, and place your iPhone on its side.

## Run Tests Locally
```bash
node --test tests/timer.test.mjs
```
