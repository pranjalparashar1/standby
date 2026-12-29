/**
 * The calendar under the timer: one goal at a time, each day in a shade of how far it came.
 * Tap a day to read it, hold it to correct it, tap the month's name for the year.
 */
import { formatCumulative, getLocalDateKey } from './timer-core.js';
import { NO_GOAL, amountOn, setTime, shadeOn, timeOn } from './goal-log.js';
import {
  changeLog,
  closeOverlay,
  currentGoal,
  escapeHtml,
  getLog,
  openGoalCard,
  openOverlay,
  optionsHtml,
  placeBy,
  range,
} from './goals.js';

const MINUTE = 60_000;
const PICK_MS = 10_000; // how long a tapped day stays lit
const HOLD_MS = 360;
const HOLD_SLIP_PX = 10; // a finger that moves further isn't holding
const WAVE_MS_PER_PX = 0.75;

const $ = (id) => document.getElementById(id);
const el = {
  scroller: $('setup-view'),
  page: $('calendar'),
  time: $('cal-time'),
  amount: $('cal-amount'),
  title: $('cal-title'),
  back: $('cal-back'),
  next: $('cal-next'),
  count: $('cal-count'),
  countText: $('cal-count-text'),
  grid: $('cal-grid'),
  year: $('cal-year'),
};
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let year = 0;
let month = 0;
let isYear = false;
let picked = null;
let pickTimeoutId = null;
let isOpen = false;
let drawnMonth = '';
let whenClosed = () => {};

const pad = (n) => String(n).padStart(2, '0');
const keyOf = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const say = (key, options) => new Date(`${key}T12:00`).toLocaleDateString('en-GB', options);
const daysIn = (y, m) => new Date(y, m + 1, 0).getDate();
const blanksBefore = (y, m) => (new Date(y, m, 1).getDay() + 6) % 7; // weeks start on Monday

function showThisMonth() {
  const now = new Date();
  year = now.getFullYear();
  month = now.getMonth();
  isYear = false;
  picked = null;
}

// =========================================================
// DRAWING
// =========================================================

// Time without a goal has nothing to be measured against, so those days are plain grey
function shadeClass(key) {
  const goal = currentGoal();
  if (goal) return `s${shadeOn(getLog(), goal, key)}`;
  return timeOn(getLog(), NO_GOAL, key) > 0 ? 'plain' : 's0';
}

export function drawCalendar() {
  const log = getLog();
  const goal = currentGoal();
  const today = getLocalDateKey();
  const day = picked ?? today;

  const minutes = Math.floor(timeOn(log, goal?.id ?? NO_GOAL, day) / MINUTE);
  const hours = Math.floor(minutes / 60);
  el.time.innerHTML =
    (hours ? `${hours}<small>h</small>` : '') + (minutes % 60 || !hours ? `${minutes % 60}<small>m</small>` : '');
  el.amount.textContent = goal ? `of ${formatCumulative(amountOn(goal, day))}` : '';
  el.amount.hidden = !goal;

  const firstYear = Math.min(...Object.keys(log.days).map((key) => Number(key.slice(0, 4))), year);
  const thisYear = Number(today.slice(0, 4));
  el.page.classList.toggle('is-year', isYear);
  el.title.textContent = isYear ? year : say(keyOf(year, month, 1), { month: 'long' });
  el.title.setAttribute('aria-expanded', String(isYear));
  el.back.hidden = !isYear || year <= firstYear;
  el.next.hidden = !isYear || year >= thisYear;

  drawMonth(today);
  if (isYear) drawYear(today);

  // Days that reached the goal, of the days with any time on it
  const start = isYear ? `${year}-` : keyOf(year, month, 1).slice(0, 8);
  const shades = goal
    ? Object.keys(log.days).filter((key) => key.startsWith(start)).map((key) => shadeOn(log, goal, key)).filter(Boolean)
    : [];
  el.count.hidden = shades.length === 0;
  el.countText.textContent = `${shades.filter((shade) => shade === 4).length} of ${shades.length}`;
}

function drawMonth(today) {
  const sameMonth = drawnMonth === `${year}-${month}`;
  const before = sameMonth && isOpen && !isYear ? [...el.grid.children].map((tile) => tile.dataset.shade) : [];
  drawnMonth = `${year}-${month}`;

  let html = '<span></span>'.repeat(blanksBefore(year, month));
  for (let d = 1; d <= daysIn(year, month); d++) {
    const key = keyOf(year, month, d);
    const shade = shadeClass(key);
    const marks = `${key === today ? ' is-today' : ''}${key === picked ? ' is-picked' : ''}`;
    html += `<button type="button" class="tile ${shade}${marks}" data-day="${key}" data-shade="${shade}"${key > today ? ' disabled' : ''} aria-label="${say(key, { day: 'numeric', month: 'long' })}">${d}</button>`;
  }
  el.grid.innerHTML = html;
  el.grid.classList.toggle('is-lit', picked !== null);
  if (before.length && !reducedMotion.matches) wave(before);
}

// Days whose color changed fade to it in a wave from the goal's name, as in Scale
function wave(before) {
  const from = el.grid.getBoundingClientRect();
  [...el.grid.children].forEach((tile, i) => {
    if (!tile.dataset.shade || before[i] === tile.dataset.shade) return;
    const box = tile.getBoundingClientRect();
    const old = document.createElement('i');
    old.className = `old ${before[i]}`;
    tile.append(old);
    old.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 200,
      delay: Math.hypot(box.left - from.left, box.top - from.top) * WAVE_MS_PER_PX,
      fill: 'both',
    }).onfinish = () => old.remove();
  });
}

function drawYear(today) {
  el.year.innerHTML = range(12)
    .map((m) => {
      const first = keyOf(year, m, 1);
      const days = range(daysIn(year, m)).map((d) => `<i class="${shadeClass(keyOf(year, m, d + 1))}"></i>`);
      return `<button type="button" data-month="${m}"${first > today ? ' disabled' : ''} aria-label="${say(first, { month: 'long' })}">${say(first, { month: 'short' })}<span>${'<b></b>'.repeat(blanksBefore(year, m))}${days.join('')}</span></button>`;
    })
    .join('');
}

function pick(key) {
  clearTimeout(pickTimeoutId);
  if (key) pickTimeoutId = window.setTimeout(() => pick(null), PICK_MS);
  if (key === picked) return;
  picked = key;
  drawCalendar();
}

// =========================================================
// CORRECTING A DAY
// =========================================================

function openHoldMenu(tile) {
  const key = tile.dataset.day;
  pick(key);
  clearTimeout(pickTimeoutId); // lit for as long as the menu is up
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'hold-menu';
  button.textContent = `Change ${say(key, { day: 'numeric', month: 'long' })}`;
  button.addEventListener('click', (event) => openDayCard(key, event));
  openOverlay(button, { onClose: () => pick(null) });
  placeBy(button, el.grid.querySelector('.is-picked'), { over: true }); // where the finger doesn't cover it
}

function openDayCard(key, event) {
  const log = getLog();
  const rows = log.goals.map(({ id, name }) => ({ id, name }));
  if (timeOn(log, NO_GOAL, key) > 0) rows.push({ id: NO_GOAL, name: 'No goal' });
  const card = document.createElement('form');
  card.className = 'card day-card';
  const minutesOf = (id) => Math.floor(timeOn(log, id, key) / MINUTE);
  card.innerHTML = `<h2>${say(key, { day: 'numeric', month: 'long' })}</h2>${rows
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

export const isCalendarOpen = () => isOpen;

export function showCalendar(show, smooth = true) {
  el.scroller.scrollTo({
    top: show ? el.scroller.clientHeight : 0,
    behavior: smooth && !reducedMotion.matches ? 'smooth' : 'instant',
  });
}

/** `onClose` runs whenever the timer's page is back. */
export function startCalendar(onClose) {
  whenClosed = onClose;
  showThisMonth();
  drawCalendar();

  // The swipe itself is the browser's own scrolling; this only notes which page it came to
  el.scroller.addEventListener(
    'scroll',
    () => {
      const now = el.scroller.scrollTop > el.scroller.clientHeight / 2;
      if (now !== isOpen) {
        isOpen = now;
        pick(null);
      }
      if (!isOpen && el.scroller.scrollTop < 1) {
        showThisMonth();
        drawCalendar();
        whenClosed();
      }
    },
    { passive: true }
  );
  window.addEventListener('resize', () => showCalendar(isOpen, false));

  $('cal-close').addEventListener('click', () => showCalendar(false));
  el.amount.addEventListener('click', (event) => openGoalCard(currentGoal().id, event));
  el.title.addEventListener('click', () => {
    isYear = !isYear;
    picked = null;
    drawCalendar();
  });
  [
    [el.back, -1],
    [el.next, 1],
  ].forEach(([button, step]) =>
    button.addEventListener('click', () => {
      year += step;
      drawCalendar();
    })
  );
  el.year.addEventListener('click', (event) => {
    const button = event.target.closest('[data-month]');
    if (!button) return;
    month = Number(button.dataset.month);
    isYear = false;
    drawCalendar();
  });

  let holdTimeoutId = null;
  let held = false;
  let start = null;
  const letGo = () => clearTimeout(holdTimeoutId);
  el.page.addEventListener('pointerdown', (event) => {
    letGo();
    held = false;
    start = event;
    const tile = event.target.closest('.tile');
    if (!tile || tile.disabled || (!getLog().goals.length && !timeOn(getLog(), NO_GOAL, tile.dataset.day))) return;
    holdTimeoutId = window.setTimeout(() => {
      held = true;
      openHoldMenu(tile);
    }, HOLD_MS);
  });
  el.page.addEventListener('pointermove', (event) => {
    if (start && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) > HOLD_SLIP_PX) letGo();
  });
  // pointercancel is the browser taking the finger over to scroll
  ['pointerup', 'pointercancel', 'pointerleave'].forEach((type) => el.page.addEventListener(type, letGo));
  el.page.addEventListener('contextmenu', (event) => event.preventDefault());

  el.page.addEventListener('click', (event) => {
    if (held) {
      held = false; // the end of the hold, not a tap
      return;
    }
    const key = event.target.closest('.tile')?.dataset.day ?? null;
    pick(key === picked ? null : key);
  });
}
