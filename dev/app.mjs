// What the tools in dev/ know about StandBy: made-up data, the flows `npm run touch` goes through, and the screens
// `npm run look` takes pictures of. Add a flow with every feature, and one with every bug that is fixed.
import assert from 'node:assert/strict';

const NOW = '2026-12-29T16:00:00', TODAY = '2026-12-29', LOG = 'standby_log_v2', MINUTE = 60_000;
const ACTIVITIES = [['study', 'Study', ['P3']], ['read', 'Reading', ['P1', 'P3']], ['code', 'Coding', ['P1']], ['move', 'Exercise', ['P2']], ['cook', 'Cooking', ['P2']], ['clean', 'Cleaning', ['P0']]];

// A made-up year up to and with today. Always the same.
export function seed() {
  let n = 7;
  const random = () => (n = (n * 16807) % 2147483647) / 2147483647, days = {};
  for (let at = Date.UTC(2026, 0, 1); ; at += 24 * 60 * MINUTE) {
    const key = new Date(at).toISOString().slice(0, 10), weekday = new Date(at).getUTCDay(), isFree = weekday % 6 === 0, day = {};
    const add = (id, chance, least, more) => { if (random() < chance) day[id] = Math.round((least + random() * more) / 5) * 5 * MINUTE; };
    add('move', 0.5, 30, 30);
    if (weekday === 0) add('clean', 0.8, 30, 40);
    add('study', isFree ? 0.45 : 0.9, 50, 90);
    add('code', 0.4, 50, 90);
    add('cook', 0.5, 20, 25);
    add('read', isFree ? 0.8 : 0.5, 20, 100);
    days[key] = day;
    if (key === TODAY) break;
  }
  days[TODAY] = { study: 80 * MINUTE, move: 40 * MINUTE, none: 25 * MINUTE };
  return { [LOG]: { activities: ACTIVITIES.map(([id, name, anchors]) => ({ id, name, anchors })), on: 'study', days } };
}

export const app = {
  name: 'StandBy', base: '/standby/', at: NOW, seed,
  live: 'https://pranjalparashar1.github.io/standby/',
  folders: ['icons'], stamp: 12, // what ships besides the files in the main folder, and how much of the commit is stamped
  checks: 'scripts/check-app.mjs',
  versions: [['package.json', '"version": "', '"'], ['developer.js', "VERSION = '", "'"], ['PROGRESS.md', '**Version**: `v', '`']],
  ignore: /ERR_FAILED|Failed to load resource/,
  // Steps for `npm run safari`: a name, and what the page runs. Returning false fails the step.
  safari: [
    ['timer', "return /Study/.test(document.querySelector('#activity-btn').textContent)"],
    ['calendar', "document.querySelector('#daily-summary').click()"],
    ['calendar shows', "return document.querySelectorAll('.tile').length > 27 && document.querySelector('#graph').getBoundingClientRect().top < 5"],
    ['year', "document.querySelector('#graph-title').click()"],
    ['graph', "document.querySelector('#graph-title').click(); document.querySelector('[data-kind=each]').click()"],
    ['running totals', "document.querySelector('[data-kind=totals]').click()"],
    ['graph shows', "return !!document.querySelector('#graph-picture svg')"],
    ['back to the timer', "document.querySelector('[data-kind=calendar]').click(); document.querySelector('#graph-close').click()"],
    ['timer runs', "document.querySelector('#select-minutes').value = '10'; document.querySelector('#select-minutes').dispatchEvent(new Event('change', { bubbles: true })); document.querySelector('#start-btn').click()"],
    ['timer still runs', "return !document.querySelector('#standby-view').classList.contains('hidden')"],
  ],
  ready: (p) => p.until(() => document.querySelector('#activity-btn')?.textContent && document.querySelector('#select-minutes')?.options.length > 1, null, 'StandBy has started'),
};

const isDown = () => Math.abs(document.querySelector('#graph').getBoundingClientRect().top) < 2;
const isHome = () => document.querySelector('#setup-view').scrollTop === 0;
const calendar = async (p) => { await p.tap('#daily-summary'); await p.until(isDown, null, 'the calendar'); await p.wait(200); };
const tile = (day) => `.tile[data-position="${day - 1}"]`; // of December
const openDay = async (p, day) => { await calendar(p); await p.tap(tile(day)); await p.page.locator('.day').waitFor(); await p.wait(500); };
const start = async (p, minutes) => { await p.page.selectOption('#select-minutes', String(minutes)); await p.tap('#start-btn'); await p.page.locator('#standby-view').waitFor(); };
const today = async (p, id = 'study') => (await p.stored(LOG)).days[TODAY]?.[id] ?? 0;
const near = (value, wanted, room = 4000) => assert.ok(Math.abs(value - wanted) <= room, `${value} is not about ${wanted}`);

export const flows = [
  { name: 'opens empty the first time', phone: { storage: {} }, async run(p) {
    assert.match(await p.text('#daily-summary'), /0m/);
    await calendar(p);
  } },
  { name: 'a timer counts, pauses and stops', async run(p) {
    const before = await today(p);
    await start(p, 10);
    await p.skip(2 * MINUTE);
    await p.wait(1100);
    await p.tap('#pause-btn');
    await p.until(([key, day, was]) => JSON.parse(localStorage.getItem(key)).days[day].study > was, [LOG, TODAY, before], 'the time is counted');
    near((await today(p)) - before, 2 * MINUTE);
    const paused = await today(p);
    await p.skip(5 * MINUTE);
    await p.tap('#cancel-btn');
    await p.page.locator('#standby-view').waitFor({ state: 'hidden' });
    assert.equal(await today(p), paused); // nothing is counted while it rests
    assert.equal(await p.page.inputValue('#select-minutes'), '10'); // the length stays chosen
  } },
  { name: 'a timer runs on while StandBy is closed, and ends', async run(p) {
    const before = await today(p);
    await start(p, 10);
    await p.page.reload();
    await app.ready(p);
    await p.page.locator('#standby-view').waitFor();
    await p.skip(11 * MINUTE);
    await p.until(([key, day, was]) => JSON.parse(localStorage.getItem(key)).days[day].study === was + 600000, [LOG, TODAY, before], 'ten minutes are counted, no more');
  } },
  { name: 'the time goes to the activity picked', async run(p) {
    await p.tap('#activity-btn');
    await p.tap('.menu [data-id="code"]');
    await p.until(() => /Coding/.test(document.querySelector('#activity-btn').textContent));
    await start(p, 5);
    await p.skip(MINUTE);
    await p.wait(1100);
    await p.tap('#cancel-btn');
    await p.page.locator('#standby-view').waitFor({ state: 'hidden' });
    near(await today(p, 'code'), MINUTE);
    assert.equal(await today(p), 80 * MINUTE);
  } },
  { name: 'a swipe goes to the calendar and back', async run(p) {
    await p.swipe(200, 650, 200, 200);
    await p.until(isDown, null, 'the calendar');
    await p.wait(500);
    await p.swipe(200, 300, 200, 780);
    await p.until(isHome, null, 'the timer');
  } },
  { name: 'the calendar zooms out to the year and into a month', async run(p) {
    await calendar(p);
    await p.tap('#graph-title');
    await p.until(() => document.querySelector('#graph-title').textContent.trim() === '2026');
    await p.tap('.year-month:nth-child(3)');
    await p.until(() => /March/.test(document.querySelector('#graph-title').textContent));
    await p.until(() => document.querySelector('#year-grid').hidden);
  } },
  { name: 'the days line up into both graphs and come back', async run(p) {
    await calendar(p);
    for (const kind of ['each', 'totals', 'calendar']) {
      await p.tap(`[data-kind="${kind}"]`);
      await p.until((k) => document.querySelector('#graph-kind').dataset.shows === k && !document.querySelector('.is-lining-up'), kind);
      await p.wait(900);
      assert.equal(await p.page.evaluate(() => !!document.querySelector('#graph-picture svg')), kind !== 'calendar');
    }
  } },
  { name: 'a day opens, time is removed and taken back', async run(p) {
    const before = JSON.stringify((await p.stored(LOG)).days[TODAY]);
    await openDay(p, 29);
    await p.tap('.day .band[data-id="move"] button');
    await p.tap(p.page.locator('.time-card button', { hasText: 'Remove' }));
    await p.until(([key, day]) => !JSON.parse(localStorage.getItem(key)).days[day].move, [LOG, TODAY], 'the time is gone');
    await p.tap('#notice button');
    await p.until(([key, day, was]) => JSON.stringify(JSON.parse(localStorage.getItem(key)).days[day]) === was, [LOG, TODAY, before], 'the time is back');
  } },
  { name: 'opens without a connection', phone: { worker: true }, async run(p) {
    await p.page.evaluate(() => navigator.serviceWorker.ready);
    await p.context.setOffline(true);
    await p.page.reload();
    await app.ready(p);
    await p.context.setOffline(false);
  } },
];

// Paused, so that the picture is the same every time
const paused = { ...seed(), standby_timer_state_v2: { status: 'paused', durationMs: 25 * MINUTE, remainingMs: 14 * MINUTE, loggedMs: 11 * MINUTE, endTimeMs: null, pausedAtMs: Date.parse(`${NOW}+05:30`), activityId: 'study' } };
// What `npm run look` compares: a name, what the phone starts with, and how to get there
export const screens = [
  { name: 'timer' },
  { name: 'timer-sideways', phone: { w: 852, h: 393 } },
  { name: 'activities', async go(p) { await p.tap('#activity-btn'); await p.wait(400); } },
  { name: 'paused', phone: { storage: paused } },
  { name: 'paused-sideways', phone: { w: 852, h: 393, storage: paused } },
  { name: 'calendar', go: calendar },
  { name: 'calendar-sideways', phone: { w: 852, h: 393 }, go: calendar },
  { name: 'calendar-menu', async go(p) { await calendar(p); await p.tap('#graph-more'); await p.wait(400); } },
  { name: 'year', async go(p) { await calendar(p); await p.tap('#graph-title'); await p.wait(700); } },
  { name: 'each-day', async go(p) { await calendar(p); await p.tap('[data-kind="each"]'); await p.wait(2200); } },
  { name: 'running-totals', async go(p) { await calendar(p); await p.tap('[data-kind="totals"]'); await p.wait(2200); } },
  { name: 'day', go: (p) => openDay(p, 29) },
  { name: 'time-card', async go(p) { await openDay(p, 29); await p.tap('.day .band[data-id="move"] button'); await p.wait(500); } },
  { name: 'first-day', phone: { storage: {} } },
  { name: 'first-day-calendar', phone: { storage: {} }, go: calendar },
];
