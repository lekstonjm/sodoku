import { createCubeRules, createTorusRules } from './engine.js';

// Formes jouables. Pour chaque difficulté :
//  - clues : nombre d'indices visé (0 = le moins possible) ;
//  - levels : technique la plus avancée autorisée (1 singletons, 2 candidats
//    verrouillés, 3 paires et triplets). Les grilles se résolvent toujours sans deviner.
//  - minLevels : technique qu'il faut au moins utiliser (le générateur réessaie
//    jusqu'à en trouver une, sinon garde la plus difficile obtenue).
// Sur les cubes, les contraintes 3D sont si fortes que les singletons suffisent
// presque toujours : la difficulté vient surtout du nombre d'indices.
export const MODES = {
  cube4: {
    label: 'Cube 4×4×4',
    rules: () => createCubeRules(2),
    clues: { easy: 24, medium: 14, hard: 0 },
    levels: { easy: 1, medium: 1, hard: 3 },
  },
  cube9: {
    label: 'Cube 9×9×9',
    rules: () => createCubeRules(3),
    clues: { easy: 300, medium: 200, hard: 130 },
    levels: { easy: 1, medium: 1, hard: 3 },
  },
  torus: {
    label: 'Tore 9×9',
    rules: () => createTorusRules(3, 1),
    clues: { easy: 36, medium: 0, hard: 0 },
    levels: { easy: 1, medium: 2, hard: 3 },
    minLevels: { easy: 1, medium: 2, hard: 3 },
  },
};

export const DIFFICULTIES = { easy: 'Facile', medium: 'Moyen', hard: 'Difficile' };
