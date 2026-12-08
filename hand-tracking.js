'use strict';
/* ---------- hand tracking (HandLandmarker, GPU) ----------
   Own timer at up to 30 FPS, separate from the 3D loop. detectForVideo is synchronous. */
let handsObj = null, handsLoading = false, handsReady = false, handsLoadErr = false;
let lastVideoTime = -1, firstSentAt = 0, resultsSeen = false, lastHandSeen = 0, sendErrors = 0;
let mode = 'gaze', lastModeLabel = '', lastStatusKey = '';
/* One-Euro: strong smoothing when still, quick response when moving */
const lowpass = (cut, dt) => 1 / (1 + 1 / (TAU * cut * dt));
function oneEuro(minCut, beta) {
  let x = 0, dx = 0;
  return (v, dt, reset) => {
    if (reset) { x = v; dx = 0; return v; }
    dx += lowpass(2.5, dt) * ((v - x) / dt - dx);
    x += lowpass(minCut + beta * Math.abs(dx), dt) * (v - x);
    return x;
  };
}
function makeCursor() {
  const cursor = new T.Group();
  const dotMat = new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthTest: false, fog: false });
  const dot = new T.Mesh(new T.SphereGeometry(0.009, 10, 8), dotMat);
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const tex = new T.CanvasTexture(cv);
  const ring = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false, fog: false }));
  ring.scale.set(0.12, 0.12, 1); ring.visible = false;
  dot.renderOrder = 21; ring.renderOrder = 22;
  cursor.add(dot, ring); cursor.visible = false; scene.add(cursor);
  return { cursor, dotMat, cv, tex, ring, step: -1 };
}
function makePointer(isHand) {
  const p = Object.assign(makeCursor(), { isHand, dir: new T.Vector3(0, 0, -1), end: new T.Vector3(), key: null, hit: null, t: 0, fired: false, stick: null, stickAt: 0, lastGrab: null, lastGrabAt: 0, pinched: false, edge: 0 });
  if (!isHand) return p;
  p.sm = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  p.filters = p.sm.map(() => ({ x: oneEuro(2.0, 35), y: oneEuro(2.0, 35), z: oneEuro(2.0, 35) }));
  p.seen = -1e9; p.on = false;
  /* velocity per landmark, from consecutive detections; psm = position extrapolated to the current frame */
  p.vel = p.sm.map(() => ({ x: 0, y: 0, z: 0 }));
  p.psm = p.sm.map(() => ({ x: 0.5, y: 0.5, z: 0 }));
  p.local = p.sm.map(() => new T.Vector3());
  p.joints = p.sm.map(() => new T.Vector3());
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3));
  p.laser = new T.Line(g, new T.LineBasicMaterial({ color: 0x8cc8ff, transparent: true, opacity: 0.4, depthWrite: false, fog: false }));
  p.laser.frustumCulled = false; p.laser.visible = false; scene.add(p.laser);
  return p;
}
const hands = [makePointer(true), makePointer(true)];   /* 0 = Left, 1 = Right */
const gazePtr = makePointer(false);

function onHand(h, lm, now) {
  const reset = now - h.seen > HAND_SEEN_MS;
  const dt = clamp((now - h.seen) / 1000, 0.001, 0.15);
  for (let i = 0; i < 21; i++) {
    const s = h.sm[i], v = h.vel[i], ox = s.x, oy = s.y, oz = s.z;
    for (const k of ['x', 'y', 'z']) s[k] = h.filters[i][k](lm[i][k] || 0, dt, reset);
    if (reset) { v.x = v.y = v.z = 0; continue; }
    /* smoothed velocity (units per second) */
    v.x = 0.6 * v.x + 0.4 * (s.x - ox) / dt;
    v.y = 0.6 * v.y + 0.4 * (s.y - oy) / dt;
    v.z = 0.6 * v.z + 0.4 * (s.z - oz) / dt;
  }
  h.seen = lastHandSeen = now;
  const s = h.sm, A = 16 / 9, size = Math.hypot((s[0].x - s[9].x) * A, s[0].y - s[9].y) || 0.1;
  const d = Math.hypot((s[4].x - s[8].x) * A, s[4].y - s[8].y) / size, was = h.pinched;
  h.pinched = was ? d < PINCH_OUT : d < PINCH_IN;
  if (h.pinched !== was) h.edge = h.pinched ? 1 : -1;
}
/* Slot = handedness + distance to where that palm was heading. */
const PALM = [0, 5, 9, 13, 17];
const palm = pts => PALM.reduce((a, i) => ({ x: a.x + pts[i].x / 5, y: a.y + pts[i].y / 5 }), { x: 0, y: 0 });
function assignHands(res, now) {
  const sides = res.handednesses || res.handedness || [];
  let list = (res.landmarks || []).slice(0, 2).map((pts, n) => {
    const s = sides[n] && sides[n][0] || {};
    return { pts, c: palm(pts), side: s.categoryName === 'Right' ? 1 : 0, score: s.score || 0 };
  });
  if (!list.length) return;
  /* the same real hand reported twice */
  if (list.length === 2 && list[0].pts.reduce((a, p, i) => a + Math.hypot(p.x - list[1].pts[i].x, p.y - list[1].pts[i].y), 0) / 21 < 0.035)
    list = [list[0].score >= list[1].score ? list[0] : list[1]];
  const recent = h => now - h.seen < HAND_SEEN_MS && h.c;
  const cost = (d, s) => {
    const h = hands[s], label = d.side === s ? 0 : (recent(h) ? 0.05 : 0.12) * d.score;
    if (!recent(h)) return 0.3 + label;
    const k = Math.min(now - h.seen, 80);
    return Math.hypot(d.c.x - h.c.x - h.vx * k, d.c.y - h.c.y - h.vy * k) + label;
  };
  let pairs;
  if (list.length === 1) pairs = [[list[0], cost(list[0], 0) <= cost(list[0], 1) ? 0 : 1]];
  else {
    const straight = cost(list[0], 0) + cost(list[1], 1) <= cost(list[0], 1) + cost(list[1], 0);
    pairs = [[list[0], straight ? 0 : 1], [list[1], straight ? 1 : 0]];
  }
  for (const [d, s] of pairs) {
    const h = hands[s];
    const jump = recent(h) ? Math.hypot(d.c.x - h.c.x, d.c.y - h.c.y) : 0;
    /* a single-frame teleport is ignored; a persistent one is accepted and snapped */
    if (jump > 0.3 && !h.skipped) { h.skipped = true; continue; }
    h.skipped = false;
    const dt = Math.max(1, now - h.seen);
    h.vx = recent(h) && jump < 0.3 ? (d.c.x - h.c.x) / dt : 0;
    h.vy = recent(h) && jump < 0.3 ? (d.c.y - h.c.y) / dt : 0;
    if (jump > 0.3) { h.seen = -1e9; h.shown = false; }
    h.c = d.c;
    onHand(h, d.pts, now);
  }
}

/* HandLandmarker on the main thread with the GPU delegate. CPU only if the GPU refuses. */
const HAND_OPTS = { runningMode: 'VIDEO', numHands: S.hands2 ? 2 : 1, minHandDetectionConfidence: 0.35, minHandPresenceConfidence: 0.25, minTrackingConfidence: 0.25 };
let sentAt = 0, aiCount = 0, aiMs = 0, aiDelegate = '...';

async function applyHands() {
  const n = S.hands2 ? 2 : 1;
  HAND_OPTS.numHands = n;
  if (handsObj) await handsObj.setOptions({ numHands: n });
}
/* ---------- local files (works on http(s) and file://) ---------- */
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => { s.remove(); res(); };
    s.onerror = () => { s.remove(); rej(new Error('Falta ' + src)); };
    document.head.appendChild(s);
  });
}
function readXhr(path) {
  return new Promise((res, rej) => {
    const x = new XMLHttpRequest();
    x.open('GET', path);
    x.responseType = 'arraybuffer';
    x.onload = () => (x.status === 200 || x.status === 0) && x.response && x.response.byteLength ? res(x.response) : rej(new Error('Falta ' + path));
    x.onerror = () => rej(new Error('Leitura bloqueada: ' + path));
    x.send();
  });
}
async function readLocal(path) {
  try { return await readXhr(path); }
  catch (e) {
    const r = await fetch(path);
    if (!r.ok) throw e;
    return r.arrayBuffer();
  }
}
/* binary with a last-resort fallback: base64 inside a <script>, created by the ZIP generator */
async function readBinary(path, fallbackJs) {
  try { return new Uint8Array(await readLocal(path)); }
  catch (e) {
    await loadScript(fallbackJs);
    const b64 = window.ASTRA_BIN && window.ASTRA_BIN[path];
    if (!b64) throw e;
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    delete window.ASTRA_BIN[path];
    return out;
  }
}
/* turns the official CommonJS bundle into an isolated classic script (no ES modules) */
function wrapVision(src) {
  if (src.startsWith('/*astra*/')) return src;
  return "/*astra*/(function(){'use strict';var module={exports:{}},exports=module.exports;\n" + src + "\n;window.AstraVision=module.exports;})();";
}
async function loadVision() {
  if (window.AstraVision) return window.AstraVision;
  let src = null;
  try { src = new TextDecoder().decode(await readLocal('mediapipe/vision_bundle.js')); } catch (e) {}
  if (src === null) await loadScript('mediapipe/vision_bundle.js');
  else new Function(wrapVision(src))();
  if (!window.AstraVision) throw new Error('vision_bundle.js inválido');
  return window.AstraVision;
}
async function initHands() {
  if (handsReady || handsLoading) return;
  handsLoading = true; handsLoadErr = false;
  try {
    const lib = await loadVision();
    let simd = true;
    try { simd = await lib.FilesetResolver.isSimdSupported(); } catch (e) {}
    const base = 'mediapipe/wasm/vision_wasm_' + (simd ? '' : 'nosimd_') + 'internal';
    const wasm = await readBinary(base + '.wasm', 'mediapipe/wasm_bin.js');
    const model = await readBinary('mediapipe/hand_landmarker.task', 'mediapipe/model_bin.js');
    const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
    const make = async delegate => {
      /* plain <script> works on file://; MediaPipe consumes ModuleFactory on each creation */
      await loadScript(base + '.js');
      return lib.HandLandmarker.createFromOptions(
        { wasmLoaderPath: 'data:text/javascript,', wasmBinaryPath: wasmUrl },
        Object.assign({ baseOptions: { modelAssetBuffer: model, delegate } }, HAND_OPTS));
    };
    try { handsObj = await make('GPU'); aiDelegate = 'GPU'; }
    catch (e) { console.warn('GPU indisponível', e); handsObj = await make('CPU'); aiDelegate = 'CPU'; }
    await applyHands();
    handsReady = true;
    lastHandSeen = performance.now() - HAND_SEEN_MS - 1;
  } catch (e) { handsLoadErr = true; console.error(e);
    const box = $('okbox'); box.className = 'msg warn show'; box.textContent = 'Mãos: ' + (e.message || e);
  }
  handsLoading = false;
}

function pumpHands() {
  const now = performance.now();
  if (!handsReady || !camOk || ptVideo.readyState < 2 || document.hidden) return;
  if (ptVideo.currentTime === lastVideoTime) return;
  /* 30 FPS with hands (28 ms tolerates camera jitter); 10 FPS after 2 s with none */
  if (now - sentAt < (now - lastHandSeen > 2000 ? 100 : 28)) return;
  lastVideoTime = ptVideo.currentTime;
  sentAt = now;
  if (!firstSentAt) firstSentAt = now;
  handCtx.drawImage(ptVideo, 0, 0, 320, 180);
  try {
    const res = handsObj.detectForVideo(handCanvas, now);
    aiMs += performance.now() - now;
    aiCount++;
    resultsSeen = true; sendErrors = 0;
    assignHands(res, performance.now());
  } catch (e) { sendErrors++; console.error(e); }
}
let rvfcAt = 0;
function onCameraFrame() {
  rvfcAt = performance.now();
  pumpHands();
  ptVideo.requestVideoFrameCallback(onCameraFrame);
}

/* Passes the status to both eye badges. Only touches the DOM when the status changes. */
function updateHandStatus(now) {
  let kind, label;
  if (!camOk) {
    if (camErr) { kind = 'err'; label = 'Câmera: sem permissão'; }
    else { kind = 'off'; label = 'Câmera: desligada'; }
  } else if (ptVideo.readyState < 2) {
    kind = 'warn'; label = 'Câmera: iniciando…';
  } else if (handsLoadErr || sendErrors > 5) {
    kind = 'err'; label = 'Mão: erro no rastreio';
  } else if (!resultsSeen) {
    if (firstSentAt && now - firstSentAt > MODEL_LOAD_LIMIT_MS) { kind = 'err'; label = 'Mão: modelo não respondeu'; }
    else { kind = 'warn'; label = 'Mão: carregando modelo…'; }
  } else if (now - lastHandSeen < HAND_SEEN_MS) {
    kind = 'ok'; label = hands[1].on ? 'Mão: Direita' : 'Mão: Esquerda';
  } else {
    kind = 'warn'; label = 'Mão: Procurando…';
  }
  const key = kind + label;
  if (key === lastStatusKey) return;
  lastStatusKey = key;
  for (const id of ['hstatL', 'hstatR']) {
    const el = $(id);
    el.className = 'hstat ' + kind;
    el.textContent = label;
  }
}

/* Hand: translucent capsules + joint spheres (instanced), with a depth pre-pass so
   overlapping parts look like one smooth surface. */
const HAND_DEPTH = 0.85;
const LINKS = BONES.concat([[0, 9], [0, 13]]);
const JR = [1.5,1.35,1.15,1,0.85, 1.25,1.05,0.95,0.82, 1.25,1.08,0.97,0.84, 1.2,1.03,0.93,0.82, 1.1,0.92,0.84,0.76];
const handMat = new T.ShaderMaterial({
  
  vertexShader: `attribute float aPinch; varying float vP; varying vec3 vN; varying vec3 vV;
    void main(){
      mat4 m = modelMatrix;
      #ifdef USE_INSTANCING
      m = m * instanceMatrix;
      #endif
      vP = aPinch;
      vec4 w = m * vec4(position, 1.0);
      vN = mat3(m) * normal; vV = cameraPosition - w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `varying float vP; varying vec3 vN; varying vec3 vV;
    void main(){
      float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0);
      vec3 tint = mix(vec3(0.62, 0.82, 1.0), vec3(0.18, 0.52, 1.0), vP);
      gl_FragColor = vec4(mix(tint, vec3(1.0), f), 0.30 + 0.56 * f);
    }`,
  transparent: true, depthWrite: false
});
const depthMat = new T.MeshBasicMaterial({ colorWrite: false, transparent: true });
const handGroup = new T.Group();
scene.add(handGroup);
function instanced(geo, n) {
  geo.setAttribute('aPinch', new T.InstancedBufferAttribute(new Float32Array(n), 1));
  const color = new T.InstancedMesh(geo, handMat, n);
  const depth = new T.InstancedMesh(geo, depthMat, n);
  depth.instanceMatrix = color.instanceMatrix;
  depth.renderOrder = 10;
  color.renderOrder = 11;
  color.frustumCulled = depth.frustumCulled = false;
  handGroup.add(depth, color);
  return color;
}
const balls = instanced(new T.SphereGeometry(1, 8, 6), 42);
const capsules = instanced(new T.CylinderGeometry(1, 1, 1, 6, 1, true), LINKS.length * 2);
const dummy = new T.Object3D();

/* Landmarks are projected onto the same frustum as the head-locked passthrough,
   so the virtual hand sits on top of the real one. */
function handToLocal(sm, p, out) {
  const a = camAspect(), k = 2 * EYE_FOV_HALF_TAN, sc = 0.5 * S.handScale;
  const d = S.handZ;
  const c = sm[9], g = S.reach;
  const mx = (c.x - 0.5) * g + (p.x - c.x) * sc;
  const x = (S.mirror ? -mx : mx) * k * a + S.handX;
  const y = ((0.5 - c.y) * g + (g - 1) * 0.25 + (c.y - p.y) * sc) * k + S.handY;
  return out.set(x * d, y * d, -d);
}

function drawDwell(o, p) {
  const step = Math.round(p * 30);
  o.ring.visible = step > 0;
  if (step === o.step || !step) return;
  o.step = step;
  const c = o.cv.getContext('2d');
  c.clearRect(0, 0, 128, 128);
  c.lineCap = 'round';
  const arc = (end, color, w) => { c.beginPath(); c.arc(64, 64, 46, -Math.PI / 2, end); c.strokeStyle = color; c.lineWidth = w; c.stroke(); };
  arc(TAU, 'rgba(0,0,0,0.45)', 14);
  arc(-Math.PI / 2 + TAU * step / 30, '#8cc8ff', 10);
  o.tex.needsUpdate = true;
}

/* Modes:
   hand  -> a hand was seen in the last 250 ms: pinch clicks, laser from the index finger
   wait  -> hands are running but none seen recently (under 5 s): no clicks, waits for the hand
   gaze  -> forced in Settings, or no hand for more than 5 s (or hands unavailable): dwell clicks */
function computeMode(now) {
  let any = false;
  for (const h of hands) {
    h.on = handsReady && now - h.seen < HAND_SEEN_MS;
    if (!h.on || S.gazeForced) { h.pinched = false; h.edge = 0; }
    any = any || h.on;
  }
  mode = S.gazeForced ? 'gaze' : any ? 'hand' : (!handsReady || now - lastHandSeen > GAZE_AFTER_MS) ? 'gaze' : 'wait';
  const label = mode === 'hand' ? 'Mãos' : mode === 'wait' ? 'Procurando mãos' : 'Olhar';
  if (label !== lastModeLabel) { $('mode').textContent = label; lastModeLabel = label; }
}

function updateHandVisuals(dt) {
  let n = 0;
  for (let hi = 0; hi < hands.length; hi++) {
    const h = hands[hi];
    if (!h.on) { h.shown = false; continue; }
    const t = h.shown ? 1 - Math.exp(-dt * 90) : 1, J = h.joints;
    h.shown = true;
    /* frames between detections: extrapolate with velocity (at most 50 ms ahead), so the hand moves at render rate */
    const age = clamp((performance.now() - h.seen) / 1000, 0, 0.05);
    for (let i = 0; i < 21; i++) {
      const q = h.psm[i], s = h.sm[i], v = h.vel[i];
      q.x = s.x + v.x * age; q.y = s.y + v.y * age; q.z = s.z + v.z * age;
    }
    for (let i = 0; i < 21; i++) {
      h.local[i].lerp(handToLocal(h.psm, h.psm[i], tmpH), t);
      J[i].copy(h.local[i]).applyQuaternion(headQuat).add(headPos);
    }
    const pin = h.pinched ? 1 : 0, br = 0.008 * S.handScale, cr = 0.005 * S.handScale;
    dummy.quaternion.identity();
    for (let i = 0; i < 21; i++) {
      dummy.position.copy(J[i]);
      dummy.scale.setScalar(br);
      dummy.updateMatrix();
      balls.setMatrixAt(n * 21 + i, dummy.matrix);
      balls.geometry.attributes.aPinch.setX(n * 21 + i, pin);
    }
    for (let k = 0; k < LINKS.length; k++) {
      const a = J[LINKS[k][0]], b = J[LINKS[k][1]], at = n * LINKS.length + k;
      tmpA.copy(b).sub(a);
      const len = tmpA.length();
      dummy.position.copy(a).add(b).multiplyScalar(0.5);
      dummy.quaternion.setFromUnitVectors(Yaxis, tmpA.normalize());
      dummy.scale.set(cr, len, cr);
      dummy.updateMatrix();
      capsules.setMatrixAt(at, dummy.matrix);
      capsules.geometry.attributes.aPinch.setX(at, pin);
    }
    n++;
  }
  handGroup.visible = n > 0;
  if (!n) return;
  for (let i = 0; i < handGroup.children.length; i++) { const m = handGroup.children[i]; m.count = m.geometry === balls.geometry ? n * 21 : n * LINKS.length; }
  balls.instanceMatrix.needsUpdate = capsules.instanceMatrix.needsUpdate = true;
  balls.geometry.attributes.aPinch.needsUpdate = capsules.geometry.attributes.aPinch.needsUpdate = true;
}

