/**
 * Pure timer math, formatting, and state serialization.
 * Zero dependencies — shared between browser app.js and Node unit tests.
 */

export const STORAGE_KEY = 'standby_timer_state_v2';
export const PREFS_KEY = 'standby_prefs_v2';

/**
 * Format remaining milliseconds for StandBy display.
 * Uses ceiling to seconds so "25:00" stays visible at start and "0:01" holds its full final second.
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
 * Compute normalized elapsed progress in [0, 1].
 * 0 = just started (screen empty), 1 = finished (screen 100% filled).
 */
export function computeElapsedProgress(remainingMs, durationMs) {
  if (!durationMs || durationMs <= 0) return 0;
  const elapsed = (durationMs - remainingMs) / durationMs;
  if (elapsed <= 0) return 0;
  if (elapsed >= 1) return 1;
  return elapsed;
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
