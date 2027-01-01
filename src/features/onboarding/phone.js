// The phone on the intro page: a real 3D model, drawn with WebGL and no
// library. The page tells it where to stand, how far it has turned and which
// pictures are on its screen; it draws the phone, the coloured page behind it
// and the axle it turns on.
//
// The phone is measured in millimetres (72.4 x 151.7 x 8.2) and the page in
// CSS pixels, so the words around it can be lined up with it exactly.

const W = 72.4, H = 151.7, T = 8.2; // the body
const SCREEN = [68, 147.33]; // the lit part, 300 x 650 to the drawings
const CORNER = 13.5; // corners bend gradually (a "squircle"), like a machined body
const BEND = 2.45;
const EDGE = 2.5; // how round the long edges are
const EYE = 420; // how far away the camera is, in phone millimetres
export const PHONE = { width: W, height: H };

const FRONT = 0, FRAME = 1, BACK = 2, LENS = 3, FLASH = 4, HOLE = 5;

/* ---------- The shape ---------- */

// Points round a rectangle with soft corners, each with the direction it faces.
function outline(w, h, r, bend, steps) {
  const pts = [];
  for (let c = 0; c < 4; c++) {
    const cx = (c === 0 || c === 3 ? 1 : -1) * (w / 2 - r), cy = (c < 2 ? 1 : -1) * (h / 2 - r);
    for (let i = 0; i <= steps; i++) {
      const a = ((c + i / steps) * Math.PI) / 2, nx = Math.cos(a), ny = Math.sin(a);
      const ux = Math.abs(nx) ** (1 / (bend - 1)), uy = Math.abs(ny) ** (1 / (bend - 1));
      const k = r / (ux ** bend + uy ** bend) ** (1 / bend);
      pts.push([cx + Math.sign(nx) * ux * k, cy + Math.sign(ny) * uy * k, nx, ny]);
    }
  }
  return pts;
}

function meshes() {
  const at = [], facing = [], kind = [], index = [];
  const add = (p, n, k) => { at.push(...p); facing.push(...n); kind.push(k); return kind.length - 1; };

  // Sweeps an edge profile round an outline. `runs` is a list of [material, points],
  // each point [how far in, height, faces out, faces up]; `place` puts it on the phone.
  const sweep = (ring, runs, place) => {
    for (const [k, points] of runs) {
      let last = null;
      for (const [inset, z, out, up] of points) {
        const row = ring.map(([x, y, nx, ny]) => add(place([x - nx * inset, y - ny * inset, z]), place([nx * out, ny * out, up], true), k));
        if (last) row.forEach((_, i) => { const j = (i + 1) % row.length; index.push(last[i], row[i], last[j], last[j], row[i], row[j]); });
        last = row;
      }
    }
  };
  const cap = (ring, inset, z, up, k, place) => {
    const middle = add(place([0, 0, z]), place([0, 0, up], true), k);
    const row = ring.map(([x, y, nx, ny]) => add(place([x - nx * inset, y - ny * inset, z]), place([0, 0, up], true), k));
    row.forEach((_, i) => index.push(middle, row[i], row[(i + 1) % row.length]));
  };
  const arc = (from, to, steps, r, half) => Array.from({ length: steps + 1 }, (_, i) => {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    return [r - r * Math.cos(a), Math.sign(half) * (Math.abs(half) - r) + r * Math.sin(a), Math.cos(a), Math.sin(a)];
  });
  const here = (p) => p;

  // The body: glass, a metal frame, glass.
  const body = outline(W, H, CORNER, BEND, 22);
  sweep(body, [
    [FRONT, arc(90, 50, 5, EDGE, T / 2)],
    [FRAME, [...arc(50, 0, 7, EDGE, T / 2), ...arc(0, -50, 7, EDGE, -T / 2)]],
    [BACK, arc(-50, -90, 5, EDGE, -T / 2)],
  ], here);
  cap(body, EDGE, T / 2, 1, FRONT, here);
  cap(body, EDGE, -T / 2, -1, BACK, here);

  // Buttons on the sides: little capsules standing up out of the frame.
  const button = (side, y, length) => {
    const place = ([a, b, c], turn) => (turn ? [side * c, b, -side * a] : [side * (W / 2 - 0.35 + c), y + b, -side * a]);
    const ring = outline(2.7, length, 1.35, 2, 10);
    sweep(ring, [[FRAME, [[0, 0, 1, 0], ...arc(0, 90, 6, 0.55, 0.85)]]], place);
    cap(ring, 0.55, 0.85, 1, FRAME, place);
  };
  button(1, 22, 15);
  button(-1, 33, 11);
  button(-1, 19, 11);

  // On the back, a compact camera: one big lens and a flash window.
  const onBack = (x, y) => ([a, b, c], turn) => (turn ? [-a, b, -c] : [x - a, y + b, -T / 2 - c]);
  const lens = onBack(LENS_AT[0], LENS_AT[1]);
  const circle = outline(LENS_R * 2, LENS_R * 2, LENS_R, 2, 24);
  sweep(circle, [
    [FRAME, [[0, -0.2, 1, 0], ...arc(0, 90, 6, 0.7, 2.0)]],
    [FRAME, [[0.7, 2.0, 0, 1], [1.0, 2.0, 0, 1]]],
    [FRAME, [[1.0, 2.0, -0.8, 0.6], [1.9, 1.2, -0.8, 0.6]]],
  ], lens);
  cap(circle, 1.9, 1.2, 1, LENS, lens);
  const flash = onBack(FLASH_AT[0], FLASH_AT[1]);
  const window = outline(FLASH_SIZE[0], FLASH_SIZE[1], 2, 2.4, 8);
  sweep(window, [[FRAME, [[0, -0.2, 1, 0], ...arc(0, 90, 4, 0.35, 0.6)]], [FRAME, [[0.35, 0.6, 0, 1], [0.8, 0.6, 0, 1]]]], flash);
  cap(window, 0.8, 0.6, 1, FLASH, flash);
  const dot = onBack(FLASH_AT[0] + FLASH_SIZE[0] / 2 - 1.4, FLASH_AT[1] - 9);
  const speck = outline(2.2, 2.2, 1.1, 2, 6);
  cap(speck, 0, 0.03, 1, HOLE, dot);

  return { at: new Float32Array(at), facing: new Float32Array(facing), kind: new Float32Array(kind), index: new Uint16Array(index) };
}
const LENS_AT = [15.5, 51.5], LENS_R = 14.2;
const FLASH_AT = [-20, 58.5], FLASH_SIZE = [17.5, 9.5];

/* ---------- The light and the materials ---------- */

const BODY_VERTEX = `#version 300 es
in vec3 at; in vec3 facing; in float kind;
uniform mat3 turn; uniform vec3 stand; uniform float size; uniform vec2 page; uniform float eye;
out vec3 p; out vec3 world; out vec3 n; out vec3 own; flat out float k;
void main() {
  p = at; own = facing; k = kind;
  world = turn * at * size + stand; n = turn * facing;
  float w = 1. - world.z / eye;
  gl_Position = vec4(world.xy * 2. / page, -world.z / eye, w);
}`;

// The flash going off: a hot spot at its window and a wash of light round it.
const GLARE = `
uniform vec2 burst; uniform float pop;
vec3 glare(vec2 q, float size) {
  float d = length(q - burst) / size;
  return pop * vec3(1., .975, .93) * (2.4 * exp(-d * .16) + .9 * exp(-d * .035) + .22);
}`;

const BODY_FRAGMENT = `#version 300 es
precision highp float;${GLARE}
in vec3 p; in vec3 world; in vec3 n; in vec3 own; flat in float k;
uniform sampler2D screen, screenNext; uniform float next, lit; uniform vec3 stand; uniform float eye, size;
uniform vec3 around; uniform float bright, dpr; uniform vec2 page;
out vec4 colour;

float fine; // extra blur where the surface curves within a pixel, so thin edges don't sparkle

// The studio: what's reflected in each direction. Soft boxes and strips, like
// a product photo, blurred by how rough the surface is, with the page's own
// colour coming back from below and behind.
float box(vec3 d, vec3 l, vec2 half_, float blur) {
  l = normalize(l); vec3 t = normalize(cross(vec3(0, 1, 0), l)), u = cross(l, t), from = (world - stand) / (size * 210.);
  float f = dot(d, l); if (f <= .02) return 0.;
  vec3 hit = from + d * (1. - dot(from, l)) / f;
  vec2 q = vec2(dot(hit, t), dot(hit, u)), e = smoothstep(-blur, blur, half_ - abs(q));
  return e.x * e.y * mix(.3, 1., smoothstep(-1., 1., q.y / half_.y)); // brighter towards the top, like a real soft box
}
vec3 studio(vec3 d, float rough) {
  float b = .02 + (rough + fine) * .85;
  vec3 c = mix(around * .5, around * .2 + .05, smoothstep(-.9, .6, d.y));
  c += vec3(1.0, .985, .96) * 2.6 * box(d, vec3(-.72, .52, .46), vec2(.42, .7), b);
  c += vec3(.95, .97, 1.0) * 3.2 * box(d, vec3(.96, .12, .22), vec2(.10, 1.3), b);
  c += vec3(1.0, 1.0, 1.0) * 2.2 * box(d, vec3(.12, .98, -.12), vec2(1.1, .22), b);
  c += vec3(.96, .95, 1.0) * 1.6 * box(d, vec3(-.95, -.05, -.32), vec2(.16, 1.1), b);
  c += vec3(1.0, .97, .95) * 1.1 * box(d, vec3(.35, -.75, .55), vec2(.5, .10), b);
  return c;
}
float edge(float d) { float w = fwidth(d) * .8; return smoothstep(w, -w, d); }
float squircle(vec2 q, vec2 half_, float r, float bend) {
  q = abs(q) - half_ + r;
  return (q.x > 0. && q.y > 0. ? pow(pow(q.x, bend) + pow(q.y, bend), 1. / bend) : max(q.x, q.y)) - r;
}
float line(vec2 q, vec2 a, vec2 b) { vec2 d = b - a; return length(q - a - d * clamp(dot(q - a, d) / dot(d, d), 0., 1.)); }
// The Mesh mark, 64 x 64 like LogoMark.
float mark(vec2 q) {
  float d = 99.;
  for (int i = 0; i < 3; i++) {
    float a = 22. + 10. * float(i);
    d = min(d, min(line(q, vec2(16, a), vec2(48, a)), line(q, vec2(a, 16), vec2(a, 48))));
  }
  return d - 2.;
}
vec3 lin(vec3 c) { return pow(c, vec3(2.2)); }

void main() {
  vec3 N = normalize(n), V = normalize(vec3(0, 0, eye) - world);
  if (dot(N, V) < 0.) N = normalize(N - 1.02 * dot(N, V) * V);
  fine = min(length(fwidth(n)) * .55, .6);
  vec3 R = reflect(-V, N);
  float facingUs = clamp(dot(N, V), 0., 1.);
  float sheen = .04 + .96 * pow(1. - facingUs, 5.);
  vec3 c;

  if (k < .5) { // the screen, under glass
    vec3 glass = max(studio(R, .03) - around * .32, 0.) * (sheen - .024);
    float on = edge(squircle(p.xy, vec2(${(SCREEN[0] / 2).toFixed(3)}, ${(SCREEN[1] / 2).toFixed(3)}), ${(CORNER - (W - SCREEN[0]) / 2).toFixed(2)}, ${BEND}));
    vec2 uv = vec2(p.x / ${SCREEN[0].toFixed(3)} + .5, .5 - p.y / ${SCREEN[1].toFixed(3)});
    vec3 shown = mix(lin(texture(screen, uv).rgb), lin(texture(screenNext, uv).rgb), next) * lit;
    c = vec3(.004) + shown * on * bright + glass;
  } else if (k < 1.5) { // satin metal
    vec3 metal = vec3(.80, .785, .80);
    c = metal * (studio(R, .16) * .75 + studio(R, .5) * .35) + metal * .015;
    c *= mix(1., 1.12, pow(1. - facingUs, 3.));
    // plastic breaks in the metal, for the aerials
    float gap = min(abs(abs(p.y) - 61.) , abs(abs(p.x) - 23.));
    bool side = abs(own.x) > .5 ? abs(p.x) > 33. && abs(abs(p.y) - 61.) < 2. : abs(p.y) > 72. && abs(abs(p.x) - 23.) < 2.;
    if (side) c = mix(c, c * .42, edge(gap - .55));
    // the socket and speaker holes underneath
    if (own.y < -.7) {
      float hole = line(p.xz, vec2(-3., 0), vec2(3., 0)) - 1.25;
      for (int i = 0; i < 5; i++) hole = min(hole, length(vec2(abs(p.x) - 10.5 - 2.5 * float(i), p.z)) - .72);
      c = mix(c, vec3(.006), edge(hole));
    }
  } else if (k < 2.5) { // the back: dark satin glass with the mark let into it
    vec3 base = vec3(.020, .018, .027);
    c = base * (studio(N, .9) * 1.3 + .45) + studio(R, .20) * (.010 + sheen * .42) + studio(R, .015) * sheen * .22;
    vec2 q = vec2(-p.x, -p.y - 6.) * 1.55 + 32.;
    float d = mark(q);
    vec3 tint = mix(vec3(.386, .258, .956), vec3(.807, .191, .948), clamp((q.x + q.y - 32.) / 64., 0., 1.));
    c = mix(c, tint * (min(studio(R, .25), 1.6) * .5 + .5) + studio(R, .02) * sheen, edge(d));
  } else if (k < 3.5) { // the lens
    vec2 q = p.xy - vec2(${LENS_AT[0].toFixed(1)}, ${LENS_AT[1].toFixed(1)}); float r = length(q);
    c = vec3(.006) + studio(R, .3) * .016;
    c += vec3(.016) * smoothstep(.2, 1., sin(r * 7.)) * step(6.6, r) * studio(R, .35);
    c = mix(c, vec3(1., .328, .028) * .9, edge(abs(r - 11.2) - .28));
    if (r < 6.9) { // a dome of coated glass, with the studio curved in it
      vec3 X = normalize(dFdx(world) * dFdx(q.x) + dFdy(world) * dFdy(q.x)), Y = normalize(dFdx(world) * dFdx(q.y) + dFdy(world) * dFdy(q.y));
      vec3 D = normalize(N + (X * q.x + Y * q.y) * .085);
      vec3 r1 = studio(reflect(-V, D), .03), r2 = studio(reflect(-V, normalize(N - (X * q.x + Y * q.y) * .05)), .06);
      vec3 coat = mix(vec3(.30, .16, .85), vec3(.10, .55, .50), smoothstep(1., 6., r));
      vec3 deep = vec3(.004, .004, .010) + coat * .035 * smoothstep(7., 2., r);
      deep = mix(deep, vec3(.0015), edge(r - 2.4));
      c = mix(c, deep + r1 * (.055 + coat * .16) + r2 * coat * .12, edge(r - 6.8));
    }
    c *= .55 + .45 * smoothstep(12.1, 10.4, r);
  } else if (k < 4.5) { // the flash window
    vec2 q = p.xy - vec2(${FLASH_AT[0].toFixed(1)}, ${FLASH_AT[1].toFixed(1)});
    float rib = .5 + .5 * sin(q.x * 6.2), bowl = 1. - abs(q.y) / ${(FLASH_SIZE[1] / 2).toFixed(2)};
    vec3 silver = studio(normalize(R + vec3((rib - .5) * .7, 0, 0)), .35);
    c = vec3(.46, .48, .53) * (silver * .35 + .10 + .22 * bowl) * (.6 + .5 * rib);
    c = mix(c, vec3(.95, .93, .86) * (.35 + silver * .3), .75 * smoothstep(1.25, .7, abs(q.y)) * smoothstep(7.4, 6.6, abs(q.x)));
    c += studio(R, .02) * sheen;
  } else c = vec3(.004) + studio(R, .1) * sheen * .4;

  // Bright reflections roll off instead of clipping; the screen's own light is left alone.
  if (k > .5) c = c / (1. + max(c - .55, 0.) * .55);
  if (pop > 0.) c += glare(gl_FragCoord.xy / dpr - page * .5, size);
  colour = vec4(pow(clamp(c, 0., 1.), vec3(1. / 2.2)), 1.);
}`;

// The page behind: two colours either side of a fold along the axle. As the
// phone turns, the page turns over with it and shows the next colour.
const PAGE_VERTEX = `#version 300 es
in vec2 at; void main() { gl_Position = vec4(at, .9999, 1.); }`;
const PAGE_FRAGMENT = `#version 300 es
precision highp float;${GLARE}
uniform vec2 page; uniform float dpr; uniform vec3 from, to, ink, inkNext; uniform vec2 centre, along, reach; uniform float over, roof;
uniform mat2 lean; uniform float size; uniform vec2 drop;
out vec4 colour;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 q = gl_FragCoord.xy / dpr - page * .5;
  vec2 d = q - centre, across = vec2(along.y, -along.x);
  float s = dot(d, across), t = dot(d, along);
  float far = length(page) * .5 + length(centre);
  float edge = far * cos(over), lift = sin(over);
  float turned = smoothstep(-.6, .6, s - edge);
  vec3 c = mix(from, to, turned);
  // the page that's turning, darker as it stands up, and the shade it throws
  float leaf = edge > 0. ? step(0., s) * step(s, edge) : step(edge, s) * step(s, 0.);
  c *= 1. - leaf * lift * .34 * (edge > 0. ? smoothstep(0., 1., s / max(edge, 1.)) * .6 + .4 : 1.);
  c *= 1. - .30 * lift * exp(-max(edge > 0. ? s - edge : edge - s, 0.) / 46.) * step(0., edge > 0. ? s - edge : edge - s);
  // the fold, and a little more light near the phone
  c *= 1. - .045 * smoothstep(-.6, .6, s) - .05 * exp(-abs(s) / 60.) * step(0., s);
  c *= 1.05 - .16 * smoothstep(.1, 1.1, length(d) / far);
  // the phone's shadow
  vec2 e = d - drop; mat2 m = lean * transpose(lean) * size * size + mat2(1., 0., 0., 1.) * 620.;
  float f = dot(e, inverse(m) * e);
  c *= 1. - .52 * exp(-pow(f * .60, 1.7));
  // the axle
  vec3 line = mix(ink, inkNext, turned);
  float on = smoothstep(1.1, .3, abs(s)) * step(reach.x, t) * step(t, reach.y);
  on = max(on, smoothstep(4.6, 3.6, length(d - along * reach.x)));
  on *= smoothstep(0., 34., page.y * .5 - roof - q.y); // fades out below the header
  c = mix(c, line, on);
  if (pop > 0.) c += glare(q, size) * .8;
  c = pow(clamp(c, 0., 1.), vec3(1. / 2.2)) + (hash(gl_FragCoord.xy) - .5) / 255.;
  colour = vec4(c, 1.);
}`;

/* ---------- Turning ---------- */

const mul = (a, b) => { // 3 x 3, by columns
  const o = new Array(9);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
  return o;
};
/** A turn of `angle` about the direction (x, y, z). */
export function about([x, y, z], angle) {
  const l = Math.hypot(x, y, z); x /= l; y /= l; z /= l;
  const c = Math.cos(angle), s = Math.sin(angle), k = 1 - c;
  return [x * x * k + c, y * x * k + z * s, z * x * k - y * s, x * y * k - z * s, y * y * k + c, z * y * k + x * s, x * z * k + y * s, y * z * k - x * s, z * z * k + c];
}
/** Where a point on the phone (millimetres) lands on the page, in CSS pixels from its middle, y up. */
export function lands(turn, [cx, cy, cz], size, [x, y, z]) {
  const X = (turn[0] * x + turn[3] * y + turn[6] * z) * size + cx, Y = (turn[1] * x + turn[4] * y + turn[7] * z) * size + cy, Z = (turn[2] * x + turn[5] * y + turn[8] * z) * size + cz;
  const w = 1 - Z / (EYE * size);
  return [X / w, Y / w];
}

const linear = (hex) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);

/* ---------- Drawing ---------- */

function program(gl, vertex, fragment, attributes) {
  const p = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "a shader didn't compile");
    gl.attachShader(p, s);
  }
  attributes.forEach((name, i) => gl.bindAttribLocation(p, i, name));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "the phone's shaders didn't link");
  const where = {};
  for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) { const { name } = gl.getActiveUniform(p, i); where[name] = gl.getUniformLocation(p, name); }
  return { p, where };
}

/**
 * Starts the phone on a canvas. Returns null where there's no WebGL2.
 * draw() takes everything about one frame; see stage.js. `alone` leaves out
 * the page behind it (design/intro/shoot.mjs takes a picture of it that way).
 */
export function startPhone(canvas, { alone = false } = {}) {
  const gl = canvas.getContext("webgl2", { alpha: alone, antialias: true, powerPreference: "low-power", preserveDrawingBuffer: alone });
  if (!gl) return null;
  const body = program(gl, BODY_VERTEX, BODY_FRAGMENT, ["at", "facing", "kind"]);
  const page = program(gl, PAGE_VERTEX, PAGE_FRAGMENT, ["at"]);

  const shape = meshes();
  const bodyArray = gl.createVertexArray();
  gl.bindVertexArray(bodyArray);
  [[shape.at, 3], [shape.facing, 3], [shape.kind, 1]].forEach(([data, n], i) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 0, 0);
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, shape.index, gl.STATIC_DRAW);
  const pageArray = gl.createVertexArray();
  gl.bindVertexArray(pageArray);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const fine = gl.getExtension("EXT_texture_filter_anisotropic");
  const picture = (source) => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([9, 9, 11, 255]));
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (fine) gl.texParameterf(gl.TEXTURE_2D, fine.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  };
  const blank = picture(null), pictures = new Map();
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);

  return {
    /** Puts a picture (300 x 650, any size) where the screen can use it. */
    load(id, source) { pictures.set(id, picture(source)); },
    has: (id) => pictures.has(id),
    draw({ width, height, dpr, turn, stand, size, screen, screenNext = screen, next = 0, lit = 1, from, to, ink, inkNext, over, along, reach, pop = 0, roof = 0 }) {
      const w = Math.round(width * dpr), h = Math.round(height * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
      const a = linear(from), b = linear(to), t = (1 - Math.cos(over)) / 2;
      const flashAt = lands(turn, stand, size, [FLASH_AT[0], FLASH_AT[1], -T / 2]);

      gl.useProgram(page.p); gl.bindVertexArray(pageArray); gl.depthMask(false);
      let u = page.where;
      gl.uniform2f(u.page, width, height); gl.uniform1f(u.dpr, dpr);
      gl.uniform3fv(u.from, a); gl.uniform3fv(u.to, b); gl.uniform3fv(u.ink, linear(ink)); gl.uniform3fv(u.inkNext, linear(inkNext));
      gl.uniform2f(u.centre, stand[0], stand[1]); gl.uniform2fv(u.along, along); gl.uniform2fv(u.reach, reach); gl.uniform1f(u.over, over);
      gl.uniformMatrix2fv(u.lean, false, [turn[0] * W / 2, turn[1] * W / 2, turn[3] * H / 2, turn[4] * H / 2]);
      gl.uniform1f(u.size, size); gl.uniform2f(u.drop, size * 8, -size * 17); gl.uniform1f(u.roof, roof);
      gl.uniform1f(u.pop, pop); gl.uniform2fv(u.burst, flashAt);
      if (!alone) gl.drawArrays(gl.TRIANGLES, 0, 3);

      gl.useProgram(body.p); gl.bindVertexArray(bodyArray); gl.depthMask(true);
      u = body.where;
      gl.uniformMatrix3fv(u.turn, false, turn); gl.uniform3fv(u.stand, stand); gl.uniform1f(u.size, size);
      gl.uniform2f(u.page, width, height); gl.uniform1f(u.eye, EYE * size);
      gl.uniform3fv(u.around, a.map((v, i) => v + (b[i] - v) * t)); gl.uniform1f(u.bright, 1); gl.uniform1f(u.dpr, dpr);
      gl.uniform1f(u.pop, pop); gl.uniform2fv(u.burst, flashAt);
      gl.uniform1f(u.next, next); gl.uniform1f(u.lit, lit);
      [[screen, u.screen, 0], [screenNext, u.screenNext, 1]].forEach(([id, spot, unit]) => {
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, pictures.get(id) || blank); gl.uniform1i(spot, unit);
      });
      gl.drawElements(gl.TRIANGLES, shape.index.length, gl.UNSIGNED_SHORT, 0);
    },
    /** Gives the graphics memory back. */
    stop() { gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}

/** The way the phone is standing: turned `angle` about the axle, from a resting tilt of `yaw` and `pitch`. */
export const standing = (along, angle, yaw, pitch, roll = 0) => mul(about([along[0], along[1], 0], angle), mul(about([0, 0, 1], roll), mul(about([0, 1, 0], yaw), about([1, 0, 0], pitch))));
