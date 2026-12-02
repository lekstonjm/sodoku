# Sudoku 3D

Des sudokus en volume, dans le navigateur (Three.js, sans étape de build) :

- **Cube 4×4×4** : chiffres 1 à 4, blocs 2×2.
- **Cube 9×9×9** : chiffres 1 à 9, blocs 3×3, 729 cases.
- **Tore 9×9** : une grille classique enroulée sur un tore, avec des blocs qui chevauchent la « couture ».

**Jouer en ligne : <https://lekstonjm.github.io/sodoku/>**

Option **couleurs** au lieu des chiffres. C'est une PWA : installable, jouable hors ligne,
et la partie en cours est sauvegardée pour chaque forme.

## Règles du cube

Chaque ligne, dans les trois directions, contient chaque valeur une seule fois, et chaque
tranche du cube, quelle que soit son orientation, est un sudoku valide.
Chaque grille se résout par la logique seule, sans jamais avoir à deviner (donc avec une
solution unique).

## Jouer

- Un plan de travail (cadre bleu) met en avant une tranche du cube ; le reste devient
  presque transparent. On choisit l'axe (Z / Y / X) et la couche en bas de l'écran.
  L'option « Afficher tout le cube » du menu le désactive.
- Toucher une case pour la sélectionner : le plan de travail la suit. Toucher de nouveau
  au même endroit sélectionne la case située derrière. Glisser pour tourner, pincer pour zoomer.
- Clavier : chiffres pour écrire, `Suppr` pour effacer, flèches pour se déplacer,
  `Maj`+`↑`/`↓` pour changer de couche, `x` / `y` / `z` pour changer d'axe,
  `N` pour les notes, `H` pour un indice, `Ctrl`+`Z` pour annuler.
- Le bouton 💡 signale une case fausse, ou montre la prochaine case qu'on peut déduire et
  explique pourquoi (la ligne ou le bloc concerné est mis en évidence).

## Difficulté

Un solveur « humain » (`src/human.js`) ne procède que par déductions : singletons
(une seule valeur possible dans une case, ou une seule place pour une valeur dans une ligne
ou un bloc), candidats verrouillés, paires et triplets. Le générateur ne retire un indice
que si ce solveur sait encore finir la grille avec les techniques autorisées.

- Sur les cubes, les contraintes 3D sont si fortes que les singletons suffisent toujours,
  même avec 4 ou 5 indices sur le 4×4×4 : la difficulté vient du nombre d'indices et de la
  vision dans l'espace.
- Sur le tore, Moyen exige les candidats verrouillés et Difficile les paires ou triplets.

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

- `src/engine.js` : règles (cube, tore), solveur par backtracking et générateur.
- `src/human.js` : solveur « humain » (notation de la difficulté, indices).
  Pour le cube 9×9×9, la solution de départ est construite algébriquement (valeurs dans
  ℤ₃ × ℤ₃) puis mélangée par des permutations qui préservent les règles ; le backtracking
  seul serait beaucoup trop lent.
- `src/modes.js` : les formes jouables et leurs niveaux de difficulté.
- `src/worker.js` : génération des grilles dans un Web Worker.
- `src/main.js` : rendu 3D, interactions, sauvegarde.
- `sw.js`, `manifest.webmanifest`, `icons/` : PWA.
- `vendor/` : copie locale de three.js.

## Déploiement

- **GitHub Pages** : chaque push sur `main` publie le jeu sur
  <https://lekstonjm.github.io/sodoku/> (`.github/workflows/pages.yml`). Dans les réglages
  du dépôt (Settings → Pages), la source doit être « GitHub Actions ».
- **Pi** : chaque push sur `main` est aussi déployé automatiquement sur le Pi par un runner GitHub Actions
auto-hébergé (`.github/workflows/deploy.yml`), qui copie les fichiers dans `/var/www/sodoku`.
