/**
 * Pure timer math, formatting, and state serialization.
 * Zero dependencies — shared between browser app.js and Node unit tests.
 */

export const PRESETS_MINUTES = [5, 10, 15, 25, 45, 60];

export const STORAGE_KEY = 'standby_timer_state_v1';
export const PREFS_KEY = 'standby_prefs_v1';

/**
 * Format remaining milliseconds for StandBy display.
 * Uses ceiling to seconds while running so "10:00" doesn't immediately flash "9:59"
 * and "0:01" stays visible for its full final second before hitting "0:00".
 */
export function formatRemaining(remainingMs) {
  const clamped = Math.max(0, remainingMs);
  const totalSeconds = Math.ceil(clamped / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n) => String(n).padStart(2, '0');

  if (hours > 0) {
    return {
      text: `${hours}:${pad(minutes)}:${pad(seconds)}`,
      hasHours: true,
      totalSeconds,
    };
  }
  return {
    text: `${minutes}:${pad(seconds)}`,
    hasHours: false,
    totalSeconds,
  };
}

/**
 * Compute normalized remaining progress in [0, 1].
 * 1 = full bar (just started), 0 = empty bar (finished).
 */
export function computeProgress(remainingMs, durationMs) {
  if (!durationMs || durationMs <= 0) return 0;
  const ratio = remainingMs / durationMs;
  if (ratio <= 0) return 0;
  if (ratio >= 1) return 1;
  return ratio;
}

/**
 * Resolve current remaining milliseconds from a persisted timer state at `nowMs`.
 */
export function getRemainingMs(state, nowMs = Date.now()) {
  if (!state || state.status === 'idle') {
    return state?.durationMs ?? 0;
  }
  if (state.status === 'running') {
    return Math.max(0, state.endTimeMs - nowMs);
  }
  if (state.status === 'paused') {
    return Math.max(0, state.remainingMs ?? 0);
  }
  if (state.status === 'finished') {
    return 0;
  }
  return 0;
}

/**
 * Create a new running timer state.
 */
export function createRunningTimer(durationMs, nowMs = Date.now()) {
  const safeDuration = Math.max(1000, Math.round(durationMs));
  return {
    status: 'running',
    durationMs: safeDuration,
    endTimeMs: nowMs + safeDuration,
    remainingMs: safeDuration,
  };
}

/**
 * Pause a running timer state.
 */
export function pauseTimerState(state, nowMs = Date.now()) {
  if (!state || state.status !== 'running') return state;
  const remainingMs = Math.max(0, state.endTimeMs - nowMs);
  if (remainingMs <= 0) {
    return {
      ...state,
      status: 'finished',
      remainingMs: 0,
      endTimeMs: nowMs,
    };
  }
  return {
    ...state,
    status: 'paused',
    remainingMs,
    endTimeMs: null,
  };
}

/**
 * Resume a paused timer state.
 */
export function resumeTimerState(state, nowMs = Date.now()) {
  if (!state || state.status !== 'paused') return state;
  const remainingMs = Math.max(0, state.remainingMs ?? 0);
  if (remainingMs <= 0) {
    return {
      ...state,
      status: 'finished',
      remainingMs: 0,
      endTimeMs: nowMs,
    };
  }
  return {
    ...state,
    status: 'running',
    endTimeMs: nowMs + remainingMs,
  };
}

/**
 * Format clock time (digital) and date label.
 */
export function formatClock(date, use24Hour = false) {
  let hours = date.getHours();
  const minutes = String(date.getMinutes()).padStart(2, '0');
  const seconds = date.getSeconds();

  if (!use24Hour) {
    hours = hours % 12 || 12;
  } else {
    hours = String(hours).padStart(2, '0');
  }

  const days = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
  const months = [
    'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
    'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
  ];

  return {
    timeText: `${hours}:${minutes}`,
    dateText: `${days[date.getDay()]} ${date.getDate()} ${months[date.getMonth()]}`,
    hours24: date.getHours(),
    minutesNum: date.getMinutes(),
    secondsNum: seconds,
  };
}

/**
 * Calculate analog clock hand angles in degrees.
 */
export function getAnalogAngles(date) {
  const ms = date.getMilliseconds();
  const sec = date.getSeconds() + ms / 1000;
  const min = date.getMinutes() + sec / 60;
  const hr = (date.getHours() % 12) + min / 60;

  return {
    secondDeg: sec * 6,
    minuteDeg: min * 6,
    hourDeg: hr * 30,
  };
}
