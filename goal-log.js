/**
 * Goals and the time spent on them, day by day. Pure functions, shared by the app and the tests.
 *
 * log = {
 *   goals: [{ id, name, set: [[date, ms a day], ...] }],  // set: the goal's amount from each date on
 *   on: id,                                               // the goal the next timer counts for
 *   days: { '2026-12-29': { goalId: ms, none: ms } },     // none: time without a goal
 * }
 */
import { getLocalDateKey } from './timer-core.js';

export const LOG_KEY = 'standby_log_v1';
export const NO_GOAL = 'none';
export const NAME_LENGTH = 24;

const isAmount = (value) => Number.isFinite(value) && value > 0;
const isDate = (value) => /^\d{4}-\d\d-\d\d$/.test(value);

export function emptyLog() {
  return { goals: [], on: NO_GOAL, days: {} };
}

/** What was saved, without anything that can't be shown. One bad entry never costs the others. */
export function readLog(saved) {
  const log = emptyLog();
  for (const goal of Array.isArray(saved?.goals) ? saved.goals : []) {
    const set = (Array.isArray(goal?.set) ? goal.set : []).filter((s) => isDate(s?.[0]) && isAmount(s[1]));
    if (typeof goal?.id === 'string' && typeof goal.name === 'string' && set.length) {
      log.goals.push({ id: goal.id, name: goal.name, set });
    }
  }
  if (findGoal(log, saved?.on)) log.on = saved.on;
  for (const [date, times] of Object.entries(saved?.days ?? {})) {
    if (!isDate(date)) continue;
    for (const [id, ms] of Object.entries(times ?? {})) {
      if (isAmount(ms)) addTo(log, date, findGoal(log, id) ? id : NO_GOAL, ms);
    }
  }
  return log;
}

/** The one total kept before v1.13.0, { date, totalMs }, as the first day of the log. */
export function logFromDaily(daily) {
  return readLog({ days: { [daily?.date]: { [NO_GOAL]: daily?.totalMs } } });
}

export function findGoal(log, id) {
  return log.goals.find((goal) => goal.id === id) ?? null;
}

function addTo(log, date, id, ms) {
  const day = (log.days[date] ??= {});
  day[id] = (day[id] ?? 0) + ms;
}

/** Add one unbroken stretch of time that ended at `endedAtMs`. Each day gets the part that fell on it. */
export function addTime(log, goalId, elapsedMs, endedAtMs) {
  const id = findGoal(log, goalId) ? goalId : NO_GOAL;
  let endMs = endedAtMs;
  let leftMs = Math.round(elapsedMs);
  while (leftMs > 0) {
    const last = new Date(endMs - 1); // midnight itself belongs to the day before
    const midnightMs = new Date(last.getFullYear(), last.getMonth(), last.getDate()).getTime();
    const ms = Math.min(leftMs, endMs - midnightMs);
    addTo(log, getLocalDateKey(last), id, ms);
    leftMs -= ms;
    endMs = midnightMs;
  }
}

export function timeOn(log, id, date) {
  return log.days[date]?.[id] ?? 0;
}

export function dayTotal(log, date) {
  return Object.values(log.days[date] ?? {}).reduce((sum, ms) => sum + ms, 0);
}

/** A goal's amount on a day. A change counts from the day it was made; earlier days keep theirs. */
export function amountOn(goal, date) {
  return (goal.set.filter(([from]) => from <= date).at(-1) ?? goal.set[0])[1];
}

/** Add a goal (id null) or change one, from `date` on. The goal saved is the one now in use. */
export function saveGoal(log, id, name, amountMs, date) {
  let goal = findGoal(log, id);
  if (!goal) {
    goal = { id: `g${Date.now().toString(36)}`, name, set: [] };
    log.goals.push(goal);
  }
  goal.name = name;
  goal.set = [...goal.set.filter(([from]) => from < date), [date, amountMs]];
  log.on = goal.id;
}

/** Remove a goal. The time spent on it stays, as time without a goal. */
export function deleteGoal(log, id) {
  log.goals = log.goals.filter((goal) => goal.id !== id);
  for (const day of Object.values(log.days)) {
    if (!day[id]) continue;
    day[NO_GOAL] = (day[NO_GOAL] ?? 0) + day[id];
    delete day[id];
  }
  if (log.on === id) log.on = log.goals[0]?.id ?? NO_GOAL;
}

/** Set the time spent on a day by hand. */
export function setTime(log, id, date, ms) {
  const day = (log.days[date] ??= {});
  if (ms > 0) day[id] = ms;
  else delete day[id];
}

/** How far a day came towards a goal: 0 no time, 1 to 3 the thirds of the way, 4 reached. */
export function shadeOn(log, goal, date) {
  const part = timeOn(log, goal.id, date) / amountOn(goal, date);
  if (part >= 1) return 4;
  return part > 0 ? Math.floor(part * 3) + 1 : 0;
}
