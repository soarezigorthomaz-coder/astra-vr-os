'use strict';

const T = window.THREE;
const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const RIG_H = 1.6;
const MAX_WINDOWS = 8;
const KEY = 'astravr_v50';
const TASKS_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const FONT = 'system-ui,-apple-system,Roboto,"Segoe UI",sans-serif';
const YT_APIS = [
  ['piped', 'https://api.piped.private.coffee'], ['piped', 'https://pipedapi.ducks.party'], ['piped', 'https://pipedapi.kavin.rocks'],
  ['inv', 'https://inv.nadeko.net'], ['inv', 'https://vid.puffyan.us']
];
const YT_CATS = [
  ['Música', [['dQw4w9WgXcQ', 'Rick Astley: Never Gonna Give You Up'], ['9bZkp7q19f0', 'PSY: Gangnam Style'], ['kJQP7kiw5Fk', 'Luis Fonsi: Despacito']]],
  ['Games VR', [['O2W0N3uKXmo', 'Half-Life: Alyx (anúncio)'], ['r5qZ9Fpq2fk', 'Half-Life: Alyx (gameplay 1)'], ['LTLotwKpLgk', 'Half-Life: Alyx (gameplay 2)'], ['yJ6gXWm6HwU', 'Half-Life: Alyx (gameplay 3)']]],
  ['Natureza', [['LXb3EKWsInQ', 'Costa Rica em 4K']]],
  ['Tech', [['M7lc1UVf-VE', 'YouTube Developers: player'], ['aqz-KE-bpKQ', 'Big Buck Bunny (Blender)']]]
].map(([n, l]) => [n, l.map(([id, title]) => ({ id, title }))]);
const DEF_BROWSER = 'Digite um tema e toque em Buscar (Wikipédia em português).';
const VID = { x: 40, y: 104, w: 944, h: 531 };
const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[17,18],[18,19],[19,20],[0,17]];
const PINCH_IN = 0.30;   /* ratio: thumb-index distance / palm size */
const PINCH_OUT = 0.45;
const UI_SCALE = 1.25;
const HAND_DWELL = 1.0;
const HAND_LERP = 0.55;
const HAND_SEEN_MS = 600;
const GAZE_AFTER_MS = 5000;
const MODEL_LOAD_LIMIT_MS = 20000;
const HAND_CENTER_Y = -0.25;
const DOCK_W = 1.5 * UI_SCALE;

/* ---------- settings (saved automatically) ---------- */
const DEFAULTS = { ipd: 0.064, zoom: 1.0, winH: 1.85, winDist: 1.95, fov: 90, reach: 1.4, pr: 0.85, fps: 60, mirror: false, lens: 0, handX: 0, handY: 0, handZ: 0.85, handScale: 1.0, gazeForced: false, eye: 'L', env: 1, hands2: false };
/* options offered in Settings. Resolution is fixed to these steps; lens 0 = direct render (no RenderTarget, no lens pass) */
const PR_OPTS = [0.65, 0.85, 1.0, 1.25];
const LENS_OPTS = [0, 0.15, 0.25];
const S = Object.assign({}, DEFAULTS);
try { Object.assign(S, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) {}
if (S.fps !== 60 && S.fps !== 72) S.fps = 60;
if (PR_OPTS.indexOf(S.pr) < 0) S.pr = 0.85;
if (LENS_OPTS.indexOf(S.lens) < 0) S.lens = 0;
function saveS() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }

const $ = id => document.getElementById(id);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

let toastTimer = 0;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}
function showCamNote(msg) { const el = $('camnote'); el.textContent = msg; el.classList.add('show'); }
function hideCamNote() { $('camnote').classList.remove('show'); }

/* ---------- canvas drawing helpers ---------- */
function setFont(c, size) { c.font = `700 ${Math.max(36, size)}px ${FONT}`; }
function text(c, t, x, y, size, color, weight = 500, align = 'left') {
  setFont(c, size, weight);
  c.fillStyle = color.startsWith('rgba(255') || color === '#f2f5ff' ? '#ffffff' : color;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(t, x, y);
}
function fit(c, t, maxW, size, weight = 500) {
  setFont(c, size, weight);
  if (c.measureText(t).width <= maxW) return t;
  let s = t;
  while (s.length > 1 && c.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}
function wrap(c, txt, maxW, size) {
  setFont(c, size, 400);
  const out = [];
  for (const para of String(txt).split('\n')) {
    if (!para.trim()) { out.push(''); continue; }
    let line = '';
    for (const word of para.split(/\s+/)) {
      const test = line ? line + ' ' + word : word;
      if (c.measureText(test).width > maxW && line) { out.push(line); line = word; }
      else line = test;
    }
    if (line) out.push(line);
  }
  return out;
}
function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.lineTo(x + w - r, y);
  c.quadraticCurveTo(x + w, y, x + w, y + r);
  c.lineTo(x + w, y + h - r);
  c.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  c.lineTo(x + r, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - r);
  c.lineTo(x, y + r);
  c.quadraticCurveTo(x, y, x + r, y);
  c.closePath();
}
function glass(c, w, h) {
  rr(c, 8, 8, w - 16, h - 16, 48);
  c.fillStyle = 'rgba(16,18,24,0.84)';
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = 'rgba(255,255,255,0.12)';
  c.stroke();
}
function btn(p, o) {
  const c = p.ctx, hv = p.hover === o.id;
  rr(c, o.x, o.y, o.w, o.h, Math.min(32, o.h / 2));
  c.fillStyle = o.active ? '#1877f2' : (hv ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.09)');
  c.fill();
  const label = (o.icon ? o.icon + ' ' : '') + o.label, size = o.size || 30;
  text(c, fit(c, label, o.w - 16, size, 600), o.x + o.w / 2, o.y + o.h / 2, size, '#ffffff', 600, 'center');
  if (o.action) p.region({ id: o.id, x: o.x, y: o.y, w: o.w, h: o.h, dwell: o.dwell || 1.2, repeat: !!o.repeat, needsTap: !!o.needsTap, action: o.action });
}

/* ---------- UI panel: canvas texture on a plane with clickable regions ---------- */
class Panel {
  constructor(opts) {
    this.id = opts.id;
    this.W = opts.W;
    this.H = opts.H;
    this.pxW = opts.pxW;
    this.pxH = opts.pxH;
    this.build = opts.build;
    this.regions = [];
    this.hover = null;
    this.dirty = true;
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.pxW;
    this.canvas.height = this.pxH;
    this.ctx = this.canvas.getContext('2d');
    this.tex = new T.CanvasTexture(this.canvas);
    this.tex.generateMipmaps = false;
    this.tex.minFilter = T.LinearFilter;
    this.tex.magFilter = T.LinearFilter;
    this.mat = new T.MeshBasicMaterial({ map: this.tex, transparent: true, depthWrite: false, fog: false });
    this.mesh = new T.Mesh(new T.PlaneGeometry(this.W, this.H), this.mat);
    this.mesh.userData.panel = this;
    this.group = new T.Group();
    this.group.add(this.mesh);
  }
  region(r) { this.regions.push(r); }
  regionAt(px, py) {
    for (let i = this.regions.length - 1; i >= 0; i--) {
      const r = this.regions[i];
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) return r;
    }
    return null;
  }
  invalidate() { this.dirty = true; }
  render() {
    if (!this.dirty) return;
    this.dirty = false;
    this.regions.length = 0;
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.pxW, this.pxH);
    this.build(this);
    this.tex.needsUpdate = true;
  }
  dispose() {
    this.tex.dispose();
    this.mat.dispose();
    this.mesh.geometry.dispose();
  }
}

/* ---------- WebGL renderer + scene ---------- */
const canvas = $('vr');
const renderer = new T.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(S.pr);
renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor(0x05060d, 1);

const scene = new T.Scene();

const ENV_NAMES = ['Espaço Estrelado', 'Montanhas Sunset', 'Grade Cyberpunk'];
const ENV_VS = 'varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const ENV_FS = [
`precision highp float; varying vec3 vD;
float h(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float st(vec3 d, float n, float t){ vec3 p = d * n, c = floor(p); if (h(c) < t) return 0.0;
  vec3 o = c + 0.5 + (vec3(h(c + 1.3), h(c + 2.7), h(c + 4.1)) - 0.5) * 0.5;
  return smoothstep(0.16, 0.0, length(p - o)) * (0.4 + 0.6 * h(c + 9.0)); }
void main(){ vec3 d = normalize(vD);
  float a = 0.5 + 0.5 * sin(d.x * 3.0 + sin(d.y * 4.0 + 1.0) * 2.0), b = 0.5 + 0.5 * sin(d.z * 4.0 - d.y * 3.0 + 2.0);
  vec3 c = mix(vec3(0.01, 0.012, 0.04), vec3(0.05, 0.03, 0.14), a * b) + vec3(0.02, 0.09, 0.12) * pow(b, 3.0) * a;
  c += vec3(0.9, 0.95, 1.0) * (st(d, 38.0, 0.8) + st(d, 80.0, 0.9) * 0.7);
  gl_FragColor = vec4(c, 1.0); }`,
`precision mediump float; varying vec3 vD;
void main(){ vec3 d = normalize(vD); float y = d.y, a = atan(d.x, -d.z);
  vec3 c = mix(vec3(1.0, 0.72, 0.45), vec3(0.55, 0.28, 0.5), smoothstep(0.0, 0.25, y));
  c = mix(c, vec3(0.04, 0.06, 0.2), smoothstep(0.15, 0.9, y));
  float s = max(dot(d, normalize(vec3(0.0, 0.07, -1.0))), 0.0);
  c += vec3(1.0, 0.6, 0.3) * pow(s, 40.0) * 0.8 + vec3(1.0, 0.95, 0.8) * smoothstep(0.9985, 0.9992, s);
  float h1 = 0.07 + 0.05 * abs(sin(a * 3.0 + 1.0)) + 0.03 * sin(a * 7.0 + 2.0) + 0.01 * sin(a * 19.0);
  float h2 = 0.03 + 0.04 * abs(sin(a * 5.0 + 2.6)) + 0.015 * sin(a * 13.0);
  float h3 = 0.005 + 0.02 * abs(sin(a * 9.0 + 4.0)) + 0.006 * sin(a * 23.0);
  c = mix(c, vec3(0.36, 0.23, 0.43), smoothstep(0.003, -0.003, y - h1));
  c = mix(c, vec3(0.2, 0.14, 0.31), smoothstep(0.003, -0.003, y - h2));
  c = mix(c, vec3(0.07, 0.06, 0.14), smoothstep(0.003, -0.003, y - h3));
  c = mix(c, vec3(0.03, 0.03, 0.07), smoothstep(0.0, -0.15, y));
  gl_FragColor = vec4(c, 1.0); }`,
`precision mediump float; varying vec3 vD;
void main(){ vec3 d = normalize(vD); float y = d.y, a = atan(d.x, -d.z);
  vec3 c = mix(vec3(1.0, 0.2, 0.65), vec3(0.1, 0.02, 0.25), smoothstep(0.0, 0.5, y));
  c = mix(c, vec3(0.02, 0.0, 0.06), smoothstep(0.4, 1.0, y));
  float u = a / 6.2831853 * 24.0, col = mod(floor(u), 24.0), cx = fract(u);
  float bh = 0.03 + 0.11 * fract(sin(col * 91.7) * 437.5);
  float bm = step(y, bh) * step(0.06, cx) * step(cx, 0.94) * step(0.0, y);
  c = mix(c, vec3(0.03, 0.01, 0.09), bm) + vec3(0.0, 0.9, 1.0) * bm * smoothstep(0.006, 0.0, abs(y - bh));
  if (y < 0.0) { float t = 1.6 / -y; vec2 q = abs(fract(d.xz * t * 0.5) - 0.5);
    float g = 1.0 - smoothstep(0.0, 0.012 + 0.004 * t, min(q.x, q.y)), f = exp(-t * 0.035);
    c = mix(vec3(0.02, 0.0, 0.06), vec3(0.5, 0.0, 0.45), f * 0.4) + vec3(0.1, 0.9, 1.0) * g * f; }
  gl_FragColor = vec4(c, 1.0); }`
];
const envMats = [];
const sky = new T.Mesh(new T.SphereGeometry(50, 16, 8), new T.MeshBasicMaterial());
sky.position.set(0, RIG_H, 0);
sky.renderOrder = -10;
sky.frustumCulled = false;
scene.add(sky);
/* each theme compiles only the first time it is used; nothing is painted or uploaded per frame */
function applyEnv() {
  sky.material = envMats[S.env] || (envMats[S.env] = new T.ShaderMaterial({ vertexShader: ENV_VS, fragmentShader: ENV_FS[S.env], side: T.BackSide, depthWrite: false, depthTest: false }));
}
applyEnv();
function nextEnv() {
  S.env = (S.env + 1) % ENV_NAMES.length;
  saveS(); applyEnv(); dock.invalidate(); refreshSettings();
  toast(ENV_NAMES[S.env]);
}

/* rear camera: passthrough wall AND hand tracker input */
const ptVideo = document.createElement('video');
ptVideo.setAttribute('playsinline', '');
ptVideo.setAttribute('webkit-playsinline', '');
ptVideo.muted = true;
ptVideo.autoplay = true;
ptVideo.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
document.body.appendChild(ptVideo);
let camOk = false;
let camErr = false;
let ptStream = null;

/* hidden 320x180 canvas: the only thing the hand tracker sees. The camera is never drawn on screen. */
const handCanvas = document.createElement('canvas');
handCanvas.width = 320;
handCanvas.height = 180;
const handCtx = handCanvas.getContext('2d');

/* ---------- CSS3D scenes: one per eye, so YouTube plays inside the goggles ---------- */
const cssSceneL = new T.Scene();
const cssSceneR = new T.Scene();
const cssL = new T.CSS3DRenderer();
const cssR = new T.CSS3DRenderer();
$('eyeL').appendChild(cssL.domElement);
$('eyeR').appendChild(cssR.domElement);

/* ---------- lens correction (barrel pre-distortion for VR Box lenses) ---------- */
/* no mipmaps, no stencil. depthBuffer stays on: the hand depth pre-pass depends on it */
const RT_OPTS = { minFilter: T.LinearFilter, magFilter: T.LinearFilter, generateMipmaps: false, depthBuffer: true, stencilBuffer: false };
const rtL = new T.WebGLRenderTarget(1, 1, RT_OPTS);
const rtR = new T.WebGLRenderTarget(1, 1, RT_OPTS);
const quadScene = new T.Scene();
const quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const lensMat = new T.ShaderMaterial({
  uniforms: { tL: { value: rtL.texture }, tR: { value: rtR.texture }, k: { value: S.lens }, off: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: [
    'precision mediump float;',
    'uniform sampler2D tL;',
    'uniform sampler2D tR;',
    'uniform float k;',
    'uniform float off;',
    'varying vec2 vUv;',
    'void main(){',
    '  bool left = vUv.x < 0.5;',
    '  vec2 e = left ? vec2(vUv.x * 2.0, vUv.y) : vec2((vUv.x - 0.5) * 2.0, vUv.y);',
    '  vec2 c = e * 2.0 - 1.0;',
    '  float r2 = dot(c, c);',
    '  vec2 d = c * (1.0 + k * r2);',
    '  vec2 s = d * 0.5 + 0.5;',
    '  s.x += left ? off : -off;',
    '  if (s.x < 0.0 || s.x > 1.0 || s.y < 0.0 || s.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }',
    '  vec4 col;',
    '  if (left) { col = texture2D(tL, s); } else { col = texture2D(tR, s); }',
    '  gl_FragColor = col;',
    '}'
  ].join('\n'),
  depthTest: false,
  depthWrite: false
});
quadScene.add(new T.Mesh(new T.PlaneGeometry(2, 2), lensMat));

/* ---------- head tracking + stereo cameras ---------- */
const camL = new T.PerspectiveCamera(80, 1, 0.05, 300);
const camR = new T.PerspectiveCamera(80, 1, 0.05, 300);
/* the two eyes, in a fixed list reused every frame (no per-frame array literals) */
const EYES = [{ k: 'L', cam: camL }, { k: 'R', cam: camR }];
const headPos = new T.Vector3(0, RIG_H, 0);
const headQuat = new T.Quaternion();
const fwd = new T.Vector3(0, 0, -1);
const sensorQuat = new T.Quaternion();
const yawOffset = new T.Quaternion();
const yawQ = new T.Quaternion();
const zee = new T.Vector3(0, 0, 1);
const Yaxis = new T.Vector3(0, 1, 0);
const eul = new T.Euler();
const q0 = new T.Quaternion();
const q1 = new T.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
const eyeOff = new T.Vector3();
const tmpA = new T.Vector3();
const tmpD = new T.Vector3();
const tmpH = new T.Vector3();
let sensorOn = false;
let yawInit = false;
let fbYaw = 0;
let fbPitch = 0;

function screenAngle() {
  const a = (screen.orientation && typeof screen.orientation.angle === 'number')
    ? screen.orientation.angle
    : (window.orientation || 0);
  return a * DEG;
}

window.addEventListener('deviceorientation', e => {
  if (e.alpha == null && e.beta == null) return;
  sensorOn = true;
  eul.set((e.beta || 0) * DEG, (e.alpha || 0) * DEG, -(e.gamma || 0) * DEG, 'YXZ');
  sensorQuat.setFromEuler(eul);
  sensorQuat.multiply(q1);
  sensorQuat.multiply(q0.setFromAxisAngle(zee, -screenAngle()));
  if (!yawInit) { yawInit = true; recenterYaw(); }
});

function recenterYaw() {
  if (sensorOn) {
    const f = new T.Vector3(0, 0, -1).applyQuaternion(sensorQuat);
    yawOffset.setFromAxisAngle(Yaxis, Math.atan2(f.x, -f.z));
  } else {
    fbYaw = 0;
    fbPitch = 0;
  }
}

function updateHead() {
  if (sensorOn) headQuat.copy(yawOffset).multiply(sensorQuat);
  else headQuat.setFromEuler(eul.set(fbPitch, fbYaw, 0, 'YXZ'));
  fwd.set(0, 0, -1).applyQuaternion(headQuat);
  yawQ.setFromAxisAngle(Yaxis, -Math.atan2(fwd.x, -fwd.z));
}

function updateCameras() {
  const h = S.ipd / 2;
  eyeOff.set(-h, 0, 0).applyQuaternion(headQuat);
  camL.position.copy(headPos).add(eyeOff);
  camL.quaternion.copy(headQuat);
  camL.updateMatrixWorld();
  eyeOff.set(h, 0, 0).applyQuaternion(headQuat);
  camR.position.copy(headPos).add(eyeOff);
  camR.quaternion.copy(headQuat);
  camR.updateMatrixWorld();
}

/* window split for the direct path, set in onResize */
let halfW = 1, eyeShift = 0;
function onResize() {
  renderer.setPixelRatio(S.pr);
  camL.fov = camR.fov = S.fov;
  const pr = renderer.getPixelRatio();
  renderer.setSize(innerWidth, innerHeight);
  const half = innerWidth / 2;
  cssL.setSize(half, innerHeight);
  cssR.setSize(half, innerHeight);
  const a = half / innerHeight;
  camL.aspect = a;
  camR.aspect = a;
  camL.updateProjectionMatrix();
  camR.updateProjectionMatrix();
  const ew = Math.max(1, Math.floor(innerWidth * pr / 2));
  const eh = Math.max(1, Math.floor(innerHeight * pr));
  rtL.setSize(ew, eh);
  rtR.setSize(ew, eh);
  const off = (S.ipd - 0.064) * 4;
  lensMat.uniforms.off.value = off;
  halfW = Math.floor(innerWidth / 2);
  eyeShift = off * halfW;
  cssL.domElement.style.transform = `translateX(${-off * half}px)`;
  cssR.domElement.style.transform = `translateX(${off * half}px)`;
  checkOrientation();
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(onResize, 200));
onResize();

function checkOrientation() {
  const portrait = innerHeight > innerWidth;
  $('rotate').classList.toggle('show', document.body.classList.contains('vr') && portrait);
}

let cinema = null;
function findCinema() {
  return windows.find(w => w.view === 'player' && w.playing && w.inView && (w.css || w.media)) || null;
}
const hiddenArr = [], keepArr = [], cinemaArr = [], rayList = [];
/* lens 0: both eyes straight into the default framebuffer, one scissored half each. No RenderTarget, no lens pass. */
function renderDirect() {
  const W = innerWidth, H = innerHeight;
  renderer.setRenderTarget(null);
  renderer.setScissorTest(true);
  /* eyeShift reproduces the IPD correction the lens pass applied: content moves left on the left eye, right on the right */
  renderer.setScissor(0, 0, halfW, H);
  renderer.setViewport(-eyeShift, 0, halfW, H);
  renderer.render(scene, camL);
  renderer.setScissor(halfW, 0, W - halfW, H);
  renderer.setViewport(halfW + eyeShift, 0, W - halfW, H);
  renderer.render(scene, camR);
  renderer.setScissorTest(false);
  renderer.setViewport(0, 0, W, H);
}

function renderFrame() {
  hiddenArr.length = 0;
  if (cinema) {
    keepArr.length = 0;
    keepArr.push(cinema.group, handGroup, gazePtr.cursor, hands[0].cursor, hands[0].laser, hands[1].cursor, hands[1].laser);
    for (let i = 0; i < scene.children.length; i++) { const o = scene.children[i]; if (o.visible && keepArr.indexOf(o) < 0) { o.visible = false; hiddenArr.push(o); } }
  }
  if (S.lens > 0) {
    renderer.setRenderTarget(rtL);
    renderer.render(scene, camL);
    renderer.setRenderTarget(rtR);
    renderer.render(scene, camR);
    renderer.setRenderTarget(null);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    lensMat.uniforms.k.value = S.lens;
    renderer.render(quadScene, quadCam);
  } else {
    renderDirect();
  }
  for (let i = 0; i < hiddenArr.length; i++) hiddenArr[i].visible = true;
  /* the CSS3D layer is touched only while a YouTube player is open and visible */
  let anyPlayer = false;
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (!w.css) continue;
    const show = w.view === 'player' && w.inView;
    const v = show ? 'visible' : 'hidden';
    if (w.cssVis !== v) { w.cssVis = v; w.css.L.el.style.visibility = v; w.css.R.el.style.visibility = v; }
    if (show) { syncPlayer(w); anyPlayer = true; }
  }
  if (anyPlayer) { cssL.render(cssSceneL, camL); cssR.render(cssSceneR, camR); }
}

const frustum = new T.Frustum(), projM = new T.Matrix4(), sphere = new T.Sphere();
function cullWindows() {
  for (let i = 0; i < windows.length; i++) windows[i].inView = false;
  for (let e = 0; e < EYES.length; e++) {
    const cam = EYES[e].cam;
    frustum.setFromProjectionMatrix(projM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    for (let i = 0; i < windows.length; i++) {
      const w = windows[i];
      sphere.center.copy(w.group.position);
      /* extra radius covers the keyboard below the window */
      sphere.radius = Math.hypot(w.W, w.H) / 2 * w.group.scale.x * (w.kbOpen ? 2 : 1);
      w.inView = w.inView || frustum.intersectsSphere(sphere);
    }
  }
}

function faceRig(g) {
  g.rotation.y = Math.atan2(headPos.x - g.position.x, headPos.z - g.position.z);
}

const EYE_FOV_HALF_TAN = Math.tan(40 * DEG);
function camAspect() {
  return ptVideo.videoWidth && ptVideo.videoHeight ? ptVideo.videoWidth / ptVideo.videoHeight : 16 / 9;
}

