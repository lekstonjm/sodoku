// Solveur « humain » : il n'avance que par déductions qu'une personne peut faire,
// jamais par essai-erreur. Il sert à :
//  - garantir que les grilles générées se résolvent sans deviner ;
//  - noter la difficulté (technique la plus avancée nécessaire) ;
//  - proposer des indices.
//
// Toutes les techniques sont génériques : elles ne connaissent que les « unités »
// (groupes de n cases contenant chaque valeur une fois), donc elles marchent
// aussi bien pour le cube que pour le tore.

export const LEVELS = {
  1: 'singletons',
  2: 'candidats verrouillés',
  3: 'paires et triplets',
};

const bitCount = (m) => {
  let c = 0;
  while (m) { m &= m - 1; c++; }
  return c;
};
const lowestValue = (m) => 31 - Math.clz32(m & -m) + 1;

// Données précalculées, une fois par jeu de règles.
const cache = new WeakMap();
function prepare(rules) {
  if (cache.has(rules)) return cache.get(rules);
  const unitsOf = Array.from({ length: rules.size }, () => []);
  rules.units.forEach((u, k) => u.forEach((i) => unitsOf[i].push(k)));
  // Paires d'unités qui se croisent sur au moins 2 cases (pour les candidats verrouillés).
  const overlaps = [];
  const sets = rules.units.map((u) => new Set(u));
  for (let a = 0; a < rules.units.length; a++) {
    for (let b = 0; b < rules.units.length; b++) {
      if (a === b) continue;
      const inter = rules.units[a].filter((i) => sets[b].has(i));
      if (inter.length >= 2) overlaps.push({ a, b, inter: new Set(inter) });
    }
  }
  const data = { unitsOf, overlaps };
  cache.set(rules, data);
  return data;
}

function initialCandidates(rules, grid) {
  const all = (1 << rules.n) - 1;
  const cand = new Uint16Array(rules.size);
  for (let i = 0; i < rules.size; i++) {
    if (grid[i]) continue;
    let used = 0;
    for (const j of rules.peers[i]) if (grid[j]) used |= 1 << (grid[j] - 1);
    cand[i] = all & ~used;
  }
  return cand;
}

// Résout autant que possible avec les techniques jusqu'à `maxLevel`.
// Renvoie { solved, level, grid, steps } :
//  - level : technique la plus avancée utilisée (0 si rien à faire)
//  - steps : liste des étapes si `record` est vrai (pour les indices)
//  - stopAtPlacement : s'arrête dès la première case posée (pour un indice)
export function humanSolve(rules, puzzle, { maxLevel = 3, record = false, stopAtPlacement = false } = {}) {
  const { unitsOf, overlaps } = prepare(rules);
  const g = Uint8Array.from(puzzle);
  const cand = initialCandidates(rules, g);
  const steps = [];
  let level = 0;
  let remaining = g.reduce((c, v) => c + (v ? 0 : 1), 0);
  let broken = false;

  const place = (i, v, technique, unit) => {
    g[i] = v;
    cand[i] = 0;
    remaining--;
    const bit = 1 << (v - 1);
    for (const j of rules.peers[i]) {
      if (g[j] === v) broken = true;
      cand[j] &= ~bit;
      if (!g[j] && !cand[j]) broken = true;
    }
    if (record) steps.push({ type: 'place', cell: i, value: v, technique, unit });
  };
  const eliminate = (cells, bits, technique, info) => {
    let changed = false;
    for (const j of cells) {
      if (g[j] || !(cand[j] & bits)) continue;
      cand[j] &= ~bits;
      if (!cand[j]) broken = true;
      changed = true;
    }
    if (changed && record) steps.push({ type: 'eliminate', technique, ...info });
    return changed;
  };

  // Niveau 1a : une case n'a plus qu'un candidat.
  function nakedSingle() {
    for (let i = 0; i < rules.size; i++) {
      if (!g[i] && bitCount(cand[i]) === 1) {
        place(i, lowestValue(cand[i]), 'nakedSingle');
        return true;
      }
    }
    return false;
  }

  // Niveau 1b : dans une unité, une valeur n'a plus qu'une place possible.
  function hiddenSingle() {
    for (let u = 0; u < rules.units.length; u++) {
      const unit = rules.units[u];
      let seen = 0, twice = 0, present = 0;
      for (const i of unit) {
        if (g[i]) { present |= 1 << (g[i] - 1); continue; }
        twice |= seen & cand[i];
        seen |= cand[i];
      }
      const once = seen & ~twice & ~present;
      if (!once) continue;
      const v = lowestValue(once);
      const bit = 1 << (v - 1);
      for (const i of unit) {
        if (!g[i] && cand[i] & bit) {
          place(i, v, 'hiddenSingle', u);
          return true;
        }
      }
    }
    return false;
  }

  // Niveau 2 : si, dans une unité A, une valeur ne peut aller que dans l'intersection
  // avec une unité B, on l'élimine du reste de B.
  function lockedCandidates() {
    for (const { a, b, inter } of overlaps) {
      const unitA = rules.units[a];
      let inside = 0, outside = 0;
      for (const i of unitA) {
        if (g[i]) continue;
        if (inter.has(i)) inside |= cand[i];
        else outside |= cand[i];
      }
      let locked = inside & ~outside;
      // Ne garder que les valeurs pas encore placées dans A.
      for (const i of unitA) if (g[i]) locked &= ~(1 << (g[i] - 1));
      while (locked) {
        const bit = locked & -locked;
        locked &= ~bit;
        const others = rules.units[b].filter((i) => !inter.has(i));
        if (eliminate(others, bit, 'locked', { from: a, to: b, value: lowestValue(bit) })) return true;
      }
    }
    return false;
  }

  // Niveau 3 : k cases d'une unité n'ont ensemble que k candidats (paire, triplet) :
  // ces valeurs sont exclues des autres cases de l'unité.
  function nakedSubsets() {
    for (let u = 0; u < rules.units.length; u++) {
      const empty = rules.units[u].filter((i) => !g[i]);
      for (const k of [2, 3]) {
        if (empty.length <= k) continue;
        const pool = empty.filter((i) => bitCount(cand[i]) <= k);
        const pick = (start, chosen, mask) => {
          if (chosen.length === k) {
            if (bitCount(mask) !== k) return false;
            const others = empty.filter((i) => !chosen.includes(i));
            return eliminate(others, mask, 'nakedSubset', { unit: u, cells: [...chosen] });
          }
          for (let t = start; t < pool.length; t++) {
            const m = mask | cand[pool[t]];
            if (bitCount(m) > k) continue;
            chosen.push(pool[t]);
            if (pick(t + 1, chosen, m)) return true;
            chosen.pop();
          }
          return false;
        };
        if (pick(0, [], 0)) return true;
      }
    }
    return false;
  }

  // Niveau 3 (bis) : k valeurs d'une unité n'ont que k cases possibles :
  // ces cases ne peuvent rien contenir d'autre.
  function hiddenPairs() {
    for (let u = 0; u < rules.units.length; u++) {
      const unit = rules.units[u];
      const where = new Map();
      for (let v = 1; v <= rules.n; v++) {
        const bit = 1 << (v - 1);
        const cells = unit.filter((i) => !g[i] && cand[i] & bit);
        if (cells.length === 2) where.set(v, cells);
      }
      const vals = [...where.keys()];
      for (let x = 0; x < vals.length; x++) {
        for (let y = x + 1; y < vals.length; y++) {
          const [a1, a2] = where.get(vals[x]);
          const [b1, b2] = where.get(vals[y]);
          if (a1 !== b1 || a2 !== b2) continue;
          const keep = (1 << (vals[x] - 1)) | (1 << (vals[y] - 1));
          let changed = false;
          for (const i of [a1, a2]) {
            if (cand[i] & ~keep) { cand[i] &= keep; changed = true; }
          }
          if (changed) {
            if (record) steps.push({ type: 'eliminate', technique: 'hiddenPair', unit: u, cells: [a1, a2] });
            return true;
          }
        }
      }
    }
    return false;
  }

  while (remaining > 0 && !broken) {
    if (nakedSingle() || hiddenSingle()) { level = Math.max(level, 1); }
    else if (maxLevel >= 2 && lockedCandidates()) { level = Math.max(level, 2); }
    else if (maxLevel >= 3 && (nakedSubsets() || hiddenPairs())) { level = Math.max(level, 3); }
    else break;
    if (stopAtPlacement && steps.length && steps[steps.length - 1].type === 'place') break;
  }
  return { solved: remaining === 0 && !broken, level, grid: g, steps, broken, unitsOf };
}
