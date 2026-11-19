# Sudoku 3D

Un sudoku joué dans un cube 4×4×4, dans le navigateur (Three.js, sans étape de build).
C'est une PWA : installable sur l'écran d'accueil, jouable hors ligne, et la partie
en cours est sauvegardée automatiquement.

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

## Installation en PWA

Une PWA doit être servie en **HTTPS** (ou sur `localhost`). Derrière Cloudflare, c'est le cas.

- Android / Chrome : menu ⋮ → « Installer l'application » (ou « Ajouter à l'écran d'accueil »).
- iPhone / Safari : bouton Partager → « Sur l'écran d'accueil ».

Le service worker (`sw.js`) met tout en cache au premier chargement. Les mises à jour
déployées sont récupérées en arrière-plan et prises en compte au lancement suivant.

Pour que le navigateur détecte rapidement une nouvelle version du service worker,
il vaut mieux ne pas le mettre en cache côté serveur. Exemple nginx :

```nginx
location = /sw.js {
    add_header Cache-Control "no-cache";
}
```

(dans un sous-dossier, adapter le chemin : `location = /sudoku/sw.js`). Côté Cloudflare,
on peut ajouter une règle de cache « Bypass » pour cette URL.

## Organisation

- `src/engine.js` : règles, solveur (backtracking avec heuristique MRV) et générateur de grilles.
  Paramétré par la taille de bloc `b` (cube `b²×b²×b²`).
- `src/main.js` : rendu 3D, vue en tranche, interactions et sauvegarde locale.
- `sw.js`, `manifest.webmanifest`, `icons/` : PWA.
- `vendor/` : copie locale de three.js (pas de dépendance à un CDN).
