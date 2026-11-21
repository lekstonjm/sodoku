// Génère les grilles hors du fil principal (le 9×9×9 peut prendre une seconde ou deux).
import { generate } from './engine.js';
import { MODES } from './modes.js';

self.onmessage = (e) => {
  const { id, mode, difficulty } = e.data;
  const m = MODES[mode];
  const rules = m.rules();
  const { puzzle, solution } = generate(rules, {
    clues: m.clues[difficulty],
    onProgress: (p) => self.postMessage({ id, progress: p }),
  });
  self.postMessage({ id, puzzle, solution });
};
