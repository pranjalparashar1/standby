/**
 * Pure timer math, formatting, and daily cumulative tracking.
 * Zero dependencies — shared between browser app.js and Node unit tests.
 */

export const STORAGE_KEY = 'standby_timer_state_v2';
export const STOPWATCH_KEY = 'standby_stopwatch_state_v1';
export const COUNTER_KEY = 'standby_counter_state_v1';
export const PREFS_KEY = 'standby_prefs_v2';
export const DAILY_KEY = 'standby_daily_total_v1';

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
 * Create a new running timer state with loggedMs=0 for accurate cumulative tracking.
 */
export function createRunningTimer(durationMs, nowMs = Date.now()) {
  const safeDuration = Math.max(1000, Math.round(durationMs));
  return {
    status: 'running',
    durationMs: safeDuration,
    endTimeMs: nowMs + safeDuration,
    remainingMs: safeDuration,
    loggedMs: 0,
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
 * Compute unlogged elapsed milliseconds for the active session at `nowMs`.
 * Stopping a 25m timer with 10m left returns 15m (excluding any paused time).
 * Never double-counts once loggedMs is updated.
 */
export function computeUnloggedElapsedMs(state, nowMs = Date.now()) {
  if (!state || state.status === 'idle' || !state.durationMs) return 0;
  const remaining = getRemainingMs(state, nowMs);
  const totalElapsed = Math.max(0, Math.min(state.durationMs, state.durationMs - remaining));
  const alreadyLogged = Math.max(0, state.loggedMs ?? 0);
  return Math.max(0, totalElapsed - alreadyLogged);
}

/**
 * Return local calendar date key YYYY-MM-DD so daily total resets at local midnight.
 */
export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Format cumulative milliseconds cleanly for subtle home-screen summary.
 * Examples: "0m", "15m", "1h 25m", "2h"
 */
export function formatCumulative(totalMs) {
  const safeMs = Math.max(0, totalMs || 0);
  const totalMinutes = Math.floor(safeMs / 60_000);
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

/**
 * Format elapsed milliseconds for Stopwatch display using floor-to-second semantics
 * so "0:00" holds for the first second and ticks cleanly to "0:01", "0:02", etc.
 */
export function formatElapsed(elapsedMs) {
  const clamped = Math.max(0, elapsedMs || 0);
  const totalSeconds = Math.floor(clamped / 1000);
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
 * Resolve elapsed milliseconds from a persisted stopwatch state at `nowMs`.
 */
export function getStopwatchElapsedMs(state, nowMs = Date.now()) {
  if (!state || state.status === 'idle') return 0;
  const base = Math.max(0, state.accumulatedMs ?? 0);
  if (state.status === 'running' && typeof state.startedAtMs === 'number') {
    return base + Math.max(0, nowMs - state.startedAtMs);
  }
  return base;
}
