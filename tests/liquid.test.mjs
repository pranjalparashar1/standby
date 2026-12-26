import test from 'node:test';
import assert from 'node:assert/strict';
import {
  surfaceHeight, liquidPath, still, step, isAtRest, twist, settlePull, downFromOrientation,
} from '../liquid.js';

// Share of the screen inside the outline, counted on a grid
function covered(path, w, h) {
  const points = path.slice(1, -1).split('L').map((p) => p.split(' ').map(Number));
  let inside = 0;
  const n = 120;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = ((i + 0.5) / n) * w;
      const y = ((j + 0.5) / n) * h;
      let hit = false;
      points.forEach(([x1, y1], k) => {
        const [x2, y2] = points.at(k - 1);
        if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) hit = !hit;
      });
      if (hit) inside++;
    }
  }
  return inside / (n * n);
}

test('1.10.0: the liquid covers the share of time that has passed at every tilt', () => {
  for (const [w, h] of [[852, 393], [393, 852]]) {
    for (const f of [0, 0.03, 0.2, 0.5, 0.9, 1]) {
      for (const degrees of [0, 0.01, 12, -35, 90, 135, 180, -90]) {
        const share = covered(liquidPath(f, w, h, (degrees * Math.PI) / 180), w, h);
        assert.ok(Math.abs(share - f) < 0.012, `${w}x${h} f=${f} at ${degrees}: ${share}`);
      }
    }
    assert.ok(Math.abs(covered(liquidPath(0.5, w, h, 0.2, [20, -20]), w, h) - 0.5) < 0.012);
  }
  assert.equal(surfaceHeight(0.25, 852, 393, 0), 393 / 4);
});

test('1.10.0: down is where gravity pulls: tilted to the right, it gathers on the right', () => {
  const right = liquidPath(0.3, 400, 400, 0.4);
  const [, atLeft] = right.slice(1).split('L')[1].split(' ').map(Number);
  const [, atRight] = right.slice(1).split('L').at(-4).split(' ').map(Number);
  assert.ok(atRight < atLeft); // y grows downwards, so the right side stands higher
  const pull = [Math.sin(0.4), -Math.cos(0.4)];
  assert.ok(Math.abs(twist(0.4, pull)) < 1e-9 && twist(0, pull) > 0);
});

test('1.10.0: the liquid sloshes past level, then comes to rest there, from any angle', () => {
  for (const from of [0.3, -1.2, Math.PI, 3]) {
    const liquid = still(from);
    const pull = [0, -1];
    let least = Infinity;
    let most = -Infinity;
    let time = 0;
    while (!isAtRest(liquid, pull) && time < 20) {
      step(liquid, pull, 1 / 240);
      time += 1 / 240;
      least = Math.min(least, Math.cos(liquid.angle) > 0 ? Math.sin(liquid.angle) : 0);
      most = Math.max(most, Math.cos(liquid.angle) > 0 ? Math.sin(liquid.angle) : 0);
    }
    assert.ok(time < 8, `at rest after ${time}s from ${from}`);
    assert.ok(least < 0 && most > 0, 'swings to both sides');
    assert.ok(Math.abs(Math.sin(liquid.angle)) < 0.005 && Math.cos(liquid.angle) > 0);
  }
});

test('1.10.0: a phone lying flat counts its bottom edge as down, a standing one does not', () => {
  const [x, y] = settlePull([0.002, 0.001], 0);
  assert.ok(Math.abs(x) < 0.01 && y < -0.2);
  assert.deepEqual(settlePull([0.3, -0.9], 0), [0.3, -0.9]);
});

test("1.10.0: the phone's angles give the way down", () => {
  const near = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9));
  near(downFromOrientation(0, 0), [0, 0, -1]); // flat on its back
  near(downFromOrientation(90, 0), [0, -1, 0]); // upright
  near(downFromOrientation(0, 90), [1, 0, 0]); // on its right side
  near(downFromOrientation(0, -90), [-1, 0, 0]); // on its left side
});
