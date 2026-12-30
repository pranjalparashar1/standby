// npm run look [words]: pictures of every screen in dev/app.mjs, before (what is on main) and after (your files), and
// which of them changed. The ones that did are put side by side in .tmp/look/changes.png, with the changed parts in red.
//   --against v1.200.0   compare with that version      --size 375x667   another phone      --all   put every screen in
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import { app, screens } from './app.mjs';
import { launch, openPhone, serve, sideBySide } from './phone.mjs';

const args = process.argv.slice(2), option = (name) => { const i = args.indexOf(`--${name}`); return i < 0 ? null : args.splice(i, 2)[1]; };
const against = option('against') ?? 'origin/main', [w, h] = (option('size') ?? '402x874').split('x').map(Number);
const all = args.includes('--all'), words = args.filter((a) => a !== '--all');
const chosen = screens.filter((s) => !words.length || words.some((word) => s.name.includes(word)));
const started = Date.now(), folder = '.tmp/look';
fs.rmSync(folder, { recursive: true, force: true });
fs.mkdirSync(`${folder}/main`, { recursive: true });
execFileSync('tar', ['-x', '-C', `${folder}/main`], { input: execFileSync('git', ['archive', against], { maxBuffer: 1e9 }) });

const [before, after, browser] = await Promise.all([serve(`${folder}/main`, app.base), serve('.', app.base), launch()]);
const picture = async (screen, url) => {
  const phone = await openPhone(browser, { url, at: app.at, ignore: app.ignore, w, h, ...screen.phone, storage: screen.phone?.storage ?? app.seed() });
  try {
    await app.ready(phone);
    await screen.go?.(phone);
    await phone.still();
    return { png: await phone.page.screenshot() };
  } catch (error) { return { error: error.message.split('\n')[0], png: await phone.page.screenshot() }; } finally { await phone.close(); }
};
const pair = (s) => sideBySide([() => picture(s, before.url), () => picture(s, after.url)], 2);
const pairs = await sideBySide(chosen.map((s) => () => pair(s)), Math.min(3, os.availableParallelism()));

const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
const rows = [];
const compare = ([a, b]) => page.evaluate(async (pngs) => {
    const [x, y] = await Promise.all(pngs.map(async (p) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${p}`)).blob());
      const canvas = new OffscreenCanvas(image.width, image.height), context = canvas.getContext('2d');
      context.drawImage(image, 0, 0);
      return { data: context.getImageData(0, 0, image.width, image.height), canvas, context };
    }));
    let changed = 0;
    for (let n = 0; n < y.data.data.length; n += 4) {
      const off = Math.max(...[0, 1, 2].map((c) => Math.abs(x.data.data[n + c] - y.data.data[n + c])));
      if (off > 24) { changed += 1; y.data.data.set([255, 40, 40, 255], n); } else for (let c = 0; c < 3; c += 1) y.data.data[n + c] *= 0.35;
    }
    y.context.putImageData(y.data, 0, 0);
    const bytes = new Uint8Array(await (await y.canvas.convertToBlob()).arrayBuffer());
    let text = '';
    for (const byte of bytes) text += String.fromCharCode(byte);
    return { isChanged: changed > 12, changed, marked: btoa(text) };
}, [a.png.toString('base64'), b.png.toString('base64')]);
for (const [i, screen] of chosen.entries()) {
  let [a, b] = pairs[i], found = await compare([a, b]);
  // Something still on its way can differ once by chance: only what differs again is new
  if (found.isChanged) { [a, b] = await pair(screen); found = await compare([a, b]); }
  fs.writeFileSync(`${folder}/${screen.name}.png`, b.png);
  const { isChanged } = found;
  console.log(`${b.error ? 'FAIL ' : isChanged ? 'new  ' : 'same '} ${screen.name}${isChanged ? ` (${found.changed} pixels)` : ''}${b.error ? `: ${b.error}` : a.error ? ` (could not be reached on ${against})` : ''}`);
  rows.push({ ...screen, isChanged, error: b.error, pictures: [a.png.toString('base64'), b.png.toString('base64'), found.marked] });
}
const shown = rows.filter((r) => all || r.isChanged || r.error);
if (shown.length) {
  const columns = Math.min(3, shown.length), wide = 3 * 230 + 40;
  await page.setViewportSize({ width: columns * wide, height: 800 });
  await page.setContent(`<style>body{margin:0;background:#333;color:#fff;font:15px sans-serif;display:grid;grid-template-columns:repeat(${columns},1fr)}section{padding:12px}img{width:226px;margin-right:4px}</style>${shown.map((r) => `<section>${r.name}: before, after, what changed<br>${r.pictures.map((p) => `<img src="data:image/png;base64,${p}">`).join('')}</section>`).join('')}`);
  await page.screenshot({ path: `${folder}/changes.png`, fullPage: true });
}
await browser.close();
before.close();
after.close();
const changed = rows.filter((r) => r.isChanged).length, failed = rows.filter((r) => r.error).length;
console.log(`${changed} of ${rows.length} screens differ from ${against}, ${((Date.now() - started) / 1000).toFixed(1)} s${shown.length ? `. See ${folder}/changes.png` : ''}`);
process.exit(failed ? 1 : 0);
