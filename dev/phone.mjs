// A pretend iPhone for tests and pictures: Chromium with one real finger, a clock of its own, the Home Screen's safe
// areas and made-up data. The same file is in Scale and StandBy (dev/phone.mjs): change both. What belongs to one app
// is in dev/app.mjs. What it can't show: the iPhone's keyboard, its ticks and how 120 Hz feels.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

// Serves a folder as GitHub Pages does, under /<app>/. first: a script that every page runs before its own.
export function serve(root, base, { port = 0, host = '127.0.0.1', first } = {}) {
  const folder = path.resolve(root);
  const server = http.createServer((request, response) => {
    const url = decodeURIComponent(request.url.split('?')[0]);
    const file = path.join(folder, url.slice(base.length) || 'index.html');
    if (!url.startsWith(base) || !file.startsWith(folder + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      if (url === '/') return void response.writeHead(302, { location: base }).end();
      return void response.writeHead(404).end();
    }
    const body = fs.readFileSync(file);
    response.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'text/plain', 'cache-control': 'no-store' });
    response.end(first && file.endsWith('.html') ? body.toString().replace('<head>', () => `<head><script>${first}</script>`) : body);
  });
  return new Promise((done, fail) => {
    server.once('error', fail);
    server.listen(port, host, () => done({ url: `http://localhost:${server.address().port}${base}`, close: () => server.close() }));
  });
}

// Playwright where it is installed (cloud sessions); in GitHub's checks playwright-core with the Chrome that is there
export async function launch() {
  const require = createRequire(import.meta.url);
  for (const [name, options] of [['playwright', {}], ['playwright-core', { channel: 'chrome' }]]) {
    let found;
    try { found = require(name); } catch { continue; }
    return found.chromium.launch(options);
  }
  throw new Error('Playwright is missing: npm install --no-save playwright-core (it uses the Chrome you have)');
}

// Runs in the page before anything of the app: the made-up data and the clock
export function prepare({ storage, at }) {
  if (!sessionStorage.getItem('dev-seeded')) {
    for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    sessionStorage.setItem('dev-seeded', '1');
  }
  const Real = Date;
  let shift = Number(sessionStorage.getItem('dev-shift'));
  const set = (to) => { shift = to - Real.now(); sessionStorage.setItem('dev-shift', String(shift)); };
  if (!shift) set(new Real(at).getTime());
  globalThis.Date = class extends Real {
    constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); }
    static now() { return Real.now() + shift; }
  };
  globalThis.devSkip = (ms) => set(Real.now() + shift + ms);
}

/* One phone, with its own storage. at: what its clock says when it opens; it runs on from there.
   storage: what localStorage holds at first. home: opened from the Home Screen, with its safe areas. */
export async function openPhone(browser, { url, storage = {}, at, w = 402, h = 874, home = true, scale = 1, reduce = false, worker = false, ignore = /$^/ }) {
  const upright = h > w;
  const context = await browser.newContext({
    viewport: { width: w, height: h }, deviceScaleFactor: scale, isMobile: true, hasTouch: true, timezoneId: 'Asia/Calcutta', locale: 'en-IN',
    serviceWorkers: worker ? 'allow' : 'block', reducedMotion: reduce ? 'reduce' : 'no-preference', acceptDownloads: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !ignore.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(prepare, { storage, at });
  const cdp = await context.newCDPSession(page);
  if (home) {
    const [top, bottom, side] = upright ? (h >= 800 ? [62, 34, 0] : [20, 0, 0]) : [0, 21, w >= 800 ? 59 : 0];
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: 'standalone' }, { name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }] });
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, topMax: top, bottom, bottomMax: bottom, left: side, leftMax: side, right: side, rightMax: side } });
  }
  await page.goto(url);

  const wait = (ms) => page.waitForTimeout(ms);
  const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  let finger = null;
  const phone = {
    page, context, cdp, errors, wait,
    async down(x, y) { finger = { x, y }; await touch('touchStart', [finger]); },
    async move(x, y, ms = 200) {
      const from = finger, steps = Math.max(1, Math.round(ms / 16)), start = Date.now();
      for (let i = 1; i <= steps; i += 1) {
        await touch('touchMove', [{ x: from.x + ((x - from.x) * i) / steps, y: from.y + ((y - from.y) * i) / steps }]);
        const left = start + i * 16 - Date.now();
        if (left > 0) await wait(left);
      }
      finger = { x, y };
    },
    async up() { await touch('touchEnd', []); },
    async swipe(x1, y1, x2, y2, ms = 160) { await phone.down(x1, y1); await phone.move(x2, y2, ms); await phone.up(); },
    // Until nothing on the page moves (a second and a half at most: some things move for as long as they are shown)
    still: () => page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.timeline !== document.timeline || a.effect.getTiming().iterations === Infinity), null, { timeout: 1500, polling: 40 }).catch(() => {}),
    // The middle of an element, once it has stopped moving
    async at(what) {
      await wait(50); // what the last touch started has begun by then
      await phone.still();
      const element = typeof what === 'string' ? page.locator(what).first() : what;
      await element.waitFor({ state: 'visible' });
      let before = '';
      for (let i = 0; i < 60; i += 1) {
        const box = await element.boundingBox(), now = JSON.stringify(box);
        if (box && now === before) return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
        before = now;
        await wait(32);
      }
      throw new Error(`${what} never stands still`);
    },
    // A real finger: it reaches whatever is on top there, so a covered button fails as it would in the hand
    async tap(what) { const { x, y } = await phone.at(what); await phone.down(x, y); await wait(40); await phone.up(); await wait(40); },
    async hold(what, ms = 500) { const { x, y } = await phone.at(what); await phone.down(x, y); await wait(ms); await phone.up(); },
    // Waits until something is so, in place of a fixed time
    async until(fn, arg, what = String(fn)) { try { await page.waitForFunction(fn, arg, { polling: 50 }); } catch { throw new Error(`Never came true: ${what}`); } },
    text: (what) => page.locator(what).first().textContent(),
    stored: (key) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key),
    skip: (ms) => page.evaluate((n) => globalThis.devSkip(n), ms), // moves its clock on
    close: () => context.close(),
  };
  return phone;
}

// Runs jobs side by side, at most `width` at a time, and gives their results in order
export async function sideBySide(jobs, width) {
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, async () => {
    while (next < jobs.length) { const n = next++; results[n] = await jobs[n](); }
  }));
  return results;
}
