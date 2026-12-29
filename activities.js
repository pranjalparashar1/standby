/**
 * The activities on screen: the button with the activity's name, its menu and the card that makes or
 * changes an activity. Also keeps the log (activity-log.js) and saves it.
 */
import { DAILY_KEY, getLocalDateKey } from './timer-core.js';
import {
  ANCHORS,
  GOALS_KEY,
  LOG_KEY,
  NAME_LENGTH,
  NONE,
  activityColor,
  addTime,
  anchorColor,
  dayTotal,
  deleteActivity,
  findActivity,
  logFromDaily,
  readLog,
  saveActivity,
} from './activity-log.js';
import { isBlocked } from './developer.js';

const LEAVE_MS = 200; // how long a menu or card takes to fade out (styles.css)

export const CHEVRONS =
  '<svg viewBox="0 0 11 18" aria-hidden="true"><path d="M1.5 6.5l4-4 4 4M1.5 11.5l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>';
export const TICK =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 13l5 5L20 6" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>';
export const PLUS =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" /></svg>';
const DOTS =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h.01M12 12h.01M19 12h.01" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" /></svg>';

export const escapeHtml = (text) =>
  String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export const optionsHtml = (values, chosen) =>
  values.map((v) => `<option value="${v}"${v === chosen ? ' selected' : ''}>${v}</option>`).join('');

export const range = (count, step = 1) => Array.from({ length: count }, (_, i) => i * step);

const button = document.getElementById('activity-btn');
const veil = document.getElementById('veil');
const notice = document.getElementById('notice');
let noticeTimeoutId = null;
let undoOffered = null; // what the message's Undo does
let log = loadLog();
let whenChanged = () => {};
let overlay = null; // the open menu or card: { element, opener, byKeyboard, onClose }

// =========================================================
// THE LOG
// =========================================================

function readSaved(key) {
  let raw = null;
  try {
    raw = localStorage.getItem(key);
    return raw && readLog(JSON.parse(raw));
  } catch {
    // Unreadable: set aside, so that starting over doesn't wipe it
    try {
      if (raw) localStorage.setItem(`${key}_damaged`, raw);
    } catch {
      // Ignore storage errors
    }
    return null;
  }
}

function loadLog() {
  const saved = readSaved(LOG_KEY) ?? readSaved(GOALS_KEY);
  if (saved) return saved;
  try {
    return logFromDaily(JSON.parse(localStorage.getItem(DAILY_KEY)));
  } catch {
    return readLog(null);
  }
}

/** Change the log with `change`, save it and draw everything that shows it. Returns whether it was saved. */
export function changeLog(change, what = 'Change activities or time') {
  return !isBlocked(what) && saveChange(change);
}

function saveChange(change) {
  dropUndo();
  change(log);
  let isSaved = true;
  try {
    localStorage.setItem(LOG_KEY, JSON.stringify(log));
  } catch {
    isSaved = false;
    // Still counted for as long as the app stays open, and in a backup saved until then
    say('StandBy couldn’t save your time on this phone. Save a backup before you close StandBy.', 10_000);
  }
  renderActivities();
  return isSaved;
}

/**
 * Change the log and offer Undo, which puts the whole log back as it was. Any other change takes the
 * offer away, so undoing can never cost time that was counted since.
 */
export function changeWithUndo(words, change) {
  const before = structuredClone(log);
  if (changeLog(change)) say(words, 6000, () => changeLog((l) => Object.assign(l, before)));
}

/** Put another log in place of this one. Throws, and changes nothing, when the phone can't save it. */
export function replaceLog(next) {
  localStorage.setItem(LOG_KEY, JSON.stringify(next));
  dropUndo();
  log = next;
  renderActivities();
}

export const getLog = () => log;
export const currentActivity = () => findActivity(log, log.on);
export const activityName = (id) => findActivity(log, id)?.name ?? null;
/** The color of an activity, or null without one. */
export const colorOf = (id) => (findActivity(log, id) ? activityColor(log, id) : null);
export const todayTotalMs = () => dayTotal(log, getLocalDateKey());
/** Time the timer has counted. Always kept, also while UI Testing (developer.js) stops every other change. */
export const logTime = (id, ms, endedAtMs) => saveChange((l) => addTime(l, id, ms, endedAtMs));
/** What the next timer counts for. */
export const useActivity = (id) => changeLog((l) => (l.on = id));
export const isOverlayOpen = () => overlay !== null;
export const isUndoOffered = () => undoOffered !== null;

export function renderActivities() {
  const activity = currentActivity();
  const words = activity ? activity.name : log.activities.length ? 'No activity' : 'New activity';
  button.innerHTML = `<span>${escapeHtml(words)}</span>${log.activities.length ? CHEVRONS : PLUS}`;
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
  element.querySelector('.card-cancel')?.addEventListener('click', closeOverlay);
  if (byKeyboard) element.querySelector('button:not(.card-cancel), select, input')?.focus({ preventScroll: true });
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

/** Put a menu 8px from what it belongs to: under it, or over it when there is no room below. */
function placeBy(element, box) {
  const { offsetWidth: width, offsetHeight: height } = element;
  const middle = box.left + box.width / 2;
  const left = Math.max(16, Math.min(window.innerWidth - width - 16, middle - width / 2));
  const isUnder = box.bottom + 8 + height <= window.innerHeight - 12;
  element.style.left = `${left}px`;
  element.style.top = `${isUnder ? box.bottom + 8 : Math.max(12, box.top - 8 - height)}px`;
  element.style.transformOrigin = `${middle - left}px ${isUnder ? 0 : 100}%`;
}

/** The top of a card: its name, and the way out without saving. */
export const cardHead = (title) =>
  `<div class="card-head"><h2>${escapeHtml(title)}</h2><button type="button" class="card-cancel">Cancel</button></div>`;

/** A row of a menu; `icon` and `more` are HTML. */
export const menuRow = (id, icon, name, more = '') =>
  `<button type="button" role="menuitem" data-id="${id}"><span>${icon}</span><span>${escapeHtml(name)}</span>${more}</button>`;

/** A menu by `opener`. `choose` gets the id of the row that is tapped, and the event. */
export function openMenu(opener, event, rows, choose) {
  const menu = document.createElement('div');
  menu.className = 'menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = rows;
  menu.classList.toggle('is-plain', !menu.querySelector('svg')); // no room for icons
  openOverlay(menu, { opener, event });
  placeBy(menu, opener.getBoundingClientRect());
  menu.addEventListener('click', (e) => {
    const id = e.target.closest('[data-id]')?.dataset.id;
    if (!id) return;
    closeOverlay();
    choose(id, e);
  });
}

/**
 * The menu of activities by `opener`, with `chosen` ticked. `choose` gets the id that is tapped or made.
 * The dots beside a name open its card: where an activity can be added, it can be changed and deleted.
 */
export function openActivityMenu(opener, event, chosen, choose) {
  const rows = log.activities.map(
    ({ id, name, anchors }) =>
      `<div class="menu-pair">${menuRow(id, id === chosen ? TICK : '', name, `<small>${anchors.join(' ')}</small>`)}<button type="button" role="menuitem" data-id="edit ${id}" aria-label="Change or delete ${escapeHtml(name)}">${DOTS}</button></div>`
  );
  rows.push(menuRow(NONE, findActivity(log, chosen) ? '' : TICK, 'No activity'), '<hr />', menuRow('new', PLUS, 'New activity'));
  openMenu(opener, event, rows.join(''), (id, e) => {
    if (id === 'new') openActivityCard(null, e, choose);
    else if (id.startsWith('edit ')) openActivityCard(id.slice(5), e);
    else choose(id);
  });
}

/**
 * The card for a new activity (null) or the one with this id. `whenMade` gets the id of a new one.
 * A new one is named first; the anchors come after that, on the same card.
 */
export function openActivityCard(id, event, whenMade = () => {}) {
  const activity = findActivity(log, id);
  let anchors = [...(activity?.anchors ?? [])]; // in the order they were tapped: the first gives the color
  const card = document.createElement('form');
  card.className = 'card activity-card';
  card.setAttribute('aria-label', activity ? 'Change activity' : 'New activity');
  card.innerHTML = `
    ${cardHead(activity ? 'Change activity' : 'New activity')}
    <!-- Named search: Safari offers contacts for a field called "Name", whatever autocomplete says -->
    <input name="search" aria-label="Name" placeholder="Name" maxlength="${NAME_LENGTH}" autocomplete="off" autocorrect="on" autocapitalize="sentences" spellcheck="true" enterkeyhint="${activity ? 'done' : 'next'}" value="${escapeHtml(activity?.name ?? '')}" />
    <div class="anchors" role="group"${activity ? '' : ' hidden'} aria-label="Anchors">${ANCHORS.map(
      (a) =>
        `<button type="button" data-anchor="${a.id}"><i style="background:${anchorColor(a.id)}"></i><b>${a.id}</b><span>${a.name}</span></button>`
    ).join('')}</div>
    <button type="submit" class="start-btn">${activity ? 'Save' : 'Next'}</button>
    ${activity ? '<button type="button" class="card-delete">Delete activity</button>' : ''}`;
  const name = card.elements.search;
  const anchorButtons = card.querySelector('.anchors');

  const showAnchors = () =>
    card.querySelectorAll('[data-anchor]').forEach((one) => {
      one.setAttribute('aria-pressed', String(anchors.includes(one.dataset.anchor)));
    });
  showAnchors();
  anchorButtons.addEventListener('click', (e) => {
    const anchor = e.target.closest('[data-anchor]')?.dataset.anchor;
    if (!anchor) return;
    anchors = anchors.includes(anchor) ? anchors.filter((one) => one !== anchor) : [...anchors, anchor];
    showAnchors();
  });
  card.addEventListener('submit', (e) => {
    e.preventDefault();
    const words = name.value.trim();
    if (!words) {
      nudge(name);
      name.focus({ preventScroll: true });
      return;
    }
    if (anchorButtons.hidden) {
      anchorButtons.hidden = false;
      card.querySelector('[type="submit"]').textContent = 'Add activity';
      name.blur(); // puts the keyboard away
      return;
    }
    closeOverlay();
    changeLog((l) => saveActivity(l, id, words, anchors));
    if (!activity) whenMade(log.on);
  });
  card.querySelector('.card-delete')?.addEventListener('click', () => {
    const hasTime = Object.values(log.days).some((day) => day[id]);
    closeOverlay();
    changeWithUndo(`${activity.name} deleted.${hasTime ? ' Its time is Not sorted now.' : ''}`, (l) => deleteActivity(l, id));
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
  if (!activity) name.focus({ preventScroll: true });
}

/** A short message at the bottom of the screen, with an Undo button when `undo` is given. */
export function say(words, ms = 4000, undo = null) {
  clearTimeout(noticeTimeoutId);
  undoOffered = undo;
  notice.innerHTML = `<span>${escapeHtml(words)}</span>${undo ? '<button type="button">Undo</button>' : ''}`;
  notice.classList.toggle('has-undo', undo !== null);
  notice.classList.add('is-on');
  noticeTimeoutId = window.setTimeout(hideNotice, ms);
}

function hideNotice() {
  undoOffered = null;
  notice.classList.remove('is-on');
}

function dropUndo() {
  if (undoOffered) hideNotice();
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
export function startActivities(onChange) {
  whenChanged = onChange;
  button.addEventListener('click', (event) => {
    if (log.activities.length) openActivityMenu(button, event, log.on, useActivity);
    else openActivityCard(null, event);
  });
  notice.addEventListener('click', (event) => {
    if (event.target.closest('button')) undoOffered?.();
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
    dropUndo();
    log = loadLog();
    renderActivities();
  });
  changeLog(() => {}); // keeps what an earlier version saved
}
