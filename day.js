/**
 * A day, full screen: its tile on the calendar grown to the whole screen, with a band for each activity.
 * Time is added, sorted and removed here.
 */
import { formatCumulative } from './timer-core.js';
import { NONE, NOT_SORTED, activityColor, addTo, dayTotal, moveTime, pileOf, setTime, timeOn } from './activity-log.js';
import {
  PLUS,
  activityName,
  cardHead,
  changeLog,
  changeWithUndo,
  closeOverlay,
  escapeHtml,
  getLog,
  isOverlayOpen,
  openActivityCard,
  openOverlay,
  say,
} from './activities.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ZOOM_MS = 420;
const BAND = 54; // the least height of a band, when there is room
const TIGHT_BAND = 40;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const page = document.getElementById('setup-view');
let day = null; // the open day: { key, element, placeOf, whenClosed }
let pull = null; // the border being pulled

const nameOf = (id) => activityName(id) ?? NOT_SORTED;
const words = (ms) => (ms < MINUTE ? 'under a minute' : formatCumulative(ms));
const dayWords = (key) => new Date(`${key}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
const monthWords = (key) => new Date(`${key}T12:00`).toLocaleDateString('en-GB', { month: 'long' });

/** A time for a large readout, as HTML. */
export function largeTime(ms) {
  const minutes = Math.floor(ms / MINUTE);
  const hours = Math.floor(minutes / 60);
  return (hours ? `${hours}<small>h</small>` : '') + (minutes % 60 || !hours ? `${minutes % 60}<small>m</small>` : '');
}

/**
 * Grows a full-screen `element` out of the rectangle `from`, or puts it back there. What is in `fading`
 * only shows at full size. `whenDone` hides or removes what isn't needed any more.
 */
export function zoom(element, from, isOpening, fading, whenDone = () => {}) {
  const fill = isOpening ? 'none' : 'forwards'; // small until whenDone has hidden it
  const animations = [];
  const run = (one, frames, options) => animations.push(one.animate(frames, { fill, ...options }));
  const finish = () => {
    whenDone();
    animations.forEach((animation) => animation.cancel());
  };
  if (reducedMotion.matches) {
    run(element, [{ opacity: isOpening ? 0 : 1 }, { opacity: isOpening ? 1 : 0 }], { duration: 160 });
    animations[0].finished.then(finish);
    return;
  }
  const small = {
    transform: `translate(${from.left}px, ${from.top}px) scale(${from.width / element.offsetWidth}, ${from.height / element.offsetHeight})`,
  };
  const frames = isOpening
    ? [{ opacity: 0 }, { opacity: 0, offset: 0.45 }, { opacity: 1 }]
    : [{ opacity: 1 }, { opacity: 0, offset: 0.3 }, { opacity: 0 }];
  for (const one of element.querySelectorAll(fading)) run(one, frames, { duration: ZOOM_MS });
  element.style.transformOrigin = '0 0';
  run(element, isOpening ? [small, { transform: 'none' }] : [{ transform: 'none' }, small], {
    duration: ZOOM_MS,
    easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
  });
  animations.at(-1).finished.then(finish);
}

export const isDayOpen = () => day !== null;

/** `placeOf` gives the day's rectangle on the page under it. `whenClosed` runs once it is going back there. */
export function openDay(key, placeOf, whenClosed = () => {}) {
  if (day) return;
  const element = document.createElement('section');
  element.className = 'day';
  element.setAttribute('aria-label', dayWords(key));
  element.innerHTML = `
    <div class="day-head">
      <div class="graph-top">
        <button type="button" class="day-back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" /></svg>${monthWords(key)}</button>
        <button type="button" class="day-add">${PLUS}Add time</button>
      </div>
      <h2>${dayWords(key)}</h2>
      <div class="graph-time" aria-live="polite"></div>
    </div>
    <div class="bands"></div>`;
  day = { key, element, placeOf, whenClosed };
  document.body.append(element);
  page.inert = true;
  element.querySelector('.day-back').addEventListener('click', closeDay);
  element.querySelector('.day-add').addEventListener('click', (event) => openTimeCard(event, null));
  element.querySelector('.bands').addEventListener('click', (event) => {
    if (event.target.closest('.band button')) openTimeCard(event, event.target.closest('.band').dataset.id);
  });
  startPulling(element.querySelector('.bands'));
  drawDay();
  zoom(element, placeOf(), true, '.day-head, .band span, .band em, .grip, .day-empty');
}

function closeDay() {
  if (!day) return;
  const { element, placeOf, whenClosed } = day;
  day = null;
  page.inert = false;
  element.inert = true;
  whenClosed();
  zoom(element, placeOf(), false, '.day-head, .band span, .band em, .grip, .day-empty', () => element.remove());
}

/** Draws the open day again, after the log or the screen changed. */
export function drawDay() {
  if (!day) return;
  pull = null;
  const log = getLog();
  const pile = pileOf(log, [day.key], false).reverse(); // from the top down
  day.element.querySelector('.graph-time').innerHTML = largeTime(dayTotal(log, day.key));
  const bands = day.element.querySelector('.bands');
  const least = Math.max(TIGHT_BAND, Math.min(BAND, Math.floor(bands.clientHeight / pile.length)));
  bands.innerHTML = pile.length
    ? pile
        .map(({ id, ms, color }, i) => {
          const canPull = i > 0 && ms + pile[i - 1].ms >= 2 * MINUTE;
          return `<div class="band${id === NONE ? ' is-loose' : ''}" data-id="${id}" style="flex:${ms / MINUTE} 0 ${least}px;background-color:${color}"><button type="button"><span>${escapeHtml(nameOf(id))}</span><em>${words(ms)}</em></button>${canPull ? '<i class="grip"></i>' : ''}</div>`;
        })
        .join('')
    : '<p class="day-empty">Nothing timed on this day</p>';
}

// =========================================================
// PULLING THE BORDER BETWEEN TWO ACTIVITIES
// =========================================================

/** Pulling a grip gives minutes of one activity to the next; the day's total stays. */
function startPulling(bands) {
  bands.addEventListener('pointerdown', (event) => {
    if (pull || !event.target.closest('.grip')) return;
    const below = event.target.closest('.band');
    const above = below.previousElementSibling;
    const log = getLog();
    const timeOf = (band) => timeOn(log, band.dataset.id, day.key);
    const both = timeOf(above) + timeOf(below);
    const least = 2 * parseFloat(below.style.flexBasis);
    const perPx = both / Math.max(1, above.offsetHeight + below.offsetHeight - least);
    // To the minute where a finger can be that exact, otherwise to five
    const step = perPx < MINUTE / 2 || both < 10 * MINUTE ? MINUTE : 5 * MINUTE;
    pull = { pointerId: event.pointerId, y: event.clientY, above, below, both, had: timeOf(above), has: timeOf(above), perPx, step };
    bands.setPointerCapture(event.pointerId);
  });
  bands.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pull?.pointerId) return;
    const { y, above, below, both, had, perPx, step } = pull;
    const keep = (ms) => Math.max(step, Math.min(both - step, ms));
    const ms = keep(had + (event.clientY - y) * perPx); // the border stays under the finger
    pull.has = Math.abs(event.clientY - y) < 3 ? had : keep(Math.round(ms / step) * step);
    const show = (band, exact, rounded) => {
      band.style.flexGrow = exact / MINUTE;
      band.querySelector('em').textContent = words(rounded);
    };
    show(above, ms, pull.has);
    show(below, both - ms, both - pull.has);
  });
  bands.addEventListener('pointerup', (event) => {
    if (event.pointerId !== pull?.pointerId) return;
    const [above, below] = [pull.above.dataset.id, pull.below.dataset.id];
    const ms = pull.has - pull.had;
    const { key } = day;
    if (ms === 0) drawDay();
    else if (ms > 0) changeWithUndo(`${words(ms)} moved to ${nameOf(above)}.`, (l) => moveTime(l, [key], below, above, ms));
    else changeWithUndo(`${words(-ms)} moved to ${nameOf(below)}.`, (l) => moveTime(l, [key], above, below, -ms));
  });
  bands.addEventListener('pointercancel', (event) => {
    if (event.pointerId === pull?.pointerId) drawDay(); // the phone took the finger over: nothing moves
  });
}

// =========================================================
// SORTING, ADDING AND REMOVING TIME
// =========================================================

/** Where the slider can stop, in ms: every minute of the first hour, every five after that, and all of it. */
function stopsUpTo(most) {
  const stops = [];
  for (let ms = MINUTE; ms < most; ms += ms < HOUR ? MINUTE : 5 * MINUTE) stops.push(ms);
  return [...stops, most];
}

/** The card for a day's time on `from`: how much of it, and what it was. For null, time to add. */
function openTimeCard(event, from) {
  const { key } = day;
  const log = getLog();
  const isNew = from === null;
  const most = isNew ? Math.min(12 * HOUR, 24 * HOUR - dayTotal(log, key)) : timeOn(log, from, key);
  if (most < (isNew ? MINUTE : 1)) {
    say('This day already has 24 hours.');
    return;
  }
  const stops = stopsUpTo(most);
  const targets = log.activities.filter(({ id }) => id !== from);
  const card = document.createElement('div');
  card.className = 'card time-card';
  card.setAttribute('role', 'dialog');
  const title = isNew ? 'Add time' : from === NONE ? 'What was this?' : nameOf(from);
  card.setAttribute('aria-label', title);
  const chip = (id, name) =>
    `<button type="button" data-to="${id}"><i${id === NONE ? ' class="is-loose"' : ''} style="background-color:${activityColor(log, id)}"></i><span>${escapeHtml(name)}</span></button>`;
  card.innerHTML = `${cardHead(title)}
    <output></output>
    <input type="range" min="0" max="${stops.length - 1}" value="${isNew ? Math.min(29, stops.length - 1) : stops.length - 1}" aria-label="How much time"${stops.length > 1 ? '' : ' hidden'} />
    <div class="chips" role="group" aria-label="${isNew ? 'Add to' : 'Move to'}">${targets.map(({ id, name }) => chip(id, name)).join('')}${isNew || from === NONE ? '' : chip(NONE, NOT_SORTED)}<button type="button" data-to="new">${PLUS}<span>New activity</span></button></div>
    ${isNew ? '' : '<button type="button" class="card-delete"></button>'}`;
  const slider = card.querySelector('input');
  const amount = () => stops[slider.value];
  const show = () => {
    const ms = amount();
    card.querySelector('output').textContent = words(ms);
    slider.setAttribute('aria-valuetext', words(ms));
    slider.style.setProperty('--at', stops.length > 1 ? slider.value / (stops.length - 1) : 1);
    if (!isNew) card.querySelector('.card-delete').textContent = `Remove ${words(ms)}`;
  };
  show();
  slider.addEventListener('input', show);

  const put = (to, ms) => {
    const name = nameOf(to);
    if (isNew) changeWithUndo(`${words(ms)} added to ${name}.`, (l) => addTo(l, key, to, ms));
    else changeWithUndo(`${words(ms)} moved to ${name}.`, (l) => moveTime(l, [key], from, to, ms));
  };
  card.addEventListener('click', (e) => {
    const to = e.target.closest('[data-to]')?.dataset.to;
    const ms = amount();
    if (to === 'new') {
      const { on } = log;
      openActivityCard(null, e, (made) => {
        if (on !== NONE) changeLog((l) => (l.on = on)); // made for time gone by, not for the next timer
        put(made, ms);
      });
    } else if (to) {
      closeOverlay();
      put(to, ms);
    } else if (e.target.closest('.card-delete')) {
      closeOverlay();
      changeWithUndo(`${words(ms)} removed.`, (l) => setTime(l, from, key, timeOn(l, from, key) - ms));
    }
  });
  openOverlay(card, { event });
}

window.addEventListener('resize', drawDay);
// Before the menus and cards hear it: Escape closes one thing at a time
document.addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'Escape' && !isOverlayOpen()) closeDay();
  },
  true
);
