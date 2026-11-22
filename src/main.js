import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { conflicts, isSolved } from './engine.js';
import { MODES, DIFFICULTIES } from './modes.js';
import { humanSolve, LEVELS } from './human.js';

// ---------- Réglages ----------
const COLOR_SETS = {
  4: ['#ff4d5e', '#ffd23f', '#3ddc84', '#4d8dff'],
  9: ['#ff4d5e', '#ff9a3c', '#ffe14d', '#3ddc84', '#3fe0e8', '#4d7dff', '#a45cff', '#ff6ad5', '#f2f2f2'],
};
const COLOR_NAMES = {
  4: ['rouge', 'jaune', 'vert', 'bleu'],
  9: ['rouge', 'orange', 'jaune', 'vert', 'cyan', 'bleu', 'violet', 'rose', 'blanc'],
};

const SETTINGS_KEY = 'sudoku3d-settings-v2';
const settings = Object.assign(
  { mode: 'cube4', difficulty: 'medium', colors: false, showAll: false, spread: { cube4: 1.5, cube9: 1.25 } },
  readJSON(SETTINGS_KEY),
);
function saveSettings() { writeJSON(SETTINGS_KEY, settings); }

function readJSON(key) {
  try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* stockage indisponible */ }
}

// ---------- État ----------
let rules = null;
let view = null;
const game = {
  puzzle: null, solution: null, grid: null, notes: null,
  selected: -1, notesMode: false, solved: false,
  elapsedBase: 0, startTime: 0, history: [], ready: false,
};
let badSet = new Set();
// Plan de travail (tranche active) dans le cube.
const slice = { axis: 'z', layer: 0 };
const AXES = ['x', 'y', 'z'];

// ---------- Scène ----------
const host = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0f18);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.enablePan = false;

scene.add(new THREE.AmbientLight(0xffffff, 0.75));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(5, 10, 7);
scene.add(sun);
const fill = new THREE.DirectionalLight(0x8fb4ff, 0.5);
fill.position.set(-6, -4, -5);
scene.add(fill);

const root = new THREE.Group();
scene.add(root);

let dirty = true;
const redraw = () => { dirty = true; };
controls.addEventListener('change', redraw);

// ---------- Textures des étiquettes ----------
const texCache = new Map();
function texture(key, draw) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  draw(ctx);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  texCache.set(key, tex);
  return tex;
}
const digitTex = (v, color) => texture(`d${v}${color}`, (ctx) => {
  ctx.font = 'bold 92px system-ui, sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeStyle = '#0008';
  ctx.strokeText(String(v), 64, 70);
  ctx.fillStyle = color;
  ctx.fillText(String(v), 64, 70);
});
const crossTex = () => texture('cross', (ctx) => {
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#000a';
  ctx.lineWidth = 26;
  ctx.beginPath(); ctx.moveTo(34, 34); ctx.lineTo(94, 94); ctx.moveTo(94, 34); ctx.lineTo(34, 94); ctx.stroke();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 14;
  ctx.stroke();
});
const axisTex = (name, color) => texture(`axis${name}`, (ctx) => {
  ctx.font = 'bold 90px system-ui, sans-serif';
  ctx.fillStyle = color;
  ctx.fillText(name, 64, 70);
});
const dotTex = () => texture('dot', (ctx) => {
  ctx.fillStyle = '#000a';
  ctx.beginPath(); ctx.arc(64, 64, 16, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(64, 64, 10, 0, Math.PI * 2); ctx.fill();
});
function notesTex(mask) {
  const { b, n } = rules;
  const colors = settings.colors;
  return texture(`n${n}-${mask}-${colors}`, (ctx) => {
    const step = 112 / b;
    ctx.font = `600 ${Math.round(step * 0.8)}px system-ui, sans-serif`;
    for (let v = 1; v <= n; v++) {
      if (!(mask & (1 << (v - 1)))) continue;
      const cx = 8 + step * ((v - 1) % b) + step / 2;
      const cy = 8 + step * Math.floor((v - 1) / b) + step / 2;
      if (colors) {
        ctx.fillStyle = COLOR_SETS[n][v - 1];
        ctx.beginPath(); ctx.arc(cx, cy, step * 0.3, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = '#c3cce0';
        ctx.fillText(String(v), cx, cy + 3);
      }
    }
  });
}

// ---------- Couleurs des cases ----------
const C = {
  empty: new THREE.Color(0x2a3550),
  emptyPeer: new THREE.Color(0x3a5486),
  given: new THREE.Color(0x4a5a80),
  user: new THREE.Color(0x1d6a96),
  bad: new THREE.Color(0xa8323e),
  // Sélection en gris neutre, pour ne pas la confondre avec une valeur (jaune…).
  sel: new THREE.Color(0x2e3238),
  selEmpty: new THREE.Color(0x8a909c),
  hint: new THREE.Color(0x1f7a80),
};
const tmp = new THREE.Color();

function cellColor(i, peer) {
  const v = game.grid[i];
  if (settings.colors && v) return tmp.set(COLOR_SETS[rules.n][v - 1]);
  if (!v && i === game.selected) return tmp.copy(C.selEmpty);
  if (badSet.has(i)) return tmp.copy(C.bad);
  if (!v && game.hint?.has(i)) return tmp.copy(C.hint);
  if (!v) return tmp.copy(peer ? C.emptyPeer : C.empty);
  return tmp.copy(game.puzzle[i] ? C.given : C.user);
}

function cellLabel(i) {
  const v = game.grid[i];
  const bad = badSet.has(i);
  if (settings.colors) {
    if (bad) return crossTex();
    if (v && game.puzzle[i]) return dotTex();
    if (!v && game.notes[i]) return notesTex(game.notes[i]);
    return null;
  }
  if (v) return digitTex(v, bad ? '#ffc2c2' : game.puzzle[i] ? '#ffffff' : '#bfe9ff');
  if (game.notes[i]) return notesTex(game.notes[i]);
  return null;
}

// ---------- Vue cube ----------
function createCubeView() {
  const { n, b } = rules;
  const cellSize = 0.78;
  const geo = new THREE.BoxGeometry(cellSize, cellSize, cellSize);
  const cells = [];
  for (let i = 0; i < rules.size; i++) {
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      transparent: true, roughness: 0.45, metalness: 0.05, depthWrite: false,
    }));
    mesh.userData.index = i;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    sprite.scale.set(0.72, 0.72, 1);
    sprite.renderOrder = 2;
    mesh.add(sprite);
    root.add(mesh);
    cells.push({ mesh, sprite });
  }

  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
    new THREE.LineBasicMaterial({ color: 0x5b9dff, transparent: true, opacity: 0.35 }),
  );
  root.add(outline);

  // Axes X / Y / Z partant d'un coin du cube.
  const axes = new THREE.Group();
  root.add(axes);
  function buildAxes() {
    axes.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    axes.clear();
    const half = extent + 0.25;
    const o = new THREE.Vector3(-half, -half, half);
    for (const [name, dir, color] of [
      ['X', new THREE.Vector3(1, 0, 0), '#ff7b7b'],
      ['Y', new THREE.Vector3(0, 1, 0), '#7bff9a'],
      ['Z', new THREE.Vector3(0, 0, -1), '#7bb8ff'],
    ]) {
      const end = o.clone().addScaledVector(dir, half * 2 + 0.5);
      axes.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([o, end]),
        new THREE.LineBasicMaterial({ color }),
      ));
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: axisTex(name, color), transparent: true, depthTest: false }));
      label.renderOrder = 4;
      label.position.copy(end).addScaledVector(dir, 0.35);
      label.scale.set(0.55, 0.55, 1);
      axes.add(label);
    }
  }
  const sliceFrame = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
    new THREE.LineBasicMaterial({ color: 0x5b9dff }),
  );
  root.add(sliceFrame);
  const slicePlane = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0x5b9dff, transparent: true, opacity: 0.05, depthWrite: false }),
  );
  root.add(slicePlane);

  // Séparations des blocs b×b dans le plan de travail.
  const zoneCount = (b - 1) * 2; // lignes par plan
  const zoneGeo = new THREE.BufferGeometry();
  zoneGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(zoneCount * 2 * 3), 3));
  const zoneLines = new THREE.LineSegments(
    zoneGeo,
    new THREE.LineBasicMaterial({ color: 0x8fb8ff, transparent: true, opacity: 0.55, depthWrite: false }),
  );
  zoneLines.renderOrder = 1;
  root.add(zoneLines);

  const selBox = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.92, 0.92, 0.92)),
    new THREE.LineBasicMaterial({ color: 0xe6e9ef }),
  );
  selBox.renderOrder = 3;
  root.add(selBox);

  const bandGap = 0.3;
  const coord = (t, spread) => (t - (n - 1) / 2) * spread + (Math.floor(t / b) - (b - 1) / 2) * bandGap;
  let extent = 1;

  function layout() {
    const spread = settings.spread[settings.mode];
    for (let i = 0; i < rules.size; i++) {
      const [x, y, z] = rules.coords(i);
      // z de la grille part vers le fond (-Z de three.js).
      cells[i].mesh.position.set(coord(x, spread), coord(y, spread), -coord(z, spread));
    }
    extent = coord(n - 1, spread) + cellSize / 2;
    outline.scale.setScalar(extent * 2 + 0.25);
    buildAxes();
  }

  function style() {
    const sel = game.selected;
    const peers = sel >= 0 ? new Set(rules.peers[sel]) : null;
    const big = n > 4;
    for (let i = 0; i < rules.size; i++) {
      const { mesh, sprite } = cells[i];
      const v = game.grid[i];
      const inSlice = rules.coords(i)[AXES.indexOf(slice.axis)] === slice.layer;
      const isPeer = peers?.has(i) && (inSlice || settings.showAll);
      // 'on' : case du plan de travail (ou tout le cube si « tout afficher ») ; 'far' : le reste.
      // Les cases en conflit restent toujours visibles, même hors du plan de travail,
      // pour qu'on voie avec quelle case la valeur entre en conflit.
      const level = i === sel ? 'sel' : settings.showAll ? 'all' : inSlice || game.hint?.has(i) || badSet.has(i) ? 'on' : 'far';
      mesh.material.color.copy(cellColor(i, isPeer));
      mesh.material.emissive.copy(i === sel ? C.sel : tmp.setHex(0));
      const op = {
        sel: 1,
        on: v ? 0.92 : 0.45,
        all: v ? (big ? 0.6 : 0.85) : big ? 0.1 : 0.3,
        far: big ? 0.03 : 0.06,
      }[level];
      // En mode couleurs, les cases colorées sont toujours opaques : des couleurs vues
      // à travers d'autres couleurs se mélangent et deviennent illisibles.
      // Hors du plan de travail, elles deviennent des mini-cubes, un peu assombris,
      // pour voir toutes les couleurs sans masquer le plan.
      const colored = settings.colors && v;
      const mini = colored && level === 'far';
      const solid = !!colored;
      if (mesh.material.transparent === solid) {
        mesh.material.transparent = !solid;
        mesh.material.depthWrite = solid;
        mesh.material.needsUpdate = true;
      }
      mesh.material.opacity = solid ? 1 : op;
      if (mini) mesh.material.color.multiplyScalar(0.8);
      // Les cases remplies par le joueur sont un peu plus petites que les indices.
      const userFilled = colored && !game.puzzle[i];
      mesh.scale.setScalar(mini ? (big ? 0.2 : 0.3) : userFilled ? 0.7 : 1);
      sprite.scale.setScalar(userFilled ? 1.03 : 0.72);

      const map = mini ? null : cellLabel(i);
      sprite.visible = !!map;
      if (map) {
        sprite.material.map = map;
        sprite.material.opacity = level === 'far' ? (big ? 0.06 : 0.14) : level === 'all' && big ? 0.6 : 1;
        sprite.material.needsUpdate = true;
      }
    }
    selBox.visible = sel >= 0;
    if (sel >= 0) selBox.position.copy(cells[sel].mesh.position);

    // Cadre du plan de travail.
    const spread = settings.spread[settings.mode];
    const span = extent * 2 + 0.12;
    const at = coord(slice.layer, spread);
    const thick = cellSize + 0.14;
    const size = { x: [thick, span, span], y: [span, thick, span], z: [span, span, thick] }[slice.axis];
    const pos = { x: [at, 0, 0], y: [0, at, 0], z: [0, 0, -at] }[slice.axis];
    for (const o of [sliceFrame, slicePlane]) {
      o.scale.set(...size);
      o.position.set(...pos);
      o.visible = !settings.showAll;
    }

    // Lignes entre les blocs, au milieu de l'espace séparant deux bandes.
    const half = span / 2;
    const k = AXES.indexOf(slice.axis);
    const inPlane = [0, 1, 2].filter((a) => a !== k);
    const arr = zoneGeo.attributes.position.array;
    let p = 0;
    const put = (c) => { arr[p++] = c[0]; arr[p++] = c[1]; arr[p++] = -c[2]; };
    for (const a of inPlane) {
      const other = inPlane.find((o) => o !== a);
      for (let band = 1; band < b; band++) {
        const at2 = (coord(band * b - 1, spread) + coord(band * b, spread)) / 2;
        const p0 = [0, 0, 0], p1 = [0, 0, 0];
        p0[k] = p1[k] = at;
        p0[a] = p1[a] = at2;
        p0[other] = -half;
        p1[other] = half;
        put(p0);
        put(p1);
      }
    }
    zoneGeo.attributes.position.needsUpdate = true;
    zoneGeo.computeBoundingSphere();
    zoneLines.visible = !settings.showAll;
  }

  function move(i, key, shift) {
    let [x, y, z] = rules.coords(i);
    const clamp = (t) => Math.max(0, Math.min(n - 1, t));
    if (key === 'ArrowLeft') x--;
    if (key === 'ArrowRight') x++;
    if (key === 'ArrowUp') y++;
    if (key === 'ArrowDown') y--;
    if (key === 'PageUp') z++;
    if (key === 'PageDown') z--;
    return rules.index(clamp(x), clamp(y), clamp(z));
  }

  return {
    cells, layout, style, move,
    radius: () => (extent + 0.6) * Math.sqrt(3),
    cameraDir: new THREE.Vector3(6.5, 5.5, 8.5).normalize(),
    hasSpread: true,
    hasSlice: true,
  };
}

// ---------- Vue tore ----------
function createTorusView() {
  const { n, b, offset } = rules;
  const R = 3.3, r = 1.3;
  const gapT = 0.035, gapP = 0.05, seg = 6;
  const point = (t, p, out) => out.set((R + r * Math.cos(p)) * Math.cos(t), r * Math.sin(p), (R + r * Math.cos(p)) * Math.sin(t));
  const cells = [];
  const shade = [];
  const labelGeo = new THREE.PlaneGeometry(0.6, 0.6);

  for (let i = 0; i < rules.size; i++) {
    const [u, v] = rules.coords(i);
    const t0 = (2 * Math.PI * u) / n + gapT, t1 = (2 * Math.PI * (u + 1)) / n - gapT;
    const p0 = (2 * Math.PI * v) / n + gapP, p1 = (2 * Math.PI * (v + 1)) / n - gapP;
    const pos = [], idx = [];
    const P = new THREE.Vector3();
    for (let a = 0; a <= seg; a++) {
      for (let c = 0; c <= seg; c++) {
        point(t0 + ((t1 - t0) * a) / seg, p0 + ((p1 - p0) * c) / seg, P);
        pos.push(P.x, P.y, P.z);
      }
    }
    for (let a = 0; a < seg; a++) {
      for (let c = 0; c < seg; c++) {
        const k = a * (seg + 1) + c;
        idx.push(k, k + 1, k + seg + 1, k + 1, k + seg + 2, k + seg + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
      roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide,
    }));
    mesh.userData.index = i;

    // L'étiquette est plaquée sur la tuile (plan tangent au centre), pas tournée vers la caméra.
    const tc = (t0 + t1) / 2, pc = (p0 + p1) / 2;
    const centre = point(tc, pc, new THREE.Vector3());
    const normal = new THREE.Vector3(Math.cos(pc) * Math.cos(tc), Math.sin(pc), Math.cos(pc) * Math.sin(tc));
    const sprite = new THREE.Mesh(labelGeo, new THREE.MeshBasicMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    }));
    sprite.position.copy(centre).addScaledVector(normal, 0.04);
    sprite.userData.normal = normal;
    mesh.add(sprite);
    root.add(mesh);
    cells.push({ mesh, sprite });

    // Damier des blocs (décalés de `offset`), pour qu'on les distingue.
    const bu = Math.floor(((u - offset + n) % n) / b), bv = Math.floor(((v - offset + n) % n) / b);
    shade.push((bu + bv) % 2 ? 0.62 : 1.1);
  }

  function style() {
    const sel = game.selected;
    const peers = sel >= 0 ? new Set(rules.peers[sel]) : null;
    for (let i = 0; i < rules.size; i++) {
      const { mesh, sprite } = cells[i];
      const v = game.grid[i];
      const isPeer = peers?.has(i);
      mesh.material.color.copy(cellColor(i, isPeer));
      if (!(settings.colors && v)) mesh.material.color.multiplyScalar(shade[i]);
      mesh.material.emissive.copy(i === sel ? C.sel : tmp.setHex(0));
      mesh.material.emissiveIntensity = i === sel ? 1.6 : 1;
      const map = cellLabel(i);
      sprite.visible = !!map;
      if (map) { sprite.material.map = map; sprite.material.needsUpdate = true; }
    }
  }

  // Fait tourner chaque étiquette sur sa tuile pour qu'elle reste lisible
  // (le haut du chiffre suit le haut de l'écran).
  const camUp = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(), basis = new THREE.Matrix4();
  function orient() {
    camUp.setFromMatrixColumn(camera.matrixWorld, 1);
    for (const { sprite } of cells) {
      const nrm = sprite.userData.normal;
      up.copy(camUp).addScaledVector(nrm, -camUp.dot(nrm));
      if (up.lengthSq() < 1e-6) continue;
      up.normalize();
      right.crossVectors(up, nrm);
      sprite.quaternion.setFromRotationMatrix(basis.makeBasis(right, up, nrm));
    }
  }

  function move(i, key) {
    const [u, v] = rules.coords(i);
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[key];
    return rules.index(u + d[0], v + d[1]);
  }

  return {
    cells, layout() {}, style, move, orient,
    radius: () => R + r + 0.2,
    cameraDir: new THREE.Vector3(0, 0.9, 1).normalize(),
    hasSpread: false,
    hasSlice: false,
  };
}

// ---------- Caméra ----------
const topbar = document.querySelector('.topbar');
const bottombar = document.querySelector('.bottombar');

// Cadre la forme dans la zone visible entre les deux barres.
function fitCamera(resetDirection = false) {
  const w = window.innerWidth, h = window.innerHeight;
  const top = topbar.offsetHeight, bottom = bottombar.offsetHeight;
  const availH = Math.max(100, h - top - bottom);
  camera.aspect = w / h;
  camera.setViewOffset(w, h, 0, (bottom - top) / 2, w, h);
  camera.updateProjectionMatrix();

  const vHalf = THREE.MathUtils.degToRad(camera.fov / 2);
  const vVisible = Math.atan(Math.tan(vHalf) * (availH / h));
  const hHalf = Math.atan(Math.tan(vHalf) * (w / h));
  const dist = view.radius() / Math.sin(Math.min(vVisible, hHalf));
  if (resetDirection) camera.position.copy(view.cameraDir);
  camera.position.setLength(dist);
  controls.minDistance = dist * 0.35;
  controls.maxDistance = dist * 2.5;
  redraw();
}

function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  if (view) fitCamera();
}
window.addEventListener('resize', resize);

// ---------- Sélection au toucher ----------
const raycaster = new THREE.Raycaster();
let downPos = null;
let lastTap = null;
renderer.domElement.addEventListener('pointerdown', (e) => { downPos = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', (e) => {
  if (!downPos || !view) return;
  const moved = Math.hypot(e.clientX - downPos[0], e.clientY - downPos[1]);
  downPos = null;
  if (moved > 8) return;
  const rect = renderer.domElement.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1,
  ), camera);
  let hits = [...new Set(raycaster.intersectObjects(view.cells.map((c) => c.mesh), false).map((h) => h.object.userData.index))];
  // Les cases du plan de travail passent avant celles (presque invisibles) du reste du cube.
  if (view.hasSlice && !settings.showAll) {
    const on = hits.filter((i) => inSlice(i));
    if (on.length) hits = on;
  }
  if (!hits.length) { lastTap = null; select(-1); return; }

  // Toucher de nouveau au même endroit : on passe à la case suivante derrière.
  let k = 0;
  if (lastTap && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 14 && hits[0] === lastTap.first) {
    k = (hits.indexOf(game.selected) + 1) % hits.length;
  }
  lastTap = { x: e.clientX, y: e.clientY, first: hits[0] };
  select(hits[k]);
});

// ---------- Rendu ----------
function render() {
  if (!game.grid) return;
  badSet = conflicts(rules, game.grid);
  view.style();
  renderValues();
  renderSliceBar();
  redraw();
}

function animate() {
  controls.update();
  if (dirty) {
    dirty = false;
    camera.updateMatrixWorld();
    view?.orient?.();
    renderer.render(scene, camera);
  }
  requestAnimationFrame(animate);
}

// ---------- Barre de saisie ----------
const valuesEl = document.getElementById('values');
function buildValues() {
  valuesEl.innerHTML = '';
  const n = rules.n;
  valuesEl.style.setProperty('--n', n);
  valuesEl.classList.toggle('many', n > 4);
  for (let v = 1; v <= n; v++) {
    const btn = document.createElement('button');
    if (settings.colors) {
      btn.className = 'swatch';
      btn.style.background = COLOR_SETS[n][v - 1];
      btn.setAttribute('aria-label', COLOR_NAMES[n][v - 1]);
    } else {
      btn.textContent = v;
    }
    btn.addEventListener('click', () => input(v));
    valuesEl.appendChild(btn);
  }
}

function renderValues() {
  const n = rules.n;
  const counts = new Array(n + 1).fill(0);
  for (const v of game.grid) counts[v]++;
  const perValue = rules.size / n;
  const selVal = game.selected >= 0 ? game.grid[game.selected] : 0;
  [...valuesEl.children].forEach((btn, k) => {
    btn.classList.toggle('done', counts[k + 1] >= perValue);
    btn.classList.toggle('active', selVal === k + 1);
  });
}

// ---------- Actions ----------
function inSlice(i) {
  return rules.coords(i)[AXES.indexOf(slice.axis)] === slice.layer;
}

function select(i, keepHint = false) {
  if (!keepHint) game.hint = null;
  game.selected = i;
  if (i >= 0 && view.hasSlice) slice.layer = rules.coords(i)[AXES.indexOf(slice.axis)];
  render();
}

function setAxis(axis) {
  slice.axis = axis;
  if (game.selected >= 0) slice.layer = rules.coords(game.selected)[AXES.indexOf(axis)];
  render();
}

// Change de couche ; la sélection suit en gardant sa position dans le plan.
function setLayer(layer) {
  layer = Math.max(0, Math.min(rules.n - 1, layer));
  if (game.selected >= 0) {
    const c = rules.coords(game.selected);
    c[AXES.indexOf(slice.axis)] = layer;
    game.selected = rules.index(...c);
  }
  slice.layer = layer;
  render();
}

function renderSliceBar() {
  const bar = document.getElementById('slicebar');
  bar.hidden = !view.hasSlice || settings.showAll;
  document.querySelectorAll('#axis-seg button').forEach((b) => b.classList.toggle('on', b.dataset.axis === slice.axis));
  document.getElementById('layer-label').textContent = `${slice.axis.toUpperCase()} = ${slice.layer + 1} / ${rules.n}`;
}

function snapshot() {
  game.history.push({ grid: Uint8Array.from(game.grid), notes: Uint16Array.from(game.notes) });
  if (game.history.length > 300) game.history.shift();
}

function input(v) {
  const i = game.selected;
  if (!game.ready || i < 0 || game.puzzle[i] || game.solved) return;
  game.hint = null;
  snapshot();
  if (v && game.notesMode && !game.grid[i]) {
    game.notes[i] ^= 1 << (v - 1);
  } else {
    game.grid[i] = game.grid[i] === v ? 0 : v;
    if (game.grid[i]) for (const j of rules.peers[i]) game.notes[j] &= ~(1 << (v - 1));
  }
  if (!v) game.notes[i] = 0;
  render();
  if (isSolved(rules, game.grid)) win();
  save();
}

function undo() {
  const prev = game.history.pop();
  if (!prev || game.solved) return;
  game.grid = prev.grid;
  game.notes = prev.notes;
  render();
  save();
}

function setNotesMode(on) {
  game.notesMode = on;
  document.getElementById('notes').setAttribute('aria-pressed', String(on));
}

// ---------- Indices ----------
const toast = document.getElementById('toast');
let toastTimer = 0;
function showToast(text) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 8000);
}
toast.addEventListener('click', () => { toast.hidden = true; });

const valueName = (v) => (settings.colors ? `le ${COLOR_NAMES[rules.n][v - 1]}` : `le ${v}`);
const capital = (t) => t[0].toUpperCase() + t.slice(1);

// Décrit une unité en mots, et dit quel plan de travail la montre le mieux.
function describeUnit(u) {
  const cs = rules.units[u].map((i) => rules.coords(i));
  const fixed = cs[0].map((_, k) => k).filter((k) => cs.every((c) => c[k] === cs[0][k]));
  if (rules.kind === 'torus') {
    if (fixed.length === 1) return { text: fixed[0] === 1 ? 'cet anneau autour du trou' : 'cet anneau autour du tube' };
    return { text: `ce bloc ${rules.b}×${rules.b}` };
  }
  const name = (k) => AXES[k].toUpperCase();
  if (fixed.length === 2) {
    const along = [0, 1, 2].find((k) => !fixed.includes(k));
    const plane = fixed.includes(AXES.indexOf(slice.axis)) ? AXES.indexOf(slice.axis) : fixed[0];
    return { text: `la ligne selon ${name(along)}`, plane, layer: cs[0][plane] };
  }
  const plane = fixed[0];
  return { text: `ce bloc ${rules.b}×${rules.b} de la tranche ${name(plane)} = ${cs[0][plane] + 1}`, plane, layer: cs[0][plane] };
}

function hint() {
  if (!game.ready || game.solved) return;
  // 1. Une case remplie est fausse : on la montre d'abord.
  const wrong = game.grid.findIndex((v, i) => v && !game.puzzle[i] && v !== game.solution[i]);
  if (wrong >= 0) {
    game.hints++;
    select(wrong);
    showToast('Cette case est fausse.');
    save();
    return;
  }
  // 2. Sinon, la prochaine déduction logique.
  const res = humanSolve(rules, game.grid, { maxLevel: 3, record: true, stopAtPlacement: true });
  const step = res.steps.findLast((s) => s.type === 'place');
  if (!step) { showToast('Aucune déduction simple trouvée.'); return; }
  game.hints++;
  const prior = [...new Set(res.steps.filter((s) => s.type === 'eliminate').map((s) => s.technique))];
  const prefix = prior.length
    ? `Après avoir éliminé des candidats (${prior.map((t) => (t === 'locked' ? LEVELS[2] : LEVELS[3])).join(', ')}) : `
    : '';
  let text;
  if (step.technique === 'hiddenSingle') {
    const unit = describeUnit(step.unit);
    if (view.hasSlice && unit.plane !== undefined) slice.axis = AXES[unit.plane];
    game.hint = new Set(rules.units[step.unit]);
    text = `${capital(valueName(step.value))} ne peut aller qu'ici dans ${unit.text}.`;
  } else {
    game.hint = null;
    const where = rules.kind === 'torus' ? 'sur ses deux anneaux ou dans son bloc' : 'sur ses lignes ou dans ses blocs';
    text = `Ici, seul ${valueName(step.value)} est possible : les autres valeurs sont déjà ${where}.`;
  }
  select(step.cell, true);
  showToast(prefix ? prefix + text[0].toLowerCase() + text.slice(1) : text);
  save();
}
document.getElementById('hint').addEventListener('click', hint);

// ---------- Chrono ----------
function elapsed() {
  return game.solved ? game.elapsedBase : game.elapsedBase + (performance.now() - game.startTime);
}
function fmtTime(ms) {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  return m >= 60
    ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
    : `${m}:${String(s % 60).padStart(2, '0')}`;
}
setInterval(() => {
  if (game.ready && !game.solved && !document.hidden) document.getElementById('timer').textContent = fmtTime(elapsed());
}, 500);
document.addEventListener('visibilitychange', () => {
  if (!game.ready) return;
  if (document.hidden) { game.elapsedBase = elapsed(); save(); } else { game.startTime = performance.now(); }
});

function win() {
  game.elapsedBase = elapsed();
  game.solved = true;
  game.selected = -1;
  render();
  document.getElementById('win-text').textContent =
    `${MODES[settings.mode].label} (${DIFFICULTIES[game.difficulty].toLowerCase()}) résolu en ${fmtTime(game.elapsedBase)}`
    + (game.hints ? `, avec ${game.hints} indice${game.hints > 1 ? 's' : ''}.` : ', sans indice !');
  document.getElementById('win').hidden = false;
}

// ---------- Sauvegarde ----------
const saveKey = (mode) => `sudoku3d-game-v2-${mode}`;
function save() {
  if (!game.ready) return;
  writeJSON(saveKey(settings.mode), {
    puzzle: [...game.puzzle], solution: [...game.solution], grid: [...game.grid], notes: [...game.notes],
    elapsed: elapsed(), solved: game.solved, difficulty: game.difficulty, hints: game.hints,
  });
}
function restore() {
  const d = readJSON(saveKey(settings.mode));
  if (!d.puzzle || d.solved || d.puzzle.length !== rules.size) return false;
  startGame(d.puzzle, d.solution, d.difficulty || 'medium', d.grid, d.notes, d.elapsed, d.hints || 0);
  return true;
}

function startGame(puzzle, solution, difficulty, grid = puzzle, notes = null, elapsedMs = 0, hintsUsed = 0) {
  game.puzzle = Uint8Array.from(puzzle);
  game.solution = Uint8Array.from(solution);
  game.grid = Uint8Array.from(grid);
  game.notes = notes ? Uint16Array.from(notes) : new Uint16Array(rules.size);
  game.difficulty = difficulty;
  game.selected = -1;
  game.solved = false;
  game.history = [];
  game.hints = hintsUsed;
  game.hint = null;
  game.elapsedBase = elapsedMs;
  game.startTime = performance.now();
  game.ready = true;
  document.getElementById('win').hidden = true;
  document.getElementById('timer').textContent = fmtTime(elapsed());
  render();
  save();
}

// ---------- Génération (Web Worker) ----------
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
let requestId = 0;
let pendingDifficulty = 'medium';
const loading = document.getElementById('loading');
const loadingText = document.getElementById('loading-text');
worker.onmessage = (e) => {
  const { id, progress, puzzle, solution } = e.data;
  if (id !== requestId) return;
  if (progress !== undefined) {
    loadingText.textContent = `Génération… ${Math.round(progress * 100)} %`;
    return;
  }
  loading.hidden = true;
  startGame(puzzle, solution, pendingDifficulty);
};

function newGame() {
  game.ready = false;
  pendingDifficulty = settings.difficulty;
  loadingText.textContent = 'Génération…';
  loading.hidden = false;
  document.getElementById('win').hidden = true;
  worker.postMessage({ id: ++requestId, mode: settings.mode, difficulty: settings.difficulty });
}

// ---------- Changement de forme ----------
function disposeView() {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  });
  root.clear();
}

function setMode(mode) {
  if (game.ready) save();
  settings.mode = mode;
  saveSettings();
  rules = MODES[mode].rules();
  disposeView();
  game.grid = null;
  game.ready = false;
  view = rules.kind === 'torus' ? createTorusView() : createCubeView();
  slice.axis = 'z';
  slice.layer = 0;
  view.layout();
  document.getElementById('mode-label').textContent = MODES[mode].label;
  document.getElementById('spread-row').hidden = !view.hasSpread;
  if (view.hasSpread) document.getElementById('spread').value = settings.spread[mode];
  document.getElementById('rules-text').innerHTML = rulesText();
  buildValues();
  buildMenu();
  renderSliceBar();
  fitCamera(true);
  if (!restore()) newGame();
}

function rulesText() {
  const { n, b } = rules;
  const what = settings.colors ? `une des ${n} couleurs` : `un chiffre de 1 à ${n}`;
  if (rules.kind === 'torus') {
    return `<p>Une grille ${n}×${n} enroulée sur un tore. Remplis chaque case avec ${what} de sorte que :</p>
      <ul><li>chaque anneau, dans un sens comme dans l'autre, contienne chaque valeur une fois ;</li>
      <li>chaque bloc ${b}×${b} (repéré par le damier) aussi. Les blocs chevauchent la « couture » du tore.</li></ul>`;
  }
  return `<p>Le cube fait ${n}×${n}×${n}. Remplis chaque case avec ${what} de sorte que :</p>
    <ul><li>chaque ligne, dans les trois directions, contienne chaque valeur une fois ;</li>
    <li>chaque tranche du cube, quelle que soit son orientation, soit un sudoku ${n}×${n} valide (blocs ${b}×${b}).</li></ul>`;
}

// ---------- Menu ----------
const menu = document.getElementById('menu');
function buildMenu() {
  const modeSeg = document.getElementById('mode-seg');
  modeSeg.innerHTML = '';
  for (const [key, m] of Object.entries(MODES)) {
    const btn = document.createElement('button');
    btn.textContent = m.label;
    btn.classList.toggle('on', key === settings.mode);
    btn.addEventListener('click', () => { menu.hidden = true; if (key !== settings.mode) setMode(key); });
    modeSeg.appendChild(btn);
  }
  const diffSeg = document.getElementById('diff-seg');
  diffSeg.innerHTML = '';
  for (const [key, label] of Object.entries(DIFFICULTIES)) {
    const btn = document.createElement('button');
    btn.textContent = label;
    btn.classList.toggle('on', key === settings.difficulty);
    btn.addEventListener('click', () => { settings.difficulty = key; saveSettings(); buildMenu(); });
    diffSeg.appendChild(btn);
  }
  document.getElementById('colors').checked = settings.colors;
  document.getElementById('show-all').checked = settings.showAll;
  document.getElementById('show-all-row').hidden = !view.hasSlice;
}

document.getElementById('menu-btn').addEventListener('click', () => { buildMenu(); menu.hidden = false; });
document.getElementById('menu-close').addEventListener('click', () => { menu.hidden = true; });
menu.addEventListener('click', (e) => { if (e.target === menu) menu.hidden = true; });
document.getElementById('new-game').addEventListener('click', () => { menu.hidden = true; newGame(); });
document.getElementById('win-again').addEventListener('click', newGame);
document.getElementById('colors').addEventListener('change', (e) => {
  settings.colors = e.target.checked;
  saveSettings();
  buildValues();
  document.getElementById('rules-text').innerHTML = rulesText();
  render();
});
document.getElementById('show-all').addEventListener('change', (e) => {
  settings.showAll = e.target.checked;
  saveSettings();
  render();
  fitCamera();
});
document.querySelectorAll('#axis-seg button').forEach((b) => b.addEventListener('click', () => setAxis(b.dataset.axis)));
document.getElementById('layer-down').addEventListener('click', () => setLayer(slice.layer - 1));
document.getElementById('layer-up').addEventListener('click', () => setLayer(slice.layer + 1));
document.getElementById('spread').addEventListener('input', (e) => {
  settings.spread[settings.mode] = Number(e.target.value);
  saveSettings();
  view.layout();
  render();
  fitCamera();
});
document.getElementById('undo').addEventListener('click', undo);
document.getElementById('erase').addEventListener('click', () => input(0));
document.getElementById('notes').addEventListener('click', () => setNotesMode(!game.notesMode));

window.addEventListener('keydown', (e) => {
  if (!menu.hidden) { if (e.key === 'Escape') menu.hidden = true; return; }
  if (!game.ready) return;
  const k = e.key;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') { undo(); e.preventDefault(); return; }
  if (/^[1-9]$/.test(k) && Number(k) <= rules.n) { input(Number(k)); return; }
  if (k === 'Backspace' || k === 'Delete' || k === '0') { input(0); e.preventDefault(); return; }
  if (k === 'n' || k === 'N') { setNotesMode(!game.notesMode); return; }
  if (k === 'h' || k === 'H' || k === '?') { hint(); return; }
  if (k === 'Escape') { select(-1); return; }
  if (view.hasSlice && ['x', 'y', 'z'].includes(k)) { setAxis(k); return; }
  if (view.hasSlice && (k === 'PageUp' || k === 'PageDown' || (e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')))) {
    e.preventDefault();
    setLayer(slice.layer + (k === 'PageUp' || k === 'ArrowUp' ? 1 : -1));
    return;
  }
  if (k.startsWith('Arrow')) {
    e.preventDefault();
    if (game.selected < 0) {
      const c = [0, 0, 0];
      c[AXES.indexOf(slice.axis)] = slice.layer;
      select(view.hasSlice ? rules.index(...c) : 0);
    } else {
      select(view.move(game.selected, k, e.shiftKey));
    }
  }
});

// ---------- Démarrage ----------
resize();
setMode(MODES[settings.mode] ? settings.mode : 'cube4');
animate();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Service worker non enregistré', err));
}
