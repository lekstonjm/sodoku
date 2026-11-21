# Sudoku 3D

Des sudokus en volume, dans le navigateur (Three.js, sans étape de build) :

- **Cube 4×4×4** : chiffres 1 à 4, blocs 2×2.
- **Cube 9×9×9** : chiffres 1 à 9, blocs 3×3, 729 cases.
- **Tore 9×9** : une grille classique enroulée sur un tore, avec des blocs qui chevauchent la « couture ».

Option **couleurs** au lieu des chiffres. C'est une PWA : installable, jouable hors ligne,
et la partie en cours est sauvegardée pour chaque forme.

## Règles du cube

Chaque ligne, dans les trois directions, contient chaque valeur une seule fois, et chaque
tranche du cube, quelle que soit son orientation, est un sudoku valide.
Chaque grille générée a une solution unique.

## Jouer

- Toucher une case pour la sélectionner. Toucher de nouveau au même endroit sélectionne la
  case située derrière. Glisser pour tourner, pincer pour zoomer.
- La case sélectionnée met en évidence ses lignes et ses blocs.
- Clavier : chiffres pour écrire, `Suppr` pour effacer, flèches pour se déplacer
  (`Maj`+`↑`/`↓` en profondeur), `N` pour les notes, `Ctrl`+`Z` pour annuler.

En local : `python3 -m http.server 8000`, puis <http://localhost:8000>.

## Installation en PWA

Une PWA doit être servie en **HTTPS** (ou sur `localhost`).

- Android / Chrome : menu ⋮ → « Installer l'application ».
- iPhone / Safari : Partager → « Sur l'écran d'accueil ».

Le service worker (`sw.js`) passe par le réseau quand il est disponible (donc toujours la
dernière version) et se rabat sur son cache hors ligne. Côté serveur, mieux vaut empêcher
la mise en cache des fichiers, pour que Cloudflare ne serve pas un mélange d'anciens et de
nouveaux fichiers :

```nginx
# dans le bloc server du jeu : le navigateur et Cloudflare revalident
# chaque fichier, pour ne jamais mélanger deux versions du jeu
add_header Cache-Control "no-cache";
```

## Organisation

- `src/engine.js` : règles (cube, tore), solveur et générateur à solution unique.
  Pour le cube 9×9×9, la solution de départ est construite algébriquement (valeurs dans
  ℤ₃ × ℤ₃) puis mélangée par des permutations qui préservent les règles ; le backtracking
  seul serait beaucoup trop lent.
- `src/modes.js` : les formes jouables et leurs niveaux de difficulté.
- `src/worker.js` : génération des grilles dans un Web Worker.
- `src/main.js` : rendu 3D, interactions, sauvegarde.
- `sw.js`, `manifest.webmanifest`, `icons/` : PWA.
- `vendor/` : copie locale de three.js.
