import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// Runs the real sw.js against small stand-ins for the worker globals
function loadWorker({ cacheNames = [], failInstall = false } = {}) {
  const handlers = {};
  const names = new Set(cacheNames);
  const store = new Map();
  const log = { skipped: false, network: 0 };
  const keyOf = (req) => (typeof req === 'string' ? req : req.url);
  const cache = {
    addAll: async (reqs) => {
      if (failInstall) throw new TypeError('network');
      reqs.forEach((r) => store.set(keyOf(r), `cached ${keyOf(r)}`));
    },
    match: async (req) => store.get(keyOf(req)),
    put: async (req, res) => store.set(keyOf(req), res),
  };
  vm.runInNewContext(fs.readFileSync('sw.js', 'utf8').replaceAll('__BUILD__', 'new'), {
    self: {
      location: { origin: 'https://example.github.io' },
      addEventListener: (type, fn) => { handlers[type] = fn; },
      skipWaiting: async () => { log.skipped = true; },
      clients: { claim: async () => {} },
    },
    URL,
    Request: class { constructor(url, init) { Object.assign(this, { url }, init); } },
    fetch: async () => { log.network += 1; return { ok: true, clone: () => 'refilled' }; },
    caches: {
      open: async (name) => { names.add(name); return cache; },
      keys: async () => [...names],
      delete: async (name) => names.delete(name),
    },
  });
  const fire = async (type, props = {}) => {
    const waits = [];
    let response;
    handlers[type]({
      ...props,
      waitUntil: (p) => waits.push(p),
      respondWith: (p) => { response = p; },
    });
    const result = await response;
    await Promise.all(waits);
    return result;
  };
  return { fire, names, store, log };
}

test("1.0.1: activating removes old StandBy caches and leaves Scale's alone", async () => {
  const sw = loadWorker({ cacheNames: ['standby-v8', 'standby-old', 'standby-new', 'scale-abc'] });
  await sw.fire('activate');
  assert.deepEqual([...sw.names].sort(), ['scale-abc', 'standby-new']);
});

test('1.0.1: an interrupted install is abandoned and never takes over', async () => {
  const sw = loadWorker({ failInstall: true });
  await assert.rejects(sw.fire('install'));
  assert.equal(sw.log.skipped, false);
});

test('1.0.1: launches come from the cache without the network, and an emptied cache refills', async () => {
  const sw = loadWorker();
  await sw.fire('install');
  const request = { method: 'GET', mode: 'navigate', url: 'https://example.github.io/standby/?a=1' };
  assert.equal(await sw.fire('fetch', { request }), 'cached ./index.html');
  assert.equal(sw.log.network, 0);
  sw.store.clear();
  await sw.fire('fetch', { request });
  assert.equal(sw.log.network, 1);
  assert.equal(await sw.fire('fetch', { request }), 'refilled');
});
