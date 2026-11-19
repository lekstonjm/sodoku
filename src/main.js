import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { createRules, generate, conflicts, isSolved } from './engine.js';

const B = 2;
const rules = createRules(B);
const N = rules.n;

// ---------- État du jeu ----------
const state = {
  puzzle: new Uint8Array(rules.size),
  solution: new Uint8Array(rules.size),
  grid: new Uint8Array(rules.size),
  notes: new Uint16Array(rules.size),
  selected: -1,
  axis: 'z',
  layer: 0,
  notesMode: false,
  showAll: false,
  spread: 1.5,
  elapsedBase: 0, // temps déjà joué (ms), hors période en cours
  startTime: 0,   // début de la période en cours (performance.now)
  solved: false,
};

// Correspondance entre une case (u, v) de la tranche 2D et la case du cube.
// Les orientations sont choisies pour que la vue 2D corresponde à ce qu'on
// voit du cube depuis la caméra par défaut.
function sliceToCell(axis, layer, col, row) {
  switch (axis) {
    case 'z': return rules.index(col, N - 1 - row, layer);         // vue de face
    case 'y': return rules.index(col, layer, N - 1 - row);         // vue de dessus
    case 'x': return rules.index(layer, N - 1 - row, col);         // vue de droite
  }
}
function cellToSlice(axis, i) {
  const [x, y, z] = rules.coords(i);
  switch (axis) {
    case 'z': return { layer: z, col: x, row: N - 1 - y };
    case 'y': return { layer: y, col: x, row: N - 1 - z };
    case 'x': return { layer: x, col: z, row: N - 1 - y };
  }
}
const axisOf = (i, axis) => rules.coords(i)['xyz'.indexOf(axis)];

// ---------- Scène 3D ----------
const host = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0f1420);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
camera.position.set(6.5, 5.5, 8.5);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 5;
controls.maxDistance = 22;

scene.add(new THREE.AmbientLight(0xffffff, 0.7));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(5, 10, 7);
scene.add(sun);

const cubeGeo = new THREE.BoxGeometry(0.78, 0.78, 0.78);
const cells = [];
const root = new THREE.Group();
scene.add(root);

const COLORS = {
  empty: 0x2a3550,
  given: 0x46557a,
  user: 0x1d5f86,
  bad: 0x8a2e36,
  peer: 0x31456e,
};

const labelCache = new Map();
function labelTexture(text, color, small = false) {
  const key = `${text}|${color}|${small}`;
  if (labelCache.has(key)) return labelCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (small) {
    ctx.font = '600 36px system-ui, sans-serif';
    for (let v = 1; v <= N; v++) {
      if (!text.includes(String(v))) continue;
      const cx = 36 + ((v - 1) % 2) * 56;
      const cy = 38 + Math.floor((v - 1) / 2) * 54;
      ctx.fillText(String(v), cx, cy);
    }
  } else {
    ctx.font = 'bold 96px system-ui, sans-serif';
    ctx.fillText(text, 64, 70);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  labelCache.set(key, tex);
  return tex;
}

for (let i = 0; i < rules.size; i++) {
  const mat = new THREE.MeshStandardMaterial({
    color: COLORS.empty, transparent: true, roughness: 0.5, metalness: 0.05,
  });
  const mesh = new THREE.Mesh(cubeGeo, mat);
  mesh.userData.index = i;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
  sprite.scale.set(0.72, 0.72, 1);
  sprite.renderOrder = 2;
  mesh.add(sprite);
  root.add(mesh);
  cells.push({ mesh, sprite });
}

const selBox = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(0.9, 0.9, 0.9)),
  new THREE.LineBasicMaterial({ color: 0xffd166 }),
);
selBox.renderOrder = 3;
root.add(selBox);

const sliceFrame = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
  new THREE.LineBasicMaterial({ color: 0x5b9dff, transparent: true, opacity: 0.8 }),
);
root.add(sliceFrame);

// Axes repères.
const axesGroup = new THREE.Group();
root.add(axesGroup);
function buildAxes() {
  axesGroup.clear();
  const half = ((N - 1) / 2) * state.spread + 0.6;
  const o = new THREE.Vector3(-half, -half, half);
  const defs = [
    ['X', new THREE.Vector3(1, 0, 0), '#ff7b7b'],
    ['Y', new THREE.Vector3(0, 1, 0), '#7bff9a'],
    ['Z', new THREE.Vector3(0, 0, -1), '#7bb8ff'],
  ];
  for (const [name, dir, color] of defs) {
    const len = half * 2 + 0.4;
    const end = o.clone().addScaledVector(dir, len);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([o, end]),
      new THREE.LineBasicMaterial({ color }),
    );
    axesGroup.add(line);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(name, color), transparent: true }));
    s.position.copy(end).addScaledVector(dir, 0.3);
    s.scale.set(0.5, 0.5, 1);
    axesGroup.add(s);
  }
}

function layoutCells() {
  const off = (N - 1) / 2;
  for (let i = 0; i < rules.size; i++) {
    const [x, y, z] = rules.coords(i);
    // z de la grille va vers le fond (-Z de three.js) pour coller à la vue 2D.
    cells[i].mesh.position.set((x - off) * state.spread, (y - off) * state.spread, (off - z) * state.spread);
  }
  buildAxes();
}

// Recule la caméra pour que tout le cube tienne à l'écran, quel que soit le format.
function fitCamera() {
  const half = ((N - 1) / 2) * state.spread + 0.5;
  const radius = half * Math.sqrt(3) * 1.05;
  const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
  const hHalf = Math.atan(Math.tan(vHalf) * camera.aspect);
  const dist = radius / Math.sin(Math.min(vHalf, hHalf));
  camera.position.setLength(dist);
  controls.maxDistance = dist * 2;
}

function resize() {
  const w = host.clientWidth, h = host.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  fitCamera();
}
new ResizeObserver(resize).observe(host);

// Sélection par clic (en ignorant les glisser-déposer de rotation).
const raycaster = new THREE.Raycaster();
let downPos = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downPos = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downPos) return;
  const moved = Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]);
  downPos = null;
  if (moved > 6) return;
  const rect = renderer.domElement.getBoundingClientRect();
  const p = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1,
  );
  raycaster.setFromCamera(p, camera);
  const hits = raycaster.intersectObjects(cells.map((c) => c.mesh), false);
  if (!hits.length) return;
  // On privilégie les cases de la tranche active (les autres sont presque transparentes).
  const inSlice = hits.find((h) => axisOf(h.object.userData.index, state.axis) === state.layer);
  const hit = state.showAll ? hits[0] : (inSlice || hits[0]);
  select(hit.object.userData.index);
});

function animate() {
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

// ---------- Rendu ----------
let badSet = new Set();

function render3D() {
  const sel = state.selected;
  const peers = sel >= 0 ? new Set(rules.peers[sel]) : new Set();
  for (let i = 0; i < rules.size; i++) {
    const { mesh, sprite } = cells[i];
    const v = state.grid[i];
    const given = !!state.puzzle[i];
    const bad = badSet.has(i);
    const inSlice = axisOf(i, state.axis) === state.layer;

    let color = v ? (given ? COLORS.given : COLORS.user) : COLORS.empty;
    if (peers.has(i) && !v) color = COLORS.peer;
    if (bad) color = COLORS.bad;
    mesh.material.color.setHex(color);
    mesh.material.emissive.setHex(i === sel ? 0x4a3a10 : 0x000000);

    const visible = inSlice || state.showAll;
    mesh.material.opacity = visible ? (v ? 0.92 : 0.45) : 0.06;
    mesh.material.depthWrite = visible;

    if (v) {
      sprite.material.map = labelTexture(String(v), bad ? '#ffb3b3' : given ? '#ffffff' : '#bfe9ff');
    } else if (state.notes[i]) {
      let txt = '';
      for (let k = 1; k <= N; k++) if (state.notes[i] & (1 << (k - 1))) txt += k;
      sprite.material.map = labelTexture(txt, '#aab4cc', true);
    } else {
      sprite.material.map = null;
    }
    sprite.visible = !!sprite.material.map;
    sprite.material.opacity = visible ? 1 : 0.14;
    sprite.material.needsUpdate = true;
  }

  if (sel >= 0) {
    selBox.visible = true;
    selBox.position.copy(cells[sel].mesh.position);
  } else {
    selBox.visible = false;
  }

  // Cadre de la tranche active.
  const span = (N - 1) * state.spread + 1.05;
  const pos = (state.layer - (N - 1) / 2) * state.spread;
  if (state.axis === 'x') { sliceFrame.scale.set(1.05, span, span); sliceFrame.position.set(pos, 0, 0); }
  if (state.axis === 'y') { sliceFrame.scale.set(span, 1.05, span); sliceFrame.position.set(0, pos, 0); }
  if (state.axis === 'z') { sliceFrame.scale.set(span, span, 1.05); sliceFrame.position.set(0, 0, -pos); }
  sliceFrame.visible = !state.showAll;
}

const sliceEl = document.getElementById('slice');
sliceEl.style.setProperty('--n', N);
const sliceButtons = [];
for (let row = 0; row < N; row++) {
  for (let col = 0; col < N; col++) {
    const btn = document.createElement('button');
    btn.className = 'cell';
    if (col % B === B - 1 && col < N - 1) btn.classList.add('bx');
    if (row % B === B - 1 && row < N - 1) btn.classList.add('by');
    btn.addEventListener('click', () => select(sliceToCell(state.axis, state.layer, col, row)));
    sliceEl.appendChild(btn);
    sliceButtons.push({ btn, col, row });
  }
}

function render2D() {
  const sel = state.selected;
  const peers = sel >= 0 ? new Set(rules.peers[sel]) : new Set();
  const selVal = sel >= 0 ? state.grid[sel] : 0;
  for (const { btn, col, row } of sliceButtons) {
    const i = sliceToCell(state.axis, state.layer, col, row);
    const v = state.grid[i];
    btn.classList.toggle('given', !!state.puzzle[i]);
    btn.classList.toggle('bad', badSet.has(i));
    btn.classList.toggle('sel', i === sel);
    btn.classList.toggle('peer', peers.has(i));
    btn.classList.toggle('same', !!selVal && v === selVal && i !== sel);
    if (v) {
      btn.textContent = v;
    } else if (state.notes[i]) {
      btn.textContent = '';
      const notes = document.createElement('div');
      notes.className = 'notes';
      for (let k = 1; k <= N; k++) {
        const s = document.createElement('span');
        s.textContent = state.notes[i] & (1 << (k - 1)) ? k : '';
        notes.appendChild(s);
      }
      btn.appendChild(notes);
    } else {
      btn.textContent = '';
    }
  }

  document.querySelectorAll('#axis button').forEach((b) => b.classList.toggle('on', b.dataset.axis === state.axis));
  document.querySelectorAll('#layers button').forEach((b, k) => b.classList.toggle('on', k === state.layer));
}

function render() {
  badSet = conflicts(rules, state.grid);
  render3D();
  render2D();
}

// ---------- Actions ----------
function select(i) {
  state.selected = i;
  state.layer = axisOf(i, state.axis);
  render();
}

function setAxis(axis) {
  state.axis = axis;
  if (state.selected >= 0) state.layer = axisOf(state.selected, axis);
  render();
}

function setLayer(layer) {
  layer = Math.max(0, Math.min(N - 1, layer));
  if (state.selected >= 0) {
    const pos = cellToSlice(state.axis, state.selected);
    state.selected = sliceToCell(state.axis, layer, pos.col, pos.row);
  }
  state.layer = layer;
  render();
}

function moveSelection(dc, dr) {
  if (state.selected < 0) { select(sliceToCell(state.axis, state.layer, 0, 0)); return; }
  const pos = cellToSlice(state.axis, state.selected);
  const col = (pos.col + dc + N) % N;
  const row = (pos.row + dr + N) % N;
  select(sliceToCell(state.axis, state.layer, col, row));
}

function input(v) {
  const i = state.selected;
  if (i < 0 || state.puzzle[i] || state.solved) return;
  if (v && state.notesMode && !state.grid[i]) {
    state.notes[i] ^= 1 << (v - 1);
  } else {
    state.grid[i] = state.grid[i] === v ? 0 : v;
    if (v) {
      // Retire automatiquement cette note chez les voisins.
      for (const j of rules.peers[i]) state.notes[j] &= ~(1 << (v - 1));
    }
  }
  if (!v) state.notes[i] = 0;
  render();
  if (isSolved(rules, state.grid)) win();
  save();
}

function newGame() {
  const clues = Number(document.getElementById('difficulty').value);
  const { puzzle, solution } = generate(rules, { clues });
  state.puzzle = puzzle;
  state.solution = solution;
  state.grid = Uint8Array.from(puzzle);
  state.notes = new Uint16Array(rules.size);
  state.selected = -1;
  state.solved = false;
  state.elapsedBase = 0;
  state.startTime = performance.now();
  document.getElementById('win').hidden = true;
  render();
  save();
}

// ---------- Sauvegarde locale ----------
const SAVE_KEY = 'sudoku3d-save-v1';

function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      puzzle: [...state.puzzle],
      solution: [...state.solution],
      grid: [...state.grid],
      notes: [...state.notes],
      elapsed: elapsed(),
      solved: state.solved,
      difficulty: document.getElementById('difficulty').value,
    }));
  } catch { /* stockage indisponible : on joue sans sauvegarde */ }
}

function restore() {
  try {
    const d = JSON.parse(localStorage.getItem(SAVE_KEY));
    if (!d || d.solved || d.puzzle?.length !== rules.size) return false;
    state.puzzle = Uint8Array.from(d.puzzle);
    state.solution = Uint8Array.from(d.solution);
    state.grid = Uint8Array.from(d.grid);
    state.notes = Uint16Array.from(d.notes);
    state.elapsedBase = d.elapsed || 0;
    state.startTime = performance.now();
    if (d.difficulty) document.getElementById('difficulty').value = d.difficulty;
    render();
    return true;
  } catch {
    return false;
  }
}

// Le chrono s'arrête quand l'app passe en arrière-plan.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    state.elapsedBase = elapsed();
    save();
  } else {
    state.startTime = performance.now();
  }
});

function elapsed() {
  return state.solved ? state.elapsedBase : state.elapsedBase + (performance.now() - state.startTime);
}

function fmtTime(ms) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function win() {
  state.elapsedBase = elapsed();
  state.solved = true;
  const t = fmtTime(state.elapsedBase);
  document.getElementById('win-text').textContent = `Cube résolu en ${t}.`;
  document.getElementById('win').hidden = false;
}

setInterval(() => {
  if (!state.solved && !document.hidden) document.getElementById('timer').textContent = fmtTime(elapsed());
}, 500);

// ---------- Contrôles ----------
document.querySelectorAll('#axis button').forEach((b) => b.addEventListener('click', () => setAxis(b.dataset.axis)));

const layersEl = document.getElementById('layers');
for (let k = 0; k < N; k++) {
  const b = document.createElement('button');
  b.textContent = k + 1;
  b.addEventListener('click', () => setLayer(k));
  layersEl.appendChild(b);
}

const keypad = document.getElementById('keypad');
for (let v = 1; v <= N; v++) {
  const b = document.createElement('button');
  b.textContent = v;
  b.addEventListener('click', () => input(v));
  keypad.appendChild(b);
}
const erase = document.createElement('button');
erase.textContent = '⌫';
erase.title = 'Effacer';
erase.addEventListener('click', () => input(0));
keypad.appendChild(erase);

const notesBox = document.getElementById('notes');
notesBox.addEventListener('change', () => { state.notesMode = notesBox.checked; });
document.getElementById('show-all').addEventListener('change', (e) => { state.showAll = e.target.checked; render(); });
document.getElementById('spread').addEventListener('input', (e) => {
  state.spread = Number(e.target.value);
  layoutCells();
  fitCamera();
  render();
});
document.getElementById('new-game').addEventListener('click', newGame);
document.getElementById('win-again').addEventListener('click', newGame);

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT') return;
  const k = e.key;
  if (/^[1-9]$/.test(k) && Number(k) <= N) { input(Number(k)); e.preventDefault(); return; }
  if (k === 'Backspace' || k === 'Delete' || k === '0') { input(0); e.preventDefault(); return; }
  if (k === 'n' || k === 'N') { notesBox.checked = !notesBox.checked; state.notesMode = notesBox.checked; return; }
  if (k === 'x' || k === 'y' || k === 'z') { setAxis(k); return; }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[k]) {
    e.preventDefault();
    if (e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) setLayer(state.layer + (k === 'ArrowUp' ? 1 : -1));
    else moveSelection(...arrows[k]);
  }
});

layoutCells();
resize();
if (!restore()) newGame();
animate();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker non enregistré', err));
}
