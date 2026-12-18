import {
  STORAGE_KEY,
  PREFS_KEY,
  formatRemaining,
  computeElapsedProgress,
  getRemainingMs,
  createRunningTimer,
  pauseTimerState,
  resumeTimerState,
} from './timer-core.js';

const DEFAULT_DURATION_MS = 25 * 60 * 1000;

let timerState = loadTimerState();
let prefs = loadPrefs();
let wakeLock = null;
let audioCtx = null;
let alarmIntervalId = null;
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
  '<rect x="6" y="4" width="4.4" height="16" rx="1.4" fill="currentColor" />' +
  '<rect x="13.6" y="4" width="4.4" height="16" rx="1.4" fill="currentColor" />';

const ICON_PLAY =
  '<path d="M8 5.2v13.6c0 .9 1 1.4 1.7.9l10.2-6.8c.7-.4.7-1.4 0-1.8L9.7 4.3C9 3.8 8 4.3 8 5.2z" fill="currentColor" />';

// =========================================================
// PERSISTENCE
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
// WEB AUDIO CHIME (Unlocked on user gesture)
// =========================================================

function unlockAudio() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) return;
  if (!audioCtx) {
    audioCtx = new AudioContextClass();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
}

function playChimePulse() {
  if (!audioCtx || audioCtx.state !== 'running') return;
  const now = audioCtx.currentTime;
  const notes = [880, 1108.73, 1318.51];

  notes.forEach((freq, idx) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const start = now + idx * 0.11;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.24, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(start);
    osc.stop(start + 0.48);
  });
}

function startAlarm() {
  stopAlarm();
  playChimePulse();
  alarmIntervalId = window.setInterval(playChimePulse, 1400);
}

function stopAlarm() {
  if (alarmIntervalId !== null) {
    clearInterval(alarmIntervalId);
    alarmIntervalId = null;
  }
}

// =========================================================
// VIEW & TIMER ACTIONS
// =========================================================

function syncView() {
  const isStandby = timerState.status !== 'idle';
  el.setupView.classList.toggle('hidden', isStandby);
  el.standbyView.classList.toggle('hidden', !isStandby);
}

function startTimer(durationMs) {
  unlockAudio();
  stopAlarm();
  timerState = createRunningTimer(durationMs);
  saveTimerState();
  syncView();
  syncWakeLock();
  render(Date.now());
}

function togglePause() {
  unlockAudio();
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
  stopAlarm();
  timerState = {
    status: 'idle',
    durationMs: timerState.durationMs || DEFAULT_DURATION_MS,
    endTimeMs: null,
    remainingMs: timerState.durationMs || DEFAULT_DURATION_MS,
  };
  saveTimerState();
  syncView();
  syncWakeLock();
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
    saveTimerState();
    startAlarm();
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

  document.addEventListener('visibilitychange', syncWakeLock);
  window.matchMedia('(orientation: landscape)').addEventListener('change', () => {
    lastLayoutKey = '';
    render(Date.now());
  });
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

populateSelects();
applyPrefs();
syncView();
bindEvents();
syncWakeLock();
startBurnInShift();
registerServiceWorker();
window.requestAnimationFrame(tick);
