/**
 * The page under the timer: a month or a year of time, as a calendar (calendar.js) or as a graph with a
 * line for each activity or anchor. The graph shows each day by itself, where a line breaks on a day
 * without any time, or running totals. Drag along it to read a day.
 */
import { formatCumulative, getLocalDateKey } from './timer-core.js';
import { buildBackup, readBackup, restoreLog } from './backup.js';
import { drawTiles } from './calendar.js';
import { NONE, NOT_SORTED, activityColor, dayTotal, moveTime, pileOf, runsOf, seriesOf, setTime, spread, timeOn } from './activity-log.js';
import {
  CHEVRONS,
  PLUS,
  TICK,
  activityName,
  cardHead,
  changeLog,
  closeOverlay,
  escapeHtml,
  menuRow,
  nudge,
  getLog,
  openActivityCard,
  openMenu,
  openOverlay,
  optionsHtml,
  placeBy,
  range,
  replaceLog,
  say,
} from './activities.js';

const KINDS = ['calendar', 'each', 'totals'];
const VIEW_KEY = 'standby_graph_v1';
const SAVED_KEY = 'standby_last_backup_v1'; // the day a backup was last saved
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const PICK_MS = 10_000; // how long a day stays picked
const HOLD_MS = 420;
const SLIP_PX = 8; // a finger that moves further is dragging, not tapping or holding
const LEFT = 32; // room for the hours beside the graph
const RIGHT = 8;
const NAMES = 74; // room for the names beside the running totals
const NAME_PX = 15; // from one name to the next
const TOP = 26; // room for the picked day's name
const FOOT = 20; // room for the dates

const $ = (id) => document.getElementById(id);
const el = {
  scroller: $('setup-view'),
  page: $('graph'),
  back: $('graph-back'),
  title: $('graph-title'),
  next: $('graph-next'),
  by: $('graph-by'),
  kind: $('graph-kind'),
  change: $('graph-change'),
  more: $('graph-more'),
  time: $('graph-time'),
  list: $('graph-list'),
  picture: $('graph-picture'),
  tiles: $('tiles'),
  weekdays: $('weekdays'),
};
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let year = 0;
let month = 0;
let isYear = false;
let { byAnchor, kind } = readView();
let alone = null; // the activity or anchor shown by itself
let picked = null; // a day of the month, or a month of the year, from 0
let pickTimeoutId = null;
let isOpen = false;
let whenClosed = () => {};

function readView() {
  try {
    const saved = JSON.parse(localStorage.getItem(VIEW_KEY));
    return { byAnchor: saved?.byAnchor === true, kind: KINDS.includes(saved?.kind) ? saved.kind : 'calendar' };
  } catch {
    return { byAnchor: false, kind: 'calendar' };
  }
}

function saveView() {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify({ byAnchor, kind }));
  } catch {
    // Ignore storage errors
  }
}

const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
const monthName = (m, style = 'long') => new Date(2026, m, 1).toLocaleDateString('en-GB', { month: style });
const keysOf = (y, m) => range(daysIn(y, m)).map((d) => getLocalDateKey(new Date(y, m, d + 1)));
const sum = (list) => list.reduce((total, ms) => total + ms, 0);

function showThisMonth() {
  const now = new Date();
  year = now.getFullYear();
  month = now.getMonth();
  isYear = false;
  picked = null;
  alone = null;
}

// =========================================================
// WHAT IS SHOWN
// =========================================================

/** The dates on screen, and the time on each. `last` is the position of the last day that has come. */
function readPeriod() {
  const months = isYear ? range(12) : [month];
  const dates = months.flatMap((m) => keysOf(year, m));
  const today = getLocalDateKey();
  return { dates, last: dates.filter((date) => date <= today).length - 1, ...seriesOf(getLog(), dates, byAnchor) };
}

/** First and last day of a position that can be picked; everything on screen for null. */
function spanOf({ dates }, position) {
  if (position === null) return [0, dates.length - 1];
  if (!isYear) return [position, position];
  const first = sum(range(position).map((m) => daysIn(year, m)));
  return [first, first + daysIn(year, position) - 1];
}

const lastPick = (period) => (isYear ? Number(period.dates[period.last].slice(5, 7)) - 1 : period.last);

// =========================================================
// DRAWING
// =========================================================

// Hours between the lines across, so that there are four at most
const stepFor = (hours) => [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100, 200].find((step) => hours / step <= 4) ?? 500;
const hoursText = (hours) => (hours === 0 ? '0' : hours < 1 ? `${hours * 60}m` : `${hours}h`);
const px = (n) => n.toFixed(1);

/** One line, broken where there is no time. A day by itself is a dot. */
function lineSvg(points, base, color, gradientId, isAlone) {
  const width = isAlone ? 2.6 : 2;
  const parts = runsOf(points.map((p) => p.ms)).map(([from, to]) => {
    const run = points.slice(from, to + 1);
    if (run.length === 1) return `<circle cx="${px(run[0].x)}" cy="${px(run[0].y)}" r="${width + 1.2}" fill="${color}" />`;
    const path = pathOf(run);
    const under = gradientId
      ? `<path d="${path}L${px(run.at(-1).x)} ${base}L${px(run[0].x)} ${base}Z" fill="url(#${gradientId})" />`
      : '';
    return `${under}<path d="${path}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round" />`;
  });
  return parts.join('');
}

/** The rules across, with their hours. */
function rulesSvg(maxHours, y, width) {
  const step = stepFor(maxHours);
  return range(Math.floor(maxHours / step) + 1, step)
    .map((t) => `<path class="graph-rule" d="M${LEFT} ${px(y(t * HOUR))}h${width}" /><text x="0" y="${px(y(t * HOUR) + 4)}">${hoursText(t)}</text>`)
    .join('');
}

/** The dates under the graph. `x` places a day of the month, or a month of the year. */
function datesSvg(count, x, h) {
  const marks = isYear ? [0, 3, 6, 9] : [0, 7, 14, 21, 28].filter((d) => d < count);
  return marks
    .map((i) => `<text x="${px(x(i))}" y="${h - 3}" text-anchor="${i ? 'middle' : 'start'}">${isYear ? monthName(i, 'short') : i + 1}</text>`)
    .join('');
}

/** The white bar on what is picked, with its name on top. */
function markerSvg(at, base, w) {
  const words = isYear ? monthName(picked, 'short') : `${picked + 1} ${monthName(month, 'short')}`;
  const pill = words.length * 6.6 + 16;
  const middle = Math.max(LEFT + pill / 2, Math.min(w - pill / 2, at));
  return `<path class="graph-marker" d="M${px(at)} ${TOP - 4}V${base}" /><rect x="${px(middle - pill / 2)}" y="2" width="${px(pill)}" height="18" rx="9" fill="#2a2a2c" /><text class="graph-pill" x="${px(middle)}" y="15" text-anchor="middle">${words}</text>`;
}

// The cover slides off to the right, so the lines seem to be drawn; under Reduce Motion it is never there
const coverSvg = (w, base) =>
  `<rect class="graph-cover" x="${LEFT}" y="${TOP - 6}" width="${w}" height="${base - TOP + 5}" />`;

const faintIf = (isFaint) => (isFaint ? ' opacity="0.13"' : '');
const pathOf = (points) => points.map(({ x, y }, i) => `${i ? 'L' : 'M'}${px(x)} ${px(y)}`).join('');

/** Each day by itself, or each week of a year: a line that breaks where there is no time. */
function daysSvg({ dates, last, list }, w, h) {
  const width = w - LEFT - RIGHT;
  const base = h - FOOT;
  const each = isYear ? 7 : 1; // a year's line goes by the week, and the last one takes the days left over
  const count = Math.floor(dates.length / each);
  const x = (i) => LEFT + (i / (count - 1)) * width;
  const reached = Math.min(Math.floor(last / each), count - 1) + 1;
  const times = list.map(({ days }) =>
    range(reached).map((i) => sum(days.slice(i * each, i === count - 1 ? dates.length : (i + 1) * each)))
  );
  const max = Math.max(HOUR, ...times.flat());
  const y = (ms) => base - (ms / max) * (base - TOP);

  const lines = list
    .map((series, i) => {
      const isAlone = alone === series.id;
      const points = times[i].map((ms, day) => ({ ms, x: x(day), y: y(ms) }));
      const gradientId = isAlone || (byAnchor && !alone) ? `under-${i}` : null;
      const gradient = gradientId
        ? `<linearGradient id="${gradientId}" gradientUnits="userSpaceOnUse" x1="0" y1="${TOP}" x2="0" y2="${base}"><stop stop-color="${series.color}" stop-opacity="${isAlone ? 0.34 : 0.18}" /><stop offset="1" stop-color="${series.color}" stop-opacity="0" /></linearGradient>`
        : '';
      return `<g${faintIf(alone && !isAlone)}>${gradient}${lineSvg(points, base, series.color, gradientId, isAlone)}</g>`;
    })
    .reverse() // the first in the list lies on top
    .join('');

  const monthAt = (m) => LEFT + (m / 12) * width;
  const marker = picked === null ? '' : markerSvg(isYear ? monthAt(picked + 0.5) : x(picked), base, w);
  return rulesSvg(max / HOUR, y, width) + lines + coverSvg(w, base) + marker + datesSvg(dates.length, isYear ? monthAt : x, h);
}

/** Running totals: every line climbs by the time of the day and stays level on a day without any. */
function totalsSvg(period, w, h) {
  const { dates, last, list } = period;
  const width = w - LEFT - NAMES;
  const base = h - FOOT;
  const x = (d) => LEFT + (d / dates.length) * width; // where day d starts
  const max = Math.max(HOUR, ...list.map(({ total }) => total));
  const y = (ms) => base - (ms / max) * (base - TOP);
  const until = picked === null ? last + 1 : Math.min(last, spanOf(period, picked)[1]) + 1;

  const drawn = list
    .filter(({ total }) => total > 0)
    .map((series) => {
      let climbed = 0;
      const points = [{ x: x(0), y: base }];
      for (let d = 0; d <= last; d++) points.push({ x: x(d + 1), y: y((climbed += series.days[d])) });
      return { series, points, isFaint: alone && alone !== series.id };
    });
  const lines = drawn
    .map(
      ({ series, points, isFaint }) =>
        `<path d="${pathOf(points)}" fill="none" stroke="${series.color}" stroke-width="${alone === series.id ? 3.4 : 2.4}" stroke-linejoin="round" stroke-linecap="round"${faintIf(isFaint)} />`
    )
    .reverse()
    .join('');
  const dots = drawn
    .map(
      ({ series, points, isFaint }) =>
        `<circle cx="${px(points[until].x)}" cy="${px(points[until].y)}" r="5" fill="${series.color}" stroke="#000" stroke-width="2"${faintIf(isFaint)} />`
    )
    .reverse()
    .join('');
  const heights = spread(drawn.map(({ points }) => points.at(-1).y), NAME_PX, TOP, base);
  const names = drawn
    .map(
      ({ series: { code, name }, isFaint }, i) =>
        `<text class="graph-name" x="${px(x(last + 1) + 11)}" y="${px(heights[i] + 4)}"${faintIf(isFaint)}>${escapeHtml(code || (name.length > 10 ? `${name.slice(0, 9)}…` : name))}</text>`
    )
    .join('');

  const marker = picked === null ? '' : markerSvg(x(until), base, w);
  const dateAt = (i) => x(isYear ? spanOf(period, i)[0] : i);
  return `${rulesSvg(max / HOUR, y, width)}${marker}${lines}${coverSvg(w, base)}<g class="graph-ends">${dots}${names}</g>${datesSvg(dates.length, dateAt, h)}`;
}

const sayBoth = (words, action) => `${words}, ${action}`;

function titleText() {
  if (picked === null) return isYear ? String(year) : monthName(month);
  if (kind === 'totals' && picked > 0) {
    return isYear ? `Jan to ${monthName(picked, 'short')}` : `1 to ${picked + 1} ${monthName(month, 'short')}`;
  }
  return isYear ? monthName(picked) : `${picked + 1} ${monthName(month)}`;
}

function drawCalendar({ dates, last }) {
  const log = getLog();
  const hasToday = dates.includes(getLocalDateKey());
  const items = isYear
    ? range(12).map((m) => {
        const [first, to] = spanOf({ dates }, m);
        const days = dates.slice(first, to + 1);
        const words = `${monthName(m)}, ${formatCumulative(sum(days.map((date) => dayTotal(log, date))))}`;
        return {
          label: monthName(m, 'short'),
          words,
          pile: pileOf(log, days, byAnchor),
          isNow: first <= last && last <= to && hasToday,
          isAhead: first > last,
        };
      })
    : dates.map((date, d) => ({
        label: d + 1,
        words: `${dayWords(date)}, ${formatCumulative(dayTotal(log, date))}`,
        pile: pileOf(log, [date], byAnchor),
        isNow: d === last && hasToday,
        isAhead: d > last,
      }));
  drawTiles(el.tiles, items, {
    columns: isYear ? 3 : 7,
    lead: isYear ? 0 : (new Date(year, month, 1).getDay() + 6) % 7, // weeks start on a Monday
    least: isYear ? 20 * HOUR : 4 * HOUR, // a first short timer doesn't fill the whole tile
    alone,
  });
}

/** `play`: draw the lines from left to right. */
export function drawGraph(play = false) {
  const period = readPeriod();
  const { list, all, dates, last } = period;
  if (!list.some(({ id }) => id === alone)) alone = null;
  const [first, to] = spanOf(period, picked);
  const from = kind === 'totals' ? 0 : first; // running totals count from the start, up to what is picked
  const timeOf = (days) => sum(days.slice(from, to + 1));

  const minutes = Math.floor(timeOf(list.find(({ id }) => id === alone)?.days ?? all) / MINUTE);
  const hours = Math.floor(minutes / 60);
  el.time.innerHTML =
    (hours ? `${hours}<small>h</small>` : '') + (minutes % 60 || !hours ? `${minutes % 60}<small>m</small>` : '');

  el.title.textContent = titleText();
  el.by.textContent = byAnchor ? 'Anchors' : 'Activities';
  el.title.setAttribute('aria-expanded', String(isYear));
  el.back.classList.toggle('is-away', picked !== null);
  el.next.hidden = picked !== null || dates.at(-1) >= getLocalDateKey();
  // Once the arrows are in place: a long name on a small phone on its side
  if (el.title.scrollWidth > el.title.clientWidth) el.title.textContent = titleText().replace(monthName(month), monthName(month, 'short'));
  for (const button of el.kind.children) button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
  el.kind.children[1].textContent = isYear ? 'Each week' : 'Each day';
  el.change.hidden = picked === null || !canChange(period, picked);
  el.more.hidden = el.by.parentElement.hidden = !el.change.hidden; // the same place
  // What each button does, for a screen reader; on screen its place and symbol say it
  const unit = isYear ? 'year' : 'month';
  el.back.setAttribute('aria-label', `Previous ${unit}`);
  el.next.setAttribute('aria-label', `Next ${unit}`);
  el.title.setAttribute(
    'aria-label',
    sayBoth(el.title.textContent, picked !== null ? `back to the whole ${unit}` : isYear ? 'show one month' : 'show the year')
  );

  el.list.classList.toggle('is-wide', byAnchor);
  el.list.innerHTML = list
    .filter(({ total, code }) => total > 0 || code)
    .map(({ id, name, code, color, days }) => {
      const isLoose = id === NONE && !byAnchor;
      const row = `<button type="button" data-id="${id}" aria-pressed="${alone === id}"${alone && alone !== id ? ' class="is-faint"' : ''}><i${id === NONE ? ' class="is-loose"' : ''} style="background-color:${color}"></i><span>${code ? `<b>${code}</b>` : ''}${escapeHtml(name)}</span><em>${formatCumulative(timeOf(days))}</em></button>`;
      return isLoose ? `<div class="graph-loose">${row}<button type="button" class="graph-sort">Sort</button></div>` : row;
    })
    .join('');

  const isCalendar = kind === 'calendar';
  el.tiles.hidden = !isCalendar;
  el.weekdays.classList.toggle('is-away', !isCalendar || isYear);
  if (isCalendar) {
    el.picture.innerHTML = '';
    drawCalendar(period);
    return;
  }

  const { clientWidth: w, clientHeight: h } = el.picture;
  if (w < 60 || h < 60 || last < 0) return;
  const picture = kind === 'totals' ? totalsSvg(period, w, h) : daysSvg(period, w, h);
  el.picture.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${picture}</svg>`;
  el.picture.classList.toggle('is-drawing', play && !reducedMotion.matches);
}

function pick(position) {
  clearTimeout(pickTimeoutId);
  if (position !== null) pickTimeoutId = window.setTimeout(() => pick(null), PICK_MS);
  if (position === picked) return;
  picked = position;
  drawGraph();
}

// =========================================================
// CORRECTING A DAY
// =========================================================

const dayWords = (key, month = 'long') => new Date(`${key}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month });

/** Whether there is anything to correct on a day: an activity, or time without one. */
const canChange = ({ dates }, position) =>
  !isYear && (getLog().activities.length > 0 || timeOn(getLog(), NONE, dates[position]) > 0);

function openHoldMenu(position, x, y) {
  const key = readPeriod().dates[position];
  pick(position);
  clearTimeout(pickTimeoutId); // picked for as long as the menu is up
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'hold-menu';
  button.textContent = `Change time on ${dayWords(key)}`;
  button.addEventListener('click', (event) => openDayCard(key, event));
  openOverlay(button, { onClose: () => pick(null) });
  placeBy(button, new DOMRect(x, y - 24, 0, 48), { over: true }); // where the finger doesn't cover it
}

function openDayCard(key, event) {
  const log = getLog();
  const rows = log.activities.map(({ id, name }) => ({ id, name }));
  if (timeOn(log, NONE, key) > 0) rows.push({ id: NONE, name: NOT_SORTED });
  const card = document.createElement('form');
  card.className = 'card day-card';
  const minutesOf = (id) => Math.floor(timeOn(log, id, key) / MINUTE);
  card.innerHTML = `${cardHead(dayWords(key))}${rows
    .map(({ id, name }, i) => {
      const words = escapeHtml(name);
      return `<div class="day-row"><span>${words}</span>
        <label><select name="h${i}" aria-label="${words}, hours">${optionsHtml(range(24), Math.floor(minutesOf(id) / 60))}</select>hr</label>
        <label><select name="m${i}" aria-label="${words}, minutes">${optionsHtml(range(60), minutesOf(id) % 60)}</select>min</label></div>`;
    })
    .join('')}<button type="submit" class="start-btn">Save</button>`;
  card.addEventListener('submit', (e) => {
    e.preventDefault();
    closeOverlay();
    changeLog((l) => {
      rows.forEach(({ id }, i) => {
        const minutes = Number(card.elements[`h${i}`].value) * 60 + Number(card.elements[`m${i}`].value);
        // Rows left alone keep their seconds
        if (minutes !== Math.floor(timeOn(l, id, key) / MINUTE)) setTime(l, id, key, minutes * MINUTE);
      });
    });
  });
  openOverlay(card, { dim: true, event });
}

// =========================================================
// MOVING TIME TO ANOTHER ACTIVITY
// =========================================================

/** The card that gives time spent on `from` to another activity: a day's, a part of it, or all on screen. */
function openMoveCard(from, event, { to = null, chosenDay = null, minutes = null } = {}) {
  const log = getLog();
  const { dates } = readPeriod();
  const days = dates.filter((date) => timeOn(log, from, date) > 0).reverse();
  if (!days.length) return;
  const timeIn = (list) => sum(list.map((date) => timeOn(log, from, date)));
  const words = (ms) => (ms < MINUTE ? 'under a minute' : formatCumulative(ms));
  const targets = [...log.activities.map(({ id, name }) => ({ id, name })), { id: NONE, name: NOT_SORTED }].filter(
    ({ id }) => id !== from && (id !== NONE || log.activities.length)
  );
  let target = to ?? (targets.length === 1 ? targets[0].id : null);
  const pickedDay = picked === null || isYear ? null : dates[picked];
  const first = chosenDay ?? (days.includes(pickedDay) ? pickedDay : days[0]);

  const card = document.createElement('form');
  card.className = 'card day-card move-card';
  card.setAttribute('aria-label', 'Move time');
  const all = `All of ${isYear ? year : monthName(month)}`;
  const option = (value, name, ms) => `<option value="${value}"${value === first ? ' selected' : ''}>${name} · ${words(ms)}</option>`;
  card.innerHTML = `${cardHead(activityName(from) ?? NOT_SORTED)}
    <label class="move-day"${days.length > 1 ? '' : ' hidden'}><select name="day" aria-label="Which day">${days.length > 1 ? option('all', all, timeIn(days)) : ''}${days
      .map((date) => option(date, dayWords(date), timeIn([date])))
      .join('')}</select>${CHEVRONS}</label>
    <div class="day-row"><span></span>
      <label><select name="h" aria-label="Hours"></select>hr</label>
      <label><select name="m" aria-label="Minutes"></select>min</label></div>
    <div class="anchors move-to" role="group" aria-label="Move to">${targets
      .map(
        ({ id, name }) =>
          `<button type="button" data-to="${id}"><i style="background:${activityColor(log, id)}"></i><span>${escapeHtml(name)}</span></button>`
      )
      .join('')}<button type="button" data-to="new">${PLUS}<span>New activity</span></button></div>
    <button type="submit" class="start-btn"></button>`;
  const { day, h, m } = card.elements;
  const amountRow = card.querySelector('.day-row');

  const daysChosen = () => (day.value === 'all' ? days : [day.value]);
  /** What is to move, in ms; all there is when the time shown was left alone. */
  const amount = () => {
    const has = timeIn(daysChosen());
    const set = (Number(h.value) * 60 + Number(m.value)) * MINUTE;
    return amountRow.hidden || set >= Math.floor(has / MINUTE) * MINUTE ? has : set;
  };
  const showAmount = (wanted) => {
    const most = Math.floor(timeIn(daysChosen()) / MINUTE);
    const shown = Math.min(most, wanted ?? most);
    amountRow.hidden = day.value === 'all' || most < 1;
    amountRow.firstElementChild.textContent = days.length > 1 ? 'Time to move' : dayWords(days[0], 'short');
    h.innerHTML = optionsHtml(range(Math.floor(most / 60) + 1), Math.floor(shown / 60));
    m.innerHTML = optionsHtml(range(most < 60 ? most + 1 : 60), shown % 60);
  };
  const show = () => {
    card.querySelectorAll('[data-to]').forEach((one) => {
      if (one.dataset.to !== 'new') one.setAttribute('aria-pressed', String(one.dataset.to === target));
    });
    const name = targets.find(({ id }) => id === target)?.name;
    card.querySelector('[type="submit"]').textContent = name ? `Move ${words(amount())} to ${name}` : `Move ${words(amount())}`;
  };
  showAmount(minutes);
  show();

  day.addEventListener('change', () => showAmount());
  card.addEventListener('change', show);
  card.querySelector('.move-to').addEventListener('click', (e) => {
    const id = e.target.closest('[data-to]')?.dataset.to;
    if (!id) return;
    if (id === 'new') {
      const { on } = log;
      const kept = { chosenDay: day.value, minutes: Number(h.value) * 60 + Number(m.value) };
      openActivityCard(null, e, (made) => {
        if (on !== NONE) changeLog((l) => (l.on = on)); // made for time gone by, not for the next timer
        openMoveCard(from, e, { ...kept, to: made });
      });
      return;
    }
    target = id;
    show();
  });
  card.addEventListener('submit', (e) => {
    e.preventDefault();
    const ms = amount();
    if (!target || !(ms > 0)) {
      nudge(target ? amountRow : card.querySelector('.move-to'));
      return;
    }
    const list = daysChosen();
    closeOverlay();
    changeLog((l) => moveTime(l, list, from, target, ms));
  });
  openOverlay(card, { dim: true, event });
}

// =========================================================
// BACKUP
// =========================================================

function lastSaved() {
  try {
    return localStorage.getItem(SAVED_KEY);
  } catch {
    return null;
  }
}

/** Through the phone's share sheet, or as a download where there is none. */
async function handOver(file) {
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file] });
    return;
  }
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function saveBackup() {
  const today = getLocalDateKey();
  try {
    await handOver(new File([buildBackup(getLog())], `StandBy backup ${today}.json`, { type: 'application/json' }));
  } catch (error) {
    if (error?.name !== 'AbortError') say('Couldn’t save the backup. Try again.'); // AbortError: the share sheet was closed
    return;
  }
  try {
    localStorage.setItem(SAVED_KEY, today);
  } catch {
    // Ignore storage errors
  }
}

const countText = (n, word, words) => `${n} ${n === 1 ? word : words}`;

async function restoreBackup(file) {
  try {
    const { log, days, activities } = restoreLog(getLog(), readBackup(await file.text()));
    if (days || activities) replaceLog(log);
    const added = [days && countText(days, 'day', 'days'), activities && countText(activities, 'activity', 'activities')];
    say(days || activities ? `Restored ${added.filter(Boolean).join(' and ')}.` : 'This phone already has everything in that backup.');
  } catch ({ reason, name }) {
    const words =
      reason === 'not-backup'
        ? 'That file isn’t a StandBy backup.'
        : reason === 'newer'
          ? 'That backup is from a newer StandBy. Close StandBy, open it again, then try once more.'
          : name === 'QuotaExceededError'
            ? 'There isn’t room on this phone for that backup.'
            : 'Couldn’t read that file. Nothing was changed.';
    say(words, 6000);
  }
}

// =========================================================
// OPENING, CLOSING AND TOUCHES
// =========================================================

export const isGraphOpen = () => isOpen;

export function showGraph(show, smooth = true) {
  el.scroller.scrollTo({
    top: show ? el.scroller.clientHeight : 0,
    behavior: smooth && !reducedMotion.matches ? 'smooth' : 'instant',
  });
}

function move(step) {
  const to = new Date(isYear ? year + step : year, isYear ? month : month + step, 1);
  year = to.getFullYear();
  month = to.getMonth();
  drawGraph(true);
}

/** The day, or the month of the year, under a touch; never one that hasn't come yet. */
function positionAt(event) {
  const period = readPeriod();
  const width = el.picture.clientWidth - LEFT - (kind === 'totals' ? NAMES : RIGHT);
  const part = (event.clientX - el.picture.getBoundingClientRect().left - LEFT) / width;
  // A running total stands at the end of its day, a day by itself on its date
  const position = isYear
    ? Math.floor(part * 12)
    : kind === 'totals'
      ? Math.round(part * period.dates.length) - 1
      : Math.round(part * (period.dates.length - 1));
  return Math.max(0, Math.min(lastPick(period), position));
}

/** The finger that held is still down. Lifting it must not press what has come up under it. */
function ignoreRelease() {
  const ignore = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const stop = (event) => {
    if (event.type === 'pointerup') window.setTimeout(() => document.removeEventListener('click', ignore, true), 80);
    else document.removeEventListener('click', ignore, true);
    ['pointerup', 'pointercancel'].forEach((type) => document.removeEventListener(type, stop, true));
  };
  document.addEventListener('click', ignore, true);
  ['pointerup', 'pointercancel'].forEach((type) => document.addEventListener(type, stop, true));
}

/** Runs `whenHeld` when a finger rests on `element`. Returns whether the touch now ending was such a hold. */
function onHold(element, whenHeld) {
  let timeoutId = null;
  let held = false;
  let start = null;
  element.addEventListener('pointerdown', (event) => {
    clearTimeout(timeoutId);
    held = false;
    start = event;
    timeoutId = window.setTimeout(() => {
      held = whenHeld(event);
      if (held) ignoreRelease();
    }, HOLD_MS);
  });
  element.addEventListener('pointermove', (event) => {
    if (start && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > SLIP_PX) clearTimeout(timeoutId);
  });
  // pointercancel is the browser taking the finger over to scroll
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) =>
    element.addEventListener(type, () => clearTimeout(timeoutId))
  );
  return () => held;
}

/** A tap on `label` opens a menu of two names, with the one in use ticked. `isSecond` says which that is. */
function openChoice(label, names, isSecond, choose) {
  const opener = label.parentElement;
  opener.addEventListener('click', (event) => {
    const [first, second] = names();
    const tickIf = (isOn) => (isOn ? TICK : '');
    openMenu(opener, event, menuRow('1', tickIf(!isSecond()), first) + menuRow('2', tickIf(isSecond()), second), (id) => {
      if ((id === '2') === isSecond()) return;
      choose(id === '2');
      saveView();
      drawGraph(true);
    });
  });
}

function showAlone(id) {
  alone = alone === id ? null : id;
  drawGraph();
}

/** What a row of the list opens. Returns whether there was a row. */
function openRow(event) {
  if (event.target.closest('.graph-sort')) {
    if (event.type === 'click') openMoveCard(NONE, event);
    return true;
  }
  const row = event.target.closest('[data-id]');
  if (!row) return false;
  const { id } = row.dataset;
  const hasTime = readPeriod().dates.some((date) => timeOn(getLog(), id, date) > 0);
  if (byAnchor && !(id === NONE && hasTime)) {
    showAlone(id);
    return true;
  }
  const name = activityName(id);
  const rows =
    (hasTime ? menuRow('move', '', name ? 'Move time to another activity' : 'Move time to an activity') : '') +
    menuRow('alone', '', alone === id ? 'Show all' : `Show only ${name ?? 'this'}`) +
    (name ? menuRow('edit', '', 'Change or delete') : '');
  openMenu(row, event, rows, (action, e) => {
    if (action === 'alone') showAlone(id);
    else if (action === 'move') openMoveCard(id, e);
    else openActivityCard(id, e);
  });
  return true;
}

/** `onClose` runs whenever the timer's page is back. */
export function startGraph(onClose) {
  whenClosed = onClose;
  showThisMonth();

  // The swipe itself is the browser's own scrolling; this only notes which page it came to
  el.scroller.addEventListener(
    'scroll',
    () => {
      const now = el.scroller.scrollTop > el.scroller.clientHeight / 2;
      if (now !== isOpen) {
        isOpen = now;
        clearTimeout(pickTimeoutId);
        picked = null;
        drawGraph(isOpen);
      }
      if (!isOpen && el.scroller.scrollTop < 1) {
        showThisMonth();
        drawGraph();
        whenClosed();
      }
    },
    { passive: true }
  );
  window.addEventListener('resize', () => showGraph(isOpen, false));
  new ResizeObserver(() => drawGraph()).observe(el.picture);

  const restoreInput = $('restore-input');
  el.more.addEventListener('click', (event) => {
    const saved = lastSaved();
    const when = saved ? `<small>${dayWords(saved, 'short')}</small>` : '';
    openMenu(el.more, event, menuRow('save', '', 'Save a backup', when) + menuRow('restore', '', 'Restore from backup'), (id) => {
      if (id === 'save') saveBackup();
      else restoreInput.click();
    });
  });
  restoreInput.addEventListener('change', () => {
    const [file] = restoreInput.files;
    if (file) restoreBackup(file).finally(() => (restoreInput.value = ''));
  });
  el.change.addEventListener('click', (event) => openDayCard(readPeriod().dates[picked], event));
  $('graph-close').addEventListener('click', () => showGraph(false));
  el.back.addEventListener('click', () => move(-1));
  el.next.addEventListener('click', () => move(1));
  el.title.addEventListener('click', () => {
    if (picked !== null) {
      pick(null);
      return;
    }
    isYear = !isYear;
    drawGraph(true);
  });
  openChoice(el.by, () => ['Activities', 'Anchors'], () => byAnchor, (second) => {
    byAnchor = second;
    alone = null;
  });
  el.kind.addEventListener('click', ({ target }) => {
    const chosen = target.closest('button')?.dataset.kind;
    if (!chosen || chosen === kind) return;
    kind = chosen;
    clearTimeout(pickTimeoutId);
    picked = null;
    saveView();
    drawGraph(true);
  });
  el.tiles.addEventListener('click', (event) => {
    const tile = event.target.closest('.tile');
    if (!tile) return;
    const position = Number(tile.dataset.position);
    if (isYear) {
      month = position;
      isYear = false;
      drawGraph(true);
    } else if (canChange(readPeriod(), position)) openDayCard(readPeriod().dates[position], event);
  });

  // The list: a tap or a hold on an activity opens its menu, a tap on an anchor shows it alone
  const rowHeld = onHold(el.list, (event) => openRow(event));
  el.list.addEventListener('click', (event) => {
    if (!rowHeld()) openRow(event);
  });

  // The graph: a tap picks a day, a sideways drag reads day after day, a hold corrects one
  let start = null;
  let before = null;
  let dragging = false;
  const graphHeld = onHold(el.picture, (event) => {
    const position = positionAt(event);
    if (dragging || !canChange(readPeriod(), position)) return false;
    openHoldMenu(position, event.clientX, event.clientY);
    return true;
  });
  el.picture.addEventListener('pointerdown', (event) => {
    start = event;
    before = picked;
    dragging = false;
  });
  el.picture.addEventListener('pointermove', (event) => {
    if (!start || graphHeld()) return;
    if (!dragging) {
      if (Math.abs(event.clientX - start.clientX) < SLIP_PX) return;
      dragging = true;
      el.picture.setPointerCapture(event.pointerId);
    }
    pick(positionAt(event));
  });
  ['pointerup', 'pointercancel'].forEach((type) =>
    el.picture.addEventListener(type, (event) => {
      if (start && type === 'pointerup' && !dragging && !graphHeld()) {
        const position = positionAt(event);
        pick(position === before ? null : position);
      }
      start = null;
    })
  );
  el.page.addEventListener('contextmenu', (event) => event.preventDefault());
}
