import {
  STORAGE_KEY,
  PREFS_KEY,
  DAILY_KEY,
  formatRemaining,
  computeElapsedProgress,
  getRemainingMs,
  createRunningTimer,
  pauseTimerState,
  resumeTimerState,
  computeUnloggedElapsedMs,
  getLocalDateKey,
  formatCumulative,
} from './timer-core.js';

const DEFAULT_DURATION_MS = 25 * 60 * 1000;
const STEPPED_FILL_THRESHOLD_MS = 2 * 60 * 1000;

const LOOKS = ['classic', 'night'];

let timerState = loadTimerState();
let prefs = loadPrefs();
let wakeLock = null;
let tickTimeoutId = null;
let fillAnimations = [];
let lastLayoutKey = '';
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

function loadPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || 'null');
    if (saved && LOOKS.includes(saved.look)) return { look: saved.look };
    // Older versions stored two separate switches
    if (saved && saved.nightMode) return { look: 'night' };
  } catch {
    // Ignore storage errors
  }
  return { look: 'classic' };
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
// SCREEN WAKE LOCK
// =========================================================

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
  if (timerState.status === 'running' || timerState.status === 'finished') {
    requestWakeLock();
  } else {
    releaseWakeLock();
  }
}

// =========================================================
// VIEW & TIMER ACTIONS
// =========================================================

function syncView() {
  const isStandby = timerState.status !== 'idle';
  el.setupView.classList.toggle('hidden', isStandby);
  el.standbyView.classList.toggle('hidden', !isStandby);
  if (!isStandby) {
    renderDailySummary();
    reloadIfSafe();
  }
}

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

function startTimer(durationMs) {
  enterFullscreen();
  timerState = createRunningTimer(durationMs);
  saveTimerState();
  syncView();
  syncWakeLock();
  refresh();
}

function togglePauseOrReplay() {
  if (timerState.status === 'running') {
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
  stopTicking();
  syncFill();
  resetPickers();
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
// SVG DIGIT VIEWBOX SYNC (Both layers stay 100% locked 1:1)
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

// =========================================================
// FILL SWEEP
// Two transform animations (mask in, content out) run on the GPU for the
// whole duration, so nothing is repainted frame by frame. They are rebuilt
// from the stored timestamps whenever the state, orientation or visibility
// changes, so they can never drift from the clock.
// =========================================================

function useSteppedFill() {
  return timerState.durationMs >= STEPPED_FILL_THRESHOLD_MS;
}

function applyStaticFill(remainingMs) {
  const progress = computeElapsedProgress(remainingMs, timerState.durationMs);
  const remainingPct = (1 - progress) * 100;
  const isLandscape = window.matchMedia('(orientation: landscape)').matches;
  if (isLandscape) {
    el.fillMask.style.transform = `translate3d(${-remainingPct}%, 0, 0)`;
    el.fillInner.style.transform = `translate3d(${remainingPct}%, 0, 0)`;
  } else {
    el.fillMask.style.transform = `translate3d(0, ${remainingPct}%, 0)`;
    el.fillInner.style.transform = `translate3d(0, ${-remainingPct}%, 0)`;
  }
}

function syncFill() {
  fillAnimations.forEach((animation) => animation.cancel());
  fillAnimations = [];
  if (timerState.status === 'idle') {
    el.fillMask.style.transform = '';
    el.fillInner.style.transform = '';
    return;
  }

  // Timers 2 minutes or longer step once per second with the digit tick so no
  // continuous 60fps animation keeps the GPU compositor awake between seconds.
  if (useSteppedFill() || typeof el.fillMask.animate !== 'function') {
    applyStaticFill(getRemainingMs(timerState, Date.now()));
    return;
  }

  el.fillMask.style.transform = '';
  el.fillInner.style.transform = '';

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
  render(Date.now());
  if (timerState.status !== 'running') return;
  const remainingMs = getRemainingMs(timerState, Date.now());
  const untilNextSecond = remainingMs % 1000 || 1000;
  tickTimeoutId = window.setTimeout(tick, untilNextSecond + 4);
}

/** Bring everything on screen in line with the current state. */
function refresh() {
  stopTicking();
  syncFill();
  tick();
}

function render(nowMs) {
  if (timerState.status === 'idle') return;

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

  if (useSteppedFill()) {
    applyStaticFill(remainingMs);
  }

  const formatted = formatRemaining(remainingMs);

  syncDigitSvgLayout(formatted.text, formatted.hasHours);

  if (formatted.text !== lastDigitsText) {
    lastDigitsText = formatted.text;
    el.digitsTexts.forEach((node) => {
      node.textContent = formatted.text;
    });
    el.srReadout.textContent = formatted.text;
  }

  const isRunning = timerState.status === 'running';
  const isPaused = timerState.status === 'paused';
  const isFinished = timerState.status === 'finished';

  el.standbyView.classList.toggle('is-finished', isFinished);

  const label = isFinished ? 'Done' : isPaused ? 'Paused' : 'Timer';
  if (label !== lastLabelText) {
    const isChange = lastLabelText !== '';
    lastLabelText = label;
    el.timerLabels.forEach((node) => {
      node.textContent = label;
      if (isChange) swapIn(node, 'text');
    });
  }

  const buttonMode = isRunning ? 'pause' : isFinished ? 'replay' : 'play';
  if (buttonMode !== lastButtonMode) {
    const isChange = lastButtonMode !== '';
    lastButtonMode = buttonMode;
    const iconHtml =
      buttonMode === 'pause'
        ? ICON_PAUSE
        : buttonMode === 'replay'
        ? ICON_REPLAY
        : ICON_PLAY;
    el.pauseIcons.forEach((svg) => {
      svg.innerHTML = iconHtml;
      if (isChange) swapIn(svg, 'icon');
    });
    el.pauseBtn.setAttribute(
      'aria-label',
      buttonMode === 'pause'
        ? 'Pause timer'
        : buttonMode === 'replay'
        ? 'Restart timer'
        : 'Resume timer'
    );
  }
}

// =========================================================
// SMALL TRANSITIONS
// Short, one-off animations on opacity, transform and a little blur, so
// they stay on the GPU. All are skipped when Reduce Motion is on.
// =========================================================

function canAnimate(node) {
  return !reducedMotion.matches && typeof node.animate === 'function';
}

/** Bring new content in softly: a crossfade with a brief blur. */
function swapIn(node, kind) {
  if (!canAnimate(node)) return;
  const keyframes =
    kind === 'icon'
      ? [
          { opacity: 0, transform: 'scale(0.6)', filter: 'blur(4px)' },
          { opacity: 1, transform: 'scale(1)', filter: 'blur(0)' },
        ]
      : [
          { opacity: 0, transform: 'translateY(6px)', filter: 'blur(3px)' },
          { opacity: 1, transform: 'translateY(0)', filter: 'blur(0)' },
        ];
  node.animate(keyframes, { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
}

/** A brief press on the drawn button behind a tap target. */
function pulse(index) {
  document.querySelectorAll('.timer-controls').forEach((controls) => {
    const circle = controls.querySelectorAll('.circle-visual')[index];
    if (!circle || !canAnimate(circle)) return;
    circle.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(0.92)' }, { transform: 'scale(1)' }],
      { duration: 240, easing: 'cubic-bezier(0.3, 0.7, 0.4, 1)' }
    );
  });
}

/** Shake the pickers when Start is pressed with nothing set. */
function nudgePickers() {
  const row = el.selectHours.closest('.picker-row');
  row.classList.remove('is-nudged');
  void row.offsetWidth; // restart the animation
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

// The look class sits on <html>, so the page background, the strips
// Safari draws above and below it, and the status bar all match.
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
}

/** Apply the look directly so CSS transitions slide and morph in one continuous motion. */
function changeLook(look) {
  prefs = { look };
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

  el.pauseBtn.addEventListener('click', () => {
    pulse(0);
    togglePauseOrReplay();
  });
  el.cancelBtn.addEventListener('click', () => {
    pulse(1);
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
    refresh();
  });
}

// =========================================================
// AUTOMATIC UPDATES
// Each deploy ships a changed sw.js. The browser installs it, it takes
// control, and the page reloads into the new version. The reload waits
// until no timer is on screen, so a running timer is never interrupted.
// =========================================================

const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
let swRegistration = null;
let reloadPending = false;

function reloadIfSafe() {
  if (reloadPending && timerState.status === 'idle') {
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
    if (document.visibilityState === 'visible' && timerState.status === 'idle') {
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
