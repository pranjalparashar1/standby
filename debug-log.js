/* The log that ?debug in the address shows, from Scale's debug-log.js */

const MAX_LINES = 80;

export function mountDebugLog(host) {
  const lines = [];
  let collapsed = false;

  const style = document.createElement('style');
  style.id = 'standby-debug-log-style';
  style.textContent = `
    #standby-debug-log {
      position: fixed;
      left: 10px;
      right: 10px;
      bottom: max(12px, env(safe-area-inset-bottom));
      z-index: 2147482900;
      max-width: 480px;
      margin: 0 auto;
      background: rgba(10, 12, 16, 0.94);
      border: 1px solid rgba(255, 255, 255, 0.22);
      border-radius: 12px;
      color: #e2e8f0;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10.5px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.6);
      overflow: hidden;
    }
    .sdl-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 6px 8px;
      background: rgba(255, 255, 255, 0.06);
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    }
    .sdl-actions {
      display: inline-flex;
      gap: 6px;
    }
    .sdl-btn {
      padding: 3px 7px;
      border-radius: 6px;
      border: 1px solid rgba(255, 255, 255, 0.2);
      background: rgba(255, 255, 255, 0.08);
      color: #f8fafc;
      font-family: inherit;
      font-size: 10px;
      cursor: pointer;
    }
    .sdl-body {
      max-height: 150px;
      overflow-y: auto;
      padding: 6px 8px;
      white-space: pre-wrap;
      word-break: break-word;
      line-height: 1.4;
    }
    .sdl-body[hidden] { display: none; }
    .sdl-err { color: #fca5a5; }
    .sdl-warn { color: #fde047; }
  `;
  document.head.appendChild(style);

  const box = document.createElement('aside');
  box.id = 'standby-debug-log';
  box.setAttribute('aria-label', 'Debug log drawer');
  box.innerHTML = `
    <div class="sdl-head">
      <span>STANDBY LOG · v${host.version} (${host.build})</span>
      <span class="sdl-actions">
        <button type="button" class="sdl-btn" id="sdl-copy">Copy</button>
        <button type="button" class="sdl-btn" id="sdl-clear">Clear</button>
        <button type="button" class="sdl-btn" id="sdl-toggle">Hide</button>
      </span>
    </div>
    <div class="sdl-body" id="sdl-body"></div>
  `;
  document.body.appendChild(box);

  const body = box.querySelector('#sdl-body');
  const copyBtn = box.querySelector('#sdl-copy');
  const clearBtn = box.querySelector('#sdl-clear');
  const toggleBtn = box.querySelector('#sdl-toggle');

  function append(level, msg) {
    const ts = new Date().toISOString().slice(11, 19);
    lines.push({ level, text: `[${ts}] ${level.toUpperCase()} ${msg}` });
    if (lines.length > MAX_LINES) lines.shift();
    render();
  }

  function render() {
    body.innerHTML = '';
    for (const item of lines) {
      const div = document.createElement('div');
      div.textContent = item.text;
      if (item.level === 'error') div.className = 'sdl-err';
      if (item.level === 'warn') div.className = 'sdl-warn';
      body.appendChild(div);
    }
    body.scrollTop = body.scrollHeight;
  }

  const origError = console.error;
  const origWarn = console.warn;
  console.error = (...args) => {
    append('error', args.map(String).join(' '));
    origError.apply(console, args);
  };
  console.warn = (...args) => {
    append('warn', args.map(String).join(' '));
    origWarn.apply(console, args);
  };

  window.addEventListener('error', (e) => append('error', e.message || 'Uncaught error'));
  window.addEventListener('unhandledrejection', (e) => append('error', String(e.reason || 'Unhandled rejection')));

  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(lines.map((l) => l.text).join('\n'));
      copyBtn.textContent = 'Copied';
      setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1000);
    } catch {
      // Ignore
    }
  });

  clearBtn.addEventListener('click', () => {
    lines.length = 0;
    render();
  });

  toggleBtn.addEventListener('click', () => {
    collapsed = !collapsed;
    body.hidden = collapsed;
    toggleBtn.textContent = collapsed ? 'Show' : 'Hide';
  });

  append('info', `Booted state=${JSON.stringify(host.getState())}`);
  return { log: (msg) => append('info', msg) };
}
