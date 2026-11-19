// Moteur de sudoku 3D : un cube N×N×N (N = b²).
//
// Règles : chaque ligne selon X, Y et Z contient 1..N une seule fois, et
// chaque tranche plane (dans les 3 orientations) est un sudoku valide,
// c'est-à-dire que chacun de ses blocs b×b contient 1..N une seule fois.

export function createRules(b = 2) {
  const n = b * b;
  const size = n * n * n;
  const index = (x, y, z) => x + n * y + n * n * z;
  const coords = (i) => [i % n, Math.floor(i / n) % n, Math.floor(i / (n * n))];

  const units = [];
  // Lignes selon chaque axe.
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
  // Blocs b×b dans chaque tranche, pour les 3 orientations.
  for (let p = 0; p < n; p++) {
    for (let u0 = 0; u0 < n; u0 += b) {
      for (let v0 = 0; v0 < n; v0 += b) {
        const bz = [], by = [], bx = [];
        for (let du = 0; du < b; du++) {
          for (let dv = 0; dv < b; dv++) {
            bz.push(index(u0 + du, v0 + dv, p)); // tranche z = p
            by.push(index(u0 + du, p, v0 + dv)); // tranche y = p
            bx.push(index(p, u0 + du, v0 + dv)); // tranche x = p
          }
        }
        units.push(bz, by, bx);
      }
    }
  }

  const peers = Array.from({ length: size }, () => new Set());
  for (const unit of units) {
    for (const i of unit) for (const j of unit) if (i !== j) peers[i].add(j);
  }
  const peerList = peers.map((s) => Int32Array.from(s));

  return { b, n, size, index, coords, units, peers: peerList };
}

const ALL = (n) => (1 << n) - 1;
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
  return ALL(rules.n) & ~used;
}

// Renvoie la case vide qui a le moins de candidats, ou -1 si la grille est pleine.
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

function shuffle(arr, rand) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Compte les solutions, en s'arrêtant à `limit`.
export function countSolutions(rules, grid, limit = 2) {
  const g = Uint8Array.from(grid);
  let count = 0;
  const rec = () => {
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
  return count;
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

// Petit générateur pseudo-aléatoire avec graine (mulberry32).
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

// Génère une grille à solution unique.
// `clues` : nombre d'indices visés (le générateur s'arrête dès qu'il l'atteint ;
// s'il ne peut pas descendre aussi bas sans perdre l'unicité, il en garde plus).
export function generate(rules, { clues = 0, rand = Math.random } = {}) {
  const solution = solve(rules, new Uint8Array(rules.size), rand);
  const puzzle = Uint8Array.from(solution);
  let remaining = rules.size;
  const order = shuffle([...Array(rules.size).keys()], rand);
  for (const i of order) {
    if (remaining <= clues) break;
    const keep = puzzle[i];
    puzzle[i] = 0;
    if (countSolutions(rules, puzzle, 2) !== 1) puzzle[i] = keep;
    else remaining--;
  }
  return { puzzle, solution };
}

// Indices des cases en conflit (même valeur qu'une case voisine).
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
