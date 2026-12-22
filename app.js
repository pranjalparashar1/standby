import {
  STORAGE_KEY,
  STOPWATCH_KEY,
  COUNTER_KEY,
  PREFS_KEY,
  DAILY_KEY,
  formatRemaining,
  formatElapsed,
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

const DEFAULT_DURATION_MS = 25 * 60 * 1000;
const DONE_AWAKE_MS = 10 * 60 * 1000; // how long a finished timer keeps the screen on
const CONFIRM_MS = 4000; // how long a first tap on a reset waits for the second
const MODES = ['timer', 'stopwatch', 'counter'];

let timerState = loadTimerState();
let stopwatchState = loadStopwatchState();
let counterState = loadCounterState();
let prefs = loadPrefs();
let stopwatchExpanded = false;
let wakeLock = null;
let wakeLockWanted = false;
let wakeLockBusy = false;
let doneAwakeTimeoutId = null;
let tickTimeoutId = null;
let fillAnimations = [];
let lastLayoutKey = '';
let lastCounterLayoutKey = '';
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
  dailySummary: document.getElementById('daily-summary'),

  // Inline Stopwatch
  stopwatchReadoutBtn: document.getElementById('stopwatch-readout-btn'),
  stopwatchInlineDigits: document.getElementById('stopwatch-inline-digits'),
  stopwatchInlineLabel: document.getElementById('stopwatch-inline-label'),
  stopwatchStartBtn: document.getElementById('stopwatch-start-btn'),
  stopwatchActiveControls: document.getElementById('stopwatch-active-controls'),
  stopwatchPauseBtn: document.getElementById('stopwatch-pause-btn'),
  stopwatchPauseIcon: document.getElementById('stopwatch-pause-icon'),
  stopwatchResetBtn: document.getElementById('stopwatch-reset-btn'),

  // Inline Counter
  counterReadoutBtn: document.getElementById('counter-readout-btn'),
  counterInlineValue: document.getElementById('counter-inline-value'),
  counterInlineLabel: document.getElementById('counter-inline-label'),
  counterInlineInc: document.getElementById('counter-inline-inc'),
  counterInlineDec: document.getElementById('counter-inline-dec'),
  counterInlineReset: document.getElementById('counter-inline-reset'),

  // Full-screen StandBy (Timer + Expanded Stopwatch)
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

  // Full-screen Counter
  counterView: document.getElementById('counter-view'),
  counterLabel: document.getElementById('counter-label'),
  counterDigitsSvg: document.getElementById('counter-digits-svg'),
  counterDigitsText: document.getElementById('counter-digits-text'),
  counterIncBtn: document.getElementById('counter-inc-btn'),
  counterDecBtn: document.getElementById('counter-dec-btn'),
  counterResetBtn: document.getElementById('counter-reset-btn'),
  counterExitBtn: document.getElementById('counter-exit-btn'),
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
        return { active: Boolean(parsed.active), count: Math.max(0, Math.floor(parsed.count)) };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { active: false, count: 0 };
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
    if (saved && MODES.includes(saved.mode)) {
      return { mode: saved.mode };
    }
  } catch {
    // Ignore storage errors
  }
  return { mode: 'timer' };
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
  if (stopwatchExpanded) return 'stopwatch-full';
  if (counterState.active) return 'counter-full';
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
  wakeLockWanted =
    document.visibilityState === 'visible' &&
    (timerNeedsScreen || stopwatchState.status === 'running' || screen === 'counter-full');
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

function syncView() {
  const screen = getActiveScreen();
  el.setupView.classList.toggle('hidden', screen !== 'main');
  el.standbyView.classList.toggle('hidden', screen !== 'timer' && screen !== 'stopwatch-full');
  el.counterView.classList.toggle('hidden', screen !== 'counter-full');
  el.fillMask.classList.toggle('hidden', screen !== 'timer');

  if (screen === 'main') {
    renderDailySummary();
    renderInlineStopwatch(Date.now());
    renderCounter();
    scrollPagerToMode(prefs.mode, false);
    reloadIfSafe();
  } else if (screen === 'counter-full') {
    renderCounter();
  }
}

// =========================================================
// TIMER, STOPWATCH & COUNTER ACTIONS
// =========================================================

function startTimer(durationMs) {
  enterFullscreen();
  timerState = createRunningTimer(durationMs);
  saveTimerState();
  syncView();
  syncWakeLock();
  refresh();
}

function startStopwatchInline() {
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
    startStopwatchInline();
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

function expandStopwatch() {
  enterFullscreen();
  stopwatchExpanded = true;
  syncView();
  syncWakeLock();
  refresh();
}

function expandCounter() {
  enterFullscreen();
  counterState = { ...counterState, active: true };
  saveCounterState();
  syncView();
  syncWakeLock();
}

function togglePauseOrReplay() {
  const screen = getActiveScreen();
  if (screen === 'timer') {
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
  } else if (screen === 'stopwatch-full') {
    toggleStopwatchPause();
  }
}

function cancelAndExit() {
  const screen = getActiveScreen();
  exitFullscreen();

  if (screen === 'timer') {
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
  } else if (screen === 'stopwatch-full') {
    // Collapse back to inline stopwatch while preserving its running/paused state
    stopwatchExpanded = false;
  } else if (screen === 'counter-full') {
    counterState = { ...counterState, active: false };
    saveCounterState();
  }

  syncFill();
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

function renderInlineStopwatch(nowMs) {
  const elapsedMs = getStopwatchElapsedMs(stopwatchState, nowMs);
  const formatted = formatElapsed(elapsedMs);
  el.stopwatchInlineDigits.textContent = formatted.text;
  el.stopwatchInlineLabel.textContent =
    armedReset === 'stopwatch'
      ? 'Tap again to reset'
      : stopwatchState.status === 'paused'
        ? 'Paused'
        : 'Stopwatch';

  const isIdle = stopwatchState.status === 'idle';
  el.stopwatchStartBtn.classList.toggle('hidden', !isIdle);
  el.stopwatchActiveControls.classList.toggle('hidden', isIdle);

  const isRunning = stopwatchState.status === 'running';
  el.stopwatchPauseIcon.innerHTML = isRunning ? ICON_PAUSE : ICON_PLAY;
  el.stopwatchPauseBtn.setAttribute(
    'aria-label',
    isRunning ? 'Pause stopwatch' : 'Resume stopwatch'
  );
}

function renderCounter() {
  const text = String(counterState.count);
  el.counterInlineValue.textContent = text;
  el.counterDigitsText.textContent = text;
  el.counterInlineLabel.textContent = armedReset === 'counter' ? 'Tap again to reset' : 'Counter';
  el.counterLabel.textContent = armedReset === 'counter' ? 'Reset?' : 'Counter';

  const isLandscape = window.matchMedia('(orientation: landscape)').matches;
  const len = text.length;
  el.counterInlineValue.style.setProperty('--digits', len);
  const key = `${len}-${isLandscape ? 'L' : 'P'}`;
  if (key === lastCounterLayoutKey) return;
  lastCounterLayoutKey = key;

  // Cut close around the digits, so CSS can grow them until they meet an edge
  const width = 8 + len * 106;
  const preserve = isLandscape ? 'xMaxYMax meet' : 'xMidYMid meet';
  const xPos = isLandscape ? String(width - 4) : String(width / 2);
  const anchor = isLandscape ? 'end' : 'middle';

  el.counterDigitsSvg.setAttribute('viewBox', `0 0 ${width} 132`);
  el.counterDigitsSvg.setAttribute('preserveAspectRatio', preserve);
  el.counterDigitsText.setAttribute('x', xPos);
  el.counterDigitsText.setAttribute('text-anchor', anchor);
}

// =========================================================
// FILL SWEEP (Timer only — GPU Web Animations on transform)
// =========================================================

function syncFill() {
  fillAnimations.forEach((animation) => animation.cancel());
  fillAnimations = [];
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
    renderInlineStopwatch(nowMs);
    return;
  }
  if (screen === 'counter-full') {
    renderCounter();
    return;
  }

  let formatted;
  let label;
  let buttonMode;
  let isFinished = false;

  if (screen === 'timer') {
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
    formatted = formatRemaining(remainingMs);
    label =
      timerState.status === 'finished'
        ? 'Done'
        : timerState.status === 'paused'
          ? 'Paused'
          : 'Timer';
    buttonMode =
      timerState.status === 'finished'
        ? 'replay'
        : timerState.status === 'running'
          ? 'pause'
          : 'play';
    isFinished = timerState.status === 'finished';
  } else {
    const elapsedMs = getStopwatchElapsedMs(stopwatchState, nowMs);
    formatted = formatElapsed(elapsedMs);
    label = stopwatchState.status === 'paused' ? 'Paused' : 'Stopwatch';
    buttonMode = stopwatchState.status === 'running' ? 'pause' : 'play';
    renderInlineStopwatch(nowMs);
  }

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
  prefs = { mode };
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
  renderInlineStopwatch(Date.now());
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
          prefs = { mode };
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

  // Inline Stopwatch controls + tap readout to expand full screen
  el.stopwatchStartBtn.addEventListener('click', () => startStopwatchInline());
  el.stopwatchPauseBtn.addEventListener('click', () => toggleStopwatchPause());
  el.stopwatchResetBtn.addEventListener('click', () => confirmReset('stopwatch', resetStopwatch));
  el.stopwatchReadoutBtn.addEventListener('click', () => expandStopwatch());

  // Inline Counter controls + tap readout to expand full screen
  const incCounter = () => {
    counterState = { ...counterState, count: counterState.count + 1 };
    saveCounterState();
    renderCounter();
  };
  const decCounter = () => {
    counterState = { ...counterState, count: Math.max(0, counterState.count - 1) };
    saveCounterState();
    renderCounter();
  };
  const resetCounter = () => {
    if (counterState.count === 0) return;
    confirmReset('counter', () => {
      counterState = { ...counterState, count: 0 };
      saveCounterState();
      renderCounter();
    });
  };

  el.counterInlineInc.addEventListener('click', incCounter);
  el.counterInlineDec.addEventListener('click', decCounter);
  el.counterInlineReset.addEventListener('click', resetCounter);
  el.counterReadoutBtn.addEventListener('click', () => expandCounter());

  // Full-screen Counter controls
  el.counterIncBtn.addEventListener('click', incCounter);
  el.counterDecBtn.addEventListener('click', decCounter);
  el.counterResetBtn.addEventListener('click', resetCounter);
  el.counterExitBtn.addEventListener('click', () => cancelAndExit());

  // Full-screen StandBy (Timer + Expanded Stopwatch) controls
  el.pauseBtn.addEventListener('click', () => {
    pulse(0);
    togglePauseOrReplay();
  });
  el.cancelBtn.addEventListener('click', () => {
    pulse(1);
    cancelAndExit();
  });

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
    lastCounterLayoutKey = '';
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
  return getActiveScreen() === 'main' && stopwatchState.status !== 'running' && !pickersInUse;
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
renderDailySummary();
syncView();
bindEvents();
syncWakeLock();
startBurnInShift();
registerServiceWorker();
refresh();
