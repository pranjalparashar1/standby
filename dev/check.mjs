// npm run check: everything that has to be right before a pull request, side by side, and only what fails is said at length.
// npm run check -- fast leaves out the touch flows. GitHub runs the same command.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { app } from './app.mjs';

const run = (command, args) => new Promise((done) => {
  const child = spawn(command, args, { env: process.env });
  let text = '';
  for (const stream of [child.stdout, child.stderr]) stream.on('data', (d) => { text += d; });
  child.on('error', (e) => done({ ok: false, text: e.message }));
  child.on('close', (code) => done({ ok: code === 0, text }));
});
const scripts = ['.', 'dev', 'scripts'].filter((d) => fs.existsSync(d)).flatMap((d) => fs.readdirSync(d).filter((f) => /\.m?js$/.test(f)).map((f) => `${d}/${f}`));
const jobs = {
  'every script can be read': async () => {
    const bad = (await Promise.all(scripts.map((f) => run(process.execPath, ['--check', f])))).filter((r) => !r.ok);
    return { ok: !bad.length, text: bad.map((r) => r.text).join('\n') };
  },
  'unit tests': async () => {
    const r = await run(process.execPath, ['--test', '--test-reporter=spec', ...fs.readdirSync('tests').filter((f) => /\.test\.m?js$/.test(f)).map((f) => `tests/${f}`)]);
    return { ...r, note: `${r.text.match(/pass (\d+)/)?.[1]} passed`, text: r.text.split('failing tests:')[1] ?? r.text };
  },
  'files, names and version': () => run(process.execPath, [app.checks]),
  ...(process.argv.includes('fast') ? {} : { 'touch flows': async () => { const r = await run(process.execPath, ['dev/touch.mjs']); return { ...r, note: r.text.trim().split('\n').at(-1) }; } }),
};
const started = Date.now();
const results = await Promise.all(Object.entries(jobs).map(async ([name, job]) => {
  const begin = Date.now(), r = await job();
  console.log(`${r.ok ? 'ok   ' : 'FAIL '} ${name}${r.note ? `: ${r.note}` : ''} (${((Date.now() - begin) / 1000).toFixed(1)} s)`);
  if (!r.ok) console.log(r.text.trim());
  return r.ok;
}));
console.log(`${results.every(Boolean) ? 'All good' : 'Not good yet'}, ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(results.every(Boolean) ? 0 : 1);
