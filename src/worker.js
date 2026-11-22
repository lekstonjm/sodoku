// Génère les grilles hors du fil principal (le 9×9×9 peut prendre une seconde ou deux).
import { generate } from './engine.js';
import { MODES } from './modes.js';

const MAX_TRIES = 60;

self.onmessage = (e) => {
  const { id, mode, difficulty } = e.data;
  const m = MODES[mode];
  const rules = m.rules();
  const minLevel = m.minLevels?.[difficulty] ?? 1;
  let best = null;
  // Réessaie jusqu'à obtenir une grille qui demande vraiment la technique visée.
  for (let t = 0; t < MAX_TRIES; t++) {
    const res = generate(rules, {
      clues: m.clues[difficulty],
      maxLevel: m.levels[difficulty],
      onProgress: minLevel > 1 ? undefined : (p) => self.postMessage({ id, progress: p }),
    });
    if (!best || res.level > best.level) best = res;
    if (best.level >= minLevel) break;
    self.postMessage({ id, progress: (t + 1) / MAX_TRIES });
  }
  self.postMessage({ id, puzzle: best.puzzle, solution: best.solution, level: best.level });
};
