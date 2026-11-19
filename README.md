# Sudoku 3D

Un sudoku joué dans un cube 4×4×4, dans le navigateur (Three.js, sans étape de build).

## Règles

Remplir chaque case avec un chiffre de 1 à 4 de sorte que :

- chaque ligne, dans les trois directions (X, Y, Z), contienne 1, 2, 3 et 4 ;
- chaque tranche du cube, quelle que soit son orientation, soit un sudoku 4×4 valide
  (chacun de ses quatre blocs 2×2 contient 1 à 4).

Chaque grille générée a une solution unique.

## Jouer

Il suffit de servir le dossier avec n'importe quel serveur statique, par exemple :

```sh
python3 -m http.server 8000
```

puis d'ouvrir <http://localhost:8000>.

- Glisser pour faire tourner le cube, molette ou pincement pour zoomer.
- Choisir une tranche (axe Z / Y / X et couche 1–4) : elle est mise en avant dans le cube
  et affichée à plat dans le panneau.
- Clavier : `1`–`4` pour écrire, `Suppr` pour effacer, flèches pour se déplacer,
  `Maj`+`↑`/`↓` pour changer de couche, `x` / `y` / `z` pour changer d'axe, `N` pour le mode notes.

## Organisation

- `src/engine.js` : règles, solveur (backtracking avec heuristique MRV) et générateur de grilles.
  Paramétré par la taille de bloc `b` (cube `b²×b²×b²`).
- `src/main.js` : rendu 3D, vue en tranche et interactions.
