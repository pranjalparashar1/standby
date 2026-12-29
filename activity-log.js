/**
 * Activities, their anchors and the time spent on them, day by day. Pure functions, shared by the
 * app and the tests.
 *
 * log = {
 *   activities: [{ id, name, anchors: ['P1', ...] }],
 *   on: id,                                                 // what the next timer counts for
 *   days: { '2026-12-29': { activityId: ms, none: ms } },   // none: time without an activity
 *   runs: [[start, length, activityId], ...],               // when the timer ran, in whole seconds
 * }
 *
 * `days` is what counts and what is shown. `runs` is only kept, for views to come: it can't be filled
 * in later, and correcting a day by hand leaves it as it was.
 */
import { getLocalDateKey } from './timer-core.js';

export const LOG_KEY = 'standby_log_v2';
export const GOALS_KEY = 'standby_log_v1'; // v1.13.0 and v1.14.0, with goals; only read, once
export const NONE = 'none';
export const NOT_SORTED = 'Not sorted'; // what time without an activity is called
export const NAME_LENGTH = 24;

/** What an activity can be tied to: any number of these, or none. */
export const ANCHORS = [
  { id: 'P1', name: 'Personal' },
  { id: 'P2', name: 'Physical' },
  { id: 'P3', name: 'Professional' },
  { id: 'P0', name: 'Maintenance' },
];

// Each anchor's own color, then lighter and darker ones for more activities under it. All of them
// are bright enough for the timer's black digits.
export const COLORS = {
  P1: ['#ffbe00', '#ffe08a', '#a87c00', '#fff1c9', '#d59f00'],
  P2: ['#30d158', '#a3ebb4', '#1c8a37', '#d8f7df', '#68dd83'],
  P3: ['#0a84ff', '#8cc6ff', '#3a78c9', '#cfe6ff', '#5aa9ff'],
  P0: ['#8e8e93', '#c7c7cc', '#757579', '#e5e5ea', '#aeaeb2'],
  [NONE]: ['#40c8e0', '#a5e6f1', '#2b8c9e', '#dcf6fa', '#70d6e8'], // activities without an anchor
};
const NONE_COLOR = '#636366'; // time without an activity, or without an anchor

const isAmount = (value) => Number.isFinite(value) && value > 0;
const isDate = (value) => /^\d{4}-\d\d-\d\d$/.test(value);
const isAnchor = (value) => ANCHORS.some(({ id }) => id === value);

/**
 * What was saved, without anything that can't be shown. One bad entry never costs the others.
 * Goals from v1.13.0 and v1.14.0 come in as activities without an anchor.
 */
export function readLog(saved) {
  const log = { activities: [], on: NONE, days: {}, runs: [] };
  const list = saved?.activities ?? saved?.goals;
  for (const activity of Array.isArray(list) ? list : []) {
    if (typeof activity?.id !== 'string' || typeof activity.name !== 'string') continue;
    const anchors = Array.isArray(activity.anchors) ? activity.anchors.filter(isAnchor) : [];
    log.activities.push({ id: activity.id, name: activity.name, anchors });
  }
  if (findActivity(log, saved?.on)) log.on = saved.on;
  for (const [date, times] of Object.entries(saved?.days ?? {})) {
    if (!isDate(date)) continue;
    for (const [id, ms] of Object.entries(times ?? {})) {
      if (isAmount(ms)) addTo(log, date, findActivity(log, id) ? id : NONE, ms);
    }
  }
  for (const [start, length, id] of Array.isArray(saved?.runs) ? saved.runs.filter(Array.isArray) : []) {
    if (isAmount(start) && isAmount(length)) log.runs.push([start, length, findActivity(log, id) ? id : NONE]);
  }
  return log;
}

/** The one total kept before v1.13.0, { date, totalMs }, as the first day of the log. */
export function logFromDaily(daily) {
  return readLog({ days: { [daily?.date]: { [NONE]: daily?.totalMs } } });
}

export function findActivity(log, id) {
  return log.activities.find((activity) => activity.id === id) ?? null;
}

export function addTo(log, date, id, ms) {
  const day = (log.days[date] ??= {});
  day[id] = (day[id] ?? 0) + ms;
}

/** Add one unbroken stretch of time that ended at `endedAtMs`. Each day gets the part that fell on it. */
export function addTime(log, activityId, elapsedMs, endedAtMs) {
  const id = findActivity(log, activityId) ? activityId : NONE;
  const seconds = Math.round(elapsedMs / 1000);
  if (seconds > 0) log.runs.push([Math.round((endedAtMs - elapsedMs) / 1000), seconds, id]);
  for (const [date, ms] of splitByDay(endedAtMs, elapsedMs)) addTo(log, date, id, ms);
}

/** The parts of one stretch of time that fell on each day, as [date, ms]. */
export function splitByDay(endedAtMs, elapsedMs) {
  const parts = [];
  let endMs = endedAtMs;
  let leftMs = Math.round(elapsedMs);
  while (leftMs > 0) {
    const last = new Date(endMs - 1); // midnight itself belongs to the day before
    const midnightMs = new Date(last.getFullYear(), last.getMonth(), last.getDate()).getTime();
    const ms = Math.min(leftMs, endMs - midnightMs);
    parts.push([getLocalDateKey(last), ms]);
    leftMs -= ms;
    endMs = midnightMs;
  }
  return parts;
}

export function timeOn(log, id, date) {
  return log.days[date]?.[id] ?? 0;
}

export function dayTotal(log, date) {
  return Object.values(log.days[date] ?? {}).reduce((sum, ms) => sum + ms, 0);
}

/** Add an activity (id null) or change one. The one saved is the one now in use. */
export function saveActivity(log, id, name, anchors) {
  let activity = findActivity(log, id);
  if (!activity) {
    activity = { id: `a${Date.now().toString(36)}` };
    log.activities.push(activity);
    log.on = activity.id;
  }
  Object.assign(activity, { name, anchors });
}

/** Remove an activity. The time spent on it stays, as time without one. */
export function deleteActivity(log, id) {
  log.activities = log.activities.filter((activity) => activity.id !== id);
  for (const day of Object.values(log.days)) {
    if (!day[id]) continue;
    day[NONE] = (day[NONE] ?? 0) + day[id];
    delete day[id];
  }
  for (const run of log.runs) if (run[2] === id) run[2] = NONE;
  if (log.on === id) log.on = log.activities[0]?.id ?? NONE;
}

/** Set the time spent on a day by hand. */
export function setTime(log, id, date, ms) {
  const day = (log.days[date] ??= {});
  if (ms > 0) day[id] = ms;
  else delete day[id];
}

/**
 * Give time spent on `from` to `to`: `ms` of it, or all, from the last of `dates` backwards. The day
 * totals never change. The stretches of a day follow when all of it moves; for a part, nobody knows
 * which of them are meant, so they stay.
 */
export function moveTime(log, dates, from, to, ms = Infinity) {
  const emptied = new Set();
  let left = ms;
  for (const date of [...dates].sort().reverse()) {
    const has = timeOn(log, from, date);
    const part = Math.min(left, has);
    if (from === to || !(part > 0)) continue;
    addTo(log, date, to, part);
    setTime(log, from, date, has - part);
    left -= part;
    if (part === has) emptied.add(date);
  }
  const dayAt = (seconds) => getLocalDateKey(new Date(seconds * 1000));
  for (const run of log.runs) {
    const [start, length, id] = run;
    if (id === from && emptied.has(dayAt(start)) && emptied.has(dayAt(start + length - 1))) run[2] = to;
  }
}

/** Activities in the order they are listed: by first anchor, then as they were added. */
function inOrder(log) {
  const rank = ({ anchors }) => (anchors.length ? ANCHORS.findIndex(({ id }) => id === anchors[0]) : ANCHORS.length);
  return [...log.activities].sort((a, b) => rank(a) - rank(b));
}

/**
 * The time on some dates as a pile, from the bottom up: [{ id, ms, color }]. By anchor, time under two
 * anchors is split between them, so that a pile is never taller than the time there was.
 */
export function pileOf(log, dates, byAnchor) {
  const pile = new Map([...(byAnchor ? ANCHORS : inOrder(log)).map(({ id }) => [id, 0]), [NONE, 0]]);
  for (const date of dates) {
    for (const [id, ms] of Object.entries(log.days[date] ?? {})) {
      const anchors = byAnchor ? (findActivity(log, id)?.anchors ?? []) : [id];
      const under = anchors.length ? anchors : [NONE];
      for (const one of under) pile.set(one, pile.get(one) + ms / under.length);
    }
  }
  return [...pile]
    .filter(([, ms]) => ms > 0)
    .map(([id, ms]) => ({ id, ms, color: byAnchor ? anchorColor(id) : activityColor(log, id) }));
}

export const anchorColor = (id) => COLORS[id]?.[0] ?? NONE_COLOR;

/** An activity's color comes from its first anchor. */
export function activityColor(log, id) {
  const activity = findActivity(log, id);
  if (!activity) return NONE_COLOR;
  const first = activity.anchors[0] ?? NONE;
  const alike = log.activities.filter((other) => (other.anchors[0] ?? NONE) === first);
  return COLORS[first][alike.indexOf(activity) % COLORS[first].length];
}

/**
 * The time from one date to another (keys, both included), for the graph:
 * one series for each activity, or for each anchor, with its time on every day.
 * Time under several anchors counts in full for each; `all` counts every minute once.
 */
export function seriesOf(log, dates, byAnchor) {
  const sum = (list) => list.reduce((total, ms) => total + ms, 0);
  const series = (id, name, color, ids, code = '') => {
    const days = dates.map((date) => sum(ids.map((one) => timeOn(log, one, date))));
    return { id, name, code, color, days, total: sum(days) };
  };
  const list = byAnchor
    ? ANCHORS.map(({ id, name }) => {
        const ids = log.activities.filter(({ anchors }) => anchors.includes(id)).map((activity) => activity.id);
        return series(id, name, anchorColor(id), ids, id);
      })
    : inOrder(log).map(({ id, name }) => series(id, name, activityColor(log, id), [id]));
  const loose = byAnchor ? log.activities.filter(({ anchors }) => !anchors.length).map(({ id }) => id) : [];
  const rest = series(NONE, byAnchor ? 'No anchor' : NOT_SORTED, NONE_COLOR, [...loose, NONE]);
  if (rest.total > 0) list.push(rest);
  return { list, all: dates.map((date) => dayTotal(log, date)) };
}

/** Moves heights apart until each has `gap` to the next, keeping them between `top` and `bottom`. */
export function spread(heights, gap, top, bottom) {
  const order = heights.map((_, i) => i).sort((a, b) => heights[a] - heights[b]);
  const placed = [...heights];
  order.forEach((one, i) => {
    placed[one] = Math.max(placed[one], i ? placed[order[i - 1]] + gap : top);
  });
  order.reverse().forEach((one, i) => {
    placed[one] = Math.min(placed[one], i ? placed[order[i - 1]] - gap : bottom);
  });
  return placed;
}

/** The stretches of days in a row with any time, as [first, last] positions. A day with none breaks the line. */
export function runsOf(days) {
  const runs = [];
  days.forEach((ms, i) => {
    if (!(ms > 0)) return;
    if (i > 0 && days[i - 1] > 0) runs.at(-1)[1] = i;
    else runs.push([i, i]);
  });
  return runs;
}
