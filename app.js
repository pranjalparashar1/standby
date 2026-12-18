import {
  STORAGE_KEY,
  PREFS_KEY,
  formatRemaining,
  computeProgress,
  getRemainingMs,
  createRunningTimer,
  pauseTimerState,
  resumeTimerState,
  formatClock,
  getAnalogAngles,
} from './timer-core.js';

// =========================================================
// STATE & PREFERENCES
// =========================================================

const DEFAULT_DURATION_MS = 25 * 60 * 1000;

let timerState = loadTimerState();
let prefs = loadPrefs();
let wakeLock = null;
let audioCtx = null;
let alarmIntervalId = null;
let hudTimeoutId = null;
let rafId = null;

// =========================================================
// DOM REFERENCES
// =========================================================

const el = {
  enterStandbyBtn: document.getElementById('enter-standby-btn'),
  portraitActiveCard: document.getElementById('portrait-active-card'),
  portraitActiveLabel: document.getElementById('portrait-active-label'),
  portraitActiveTime: document.getElementById('portrait-active-time'),
  portraitPauseBtn: document.getElementById('portrait-pause-btn'),
  portraitCancelBtn: document.getElementById('portrait-cancel-btn'),
  portraitPresets: document.getElementById('portrait-presets'),
  selectHours: document.getElementById('select-hours'),
  selectMinutes: document.getElementById('select-minutes'),
  selectSeconds: document.getElementById('select-seconds'),
  startCustomBtn: document.getElementById('start-custom-btn'),
  prefClockStyle: document.getElementById('pref-clock-style'),
  prefNightMode: document.getElementById('pref-night-mode'),
  pref24h: document.getElementById('pref-24h'),

  standbyView: document.getElementById('standby-view'),
  standbyHud: document.getElementById('standby-hud'),
  hudPresets: document.getElementById('hud-presets'),
  hudCustomSelect: document.getElementById('hud-custom-select'),
  hudNightBtn: document.getElementById('hud-night-btn'),
  hudExitBtn: document.getElementById('hud-exit-btn'),
  standbyPager: document.getElementById('standby-pager'),
  pagerDots: document.getElementById('pager-dots'),

  paneTimer: document.getElementById('pane-timer'),
  timerBarFill: document.getElementById('timer-bar-fill'),
  standbyPauseBtn: document.getElementById('standby-pause-btn'),
  standbyPauseIcon: document.getElementById('standby-pause-icon'),
  standbyCancelBtn: document.getElementById('standby-cancel-btn'),
  standbyTimerLabel: document.getElementById('standby-timer-label'),
  standbyTimerDigits: document.getElementById('standby-timer-digits'),

  clockDigital: document.getElementById('clock-digital'),
  clockDateLabel: document.getElementById('clock-date-label'),
  clockDigitalDigits: document.getElementById('clock-digital-digits'),
  clockAnalog: document.getElementById('clock-analog'),
  analogTicks: document.getElementById('analog-ticks'),
  handHour: document.getElementById('hand-hour'),
  handMinute: document.getElementById('hand-minute'),
  handSecond: document.getElementById('hand-second'),
  clockAnalogDate: document.getElementById('clock-analog-date'),
};

const ICON_PAUSE =
  '<rect x="6" y="4" width="4" height="16" rx="1.5" fill="currentColor" />' +
  '<rect x="14" y="4" width="4" height="16" rx="1.5" fill="currentColor" />';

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
    // Ignore storage errors (private browsing)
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
  const defaults = {
    clockStyle: 'digital',
    nightMode: false,
    use24h: false,
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) {
      return { ...defaults, ...JSON.parse(raw) };
    }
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
// SCREEN WAKE LOCK (Keeps iPhone awake without charging)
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
    // Wake Lock can fail on low battery mode or before user gesture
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

function shouldKeepAwake() {
  const isLandscape = window.matchMedia('(orientation: landscape)').matches;
  const isForced = document.body.classList.contains('force-standby');
  return isLandscape || isForced || timerState.status === 'running';
}

function syncWakeLock() {
  if (shouldKeepAwake()) {
    requestWakeLock();
  } else {
    releaseWakeLock();
  }
}

// =========================================================
// WEB AUDIO CHIME (Unlocked on user gesture for iOS Safari)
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
  const notes = [880, 1108.73, 1318.51]; // Clean A-major harmonic chime

  notes.forEach((freq, idx) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const start = now + idx * 0.11;

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, start);

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.22, start + 0.02);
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
// TIMER ACTIONS
// =========================================================

function startTimer(durationMs) {
  unlockAudio();
  stopAlarm();
  timerState = createRunningTimer(durationMs);
  saveTimerState();
  syncWakeLock();
  renderAll();
  scheduleHudHide();
  scrollToPane(0);
}

function togglePauseOrStart() {
  unlockAudio();
  if (timerState.status === 'running') {
    timerState = pauseTimerState(timerState);
    showHud(true);
  } else if (timerState.status === 'paused') {
    timerState = resumeTimerState(timerState);
    scheduleHudHide();
  } else if (timerState.status === 'finished') {
    cancelTimer();
    return;
  } else {
    startTimer(timerState.durationMs || DEFAULT_DURATION_MS);
    return;
  }
  saveTimerState();
  syncWakeLock();
  renderAll();
}

function cancelTimer() {
  stopAlarm();
  timerState = {
    status: 'idle',
    durationMs: timerState.durationMs || DEFAULT_DURATION_MS,
    endTimeMs: null,
    remainingMs: timerState.durationMs || DEFAULT_DURATION_MS,
  };
  saveTimerState();
  syncWakeLock();
  showHud(true);
  renderAll();
}

// =========================================================
// HUD VISIBILITY (Auto-hide during active timer)
// =========================================================

function showHud(persist = false) {
  el.standbyHud.classList.remove('hud-hidden');
  el.pagerDots.classList.remove('dots-hidden');
  if (hudTimeoutId) {
    clearTimeout(hudTimeoutId);
    hudTimeoutId = null;
  }
  if (!persist && timerState.status === 'running') {
    hudTimeoutId = window.setTimeout(() => {
      el.standbyHud.classList.add('hud-hidden');
      el.pagerDots.classList.add('dots-hidden');
    }, 3500);
  }
}

function scheduleHudHide() {
  showHud(false);
}

// =========================================================
// RENDERING LOOP
// =========================================================

function renderTimer(nowMs) {
  const remainingMs = getRemainingMs(timerState, nowMs);

  // Detect transition from running -> finished
  if (timerState.status === 'running' && remainingMs <= 0) {
    timerState = {
      ...timerState,
      status: 'finished',
      remainingMs: 0,
    };
    saveTimerState();
    startAlarm();
    showHud(true);
  }

  const formatted = formatRemaining(remainingMs);
  const progress =
    timerState.status === 'idle'
      ? 1
      : computeProgress(remainingMs, timerState.durationMs);

  // StandBy timer digits & bar
  el.standbyTimerDigits.textContent = formatted.text;
  el.standbyTimerDigits.classList.toggle('is-hours', formatted.hasHours);
  el.timerBarFill.style.transform = `scaleY(${progress.toFixed(4)})`;

  // Label & button states
  const isFinished = timerState.status === 'finished';
  const isRunning = timerState.status === 'running';
  const isPaused = timerState.status === 'paused';

  el.paneTimer.classList.toggle('is-finished', isFinished);

  if (isFinished) {
    el.standbyTimerLabel.textContent = 'Done';
    el.standbyTimerLabel.classList.add('is-accent');
  } else if (isPaused) {
    el.standbyTimerLabel.textContent = 'Paused';
    el.standbyTimerLabel.classList.add('is-accent');
  } else {
    el.standbyTimerLabel.textContent = 'Timer';
    el.standbyTimerLabel.classList.remove('is-accent');
  }

  const showPauseIcon = isRunning;
  el.standbyPauseIcon.innerHTML = showPauseIcon ? ICON_PAUSE : ICON_PLAY;
  el.standbyPauseBtn.classList.toggle('is-accent', isPaused);
  el.standbyPauseBtn.setAttribute(
    'aria-label',
    isRunning ? 'Pause timer' : isPaused ? 'Resume timer' : 'Start timer'
  );

  // Portrait active card sync
  const showActiveCard = timerState.status !== 'idle';
  el.portraitActiveCard.classList.toggle('hidden', !showActiveCard);
  if (showActiveCard) {
    el.portraitActiveTime.textContent = formatted.text;
    el.portraitActiveLabel.textContent = isFinished
      ? 'Timer Done'
      : isPaused
      ? 'Paused'
      : 'Timer Running';
    el.portraitPauseBtn.querySelector('.icon-svg').innerHTML = showPauseIcon
      ? ICON_PAUSE
      : ICON_PLAY;
  }
}

function renderClock(nowDate) {
  const info = formatClock(nowDate, prefs.use24h);
  el.clockDigitalDigits.textContent = info.timeText;
  el.clockDateLabel.textContent = info.dateText;
  el.clockAnalogDate.textContent = `${info.dateText.split(' ')[0]} ${nowDate.getDate()}`;

  if (prefs.clockStyle === 'analog') {
    const { hourDeg, minuteDeg, secondDeg } = getAnalogAngles(nowDate);
    el.handHour.style.transform = `rotate(${hourDeg.toFixed(2)}deg)`;
    el.handMinute.style.transform = `rotate(${minuteDeg.toFixed(2)}deg)`;
    el.handSecond.style.transform = `rotate(${secondDeg.toFixed(2)}deg)`;
  }
}

function applyPrefs() {
  document.body.classList.toggle('night-mode', prefs.nightMode);
  el.prefClockStyle.value = prefs.clockStyle;
  el.prefNightMode.checked = prefs.nightMode;
  el.pref24h.checked = prefs.use24h;
  el.hudNightBtn.setAttribute('aria-pressed', String(prefs.nightMode));

  const isAnalog = prefs.clockStyle === 'analog';
  el.clockDigital.classList.toggle('hidden', isAnalog);
  el.clockAnalog.classList.toggle('hidden', !isAnalog);
}

function renderAll() {
  const now = Date.now();
  renderTimer(now);
  renderClock(new Date(now));
}

function tick() {
  renderAll();
  rafId = window.requestAnimationFrame(tick);
}

// =========================================================
// ANALOG CLOCK TICKS & NATIVE PICKER POPULATION
// =========================================================

function buildAnalogTicks() {
  const ns = 'http://www.w3.org/2000/svg';
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 60; i++) {
    const isMajor = i % 5 === 0;
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', '100');
    line.setAttribute('y1', isMajor ? '10' : '12');
    line.setAttribute('x2', '100');
    line.setAttribute('y2', isMajor ? '24' : '18');
    line.setAttribute('class', isMajor ? 'tick-major' : 'tick-minor');
    line.setAttribute('transform', `rotate(${i * 6} 100 100)`);
    frag.appendChild(line);
  }
  el.analogTicks.appendChild(frag);
}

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

  // HUD quick custom minutes dropdown (1m to 120m)
  const customOptions = [1, 2, 3, 5, 10, 15, 20, 25, 30, 40, 45, 50, 60, 90, 120];
  customOptions.forEach((m) => {
    const opt = document.createElement('option');
    opt.value = String(m);
    opt.textContent = m >= 60 ? `${m / 60}h` : `${m}m`;
    el.hudCustomSelect.appendChild(opt);
  });
}

function scrollToPane(index) {
  const width = el.standbyPager.clientWidth;
  if (width > 0) {
    el.standbyPager.scrollTo({ left: index * width, behavior: 'smooth' });
  }
}

// =========================================================
// OLED BURN-IN PROTECTION (Micro pixel shift every 60s)
// =========================================================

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

// =========================================================
// EVENT LISTENERS
// =========================================================

function bindEvents() {
  // Portrait quick presets
  el.portraitPresets.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-minutes]');
    if (!btn) return;
    const mins = Number(btn.dataset.minutes);
    startTimer(mins * 60 * 1000);
  });

  // Portrait custom timer start
  el.startCustomBtn.addEventListener('click', () => {
    const h = Number(el.selectHours.value) || 0;
    const m = Number(el.selectMinutes.value) || 0;
    const s = Number(el.selectSeconds.value) || 0;
    const totalMs = (h * 3600 + m * 60 + s) * 1000;
    if (totalMs > 0) {
      startTimer(totalMs);
    }
  });

  // Portrait active card controls
  el.portraitPauseBtn.addEventListener('click', togglePauseOrStart);
  el.portraitCancelBtn.addEventListener('click', cancelTimer);

  // Manual StandBy toggle (for portrait preview/use)
  el.enterStandbyBtn.addEventListener('click', () => {
    unlockAudio();
    document.body.classList.add('force-standby');
    el.hudExitBtn.classList.remove('hidden');
    syncWakeLock();
    showHud(timerState.status !== 'running');
  });

  el.hudExitBtn.addEventListener('click', () => {
    document.body.classList.remove('force-standby');
    el.hudExitBtn.classList.add('hidden');
    syncWakeLock();
  });

  // StandBy Timer controls
  el.standbyPauseBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePauseOrStart();
  });

  el.standbyCancelBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    cancelTimer();
  });

  // StandBy HUD quick presets
  el.hudPresets.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-minutes]');
    if (!btn) return;
    e.stopPropagation();
    const mins = Number(btn.dataset.minutes);
    startTimer(mins * 60 * 1000);
  });

  el.hudCustomSelect.addEventListener('change', (e) => {
    const mins = Number(e.target.value);
    if (mins > 0) {
      startTimer(mins * 60 * 1000);
    }
    e.target.selectedIndex = 0;
  });

  // Night mode toggle in HUD
  el.hudNightBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    prefs.nightMode = !prefs.nightMode;
    savePrefs();
    applyPrefs();
    scheduleHudHide();
  });

  // Tap anywhere in StandBy to reveal HUD (or dismiss finished alarm)
  el.standbyView.addEventListener('click', () => {
    unlockAudio();
    if (timerState.status === 'finished') {
      cancelTimer();
      return;
    }
    if (el.standbyHud.classList.contains('hud-hidden')) {
      scheduleHudHide();
    }
  });

  // Tap clock face to toggle Digital / Analog
  const toggleClockStyle = (e) => {
    e.stopPropagation();
    prefs.clockStyle = prefs.clockStyle === 'digital' ? 'analog' : 'digital';
    savePrefs();
    applyPrefs();
    renderAll();
  };
  el.clockDigital.addEventListener('click', toggleClockStyle);
  el.clockAnalog.addEventListener('click', toggleClockStyle);

  // Sync pager dots on native scroll-snap
  el.standbyPager.addEventListener(
    'scroll',
    () => {
      const width = el.standbyPager.clientWidth || 1;
      const idx = Math.round(el.standbyPager.scrollLeft / width);
      el.pagerDots.querySelectorAll('.dot').forEach((dot, i) => {
        dot.classList.toggle('active', i === idx);
      });
    },
    { passive: true }
  );

  // Preferences in portrait view
  el.prefClockStyle.addEventListener('change', (e) => {
    prefs.clockStyle = e.target.value;
    savePrefs();
    applyPrefs();
  });

  el.prefNightMode.addEventListener('change', (e) => {
    prefs.nightMode = e.target.checked;
    savePrefs();
    applyPrefs();
  });

  el.pref24h.addEventListener('change', (e) => {
    prefs.use24h = e.target.checked;
    savePrefs();
    renderAll();
  });

  // Re-acquire Wake Lock on visibility or orientation change
  document.addEventListener('visibilitychange', syncWakeLock);
  window.matchMedia('(orientation: landscape)').addEventListener('change', () => {
    syncWakeLock();
    if (timerState.status === 'running') {
      scheduleHudHide();
    }
  });
}

// =========================================================
// SERVICE WORKER REGISTRATION (Instant Offline Launch)
// =========================================================

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

// =========================================================
// BOOT
// =========================================================

buildAnalogTicks();
populateSelects();
applyPrefs();
bindEvents();
syncWakeLock();
startBurnInShift();
registerServiceWorker();
if (timerState.status === 'running') {
  scheduleHudHide();
}
rafId = window.requestAnimationFrame(tick);
