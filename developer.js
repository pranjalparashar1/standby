/**
 * The way into Developer Mode (dev-mode.js), as in Scale: five taps on the version, in the menu behind the
 * three dots over the calendar. It lasts until it is closed or the app is left. `?debug` in the address
 * shows a log of errors (debug-log.js). Neither file is loaded before it is asked for.
 */
export const VERSION = '1.30.0'; // the same as in package.json (scripts/check-app.mjs)
const TAPS = 5;
const WITHIN_MS = 2500;

let host = null; // { getState, getSwRegistration, say }, from app.js
let mode = null;
let isLoading = false;
let isTesting = false; // UI Testing: everything opens and moves, and nothing is changed
let taps = [];

/** The commit this copy was built from; sw.js has it in the name of its cache. */
async function readBuild() {
  try {
    const name = (await caches.keys()).filter((key) => key.startsWith('standby-')).at(-1);
    return name ? name.slice(8, 15) : 'no cache';
  } catch {
    return 'no cache';
  }
}

async function open() {
  if (mode || isLoading) return;
  isLoading = true;
  try {
    const [{ mountDevMode }, build] = await Promise.all([import('./dev-mode.js'), readBuild()]);
    mode = mountDevMode({
      ...host,
      version: VERSION,
      build,
      setUiTest: (isOn) => (isTesting = isOn),
      onExit: () => {
        mode = null;
        isTesting = false;
      },
    });
  } catch {
    host.say('Couldn’t open Developer Mode. Try again.');
  }
  isLoading = false;
}

/** A tap on the version. */
export function countTap() {
  const now = Date.now();
  taps = [...taps.filter((at) => now - at < WITHIN_MS), now];
  const left = TAPS - taps.length;
  if (left > 0) {
    if (left <= 3) host.say(`${left} more ${left === 1 ? 'tap' : 'taps'} for Developer Mode`, 1200);
    return false;
  }
  taps = [];
  if (mode) {
    mode.destroy();
    host.say('Developer Mode is off.', 1600);
  } else open();
  return true;
}

/** Whether UI Testing stops a change; `what` is the change, for the person testing. */
export function isBlocked(what) {
  if (isTesting) mode?.showBlocked(what);
  return isTesting;
}

export function startDeveloper(from) {
  host = from;
  window.addEventListener('pagehide', () => mode?.destroy());
  if (!new URLSearchParams(window.location.search).has('debug')) return;
  Promise.all([import('./debug-log.js'), readBuild()])
    .then(([{ mountDebugLog }, build]) => mountDebugLog({ ...host, version: VERSION, build }))
    .catch(() => {});
}
