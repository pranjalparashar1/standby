import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatRemaining,
  computeProgress,
  getRemainingMs,
  createRunningTimer,
  pauseTimerState,
  resumeTimerState,
  formatClock,
  getAnalogAngles,
} from '../timer-core.js';

test('formatRemaining formats MM:SS and H:MM:SS cleanly with ceiling semantics', () => {
  assert.deepEqual(formatRemaining(0), { text: '0:00', hasHours: false, totalSeconds: 0 });
  assert.deepEqual(formatRemaining(1), { text: '0:01', hasHours: false, totalSeconds: 1 });
  assert.deepEqual(formatRemaining(544_000), { text: '9:04', hasHours: false, totalSeconds: 544 });
  assert.deepEqual(formatRemaining(25 * 60 * 1000), { text: '25:00', hasHours: false, totalSeconds: 1500 });
  assert.deepEqual(formatRemaining(3661 * 1000), { text: '1:01:01', hasHours: true, totalSeconds: 3661 });
  assert.deepEqual(formatRemaining(-500), { text: '0:00', hasHours: false, totalSeconds: 0 });
});

test('computeProgress clamps accurately between 0 and 1', () => {
  assert.equal(computeProgress(1000, 1000), 1);
  assert.equal(computeProgress(500, 1000), 0.5);
  assert.equal(computeProgress(0, 1000), 0);
  assert.equal(computeProgress(-10, 1000), 0);
  assert.equal(computeProgress(1500, 1000), 1);
  assert.equal(computeProgress(500, 0), 0);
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

test('formatClock handles 12-hour and 24-hour modes', () => {
  const sample = new Date(2026, 11, 18, 13, 5, 30); // Fri 18 Dec 13:05:30
  const f12 = formatClock(sample, false);
  assert.equal(f12.timeText, '1:05');
  assert.equal(f12.dateText, 'FRI 18 DEC');

  const f24 = formatClock(sample, true);
  assert.equal(f24.timeText, '13:05');
});

test('getAnalogAngles returns accurate hand degrees', () => {
  const sample = new Date(2026, 11, 18, 3, 0, 0, 0);
  const angles = getAnalogAngles(sample);
  assert.equal(angles.hourDeg, 90);
  assert.equal(angles.minuteDeg, 0);
  assert.equal(angles.secondDeg, 0);
});
