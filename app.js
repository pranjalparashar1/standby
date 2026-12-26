import {
  STORAGE_KEY,
  STOPWATCH_KEY,
  COUNTER_KEY,
  PREFS_KEY,
  DAILY_KEY,
  formatRemaining,
  formatElapsed,
  computeElapsedProgress,
  getRemainingMs,
  getStopwatchElapsedMs,
  createRunningTimer,
  pauseTimerState,
  resumeTimerState,
  readTimerState,
  readStopwatchState,
  getLastActiveMs,
  addToDailyTotal,
  computeUnloggedElapsedMs,
  getLocalDateKey,
  formatCumulative,
} from './timer-core.js';
import { createGlass } from './glass.js';
import { createLiquid, askForMotion } from './liquid.js';

const DEFAULT_DURATION_MS = 25 * 60 * 1000;
const DONE_AWAKE_MS = 10 * 60 * 1000; // how long a finished timer or a count keeps the screen on
const CONFIRM_MS = 4000; // how long a first tap on a reset waits for the second
const CHROME_MS = 3000; // how long the icon bar stays after a tap, or stays away after a count
const MODES = ['timer', 'stopwatch', 'counter'];
// How the timer looks. The word above Today goes through these in order.
const LOOKS = ['classic', 'glass', 'liquid'];
const LOOK_NAMES = { classic: 'Classic', glass: 'Glass', liquid: 'Liquid' };

let timerState = loadTimerState();
let stopwatchState = loadStopwatchState();
let counterState = loadCounterState();
let prefs = loadPrefs();
let peeking = false; // a tap has brought the icon bar back over a running stopwatch
let peekTimeoutId = null;
let steppedOut = false; // the icon bar was used with the phone on its side
let counting = false; // the count was tapped a moment ago
let countingTimeoutId = null;
let countAwakeUntilMs = 0;
let countAwakeTimeoutId = null;
let wakeLock = null;
let wakeLockWanted = false;
let wakeLockBusy = false;
let doneAwakeTimeoutId = null;
let tickTimeoutId = null;
let fillAnimations = [];
let glass = null; // made when the Glass look is first shown
let glassTimeoutId = null;
let liquid = null; // made when the Liquid look is first shown
let motion = 'ask'; // may the tilt be read? iPhones forget the answer when the app closes
let lastLayoutKey = '';
let lastDigitsText = '';
let lastLabelText = '';
let lastButtonMode = '';
let scrollSyncRaf = null;
let pagerTarget = null; // page the pager is moving to by itself
let pickersInUse = false;
let armedReset = null;
let armedResetTimeoutId = null;

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

// The fill layer is an exact copy of the base stage, so the digits and
// buttons line up perfectly where the fill passes over them.
document
  .getElementById('fill-inner')
  .appendChild(document.getElementById('base-stage').cloneNode(true))
  .removeAttribute('id');

const el = {
  setupView: document.getElementById('setup-view'),
  modeButtons: Array.from(document.querySelectorAll('.mode-btn')),
  modePager: document.getElementById('mode-pager'),
  timerSetupPanel: document.getElementById('timer-setup-panel'),
  selectHours: document.getElementById('select-hours'),
  selectMinutes: document.getElementById('select-minutes'),
  selectSeconds: document.getElementById('select-seconds'),
  startBtn: document.getElementById('start-btn'),
  lookBtn: document.getElementById('look-btn'),
  dailySummary: document.getElementById('daily-summary'),

  // Stopwatch
  stopwatchStage: document.getElementById('stopwatch-stage'),
  stopwatchDigits: document.getElementById('stopwatch-digits'),
  stopwatchLabel: document.getElementById('stopwatch-label'),
  stopwatchStartBtn: document.getElementById('stopwatch-start-btn'),
  stopwatchPauseBtn: document.getElementById('stopwatch-pause-btn'),
  stopwatchPauseIcon: document.getElementById('stopwatch-pause-icon'),
  stopwatchResetBtn: document.getElementById('stopwatch-reset-btn'),

  // Counter
  counterStage: document.getElementById('counter-stage'),
  counterDigits: document.getElementById('counter-digits'),
  counterLabel: document.getElementById('counter-label'),
  counterTap: document.getElementById('counter-tap'),
  counterDecBtn: document.getElementById('counter-dec-btn'),
  counterResetBtn: document.getElementById('counter-reset-btn'),

  // Full-screen StandBy (Timer)
  standbyView: document.getElementById('standby-view'),
  fillMask: document.getElementById('fill-mask'),
  fillInner: document.getElementById('fill-inner'),
  pauseBtn: document.getElementById('pause-btn'),
  cancelBtn: document.getElementById('cancel-btn'),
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
// PERSISTENCE & DAILY CUMULATIVE TRACKING
// =========================================================

function loadTimerState() {
  try {
    const saved = readTimerState(JSON.parse(localStorage.getItem(STORAGE_KEY)));
    if (saved) return saved;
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

function loadStopwatchState() {
  try {
    const saved = readStopwatchState(JSON.parse(localStorage.getItem(STOPWATCH_KEY)));
    if (saved) return saved;
  } catch {
    // Ignore storage errors
  }
  return {
    status: 'idle',
    startedAtMs: null,
    accumulatedMs: 0,
  };
}

function saveStopwatchState() {
  try {
    localStorage.setItem(STOPWATCH_KEY, JSON.stringify(stopwatchState));
  } catch {
    // Ignore storage errors
  }
}

function loadCounterState() {
  try {
    const raw = localStorage.getItem(COUNTER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Number.isFinite(parsed.count)) {
        return { count: Math.max(0, Math.floor(parsed.count)) };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { count: 0 };
}

function saveCounterState() {
  try {
    localStorage.setItem(COUNTER_KEY, JSON.stringify(counterState));
  } catch {
    // Ignore storage errors
  }
}

function loadPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    return {
      mode: MODES.includes(saved?.mode) ? saved.mode : 'timer',
      look: LOOKS.includes(saved?.look) ? saved.look : 'classic',
      noMotion: saved?.noMotion === true, // the question about motion was answered with no
    };
  } catch {
    // Ignore storage errors
  }
  return { mode: 'timer', look: 'classic' };
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

function loadDaily() {
  try {
    const saved = JSON.parse(localStorage.getItem(DAILY_KEY));
    if (saved && typeof saved.date === 'string' && Number.isFinite(saved.totalMs)) {
      return { date: saved.date, totalMs: Math.max(0, saved.totalMs) };
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function saveDaily(daily) {
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify(daily));
  } catch {
    // Ignore storage errors
  }
}

function loadTodayTotalMs() {
  const daily = loadDaily();
  return daily?.date === getLocalDateKey() ? daily.totalMs : 0;
}

function recordElapsedToDaily(nowMs = Date.now()) {
  const deltaMs = computeUnloggedElapsedMs(timerState, nowMs);
  if (deltaMs > 0) {
    saveDaily(addToDailyTotal(loadDaily(), deltaMs, getLastActiveMs(timerState, nowMs)));
    timerState = {
      ...timerState,
      loggedMs: (timerState.loggedMs ?? 0) + deltaMs,
    };
  }
  renderDailySummary();
}

function renderDailySummary() {
  const totalMs = loadTodayTotalMs();
  el.dailySummary.textContent =
    armedReset === 'daily' ? 'Tap again to reset' : `Today · ${formatCumulative(totalMs)}`;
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
  const countAwakeMs = countAwakeUntilMs - Date.now();
  clearTimeout(countAwakeTimeoutId);
  if (countAwakeMs > 0) countAwakeTimeoutId = window.setTimeout(syncWakeLock, countAwakeMs + 50);
  wakeLockWanted =
    document.visibilityState === 'visible' &&
    (timerNeedsScreen || stopwatchState.status === 'running' || countAwakeMs > 0);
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

const isLandscape = () => window.matchMedia('(orientation: landscape)').matches;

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

function syncView() {
  const screen = getActiveScreen();
  el.setupView.classList.toggle('hidden', screen !== 'main');
  el.standbyView.classList.toggle('hidden', screen !== 'timer');

  if (screen === 'main') {
    renderDailySummary();
    renderStopwatch(Date.now());
    renderCounter();
    syncChrome();
    scrollPagerToMode(prefs.mode, false);
    reloadIfSafe();
  }
}

// The icon bar and Today fade while the stopwatch runs or the count is being tapped, so the
// number is all there is. A running stopwatch brings them back for a moment on a tap and for
// good on Pause; the counter brings them back when the tapping stops. With the phone on its side
// they stay away until Close, and come back only to change page.
function syncChrome() {
  el.setupView.classList.toggle('on-full-page', prefs.mode !== 'timer');
  el.setupView.classList.toggle('is-quiet', isQuiet());
}

function isQuiet() {
  // On its side a page is the full screen while it holds something: a stopwatch that has
  // started, or a count above 0. Resetting it, or using the icon bar, brings the icons back.
  if (isLandscape()) {
    if (steppedOut) return false;
    if (prefs.mode === 'stopwatch') return stopwatchState.status !== 'idle';
    return prefs.mode === 'counter' && counterState.count > 0;
  }
  if (prefs.mode === 'stopwatch') return stopwatchState.status === 'running' && !peeking;
  return prefs.mode === 'counter' && counting;
}

function setCounting(on) {
  if (on) steppedOut = false;
  clearTimeout(countingTimeoutId);
  counting = on;
  if (on) countingTimeoutId = window.setTimeout(() => setCounting(false), CHROME_MS);
  syncChrome();
  reloadIfSafe();
}

function stepOut(on) {
  steppedOut = on;
  syncChrome();
}

function peek(on) {
  clearTimeout(peekTimeoutId);
  peeking = on;
  if (on) peekTimeoutId = window.setTimeout(() => peek(false), CHROME_MS);
  syncChrome();
}

// =========================================================
// TIMER, STOPWATCH & COUNTER ACTIONS
// =========================================================

function startTimer(durationMs) {
  wantMotion();
  enterFullscreen();
  timerState = createRunningTimer(durationMs);
  saveTimerState();
  syncView();
  syncWakeLock();
  refresh();
}

function startStopwatch() {
  stopwatchState = {
    status: 'running',
    startedAtMs: Date.now(),
    accumulatedMs: 0,
  };
  saveStopwatchState();
  syncWakeLock();
  refresh();
}

function toggleStopwatchPause() {
  const now = Date.now();
  if (stopwatchState.status === 'idle') {
    startStopwatch();
    return;
  }
  if (stopwatchState.status === 'running') {
    stopwatchState = {
      status: 'paused',
      startedAtMs: null,
      accumulatedMs: getStopwatchElapsedMs(stopwatchState, now),
    };
  } else if (stopwatchState.status === 'paused') {
    stopwatchState = {
      status: 'running',
      startedAtMs: now,
      accumulatedMs: stopwatchState.accumulatedMs,
    };
  }
  saveStopwatchState();
  syncWakeLock();
  refresh();
}

function resetStopwatch() {
  stopwatchState = {
    status: 'idle',
    startedAtMs: null,
    accumulatedMs: 0,
  };
  saveStopwatchState();
  syncWakeLock();
  refresh();
}

function setCount(count) {
  counterState = { ...counterState, count: Math.max(0, count) };
  saveCounterState();
  countAwakeUntilMs = Date.now() + DONE_AWAKE_MS;
  syncWakeLock();
  renderCounter();
}

function togglePauseOrReplay() {
  wantMotion();
  liquid?.nudge();
  if (timerState.status === 'running') {
    if (getRemainingMs(timerState) <= 0) {
      refresh(); // it ended just as Pause was tapped
      return;
    }
    timerState = pauseTimerState(timerState);
  } else if (timerState.status === 'paused') {
    timerState = resumeTimerState(timerState);
  } else if (timerState.status === 'finished') {
    startTimer(timerState.durationMs || DEFAULT_DURATION_MS);
    return;
  }
  saveTimerState();
  syncWakeLock();
  refresh();
}

function cancelAndExit() {
  exitFullscreen();
  recordElapsedToDaily(Date.now());
  timerState = {
    status: 'idle',
    durationMs: timerState.durationMs || DEFAULT_DURATION_MS,
    endTimeMs: null,
    remainingMs: timerState.durationMs || DEFAULT_DURATION_MS,
    loggedMs: 0,
  };
  saveTimerState();
  resetPickers();
  syncView();
  syncWakeLock();
  refresh();
}

function resetPickers() {
  el.selectHours.value = '0';
  el.selectMinutes.value = '0';
  el.selectSeconds.value = '0';
  pickersInUse = false;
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

// Tells the page how wide its number is, in digits, so it can be as big as the screen allows
function sizeDigits(stage, text) {
  const digits = text.replaceAll(':', '').length;
  stage.style.setProperty('--n', Math.max(1.35, digits + (text.length - digits) / 2));
}

function renderStopwatch(nowMs) {
  const { status } = stopwatchState;
  const { text } = formatElapsed(getStopwatchElapsedMs(stopwatchState, nowMs));
  if (text !== el.stopwatchDigits.textContent) el.stopwatchDigits.textContent = text;
  sizeDigits(el.stopwatchStage, text);
  el.stopwatchLabel.textContent =
    armedReset === 'stopwatch'
      ? 'Tap again to reset'
      : status === 'paused'
        ? 'Paused'
        : 'Stopwatch';

  el.stopwatchStartBtn.classList.toggle('hidden', status !== 'idle');
  el.stopwatchPauseBtn.classList.toggle('hidden', status === 'idle');
  el.stopwatchResetBtn.classList.toggle('hidden', status === 'idle');

  if (status !== el.stopwatchPauseBtn.dataset.status) {
    el.stopwatchPauseBtn.dataset.status = status;
    el.stopwatchPauseIcon.innerHTML = status === 'running' ? ICON_PAUSE : ICON_PLAY;
    el.stopwatchPauseBtn.setAttribute(
      'aria-label',
      status === 'running' ? 'Pause stopwatch' : 'Resume stopwatch'
    );
  }
  syncChrome();
}

function renderCounter() {
  const { count } = counterState;
  const text = String(count);
  if (text !== el.counterDigits.textContent) el.counterDigits.textContent = text;
  sizeDigits(el.counterStage, text);
  // Once counting has begun the number speaks for itself; only the reset question is worded
  el.counterLabel.textContent =
    armedReset === 'counter' ? 'Tap again to reset' : count === 0 ? 'Tap to count' : '';
  syncChrome(); // on its side, a count back at 0 brings the icons back
}

// =========================================================
// FILL SWEEP (Timer only — GPU Web Animations on transform)
// =========================================================

function syncFill() {
  fillAnimations.forEach((animation) => animation.cancel());
  fillAnimations = [];
  clearTimeout(glassTimeoutId);
  el.standbyView.classList.remove('look-glass');
  const isLiquid = prefs.look === 'liquid' && getActiveScreen() === 'timer';
  el.standbyView.classList.toggle('look-liquid', isLiquid);
  if (isLiquid) {
    showLiquid();
    return;
  }
  liquid?.stop();
  if (getActiveScreen() !== 'timer' || typeof el.fillMask.animate !== 'function') return;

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
  if (prefs.look === 'glass') showGlass();
}

// =========================================================
// LOOKS (Timer only)
// =========================================================

function renderLook() {
  const name = LOOK_NAMES[prefs.look];
  el.lookBtn.textContent = name;
  el.lookBtn.setAttribute('aria-label', `Look: ${name}`);
}

function nextLook() {
  prefs = { ...prefs, look: LOOKS[(LOOKS.indexOf(prefs.look) + 1) % LOOKS.length] };
  savePrefs();
  renderLook();
  morphIn(el.lookBtn);
  if (prefs.look === 'liquid') wantMotion(true);
}

const fillProgress = () =>
  computeElapsedProgress(getRemainingMs(timerState), timerState.durationMs);

// How long the edge of the fill takes to move a third of a pixel, which is one dot on an iPhone.
// Drawing more often than that would show nothing new.
function msPerDot() {
  const sideways = isLandscape() && prefs.look !== 'liquid'; // a liquid always rises
  const length = sideways ? el.fillMask.clientWidth : el.fillMask.clientHeight;
  return Math.max(16, timerState.durationMs / (Math.max(1, length) * 3));
}

function showGlass() {
  if (!glass) glass = createGlass([el.pauseBtn, el.cancelBtn], syncFill);
  if (!glass.ready) return; // no WebGL just now: the plain buttons stay
  el.standbyView.classList.add('look-glass');
  drawGlass();
}

function drawGlass() {
  const upright = !isLandscape();
  const progress = fillProgress();
  const { clientWidth, clientHeight } = el.fillMask;
  glass.draw(upright ? clientHeight * (1 - progress) : clientWidth * progress, upright);
  if (timerState.status === 'running') glassTimeoutId = window.setTimeout(drawGlass, msPerDot());
}

function showLiquid() {
  liquid ??= createLiquid(el.fillMask, {
    getFill: fillProgress,
    getWait: () => (timerState.status === 'running' ? msPerDot() : null),
    isCalm: () => reducedMotion.matches,
  });
  liquid.start();
  liquid.sense(motion === 'granted' && !reducedMotion.matches);
}

// An iPhone shows its question about motion only in answer to a tap, and asks again each time the
// app has been closed. So it comes when Liquid is chosen and, after that, with the first Start or
// Pause. Once the answer was no, only choosing Liquid again asks.
async function wantMotion(chosen = false) {
  if (prefs.look !== 'liquid' || motion === 'granted' || reducedMotion.matches) return;
  if (prefs.noMotion && !chosen) return;
  motion = await askForMotion();
  if (motion !== 'ask') {
    prefs = { ...prefs, noMotion: motion === 'denied' };
    savePrefs();
  }
  syncFill();
}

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
  } else if (stopwatchState.status === 'running') {
    const elapsedMs = getStopwatchElapsedMs(stopwatchState, now);
    const untilNextSecond = 1000 - (elapsedMs % 1000) || 1000;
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
  if (screen === 'main') {
    renderStopwatch(nowMs);
    return;
  }

  const remainingMs = getRemainingMs(timerState, nowMs);
  if (timerState.status === 'running' && remainingMs <= 0) {
    timerState = {
      ...timerState,
      status: 'finished',
      remainingMs: 0,
    };
    recordElapsedToDaily(nowMs);
    saveTimerState();
    syncFill();
    syncWakeLock();
  }
  const { status } = timerState;
  const isFinished = status === 'finished';
  const formatted = formatRemaining(remainingMs);
  const label = isFinished ? 'Done' : status === 'paused' ? 'Paused' : 'Timer';
  const buttonMode = isFinished ? 'replay' : status === 'running' ? 'pause' : 'play';

  syncDigitSvgLayout(formatted.text, formatted.hasHours);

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
}

// =========================================================
// MODE BAR & NATIVE SWIPE PAGER SYNC
// =========================================================

function updateModeBarUI(mode) {
  el.modeButtons.forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  syncChrome();
}

function scrollPagerToMode(mode, smooth = true) {
  const index = Math.max(0, MODES.indexOf(mode));
  const targetLeft = index * el.modePager.clientWidth;
  if (Math.abs(el.modePager.scrollLeft - targetLeft) < 2) return;
  pagerTarget = index;
  el.modePager.scrollTo({
    left: targetLeft,
    behavior: smooth && !reducedMotion.matches ? 'smooth' : 'instant',
  });
}

function selectMode(mode, scroll = true) {
  if (!MODES.includes(mode)) return;
  steppedOut = true; // the icon bar was in use, so it stays
  prefs = { ...prefs, mode };
  savePrefs();
  updateModeBarUI(mode);
  if (scroll) scrollPagerToMode(mode, true);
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

function nudgePickers() {
  if (reducedMotion.matches) return;
  const row = el.timerSetupPanel;
  row.classList.remove('is-nudged');
  void row.offsetWidth;
  row.classList.add('is-nudged');
}

// Resets take two taps: the first turns the label into the question, the second does it.
// Anything else tapped, or four seconds, puts the label back.
function setArmedReset(name) {
  clearTimeout(armedResetTimeoutId);
  if (armedReset === name) return;
  armedReset = name;
  if (name) armedResetTimeoutId = window.setTimeout(() => setArmedReset(null), CONFIRM_MS);
  renderDailySummary();
  renderStopwatch(Date.now());
  renderCounter();
}

function confirmReset(name, reset) {
  if (armedReset !== name) {
    setArmedReset(name);
    return;
  }
  setArmedReset(null);
  reset();
}

// =========================================================
// SETUP & BOOT
// =========================================================

function populateSelects() {
  const fill = (selectEl, max, defaultVal) => {
    const frag = document.createDocumentFragment();
    for (let i = 0; i <= max; i++) {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = String(i).padStart(2, '0');
      if (i === defaultVal) opt.selected = true;
      frag.appendChild(opt);
    }
    selectEl.appendChild(frag);
  };

  fill(el.selectHours, 12, 0);
  fill(el.selectMinutes, 59, 25);
  fill(el.selectSeconds, 59, 0);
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
  document.addEventListener(
    'click',
    (event) => {
      const button = event.target.closest?.('button');
      if (armedReset && button?.dataset.reset !== armedReset) setArmedReset(null);
    },
    true
  );

  // Top icon bar clicks scroll the native pager
  el.modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      selectMode(btn.dataset.mode, true);
    });
  });

  // A finger or wheel takes over from any move still under way
  ['touchstart', 'pointerdown', 'wheel'].forEach((type) => {
    el.modePager.addEventListener(type, () => (pagerTarget = null), { passive: true });
  });

  // Native swipe updates active icon and persisted mode
  el.modePager.addEventListener(
    'scroll',
    () => {
      if (scrollSyncRaf !== null) return;
      scrollSyncRaf = window.requestAnimationFrame(() => {
        scrollSyncRaf = null;
        const w = el.modePager.clientWidth;
        if (!w) return;
        if (pagerTarget !== null) {
          // Pages passed on the way to a tapped icon don't light up
          if (Math.abs(el.modePager.scrollLeft - pagerTarget * w) >= 2) return;
          pagerTarget = null;
        }
        const idx = Math.max(0, Math.min(MODES.length - 1, Math.round(el.modePager.scrollLeft / w)));
        const mode = MODES[idx];
        if (mode !== prefs.mode) {
          steppedOut = true;
          prefs = { ...prefs, mode };
          savePrefs();
          updateModeBarUI(mode);
        }
      });
    },
    { passive: true }
  );

  // A duration being chosen would be lost in an update reload, so note when one is
  [el.selectHours, el.selectMinutes, el.selectSeconds].forEach((select) => {
    ['focus', 'change'].forEach((type) => {
      select.addEventListener(type, () => {
        pickersInUse = true;
      });
    });
  });

  // Timer start
  el.startBtn.addEventListener('click', () => {
    const h = Number(el.selectHours.value) || 0;
    const m = Number(el.selectMinutes.value) || 0;
    const s = Number(el.selectSeconds.value) || 0;
    const totalMs = (h * 3600 + m * 60 + s) * 1000;
    if (totalMs > 0) {
      startTimer(totalMs);
    } else {
      nudgePickers();
    }
  });

  // Stopwatch
  el.stopwatchStartBtn.addEventListener('click', () => startStopwatch());
  el.stopwatchPauseBtn.addEventListener('click', () => toggleStopwatchPause());
  el.stopwatchResetBtn.addEventListener('click', () => confirmReset('stopwatch', resetStopwatch));
  el.stopwatchStage.addEventListener('click', (event) => {
    stepOut(false);
    if (event.target.closest('button')) peek(false);
    else if (stopwatchState.status === 'running') peek(!peeking);
  });

  // Counter
  el.counterTap.addEventListener('click', () => {
    setCount(counterState.count + 1);
    setCounting(true);
  });
  el.counterDecBtn.addEventListener('click', () => {
    setCount(counterState.count - 1);
    setCounting(true);
  });
  el.counterResetBtn.addEventListener('click', () => {
    setCounting(false);
    if (counterState.count > 0) confirmReset('counter', () => setCount(0));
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

  el.lookBtn.addEventListener('click', nextLook);

  // Daily cumulative summary
  el.dailySummary.addEventListener('click', () => {
    if (loadTodayTotalMs() === 0) return;
    confirmReset('daily', () => {
      saveDaily({ date: getLocalDateKey(), totalMs: 0 });
      renderDailySummary();
    });
  });

  document.addEventListener('visibilitychange', () => {
    syncWakeLock();
    if (document.visibilityState === 'visible') {
      renderDailySummary();
      refresh();
    }
  });

  window.addEventListener('resize', () => {
    if (getActiveScreen() === 'main') {
      scrollPagerToMode(prefs.mode, false);
    }
  });

  window.matchMedia('(orientation: landscape)').addEventListener('change', () => {
    lastLayoutKey = '';
    stepOut(false);
    if (getActiveScreen() === 'main') {
      scrollPagerToMode(prefs.mode, false);
    }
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

// A paused stopwatch and the count are saved, so a reload brings them back as they were
function isSafeToReload() {
  return getActiveScreen() === 'main' && stopwatchState.status !== 'running' && !counting && !pickersInUse;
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

populateSelects();
updateModeBarUI(prefs.mode);
renderLook();
renderDailySummary();
syncView();
bindEvents();
syncWakeLock();
startBurnInShift();
wantMotion(); // answers without a tap where the phone doesn't ask, or remembers
registerServiceWorker();
refresh();
