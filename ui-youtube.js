'use strict';
/* ---------- dock ---------- */
const dock = new Panel({ id: 'dock', W: DOCK_W, H: DOCK_W * 220 / 1024, pxW: 1024, pxH: 220, build: drawDock });
dock.mesh.renderOrder = 3;
scene.add(dock.group);
const dockState = { pinned: false, yaw: 0, recall: true };

const ICONS = {
  ytb: 'M6 5h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3M10 9l5 3l-5 3z',
  home: 'M3 11l9-8l9 8M5 10v10h14V10M10 20v-6h4v6',
  moon: 'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11',
  cfg: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 1 0 0 4a2 2 0 1 0 0-4M9 15a2 2 0 1 0 0 4a2 2 0 1 0 0-4',
  clr: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  pin: 'M8 4h8M9 4v7l-3 4h12l-3-4V4M12 15v6'
};
function drawDock(p) {
  const c = p.ctx;
  glass(c, p.pxW, p.pxH);
  const items = [
    ['ytb', 'ytb', 'YouTube', false, () => createWindow('video', S.zoom)],
    ['pt', 'moon', 'Ambiente', false, nextEnv],
    ['cfg', 'cfg', 'Ajustes', false, () => createWindow('settings', S.zoom)],
    ['clr', 'clr', 'Limpar', false, cleanAll],
    ['pin', 'pin', dockState.pinned ? 'Fixa' : 'Seguindo', dockState.pinned, togglePin]
  ];
  items.forEach(([id, icon, label, active, action], i) => {
    const x = 138 + i * 152, cx = x + 70, hv = p.hover === id;
    c.beginPath();
    c.arc(cx, 96, 62, 0, TAU);
    c.fillStyle = hv ? '#ffffff' : (active ? '#1877f2' : 'rgba(255,255,255,0.09)');
    c.fill();
    c.save();
    c.translate(cx - 36, 60);
    c.scale(3, 3);
    c.lineWidth = 1.7;
    c.lineCap = c.lineJoin = 'round';
    c.strokeStyle = hv ? '#1c1e22' : '#ffffff';
    c.stroke(new Path2D(ICONS[icon]));
    c.restore();
    if (hv) text(c, label, cx, 185, 26, '#ffffff', 600, 'center');
    p.region({ id, x, y: 22, w: 140, h: 176, dwell: 1.2, action });
  });
}

function togglePin() {
  dockState.pinned = !dockState.pinned;
  if (!dockState.pinned) dockState.recall = true;
  dock.invalidate();
  toast(dockState.pinned ? 'Dock fixada no lugar' : 'Dock seguindo seu olhar');
}

function recallDock() {
  dockState.pinned = false;
  dockState.recall = true;
  dock.invalidate();
}

function updateDock(dt) {
  if (dockState.pinned) return;
  const yawH = Math.atan2(fwd.x, -fwd.z);
  const looking = fwd.y < -0.75;
  if (looking || dockState.recall || Math.abs(angDiff(dockState.yaw, yawH)) > 0.55) dockState.yaw = yawH;
  if (looking || dockState.recall) tmpD.copy(fwd).multiplyScalar(1.2).add(headPos);
  else tmpD.set(headPos.x + Math.sin(dockState.yaw) * 1.5, RIG_H - 0.6, headPos.z - Math.cos(dockState.yaw) * 1.5);
  if (dockState.recall) {
    dock.group.position.copy(tmpD);
    dockState.recall = false;
  } else {
    dock.group.position.lerp(tmpD, 1 - Math.exp(-dt * 6));
  }
  faceRig(dock.group);
}

/* ---------- windows ---------- */
const SPECS = {
  video: { W: 2.0, pxH: 876, title: 'YouTube' },
  settings: { W: 1.4, pxH: 1500, title: 'Ajustes' }
};
const windows = [];
let winSeq = 1;
const prevFwd = new T.Vector3(0, 0, -1);

/* ---------- video frame: 3D bezel with thickness, bright edge and inner shadow ----------
   Real geometry in the 3D scene, so each eye projects it with its own parallax. Shown only in player view. */
function rrPath(p, x0, y0, x1, y1, r) {
  p.moveTo(x0 + r, y0); p.lineTo(x1 - r, y0); p.quadraticCurveTo(x1, y0, x1, y0 + r);
  p.lineTo(x1, y1 - r); p.quadraticCurveTo(x1, y1, x1 - r, y1);
  p.lineTo(x0 + r, y1); p.quadraticCurveTo(x0, y1, x0, y1 - r);
  p.lineTo(x0, y0 + r); p.quadraticCurveTo(x0, y0, x0 + r, y0);
}
function addVideoFrame(win) {
  const k = win.W / 1024, cy = win.pxH / 2;
  const X = px => (px - 512) * k, Y = py => (cy - py) * k;
  const B = 16;   /* bezel width in panel pixels */
  const outer = new T.Shape();
  rrPath(outer, X(VID.x - B), Y(VID.y + VID.h + B), X(VID.x + VID.w + B), Y(VID.y - B), (28 + B) * k);
  const hole = new T.Path();
  rrPath(hole, X(VID.x), Y(VID.y + VID.h), X(VID.x + VID.w), Y(VID.y), 28 * k);
  outer.holes.push(hole);
  const geo = new T.ExtrudeGeometry(outer, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.01, bevelSize: 0.006, bevelSegments: 3, curveSegments: 12 });
  const body = new T.Mesh(geo, new T.MeshBasicMaterial({ color: 0x17203a, transparent: true, opacity: 0.96 }));
  const edge = new T.LineSegments(new T.EdgesGeometry(geo, 20), new T.LineBasicMaterial({ color: 0x8cf0ff, transparent: true, opacity: 0.9, depthWrite: false }));
  /* inner shadow: dark band on the bezel right next to the video opening */
  const shadeOuter = new T.Shape();
  rrPath(shadeOuter, X(VID.x - 12), Y(VID.y + VID.h + 12), X(VID.x + VID.w + 12), Y(VID.y - 12), (28 + 12) * k);
  const shadeHole = new T.Path();
  rrPath(shadeHole, X(VID.x), Y(VID.y + VID.h), X(VID.x + VID.w), Y(VID.y), 28 * k);
  shadeOuter.holes.push(shadeHole);
  const shade = new T.Mesh(new T.ShapeGeometry(shadeOuter, 12), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }));
  shade.position.z = 0.035 + 0.011 + 0.001;
  const frame = new T.Group();
  frame.add(body, edge, shade);
  frame.position.z = 0.012;          /* bevel's back face stays in front of the panel */
  frame.visible = false;
  win.group.add(frame);
  win.frame = frame;
}

function createWindow(type, zoom) {
  if (windows.length >= MAX_WINDOWS) {
    toast(`Limite de ${MAX_WINDOWS} janelas. Feche uma para abrir outra.`);
    return null;
  }
  const spec = SPECS[type];
  const W = spec.W * (zoom || 1) * UI_SCALE;
  const pxW = 1024, pxH = spec.pxH;
  const H = W * pxH / pxW;
  const win = {
    id: winSeq++, zoom0: zoom || 1, type, title: spec.title, W, H, pxH,
    panel: null, group: null, kb: null, kbOpen: false, kbField: 'yt',
    inputs: { link: '', yt: '' },
    view: 'list', status: '',
    list: [], listTitle: '', current: null, playing: false, muted: true,
    css: null,
    grabbed: false, grabDist: 2, moved: false, lastMove: 0, spawn: 0, yaw: 0
  };
  win.panel = new Panel({ id: 'w' + win.id, W, H, pxW, pxH, build: p => drawWindow(win, p) });
  win.group = win.panel.group;
  if (type === 'video') addVideoFrame(win);
  win.panel.mesh.renderOrder = 1;
  placeWindow(win);
  scene.add(win.group);
  windows.push(win);
  if (type === 'video') {
    loadFeatured(win);
  }
  win.panel.invalidate();
  return win;
}

function placeWindow(win) {
  const yawHead = Math.atan2(fwd.x, -fwd.z);
  const cands = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4];
  let best = 0, bestScore = 1e9;
  for (const cnd of cands) {
    const yaw = yawHead + cnd;
    let score = 0;
    for (const w of windows) if (Math.abs(angDiff(w.yaw, yaw)) < 0.6) score++;
    score += Math.abs(cnd) * 0.01;
    if (score < bestScore) { bestScore = score; best = cnd; }
  }
  win.yaw = yawHead + best;
  win.lift = Math.max(0, 1.12 + win.H / 2 - 1.85); // keeps tall windows above the dock
  win.group.position.set(headPos.x + Math.sin(win.yaw) * S.winDist, S.winH + win.lift, headPos.z - Math.cos(win.yaw) * S.winDist);
  faceRig(win.group);
  win.group.scale.setScalar(0.85);
}

function drawWindow(win, p) {
  drawChrome(win, p);
  if (win.type === 'video') drawVideo(win, p);
  else drawSettings(win, p);
}

function drawChrome(win, p) {
  const c = p.ctx, w = p.pxW, h = p.pxH, hv = p.hover === 'close', cx = w - 62, g = win.grab;
  glass(c, w, h - 56);
  text(c, win.title, 44, 52, 38, '#ffffff', 700);
  c.beginPath(); c.arc(cx, 52, 30, 0, TAU);
  c.fillStyle = hv ? '#ff453a' : 'rgba(255,255,255,0.10)'; c.fill();
  c.strokeStyle = '#ffffff'; c.lineWidth = 4; c.lineCap = 'round';
  c.beginPath(); c.moveTo(cx - 9, 43); c.lineTo(cx + 9, 61); c.moveTo(cx + 9, 43); c.lineTo(cx - 9, 61); c.stroke();
  p.region({ id: 'close', x: w - 120, y: 0, w: 120, h: 100, dwell: 1.2, action: () => closeWindow(win) });
  const big = g || p.hover === 'grab', pw = big ? 300 : 220;
  rr(c, (w - pw) / 2, h - 32, pw, 16, 8);
  c.fillStyle = g ? '#4da3ff' : (big ? '#ffffff' : 'rgba(255,255,255,0.65)'); c.fill();
  p.region({ id: 'grab', x: w / 2 - 190, y: h - 58, w: 380, h: 58, dwell: 1.0, action: ptr => toggleGrab(win, ptr), grabWin: win });
}

/* ---------- YouTube: Piped search + nocookie player inside CSS3D ---------- */
function idFrom(v) {
  const t = String(v || '').trim();
  if (/^[\w-]{11}$/.test(t)) return t;
  const m = t.match(/(?:[?&]v=|youtu\.be\/|embed\/|shorts\/|live\/|\/watch\/)([\w-]{11})/);
  return m ? m[1] : null;
}
async function getJSON(url) {
  const ac = new AbortController(), to = setTimeout(() => ac.abort(), 6000);
  try {
    const r = await fetch(url, { signal: ac.signal });
    if (!r.ok) throw new Error(r.status);
    return await r.json();
  } finally { clearTimeout(to); }
}
const decode = t => new DOMParser().parseFromString(t || 'Vídeo', 'text/html').documentElement.textContent;
async function searchYT(win, q) {
  const seq = win.seq = (win.seq || 0) + 1, e = encodeURIComponent(q);
  if (win.view === 'player') stopPlayer(win);
  const apis = YT_APIS.slice();
  let key = ''; try { key = localStorage.getItem('astravr_ytkey') || ''; } catch (err) {}
  if (key) apis.unshift(['google', 'https://www.googleapis.com/youtube/v3/search']);
  win.listTitle = q;
  win.list = [];
  for (let i = 0; i < apis.length; i++) {
    const [type, base] = apis[i];
    win.status = `Buscando vídeos... (${i + 1}/${apis.length})`;
    win.panel.invalidate();
    try {
      let list;
      if (type === 'google') {
        const j = await getJSON(`${base}?part=snippet&type=video&videoEmbeddable=true&maxResults=6&q=${e}&key=${encodeURIComponent(key)}`);
        list = j.items.map(x => ({ id: x.id.videoId, title: decode(x.snippet.title) }));
      } else if (type === 'piped') {
        const j = await getJSON(`${base}/search?q=${e}&filter=videos`);
        list = j.items.map(x => ({ id: idFrom('https://youtube.com' + x.url), title: x.title || 'Vídeo' }));
      } else {
        const j = await getJSON(`${base}/api/v1/search?type=video&q=${e}`);
        list = j.map(x => ({ id: x.videoId, title: x.title || 'Vídeo' }));
      }
      list = list.filter(x => x.id);
      if (win.seq !== seq) return;
      if (list.length) {
        win.list = list; win.status = 'Escolha um vídeo.';
        win.panel.invalidate(); return;
      }
    } catch (err) { console.warn(base, err); }
    if (win.seq !== seq) return;
  }
  win.status = 'Busca indisponível. Use as categorias ou Colar link.';
  win.panel.invalidate();
}
function showCat(win, i) {
  win.seq = (win.seq || 0) + 1;
  if (win.view === 'player') stopPlayer(win);
  win.listTitle = YT_CATS[i][0];
  win.list = YT_CATS[i][1];
  win.status = 'Toque em um vídeo para assistir.';
  win.panel.invalidate();
}
function loadFeatured(win) {
  win.list = YT_CATS.map(c => c[1][0]).concat(YT_CATS[0][1][1], YT_CATS[1][1][1]);
  win.status = 'Pesquise, escolha um vídeo ou cole um link.';
  win.panel.invalidate();
}
async function pasteLink(win) {
  let t = '';
  try { t = await navigator.clipboard.readText(); } catch (e) {}
  const id = idFrom(t);
  if (!windows.includes(win)) return;
  if (id) { closeKeyboard(win); playYT(win, { id, title: 'Link colado' }); }
  else { openKeyboard(win, 'link'); toast('Digite o ID do vídeo (⇧ para maiúsculas)'); }
}
const thumbs = new Map();
function thumb(id) {
  let t = thumbs.get(id);
  if (!t) {
    t = new Image();
    t.crossOrigin = 'anonymous';
    t.onload = () => windows.forEach(w => { if (w.type === 'video') w.panel.invalidate(); });
    t.src = `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
    thumbs.set(id, t);
    if (thumbs.size > 60) thumbs.delete(thumbs.keys().next().value);
  }
  return t.complete && t.naturalWidth ? t : null;
}
function catRow(win, p, y) {
  YT_CATS.forEach(([n], i) => btn(p, { id: 'cat' + i, x: 40 + i * 238, y, w: 230, h: 72, label: n, active: win.view !== 'player' && win.listTitle === n, action: () => showCat(win, i) }));
}

/* One CSS3D player per eye. The element has no background, so nothing opaque covers the 3D scene. */
function attachPlayer(win) {
  const k = win.W / 1024;
  const centerY = VID.y + VID.h / 2;
  const py = (win.pxH / 2 - centerY) * (win.H / win.pxH);
  const make = side => {
    const el = document.createElement('div');
    el.style.cssText = `width:${VID.w}px;height:${VID.h}px;background:transparent;border-radius:28px;overflow:hidden;pointer-events:none`;
    const ifr = document.createElement('iframe');
    ifr.setAttribute('allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen');
    ifr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    ifr.setAttribute('allowfullscreen', '');
    ifr.src = 'about:blank';
    ifr.style.cssText = 'width:100%;height:100%;border:0;pointer-events:none;background:transparent';
    el.appendChild(ifr);
    const obj = new T.CSS3DObject(el);
    obj.scale.setScalar(k);
    obj.position.set(0, py, 0.004);
    const proxy = new T.Group();
    proxy.add(obj);
    proxy.visible = false;
    (side === 'L' ? cssSceneL : cssSceneR).add(proxy);
    return { el, ifr, obj, proxy };
  };
  win.css = { L: make('L'), R: make('R') };
  win.cssVis = '';
}

/* Removes the CSS3D objects and their DOM elements, so no black square is left behind. */
function destroyPlayer(win) {
  if (!win.css) return;
  for (const s of Object.keys(win.css)) {
    const part = win.css[s];
    try { part.ifr.src = 'about:blank'; } catch (e) {}
    part.proxy.visible = false;
    if (part.proxy.parent) part.proxy.parent.remove(part.proxy);
    if (part.obj.parent) part.obj.parent.remove(part.obj);
    part.obj.element = null;
    if (part.el.parentNode) part.el.parentNode.removeChild(part.el);
    part.el.innerHTML = '';
    part.el.remove();
  }
  win.css = null;
}

const vc = new T.Vector3(), vo = new T.Vector3();
function syncPlayer(win) {
  if (!win.css) return;
  const py = win.css.L.obj.position.y, g = win.group;
  for (let e = 0; e < EYES.length; e++) {
    const side = EYES[e].k, cam = EYES[e].cam;
    if (!win.css[side]) continue;
    const p = win.css[side].proxy;
    const th = Math.tan(cam.fov * DEG / 2);
    vc.set(0, py, 0).multiply(g.scale).applyQuaternion(g.quaternion).add(g.position).applyMatrix4(cam.matrixWorldInverse);
    const nx = vc.x / (-vc.z * th * cam.aspect), ny = vc.y / (-vc.z * th);
    let f = 1;
    for (let i = 0; i < 4; i++) f = (f + 1 / (1 + S.lens * (nx * nx + ny * ny) * f * f)) / 2;
    vc.x *= f; vc.y *= f;
    vc.applyMatrix4(cam.matrixWorld);
    p.quaternion.copy(g.quaternion);
    p.scale.copy(g.scale).multiplyScalar(f);
    p.position.copy(vc).sub(vo.set(0, py, 0).multiply(p.scale).applyQuaternion(g.quaternion));
  }
}

function ytUrl(id, muted) {
  return `https://www.youtube.com/embed/${id}?origin=${encodeURIComponent(location.origin)}&enablejsapi=1&playsinline=1&rel=0&autoplay=1&mute=${muted ? 1 : 0}`;
}

function ytCmd(win, func, args, onlyLeft) {
  if (!win.css) return;
  const targets = Object.values(win.css);
  for (const t of targets) {
    try { t.ifr.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), '*'); } catch (e) {}
  }
}

async function directStream(id) {
  for (const [type, base] of YT_APIS) {
    if (type !== 'piped') continue;
    try {
      const j = await getJSON(`${base}/streams/${id}`);
      const v = (j.videoStreams || []).find(x => !x.videoOnly && /mp4/.test(x.mimeType));
      if (v) return v.url;
    } catch (e) {}
  }
  return null;
}
function stopMedia(win) {
  destroyPlayer(win);
  const m = win.media;
  if (!m) return;
  win.media = null;
  m.video.onerror = m.video.oncanplay = null;
  m.video.pause(); m.video.removeAttribute('src'); m.video.load(); m.video.remove();
  if (m.mesh) { win.group.remove(m.mesh); m.mesh.geometry.dispose(); m.mesh.material.dispose(); m.tex.dispose(); }
}
/* Resolves true only if the browser can really play the file with CORS (needed by WebGL). */
function tryDirect(win, url) {
  return new Promise(done => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.playsInline = true;
    video.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none';
    document.body.appendChild(video);
    const m = win.media = { video };
    const end = ok => { clearTimeout(limit); video.oncanplay = video.onerror = null; done(ok && win.media === m); };
    const limit = setTimeout(() => end(false), 6000);
    video.onerror = () => end(false);
    video.oncanplay = () => end(true);
    video.src = url;
  });
}
function showDirect(win) {
  const m = win.media, k = win.W / 1024;
  m.tex = new T.VideoTexture(m.video);
  m.tex.minFilter = T.LinearFilter;
  m.tex.generateMipmaps = false;
  m.mesh = new T.Mesh(new T.PlaneGeometry(VID.w * k, VID.h * k), new T.MeshBasicMaterial({ map: m.tex, transparent: true, depthWrite: false, fog: false }));
  m.mesh.position.set(0, (win.pxH / 2 - VID.y - VID.h / 2) * (win.H / win.pxH), 0.004);
  m.mesh.renderOrder = 2;
  win.group.add(m.mesh);
  m.video.onerror = () => showIframe(win);
  m.video.play().catch(() => {
    if (win.media !== m) return;
    m.video.muted = win.muted = true;
    m.video.play().catch(() => {});
    win.panel.invalidate();
  });
}
/* Sound comes only from the chosen eye (S.eye); the other eye stays muted. */
function ytPost(part, func) {
  try { part.ifr.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: [] }), '*'); } catch (e) {}
}
function ytAudio(win) {
  if (!win.css) return;
  for (const side of Object.keys(win.css)) {
    ytPost(win.css[side], side === S.eye && !win.muted ? 'unMute' : 'mute');
  }
}
function showIframe(win) {
  stopMedia(win);
  attachPlayer(win);
  const id = win.current.id;
  for (const side of Object.keys(win.css)) {
    const part = win.css[side];
    part.ifr.onload = () => setTimeout(() => { ytAudio(win); if (!win.playing) ytPost(part, 'pauseVideo'); }, 1200);
    part.ifr.src = ytUrl(id, true);
  }
  win.playing = true;
  win.status = 'Player oficial';
  win.panel.invalidate();
}
function centerVideo(win) {
  const l = Math.hypot(fwd.x, fwd.z) || 1;
  const py = (win.pxH / 2 - VID.y - VID.h / 2) * (win.H / win.pxH) * win.group.scale.y;
  win.group.position.set(headPos.x + fwd.x / l * 2.2, headPos.y - py, headPos.z + fwd.z / l * 2.2);
  win.yaw = Math.atan2(fwd.x, -fwd.z);
  win.grab = null;
  faceRig(win.group);
}
async function playYT(win, item) {
  if (!item || !item.id) return;
  if (win.view !== 'player') centerVideo(win);
  stopMedia(win);
  const seq = win.seq = (win.seq || 0) + 1;
  Object.assign(win, { current: item, view: 'player', playing: true, muted: false, status: 'Preparando vídeo...' });
  win.panel.invalidate();
  const url = await directStream(item.id);
  if (win.seq !== seq) return;
  const ok = url && await tryDirect(win, url);
  if (win.seq !== seq) return;
  if (!ok) { showIframe(win); return; }
  showDirect(win);
  win.status = 'Vídeo direto na GPU';
  win.panel.invalidate();
}
function stopPlayer(win) {
  win.seq = (win.seq || 0) + 1;
  stopMedia(win);
  Object.assign(win, { view: 'list', playing: false, current: null, status: 'Escolha outro vídeo.' });
  win.panel.invalidate();
}

function nextYT(win) {
  if (!win.list.length) return;
  const i = win.list.findIndex(x => win.current && x.id === win.current.id);
  playYT(win, win.list[(i + 1) % win.list.length]);
}

function togglePlayYT(win) {
  if (!win.current) return;
  win.playing = !win.playing;
  if (win.media) { if (win.playing) win.media.video.play().catch(() => {}); else win.media.video.pause(); }
  else ytCmd(win, win.playing ? 'playVideo' : 'pauseVideo', []);
  win.panel.invalidate();
}

function toggleMuteYT(win) {
  win.muted = !win.muted;
  if (win.media) win.media.video.muted = win.muted;
  else ytAudio(win);
  win.panel.invalidate();
}

function drawVideo(win, p) {
  const c = p.ctx, w = p.pxW;
  if (win.view === 'player') {
        text(c, win.status, 300, 52, 36, 'rgba(255,255,255,0.7)', 700);
    [['vb', 'Voltar', () => stopPlayer(win)], ['pp', win.playing ? 'Pausar' : 'Tocar', () => togglePlayYT(win)],
     ['mu', win.muted ? 'Som' : 'Mudo', () => toggleMuteYT(win)], ['nx', 'Pular', () => nextYT(win)], ['pl', 'Colar', () => pasteLink(win)]
    ].forEach(([id, label, action], i) => btn(p, { id, x: 40 + i * 190, y: 648, w: 180, h: 68, label, action }));
    catRow(win, p, 728);
    return;
  }
  const q = win.inputs.yt;
  btn(p, { id: 'yfield', x: 40, y: 108, w: 448, h: 76, label: q || 'Pesquisar', action: () => openKeyboard(win, 'yt') });
  btn(p, { id: 'ysearch', x: 500, y: 108, w: 180, h: 76, label: 'Buscar', active: true, action: () => { if (q.trim()) searchYT(win, q.trim()); else openKeyboard(win, 'yt'); } });
  btn(p, { id: 'ylink', x: 692, y: 108, w: 292, h: 76, label: 'Colar Link / ID', action: () => pasteLink(win) });
  catRow(win, p, 196);
  win.list.slice(0, 6).forEach((it, i) => {
    const x = 40 + (i % 3) * 320, y = 284 + Math.floor(i / 3) * 232, img = thumb(it.id), hv = p.hover === 'y' + i;
    c.save();
    rr(c, x, y, 304, 220, 24); c.clip();
    c.fillStyle = hv ? '#2c5fa8' : 'rgba(255,255,255,0.08)'; c.fillRect(x, y, 304, 220);
    if (img) c.drawImage(img, x, y, 304, 171);
    text(c, fit(c, it.title, 280, 36, 700), x + 12, y + 196, 36, '#ffffff', 700);
    c.restore();
    p.region({ id: 'y' + i, x, y, w: 304, h: 220, dwell: 1.2, action: () => playYT(win, it) });
  });
  text(c, fit(c, win.status, w - 80, 36, 700), w / 2, 776, 36, 'rgba(255,255,255,0.75)', 700, 'center');
}

/* ---------- settings (every value: short +/- steps, saved at once) ---------- */
const ROWS = [
  ['Olhos (IPD)', 'ipd', 0.0005, 0.05, 0.078, v => (v * 1000).toFixed(1) + ' mm'],
  ['Campo de visão', 'fov', 1, 60, 115, v => Math.round(v) + '°'],
  ['Tam. janelas', 'zoom', 0.05, 0.4, 1.6, v => Math.round(v * 100) + '%'],
  ['Dist. janelas', 'winDist', 0.1, 1, 4, v => v.toFixed(1) + ' m'],
  ['Altura', 'winH', 0.05, 0.9, 2.4, v => v.toFixed(2) + ' m'],
  ['Mão: tamanho', 'handScale', 0.05, 0.4, 2, v => v.toFixed(2) + 'x'],
  ['Mão: X', 'handX', 0.01, -0.6, 0.6, v => v.toFixed(2)],
  ['Mão: Y', 'handY', 0.01, -0.8, 0.6, v => v.toFixed(2)],
  ['Mão: Z (dist.)', 'handZ', 0.05, 0.4, 1.6, v => v.toFixed(2) + ' m'],
  ['Alcance braço', 'reach', 0.1, 1, 2.2, v => v.toFixed(1)]
];
function drawSettings(win, p) {
  const c = p.ctx, w = p.pxW;
  ROWS.forEach(([label, key, step, lo, hi, fmt], i) => {
    const y = 110 + i * 80;
    text(c, label, 50, y + 35, 28, '#f2f5ff', 600);
    btn(p, { id: 'm' + key, x: 590, y, w: 120, h: 70, label: '−', size: 48, repeat: true, action: () => adj(key, -step, lo, hi) });
    text(c, fmt(S[key]), 800, y + 35, 28, '#4dd0ff', 700, 'center');
    btn(p, { id: 'p' + key, x: 880, y, w: 104, h: 70, label: '+', size: 48, repeat: true, action: () => adj(key, step, lo, hi) });
  });
  btn(p, { id: 'pr', x: 40, y: 930, w: w - 80, h: 70, label: `Resolução: ${S.pr.toFixed(2)}x`, size: 26, action: () => {
    const i = PR_OPTS.indexOf(S.pr);
    S.pr = PR_OPTS[(i + 1) % PR_OPTS.length];
    saveS(); onResize(); refreshSettings(); toast('Resolução ' + S.pr.toFixed(2) + 'x');
  } });
  btn(p, { id: 'lensmode', x: 40, y: 1010, w: w - 80, h: 70, label: `Distorção de Lente: ${S.lens ? S.lens.toFixed(2) : 'Desligada (direto)'}`, size: 26, active: S.lens > 0, action: () => {
    const i = LENS_OPTS.indexOf(S.lens);
    S.lens = LENS_OPTS[(i + 1) % LENS_OPTS.length];
    saveS(); refreshSettings(); toast(S.lens ? 'Distorção ' + S.lens.toFixed(2) : 'Modo direto (sem distorção)');
  } });
  ENV_NAMES.forEach((n, i) => btn(p, { id: 'env' + i, x: 40 + i * 320, y: 1090, w: 304, h: 70, label: ['Espaço', 'Sunset', 'Cyber'][i], active: S.env === i, action: () => { S.env = i; saveS(); applyEnv(); refreshSettings(); toast(ENV_NAMES[i]); } }));
  btn(p, { id: 'mirror', x: 40, y: 1170, w: 460, h: 70, label: `Espelhar mão: ${S.mirror ? 'SIM' : 'NÃO'}`, size: 26, active: S.mirror, action: () => { S.mirror = !S.mirror; saveS(); refreshSettings(); } });
  btn(p, { id: 'gaze', x: 524, y: 1170, w: 460, h: 70, label: `Olhar: ${S.gazeForced ? 'SEMPRE' : 'AUTO'}`, size: 26, active: S.gazeForced, action: () => { S.gazeForced = !S.gazeForced; saveS(); refreshSettings(); } });
  btn(p, { id: 'eye', x: 40, y: 1250, w: 460, h: 70, label: `Vídeo: olho ${S.eye === 'L' ? 'esq.' : 'dir.'}`, size: 26, action: () => {
    S.eye = S.eye === 'L' ? 'R' : 'L'; saveS(); refreshSettings();
    windows.forEach(v => { if (v.css) ytAudio(v); });
  } });
  btn(p, { id: 'recenter', x: 524, y: 1250, w: 460, h: 70, label: 'Recentralizar', size: 26, action: () => { recenterYaw(); toast('Visão recentralizada'); } });
  btn(p, { id: 'hands2', x: 40, y: 1410, w: w - 80, h: 70, label: `Mãos: ${S.hands2 ? '2 (mais pesado)' : '1 (60 FPS)'}`, size: 26, active: S.hands2, action: () => { S.hands2 = !S.hands2; saveS(); applyHands(); refreshSettings(); toast(S.hands2 ? '2 mãos ligadas' : '1 mão: mais rápida'); } });
  btn(p, { id: 'fps', x: 524, y: 1330, w: 460, h: 70, label: `Alvo: ${S.fps} FPS`, size: 26, action: () => { S.fps = S.fps === 60 ? 72 : 60; saveS(); refreshSettings(); toast('Alvo: ' + S.fps + ' FPS'); } });
  btn(p, { id: 'reset', x: 40, y: 1330, w: 460, h: 70, label: 'Restaurar padrão', size: 26, action: () => {
    Object.assign(S, DEFAULTS); saveS(); onResize(); applyEnv(); applyHands(); dock.invalidate(); applyLayout('winH'); applyLayout('winDist'); refreshSettings(); toast('Padrões restaurados');
  } });
  text(c, statsText, w / 2, 1448, 26, 'rgba(255,255,255,0.6)', 600, 'center');
}

function applyLayout(k) {
  for (const w of windows) {
    w.group.scale.setScalar(S.zoom / w.zoom0);
    w.spawn = 1;
    if (k === 'winH') w.group.position.y = S.winH + w.lift;
    if (k === 'winDist') {
      const dx = w.group.position.x - headPos.x, dz = w.group.position.z - headPos.z, l = Math.hypot(dx, dz) || 1;
      w.group.position.x = headPos.x + dx / l * S.winDist; w.group.position.z = headPos.z + dz / l * S.winDist;
    }
  }
  onResize();
}

function adj(k, d, lo, hi) {
  S[k] = clamp(+(S[k] + d).toFixed(4), lo, hi);
  saveS();
  applyLayout(k);
  refreshSettings();
}

function refreshSettings() {
  windows.forEach(w => { if (w.type === 'settings') w.panel.invalidate(); });
}

/* ---------- grab: pinch (hand) or stillness (gaze mode) ---------- */
function startGrab(win, m, ptr) {
  if (win.grab) return;
  const dist = clamp(win.group.position.distanceTo(headPos), 0.7, 3.5);
  const offset = new T.Vector3();
  if (m === 'pinch') offset.copy(headPos).addScaledVector(ptr.dir, dist).negate().add(win.group.position);
  win.grab = { mode: m, ptr, dist, offset, moved: false, lastMove: performance.now() };
  prevFwd.copy(fwd);
  win.panel.invalidate();
}
function toggleGrab(win, ptr) {
  if (win.grab) releaseGrab(win);
  else startGrab(win, 'gaze', ptr || gazePtr);
}
function releaseGrab(win) {
  win.grab = null;
  win.panel.invalidate();
}
function updateGrab(dt, now) {
  const turned = fwd.angleTo(prevFwd) > 0.002;
  prevFwd.copy(fwd);
  for (const w of windows) {
    const g = w.grab;
    if (!g) continue;
    if (g.mode === 'pinch') {
      if (!g.ptr.pinched) { releaseGrab(w); continue; }
      tmpA.copy(headPos).addScaledVector(g.ptr.dir, g.dist).add(g.offset);
    } else {
      /* gaze grab: follows the head and drops when still */
      tmpA.copy(fwd).multiplyScalar(g.dist).add(headPos);
      if (turned) { g.moved = true; g.lastMove = now; }
      if (g.moved && now - g.lastMove > 1500) { releaseGrab(w); continue; }
    }
    w.group.position.lerp(tmpA, 1 - Math.exp(-dt * 14));
    faceRig(w.group);
  }
}

function updateSpawn(dt) {
  for (const w of windows) {
    if (w.spawn < 1) {
      w.spawn = Math.min(1, w.spawn + dt * 4);
      const e = 1 - Math.pow(1 - w.spawn, 3);
      w.group.scale.setScalar((0.85 + 0.15 * e) * S.zoom / w.zoom0);
    }
  }
}

function closeWindow(win) {
    win.seq = (win.seq || 0) + 1;
  stopMedia(win);
  scene.remove(win.group);
  if (win.frame) win.frame.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  win.panel.dispose();
  if (win.kb) win.kb.dispose();
  const i = windows.indexOf(win);
  if (i >= 0) windows.splice(i, 1);
}

function cleanAll() {
  windows.slice().forEach(closeWindow);
  recallDock();
  toast('Janelas fechadas • Menu trazido para a frente');
}

/* ---------- virtual keyboard (child of its window) ---------- */
const KB_ROWS = ['1234567890'.split(''), 'qwertyuiop'.split(''), 'asdfghjklç'.split(''), 'zxcvbnm,./'.split('')];

function createKeyboard(win) {
  const kbW = win.W * 0.95, pxW = 1024, pxH = 480, kbH = kbW * pxH / pxW;
  win.kb = new Panel({ id: 'k' + win.id, W: kbW, H: kbH, pxW, pxH, build: p => drawKeyboard(win, p) });
  win.kb.group.position.set(0, -win.H / 2, 0.2);
  win.kb.mesh.renderOrder = 2;
  win.kb.group.visible = false;
  win.group.add(win.kb.group);
}

function openKeyboard(win, field) {
  if (!win.kb) createKeyboard(win);
  win.kbField = field;
  win.kbOpen = true;
  win.kb.group.visible = true;
  win.kb.invalidate();
}

function closeKeyboard(win) {
  if (!win.kb) return;
  win.kbOpen = false;
  win.kb.group.visible = false;
}

function kbType(win, ch) {
  const f = win.kbField;
  if (win.inputs[f].length < 140) win.inputs[f] += ch;
  win.panel.invalidate();
  win.kb.invalidate();
}

function kbDel(win) {
  const f = win.kbField;
  win.inputs[f] = win.inputs[f].slice(0, -1);
  win.panel.invalidate();
  win.kb.invalidate();
}

function kbEnter(win) {
  const f = win.kbField;
  const v = win.inputs[f].trim();
  closeKeyboard(win);
  if (!v) { toast('Digite algo antes de confirmar.'); return; }
  if (f === 'yt') searchYT(win, v);
  else if (f === 'link') {
    const id = idFrom(v);
    if (id) playYT(win, { id, title: 'Link colado' });
    else { win.status = 'Link do YouTube não reconhecido.'; win.panel.invalidate(); }
  }
}

function drawKeyboard(win, p) {
  const c = p.ctx, w = p.pxW, h = p.pxH;
  glass(c, w, h);
  const f = win.kbField;
  const label = { link: 'Colar link do YouTube', yt: 'Pesquisar no YouTube' }[f];
  text(c, label, 44, 46, 26, 'rgba(255,255,255,0.6)', 600);
  const val = win.inputs[f] || '';
  text(c, fit(c, val + '|', w - 88, 38, 600), 44, 104, 38, '#f2f5ff', 600);
  const unit = (w - 48) / 10, gap = 8, rowY0 = 130, rowH = 70;
  (f === 'link' ? ['1234567890', 'qwertyuiop', 'asdfghjkl_', 'zxcvbnm-/='].map(r => r.split('')) : KB_ROWS).forEach((row, r) => {
    row.forEach((raw, i) => {
      const ch = win.shift ? raw.toUpperCase() : raw;
      btn(p, { id: 'k' + ch, x: 24 + i * unit + gap / 2, y: rowY0 + r * rowH, w: unit - gap, h: rowH - gap, label: ch, size: 34, dwell: 0.8, action: () => kbType(win, ch) });
    });
  });
  const specials = [
    { id: 'sh', label: '⇧', wt: 2, action: () => { win.shift = !win.shift; win.kb.invalidate(); } },
    { id: 'sp', label: 'espaço', wt: 2, action: () => kbType(win, ' ') },
    { id: 'bs', label: '⌫', wt: 2, action: () => kbDel(win) },
    { id: 'ok', label: 'Enter ↵', wt: 2, action: () => kbEnter(win) },
    { id: 'cl', label: '✕', wt: 2, action: () => closeKeyboard(win) }
  ];
  let x = 24;
  const y = rowY0 + 4 * rowH;
  specials.forEach(s => {
    const sw = s.wt * unit;
    btn(p, { id: s.id, x: x + gap / 2, y, w: sw - gap, h: rowH - gap, label: s.label, size: 30, dwell: 1.0, action: s.action });
    x += sw;
  });
}

/* ---------- passthrough + camera / sensor permissions ---------- */
/* Rear camera at 1280x720, 16:9. Zoom is set to 1.0 (or the nearest value the phone allows),
   so the field of view stays open and hands keep their real size. */
async function startCamera() {
  if (ptStream) return true;
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    camErr = true;
    showCamNote('Câmera indisponível neste navegador. O app usa o olhar.');
    return false;
  }
  const base = { width: { ideal: 320 }, height: { ideal: 180 }, frameRate: { ideal: 30 }, aspectRatio: { ideal: 1.777 } };
  try {
    try {
      ptStream = await navigator.mediaDevices.getUserMedia({ video: Object.assign({ facingMode: { exact: 'environment' } }, base), audio: false });
    } catch (e) {
      ptStream = await navigator.mediaDevices.getUserMedia({ video: Object.assign({ facingMode: { ideal: 'environment' } }, base), audio: false });
    }
    const track = ptStream.getVideoTracks()[0];
    try {
      const caps = track && track.getCapabilities ? track.getCapabilities() : {};
      if (caps.zoom) {
        const z = caps.zoom.min;
        await track.applyConstraints({ advanced: [{ zoom: z }] });
      }
    } catch (e) {}
    ptVideo.srcObject = ptStream;
    try { await ptVideo.play(); } catch (e) {}
    camOk = true;
    camErr = false;
    hideCamNote();
    initHands();
    dock.invalidate();
    return true;
  } catch (e) {
    camOk = false;
    camErr = true;
    showCamNote('Aceite a permissão da câmera no Android (toque em "Permitir") e tente de novo. Sem câmera, o app usa o olhar.');
    return false;
  }
}

function requestSensors() {
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    return DeviceOrientationEvent.requestPermission().then(s => s === 'granted').catch(() => false);
  }
  return Promise.resolve(true);
}

/* ---------- ray, hover, gaze clicks, pinch clicks ---------- */
const raycaster = new T.Raycaster();


function raycastHit(ptr) {
  raycaster.set(headPos, ptr.dir);
  rayList.length = 0;
  if (!cinema) rayList.push(dock.mesh);
  cinemaArr.length = 0; if (cinema) cinemaArr.push(cinema);
  const ws = cinema ? cinemaArr : windows;
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (!w.inView) continue;   /* culled windows are not ray-tested */
    rayList.push(w.panel.mesh);
    if (w.kbOpen && w.kb) rayList.push(w.kb.mesh);
  }
  const h = raycaster.intersectObjects(rayList, false)[0];
  ptr.end.copy(headPos).addScaledVector(ptr.dir, 4);
  if (!h) return null;
  ptr.end.copy(h.point);
  const p = h.object.userData.panel;
  if (!p || !h.uv) return null;
  const px = h.uv.x * p.pxW, r = p.regionAt(px, (1 - h.uv.y) * p.pxH);
  return r ? { panel: p, region: r, px } : null;
}
const alive = p => p === dock || windows.some(w => w.panel === p || (w.kbOpen && w.kb === p));

const ringEls = { L: $('ringL'), R: $('ringR') };
const RING_C = 113.1;
let lastFire = { key: '', at: 0 };
let ringKey = '';
function setRings(p, tap) {
  const key = Math.round(p * 30) * 10 + (tap ? 1 : 0) + (mode === 'gaze' ? 100000 : 0);
  if (key === ringKey) return;
  ringKey = key;
  for (const k in ringEls) {
    const el = ringEls[k];
    el.classList.toggle('tap', !!tap);
    el.style.visibility = mode === 'gaze' && p > 0 ? 'visible' : 'hidden';
    el.querySelector('.fg').style.strokeDashoffset = (RING_C * (1 - p)).toFixed(2);
  }
}

function activate(hit, ptr) {
  if (!hit || !hit.region.action || !alive(hit.panel)) return;
  const key = hit.panel.id + '|' + hit.region.id, now = performance.now();
  /* both hands on one button count as a single click */
  if (!hit.region.repeat && lastFire.key === key && now - lastFire.at < 800) return;
  lastFire = { key, at: now };
  try { hit.region.action(hit.region.grabWin ? ptr : hit.px); } catch (err) { console.error(err); toast('Ação indisponível.'); }
}

function updatePointer(ptr, active, dt, now) {
  let hit = null;
  if (active) {
    if (ptr.isHand) ptr.dir.copy(ptr.joints[8]).sub(headPos).normalize();
    else ptr.dir.copy(fwd);
    hit = raycastHit(ptr);
    if (hit) { ptr.stick = hit; ptr.stickAt = now; }
    else if (ptr.isHand && ptr.stick && now - ptr.stickAt < 220 && alive(ptr.stick.panel)) hit = ptr.stick;
  }
  ptr.hit = hit;
  const key = hit ? hit.panel.id + '|' + hit.region.id : null;
  if (key !== ptr.key) { ptr.key = key; ptr.t = 0; ptr.fired = false; }

  const onPill = ptr.isHand && hit && hit.region.grabWin;
  if (onPill) { ptr.lastGrab = hit.region.grabWin; ptr.lastGrabAt = now; }
  if (ptr.edge === 1 && now - ptr.lastGrabAt < 350 && windows.includes(ptr.lastGrab)) startGrab(ptr.lastGrab, 'pinch', ptr);
  ptr.edge = 0;

  const holding = windows.some(w => w.grab && w.grab.ptr === ptr && w.grab.mode === 'pinch');
  let prog = 0;
  if (hit && !holding && !ptr.pinched && !onPill) {
    ptr.t += dt;
    prog = Math.min(1, ptr.t / (ptr.isHand ? HAND_DWELL : hit.region.dwell || 1.2));
    if (prog >= 1 && !ptr.fired) {
      activate(hit, ptr);
      ptr.stick = null;
      if (hit.region.repeat) ptr.t = Math.max(0, (ptr.isHand ? HAND_DWELL : (hit.region.dwell || 1.2)) - 0.25); else ptr.fired = true;
    }
  } else if (!ptr.fired) ptr.t = 0;

  ptr.cursor.visible = active;
  drawDwell(ptr, ptr.isHand && !ptr.fired ? prog : 0);
  if (ptr.isHand) {
    ptr.laser.visible = active;
    if (active) {
      const a = ptr.laser.geometry.attributes.position, tip = ptr.joints[8];
      a.setXYZ(0, tip.x, tip.y, tip.z);
      a.setXYZ(1, ptr.end.x, ptr.end.y, ptr.end.z);
      a.needsUpdate = true;
    }
  } else setRings(active ? prog : 0, false);
  if (active) {
    ptr.cursor.position.copy(ptr.end);
    ptr.cursor.scale.setScalar(ptr.pinched ? 1.6 : 1);
  }
}

function updateInteract(dt) {
  const now = performance.now();
  for (const h of hands) updatePointer(h, mode === 'hand' && h.on, dt, now);
  updatePointer(gazePtr, mode === 'gaze', dt, now);
  /* redraw a panel only when its hover really changes */
  setHover(dock);
  for (let i = 0; i < windows.length; i++) { const w = windows[i]; setHover(w.panel); if (w.kb) setHover(w.kb); }
}
const ptrs = [hands[0], hands[1], gazePtr];
function setHover(p) {
  let id = null;
  for (let i = 0; i < 3; i++) { const q = ptrs[i]; if (q.hit && q.hit.panel === p) { id = q.hit.region.id; break; } }
  if (p.hover !== id) { p.hover = id; p.invalidate(); }
}

let pDown = false, pLX = 0, pLY = 0, pMoved = 0;
canvas.addEventListener('pointerdown', e => {
  pDown = true;
  pLX = e.clientX;
  pLY = e.clientY;
  pMoved = 0;
});
window.addEventListener('pointermove', e => {
  if (!pDown) return;
  const dx = e.clientX - pLX, dy = e.clientY - pLY;
  pLX = e.clientX;
  pLY = e.clientY;
  pMoved += Math.abs(dx) + Math.abs(dy);
  if (!sensorOn) {
    fbYaw -= dx * 0.0045;
    fbPitch = clamp(fbPitch - dy * 0.0035, -1.3, 1.3);
  }
});
window.addEventListener('pointerup', () => {
  if (!pDown) return;
  pDown = false;
  if (pMoved < 10 && gazePtr.hit) {
    gazePtr.fired = true;
    activate(gazePtr.hit, gazePtr);
  }
});
window.addEventListener('contextmenu', e => e.preventDefault());

/* ---------- start screen: explicit permission buttons ---------- */
$('btnCam').addEventListener('click', () => {
  const sensorP = requestSensors();
  const camP = startCamera();
  Promise.all([camP, sensorP]).then(([cam, sen]) => {
    const box = $('okbox');
    if (cam) {
      box.className = 'msg ok show';
      box.textContent = sen ? 'Câmera e Sensores Conectados!' : 'Câmera Conectada! (sensor negado: use arrastar a tela)';
    } else {
      box.className = 'msg warn show';
      box.textContent = 'Câmera não liberada. Confira a permissão nas configurações do Android e toque de novo.';
    }
  });
});

try { $('ytkey').value = localStorage.getItem('astravr_ytkey') || ''; } catch (e) {}
$('ytkey').addEventListener('input', e => { try { localStorage.setItem('astravr_ytkey', e.target.value.trim()); } catch (err) {} });
$('recall').addEventListener('click', () => { recallDock(); toast('Menu trazido para a frente'); });
$('enter').addEventListener('click', enterVR);
$('btnZip').addEventListener('click', downloadZip);

/* ---------- BAIXAR ASTRA-VR.ZIP: the project files packed in the browser with JSZip ---------- */
const TEXT_FILES = ['index.html', 'style.css', 'vr-engine.js', 'hand-tracking.js', 'ui-youtube.js', 'libs/three.min.js', 'libs/CSS3DRenderer.js', 'libs/jszip.min.js'];
const WASM = ['vision_wasm_internal', 'vision_wasm_nosimd_internal'].map(n => 'mediapipe/wasm/' + n);
const ZIP_FALLBACK = true;   /* base64 copies for WebViews that block file reads (bigger ZIP) */
function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const binScript = (path, bytes) => `window.ASTRA_BIN=window.ASTRA_BIN||{};window.ASTRA_BIN['${path}']='${toBase64(bytes)}';`;
async function downloadZip() {
  const button = $('btnZip'), box = $('okbox');
  button.disabled = true;
  box.className = 'msg ok show';
  box.textContent = 'Gerando ZIP…';
  try {
    if (!window.JSZip) await loadScript('libs/jszip.min.js');
    const zip = new window.JSZip();
    for (const f of TEXT_FILES.concat(WASM.map(w => w + '.js'))) zip.file(f, await readLocal(f));
    zip.file('mediapipe/vision_bundle.js', wrapVision(new TextDecoder().decode(await readLocal('mediapipe/vision_bundle.js'))));
    for (const f of WASM.map(w => w + '.wasm').concat('mediapipe/hand_landmarker.task')) zip.file(f, await readLocal(f));
    if (ZIP_FALLBACK) {
      const wasm = WASM[0] + '.wasm', task = 'mediapipe/hand_landmarker.task';
      zip.file('mediapipe/wasm_bin.js', binScript(wasm, new Uint8Array(await readLocal(wasm))));
      zip.file('mediapipe/model_bin.js', binScript(task, new Uint8Array(await readLocal(task))));
    }
    const url = URL.createObjectURL(await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'AstraVR.zip';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    box.textContent = 'ZIP gerado.';
  } catch (e) {
    box.className = 'msg warn show';
    box.textContent = 'ZIP falhou: ' + (e.message || e);
  } finally { button.disabled = false; }
}

function enterVR() {
  const el = document.documentElement;
  try {
    const r = el.requestFullscreen && el.requestFullscreen();
    if (r && r.catch) r.catch(() => {});
  } catch (e) {}
  try {
    const o = screen.orientation;
    if (o && o.lock) o.lock('landscape').catch(() => {});
  } catch (e) {}
  document.body.classList.add('vr');
  $('start').classList.add('hide');
  lastHandSeen = performance.now();
  lastStatusKey = '';
  if (!camOk) startCamera().then(() => checkOrientation());
  else initHands();
  setTimeout(() => { if (!sensorOn) toast('Sem sensor: arraste a tela para olhar ao redor.'); }, 3000);
  checkOrientation();
  toast('Junte polegar e indicador para clicar. Olhe para a Dock.');
}

/* ---------- main loop ---------- */
let lastT = performance.now();
let lastStatusAt = 0;
let fpsN = 0, fpsAt = 0, statsText = '';
let lastRenderAt = -1;
function frame(now) {
  requestAnimationFrame(frame);
  /* frame pacing: on a 120 Hz panel, draw once per 1000/S.fps ms (60 or 72).
     A late frame resyncs the clock instead of firing a burst of catch-up frames. */
  const period = 1000 / S.fps;
  if (lastRenderAt >= 0 && now - lastRenderAt < period - 2) return;
  lastRenderAt = (lastRenderAt >= 0 && now - lastRenderAt < period * 1.5) ? lastRenderAt + period : now;
  if (now - rvfcAt > 200) pumpHands();
  cinema = findCinema();
  fpsN++;
  /* FPS counter: rendered frames, refreshed every 500 ms (not per frame) */
  if (now - fpsAt >= 500) {
    const k = 1000 / (now - fpsAt);
    const st = `FPS ${Math.round(fpsN * k)} / ${S.fps} · px ${S.pr.toFixed(2)} · lente ${S.lens ? S.lens.toFixed(2) : 'direta'} · IA ${Math.round(aiCount * k)}/s`;
    if (st !== statsText) { statsText = st; for (let i = 0; i < windows.length; i++) if (windows[i].type === 'settings' && windows[i].inView) windows[i].panel.invalidate(); }
    fpsN = aiCount = aiMs = 0; fpsAt = now;
  }
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  updateHead();
  computeMode(now);
  updateHandVisuals(dt);
  updateDock(dt);
  updateGrab(dt, now);
  updateSpawn(dt);
  scene.updateMatrixWorld();
  updateInteract(dt);
  if (now - lastStatusAt > 250) { lastStatusAt = now; updateHandStatus(now); }
  updateCameras();
  cullWindows();
  dock.render();
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    w.group.visible = w.inView;
    if (w.frame) w.frame.visible = w.view === 'player';
    if (!w.inView) continue;
    w.panel.render();
    if (w.kbOpen && w.kb) w.kb.render();
  }
  renderFrame();
}
requestAnimationFrame(frame);
initHands();
if (ptVideo.requestVideoFrameCallback) ptVideo.requestVideoFrameCallback(onCameraFrame);

