import test from 'node:test';
import assert from 'node:assert/strict';
import { addTime, amountOn, dayTotal, deleteGoal, logFromDaily, readLog, saveGoal, setTime, shadeOn, timeOn } from '../goal-log.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const study = () => readLog({ goals: [{ id: 'a', name: 'Study', set: [['2026-12-20', 3 * HOUR]] }], on: 'a' });

test("1.13.0: the total saved by earlier versions becomes that day's time without a goal", () => {
  const log = logFromDaily({ date: '2026-12-29', totalMs: 42 * MIN });
  assert.deepEqual(log, { goals: [], on: 'none', days: { '2026-12-29': { none: 42 * MIN } } });
  assert.deepEqual(logFromDaily(null).days, {});
  assert.deepEqual(logFromDaily({ date: '2026-12-29', totalMs: 0 }).days, {});
});

test('1.13.0: time goes to the day and the goal it was for, in as many pieces as it comes', () => {
  const log = study();
  const noon = new Date(2026, 11, 29, 12).getTime();
  addTime(log, 'a', 25 * MIN, noon);
  addTime(log, 'a', 5 * MIN, noon + HOUR);
  addTime(log, undefined, 10 * MIN, noon + HOUR); // no goal, as in timers from before v1.13.0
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

test('1.13.0: a changed goal counts from that day, and twice in a day the last one stands', () => {
  const log = study();
  saveGoal(log, 'a', 'Study', HOUR, '2026-12-29');
  saveGoal(log, 'a', 'Exam', 2 * HOUR, '2026-12-29');
  const [goal] = log.goals;
  assert.equal(goal.name, 'Exam');
  assert.equal(goal.set.length, 2);
  assert.equal(amountOn(goal, '2026-12-28'), 3 * HOUR);
  assert.equal(amountOn(goal, '2026-12-29'), 2 * HOUR);
  assert.equal(amountOn(goal, '2026-12-01'), 3 * HOUR); // before the goal was made
});

test("1.13.0: deleting a goal keeps its time as the day's, and moves on to another goal", () => {
  const log = study();
  saveGoal(log, null, 'Guitar', HOUR, '2026-12-29');
  assert.notEqual(log.on, 'a');
  log.on = 'a';
  log.days = { '2026-12-28': { a: HOUR }, '2026-12-29': { a: MIN, none: MIN } };
  deleteGoal(log, 'a');
  assert.deepEqual(log.days, { '2026-12-28': { none: HOUR }, '2026-12-29': { none: 2 * MIN } });
  assert.equal(log.on, log.goals[0].id);
});

test('1.13.0: a damaged entry in the saved log is left out and the rest is kept', () => {
  const log = readLog({
    goals: [null, { id: 'a', name: 'Study', set: [['2026-12-20', HOUR], ['x', 5], null] }, { id: 'b', name: 'B', set: [] }],
    on: 'b',
    days: { '2026-12-28': { a: HOUR, b: MIN, none: 'x' }, nonsense: { a: 1 }, '2026-12-29': null },
  });
  assert.deepEqual(log.goals, [{ id: 'a', name: 'Study', set: [['2026-12-20', HOUR]] }]);
  assert.equal(log.on, 'none');
  assert.deepEqual(log.days, { '2026-12-28': { a: HOUR, none: MIN } });
});

test('1.14.0: a day is in one of three shades on the way to the goal, and bright only once it is reached', () => {
  const log = study();
  const [goal] = log.goals;
  const at = (ms) => {
    setTime(log, 'a', '2026-12-29', ms);
    return shadeOn(log, goal, '2026-12-29');
  };
  assert.deepEqual([0, 1, HOUR - 1, HOUR, 2 * HOUR, 3 * HOUR - 1, 3 * HOUR, 5 * HOUR].map(at), [0, 1, 1, 2, 3, 3, 4, 4]);
  at(0);
  assert.deepEqual(log.days['2026-12-29'], {});
});
