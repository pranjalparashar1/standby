// npm start: the app at http://localhost:8800, with made-up data in a storage of its own (--empty: as on the first day).
// Changes to the files show after a reload.
import { app } from './app.mjs';
import { prepare, serve } from './phone.mjs';

const storage = process.argv.includes('--empty') ? {} : app.seed();
const first = `(${prepare})(${JSON.stringify({ storage, at: app.at }).replaceAll('<', '\\u003c')});delete Navigator.prototype.serviceWorker`;
const { url } = await serve('.', app.base, { port: Number(process.env.PORT) || 8800, first });
console.log(`${app.name}: ${url}`);
