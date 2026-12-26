/**
 * The Glass look: the timer's two buttons, drawn as glass that bends the yellow behind them.
 *
 * Safari keeps Apple's own Liquid Glass switched off for web pages, so this is an imitation. It
 * can be exact because only three things are ever behind a button: black, yellow and one straight
 * edge between them. The page knows where that edge is and works out the bend itself.
 */

const MARGIN = 16; // room around each button for its shadow; matches .glass-canvas in styles.css

const VERTEX = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';

// All distances are in CSS pixels from the button's centre, y down. `r` is its radius, `edge` is
// where the yellow ends, and `upright` is 1 when the yellow rises from below, 0 when it comes
// from the left.
const FRAGMENT = `precision highp float;
uniform float size, px, r, edge, upright;
float lit(vec2 q) {
  float e = mix(edge - q.x, q.y - edge, upright);
  return smoothstep(-2.0, 2.0, e);
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, size * px - gl_FragCoord.y) / px - size * 0.5;
  float len = length(p);
  float d = len - r;
  if (d > 16.0) { gl_FragColor = vec4(0.0); return; }
  vec2 n = p / max(len, 0.001);
  float k = r / 57.0;
  float deep = clamp(-d / (30.0 * k), 0.0, 1.0);
  float bend = pow(1.0 - deep, 2.4) * 36.0 * k;
  float l1 = lit(p - n * bend * 0.96), l2 = lit(p - n * bend); // red bends a little less than green
  vec3 c = vec3(l1, l2 * 0.745, 0.0);
  c += mix(vec3(0.145, 0.145, 0.155), vec3(0.03, 0.10, 0.22), l2);
  c += (1.0 - deep) * (1.0 - deep) * mix(0.10, 0.05, l2);
  float light = dot(n, normalize(vec2(-0.55, -0.83)));
  float rim = smoothstep(-3.2, -0.6, d) * (0.16 + 0.84 * pow(abs(light), 2.5) * (light > 0.0 ? 1.0 : 0.7));
  c = mix(c, vec3(1.0), rim * 0.78);
  float a = smoothstep(0.6, -0.6, d);
  float shadow = 0.20 * exp(-max(d, 0.0) / 5.0) * lit(p) * smoothstep(16.0, 8.0, d);
  gl_FragColor = vec4(min(c, 1.0) * a, a + (1.0 - a) * shadow);
}`;

const UNIFORMS = ['size', 'px', 'r', 'edge', 'upright'];

function setUp(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl || gl.isContextLost()) return null;
  const program = gl.createProgram();
  [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]].forEach(([type, source]) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  });
  gl.bindAttribLocation(program, 0, 'a');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]));
  return { gl, at };
}

/**
 * `onChange` is called when the phone takes the drawing surface away (it can, while the app is
 * in the background) or gives it back, so the plain buttons can stand in meanwhile.
 */
export function createGlass(buttons, onChange) {
  const panes = buttons.map((button) => {
    const canvas = document.createElement('canvas');
    canvas.className = 'glass-canvas';
    button.prepend(canvas);
    const lens = button.querySelector('.icon-lit');
    const pane = { button, canvas, lens, drawn: '', ...setUp(canvas) };
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      pane.gl = null;
      onChange();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      Object.assign(pane, { drawn: '' }, setUp(canvas));
      onChange();
    });
    return pane;
  });

  return {
    get ready() {
      return panes.every((pane) => pane.gl);
    },

    /** Draw both buttons for a yellow edge at `edge` px across the screen (or down it, upright). */
    draw(edge, upright) {
      const px = Math.min(3, window.devicePixelRatio || 1);
      panes.forEach((pane) => {
        const { gl, at, canvas, button, lens } = pane;
        const box = button.getBoundingClientRect();
        const width = button.offsetWidth;
        if (!gl || !width) return;
        const size = width + 2 * MARGIN;
        const centre = upright ? box.top + box.height / 2 : box.left + box.width / 2;
        // Past the shadow the edge no longer shows, so there is nothing new to draw
        const local = Math.max(-size, Math.min(size, edge - centre));
        const key = `${local.toFixed(1)} ${size} ${px} ${upright}`;
        if (key === pane.drawn) return;
        pane.drawn = key;
        const pixels = Math.round(size * px);
        if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
        gl.viewport(0, 0, pixels, pixels);
        gl.uniform1f(at.size, size);
        gl.uniform1f(at.px, pixels / size);
        gl.uniform1f(at.r, width / 2);
        gl.uniform1f(at.edge, local);
        gl.uniform1f(at.upright, upright ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        // The icon turns black exactly as far as the yellow has come
        const lit = 50 + ((upright ? -local : local) / (width * 0.52)) * 100; // icons are 52% of a button
        const rest = `${Math.max(0, Math.min(100, 100 - lit)).toFixed(1)}%`;
        lens.style.clipPath = upright ? `inset(${rest} 0 0 0)` : `inset(0 ${rest} 0 0)`;
      });
    },
  };
}
