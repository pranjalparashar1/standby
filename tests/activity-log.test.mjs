import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLORS,
  activityColor,
  addTime,
  dayTotal,
  deleteActivity,
  logFromDaily,
  moveTime,
  pileOf,
  readLog,
  runsOf,
  saveActivity,
  seriesOf,
  setTime,
  spread,
  timeOn,
} from '../activity-log.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const study = () => readLog({ activities: [{ id: 'a', name: 'Study', anchors: ['P3'] }], on: 'a' });

test("1.13.0: the total saved by earlier versions becomes that day's time without an activity", () => {
  const log = logFromDaily({ date: '2026-12-29', totalMs: 42 * MIN });
  assert.deepEqual(log, { activities: [], on: 'none', days: { '2026-12-29': { none: 42 * MIN } }, runs: [] });
  assert.deepEqual(logFromDaily(null).days, {});
  assert.deepEqual(logFromDaily({ date: '2026-12-29', totalMs: 0 }).days, {});
});

test('1.13.0: time goes to the day and the activity it was for, in as many pieces as it comes', () => {
  const log = study();
  const noon = new Date(2026, 11, 29, 12).getTime();
  addTime(log, 'a', 25 * MIN, noon);
  addTime(log, 'a', 5 * MIN, noon + HOUR);
  addTime(log, undefined, 10 * MIN, noon + HOUR); // no activity, as in timers from before v1.13.0
  addTime(log, 'deleted', MIN, noon + HOUR);
  assert.equal(timeOn(log, 'a', '2026-12-29'), 30 * MIN);
  assert.equal(timeOn(log, 'none', '2026-12-29'), 11 * MIN);
  assert.equal(dayTotal(log, '2026-12-29'), 41 * MIN);
});

test('1.13.0: a timer that crosses midnight gives each day its part', () => {
  const log = study();
  addTime(log, 'a', 30 * MIN, new Date(2026, 11, 30, 0, 20).getTime());
  assert.equal(timeOn(log, 'a', '2026-12-29'), 10 * MIN);
  assert.equal(timeOn(log, 'a', '2026-12-30'), 20 * MIN);
  addTime(log, 'a', 10 * MIN, new Date(2027, 0, 1).getTime()); // ends on the stroke of midnight
  assert.equal(timeOn(log, 'a', '2026-12-31'), 10 * MIN);
  assert.equal(log.days['2027-01-01'], undefined);
});

test('1.15.0: goals from 1.14.0 become activities, with all of their time', () => {
  const log = readLog({
    goals: [{ id: 'a', name: 'Study', set: [['2026-12-20', 3 * HOUR]] }, { id: 'b', name: 'Guitar', set: [] }],
    on: 'b',
    days: { '2026-12-28': { a: HOUR, b: MIN, none: 2 * MIN } },
  });
  assert.deepEqual(log, {
    activities: [{ id: 'a', name: 'Study', anchors: [] }, { id: 'b', name: 'Guitar', anchors: [] }],
    on: 'b',
    days: { '2026-12-28': { a: HOUR, b: MIN, none: 2 * MIN } },
    runs: [],
  });
  assert.deepEqual(readLog(JSON.parse(JSON.stringify(log))), log);
});

test('1.15.0: a new activity is the one in use, and changing another leaves that alone', () => {
  const log = study();
  saveActivity(log, null, 'Guitar', []);
  const [first, second] = log.activities;
  assert.equal(log.on, second.id);
  saveActivity(log, 'a', 'Exam', ['P1', 'P3']);
  assert.deepEqual(first, { id: 'a', name: 'Exam', anchors: ['P1', 'P3'] });
  assert.equal(log.on, second.id);
});

test("1.15.0: deleting an activity keeps its time as the day's, and moves on to another", () => {
  const log = study();
  saveActivity(log, null, 'Guitar', []);
  log.on = 'a';
  log.days = { '2026-12-28': { a: HOUR }, '2026-12-29': { a: MIN, none: MIN } };
  deleteActivity(log, 'a');
  assert.deepEqual(log.days, { '2026-12-28': { none: HOUR }, '2026-12-29': { none: 2 * MIN } });
  assert.equal(log.on, log.activities[0].id);
});

test('1.15.0: a damaged entry in the saved log is left out and the rest is kept', () => {
  const log = readLog({
    activities: [null, { id: 'a', name: 'Study', anchors: ['P3', 'P9', 3] }, { id: 'b' }],
    on: 'b',
    days: { '2026-12-28': { a: HOUR, b: MIN, none: 'x' }, nonsense: { a: 1 }, '2026-12-29': null },
  });
  assert.deepEqual(log.activities, [{ id: 'a', name: 'Study', anchors: ['P3'] }]);
  assert.equal(log.on, 'none');
  assert.deepEqual(log.days, { '2026-12-28': { a: HOUR, none: MIN } });
});

test('1.15.0: time under two anchors counts for both, and once in all', () => {
  const log = readLog({
    activities: [
      { id: 'a', name: 'Study', anchors: ['P3'] },
      { id: 'b', name: 'Reading', anchors: ['P1', 'P3'] },
      { id: 'c', name: 'Guitar', anchors: [] },
    ],
    days: { '2026-12-28': { a: HOUR, b: MIN }, '2026-12-29': { c: 5 * MIN, none: MIN } },
  });
  const dates = ['2026-12-28', '2026-12-29'];
  const totals = ({ list }) => Object.fromEntries(list.map(({ id, total }) => [id, total / MIN]));
  assert.deepEqual(totals(seriesOf(log, dates, true)), { P1: 1, P2: 0, P3: 61, P0: 0, none: 6 });
  assert.deepEqual(totals(seriesOf(log, dates, false)), { b: 1, a: 60, c: 5, none: 1 });
  assert.deepEqual(seriesOf(log, dates, true).all, [61 * MIN, 6 * MIN]);
  assert.equal(seriesOf(log, ['2026-12-28'], false).list.some(({ id }) => id === 'none'), false);
});

test('1.15.0: an activity has the color of its first anchor, and two under one anchor differ', () => {
  const log = study();
  saveActivity(log, null, 'Law', ['P3', 'P1']);
  assert.equal(activityColor(log, 'a'), '#0a84ff');
  assert.notEqual(activityColor(log, log.on), '#0a84ff');
});

test('1.15.0: a line breaks on a day with no time', () => {
  assert.deepEqual(runsOf([5, 5, 0, 5, 0, 0, 5, 5, 5]), [[0, 1], [3, 3], [6, 8]]);
  assert.deepEqual(runsOf([0, 0]), []);
});

test('1.15.0: correcting a day to nothing takes the time off it', () => {
  const log = study();
  setTime(log, 'a', '2026-12-29', HOUR);
  assert.equal(timeOn(log, 'a', '2026-12-29'), HOUR);
  setTime(log, 'a', '2026-12-29', 0);
  assert.deepEqual(log.days['2026-12-29'], {});
});

test('1.15.1: when the timer ran is kept, in one piece over midnight, and survives a save', () => {
  const log = study();
  const end = new Date(2026, 11, 30, 0, 20).getTime();
  addTime(log, 'a', 30 * MIN, end);
  addTime(log, 'a', 300, end + HOUR); // under half a second counts for the day but isn't a run
  assert.deepEqual(log.runs, [[end / 1000 - 1800, 1800, 'a']]);
  const again = readLog({ ...JSON.parse(JSON.stringify(log)), runs: [...log.runs, null, ['x', 1, 'a']] });
  assert.deepEqual(again.runs, log.runs);
  deleteActivity(again, 'a');
  assert.equal(again.runs[0][2], 'none');
});

test('1.16.0: names beside the lines keep apart, in order, inside the graph', () => {
  assert.deepEqual(spread([50, 20, 52, 51], 15, 0, 200), [50, 20, 80, 65]);
  assert.deepEqual(spread([98, 99, 100], 15, 0, 100), [70, 85, 100]);
  assert.deepEqual(spread([], 15, 0, 100), []);
});

test("1.17.0: every activity's color carries the timer's black digits", () => {
  const light = (hex) =>
    [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  for (const color of Object.values(COLORS).flat()) {
    assert.ok((light(color) + 0.05) / 0.05 >= 4.5, `${color} is too dark`);
  }
});

test('1.20.0: time moves to another activity, in part or whole, and the day keeps its total', () => {
  const log = study();
  const noon = new Date(2026, 11, 29, 12).getTime();
  addTime(log, null, 116 * MIN + 20_000, noon);
  addTime(log, null, 30 * MIN, new Date(2026, 11, 29, 0, 10).getTime()); // 20 minutes of it on the 28th
  moveTime(log, ['2026-12-29'], 'none', 'a', 60 * MIN);
  assert.equal(timeOn(log, 'a', '2026-12-29'), 60 * MIN);
  assert.equal(dayTotal(log, '2026-12-29'), 126 * MIN + 20_000);
  assert.deepEqual(log.runs.map((run) => run[2]), ['none', 'none']);
  moveTime(log, ['2026-12-29'], 'none', 'a');
  assert.deepEqual(log.days['2026-12-29'], { a: 126 * MIN + 20_000 });
  assert.deepEqual(log.runs.map((run) => run[2]), ['a', 'none']); // the second began on another day
  moveTime(log, ['2026-12-28', '2026-12-29'], 'a', 'none');
  moveTime(log, ['2026-12-28', '2026-12-29'], 'none', 'a');
  assert.deepEqual(log.days, { '2026-12-28': { a: 20 * MIN }, '2026-12-29': { a: 126 * MIN + 20_000 } });
  assert.deepEqual(log.runs.map((run) => run[2]), ['a', 'a']);
  moveTime(log, ['2026-12-29'], 'a', 'a');
  assert.equal(dayTotal(log, '2026-12-29'), 126 * MIN + 20_000);
});

test('1.22.0: a pile on the calendar is as tall as the time there was, by activity and by anchor', () => {
  const day = '2026-12-29';
  const log = readLog({
    activities: [
      { id: 'a', name: 'Study', anchors: ['P3'] },
      { id: 'b', name: 'Reading', anchors: ['P1', 'P3'] },
      { id: 'c', name: 'Nap', anchors: [] },
    ],
    days: { [day]: { a: 30 * MIN, b: 20 * MIN, c: 5 * MIN, none: 10 * MIN }, '2026-12-28': { b: 10 * MIN } },
  });
  const pile = (dates, byAnchor) => pileOf(log, dates, byAnchor).map(({ id, ms }) => [id, ms / MIN]);
  assert.deepEqual(pile([day], false), [['b', 20], ['a', 30], ['c', 5], ['none', 10]]);
  assert.deepEqual(pile([day], true), [['P1', 10], ['P3', 40], ['none', 15]]); // shared time is split
  assert.deepEqual(pile(['2026-12-28', day], false)[0], ['b', 30]);
  assert.deepEqual(pile(['2026-12-01'], true), []);
});
