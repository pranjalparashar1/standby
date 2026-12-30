// npm run safari: opens the app in WebKit, the engine Safari is made of, goes through app.safari in dev/app.mjs and keeps a
// picture of each step in .tmp/safari/. It finds what Chromium hides: missing features, other layout, errors of its own.
// It is WebKitGTK on Linux, not an iPhone: no safe areas, no iPhone keyboard. To install it (11 s):
//   apt-get install -y --no-install-recommends webkit2gtk-driver xvfb
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import { app } from './app.mjs';
import { prepare, serve } from './phone.mjs';

const started = Date.now(), folder = '.tmp/safari', wait = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = fs.globSync('/usr/{lib,libexec}/**/webkit2gtk-4.*/MiniBrowser')[0];
if (!browser) { console.error('WebKit is missing: apt-get install -y --no-install-recommends webkit2gtk-driver xvfb'); process.exit(1); }
fs.rmSync(folder, { recursive: true, force: true });
fs.mkdirSync(folder, { recursive: true });
const first = `(${prepare})(${JSON.stringify({ storage: app.seed(), at: app.at }).replaceAll('<', '\\u003c')});delete Navigator.prototype.serviceWorker;globalThis.devErrors=[];addEventListener('error',(e)=>devErrors.push(e.message));addEventListener('unhandledrejection',(e)=>devErrors.push(String(e.reason)))`;
const site = await serve('.', app.base, { first });
const port = 4500 + (process.pid % 400), display = `:${100 + (process.pid % 400)}`;
const screen = spawn('Xvfb', [display, '-screen', '0', '1000x1000x24'], { stdio: 'ignore' });
await wait(500);
const driver = spawn('WebKitWebDriver', [`--port=${port}`], { stdio: 'ignore', env: { ...process.env, DISPLAY: display, no_proxy: '*', WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1' } });
const call = async (method, path, body) => {
  const answer = await fetch(`http://127.0.0.1:${port}${path}`, { method, body: body && JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  const { value } = await answer.json();
  if (!answer.ok) throw new Error(value.message);
  return value;
};
let session, failed = 0;
try {
  for (let i = 0; ; i += 1) { try { await call('GET', '/status'); break; } catch (e) { if (i > 40) throw e; await wait(100); } }
  session = `/session/${(await call('POST', '/session', { capabilities: { alwaysMatch: { 'webkitgtk:browserOptions': { binary: browser, args: ['--automation'] } } } })).sessionId}`;
  await call('POST', `${session}/window/rect`, { x: 0, y: 0, width: 447, height: 920 });
  await call('POST', `${session}/url`, { url: site.url });
  const run = (script) => call('POST', `${session}/execute/sync`, { script, args: [] });
  await wait(600);
  for (const [name, script] of app.safari) {
    try {
      const answer = await run(script);
      await wait(700);
      const errors = await run('return devErrors.splice(0)');
      if (answer === false || errors.length) throw new Error(errors.join(' | ') || 'it is not as it should be');
      console.log(`ok    ${name}`);
    } catch (e) { failed += 1; console.log(`FAIL  ${name}: ${e.message}`); }
    fs.writeFileSync(`${folder}/${name.replace(/\W+/g, '-')}.png`, Buffer.from(await call('GET', `${session}/screenshot`), 'base64'));
  }
} finally {
  if (session) await call('DELETE', session).catch(() => {});
  driver.kill();
  screen.kill();
  site.close();
}
const version = execFileSync('dpkg-query', ['-W', '-f', '${Version}', 'webkit2gtk-driver'], { encoding: 'utf8' });
console.log(`${app.safari.length - failed} of ${app.safari.length} steps passed in WebKit ${version}, ${((Date.now() - started) / 1000).toFixed(1)} s. Pictures: ${folder}/`);
process.exit(failed ? 1 : 0);
