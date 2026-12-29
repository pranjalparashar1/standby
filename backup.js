/**
 * The backup: one file with every activity and all time (the log of activity-log.js), and how it goes
 * back into a log. Pure functions, shared by the app and the tests.
 */
import { NONE, addTo, dayTotal, findActivity, readLog, splitByDay, timeOn } from './activity-log.js';

const FORMAT = 1; // raise it only when an older StandBy could no longer read the file

export const buildBackup = (log, now = new Date()) =>
  JSON.stringify({ app: 'standby', format: FORMAT, savedAt: now.toISOString(), log }, null, 1);

/** The log in a backup. Throws an error with a `reason`: 'not-backup' or 'newer'. */
export function readBackup(text) {
  let saved = null;
  try {
    saved = JSON.parse(text);
  } catch {
    // Not a backup either
  }
  const stop = (reason) => {
    throw Object.assign(new Error(reason), { reason });
  };
  if (saved?.app !== 'standby' || typeof saved.log?.days !== 'object' || !saved.log.days) stop('not-backup');
  if (saved.format > FORMAT) stop('newer');
  return readLog(saved.log);
}

/**
 * `log` with what a backup has and it doesn't. Nothing in `log` is lost, and restoring the same file
 * twice adds nothing the second time.
 *
 * A log that shares nothing with the backup, as on a new phone, gets all of its time added. In one that
 * does, a day with time on it stays as it is, corrections included, but for the stretches of the timer
 * it lacks and the time of activities deleted since the backup, which goes back to them.
 */
export function restoreLog(log, saved) {
  const out = structuredClone(log);
  const keyOf = ([start, length]) => `${start} ${length}`;
  const runs = new Map(out.runs.map((run) => [keyOf(run), run]));
  const isShared =
    saved.activities.some(({ id }) => findActivity(log, id)) ||
    saved.runs.some((run) => runs.has(keyOf(run))) ||
    Object.keys(saved.days).some((date) => dayTotal(log, date) > 0 && dayTotal(log, date) === dayTotal(saved, date));

  const gone = new Set(); // activities of the backup that aren't here
  const here = new Map([[NONE, NONE]]); // their ids in the backup, and here
  const plain = (name) => name.trim().toLowerCase();
  for (const activity of saved.activities) {
    let own = findActivity(out, activity.id);
    if (!own) {
      gone.add(activity.id);
      own = out.activities.find(({ name }) => plain(name) === plain(activity.name)); // made again since
      if (!own) out.activities.push((own = structuredClone(activity)));
    }
    here.set(activity.id, own.id);
  }
  if (out.on === NONE) out.on = here.get(saved.on);

  const hadTime = (date) => dayTotal(log, date) > 0;
  for (const [date, times] of Object.entries(saved.days)) {
    for (const [id, ms] of Object.entries(times)) {
      if (!isShared || !hadTime(date)) addTo(out, date, here.get(id), ms);
      else if (gone.has(id)) {
        const loose = timeOn(out, NONE, date);
        // Only what the backup didn't have without an activity itself, and what isn't back already
        const back = Math.min(loose - timeOn(saved, NONE, date), ms - timeOn(out, here.get(id), date));
        if (!(back > 0)) continue;
        addTo(out, date, here.get(id), back);
        if (back === loose) delete out.days[date][NONE];
        else out.days[date][NONE] = loose - back;
      }
    }
  }
  for (const run of saved.runs) {
    const [start, length, id] = run;
    const own = runs.get(keyOf(run));
    if (own) {
      if (own[2] === NONE) own[2] = here.get(gone.has(id) ? id : NONE);
      continue;
    }
    out.runs.push([start, length, here.get(id)]);
    if (!isShared) continue; // its time came with the days
    for (const [date, ms] of splitByDay((start + length) * 1000, length * 1000)) {
      if (hadTime(date)) addTo(out, date, here.get(id), ms);
    }
  }
  out.runs.sort((a, b) => a[0] - b[0]);

  const isChanged = (date) => JSON.stringify(out.days[date]) !== JSON.stringify(log.days[date]);
  return {
    log: out,
    days: Object.keys(out.days).filter(isChanged).length,
    activities: out.activities.length - log.activities.length,
  };
}
