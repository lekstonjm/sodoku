import { humanSolve } from './human.js';

// Moteur générique : une grille est un ensemble de cases et d'« unités »
// (groupes de n cases qui doivent contenir 1..n une seule fois).
// Les formes (cube, tore) ne font que définir ces unités.

function buildRules({ n, size, units, ...extra }) {
  const peers = Array.from({ length: size }, () => new Set());
  for (const unit of units) {
    for (const i of unit) for (const j of unit) if (i !== j) peers[i].add(j);
  }
  return { n, size, units, peers: peers.map((s) => Int32Array.from(s)), ...extra };
}

// ---------- Cube N×N×N (N = b²) ----------
// Chaque ligne selon X, Y et Z contient 1..N, et chaque tranche plane
// (dans les 3 orientations) est un sudoku valide (blocs b×b).
export function createCubeRules(b = 2) {
  const n = b * b;
  const size = n * n * n;
  const index = (x, y, z) => x + n * y + n * n * z;
  const coords = (i) => [i % n, Math.floor(i / n) % n, Math.floor(i / (n * n))];

  const units = [];
  for (let a = 0; a < n; a++) {
    for (let c = 0; c < n; c++) {
      const lx = [], ly = [], lz = [];
      for (let t = 0; t < n; t++) {
        lx.push(index(t, a, c));
        ly.push(index(a, t, c));
        lz.push(index(a, c, t));
      }
      units.push(lx, ly, lz);
    }
  }
  for (let p = 0; p < n; p++) {
    for (let u0 = 0; u0 < n; u0 += b) {
      for (let v0 = 0; v0 < n; v0 += b) {
        const bz = [], by = [], bx = [];
        for (let du = 0; du < b; du++) {
          for (let dv = 0; dv < b; dv++) {
            bz.push(index(u0 + du, v0 + dv, p));
            by.push(index(u0 + du, p, v0 + dv));
            bx.push(index(p, u0 + du, v0 + dv));
          }
        }
        units.push(bz, by, bx);
      }
    }
  }
  return buildRules({ kind: 'cube', b, n, size, units, index, coords });
}

// ---------- Tore ----------
// Une grille 9×9 classique enroulée sur un tore : les lignes font le tour du
// grand cercle, les colonnes le tour du tube. Les blocs 3×3 sont décalés d'une
// case et chevauchent donc la « couture » (invisible sur le tore).
export function createTorusRules(b = 3, offset = 1) {
  const n = b * b;
  const size = n * n;
  const index = (u, v) => ((u + n) % n) + n * ((v + n) % n);
  const coords = (i) => [i % n, Math.floor(i / n)];
  const units = [];
  for (let a = 0; a < n; a++) {
    const row = [], col = [];
    for (let t = 0; t < n; t++) {
      row.push(index(t, a));
      col.push(index(a, t));
    }
    units.push(row, col);
  }
  for (let u0 = 0; u0 < n; u0 += b) {
    for (let v0 = 0; v0 < n; v0 += b) {
      const box = [];
      for (let du = 0; du < b; du++) {
        for (let dv = 0; dv < b; dv++) box.push(index(u0 + du + offset, v0 + dv + offset));
      }
      units.push(box);
    }
  }
  return buildRules({ kind: 'torus', b, n, size, units, index, coords, offset });
}

// ---------- Outils ----------
const bitCount = (m) => {
  let c = 0;
  while (m) { m &= m - 1; c++; }
  return c;
};

function candidates(rules, grid, i) {
  let used = 0;
  const p = rules.peers[i];
  for (let k = 0; k < p.length; k++) {
    const v = grid[p[k]];
    if (v) used |= 1 << (v - 1);
  }
  return ((1 << rules.n) - 1) & ~used;
}

// Case vide ayant le moins de candidats ; -1 si la grille est pleine.
function pickCell(rules, grid) {
  let best = -1, bestMask = 0, bestCount = 99;
  for (let i = 0; i < rules.size; i++) {
    if (grid[i]) continue;
    const m = candidates(rules, grid, i);
    const c = bitCount(m);
    if (c < bestCount) {
      best = i; bestMask = m; bestCount = c;
      if (c <= 1) break;
    }
  }
  return [best, bestMask];
}

export function shuffle(arr, rand = Math.random) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Compte les solutions jusqu'à `limit`. Renvoie -1 si le budget d'étapes est
// dépassé (on ne sait pas conclure).
export function countSolutions(rules, grid, limit = 2, budget = Infinity) {
  const g = Uint8Array.from(grid);
  let count = 0, steps = 0, aborted = false;
  const rec = () => {
    if (++steps > budget) { aborted = true; return true; }
    const [i, mask] = pickCell(rules, g);
    if (i < 0) { count++; return count >= limit; }
    for (let v = 1; v <= rules.n; v++) {
      if (!(mask & (1 << (v - 1)))) continue;
      g[i] = v;
      if (rec()) return true;
    }
    g[i] = 0;
    return false;
  };
  rec();
  return aborted ? -1 : count;
}

export function solve(rules, grid, rand = Math.random) {
  const g = Uint8Array.from(grid);
  const rec = () => {
    const [i, mask] = pickCell(rules, g);
    if (i < 0) return true;
    const values = [];
    for (let v = 1; v <= rules.n; v++) if (mask & (1 << (v - 1))) values.push(v);
    for (const v of shuffle(values, rand)) {
      g[i] = v;
      if (rec()) return true;
    }
    g[i] = 0;
    return false;
  };
  return rec() ? g : null;
}

export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Permutation aléatoire de 0..n-1 qui garde les bandes de b lignes groupées
// (on mélange les bandes, puis les lignes à l'intérieur de chaque bande).
function bandPermutation(b, rand) {
  const bands = shuffle([...Array(b).keys()], rand);
  const out = [];
  for (const band of bands) for (const r of shuffle([...Array(b).keys()], rand)) out.push(band * b + r);
  return out;
}

// Solution complète d'un cube. Pour b ≥ 3, le backtracking pur est trop lent :
// on part d'une solution algébrique (valeurs dans ℤb × ℤb) puis on la mélange
// avec des transformations qui préservent toutes les règles.
function cubeSolution(rules, rand) {
  const { b, n } = rules;
  if (b <= 2) return solve(rules, new Uint8Array(rules.size), rand);
  const base = (x, y, z) => {
    const X1 = Math.floor(x / b), x0 = x % b;
    const Y1 = Math.floor(y / b), y0 = y % b;
    const Z1 = Math.floor(z / b), z0 = z % b;
    const p = (x0 + z0 + Y1 + Z1) % b;
    const q = (y0 + z0 + X1) % b;
    return p * b + q;
  };
  const px = bandPermutation(b, rand), py = bandPermutation(b, rand), pz = bandPermutation(b, rand);
  const axes = shuffle([0, 1, 2], rand);
  const values = shuffle([...Array(n).keys()], rand);
  const g = new Uint8Array(rules.size);
  for (let i = 0; i < rules.size; i++) {
    const c = rules.coords(i);
    const t = [px[c[axes[0]]], py[c[axes[1]]], pz[c[axes[2]]]];
    g[i] = values[base(t[0], t[1], t[2])] + 1;
  }
  return g;
}

// Génère une grille qui se résout par la logique seule, sans jamais deviner
// (donc à solution unique).
// - clues : nombre d'indices visé (on s'arrête dès qu'il est atteint)
// - maxLevel : technique la plus avancée autorisée (voir human.js)
// - onProgress(fraction) : appelé régulièrement pendant la génération
export function generate(rules, { clues = 0, maxLevel = 3, rand = Math.random, onProgress } = {}) {
  const solution = rules.kind === 'cube' ? cubeSolution(rules, rand) : solve(rules, new Uint8Array(rules.size), rand);
  const puzzle = Uint8Array.from(solution);
  let remaining = rules.size;
  const order = shuffle([...Array(rules.size).keys()], rand);
  order.forEach((i, k) => {
    if (remaining <= clues) return;
    if (onProgress && k % 16 === 0) onProgress(k / order.length);
    const keep = puzzle[i];
    puzzle[i] = 0;
    if (!humanSolve(rules, puzzle, { maxLevel }).solved) puzzle[i] = keep;
    else remaining--;
  });
  const { level } = humanSolve(rules, puzzle, { maxLevel });
  return { puzzle, solution, level };
}

export function conflicts(rules, grid) {
  const bad = new Set();
  for (let i = 0; i < rules.size; i++) {
    const v = grid[i];
    if (!v) continue;
    for (const j of rules.peers[i]) {
      if (grid[j] === v) { bad.add(i); bad.add(j); }
    }
  }
  return bad;
}

export function isSolved(rules, grid) {
  for (let i = 0; i < rules.size; i++) if (!grid[i]) return false;
  return conflicts(rules, grid).size === 0;
}
