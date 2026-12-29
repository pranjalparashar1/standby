/**
 * The page under the timer: a month or a year of time, as a calendar (calendar.js) or as a graph with a
 * line for each activity or anchor. The graph shows each day by itself, where a line breaks on a day
 * without any time, or running totals. Drag along it to read a day.
 */
import { formatCumulative, getLocalDateKey } from './timer-core.js';
import { buildBackup, readBackup, restoreLog } from './backup.js';
import { LEAST, createYearZoom, drawTiles, drawYear, lineUp } from './calendar.js';
import { isDayOpen, largeTime, openDay } from './day.js';
import { NONE, NOT_SORTED, activityColor, dayTotal, moveTime, pileOf, runsOf, seriesOf, setTime, spread, timeOn } from './activity-log.js';
import {
  CHEVRONS,
  PLUS,
  TICK,
  activityName,
  cardHead,
  changeLog,
  changeWithUndo,
  closeOverlay,
  escapeHtml,
  menuRow,
  nudge,
  getLog,
  openActivityCard,
  openMenu,
  openOverlay,
  optionsHtml,
  range,
  replaceLog,
  say,
} from './activities.js';
import { VERSION, countTap, isBlocked } from './developer.js';

const KINDS = ['calendar', 'each', 'totals'];
const VIEW_KEY = 'standby_graph_v1';
const SAVED_KEY = 'standby_last_backup_v1'; // the day a backup was last saved
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const PICK_MS = 10_000; // how long a day stays picked
const ROW_MS = 160; // the lines fade, and the days stand in their row in place of them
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
  kind: $('graph-kind'),
  open: $('graph-open'),
  more: $('graph-more'),
  time: $('graph-time'),
  list: $('graph-list'),
  picture: $('graph-picture'),
  field: $('cal-body'),
  month: $('cal-month'),
  tiles: $('tiles'),
  yearGrid: $('year-grid'),
  weekdays: $('weekdays'),
};
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let year = 0;
let month = 0;
let isYear = false;
let monthsYear = 0; // the year of the month that was on screen before the year
let { byAnchor, kind } = readView();
let alone = null; // the activity or anchor shown by itself
let picked = null; // a day of the month, or a month of the year, from 0
let pickTimeoutId = null;
let isOpen = false;
let drawnOn = null; // the day it was when the page was last drawn
let whenClosed = () => {};
let lining = null; // the tiles on their way between the calendar and the graph: { as, toCalendar, animations }
const yearZoom = createYearZoom({ month: el.month, tiles: el.tiles, year: el.yearGrid });
let leaving = []; // the animations of a row of tiles that is fading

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
const monthName = (m, style = 'long') => {
  const name = new Date(2026, m, 1).toLocaleDateString('en-GB', { month: 'long' });
  return style === 'short' ? name.slice(0, 3) : name;
};
const keysOf = (y, m) => range(daysIn(y, m)).map((d) => getLocalDateKey(new Date(y, m, d + 1)));
const sum = (list) => list.reduce((total, ms) => total + ms, 0);

function showThisMonth() {
  const now = new Date();
  year = monthsYear = now.getFullYear();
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
  if (picked === null) return isYear ? String(year) : `${monthName(month)}${year === new Date().getFullYear() ? '' : ` ${year}`}`;
  if (kind === 'totals' && picked > 0) {
    return isYear ? `Jan to ${monthName(picked, 'short')}` : `1 to ${picked + 1} ${monthName(month, 'short')}`;
  }
  return isYear ? monthName(picked) : `${picked + 1} ${monthName(month)}`;
}

/** The month's tiles and, with `withYear`, the year they are a part of. One scale for all: a day looks alike in both. */
function drawCalendar(withYear) {
  const log = getLog();
  const today = getLocalDateKey();
  const months = range(12).map((m) => keysOf(year, m));
  const most = Math.max(LEAST, ...months.flat().map((date) => dayTotal(log, date)));
  const leadOf = (m) => (new Date(year, m, 1).getDay() + 6) % 7; // weeks start on a Monday
  const dayOf = (date) => ({ pile: pileOf(log, [date], byAnchor), isNow: date === today, isAhead: date > today });
  const items = months[month].map((date, d) => ({
    ...dayOf(date),
    label: d + 1,
    words: `${dayWords(date)}, ${formatCumulative(dayTotal(log, date))}`,
  }));
  drawTiles(el.tiles, items, { lead: leadOf(month), most, alone });
  if (!withYear) return;
  const year12 = months.map((dates, m) => ({
    name: monthName(m, 'short'),
    words: `${monthName(m)}, ${formatCumulative(sum(dates.map((date) => dayTotal(log, date))))}`,
    lead: leadOf(m),
    days: dates.map(dayOf),
    isAhead: dates[0] > today,
    isViewed: m === month && year === monthsYear,
  }));
  drawYear(el.yearGrid, year12, { tiles: el.tiles, most, alone });
}

/** Shows what the calendar's box holds now: the month, the year or the graph. */
function showBox() {
  const hasTiles = kind === 'calendar' || lining !== null;
  el.field.classList.toggle('is-year', isYear);
  el.month.inert = isYear;
  el.tiles.hidden = !hasTiles;
  if (!yearZoom.isPlaying()) el.yearGrid.hidden = !(isYear && hasTiles);
  el.weekdays.classList.toggle('is-away', kind !== 'calendar');
}

/** Chooses between the calendar and the graphs. The days leave the calendar, line up and become the graph, or go back. */
function showKind(next) {
  yearZoom.end();
  const before = kind;
  const under = lining;
  const toCalendar = next === 'calendar';
  kind = next;
  clearTimeout(pickTimeoutId);
  picked = null;
  saveView();
  if (under && (toCalendar || (under.toCalendar && under.as === next))) {
    under.toCalendar = toCalendar; // changed again on the way: they turn around where they are
    under.animations.forEach((animation) => animation.reverse());
    drawGraph();
    return;
  }
  stopLiningUp();
  if (under || reducedMotion.matches) {
    drawGraph(true);
    return;
  }
  fadeOldLines();
  if (!toCalendar && before !== 'calendar') drawGraph(true);
  else startLiningUp(toCalendar ? before : next, toCalendar);
}

/** `as`: the kind of graph where the days stand in their row. */
function startLiningUp(as, toCalendar) {
  lining = { as, toCalendar, animations: [] };
  el.field.classList.add('is-lining-up'); // only the tiles show
  drawGraph();
  const { left, top, height } = el.picture.getBoundingClientRect();
  const tiles = [...(isYear ? el.yearGrid : el.tiles).children];
  const delay = toCalendar ? ROW_MS : 0;
  lining.animations = lineUp(tiles, {
    x: (i) => left + columnX(i, tiles.length, as),
    top: top + TOP,
    height: height - TOP - FOOT,
    widest: isYear ? 40 : 8,
    toCalendar,
    delay,
  });
  if (toCalendar) lining.animations.push(tiles[0].parentElement.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ROW_MS, fill: 'backwards' }));
  lining.animations[0].onfinish = () => {
    if (lining.toCalendar) {
      stopLiningUp();
      return;
    }
    const { animations } = lining;
    lining = null;
    el.field.classList.remove('is-lining-up');
    drawGraph(true);
    const row = tiles[0].parentElement;
    row.hidden = false; // the row fades while the lines are drawn over it
    const fade = row.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
    leaving = [...animations, fade];
    fade.onfinish = stopLiningUp;
  };
}

function stopLiningUp() {
  [...(lining?.animations ?? []), ...leaving].forEach((animation) => animation.cancel());
  lining = null;
  leaving = [];
  el.field.classList.remove('is-lining-up');
  for (const tile of [...el.tiles.children, ...el.yearGrid.children]) tile.style.transformOrigin = '';
  showBox();
}

/** What the graph shows now fades, over whatever comes in its place. */
function fadeOldLines() {
  const old = el.picture.firstElementChild?.cloneNode(true);
  if (!old) return;
  old.classList.add('graph-old');
  el.field.append(old);
  old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ROW_MS, fill: 'forwards' }).onfinish = () => old.remove();
}

/** `play`: draw the lines from left to right. */
export function drawGraph(play = false) {
  const today = getLocalDateKey();
  if (today !== drawnOn && !isDayOpen()) {
    drawnOn = today;
    showThisMonth(); // a new day may be in a new month
  }
  const period = readPeriod();
  const { list, all, dates, last } = period;
  if (!list.some(({ id }) => id === alone)) alone = null;
  const [first, to] = spanOf(period, picked);
  const from = kind === 'totals' ? 0 : first; // running totals count from the start, up to what is picked
  const timeOf = (days) => sum(days.slice(from, to + 1));

  el.time.innerHTML = largeTime(timeOf(list.find(({ id }) => id === alone)?.days ?? all));

  el.title.textContent = titleText();
  el.title.setAttribute('aria-expanded', String(isYear));
  el.back.hidden = el.next.hidden = !isYear || picked !== null; // a month is reached through its year, as in Scale
  el.back.disabled = year <= firstYear();
  el.next.disabled = year >= new Date().getFullYear();
  // Once the arrows are in place: a long name on a small phone on its side
  if (el.title.scrollWidth > el.title.clientWidth) el.title.textContent = titleText().replace(monthName(month), monthName(month, 'short'));
  el.kind.dataset.shows = kind;
  for (const button of el.kind.children) button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
  el.kind.children[1].textContent = isYear ? 'Each week' : 'Each day';
  el.open.hidden = picked === null;
  el.open.textContent = isYear ? 'Open month' : 'Open day';
  el.more.hidden = picked !== null; // the same place
  // What each button does, for a screen reader; on screen its place and symbol say it
  const unit = isYear ? 'year' : 'month';
  el.title.setAttribute(
    'aria-label',
    sayBoth(el.title.textContent, picked !== null ? `back to the whole ${unit}` : isYear ? 'show one month' : 'show the year')
  );

  // As much room as the year's list needs, so that the calendar keeps its size when the year opens
  const inYear = isYear ? list : seriesOf(getLog(), range(12).flatMap((m) => keysOf(year, m)), byAnchor).list;
  const rows = inYear.filter(({ total, code }) => total > 0 || code).length;
  const looseRow = !byAnchor && inYear.some(({ id }) => id === NONE) ? 1 : 0;
  el.list.style.setProperty('--rows', byAnchor || window.innerWidth <= 350 ? rows : Math.ceil((rows - looseRow) / 2) + looseRow);
  el.list.classList.toggle('is-wide', byAnchor);
  el.list.innerHTML = list
    .filter(({ total, code }) => total > 0 || code)
    .map(({ id, name, code, color, days }) => {
      const isLoose = id === NONE && !byAnchor;
      const row = `<button type="button" data-id="${id}" aria-pressed="${alone === id}"${alone && alone !== id ? ' class="is-faint"' : ''}><i${id === NONE ? ' class="is-loose"' : ''} style="background-color:${color}"></i><span>${code ? `<b>${code}</b>` : ''}${escapeHtml(name)}</span><em>${formatCumulative(timeOf(days))}</em></button>`;
      return isLoose ? `<div class="graph-loose">${row}<button type="button" class="graph-sort">Sort</button></div>` : row;
    })
    .join('');

  showBox();
  if (kind === 'calendar' || lining) drawCalendar(isYear || yearZoom.isPlaying());
  if (kind === 'calendar') {
    el.picture.innerHTML = '';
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
// OPENING A DAY
// =========================================================

const dayWords = (key, month = 'long') => new Date(`${key}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month });

/** Where a day, or its month in a year, is on screen: its tile, or its line up and down on the graph. */
function placeOf(date) {
  const position = Number(isYear ? date.slice(5, 7) : date.slice(8)) - 1;
  if (kind === 'calendar') {
    const box = isYear ? el.yearGrid.children[position].lastElementChild : el.tiles;
    return (box.children[Number(date.slice(8)) - 1] ?? box).getBoundingClientRect();
  }
  const { left, top, height } = el.picture.getBoundingClientRect();
  const count = isYear ? 12 : daysIn(year, month);
  return new DOMRect(left + columnX(position, count) - 4, top + TOP, 8, height - TOP - FOOT);
}

function showDay(date) {
  clearTimeout(pickTimeoutId); // picked for as long as the day is open
  openDay(date, () => placeOf(date), () => pick(null));
}

// =========================================================
// THE YEAR
// =========================================================

/** The first year with any time, or that of the month on screen. */
const firstYear = () => Object.keys(getLog().days).reduce((first, date) => Math.min(first, Number(date.slice(0, 4))), monthsYear);

function letGo() {
  stopLiningUp();
  yearZoom.end();
  clearTimeout(pickTimeoutId);
  picked = null;
}

function openYear() {
  letGo();
  isYear = true;
  monthsYear = year;
  zoomYear(true);
}

/** Out of the year into a month of it, or with null back to the one it was opened from. */
function closeYear(position = null) {
  letGo();
  const isSameYear = position !== null || year === monthsYear;
  if (position !== null) month = position;
  else year = monthsYear;
  monthsYear = year;
  isYear = false;
  if (isSameYear) {
    zoomYear(false);
    return;
  }
  drawGraph(true); // another year is on screen, so the month fades in where it was
  if (!reducedMotion.matches && kind === 'calendar') el.month.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' });
}

function zoomYear(isOpening) {
  if (kind !== 'calendar') {
    if (!reducedMotion.matches) fadeOldLines();
    drawGraph(true);
    return;
  }
  if (!isOpening) drawCalendar(true); // before it goes, with the month that was chosen marked
  drawGraph();
  if (reducedMotion.matches) return;
  el.yearGrid.hidden = false;
  yearZoom.play(month, isOpening, showBox);
}

/** Another year slides in, as in Scale. */
function showYear(step) {
  letGo();
  year += step;
  drawGraph(true);
  if (reducedMotion.matches) return;
  const slide = (element, px, opacity) =>
    element.animate([{ opacity, transform: `translateX(${px * step}px)` }, { opacity: 1, transform: 'none' }], {
      duration: 220,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    });
  slide(kind === 'calendar' ? el.yearGrid : el.picture, 18, 0.25);
  slide(el.title, 9, 0.35);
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
    changeWithUndo(`${words(ms)} moved to ${activityName(target) ?? NOT_SORTED}.`, (l) => moveTime(l, list, from, target, ms));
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
  if (isBlocked('Restore from backup')) return;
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

const innerWidthOf = (as = kind) => el.picture.clientWidth - LEFT - (as === 'totals' ? NAMES : RIGHT);

/** Where on the graph a day of `count`, or a month of the year, stands. */
function columnX(position, count, as = kind) {
  // A running total stands at the end of its day, a day by itself on its date
  const part = isYear ? (position + 0.5) / count : as === 'totals' ? (position + 1) / count : position / (count - 1);
  return LEFT + part * innerWidthOf(as);
}

/** The day, or the month of the year, under a touch; never one that hasn't come yet. */
function positionAt(event) {
  const period = readPeriod();
  const part = (event.clientX - el.picture.getBoundingClientRect().left - LEFT) / innerWidthOf();
  const position = isYear
    ? Math.floor(part * 12)
    : kind === 'totals'
      ? Math.round(part * period.dates.length) - 1
      : Math.round(part * (period.dates.length - 1));
  return Math.max(0, Math.min(lastPick(period), position));
}

function showAlone(id) {
  alone = alone === id ? null : id;
  drawGraph();
}

/** What a row of the list opens. */
function openRow(event) {
  if (event.target.closest('.graph-sort')) {
    showDay(readPeriod().dates.findLast((date) => timeOn(getLog(), NONE, date) > 0));
    return;
  }
  const row = event.target.closest('[data-id]');
  if (!row) return;
  const { id } = row.dataset;
  const hasTime = readPeriod().dates.some((date) => timeOn(getLog(), id, date) > 0);
  if (byAnchor && !(id === NONE && hasTime)) {
    showAlone(id);
    return;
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
    const rows = [
      menuRow('activities', byAnchor ? '' : TICK, 'Activities'),
      menuRow('anchors', byAnchor ? TICK : '', 'Anchors'),
      '<hr />',
      menuRow('save', '', 'Save a backup', when),
      menuRow('restore', '', 'Restore from backup'),
      `<button type="button" role="menuitem" class="menu-version">StandBy ${VERSION}</button>`,
    ];
    openMenu(el.more, event, rows.join(''), (id) => {
      if (id === 'save') saveBackup();
      else if (id === 'restore') restoreInput.click();
      else if ((id === 'anchors') !== byAnchor) {
        byAnchor = !byAnchor;
        alone = null;
        saveView();
        drawGraph(true);
      }
    });
    document.querySelector('.menu-version').addEventListener('click', () => countTap() && closeOverlay());
  });
  restoreInput.addEventListener('change', () => {
    const [file] = restoreInput.files;
    if (file) restoreBackup(file).finally(() => (restoreInput.value = ''));
  });
  el.open.addEventListener('click', () => (isYear ? closeYear(picked) : showDay(readPeriod().dates[picked])));
  $('graph-close').addEventListener('click', () => showGraph(false));
  el.back.addEventListener('click', () => showYear(-1));
  el.next.addEventListener('click', () => showYear(1));
  el.title.addEventListener('click', () => {
    if (picked !== null) pick(null);
    else if (isYear) closeYear();
    else openYear();
  });
  el.kind.addEventListener('click', ({ target }) => {
    const chosen = target.closest('button')?.dataset.kind;
    if (chosen && chosen !== kind) showKind(chosen);
  });
  el.tiles.addEventListener('click', (event) => {
    const tile = event.target.closest('.tile');
    if (tile) showDay(readPeriod().dates[Number(tile.dataset.position)]);
  });
  el.yearGrid.addEventListener('click', (event) => {
    const one = event.target.closest('.year-month');
    if (one && isYear) closeYear(Number(one.dataset.position)); // it still shows while it zooms away
  });

  // The list: a tap on an activity opens its menu, a tap on an anchor shows it alone
  el.list.addEventListener('click', openRow);

  // The graph: a tap picks a day, a sideways drag reads day after day
  let start = null;
  let before = null;
  let dragging = false;
  el.picture.addEventListener('pointerdown', (event) => {
    start = event;
    before = picked;
    dragging = false;
  });
  el.picture.addEventListener('pointermove', (event) => {
    if (!start) return;
    if (!dragging) {
      if (Math.abs(event.clientX - start.clientX) < SLIP_PX) return;
      dragging = true;
      el.picture.setPointerCapture(event.pointerId);
    }
    pick(positionAt(event));
  });
  ['pointerup', 'pointercancel'].forEach((type) =>
    el.picture.addEventListener(type, (event) => {
      if (start && type === 'pointerup' && !dragging) {
        const position = positionAt(event);
        pick(position === before ? null : position);
      }
      start = null;
    })
  );
  el.page.addEventListener('contextmenu', (event) => event.preventDefault());
}
