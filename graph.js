/**
 * The graph under the timer: a month or a year of time, with a line for each activity or anchor.
 * A line breaks on a day without any time. Drag along it to read a day, hold a day to correct it.
 */
import { formatCumulative, getLocalDateKey } from './timer-core.js';
import { NONE, runsOf, seriesOf, setTime, timeOn } from './activity-log.js';
import {
  changeLog,
  closeOverlay,
  escapeHtml,
  getLog,
  openActivityCard,
  openOverlay,
  optionsHtml,
  placeBy,
  range,
} from './activities.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const PICK_MS = 10_000; // how long a day stays picked
const HOLD_MS = 420;
const SLIP_PX = 8; // a finger that moves further is dragging, not tapping or holding
const LEFT = 30; // room for the hours beside the graph
const RIGHT = 8;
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
  time: $('graph-time'),
  list: $('graph-list'),
  picture: $('graph-picture'),
};
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let year = 0;
let month = 0;
let isYear = false;
let byAnchor = false;
let alone = null; // the activity or anchor shown by itself
let picked = null; // a day of the month, or a month of the year, from 0
let pickTimeoutId = null;
let isOpen = false;
let whenClosed = () => {};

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

/** First and last position of what is picked; everything on screen if nothing is. */
function pickedSpan({ dates }) {
  if (picked === null) return [0, dates.length - 1];
  if (!isYear) return [picked, picked];
  const first = sum(range(picked).map((m) => daysIn(year, m)));
  return [first, first + daysIn(year, picked) - 1];
}

const lastPick = (period) => (isYear ? Number(period.dates[period.last].slice(5, 7)) - 1 : period.last);

// =========================================================
// DRAWING
// =========================================================

// Hours between the lines across, so that there are four at most
const stepFor = (hours) => [0.25, 0.5, 1, 2, 5, 10, 20, 50, 100].find((step) => hours / step <= 4) ?? 200;
const hoursText = (hours) => (hours === 0 ? '0' : hours < 1 ? `${hours * 60}m` : `${hours}h`);
const px = (n) => n.toFixed(1);

/** One line, broken where there is no time. A day by itself is a dot. */
function lineSvg(points, base, color, gradientId, isAlone) {
  const width = isAlone ? 2.6 : 2;
  const parts = runsOf(points.map((p) => p.ms)).map(([from, to]) => {
    const run = points.slice(from, to + 1);
    if (run.length === 1) return `<circle cx="${px(run[0].x)}" cy="${px(run[0].y)}" r="${width + 1.2}" fill="${color}" />`;
    const path = run.map(({ x, y }, i) => `${i ? 'L' : 'M'}${px(x)} ${px(y)}`).join('');
    const under = gradientId
      ? `<path d="${path}L${px(run.at(-1).x)} ${base}L${px(run[0].x)} ${base}Z" fill="url(#${gradientId})" />`
      : '';
    return `${under}<path d="${path}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round" />`;
  });
  return parts.join('');
}

function graphSvg(period, w, h) {
  const { dates, last, list } = period;
  const width = w - LEFT - RIGHT;
  const base = h - FOOT;
  const each = isYear ? 7 : 1; // a year's line is drawn by the week, as hours a day
  const count = Math.ceil(dates.length / each);
  const x = (i) => LEFT + (i / (count - 1)) * width;
  const averages = list.map(({ days }) =>
    range(Math.floor(last / each) + 1).map((i) => {
      const week = days.slice(i * each, Math.min((i + 1) * each, last + 1));
      return sum(week) / week.length;
    })
  );
  const max = Math.max(HOUR, ...averages.flat());
  const y = (ms) => base - (ms / max) * (base - TOP);

  const step = stepFor(max / HOUR);
  const across = range(Math.floor(max / HOUR / step) + 1, step)
    .map((t) => `<path class="graph-rule" d="M${LEFT} ${px(y(t * HOUR))}h${width}" /><text x="0" y="${px(y(t * HOUR) + 4)}">${hoursText(t)}</text>`)
    .join('');

  const lines = list
    .map((series, i) => {
      const isAlone = alone === series.id;
      const points = averages[i].map((ms, day) => ({ ms, x: x(day), y: y(ms) }));
      const gradientId = isAlone || (byAnchor && !alone) ? `under-${i}` : null;
      const gradient = gradientId
        ? `<linearGradient id="${gradientId}" gradientUnits="userSpaceOnUse" x1="0" y1="${TOP}" x2="0" y2="${base}"><stop stop-color="${series.color}" stop-opacity="${isAlone ? 0.34 : 0.18}" /><stop offset="1" stop-color="${series.color}" stop-opacity="0" /></linearGradient>`
        : '';
      return `<g${alone && !isAlone ? ' opacity="0.13"' : ''}>${gradient}${lineSvg(points, base, series.color, gradientId, isAlone)}</g>`;
    })
    .reverse() // the first in the list lies on top
    .join('');

  const marks = isYear ? [0, 3, 6, 9] : [0, 7, 14, 21, 28].filter((d) => d < dates.length);
  const monthAt = (m) => LEFT + (m / 12) * width;
  const below = marks
    .map((i) => `<text x="${px(isYear ? monthAt(i) : x(i))}" y="${h - 3}" text-anchor="${i ? 'middle' : 'start'}">${isYear ? monthName(i, 'short') : i + 1}</text>`)
    .join('');

  let marker = '';
  if (picked !== null) {
    const at = isYear ? monthAt(picked + 0.5) : x(picked);
    const words = isYear ? monthName(picked, 'short') : `${picked + 1} ${monthName(month, 'short')}`;
    const pill = words.length * 6.6 + 16;
    const middle = Math.max(LEFT + pill / 2, Math.min(w - pill / 2, at));
    marker = `<path class="graph-marker" d="M${px(at)} ${TOP - 4}V${base}" /><rect x="${px(middle - pill / 2)}" y="2" width="${px(pill)}" height="18" rx="9" fill="#2a2a2c" /><text class="graph-pill" x="${px(middle)}" y="15" text-anchor="middle">${words}</text>`;
  }
  // The cover slides off to the right, so the lines seem to be drawn; under Reduce Motion it is never there
  const cover = `<rect class="graph-cover" x="${LEFT}" y="${TOP - 6}" width="${w}" height="${base - TOP + 5}" />`;
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${across}${lines}${cover}${marker}${below}</svg>`;
}

/** `play`: draw the lines from left to right. */
export function drawGraph(play = false) {
  const period = readPeriod();
  const { list, all, dates, last } = period;
  if (!list.some(({ id }) => id === alone)) alone = null;
  const [from, to] = pickedSpan(period);
  const timeOf = (days) => sum(days.slice(from, to + 1));

  const minutes = Math.floor(timeOf(list.find(({ id }) => id === alone)?.days ?? all) / MINUTE);
  const hours = Math.floor(minutes / 60);
  el.time.innerHTML =
    (hours ? `${hours}<small>h</small>` : '') + (minutes % 60 || !hours ? `${minutes % 60}<small>m</small>` : '');

  const now = new Date();
  const isLatest = isYear ? year >= now.getFullYear() : dates.at(-1) >= getLocalDateKey(now);
  el.title.textContent =
    picked === null ? (isYear ? year : monthName(month)) : isYear ? monthName(picked) : `${picked + 1} ${monthName(month)}`;
  el.title.setAttribute('aria-expanded', String(isYear));
  el.back.classList.toggle('is-away', picked !== null);
  el.next.hidden = picked !== null || isLatest;
  el.by.textContent = byAnchor ? 'Anchors' : 'Activities';

  el.list.innerHTML = list
    .map(
      ({ id, name, code, color, days }) =>
        `<button type="button" data-id="${id}" aria-pressed="${alone === id}"${alone && alone !== id ? ' class="is-faint"' : ''}><i style="background:${color}"></i><span>${code ? `<b>${code}</b>` : ''}${escapeHtml(name)}</span><em>${formatCumulative(timeOf(days))}</em></button>`
    )
    .join('');

  const { clientWidth: w, clientHeight: h } = el.picture;
  if (w < 60 || h < 60 || last < 0) return;
  el.picture.innerHTML = graphSvg(period, w, h);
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

const dayWords = (key) => new Date(`${key}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });

function openHoldMenu(position, x, y) {
  const key = readPeriod().dates[position];
  pick(position);
  clearTimeout(pickTimeoutId); // picked for as long as the menu is up
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'hold-menu';
  button.textContent = `Change ${dayWords(key)}`;
  button.addEventListener('click', (event) => openDayCard(key, event));
  openOverlay(button, { onClose: () => pick(null) });
  placeBy(button, new DOMRect(x, y - 24, 0, 48), { over: true }); // where the finger doesn't cover it
}

function openDayCard(key, event) {
  const log = getLog();
  const rows = log.activities.map(({ id, name }) => ({ id, name }));
  if (timeOn(log, NONE, key) > 0) rows.push({ id: NONE, name: 'No activity' });
  const card = document.createElement('form');
  card.className = 'card day-card';
  const minutesOf = (id) => Math.floor(timeOn(log, id, key) / MINUTE);
  card.innerHTML = `<h2>${dayWords(key)}</h2>${rows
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
  const part = (event.clientX - el.picture.getBoundingClientRect().left - LEFT) / (el.picture.clientWidth - LEFT - RIGHT);
  const position = isYear ? Math.floor(part * 12) : Math.round(part * (period.dates.length - 1));
  return Math.max(0, Math.min(lastPick(period), position));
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
    timeoutId = window.setTimeout(() => (held = whenHeld(event)), HOLD_MS);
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
  el.by.parentElement.addEventListener('click', () => {
    byAnchor = !byAnchor;
    alone = null;
    drawGraph(true);
  });

  // The list: a tap shows one alone, a hold changes the activity
  const rowHeld = onHold(el.list, (event) => {
    const id = event.target.closest('[data-id]')?.dataset.id;
    if (!id || byAnchor || id === NONE) return false;
    openActivityCard(id, event);
    return true;
  });
  el.list.addEventListener('click', (event) => {
    const id = event.target.closest('[data-id]')?.dataset.id;
    if (!id || rowHeld()) return;
    alone = alone === id ? null : id;
    drawGraph();
  });

  // The graph: a tap picks a day, a sideways drag reads day after day, a hold corrects one
  let start = null;
  let before = null;
  let dragging = false;
  const graphHeld = onHold(el.picture, (event) => {
    const position = positionAt(event);
    const log = getLog();
    if (isYear || dragging || (!log.activities.length && !timeOn(log, NONE, readPeriod().dates[position]))) return false;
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
