import test from 'node:test';
import assert from 'node:assert/strict';
import { addTime, dayTotal, deleteActivity, moveTime, readLog, saveActivity } from '../activity-log.js';
import { buildBackup, readBackup, restoreLog } from '../backup.js';

const MIN = 60_000;
const D = '2026-12-29';
const at = (hour, minute = 0) => new Date(2026, 11, 29, hour, minute).getTime();
const phone = () => {
  const log = readLog({
    activities: [{ id: 'a', name: 'Study', anchors: ['P3', 'P1'] }, { id: 'b', name: 'Guitar', anchors: [] }],
    on: 'a',
    days: { '2026-12-20': { a: 90 * MIN, none: 5 * MIN } }, // from before the timer's hours were kept
  });
  addTime(log, 'a', 25 * MIN, at(9));
  addTime(log, 'b', 40 * MIN, at(0, 10)); // half an hour of it on the 28th
  return log;
};
const saved = (log) => readBackup(buildBackup(log));
const empty = () => readLog(null);

test('1.21.0: a backup holds the whole log, and an empty phone gets all of it back', () => {
  const log = phone();
  assert.deepEqual(saved(log), log);
  const result = restoreLog(empty(), saved(log));
  assert.deepEqual(result.log.days, log.days);
  assert.deepEqual(result.log.activities, log.activities);
  assert.equal(result.log.on, 'a');
  assert.equal(result.log.runs.length, 2);
  assert.deepEqual([result.days, result.activities], [3, 2]);
});

test('1.21.0: restoring twice, or onto the phone it came from, changes nothing', () => {
  const log = phone();
  const backup = saved(log);
  const same = (now) => {
    const { log: after, days, activities } = restoreLog(now, backup);
    assert.deepEqual([after.days, after.activities, days, activities], [now.days, now.activities, 0, 0]);
  };
  same(log);
  same(restoreLog(empty(), backup).log);
  addTime(log, 'a', 10 * MIN, at(12)); // carried on since
  moveTime(log, [D], 'a', 'b', 20 * MIN);
  same(log);
});

test('1.21.0: a new phone that has counted already keeps that and gets the rest', () => {
  const backup = saved(phone());
  const fresh = empty();
  saveActivity(fresh, null, 'study ', ['P2']);
  addTime(fresh, fresh.on, 5 * MIN, at(15));
  const { log } = restoreLog(fresh, backup);
  assert.deepEqual(log.activities.map(({ name }) => name), ['study ', 'Guitar']);
  assert.equal(log.days[D][fresh.on], 30 * MIN);
  assert.equal(dayTotal(log, D), 40 * MIN);
  assert.equal(restoreLog(log, backup).days, 0);
});

test('1.21.0: a deleted activity comes back with its time, and no minute counts twice', () => {
  const log = phone();
  const backup = saved(log);
  const before = log.days;
  const after = structuredClone(log);
  deleteActivity(after, 'a');
  addTime(after, null, 3 * MIN, at(16));
  const { log: back } = restoreLog(after, backup);
  assert.equal(back.days[D].a, 25 * MIN);
  assert.equal(back.days[D].none, 3 * MIN);
  assert.equal(back.days['2026-12-20'].a, before['2026-12-20'].a);
  assert.equal(dayTotal(back, '2026-12-20'), 95 * MIN);
  assert.equal(back.runs.find(([, length]) => length === 1500)[2], 'a');
});

test('1.21.0: stretches missing from a day this phone also counted on are added', () => {
  const old = phone();
  const other = structuredClone(old);
  addTime(old, 'a', 10 * MIN, at(18));
  addTime(other, 'a', 15 * MIN, at(20));
  assert.equal(dayTotal(restoreLog(old, saved(other)).log, D), dayTotal(old, D) + 15 * MIN);
});

test('1.21.0: any other file is refused', () => {
  for (const text of ['', 'hello', '[]', 'null', '{"app":"scale","log":{"days":{}}}', '{"app":"standby"}']) {
    assert.throws(() => readBackup(text), { reason: 'not-backup' });
  }
  assert.throws(() => readBackup('{"app":"standby","format":2,"log":{"days":{}}}'), { reason: 'newer' });
});
