// npm run touch [words]: uses the app as a finger would, every flow of dev/app.mjs side by side. Words pick flows by name.
// TOUCH_URL tests a copy that is online. A flow that fails leaves a picture in .tmp/touch/.
import fs from 'node:fs';
import os from 'node:os';
import { app, flows } from './app.mjs';
import { launch, openPhone, serve, sideBySide } from './phone.mjs';

const words = process.argv.slice(2).join(' ').toLowerCase();
const chosen = flows.filter((flow) => flow.name.toLowerCase().includes(words));
if (!chosen.length) { console.error(`No flow is called "${words}". There are:\n${flows.map((f) => `  ${f.name}`).join('\n')}`); process.exit(1); }
const started = Date.now(), folder = '.tmp/touch';
fs.rmSync(folder, { recursive: true, force: true });
const online = process.env.TOUCH_URL;
const site = online ? { url: online, close() {} } : await serve('.', app.base);
const browser = await launch();
const tryOut = async (flow, isLast) => {
  const begin = Date.now();
  let phone;
  try {
    phone = await openPhone(browser, { url: site.url, at: app.at, ignore: app.ignore, ...flow.phone, storage: flow.phone?.storage ?? app.seed() });
    await app.ready(phone);
    await flow.run(phone);
    if (phone.errors.length) throw new Error(`The page reported: ${phone.errors.join(' | ')}`);
    console.log(`ok    ${flow.name}${isLast ? ', but only the second time' : ''} (${((Date.now() - begin) / 1000).toFixed(1)} s)`);
    return true;
  } catch (error) {
    if (!isLast) return false;
    const picture = `${folder}/${flow.name.replace(/\W+/g, '-')}.png`;
    fs.mkdirSync(folder, { recursive: true });
    await phone?.page.screenshot({ path: picture }).catch(() => {});
    const where = error.stack?.match(/dev\/app\.mjs:\d+/)?.[0] ?? '';
    console.log(`FAIL  ${flow.name}: ${error.message.replace(/\u001b\[\d+m/g, '').split('\n').slice(0, 6).join(' ')} ${where}\n      picture: ${picture}`);
    return false;
  } finally { await phone?.close(); }
};
// A flow gets a second try by itself, when nothing else keeps the machine busy. One that needs it is worth a look
const passed = await sideBySide(chosen.map((flow) => () => tryOut(flow)), Number(process.env.TOUCH_WIDTH) || Math.min(6, os.availableParallelism() * 1.5));
let failed = 0;
for (const [i, flow] of chosen.entries()) if (!passed[i] && !(await tryOut(flow, true))) failed += 1;
await browser.close();
site.close();
console.log(`${chosen.length - failed} of ${chosen.length} flows passed in ${((Date.now() - started) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
