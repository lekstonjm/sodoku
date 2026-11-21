import { createCubeRules, createTorusRules } from './engine.js';

// Formes jouables. `clues` : nombre d'indices visé par difficulté
// (0 = le moins possible tout en gardant une solution unique).
export const MODES = {
  cube4: {
    label: 'Cube 4×4×4',
    rules: () => createCubeRules(2),
    clues: { easy: 24, medium: 14, hard: 0 },
  },
  cube9: {
    label: 'Cube 9×9×9',
    rules: () => createCubeRules(3),
    clues: { easy: 300, medium: 200, hard: 130 },
  },
  torus: {
    label: 'Tore 9×9',
    rules: () => createTorusRules(3, 1),
    clues: { easy: 40, medium: 30, hard: 0 },
  },
};

export const DIFFICULTIES = { easy: 'Facile', medium: 'Moyen', hard: 'Difficile' };
