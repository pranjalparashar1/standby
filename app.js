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
  computeUnloggedElapsedMs,
  getLocalDateKey,
  formatCumulative,
} from './timer-core.js';

const DEFAULT_DURATION_MS = 25 * 60 * 1000;

const LOOKS = ['classic', 'night'];
const MODES = ['timer', 'stopwatch', 'counter'];

let timerState = loadTimerState();
let stopwatchState = loadStopwatchState();
let counterState = loadCounterState();
let prefs = loadPrefs();
let wakeLock = null;
let tickTimeoutId = null;
let fillAnimations = [];
let lastLayoutKey = '';
let lastCounterLayoutKey = '';
let lastDigitsText = '';
let lastLabelText = '';
let lastButtonMode = '';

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
  timerSetupPanel: document.getElementById('timer-setup-panel'),
  stopwatchSetupPanel: document.getElementById('stopwatch-setup-panel'),
  counterSetupPanel: document.getElementById('counter-setup-panel'),
  counterSetupValue: document.getElementById('counter-setup-value'),
  selectHours: document.getElementById('select-hours'),
  selectMinutes: document.getElementById('select-minutes'),
  selectSeconds: document.getElementById('select-seconds'),
  startBtn: document.getElementById('start-btn'),
  lookInputs: Array.from(document.querySelectorAll('input[name="look"]')),
  dailySummary: document.getElementById('daily-summary'),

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

  counterView: document.getElementById('counter-view'),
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
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.durationMs === 'number' && parsed.status) {
        return parsed;
      }
    }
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
    const raw = localStorage.getItem(STOPWATCH_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.status) {
        return parsed;
      }
    }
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
      if (parsed && typeof parsed.count === 'number') {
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
    if (saved) {
      const look = LOOKS.includes(saved.look)
        ? saved.look
        : saved.nightMode
          ? 'night'
          : 'classic';
      const mode = MODES.includes(saved.mode) ? saved.mode : 'timer';
      return { look, mode };
    }
  } catch {
    // Ignore storage errors
  }
  return { look: 'classic', mode: 'timer' };
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage errors
  }
}

function loadDailyTotalMs(nowDate = new Date()) {
  const today = getLocalDateKey(nowDate);
  try {
    const raw = localStorage.getItem(DAILY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.date === today && typeof parsed.totalMs === 'number') {
        return Math.max(0, parsed.totalMs);
      }
    }
  } catch {
    // Ignore storage errors
  }
  return 0;
}

function saveDailyTotalMs(totalMs, nowDate = new Date()) {
  const today = getLocalDateKey(nowDate);
  try {
    localStorage.setItem(
      DAILY_KEY,
      JSON.stringify({ date: today, totalMs: Math.max(0, Math.round(totalMs)) })
    );
  } catch {
    // Ignore storage errors
  }
}

function recordElapsedToDaily(nowMs = Date.now()) {
  const deltaMs = computeUnloggedElapsedMs(timerState, nowMs);
  if (deltaMs > 0) {
    const current = loadDailyTotalMs(new Date(nowMs));
    saveDailyTotalMs(current + deltaMs, new Date(nowMs));
    timerState = {
      ...timerState,
      loggedMs: (timerState.loggedMs ?? 0) + deltaMs,
    };
  }
  renderDailySummary();
}

function renderDailySummary() {
  const totalMs = loadDailyTotalMs();
  el.dailySummary.textContent = `Today · ${formatCumulative(totalMs)}`;
}

// =========================================================
// ACTIVE SCREEN RESOLUTION & WAKE LOCK
// =========================================================

function getActiveScreen() {
  if (timerState.status !== 'idle') return 'timer';
  if (stopwatchState.status !== 'idle') return 'stopwatch';
  if (counterState.active) return 'counter';
  return 'setup';
}

async function requestWakeLock() {
  if (!('wakeLock' in navigator)) return;
  if (document.visibilityState !== 'visible') return;
  try {
    if (!wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
    }
  } catch {
    // Ignore Wake Lock failure
  }
}

async function releaseWakeLock() {
  if (wakeLock) {
    try {
      await wakeLock.release();
    } catch {
      // Ignore release error
    }
    wakeLock = null;
  }
}

function syncWakeLock() {
  const screen = getActiveScreen();
  const shouldKeepAwake =
    (screen === 'timer' && (timerState.status === 'running' || timerState.status === 'finished')) ||
    (screen === 'stopwatch' && stopwatchState.status === 'running') ||
    screen === 'counter';
  if (shouldKeepAwake) {
    requestWakeLock();
  } else {
    releaseWakeLock();
  }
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
  el.setupView.classList.toggle('hidden', screen !== 'setup');
  el.standbyView.classList.toggle('hidden', screen !== 'timer' && screen !== 'stopwatch');
  el.counterView.classList.toggle('hidden', screen !== 'counter');
  el.fillMask.classList.toggle('hidden', screen !== 'timer');

  if (screen === 'setup') {
    renderDailySummary();
    el.counterSetupValue.textContent = String(counterState.count);
    reloadIfSafe();
  } else if (screen === 'counter') {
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

function startStopwatch() {
  enterFullscreen();
  stopwatchState = {
    status: 'running',
    startedAtMs: Date.now(),
    accumulatedMs: 0,
  };
  saveStopwatchState();
  syncView();
  syncWakeLock();
  refresh();
}

function openCounter() {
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
      timerState = pauseTimerState(timerState);
    } else if (timerState.status === 'paused') {
      timerState = resumeTimerState(timerState);
    } else if (timerState.status === 'finished') {
      startTimer(timerState.durationMs || DEFAULT_DURATION_MS);
      return;
    }
    saveTimerState();
  } else if (screen === 'stopwatch') {
    const now = Date.now();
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
  }
  syncWakeLock();
  refresh();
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
  } else if (screen === 'stopwatch') {
    stopwatchState = {
      status: 'idle',
      startedAtMs: null,
      accumulatedMs: 0,
    };
    saveStopwatchState();
  } else if (screen === 'counter') {
    counterState = { ...counterState, active: false };
    saveCounterState();
  }

  stopTicking();
  syncFill();
  syncView();
  syncWakeLock();
}

/** After a timer, the setup screen starts again from 00:00:00. */
function resetPickers() {
  el.selectHours.value = '0';
  el.selectMinutes.value = '0';
  el.selectSeconds.value = '0';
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
    width = len >= 8 ? 780 : 680;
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

function renderCounter() {
  const text = String(counterState.count);
  el.counterDigitsText.textContent = text;
  el.counterSetupValue.textContent = text;

  const isLandscape = window.matchMedia('(orientation: landscape)').matches;
  const len = text.length;
  const key = `${len}-${isLandscape ? 'L' : 'P'}`;
  if (key === lastCounterLayoutKey) return;
  lastCounterLayoutKey = key;

  let width = 376;
  if (len >= 5) width = 580;
  else if (len === 4) width = 470;

  const preserve = isLandscape ? 'xMaxYMax meet' : 'xMidYMid meet';
  const xPos = isLandscape ? String(width - 6) : String(width / 2);
  const anchor = isLandscape ? 'end' : 'middle';

  el.counterDigitsSvg.setAttribute('viewBox', `0 0 ${width} 164`);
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
  } else if (screen === 'stopwatch' && stopwatchState.status === 'running') {
    const elapsedMs = getStopwatchElapsedMs(stopwatchState, now);
    const untilNextSecond = 1000 - (elapsedMs % 1000) || 1000;
    tickTimeoutId = window.setTimeout(tick, untilNextSecond + 4);
  }
}

/** Bring everything on screen in line with the current state. */
function refresh() {
  stopTicking();
  syncFill();
  tick();
}

function render(nowMs) {
  const screen = getActiveScreen();
  if (screen === 'setup') return;
  if (screen === 'counter') {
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

function applyPrefs() {
  const root = document.documentElement;
  LOOKS.forEach((look) => {
    root.classList.toggle(`look-${look}`, prefs.look === look);
  });
  el.lookInputs.forEach((input) => {
    input.checked = input.value === prefs.look;
  });
  const themeColor = getComputedStyle(root).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', themeColor || '#000000');

  // Mode bar & setup panel
  el.modeButtons.forEach((btn) => {
    const active = btn.dataset.mode === prefs.mode;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  el.timerSetupPanel.classList.toggle('hidden', prefs.mode !== 'timer');
  el.stopwatchSetupPanel.classList.toggle('hidden', prefs.mode !== 'stopwatch');
  el.counterSetupPanel.classList.toggle('hidden', prefs.mode !== 'counter');
  el.startBtn.textContent = prefs.mode === 'counter' ? 'Open' : 'Start';
}

function changeLook(look) {
  prefs = { ...prefs, look };
  savePrefs();
  applyPrefs();
}

function changeMode(mode) {
  if (!MODES.includes(mode) || prefs.mode === mode) return;
  prefs = { ...prefs, mode };
  savePrefs();
  applyPrefs();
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
  el.modeButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      changeMode(btn.dataset.mode);
    });
  });

  el.startBtn.addEventListener('click', () => {
    if (prefs.mode === 'timer') {
      const h = Number(el.selectHours.value) || 0;
      const m = Number(el.selectMinutes.value) || 0;
      const s = Number(el.selectSeconds.value) || 0;
      const totalMs = (h * 3600 + m * 60 + s) * 1000;
      if (totalMs > 0) {
        startTimer(totalMs);
      } else {
        nudgePickers();
      }
    } else if (prefs.mode === 'stopwatch') {
      startStopwatch();
    } else if (prefs.mode === 'counter') {
      openCounter();
    }
  });

  el.pauseBtn.addEventListener('click', () => {
    pulse(0);
    togglePauseOrReplay();
  });
  el.cancelBtn.addEventListener('click', () => {
    pulse(1);
    cancelAndExit();
  });

  el.counterIncBtn.addEventListener('click', () => {
    counterState = { ...counterState, count: counterState.count + 1 };
    saveCounterState();
    renderCounter();
  });
  el.counterDecBtn.addEventListener('click', () => {
    counterState = { ...counterState, count: Math.max(0, counterState.count - 1) };
    saveCounterState();
    renderCounter();
  });
  el.counterResetBtn.addEventListener('click', () => {
    counterState = { ...counterState, count: 0 };
    saveCounterState();
    renderCounter();
  });
  el.counterExitBtn.addEventListener('click', () => {
    cancelAndExit();
  });

  el.lookInputs.forEach((input) => {
    input.addEventListener('change', () => {
      if (input.checked) changeLook(input.value);
    });
  });

  el.dailySummary.addEventListener('click', () => {
    const totalMs = loadDailyTotalMs();
    if (totalMs > 0 && window.confirm('Reset today\'s cumulative time?')) {
      saveDailyTotalMs(0);
      renderDailySummary();
    }
  });

  document.addEventListener('visibilitychange', () => {
    syncWakeLock();
    if (document.visibilityState === 'visible') {
      renderDailySummary();
      refresh();
    }
  });

  window.matchMedia('(orientation: landscape)').addEventListener('change', () => {
    lastLayoutKey = '';
    lastCounterLayoutKey = '';
    refresh();
  });
}

// =========================================================
// AUTOMATIC UPDATES
// =========================================================

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
let swRegistration = null;
let reloadPending = false;

function reloadIfSafe() {
  if (reloadPending && getActiveScreen() === 'setup') {
    window.location.reload();
  }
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
    if (document.visibilityState === 'visible') checkForUpdate();
  });
  window.setInterval(() => {
    if (document.visibilityState === 'visible' && getActiveScreen() === 'setup') {
      checkForUpdate();
    }
  }, UPDATE_CHECK_INTERVAL_MS);
}

populateSelects();
applyPrefs();
renderDailySummary();
syncView();
bindEvents();
syncWakeLock();
startBurnInShift();
registerServiceWorker();
refresh();
