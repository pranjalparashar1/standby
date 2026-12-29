import {
  STORAGE_KEY,
  formatRemaining,
  getRemainingMs,
  createRunningTimer,
  pauseTimerState,
  resumeTimerState,
  readTimerState,
  getLastActiveMs,
  computeUnloggedElapsedMs,
  formatCumulative,
} from './timer-core.js';
import {
  activityName,
  cardHead,
  closeOverlay,
  colorOf,
  currentActivity,
  isOverlayOpen,
  isUndoOffered,
  logTime,
  nudge,
  openActivityMenu,
  openOverlay,
  optionsHtml,
  range,
  renderActivities,
  startActivities,
  useActivity,
} from './activities.js';
import { drawDay, isDayOpen, zoom } from './day.js';
import { drawGraph, isBrowsing, placeOfToday, showToday, startGraph } from './graph.js';

const DEFAULT_DURATION_MS = 25 * 60 * 1000;
const STANDBY_YELLOW = '#ffbe00'; // --fill-bg
const DONE_AWAKE_MS = 10 * 60 * 1000; // how long a finished timer keeps the screen on

let timerState = loadTimerState();
let wakeLock = null;
let wakeLockWanted = false;
let wakeLockBusy = false;
let doneAwakeTimeoutId = null;
let tickTimeoutId = null;
let fillAnimations = [];
let lastLayoutKey = '';
let lastDigitsText = '';
let lastLabelText = '';
let lastButtonMode = '';
let lastColors = '';
let isChoosingLength = false;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// The fill layer is an exact copy of the base stage, so the digits and
// buttons line up perfectly where the fill passes over them.
document
  .getElementById('fill-inner')
  .appendChild(document.getElementById('base-stage').cloneNode(true))
  .removeAttribute('id');

const el = {
  setupView: document.getElementById('setup-view'),
  selectLength: document.getElementById('select-length'),
  lengthText: document.getElementById('length-text'),
  startBtn: document.getElementById('start-btn'),

  // Full-screen StandBy (Timer)
  standbyView: document.getElementById('standby-view'),
  fillMask: document.getElementById('fill-mask'),
  fillInner: document.getElementById('fill-inner'),
  pauseBtn: document.getElementById('pause-btn'),
  cancelBtn: document.getElementById('cancel-btn'),
  swapBtn: document.getElementById('swap-btn'),
  srReadout: document.getElementById('sr-readout'),
  pauseIcons: Array.from(document.querySelectorAll('.js-pause-icon')),
  timerLabels: Array.from(document.querySelectorAll('.js-timer-label')),
  digitsSvgs: Array.from(document.querySelectorAll('.js-digits-svg')),
  digitsTexts: Array.from(document.querySelectorAll('.js-timer-digits')),
};

const ICON_PAUSE =
  '<rect x="5.2" y="3.5" width="5" height="17" rx="1.6" fill="currentColor" />' +
  '<rect x="13.8" y="3.5" width="5" height="17" rx="1.6" fill="currentColor" />';

const ICON_PLAY =
  '<path d="M7.5 4.8v14.4c0 1 1.1 1.6 1.9 1l11.2-7.2c.8-.5.8-1.5 0-2L9.4 3.8c-.8-.6-1.9 0-1.9 1z" fill="currentColor" />';

const ICON_REPLAY =
  '<path d="M12 5a7 7 0 1 1-6.1 3.6" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" />' +
  '<path d="M12 1.8v6.4l-4.8-3.2z" fill="currentColor" />';

// =========================================================
// PERSISTENCE & TIME PER DAY
// =========================================================

function loadTimerState() {
  try {
    const saved = readTimerState(JSON.parse(localStorage.getItem(STORAGE_KEY)));
    if (saved) return { ...saved, activityId: saved.activityId ?? saved.goalId }; // goalId: v1.13.0 and v1.14.0
  } catch {
    // Ignore storage errors
  }
  return {
    status: 'idle',
    durationMs: DEFAULT_DURATION_MS,
    endTimeMs: null,
    remainingMs: DEFAULT_DURATION_MS,
    loggedMs: 0,
  };
}

function saveTimerState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(timerState));
  } catch {
    // Ignore storage errors
  }
}

// Adds what the timer has counted since the last time to the day and the activity it was for. Called at
// every pause and end, so each call is one unbroken stretch of time.
function recordElapsed(nowMs = Date.now()) {
  const deltaMs = computeUnloggedElapsedMs(timerState, nowMs);
  if (deltaMs <= 0) return;
  logTime(timerState.activityId, deltaMs, getLastActiveMs(timerState, nowMs));
  timerState = { ...timerState, loggedMs: (timerState.loggedMs ?? 0) + deltaMs };
}

function renderTime() {
  el.startBtn.style.background = colorOf(currentActivity()?.id) ?? STANDBY_YELLOW;
  drawGraph();
  drawDay();
  // The activity on a paused or finished timer may have been changed or deleted; a running one ticks
  if (timerState.status !== 'running') render(Date.now());
}

// =========================================================
// ACTIVE SCREEN RESOLUTION & WAKE LOCK
// =========================================================

function getActiveScreen() {
  if (timerState.status !== 'idle') return 'timer';
  return 'main';
}

function syncWakeLock() {
  clearTimeout(doneAwakeTimeoutId);
  const screen = getActiveScreen();
  let timerNeedsScreen = screen === 'timer' && timerState.status === 'running';
  if (screen === 'timer' && timerState.status === 'finished') {
    const leftMs = (timerState.endTimeMs ?? 0) + DONE_AWAKE_MS - Date.now();
    timerNeedsScreen = leftMs > 0;
    if (timerNeedsScreen) doneAwakeTimeoutId = window.setTimeout(syncWakeLock, leftMs + 50);
  }
  wakeLockWanted = document.visibilityState === 'visible' && timerNeedsScreen;
  settleWakeLock();
}

// Asking for the lock takes a moment, and the answer may change meanwhile. One loop at a time
// works towards what is wanted now, so no lock is left behind keeping the screen on.
async function settleWakeLock() {
  if (wakeLockBusy || !('wakeLock' in navigator)) return;
  wakeLockBusy = true;
  try {
    while (wakeLockWanted !== Boolean(wakeLock)) {
      if (wakeLockWanted) {
        const lock = await navigator.wakeLock.request('screen');
        if (lock.released) break;
        lock.addEventListener('release', () => {
          if (wakeLock === lock) wakeLock = null;
        });
        wakeLock = lock;
      } else {
        const lock = wakeLock;
        wakeLock = null;
        await lock.release();
      }
    }
  } catch {
    // Refused (low battery, or the app just went out of sight): the next sync asks again
  }
  wakeLockBusy = false;
}

// =========================================================
// FULLSCREEN & VIEW SWITCHING
// =========================================================

function enterFullscreen() {
  if (document.fullscreenElement) return;
  if (window.matchMedia('(display-mode: fullscreen)').matches) return;
  const root = document.documentElement;
  if (typeof root.requestFullscreen === 'function') {
    root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }
}

function exitFullscreen() {
  if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
    document.exitFullscreen().catch(() => {});
  }
}

// With `isMoving`, the timer grows out of today on the calendar, or shrinks back into it. Both
// screens show until that is done.
function syncView(isMoving = false) {
  const isTimer = getActiveScreen() === 'timer';
  const settle = () => {
    if ((getActiveScreen() === 'timer') !== isTimer) return; // changed again on the way
    el.setupView.classList.toggle('hidden', isTimer);
    el.standbyView.classList.toggle('hidden', !isTimer);
    if (!isTimer) reloadIfSafe();
  };
  el.setupView.inert = isTimer;
  el.standbyView.inert = !isTimer;
  if (!isMoving) {
    settle();
    return;
  }
  el.setupView.classList.remove('hidden');
  el.standbyView.classList.remove('hidden');
  showToday();
  zoom(el.standbyView, placeOfToday(), isTimer, '.timer-stage', settle);
}

// =========================================================
// TIMER ACTIONS
// =========================================================

function startTimer(durationMs, activityId) {
  enterFullscreen();
  const isNew = getActiveScreen() === 'main'; // not one that starts over
  timerState = { ...createRunningTimer(durationMs), activityId };
  saveTimerState();
  if (isNew) syncView(true);
  syncWakeLock();
  refresh();
}

function togglePauseOrReplay() {
  if (timerState.status === 'running') {
    if (getRemainingMs(timerState) <= 0) {
      refresh(); // it ended just as Pause was tapped
      return;
    }
    timerState = pauseTimerState(timerState);
    recordElapsed();
  } else if (timerState.status === 'paused') {
    timerState = resumeTimerState(timerState);
  } else if (timerState.status === 'finished') {
    startTimer(timerState.durationMs || DEFAULT_DURATION_MS, timerState.activityId);
    return;
  }
  saveTimerState();
  syncWakeLock();
  refresh();
}

// What has been counted stays with the activity it was for; the rest goes to the new one
function swapActivity(activityId) {
  recordElapsed();
  const parts = [...earlierParts()];
  const elapsedMs = timerState.durationMs - getRemainingMs(timerState);
  if (elapsedMs > (parts.at(-1)?.[1] ?? 0)) parts.push([timerState.activityId, elapsedMs]);
  timerState = { ...timerState, activityId, parts };
  saveTimerState();
  useActivity(activityId);
  refresh();
}

function cancelAndExit() {
  exitFullscreen();
  recordElapsed();
  timerState = {
    status: 'idle',
    durationMs: timerState.durationMs || DEFAULT_DURATION_MS,
    endTimeMs: null,
    remainingMs: timerState.durationMs || DEFAULT_DURATION_MS,
    loggedMs: 0,
  };
  saveTimerState();
  syncView(true);
  syncWakeLock();
  refresh();
}

// =========================================================
// SVG DIGIT VIEWBOX SYNC
// =========================================================

function syncDigitSvgLayout(text, hasHours) {
  const isLandscape = window.matchMedia('(orientation: landscape)').matches;
  const len = text.length;
  const key = `${len}-${hasHours ? 1 : 0}-${isLandscape ? 'L' : 'P'}`;
  if (key === lastLayoutKey) return;
  lastLayoutKey = key;

  let width = 470;
  if (hasHours) {
    width = 680 + (len - 7) * 100;
  } else if (len <= 4) {
    width = 376;
  }

  const preserve = isLandscape ? 'xMaxYMax meet' : 'xMidYMid meet';
  const xPos = isLandscape ? String(width - 6) : String(width / 2);
  const anchor = isLandscape ? 'end' : 'middle';

  el.digitsSvgs.forEach((svg) => {
    svg.setAttribute('viewBox', `0 0 ${width} 164`);
    svg.setAttribute('preserveAspectRatio', preserve);
    svg.classList.toggle('is-hours', hasHours);
  });

  el.digitsTexts.forEach((node) => {
    node.setAttribute('x', xPos);
    node.setAttribute('text-anchor', anchor);
  });
}

// =========================================================
// FILL SWEEP (Timer only — GPU Web Animations on transform)
// =========================================================

function syncFill() {
  if (getActiveScreen() !== 'timer') {
    fillAnimations.forEach((animation) => animation.pause()); // the timer shrinks away as it was
    return;
  }
  fillAnimations.forEach((animation) => animation.cancel());
  fillAnimations = [];
  if (typeof el.fillMask.animate !== 'function') return;

  const isLandscape = window.matchMedia('(orientation: landscape)').matches;
  const axis = isLandscape ? 'X' : 'Y';
  const from = isLandscape ? -100 : 100;
  const options = { duration: timerState.durationMs, easing: 'linear', fill: 'both' };

  fillAnimations = [
    el.fillMask.animate(
      [{ transform: `translate${axis}(${from}%)` }, { transform: `translate${axis}(0)` }],
      options
    ),
    el.fillInner.animate(
      [{ transform: `translate${axis}(${-from}%)` }, { transform: `translate${axis}(0)` }],
      options
    ),
  ];

  const remainingMs = getRemainingMs(timerState, Date.now());
  const elapsedMs = Math.min(timerState.durationMs, Math.max(0, timerState.durationMs - remainingMs));
  fillAnimations.forEach((animation) => {
    animation.currentTime = elapsedMs;
    if (timerState.status !== 'running') animation.pause();
  });
}

// The fill takes the activity's color. StandBy's own yellow keeps the shades picked for it in
// styles.css, also for a timer without an activity. After a change of activity, what was counted
// before it keeps its own color.
function syncColor() {
  const { activityId, durationMs } = timerState;
  const bands = [...earlierParts(), [activityId, durationMs]].map(([id, endMs]) => [colorOf(id) ?? STANDBY_YELLOW, endMs]);
  const side = window.matchMedia('(orientation: landscape)').matches ? 'right' : 'top';
  const key = JSON.stringify([bands, side]);
  if (key === lastColors) return;
  lastColors = key;

  let startMs = 0;
  const stops = bands.map(([color, endMs]) => {
    const stop = `${color} ${(startMs / durationMs) * 100}% ${(endMs / durationMs) * 100}%`;
    startMs = endMs;
    return stop;
  });
  const isPlain = new Set(bands.map(([color]) => color)).size === 1;
  const [[color]] = bands;
  const own = isPlain && color === STANDBY_YELLOW;
  // Over several colors, the buttons and the label are a shade of whichever is under them
  const darker = (percent) =>
    own ? '' : isPlain ? `color-mix(in srgb, ${color}, #000 ${percent}%)` : `rgba(0, 0, 0, ${percent / 100})`;
  const { style } = el.standbyView;
  style.setProperty('--fill-bg', own ? '' : isPlain ? color : `linear-gradient(to ${side}, ${stops.join(', ')})`);
  style.setProperty('--btn-fill-bg', darker(28));
  style.setProperty('--fill-label', darker(52));
}

/** What was counted for other activities before the one now: [activityId, where it ended in ms]. */
const earlierParts = () => (Array.isArray(timerState.parts) ? timerState.parts : []);

// =========================================================
// DIGITS (updated once a second, on the second)
// =========================================================

function stopTicking() {
  if (tickTimeoutId !== null) {
    clearTimeout(tickTimeoutId);
    tickTimeoutId = null;
  }
}

function tick() {
  tickTimeoutId = null;
  const screen = getActiveScreen();
  const now = Date.now();
  render(now);

  if (screen === 'timer' && timerState.status === 'running') {
    const remainingMs = getRemainingMs(timerState, now);
    const untilNextSecond = remainingMs % 1000 || 1000;
    tickTimeoutId = window.setTimeout(tick, untilNextSecond + 4);
  }
}

function refresh() {
  stopTicking();
  syncFill();
  tick();
}

function render(nowMs) {
  const screen = getActiveScreen();
  if (screen === 'main') return;

  const remainingMs = getRemainingMs(timerState, nowMs);
  if (timerState.status === 'running' && remainingMs <= 0) {
    timerState = {
      ...timerState,
      status: 'finished',
      remainingMs: 0,
    };
    recordElapsed(nowMs);
    saveTimerState();
    syncFill();
    syncWakeLock();
  }
  const { status } = timerState;
  const isFinished = status === 'finished';
  const formatted = formatRemaining(remainingMs);
  const label = isFinished ? 'Done' : status === 'paused' ? 'Paused' : (activityName(timerState.activityId) ?? 'Timer');
  const buttonMode = isFinished ? 'replay' : status === 'running' ? 'pause' : 'play';

  syncDigitSvgLayout(formatted.text, formatted.hasHours);
  syncColor();

  if (formatted.text !== lastDigitsText) {
    lastDigitsText = formatted.text;
    el.digitsTexts.forEach((node) => {
      node.textContent = formatted.text;
    });
    el.srReadout.textContent = formatted.text;
  }

  if (label !== lastLabelText) {
    const shouldAnimate = Boolean(lastLabelText);
    lastLabelText = label;
    el.timerLabels.forEach((node) => {
      node.textContent = label;
      if (shouldAnimate) morphIn(node);
    });
  }

  if (buttonMode !== lastButtonMode) {
    const shouldAnimate = Boolean(lastButtonMode);
    lastButtonMode = buttonMode;
    const iconSvg =
      buttonMode === 'replay' ? ICON_REPLAY : buttonMode === 'pause' ? ICON_PAUSE : ICON_PLAY;
    el.pauseIcons.forEach((svg) => {
      svg.innerHTML = iconSvg;
      if (shouldAnimate) morphIn(svg);
    });
    el.pauseBtn.setAttribute(
      'aria-label',
      buttonMode === 'replay'
        ? 'Restart timer'
        : buttonMode === 'pause'
          ? 'Pause'
          : 'Resume'
    );
  }

  el.standbyView.classList.toggle('is-finished', isFinished);
  el.swapBtn.hidden = isFinished;
}

// =========================================================
// MICRO-INTERACTIONS
// =========================================================

function morphIn(element) {
  if (reducedMotion.matches || typeof element.animate !== 'function') return;
  element.animate(
    [
      { opacity: 0, filter: 'blur(4px)', transform: 'scale(0.86)' },
      { opacity: 1, filter: 'blur(0)', transform: 'scale(1)' },
    ],
    { duration: 240, easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)' }
  );
}

function pulse(buttonIndex) {
  if (reducedMotion.matches) return;
  el.standbyView.querySelectorAll('.timer-controls').forEach((controls) => {
    const visual = controls.querySelectorAll('.circle-visual')[buttonIndex];
    if (visual && typeof visual.animate === 'function') {
      visual.animate(
        [{ transform: 'scale(1)' }, { transform: 'scale(0.92)' }, { transform: 'scale(1)' }],
        { duration: 220, easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)' }
      );
    }
  });
}

// =========================================================
// SETUP & BOOT
// =========================================================

// How long the next timer is: the last one's length until another is chosen
const LENGTHS = [1, 2, 3, 4, ...range(36).map((i) => (i + 1) * 5)].map((minutes) => minutes * 60_000);
const OTHER = 'other';

function lengthWords(ms) {
  const seconds = Math.round(ms / 1000) % 60;
  const minutes = Math.floor(ms / 60_000);
  return [minutes > 0 && formatCumulative(ms), seconds > 0 && `${seconds}s`].filter(Boolean).join(' ');
}

function renderLength() {
  const { durationMs } = timerState;
  const lengths = LENGTHS.includes(durationMs) ? LENGTHS : [...LENGTHS, durationMs].sort((a, b) => a - b);
  el.selectLength.innerHTML =
    `<option value="${OTHER}">Another length…</option>` +
    lengths.map((ms) => `<option value="${ms}"${ms === durationMs ? ' selected' : ''}>${lengthWords(ms)}</option>`).join('');
  el.lengthText.textContent = lengthWords(durationMs);
}

function setLength(ms) {
  timerState = { ...timerState, durationMs: ms, remainingMs: ms };
  saveTimerState();
  renderLength();
}

/** Any length, to the second. */
function openLengthCard(event) {
  const seconds = Math.round(timerState.durationMs / 1000);
  const picker = (name, label, unit, count, chosen) =>
    `<label class="picker-col"><select name="${name}" aria-label="${label}">${optionsHtml(range(count), chosen)}</select><span class="picker-unit">${unit}</span></label>`;
  const card = document.createElement('form');
  card.className = 'card day-card';
  card.setAttribute('aria-label', 'How long');
  card.innerHTML = `${cardHead('How long')}
    <div class="picker-row">${picker('h', 'Hours', 'hr', 13, Math.floor(seconds / 3600))}${picker('m', 'Minutes', 'min', 60, Math.floor(seconds / 60) % 60)}${picker('s', 'Seconds', 'sec', 60, seconds % 60)}</div>
    <button type="submit" class="start-btn">Set</button>`;
  card.addEventListener('submit', (e) => {
    e.preventDefault();
    const { h, m, s } = card.elements;
    const ms = (Number(h.value) * 3600 + Number(m.value) * 60 + Number(s.value)) * 1000;
    if (ms > 0) {
      closeOverlay();
      setLength(ms);
    } else nudge(card.querySelector('.picker-row'));
  });
  openOverlay(card, { dim: true, event });
}

function startBurnInShift() {
  const shifts = [
    [0, 0],
    [2, 1],
    [1, -2],
    [-2, -1],
    [-1, 2],
  ];
  let idx = 0;
  window.setInterval(() => {
    idx = (idx + 1) % shifts.length;
    const [x, y] = shifts[idx];
    document.documentElement.style.setProperty('--shift-x', `${x}px`);
    document.documentElement.style.setProperty('--shift-y', `${y}px`);
  }, 60_000);
}

function bindEvents() {
  // An update must not reload the app while the phone's list is open
  ['focus', 'change', 'blur'].forEach((type) => {
    el.selectLength.addEventListener(type, () => {
      isChoosingLength = type === 'focus';
    });
  });
  el.selectLength.addEventListener('change', (event) => {
    if (el.selectLength.value === OTHER) openLengthCard(event);
    else setLength(Number(el.selectLength.value));
    renderLength();
  });

  // Timer start
  el.startBtn.addEventListener('click', () => {
    if (getActiveScreen() === 'main') startTimer(timerState.durationMs, currentActivity()?.id);
  });

  // Full-screen StandBy (Timer) controls
  el.pauseBtn.addEventListener('click', () => {
    pulse(0);
    togglePauseOrReplay();
  });
  el.cancelBtn.addEventListener('click', () => {
    pulse(1);
    cancelAndExit();
  });

  el.swapBtn.addEventListener('click', (event) =>
    openActivityMenu(el.swapBtn, event, timerState.activityId, swapActivity)
  );

  document.addEventListener('visibilitychange', () => {
    syncWakeLock();
    if (document.visibilityState === 'visible') {
      renderActivities(); // it may be another day by now
      refresh();
    }
  });

  window.matchMedia('(orientation: landscape)').addEventListener('change', () => {
    lastLayoutKey = '';
    refresh();
  });

  // Safari works out the sweep's distance once, from the size the screen has at that moment.
  // While the phone turns, that can be a passing size, so start the sweep again at each new one.
  if ('ResizeObserver' in window) new ResizeObserver(() => syncFill()).observe(el.fillMask);
}

// =========================================================
// AUTOMATIC UPDATES
// =========================================================

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const RESUME_CHECK_DELAY_MS = 4000; // an update check racing iOS's own resume can hang the app
let swRegistration = null;
let resumeCheckId = null;
let reloadPending = false;

function isSafeToReload() {
  return (
    getActiveScreen() === 'main' && !isChoosingLength && !isOverlayOpen() && !isUndoOffered() && !isDayOpen() && !isBrowsing()
  );
}

function reloadIfSafe() {
  if (reloadPending && isSafeToReload()) window.location.reload();
}

function checkForUpdate() {
  if (swRegistration && navigator.onLine !== false) {
    swRegistration.update().catch(() => {});
  }
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloadPending) return;
    reloadPending = true;
    reloadIfSafe();
  });

  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((registration) => {
      swRegistration = registration;
      checkForUpdate();
    })
    .catch(() => {});

  document.addEventListener('visibilitychange', () => {
    clearTimeout(resumeCheckId);
    if (document.visibilityState === 'visible') {
      resumeCheckId = window.setTimeout(checkForUpdate, RESUME_CHECK_DELAY_MS);
    }
    reloadIfSafe();
  });
  window.setInterval(() => {
    if (document.visibilityState === 'visible' && isSafeToReload()) checkForUpdate();
  }, UPDATE_CHECK_INTERVAL_MS);
}

renderLength();
startGraph();
startActivities(renderTime);
if (timerState.status === 'paused') {
  recordElapsed(); // paused in a version that only counted at the end
  saveTimerState();
}
syncView();
bindEvents();
syncWakeLock();
startBurnInShift();
registerServiceWorker();
refresh();
