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
const FINISH_FLASH_DURATION_MS = 6000; // 7 flashes x 0.85s

let timerState = loadTimerState();
let prefs = loadPrefs();
let wakeLock = null;
let finishExitTimeoutId = null;
let lastLayoutKey = '';
let lastDigitsText = '';
let lastLabelText = '';
let lastIsRunning = null;

const el = {
  setupView: document.getElementById('setup-view'),
  selectHours: document.getElementById('select-hours'),
  selectMinutes: document.getElementById('select-minutes'),
  selectSeconds: document.getElementById('select-seconds'),
  startBtn: document.getElementById('start-btn'),
  prefNightMode: document.getElementById('pref-night-mode'),
  prefRetroMode: document.getElementById('pref-retro-mode'),
  dailySummary: document.getElementById('daily-summary'),

  standbyView: document.getElementById('standby-view'),
  layerFill: document.getElementById('layer-fill'),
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
  const defaults = { nightMode: false, retroMode: false };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return { ...defaults, ...JSON.parse(raw) };
  } catch {
    // Ignore storage errors
  }
  return defaults;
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

function clearFinishExitTimeout() {
  if (finishExitTimeoutId !== null) {
    clearTimeout(finishExitTimeoutId);
    finishExitTimeoutId = null;
  }
}

function syncView() {
  const isStandby = timerState.status !== 'idle';
  el.setupView.classList.toggle('hidden', isStandby);
  el.standbyView.classList.toggle('hidden', !isStandby);
  if (!isStandby) {
    renderDailySummary();
    reloadIfSafe();
  }
}

function startTimer(durationMs) {
  clearFinishExitTimeout();
  timerState = createRunningTimer(durationMs);
  saveTimerState();
  syncView();
  syncWakeLock();
  render(Date.now());
}

function togglePause() {
  if (timerState.status === 'running') {
    timerState = pauseTimerState(timerState);
  } else if (timerState.status === 'paused') {
    timerState = resumeTimerState(timerState);
  } else if (timerState.status === 'finished') {
    cancelAndExit();
    return;
  }
  saveTimerState();
  syncWakeLock();
  render(Date.now());
}

function cancelAndExit() {
  clearFinishExitTimeout();
  recordElapsedToDaily(Date.now());
  timerState = {
    status: 'idle',
    durationMs: timerState.durationMs || DEFAULT_DURATION_MS,
    endTimeMs: null,
    remainingMs: timerState.durationMs || DEFAULT_DURATION_MS,
    loggedMs: 0,
  };
  saveTimerState();
  syncView();
  syncWakeLock();
}

function scheduleAutoExitAfterFlash() {
  clearFinishExitTimeout();
  finishExitTimeoutId = window.setTimeout(() => {
    if (timerState.status === 'finished') {
      cancelAndExit();
    }
  }, FINISH_FLASH_DURATION_MS);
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
// RENDER LOOP
// =========================================================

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
    scheduleAutoExitAfterFlash();
  }

  const formatted = formatRemaining(remainingMs);
  const elapsed = computeElapsedProgress(remainingMs, timerState.durationMs);

  syncDigitSvgLayout(formatted.text, formatted.hasHours);

  if (formatted.text !== lastDigitsText) {
    lastDigitsText = formatted.text;
    el.digitsTexts.forEach((node) => {
      node.textContent = formatted.text;
    });
    el.srReadout.textContent = formatted.text;
  }

  el.layerFill.style.setProperty('--progress', elapsed.toFixed(5));

  const isRunning = timerState.status === 'running';
  const isPaused = timerState.status === 'paused';
  const isFinished = timerState.status === 'finished';

  el.standbyView.classList.toggle('is-finished', isFinished);

  const label = isFinished ? 'DONE' : isPaused ? 'PAUSED' : 'TIMER';
  if (label !== lastLabelText) {
    lastLabelText = label;
    el.timerLabels.forEach((node) => {
      node.textContent = label;
    });
  }

  if (isRunning !== lastIsRunning) {
    lastIsRunning = isRunning;
    const iconHtml = isRunning ? ICON_PAUSE : ICON_PLAY;
    el.pauseIcons.forEach((svg) => {
      svg.innerHTML = iconHtml;
    });
    el.pauseBtn.setAttribute(
      'aria-label',
      isRunning ? 'Pause timer' : isPaused ? 'Resume timer' : 'Dismiss'
    );
  }
}

function tick() {
  render(Date.now());
  window.requestAnimationFrame(tick);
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
  document.body.classList.toggle('night-mode', Boolean(prefs.nightMode));
  document.body.classList.toggle('retro-mode', Boolean(prefs.retroMode));
  el.prefNightMode.checked = Boolean(prefs.nightMode);
  el.prefRetroMode.checked = Boolean(prefs.retroMode);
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
    }
  });

  el.pauseBtn.addEventListener('click', togglePause);
  el.cancelBtn.addEventListener('click', cancelAndExit);

  el.prefNightMode.addEventListener('change', (e) => {
    prefs.nightMode = e.target.checked;
    if (prefs.nightMode) prefs.retroMode = false;
    savePrefs();
    applyPrefs();
  });

  el.prefRetroMode.addEventListener('change', (e) => {
    prefs.retroMode = e.target.checked;
    if (prefs.retroMode) prefs.nightMode = false;
    savePrefs();
    applyPrefs();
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
    }
  });

  window.matchMedia('(orientation: landscape)').addEventListener('change', () => {
    lastLayoutKey = '';
    render(Date.now());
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

  // Only a change of controller after one already existed is an update;
  // the very first install claiming the page needs no reload.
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

  // A Home Screen app is often resumed rather than relaunched, so also
  // check whenever it comes back to the foreground, and now and then
  // while it stays open on the setup screen.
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
if (timerState.status === 'finished') {
  scheduleAutoExitAfterFlash();
}
window.requestAnimationFrame(tick);
