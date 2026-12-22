import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatRemaining,
  formatElapsed,
  getStopwatchElapsedMs,
  computeElapsedProgress,
  getRemainingMs,
  createRunningTimer,
  pauseTimerState,
  resumeTimerState,
  computeUnloggedElapsedMs,
  getLocalDateKey,
  formatCumulative,
  readTimerState,
  readStopwatchState,
  readCounterState,
  getGoalProgress,
  getLastActiveMs,
  addToDailyTotal,
} from '../timer-core.js';

test('formatRemaining formats MM:SS and H:MM:SS cleanly with ceiling semantics', () => {
  assert.deepEqual(formatRemaining(0), { text: '0:00', hasHours: false, totalSeconds: 0 });
  assert.deepEqual(formatRemaining(1), { text: '0:01', hasHours: false, totalSeconds: 1 });
  assert.deepEqual(formatRemaining(544_000), { text: '9:04', hasHours: false, totalSeconds: 544 });
  assert.deepEqual(formatRemaining(25 * 60 * 1000), { text: '25:00', hasHours: false, totalSeconds: 1500 });
  assert.deepEqual(formatRemaining(3661 * 1000), { text: '1:01:01', hasHours: true, totalSeconds: 3661 });
  assert.deepEqual(formatRemaining(-500), { text: '0:00', hasHours: false, totalSeconds: 0 });
});

test('computeElapsedProgress grows from 0 at start to 1 at finish', () => {
  assert.equal(computeElapsedProgress(1000, 1000), 0);
  assert.equal(computeElapsedProgress(750, 1000), 0.25);
  assert.equal(computeElapsedProgress(500, 1000), 0.5);
  assert.equal(computeElapsedProgress(0, 1000), 1);
  assert.equal(computeElapsedProgress(-10, 1000), 1);
  assert.equal(computeElapsedProgress(1500, 1000), 0);
  assert.equal(computeElapsedProgress(500, 0), 0);
});

test('timer lifecycle: start, pause, resume, finish', () => {
  const t0 = 1_000_000;
  const running = createRunningTimer(10_000, t0);
  assert.equal(running.status, 'running');
  assert.equal(getRemainingMs(running, t0 + 3000), 7000);

  const paused = pauseTimerState(running, t0 + 3000);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.remainingMs, 7000);
  assert.equal(getRemainingMs(paused, t0 + 99_000), 7000);

  const resumed = resumeTimerState(paused, t0 + 20_000);
  assert.equal(resumed.status, 'running');
  assert.equal(getRemainingMs(resumed, t0 + 25_000), 2000);
  assert.equal(getRemainingMs(resumed, t0 + 28_000), 0);
});

test('computeUnloggedElapsedMs tracks early stop accurately without double-counting', () => {
  const t0 = 1_000_000;
  const twentyFiveMin = 25 * 60 * 1000;
  const fifteenMin = 15 * 60 * 1000;

  const running = createRunningTimer(twentyFiveMin, t0);
  // Stop after 15 minutes -> logs exactly 15 minutes
  assert.equal(computeUnloggedElapsedMs(running, t0 + fifteenMin), fifteenMin);

  // Pause after 10 minutes, wait 30 minutes paused, stop -> logs only 10 minutes
  const tenMin = 10 * 60 * 1000;
  const paused = pauseTimerState(running, t0 + tenMin);
  assert.equal(computeUnloggedElapsedMs(paused, t0 + tenMin + 30 * 60 * 1000), tenMin);

  // Already logged full duration -> returns 0 (no double counting)
  const finished = { ...running, status: 'finished', remainingMs: 0, loggedMs: twentyFiveMin };
  assert.equal(computeUnloggedElapsedMs(finished, t0 + twentyFiveMin + 5000), 0);
});

test('formatCumulative and getLocalDateKey format cleanly', () => {
  assert.equal(formatCumulative(0), '0m');
  assert.equal(formatCumulative(15 * 60 * 1000), '15m');
  assert.equal(formatCumulative(60 * 60 * 1000), '1h');
  assert.equal(formatCumulative(85 * 60 * 1000), '1h 25m');

  const d = new Date(2026, 11, 18, 14, 30, 0);
  assert.equal(getLocalDateKey(d), '2026-12-18');
});

test('formatElapsed and getStopwatchElapsedMs track stopwatch time cleanly', () => {
  assert.deepEqual(formatElapsed(0), { text: '0:00', hasHours: false, totalSeconds: 0 });
  assert.deepEqual(formatElapsed(999), { text: '0:00', hasHours: false, totalSeconds: 0 });
  assert.deepEqual(formatElapsed(1000), { text: '0:01', hasHours: false, totalSeconds: 1 });
  assert.deepEqual(formatElapsed(65_400), { text: '1:05', hasHours: false, totalSeconds: 65 });
  assert.deepEqual(formatElapsed(3661_900), { text: '1:01:01', hasHours: true, totalSeconds: 3661 });

  const t0 = 5_000_000;
  assert.equal(getStopwatchElapsedMs({ status: 'idle', accumulatedMs: 0 }, t0), 0);
  assert.equal(
    getStopwatchElapsedMs({ status: 'running', startedAtMs: t0, accumulatedMs: 2000 }, t0 + 3500),
    5500
  );
  assert.equal(
    getStopwatchElapsedMs({ status: 'paused', startedAtMs: null, accumulatedMs: 5500 }, t0 + 99_000),
    5500
  );
});

test('1.0.2: a timer counts towards the day it ended, not the day the app is next opened', () => {
  const min = 60_000;
  const ended = new Date(2026, 11, 21, 23, 30).getTime();
  const nextMorning = new Date(2026, 11, 22, 9, 0).getTime();
  const running = createRunningTimer(50 * min, ended - 50 * min);
  assert.equal(getLastActiveMs(running, nextMorning), ended);
  assert.deepEqual(addToDailyTotal(null, 50 * min, ended), { date: '2026-12-21', totalMs: 50 * min });

  const paused = pauseTimerState(running, ended - 10 * min);
  assert.equal(getLastActiveMs(paused, nextMorning), ended - 10 * min);
  assert.equal(getLastActiveMs(resumeTimerState(paused, nextMorning), nextMorning), nextMorning);

  const today = { date: '2026-12-22', totalMs: 5 * min };
  assert.equal(addToDailyTotal(today, 50 * min, ended), today);
  assert.equal(addToDailyTotal(today, 20 * min, nextMorning).totalMs, 25 * min);
});

test('1.0.2: a timer that crosses midnight adds only the part after midnight to the new day', () => {
  const ended = new Date(2026, 11, 22, 0, 20).getTime();
  assert.deepEqual(addToDailyTotal({ date: '2026-12-21', totalMs: 9 }, 30 * 60_000, ended), {
    date: '2026-12-22',
    totalMs: 20 * 60_000,
  });
});

test('1.0.2: saved timers and stopwatches that cannot be resumed are set aside', () => {
  const good = createRunningTimer(60_000, 1000);
  assert.equal(readTimerState(good), good);
  const oldPaused = { status: 'paused', durationMs: 60_000, endTimeMs: null, remainingMs: 5000, loggedMs: 0 };
  assert.equal(readTimerState(oldPaused), oldPaused);
  for (const bad of [
    null,
    { ...good, endTimeMs: null },
    { ...good, durationMs: -5 },
    { ...good, status: 'zzz' },
    { status: 'paused', durationMs: 60_000 },
  ]) {
    assert.equal(readTimerState(bad), null);
  }
  const stopwatch = { status: 'running', startedAtMs: 1000, accumulatedMs: 0 };
  assert.equal(readStopwatchState(stopwatch), stopwatch);
  assert.equal(readStopwatchState({ status: 'running', accumulatedMs: 0 }), null);
  assert.equal(readStopwatchState({ status: 'zzz', accumulatedMs: 0 }), null);
});

test('a saved count is checked, and older ones without a goal still load', () => {
  assert.deepEqual(readCounterState({ active: true, count: 7 }), { count: 7, goal: 0 });
  assert.deepEqual(readCounterState({ count: 7.9, goal: 15 }), { count: 7, goal: 15 });
  assert.deepEqual(readCounterState({ count: 7, goal: 'x' }), { count: 7, goal: 0 });
  assert.equal(readCounterState({ count: null }), null);
  assert.equal(readCounterState(null), null);
});

test('goal progress fills to the goal, then reports how far past it the count is', () => {
  assert.deepEqual(getGoalProgress({ count: 9, goal: 0 }), { share: 0, met: false, over: 0 });
  assert.deepEqual(getGoalProgress({ count: 5, goal: 20 }), { share: 0.25, met: false, over: 0 });
  assert.deepEqual(getGoalProgress({ count: 20, goal: 20 }), { share: 1, met: true, over: 0 });
  assert.deepEqual(getGoalProgress({ count: 22, goal: 20 }), { share: 1, met: false, over: 2 });
});
