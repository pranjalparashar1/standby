/**
 * The Liquid look: the yellow is a liquid that stays level when the phone tilts, and sloshes.
 *
 * The fill layer keeps its place and is cut to the liquid's outline with clip-path. In Safari an
 * outline like this on a layer of its own is handed to the GPU as a shape, so the digits
 * underneath are not drawn again (read in WebKit's source, not measured on a phone).
 *
 * Angles are in radians, counterclockwise as seen on the screen. 0 means that down is towards
 * the bottom edge.
 */

const PULL = 42; // how hard gravity levels the surface: one slosh takes about a second
const DRAG = 2.3; // how soon it settles: two to three seconds
const POINTS = 40; // along the surface
const FLAT = 0.25; // under this share of gravity along the screen, the phone is lying down
const REST = 0.0015; // a pull this small (a tenth of a degree) lets the liquid rest
const WAKE = 0.006; // and this much sets it moving again, so a phone on a stand draws nothing

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/**
 * Height of the surface over the lowest corner when a share `f` of a w × h screen is full and
 * down is at `angle`. The liquid covers the same area at every angle, so it still tells the time.
 */
export function surfaceHeight(f, w, h, angle) {
  const a = w * Math.abs(Math.sin(angle));
  const b = h * Math.abs(Math.cos(angle));
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const share = clamp(f, 0, 1);
  const corner = lo / (2 * hi); // the share that fills the lowest corner
  if (share < corner) return Math.sqrt(2 * share * lo * hi);
  if (share > 1 - corner) return lo + hi - Math.sqrt(2 * (1 - share) * lo * hi);
  return share * hi + lo / 2;
}

/** The outline of the liquid as an SVG path, in screen pixels. `waves` are heights in pixels. */
export function liquidPath(f, w, h, angle, waves = [0, 0]) {
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const span = w * Math.abs(sin) + h * Math.abs(cos);
  // Empty and full go a little past the edge, so no thin line of either color is left
  const height = f <= 0 ? -4 : f >= 1 ? span + 4 : surfaceHeight(f, w, h, angle);
  const rise = height - span / 2; // from the middle of the screen
  // `up` points away from gravity and `along` follows the surface; y grows downwards
  const up = [-sin, -cos];
  const along = [cos, -sin];
  const mid = [w / 2 + up[0] * rise, h / 2 + up[1] * rise];

  // Where the surface meets the sides of the screen
  let from = -Infinity;
  let to = Infinity;
  [w, h].forEach((size, i) => {
    if (Math.abs(along[i]) < 1e-6) return;
    const ends = [-mid[i] / along[i], (size - mid[i]) / along[i]];
    from = Math.max(from, Math.min(...ends));
    to = Math.min(to, Math.max(...ends));
  });
  if (!(to > from)) from = to = 0;

  const room = Math.min(1, Math.min(f, 1 - f) * 8) * Math.min(1, (to - from) / 300);
  const waveAt = (u) =>
    Math.max(0, room) * (waves[0] * Math.cos(2 * Math.PI * u) + waves[1] * Math.cos(3 * Math.PI * u));
  const point = (s, v) =>
    `${(mid[0] + along[0] * s + up[0] * v).toFixed(1)} ${(mid[1] + along[1] * s + up[1] * v).toFixed(1)}`;

  const far = 2 * (w + h);
  const points = [point(from - far, waveAt(0))];
  for (let i = 0; i <= POINTS; i++) points.push(point(from + ((to - from) * i) / POINTS, waveAt(i / POINTS)));
  points.push(point(to + far, waveAt(1)), point(to + far, -far), point(from - far, -far));
  return `M${points.join('L')}Z`;
}

/** The liquid at rest, with down at `angle`. */
export const still = (angle) => ({ angle, speed: 0, waves: [0, 0], waveSpeeds: [0, 0] });

/** How strongly `pull` (gravity along the screen, x right, y up, 1 = all of it) turns the surface. */
export function twist(angle, pull) {
  const side = Math.sin(angle) * pull[1] + Math.cos(angle) * pull[0];
  const ahead = Math.sin(angle) * pull[0] - Math.cos(angle) * pull[1];
  // More than a quarter turn away the pull stays at its strongest, so the liquid can't balance
  // upside down when the phone goes from one side straight to the other
  return ahead < 0 ? (side < 0 ? -1 : 1) * Math.hypot(...pull) : side;
}

/** Move the liquid on by `dt` seconds: a pendulum, with two waves that its swings set off. */
export function step(liquid, pull, dt) {
  const push = PULL * twist(liquid.angle, pull) - DRAG * liquid.speed;
  liquid.speed += push * dt;
  liquid.angle += liquid.speed * dt;
  [[120, 2.2, 26], [230, 3, 34]].forEach(([stiffness, drag, gain], i) => {
    liquid.waveSpeeds[i] +=
      (-stiffness * liquid.waves[i] - drag * liquid.waveSpeeds[i] - gain * push) * dt;
    liquid.waves[i] = clamp(liquid.waves[i] + liquid.waveSpeeds[i] * dt, -36, 36);
  });
}

export function isAtRest(liquid, pull) {
  return (
    Math.abs(twist(liquid.angle, pull)) < REST &&
    Math.abs(liquid.speed) < 0.002 &&
    liquid.waves.every((wave) => Math.abs(wave) < 0.15) &&
    liquid.waveSpeeds.every((speed) => Math.abs(speed) < 1.5)
  );
}

/**
 * Gravity along the screen with the phone lying down is only noise, and a real liquid would
 * spread out. So the flatter the phone lies, the more the bottom edge counts as down.
 */
export function settlePull([x, y], bottomAngle) {
  const missing = Math.max(0, FLAT - Math.hypot(x, y));
  return [x + Math.sin(bottomAngle) * missing, y - Math.cos(bottomAngle) * missing];
}

/** Which way down is for a phone held at these angles, as a vector out of the phone itself. */
export function downFromOrientation(beta, gamma) {
  const b = (beta * Math.PI) / 180;
  const g = (gamma * Math.PI) / 180;
  return [Math.cos(b) * Math.sin(g), -Math.sin(b), -Math.cos(b) * Math.cos(g)];
}

/**
 * Runs the liquid on `layer`. `getFill` returns the share that is full, 0 to 1, and `getWait`
 * the milliseconds until that has visibly changed, or null while it stands still. While `isCalm`
 * says so, the surface is simply level with the bottom edge.
 */
export function createLiquid(layer, { getFill, getWait, isCalm }) {
  // The liquid's angle is kept as the phone sees it, not the screen. When the picture turns to
  // follow the phone, the liquid therefore stays level instead of turning with it.
  let liquid = null;
  let tilt = null; // gravity as last felt, or null without the motion sensor
  let sign = 'GestureEvent' in window ? 1 : -1; // see onOrientation
  let sensing = false;
  let frame = null;
  let timeout = null;
  let last = 0;

  const turned = () =>
    ((window.orientation ?? window.screen.orientation?.angle ?? 0) * Math.PI) / 180;
  const pullNow = () => {
    const bottom = -turned();
    return tilt ? settlePull(tilt, bottom) : [Math.sin(bottom), -Math.cos(bottom)];
  };

  function draw(now) {
    frame = null;
    clearTimeout(timeout);
    const { clientWidth, clientHeight } = layer;
    if (!clientWidth || !clientHeight) return; // not on screen; start() is called when it is
    const pull = pullNow();
    const fill = getFill();
    const moves = fill > 0 && fill < 1 && !isCalm(); // empty and full look the same at any angle
    if (moves && !isAtRest(liquid, pull)) {
      const dt = clamp((now - last) / 1000, 0, 0.05);
      for (let i = 0; i < 4; i++) step(liquid, pull, dt / 4);
      next();
    } else {
      liquid = still(moves ? liquid.angle : Math.atan2(pull[0], -pull[1]));
      const wait = getWait();
      if (wait !== null) timeout = window.setTimeout(next, wait);
    }
    last = now;
    const path = liquidPath(fill, clientWidth, clientHeight, liquid.angle + turned(), liquid.waves);
    layer.style.clipPath = `path("${path}")`;
  }

  function next() {
    if (frame === null) frame = window.requestAnimationFrame(draw);
  }

  function wake() {
    if (frame !== null) return;
    clearTimeout(timeout);
    last = performance.now(); // the first step must not cover the time spent at rest
    next();
  }

  // What the sensor feels is gravity and every push of the hand together, which is just what
  // moves a liquid
  function onMotion({ accelerationIncludingGravity: felt }) {
    if (felt?.x == null || felt.y == null) return;
    const now = [felt.x, felt.y].map((v) => clamp((sign * v) / 9.81, -1.5, 1.5));
    tilt = tilt ? tilt.map((v, i) => v + (now[i] - v) * 0.4) : now;
    if (Math.abs(twist(liquid.angle, pullNow())) > WAKE) wake();
  }

  // iPhones report the pull with the opposite sign from Android and from the standard. The
  // phone's angles have one meaning everywhere, so one reading of them settles the sign.
  function onOrientation({ beta, gamma }) {
    if (beta == null || gamma == null || !tilt) return;
    const down = downFromOrientation(beta, gamma);
    const agree = tilt[0] * down[0] + tilt[1] * down[1];
    if (Math.abs(agree) < 0.1) return; // lying down: wait for a clearer reading
    if (agree < 0) {
      sign = -sign;
      tilt = null;
    }
    window.removeEventListener('deviceorientation', onOrientation);
  }

  return {
    /** Show the liquid, or bring it up to date after the timer or the screen has changed. */
    start() {
      liquid ??= still(-turned());
      wake();
    },
    stop() {
      window.cancelAnimationFrame(frame);
      clearTimeout(timeout);
      frame = null;
      liquid = null;
      layer.style.clipPath = '';
      this.sense(false);
    },
    /** Listen to the motion sensor, or stop. Allowed only once askForMotion says yes. */
    sense(on) {
      if (on === sensing) return;
      sensing = on;
      const change = on ? 'addEventListener' : 'removeEventListener';
      window[change]('devicemotion', onMotion);
      window[change]('deviceorientation', onOrientation);
      if (!on) tilt = null;
    },
    /** A small push, for a tap on a button. */
    nudge() {
      if (!liquid) return;
      liquid.waveSpeeds[0] += 90;
      wake();
    },
  };
}

/**
 * May the app use the motion sensor? iPhones answer only through a question on the screen, and
 * show it only in answer to a tap. Returns 'granted', 'denied', or 'ask' when a tap is needed.
 */
export async function askForMotion() {
  const { DeviceMotionEvent } = window;
  if (!DeviceMotionEvent) return 'denied';
  if (typeof DeviceMotionEvent.requestPermission !== 'function') return 'granted';
  try {
    return await DeviceMotionEvent.requestPermission();
  } catch {
    return 'ask';
  }
}
