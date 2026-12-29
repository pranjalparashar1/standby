/**
 * The goals on screen: the button with the goal's name, its menu and the card that makes or
 * changes a goal. Also keeps the log (goal-log.js) and saves it.
 */
import { DAILY_KEY, formatCumulative, getLocalDateKey } from './timer-core.js';
import {
  LOG_KEY,
  NAME_LENGTH,
  NO_GOAL,
  addTime,
  amountOn,
  dayTotal,
  deleteGoal,
  findGoal,
  logFromDaily,
  readLog,
  saveGoal,
} from './goal-log.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const LEAVE_MS = 200; // how long a menu or card takes to fade out (styles.css)

const CHEVRONS =
  '<svg viewBox="0 0 11 18" aria-hidden="true"><path d="M1.5 6.5l4-4 4 4M1.5 11.5l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>';
const TICK =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13l5 5L20 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>';
const PLUS =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" /></svg>';

export const escapeHtml = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const optionsHtml = (values, chosen) =>
  values.map((v) => `<option value="${v}"${v === chosen ? ' selected' : ''}>${v}</option>`).join('');

export const range = (count, step = 1) => Array.from({ length: count }, (_, i) => i * step);

const today = () => getLocalDateKey();
const veil = document.getElementById('veil');
let log = loadLog();
let whenChanged = () => {};
let overlay = null; // the open menu or card: { element, opener, byKeyboard, onClose }

// =========================================================
// THE LOG
// =========================================================

function loadLog() {
  let raw = null;
  try {
    raw = localStorage.getItem(LOG_KEY);
    if (raw) return readLog(JSON.parse(raw));
  } catch {
    // Unreadable: set aside, so that starting over doesn't wipe it
    try {
      if (raw) localStorage.setItem(`${LOG_KEY}_damaged`, raw);
    } catch {
      // Ignore storage errors
    }
  }
  try {
    return logFromDaily(JSON.parse(localStorage.getItem(DAILY_KEY)));
  } catch {
    return readLog(null);
  }
}

/** Change the log with `change`, save it and draw everything that shows it. */
export function changeLog(change) {
  change(log);
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(log));
  } catch {
    // Ignore storage errors
  }
  renderGoals();
}

export const getLog = () => log;
export const currentGoal = () => findGoal(log, log.on);
export const goalName = (id) => findGoal(log, id)?.name ?? null;
export const todayTotalMs = () => dayTotal(log, today());
export const logTime = (goalId, ms, endedAtMs) => changeLog((l) => addTime(l, goalId, ms, endedAtMs));
export const isOverlayOpen = () => overlay !== null;

export function renderGoals() {
  const goal = currentGoal();
  const words = goal ? goal.name : log.goals.length ? 'No goal' : 'New goal';
  document.querySelectorAll('.goal-btn').forEach((button) => {
    button.innerHTML = `<span>${escapeHtml(words)}</span>${log.goals.length ? CHEVRONS : PLUS}`;
  });
  whenChanged();
}

// =========================================================
// MENUS AND CARDS
// =========================================================

export function openOverlay(element, { opener = null, event = null, dim = false, onClose = null } = {}) {
  closeOverlay();
  const byKeyboard = event?.detail === 0;
  overlay = { element, opener, byKeyboard, onClose };
  veil.className = `veil is-on${dim ? ' is-dim' : ''}`;
  document.body.append(element);
  opener?.setAttribute('aria-expanded', 'true');
  if (byKeyboard) element.querySelector('button, select, input')?.focus({ preventScroll: true });
}

export function closeOverlay() {
  if (!overlay) return;
  const { element, opener, byKeyboard, onClose } = overlay;
  overlay = null;
  veil.className = 'veil';
  opener?.setAttribute('aria-expanded', 'false');
  if (element.contains(document.activeElement)) document.activeElement.blur(); // puts the keyboard away
  if (byKeyboard) opener?.focus({ preventScroll: true });
  element.classList.add('is-leaving');
  element.inert = true;
  window.setTimeout(() => element.remove(), LEAVE_MS);
  onClose?.();
}

/** Put a menu 8px from its button: under it, or over it if asked to or when there is no room below. */
export function placeBy(element, button, { align = 'center', over = false } = {}) {
  const box = button.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = element;
  const middle = box.left + box.width / 2;
  const wanted = align === 'center' ? middle - width / 2 : box.left;
  const left = Math.max(16, Math.min(window.innerWidth - width - 16, wanted));
  const isUnder = !over && box.bottom + 8 + height <= window.innerHeight - 12;
  element.style.left = `${left}px`;
  element.style.top = `${isUnder ? box.bottom + 8 : Math.max(12, box.top - 8 - height)}px`;
  element.style.transformOrigin = `${middle - left}px ${isUnder ? 0 : 100}%`;
}

function openGoalMenu(button, event) {
  const row = (id, icon, name, more = '') =>
    `<button type="button" role="menuitem" data-id="${id}"><span>${icon}</span><span>${name}</span><small>${more}</small></button>`;
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML =
    log.goals
      .map((g) => row(g.id, g.id === log.on ? TICK : '', escapeHtml(g.name), formatCumulative(amountOn(g, today()))))
      .join('') +
    row(NO_GOAL, currentGoal() ? '' : TICK, 'No goal') +
    '<hr />' +
    row('new', PLUS, 'New goal');
  openOverlay(menu, { opener: button, event });
  placeBy(menu, button, { align: button.dataset.align });
  menu.addEventListener('click', (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (!id) return;
    closeOverlay();
    if (id === 'new') openGoalCard(null, e);
    else changeLog((l) => (l.on = id));
  });
}

/** The card for a new goal (null) or the goal with this id. */
export function openGoalCard(id, event) {
  const goal = findGoal(log, id);
  const amountMs = goal ? amountOn(goal, today()) : HOUR;
  const card = document.createElement('form');
  card.className = 'card goal-card';
  card.setAttribute('aria-label', goal ? 'Change goal' : 'New goal');
  card.innerHTML = `
    <h2>${goal ? 'Change goal' : 'New goal'}</h2>
    <input name="name" aria-label="Name" placeholder="Name" maxlength="${NAME_LENGTH}" autocomplete="off" enterkeyhint="done" value="${escapeHtml(goal?.name ?? '')}" />
    <div class="picker-row">
      <label class="picker-col"><select name="hours" aria-label="Hours a day">${optionsHtml(range(17), Math.floor(amountMs / HOUR))}</select><span class="picker-unit">hr a day</span></label>
      <label class="picker-col"><select name="minutes" aria-label="Minutes a day">${optionsHtml(range(12, 5), (amountMs % HOUR) / MINUTE)}</select><span class="picker-unit">min a day</span></label>
    </div>
    <button type="submit" class="start-btn">Save goal</button>
    ${goal ? '<button type="button" class="card-plain">Delete goal</button>' : ''}`;
  const { name, hours, minutes } = card.elements;

  card.addEventListener('submit', (e) => {
    e.preventDefault();
    const words = name.value.trim();
    const ms = Number(hours.value) * HOUR + Number(minutes.value) * MINUTE;
    if (!words) {
      nudge(name);
      name.focus({ preventScroll: true });
    } else if (ms === 0) {
      nudge(card.querySelector('.picker-row'));
    } else {
      closeOverlay();
      changeLog((l) => saveGoal(l, id, words, ms, today()));
    }
  });
  card.querySelector('.card-plain')?.addEventListener('click', ({ target }) => {
    if (target.dataset.armed) {
      closeOverlay();
      changeLog((l) => deleteGoal(l, id));
    } else {
      target.dataset.armed = 'true';
      target.textContent = 'Tap again to delete';
    }
  });
  // Safari moves the whole page to centre a tapped field, also one already in sight. Focused here,
  // within the same tap, it leaves the page alone.
  name.addEventListener('mousedown', (e) => {
    if (document.activeElement === name) return;
    e.preventDefault();
    name.focus({ preventScroll: true });
    name.setSelectionRange(name.value.length, name.value.length);
  });

  openOverlay(card, { dim: true, event });
  if (!goal) name.focus({ preventScroll: true });
}

/** A short shake, for something that is still missing. */
export function nudge(element) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  element.classList.remove('is-nudged');
  void element.offsetWidth;
  element.classList.add('is-nudged');
}

// =========================================================
// START
// =========================================================

/** `onChange` runs after every change to the log, and once now. */
export function startGoals(onChange) {
  whenChanged = onChange;
  document.querySelectorAll('.goal-btn').forEach((button) => {
    button.addEventListener('click', (event) => {
      if (log.goals.length) openGoalMenu(button, event);
      else openGoalCard(null, event);
    });
  });
  // Only a press that began on the veil closes, not the end of a hold that brought it up
  let pressedOn = null;
  document.addEventListener('pointerdown', (e) => (pressedOn = e.target), true);
  veil.addEventListener('click', () => {
    if (pressedOn === veil) closeOverlay();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeOverlay();
  });
  // Another window of the app changed the log
  window.addEventListener('storage', (e) => {
    if (e.key !== LOG_KEY) return;
    log = loadLog();
    renderGoals();
  });
  changeLog(() => {}); // keeps the total from before v1.13.0
}
