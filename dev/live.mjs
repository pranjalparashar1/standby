// node dev/live.mjs [commit]: is the app that is online the one of this commit, whole, and does it work?
// Waits up to two minutes for the commit to show, asks for every file the app keeps for offline, then goes through the
// touch flows on the live address, with made-up data in a browser of its own.
import { spawnSync } from 'node:child_process';
import { app } from './app.mjs';

const commit = process.argv[2]?.slice(0, app.stamp), get = (file) => fetch(`${app.live}${file}?check=${Date.now()}`, { cache: 'no-store' });
const until = Date.now() + 120_000;
let worker = '';
for (;;) {
  const answer = await get('sw.js').catch(() => null);
  worker = answer?.ok ? await answer.text() : '';
  if (worker && (!commit || worker.includes(commit))) break;
  if (Date.now() > until) { console.error(`${app.live} does not show ${commit ?? 'the app'}`); process.exit(1); }
  await new Promise((r) => setTimeout(r, 3000));
}
const files = [...worker.matchAll(/['`]\.\/([^'`?]*)/g)].map((m) => m[1]);
const missing = (await Promise.all(files.map(async (f) => ((await get(f)).ok ? null : f)))).filter(Boolean);
if (missing.length) { console.error(`Missing online: ${missing.join(', ')}`); process.exit(1); }
console.log(`Online: ${worker.match(/BUILD = '([^']+)'/)?.[1]}, all ${files.length} files there`);
process.exit(spawnSync(process.execPath, ['dev/touch.mjs'], { stdio: 'inherit', env: { ...process.env, TOUCH_URL: app.live } }).status ?? 1);
