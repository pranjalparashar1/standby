/* Developer Mode, from Scale's dev-mode.js (v1.239.3): loaded only when asked for (developer.js), and off again when the app is left */

const COLOR_TOKENS = [
  '--bg',
  '--surface',
  '--text',
  '--text-muted',
  '--text-faint',
  '--accent',
  '--accent-text',
  '--fill-bg',
  '--dark-label',
  '--fill-label',
  '--btn-dark-bg',
  '--btn-fill-bg',
];

/* Everything with a name worth showing. StandBy has no data-part names, so nameOf makes one */
const PARTS = 'button, select, input, label, main, section, aside, form, h2, [id], [class]';

function nameOf(el) {
  const text = el.matches('button, h2') ? el.textContent.trim().replace(/\s+/g, ' ') : '';
  const label = el.getAttribute('aria-label') || (text.length <= 24 ? text : '');
  const own = el.id ? `#${el.id}` : typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/)[0]}` : el.tagName.toLowerCase();
  return label ? `${label} (${own})` : own;
}

/* Hidden, on its way out, or part of a drawing */
function isOut(el) {
  if (el instanceof SVGElement || el.closest('[inert]')) return true;
  const cs = getComputedStyle(el);
  return cs.display === 'none' || cs.visibility === 'hidden';
}

function readSafeAreas() {
  const probe = document.getElementById('standby-dev-safe');
  if (!probe) return { top: 0, right: 0, bottom: 0, left: 0 };
  const cs = getComputedStyle(probe);
  return {
    top: Math.round(parseFloat(cs.paddingTop) || 0),
    right: Math.round(parseFloat(cs.paddingRight) || 0),
    bottom: Math.round(parseFloat(cs.paddingBottom) || 0),
    left: Math.round(parseFloat(cs.paddingLeft) || 0),
  };
}

/**
 * Pure geometry solver: anchors the floating DEV menu directly to the DEV pill
 * while keeping it strictly inside the viewport safe bounds.
 */
export function computeMenuAnchor({ dockX, dockY, dockSize = 44, menuW, menuH, vw, vh, safe = { top: 0, right: 0, bottom: 0, left: 0 } }) {
  const gap = 10;
  const marginX = Math.max(12, safe.left || 0, safe.right || 0);
  const minY = Math.max(12, (safe.top || 0) + 8);
  const maxY = Math.max(minY, vh - Math.max(16, (safe.bottom || 0) + 12) - menuH);

  const dockCenterX = dockX + dockSize / 2;
  const dockCenterY = dockY + dockSize / 2;
  const isRightSide = dockCenterX >= vw / 2;
  const openAbove = dockCenterY > vh * 0.48 || (dockY + dockSize + gap + menuH > vh - Math.max(16, (safe.bottom || 0) + 12) && dockY - gap - menuH >= minY);

  const rawLeft = isRightSide ? dockX + dockSize - menuW : dockX;
  const left = Math.max(marginX, Math.min(vw - marginX - menuW, Math.round(rawLeft)));

  const rawTop = openAbove ? dockY - gap - menuH : dockY + dockSize + gap;
  const top = Math.max(minY, Math.min(maxY, Math.round(rawTop)));

  const originX = Math.max(16, Math.min(menuW - 16, Math.round(dockCenterX - left)));
  const originY = openAbove ? menuH : 0;

  return {
    left,
    top,
    origin: `${originX}px ${originY}px`,
    openAbove,
    isRightSide,
  };
}

/**
 * Pure proximity + specificity scorer for touch-friendly Elements inspection.
 * Allows small SVG paths/dots within a 22px finger radius to outrank large enclosing containers.
 */
export function scoreInspectCandidate(rect, x, y, radius = 22) {
  const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
  const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
  const dist = Math.hypot(dx, dy);
  if (dist > radius) return Infinity;
  const area = Math.max(1, rect.width * rect.height);
  return dist * 3.5 + Math.log10(area) * 14;
}

/**
 * Shared effective touch-target measurement (respects what ::before and ::after add to it).
 */
function getEffectiveHitBox(el) {
  const r = el.getBoundingClientRect();
  let effW = r.width;
  let effH = r.height;
  for (const pseudo of ['::before', '::after']) {
    const cs = getComputedStyle(el, pseudo);
    if (!cs.content || cs.content === 'none' || cs.position !== 'absolute') continue;
    const pw = parseFloat(cs.width);
    const ph = parseFloat(cs.height);
    if (Number.isFinite(pw)) effW = Math.max(effW, pw);
    if (Number.isFinite(ph)) effH = Math.max(effH, ph);
  }
  const hitLeft = r.left - (effW - r.width) / 2;
  const hitTop = r.top - (effH - r.height) / 2;
  return {
    rect: r,
    hitRect: { left: hitLeft, top: hitTop, width: effW, height: effH },
    effW,
    effH,
    expanded: effW > r.width + 0.5 || effH > r.height + 0.5,
  };
}

function buildTokenColorMap() {
  const probe = document.createElement('span');
  probe.style.position = 'fixed';
  probe.style.visibility = 'hidden';
  probe.style.pointerEvents = 'none';
  document.body.appendChild(probe);

  const map = new Map();
  for (const token of COLOR_TOKENS) {
    probe.style.color = `var(${token})`;
    const resolved = getComputedStyle(probe).color;
    if (resolved && !map.has(resolved)) {
      map.set(resolved, token);
    }
  }
  probe.remove();
  return map;
}

function injectDevStyles() {
  if (document.getElementById('standby-dev-style')) return;
  const style = document.createElement('style');
  style.id = 'standby-dev-style';
  style.textContent = `
    #standby-dev-root {
      position: fixed;
      inset: 0;
      z-index: 2147483000;
      pointer-events: none;
      font-family: system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
      color: #f8fafc;
      -webkit-user-select: none;
      user-select: none;
      -webkit-touch-callout: none;
    }
    #standby-dev-root * {
      box-sizing: border-box;
      -webkit-tap-highlight-color: transparent;
    }
    #standby-dev-safe {
      position: fixed;
      visibility: hidden;
      padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
    }
    #standby-dev-canvas {
      position: fixed;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }
    #standby-dev-highlight {
      position: fixed;
      top: 0;
      left: 0;
      pointer-events: none;
      border: 2px solid #38bdf8;
      background: rgba(56, 189, 248, 0.14);
      border-radius: 6px;
    }
    #standby-dev-highlight.is-small {
      border-color: #ef4444;
      background: rgba(239, 68, 68, 0.16);
    }
    #standby-dev-callout {
      position: fixed;
      left: 12px;
      right: 12px;
      max-width: 476px;
      margin: 0 auto;
      pointer-events: auto;
      background: rgba(13, 17, 23, 0.96);
      border: 1px solid rgba(56, 189, 248, 0.7);
      border-radius: 13px;
      padding: 8px 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.6);
    }
    #standby-dev-callout.is-bottom {
      bottom: calc(max(20px, env(safe-area-inset-bottom)) + 68px);
      top: auto;
    }
    #standby-dev-callout.is-top {
      top: max(58px, calc(env(safe-area-inset-top) + 8px));
      bottom: auto;
    }
    #standby-dev-callout[hidden] { display: none; }
    .sd-callout-main {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .sd-callout-name {
      font-size: 13px;
      font-weight: 700;
      color: #38bdf8;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .sd-callout-name.is-warn { color: #f87171; }
    .sd-callout-meta {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10.5px;
      color: rgba(248, 250, 252, 0.78);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .sd-callout-actions {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
    .sd-layer-nav {
      display: inline-flex;
      align-items: center;
      gap: 2px;
    }
    .sd-layer-nav[hidden] { display: none; }
    .sd-layer-btn {
      min-width: 32px;
      min-height: 36px;
      padding: 0 6px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.14);
      color: #f8fafc;
      font-size: 15px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .sd-layer-count {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10px;
      color: rgba(248, 250, 252, 0.72);
      min-width: 24px;
      text-align: center;
    }
    .sd-callout-copy {
      min-width: 52px;
      min-height: 36px;
      padding: 6px 10px;
      border-radius: 8px;
      background: rgba(56, 189, 248, 0.18);
      border: 1px solid rgba(56, 189, 248, 0.45);
      color: #e0f2fe;
      font-size: 12px;
      font-weight: 650;
      cursor: pointer;
      flex-shrink: 0;
    }
    #standby-dev-dock {
      position: fixed;
      top: 0;
      left: 0;
      width: 44px;
      height: 44px;
      border-radius: 22px;
      pointer-events: auto;
      touch-action: none;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      background: rgba(13, 17, 23, 0.95);
      border: 1.5px solid rgba(56, 189, 248, 0.85);
      color: #38bdf8;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.04em;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.58);
      cursor: grab;
      transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    #standby-dev-dock.is-dragging {
      transition: none;
      cursor: grabbing;
    }
    #standby-dev-dock.has-active::after {
      content: '';
      position: absolute;
      top: 3px;
      right: 3px;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #30d158;
      box-shadow: 0 0 0 2px #0d1117;
    }
    #standby-dev-menu {
      position: fixed;
      top: 0;
      left: 0;
      width: min(296px, calc(100vw - 24px));
      pointer-events: none;
      visibility: hidden;
      opacity: 0;
      background: rgba(13, 17, 23, 0.97);
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 16px;
      padding: 10px;
      box-shadow: 0 16px 40px rgba(0, 0, 0, 0.72);
      display: flex;
      flex-direction: column;
      gap: 8px;
      transition:
        transform 220ms cubic-bezier(0.22, 1, 0.36, 1),
        opacity 180ms ease,
        visibility 0s linear 220ms;
    }
    #standby-dev-menu.is-open {
      pointer-events: auto;
      visibility: visible;
      opacity: 1;
      transition:
        transform 240ms cubic-bezier(0.22, 1, 0.36, 1),
        opacity 170ms ease,
        visibility 0s linear 0s;
    }
    #standby-dev-menu.is-dragging {
      transition: none;
    }
    .sd-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      cursor: grab;
      touch-action: none;
      padding: 2px 0;
    }
    .sd-head:active { cursor: grabbing; }
    .sd-badge {
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.08em;
      padding: 3px 6px;
      border-radius: 5px;
      background: #38bdf8;
      color: #020617;
    }
    .sd-ver {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: rgba(248, 250, 252, 0.72);
      margin-right: auto;
    }
    .sd-close {
      position: relative;
      width: 32px;
      height: 32px;
      border-radius: 16px;
      border: none;
      background: rgba(255, 255, 255, 0.1);
      color: #f8fafc;
      font-size: 16px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }
    .sd-close::before {
      content: '';
      position: absolute;
      left: 50%;
      top: 50%;
      width: 44px;
      height: 44px;
      transform: translate(-50%, -50%);
    }
    .sd-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
    }
    .sd-btn {
      min-height: 44px;
      padding: 6px 8px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: rgba(255, 255, 255, 0.06);
      color: rgba(248, 250, 252, 0.9);
      font-size: 12px;
      font-weight: 650;
      cursor: pointer;
      text-align: center;
    }
    .sd-btn.is-on {
      background: #38bdf8;
      border-color: #38bdf8;
      color: #020617;
    }
    .sd-btn.is-danger {
      color: #fca5a5;
      border-color: rgba(248, 113, 113, 0.35);
      background: rgba(239, 68, 68, 0.12);
    }
    .sd-frames-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      border-radius: 10px;
      background: rgba(0, 0, 0, 0.38);
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .sd-frames-row[hidden] { display: none; }
    .sd-fps-label {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: rgba(248, 250, 252, 0.85);
    }
    .sd-readout {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10.5px;
      line-height: 1.45;
      color: rgba(248, 250, 252, 0.72);
      background: rgba(0, 0, 0, 0.32);
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 10px;
      padding: 7px 9px;
      white-space: pre-wrap;
    }
  `;
  document.head.appendChild(style);
}

export function mountDevMode(host) {
  injectDevStyles();

  const state = {
    open: true,
    edge: 'right',
    x: Math.max(10, window.innerWidth - 54),
    y: Math.round(window.innerHeight * 0.44),
    menuOpen: true,
    elements: false,
    hitboxes: false,
    uiTest: false,
    frames: false,
  };

  const root = document.createElement('div');
  root.id = 'standby-dev-root';
  root.innerHTML = `
    <div id="standby-dev-safe"></div>
    <canvas id="standby-dev-canvas" aria-hidden="true"></canvas>
    <div id="standby-dev-highlight" hidden aria-hidden="true"></div>
    <div id="standby-dev-callout" class="is-bottom" hidden role="status" aria-live="polite">
      <div class="sd-callout-main">
        <span class="sd-callout-name" id="sd-name">Elements inspector</span>
        <span class="sd-callout-meta" id="sd-meta">Tap anywhere · tap again or use ‹ › to cycle layers</span>
      </div>
      <div class="sd-callout-actions">
        <div class="sd-layer-nav" id="sd-layer-nav" hidden>
          <button type="button" class="sd-layer-btn" id="sd-layer-prev" aria-label="Previous layer">‹</button>
          <span class="sd-layer-count" id="sd-layer-count">1/1</span>
          <button type="button" class="sd-layer-btn" id="sd-layer-next" aria-label="Next layer">›</button>
        </div>
        <button type="button" class="sd-callout-copy" id="sd-copy">Copy</button>
      </div>
    </div>
    <button type="button" id="standby-dev-dock" aria-label="Developer Mode menu">DEV</button>
    <aside id="standby-dev-menu" aria-label="Developer Mode tools">
      <div class="sd-head" id="sd-drag-head" title="Drag to move">
        <span class="sd-badge">DEV</span>
        <span class="sd-ver" id="sd-ver"></span>
        <button type="button" class="sd-close" id="sd-hide-menu" aria-label="Collapse menu">−</button>
      </div>
      <div class="sd-grid">
        <button type="button" class="sd-btn" id="sd-elements">Elements</button>
        <button type="button" class="sd-btn" id="sd-hitboxes">Hitboxes</button>
        <button type="button" class="sd-btn" id="sd-uitest">UI Testing</button>
        <button type="button" class="sd-btn" id="sd-frames">Frames</button>
      </div>
      <div class="sd-frames-row" id="sd-frames-row" hidden>
        <canvas id="sd-frames-canvas" width="96" height="22"></canvas>
        <span class="sd-fps-label" id="sd-fps-label">-- fps</span>
      </div>
      <div class="sd-readout" id="sd-readout"></div>
      <div class="sd-grid">
        <button type="button" class="sd-btn" id="sd-update">Check Update</button>
        <button type="button" class="sd-btn is-danger" id="sd-exit">Exit Dev Mode</button>
      </div>
    </aside>
  `;
  document.body.appendChild(root);

  const canvas = root.querySelector('#standby-dev-canvas');
  const highlight = root.querySelector('#standby-dev-highlight');
  const callout = root.querySelector('#standby-dev-callout');
  const nameEl = root.querySelector('#sd-name');
  const metaEl = root.querySelector('#sd-meta');
  const copyBtn = root.querySelector('#sd-copy');
  const layerNav = root.querySelector('#sd-layer-nav');
  const layerPrev = root.querySelector('#sd-layer-prev');
  const layerNext = root.querySelector('#sd-layer-next');
  const layerCount = root.querySelector('#sd-layer-count');
  const dock = root.querySelector('#standby-dev-dock');
  const menu = root.querySelector('#standby-dev-menu');
  const dragHead = root.querySelector('#sd-drag-head');
  const verEl = root.querySelector('#sd-ver');
  const hideMenuBtn = root.querySelector('#sd-hide-menu');
  const elementsBtn = root.querySelector('#sd-elements');
  const hitboxesBtn = root.querySelector('#sd-hitboxes');
  const uiTestBtn = root.querySelector('#sd-uitest');
  const framesBtn = root.querySelector('#sd-frames');
  const framesRow = root.querySelector('#sd-frames-row');
  const framesCanvas = root.querySelector('#sd-frames-canvas');
  const fpsLabel = root.querySelector('#sd-fps-label');
  const readoutEl = root.querySelector('#sd-readout');
  const updateBtn = root.querySelector('#sd-update');
  const exitBtn = root.querySelector('#sd-exit');

  verEl.textContent = `v${host.version} · ${host.build}`;

  let lastCopyText = '';
  let hitboxRaf = 0;
  let framesRaf = 0;
  let lastFrameTs = 0;
  const frameTimes = new Array(32).fill(16.6);
  let framePtr = 0;

  function clampDockCoords(rawX, rawY, snapEdge = null) {
    const safe = readSafeAreas();
    const minY = Math.max(58, safe.top + 8);
    const maxY = Math.max(minY, window.innerHeight - Math.max(24, safe.bottom + 14) - 44);
    const y = Math.max(minY, Math.min(maxY, Math.round(rawY)));
    const x = snapEdge
      ? (snapEdge === 'left' ? 10 : Math.max(10, window.innerWidth - 54))
      : Math.max(6, Math.min(window.innerWidth - 50, Math.round(rawX)));
    return { x, y };
  }

  function positionMenuAnchored(x, y) {
    const safe = readSafeAreas();
    const menuW = menu.offsetWidth || Math.min(296, window.innerWidth - 24);
    const menuH = menu.offsetHeight || 240;
    const anchor = computeMenuAnchor({
      dockX: x,
      dockY: y,
      dockSize: 44,
      menuW,
      menuH,
      vw: window.innerWidth,
      vh: window.innerHeight,
      safe,
    });
    menu.style.transformOrigin = anchor.origin;
    const scale = state.menuOpen ? 1 : 0.88;
    menu.style.transform = `translate3d(${anchor.left}px, ${anchor.top}px, 0) scale(${scale})`;
  }

  function positionDockAndMenu({ snap = true } = {}) {
    const pos = clampDockCoords(state.x, state.y, snap ? state.edge : null);
    state.x = pos.x;
    state.y = pos.y;
    dock.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
    positionMenuAnchored(pos.x, pos.y);
  }

  function updateReadout() {
    const safe = readSafeAreas();
    const appState = host.getState();
    const reg = host.getSwRegistration();
    const swState = reg
      ? reg.waiting
        ? 'waiting'
        : reg.installing
          ? 'installing'
          : reg.active
            ? 'active'
            : 'registered'
      : 'none';
    const gap = Math.round(window.screen.height - window.innerHeight);
    const nextText =
      `timer: ${appState.timer} · activities: ${appState.activities} · days: ${appState.days}\n` +
      `log: ${appState.logKb} KB · sw: ${swState}\n` +
      `safe: T${safe.top} R${safe.right} B${safe.bottom} L${safe.left} · gap: ${gap}px\n` +
      `view: ${window.innerWidth}×${window.innerHeight} · dpr: ${window.devicePixelRatio || 1}`;
    if (readoutEl.textContent !== nextText) {
      readoutEl.textContent = nextText;
    }
  }

  /* Hitboxes Canvas Overlay */
  function drawHitboxes() {
    if (!state.hitboxes) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Safe-area carbon bands
    const safe = readSafeAreas();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    if (safe.top > 0) ctx.fillRect(0, 0, w, safe.top);
    if (safe.bottom > 0) ctx.fillRect(0, h - safe.bottom, w, safe.bottom);
    if (safe.left > 0) ctx.fillRect(0, 0, safe.left, h);
    if (safe.right > 0) ctx.fillRect(w - safe.right, 0, safe.right, h);

    // Visible named containers (dashed cyan) — strictly skip inert/hidden sheets
    const containers = document.querySelectorAll('main, section, form, main [id], main [class]');
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    for (const el of containers) {
      if (root.contains(el) || el.closest('button, select, label') || isOut(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      ctx.strokeRect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1);
    }
    ctx.restore();

    // Interactive targets (yellow >=43.5pt, red <43.5pt with WxH tag)
    const targets = document.querySelectorAll('button, select, input:not([type="hidden"])');
    ctx.font = '600 9px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (const el of targets) {
      if (root.contains(el) || isOut(el)) continue;
      const { hitRect, effW, effH } = getEffectiveHitBox(el);
      if (hitRect.width < 2 || hitRect.height < 2) continue;
      if (hitRect.top >= h || hitRect.top + hitRect.height <= 0) continue; // on the other page
      const isSmall = effW < 43.5 || effH < 43.5;
      ctx.lineWidth = isSmall ? 1.5 : 1;
      ctx.strokeStyle = isSmall ? 'rgba(239, 68, 68, 0.95)' : 'rgba(250, 204, 21, 0.85)';
      ctx.fillStyle = isSmall ? 'rgba(239, 68, 68, 0.14)' : 'rgba(250, 204, 21, 0.08)';
      ctx.fillRect(hitRect.left, hitRect.top, hitRect.width, hitRect.height);
      ctx.strokeRect(hitRect.left + 0.5, hitRect.top + 0.5, hitRect.width - 1, hitRect.height - 1);

      if (isSmall) {
        const tag = `${Math.round(effW)}×${Math.round(effH)}`;
        const tw = ctx.measureText(tag).width + 6;
        ctx.fillStyle = 'rgba(185, 28, 28, 0.92)';
        ctx.fillRect(hitRect.left, Math.max(0, hitRect.top - 12), tw, 12);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(tag, hitRect.left + 3, Math.max(9, hitRect.top - 3));
      }
    }
  }

  function scheduleHitboxes() {
    if (!state.hitboxes) return;
    cancelAnimationFrame(hitboxRaf);
    hitboxRaf = requestAnimationFrame(drawHitboxes);
  }

  function stopHitboxes() {
    cancelAnimationFrame(hitboxRaf);
    canvas.width = 0;
    canvas.height = 0;
  }

  /* Frames Bar Graph */
  function stepFrames(ts) {
    if (!state.frames) return;
    if (lastFrameTs) {
      const dt = Math.min(80, ts - lastFrameTs);
      frameTimes[framePtr] = dt;
      framePtr = (framePtr + 1) % frameTimes.length;
      const avg = frameTimes.reduce((a, b) => a + b, 0) / frameTimes.length;
      const fps = Math.min(120, Math.round(1000 / Math.max(1, avg)));
      fpsLabel.textContent = `${fps} fps · ${avg.toFixed(1)}ms`;

      const ctx = framesCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, 96, 22);
        for (let i = 0; i < frameTimes.length; i += 1) {
          const idx = (framePtr + i) % frameTimes.length;
          const ms = frameTimes[idx];
          const bh = Math.max(2, Math.min(22, Math.round((ms / 40) * 22)));
          ctx.fillStyle = ms <= 18 ? '#30d158' : ms <= 34 ? '#ff9f0a' : '#ef4444';
          ctx.fillRect(i * 3, 22 - bh, 2, bh);
        }
      }
    }
    lastFrameTs = ts;
    framesRaf = requestAnimationFrame(stepFrames);
  }

  function stopFrames() {
    cancelAnimationFrame(framesRaf);
    lastFrameTs = 0;
  }

  /* Sync UI */
  function syncUI() {
    const anyToolActive = state.elements || state.hitboxes || state.uiTest || state.frames;
    dock.classList.toggle('has-active', anyToolActive);
    menu.classList.toggle('is-open', state.menuOpen);
    elementsBtn.classList.toggle('is-on', state.elements);
    hitboxesBtn.classList.toggle('is-on', state.hitboxes);
    uiTestBtn.classList.toggle('is-on', state.uiTest);
    framesBtn.classList.toggle('is-on', state.frames);
    framesRow.hidden = !state.frames;

    host.setUiTest(state.uiTest);
    if (state.menuOpen) updateReadout();
    positionMenuAnchored(state.x, state.y);

    if (state.hitboxes) {
      scheduleHitboxes();
    } else {
      stopHitboxes();
    }

    if (state.frames) {
      if (!framesRaf) framesRaf = requestAnimationFrame(stepFrames);
    } else {
      stopFrames();
      framesRaf = 0;
    }

    if (!state.elements && !state.uiTest) {
      highlight.hidden = true;
      callout.hidden = true;
      layerNav.hidden = true;
    } else if (state.elements) {
      if (callout.hidden) {
        nameEl.textContent = 'Elements inspector';
        nameEl.classList.remove('is-warn');
        metaEl.textContent = 'Tap any element to inspect name, size & tokens';
        callout.classList.remove('is-top');
        callout.classList.add('is-bottom');
        callout.hidden = false;
      }
    } else if (state.uiTest) {
      highlight.hidden = true;
      layerNav.hidden = true;
      nameEl.textContent = 'UI Testing (Dry-Run) active';
      nameEl.classList.remove('is-warn');
      metaEl.textContent = 'Everything opens and moves · nothing is changed or saved';
      callout.classList.remove('is-top');
      callout.classList.add('is-bottom');
      callout.hidden = false;
    }
  }

  /* Elements Inspector — Touch-Friendly Proximity Picker + Layer Cycler */
  let inspectStack = [];
  let inspectIdx = 0;
  let lastTapPoint = null;

  function buildInspectStack(x, y, rawTarget) {
    const scored = [];
    const parts = document.querySelectorAll(PARTS);
    for (const el of parts) {
      if (root.contains(el) || isOut(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 && rect.height <= 0) continue;
      const score = scoreInspectCandidate(rect, x, y, 22);
      if (Number.isFinite(score)) {
        scored.push({ el, score, name: nameOf(el) });
      }
    }
    scored.sort((a, b) => a.score - b.score);

    // Keep the closest instance per part name so cycling never gets stuck on 30 identical dots
    const seenNames = new Set();
    const stack = [];
    for (const item of scored) {
      if (seenNames.has(item.name)) continue;
      seenNames.add(item.name);
      stack.push(item.el);
      if (stack.length >= 8) break;
    }
    if (stack.length === 0 && rawTarget && !root.contains(rawTarget)) {
      stack.push(rawTarget);
    }
    return stack;
  }

  function renderInspectedElement(el) {
    if (!el) return;
    const partName = nameOf(el);
    const { rect, effW, effH, expanded } = getEffectiveHitBox(el);
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    const isInteractive = el.matches('button, select, input');
    const isSmall = isInteractive && (effW < 43.5 || effH < 43.5);

    const tokenMap = buildTokenColorMap();
    const cs = getComputedStyle(el);
    const bgTok = tokenMap.get(cs.backgroundColor);
    const fgTok = tokenMap.get(cs.color);
    const tokens = [
      bgTok ? `bg:${bgTok}` : null,
      fgTok ? `fg:${fgTok}` : null,
    ].filter(Boolean).join(' ');

    const hlW = Math.max(10, w);
    const hlH = Math.max(10, h);
    const hlLeft = Math.round(rect.left - (hlW - rect.width) / 2);
    const hlTop = Math.round(rect.top - (hlH - rect.height) / 2);

    highlight.hidden = false;
    highlight.classList.toggle('is-small', isSmall);
    highlight.style.transform = `translate3d(${hlLeft}px, ${hlTop}px, 0)`;
    highlight.style.width = `${hlW}px`;
    highlight.style.height = `${hlH}px`;

    const sizeText = expanded
      ? `${w}×${h}pt (hit ${Math.round(effW)}×${Math.round(effH)})`
      : `${w}×${h}pt`;
    nameEl.textContent = isSmall ? `${partName} (${Math.round(effW)}×${Math.round(effH)}pt < 44)` : partName;
    nameEl.classList.toggle('is-warn', isSmall);
    metaEl.textContent = `${sizeText}${tokens ? ` · ${tokens}` : ''}`;
    lastCopyText = `${partName} (${sizeText}${tokens ? `, ${tokens}` : ''})`;

    if (inspectStack.length > 1) {
      layerNav.hidden = false;
      layerCount.textContent = `${inspectIdx + 1}/${inspectStack.length}`;
    } else {
      layerNav.hidden = true;
    }

    // Place callout on the opposite half of the screen from the inspected element
    const targetInBottomHalf = rect.top + rect.height / 2 > window.innerHeight * 0.55;
    callout.classList.toggle('is-top', targetInBottomHalf);
    callout.classList.toggle('is-bottom', !targetInBottomHalf);
    callout.hidden = false;
  }

  function cycleLayer(delta) {
    if (inspectStack.length < 2) return;
    inspectIdx = (inspectIdx + delta + inspectStack.length) % inspectStack.length;
    renderInspectedElement(inspectStack[inspectIdx]);
  }

  layerPrev.addEventListener('click', () => cycleLayer(-1));
  layerNext.addEventListener('click', () => cycleLayer(1));

  function onCapturePointerDown(e) {
    if (!state.elements) return;
    if (root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();

    const sameSpot = lastTapPoint && Math.hypot(e.clientX - lastTapPoint.x, e.clientY - lastTapPoint.y) <= 24;
    if (sameSpot && inspectStack.length > 1) {
      cycleLayer(1);
      return;
    }
    lastTapPoint = { x: e.clientX, y: e.clientY };
    inspectStack = buildInspectStack(e.clientX, e.clientY, e.target);
    inspectIdx = 0;
    renderInspectedElement(inspectStack[0]);
  }

  function onCaptureClick(e) {
    if (!state.elements) return;
    if (root.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
  }

  document.addEventListener('pointerdown', onCapturePointerDown, true);
  document.addEventListener('click', onCaptureClick, true);

  /* Unified Draggable Floating Unit (drag via DEV pill OR menu header; menu moves live with it) */
  let drag = null;

  function startUnitDrag(e, handleEl, allowTapToggle) {
    if (handleEl === dragHead && e.target.closest('button')) return;
    drag = {
      pointerId: e.pointerId,
      handleEl,
      allowTapToggle,
      startX: e.clientX,
      startY: e.clientY,
      baseX: state.x,
      baseY: state.y,
      moved: false,
    };
    handleEl.setPointerCapture(e.pointerId);
    dock.classList.add('is-dragging');
    menu.classList.add('is-dragging');
  }

  function moveUnitDrag(e) {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) drag.moved = true;
    const pos = clampDockCoords(drag.baseX + dx, drag.baseY + dy, null);
    state.x = pos.x;
    state.y = pos.y;
    dock.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
    positionMenuAnchored(pos.x, pos.y);
  }

  function endUnitDrag(e) {
    if (!drag || (e.pointerId !== undefined && e.pointerId !== drag.pointerId)) return;
    const { moved, allowTapToggle } = drag;
    drag = null;
    dock.classList.remove('is-dragging');
    menu.classList.remove('is-dragging');
    if (moved) {
      state.edge = state.x + 22 < window.innerWidth / 2 ? 'left' : 'right';
      positionDockAndMenu({ snap: true });
    } else if (allowTapToggle) {
      state.menuOpen = !state.menuOpen;
      syncUI();
    }
  }

  dock.addEventListener('pointerdown', (e) => startUnitDrag(e, dock, true));
  dock.addEventListener('pointermove', moveUnitDrag);
  dock.addEventListener('pointerup', endUnitDrag);
  dock.addEventListener('pointercancel', endUnitDrag);

  dragHead.addEventListener('pointerdown', (e) => startUnitDrag(e, dragHead, false));
  dragHead.addEventListener('pointermove', moveUnitDrag);
  dragHead.addEventListener('pointerup', endUnitDrag);
  dragHead.addEventListener('pointercancel', endUnitDrag);

  /* Menu Controls */
  hideMenuBtn.addEventListener('click', () => {
    state.menuOpen = false;
    syncUI();
  });

  elementsBtn.addEventListener('click', () => {
    state.elements = !state.elements;
    if (state.elements) state.uiTest = false;
    syncUI();
  });

  hitboxesBtn.addEventListener('click', () => {
    state.hitboxes = !state.hitboxes;
    syncUI();
  });

  uiTestBtn.addEventListener('click', () => {
    state.uiTest = !state.uiTest;
    if (state.uiTest) state.elements = false;
    syncUI();
  });

  framesBtn.addEventListener('click', () => {
    state.frames = !state.frames;
    syncUI();
  });

  updateBtn.addEventListener('click', async () => {
    const reg = host.getSwRegistration();
    if (!reg) {
      updateBtn.textContent = 'No SW';
      setTimeout(() => { updateBtn.textContent = 'Check Update'; }, 1500);
      return;
    }
    updateBtn.textContent = 'Checking…';
    try {
      await reg.update();
      updateBtn.textContent = reg.installing || reg.waiting ? 'Updating…' : 'Latest ✓';
      updateReadout();
    } catch {
      updateBtn.textContent = 'Offline';
    }
    setTimeout(() => { updateBtn.textContent = 'Check Update'; }, 2000);
  });

  copyBtn.addEventListener('click', async () => {
    if (!lastCopyText) return;
    try {
      await navigator.clipboard.writeText(lastCopyText);
      copyBtn.textContent = 'Copied';
    } catch {
      copyBtn.textContent = 'Done';
    }
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1200);
  });

  const onResize = () => {
    positionDockAndMenu({ snap: true });
    if (state.menuOpen) updateReadout();
    if (state.hitboxes) scheduleHitboxes();
  };
  window.addEventListener('resize', onResize);

  // Observe the app's own screens, never #standby-dev-root, whose readout would set this off again without end
  const mutationObserver = new MutationObserver((mutations) => {
    if (mutations.every((m) => root.contains(m.target))) return;
    if (state.hitboxes) scheduleHitboxes();
    if (state.menuOpen) updateReadout();
  });
  for (const id of ['setup-view', 'standby-view']) {
    mutationObserver.observe(document.getElementById(id), {
      subtree: true,
      attributes: true,
      childList: true,
      attributeFilter: ['class', 'hidden'],
    });
  }
  // The swipe between the pages moves everything without changing it
  document.addEventListener('scroll', scheduleHitboxes, true);

  function destroy() {
    document.removeEventListener('pointerdown', onCapturePointerDown, true);
    document.removeEventListener('click', onCaptureClick, true);
    window.removeEventListener('resize', onResize);
    mutationObserver.disconnect();
    document.removeEventListener('scroll', scheduleHitboxes, true);
    stopHitboxes();
    stopFrames();
    host.setUiTest(false);
    root.remove();
    host.onExit();
  }

  exitBtn.addEventListener('click', destroy);

  positionDockAndMenu({ snap: true });
  syncUI();

  return {
    destroy,
    showBlocked(actionLabel) {
      if (!state.uiTest) return;
      highlight.hidden = true;
      nameEl.textContent = `Dry-Run · Blocked: ${actionLabel}`;
      nameEl.classList.remove('is-warn');
      metaEl.textContent = 'Nothing was changed or saved';
      lastCopyText = `UI Testing blocked: ${actionLabel}`;
      callout.classList.remove('is-top');
      callout.classList.add('is-bottom');
      callout.hidden = false;
    },
    refresh() {
      if (state.hitboxes) scheduleHitboxes();
      if (state.menuOpen) updateReadout();
    },
  };
}
