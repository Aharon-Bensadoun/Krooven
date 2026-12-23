# Krooven

Jeu de tir tactique en 3D, cinq contre cinq, jouable seul contre des bots dans un navigateur. Aucune carte graphique dédiée n'est nécessaire.

La carte s'appelle Port-Salin : un port méditerranéen, juste après l'orage. Les Corsaires attaquent, la Vigie tient le port.

## Jouer

Double-cliquez sur `Jouer.cmd`. Le jeu se prépare quelques secondes, puis s'ouvre dans votre navigateur. Fermez la fenêtre noire pour l'arrêter.

Il faut Node.js et pnpm, déjà présents sur l'ordinateur de développement.

| Action | Touche |
| --- | --- |
| Se déplacer | Z Q S D (W A S D sur un clavier anglais) |
| Viser, tirer | Souris, clic gauche |
| Sauter | Espace |
| S'accroupir | C ou Ctrl |
| Marcher sans bruit | Maj |
| Recharger | R |
| Scores | Tab |
| Pause et réglages | Échap |

Préférez C à Ctrl : dans un navigateur, Ctrl et W ferment l'onglet.

## Règles

- Une équipe gagne la manche en éliminant l'autre. Si le temps est écoulé (1 min 40), la Vigie gagne.
- Les camps s'échangent après six manches. La première équipe à sept manches gagne le match.
- Le tir est précis à l'arrêt, encore plus accroupi, et imprécis en courant ou en sautant.
- En rafale, l'arme monte toujours selon le même dessin : on apprend à le compenser en tirant la souris vers le bas.
- Une balle dans la tête suffit. Il en faut trois ou quatre dans le torse, selon la distance.

## Développer

| Commande | Effet |
| --- | --- |
| `pnpm dev` | Lance le jeu avec rechargement automatique, sur http://localhost:5199 |
| `pnpm build` | Vérifie le code et prépare la version finale dans `dist` |
| `pnpm test` | Teste les déplacements, le tir, les règles et des matchs entiers entre bots |
| `pnpm bake` | Recalcule la lumière, à refaire dès que la carte change |
| `node scripts/play.mjs 45 vigie matelot` | Joue avec une vraie souris et un vrai clavier, puis prend des captures (`pnpm dev` doit tourner) |
| `node scripts/bench.mjs` | Mesure la fluidité sur chaque puce graphique (`pnpm dev` doit tourner) |

- `src/sim` : les règles du jeu, sans aucun affichage. Ce code pourra tourner tel quel sur un serveur pour le jeu à plusieurs.
- `src/world` : la construction du décor et le calcul de la lumière.
- `src/client` : l'image, le son, les commandes et l'interface.

Le plan complet est dans [PLAN.md](PLAN.md).
