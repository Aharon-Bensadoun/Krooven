# Krooven

Jeu de tir tactique en 3D, cinq contre cinq, jouable seul contre des bots dans un navigateur, sur ordinateur, tablette ou téléphone. Aucune carte graphique dédiée n'est nécessaire.

La carte s'appelle Port-Salin : un port méditerranéen, juste après l'orage. Les Corsaires attaquent, la Vigie tient le port.

## Jouer

Double-cliquez sur `Jouer.cmd`. Le jeu se prépare quelques secondes, puis s'ouvre dans votre navigateur. Fermez la fenêtre noire pour l'arrêter.

Il faut Node.js et pnpm, déjà présents sur l'ordinateur de développement.

| Action | Touche |
| --- | --- |
| Se déplacer | Z Q S D (W A S D sur un clavier anglais) |
| Regarder, tirer | Souris, clic gauche |
| Viser avec zoom | Clic droit maintenu, on peut tirer en même temps |
| Sauter | Espace |
| S'accroupir | C ou Ctrl |
| Marcher sans bruit | Maj |
| Recharger | R |
| Lancer un fumigène | G (un par vie) |
| Scores | Tab |
| Pause et réglages | Échap |

Préférez C à Ctrl : dans un navigateur, Ctrl et W ferment l'onglet.

**Au téléphone ou à la tablette**, les commandes apparaissent à l'écran :

- Pouce gauche : le manche apparaît où l'on pose le doigt. Poussé doucement, on marche sans bruit.
- Pouce droit : regarder et viser, n'importe où à droite, même en gardant le doigt sur le bouton de tir.
- L'arme tire seule quand le viseur reste sur un ennemi. Cela se coupe dans les réglages (« Tir automatique »). Une aide légère ralentit le doigt et ramène un peu le viseur près d'un ennemi.
- Le jeu se joue en largeur. Si la rotation de l'écran est verrouillée, l'image se couche toute seule : il suffit de tourner le téléphone.

## Règles

Deux façons de jouer, au choix dans le menu.

**En continu.** À terre, on revient en jeu après 2,5 secondes, à l'abri des regards. Le premier camp à 50 éliminations gagne, ou celui qui mène après dix minutes.

**Par manches.** Une seule vie par manche.

- Une équipe gagne la manche en éliminant l'autre. Si le temps est écoulé (1 min 40), la Vigie gagne.
- Les camps s'échangent après six manches. La première équipe à sept manches gagne le match.

Dans les deux cas :

- Viser au clic droit rapproche l'image et resserre le tir, mais ralentit la marche.
- Le tir est précis à l'arrêt, encore plus accroupi, et imprécis en courant ou en sautant.
- En rafale, l'arme monte toujours selon le même dessin : on apprend à le compenser en tirant la souris vers le bas.
- Le fumigène rebondit, puis ouvre un nuage de treize secondes qui épouse les murs. Personne ne voit à travers, les bots non plus. Une balle y perce un trou qui laisse voir un instant.
- Une balle dans la tête suffit. Il en faut trois ou quatre dans le torse, selon la distance.

## Développer

| Commande | Effet |
| --- | --- |
| `pnpm dev` | Lance le jeu avec rechargement automatique, sur http://localhost:5199 |
| `pnpm build` | Vérifie le code et prépare la version finale dans `dist` |
| `pnpm test` | Teste les déplacements, le tir, les règles et des matchs entiers entre bots |
| `pnpm bake` | Recalcule la lumière, à refaire dès que la carte change (`node scripts/bake.mjs rayons` ne refait que les faisceaux de soleil) |
| `node scripts/play.mjs 45 vigie matelot` | Joue avec une vraie souris et un vrai clavier, puis prend des captures (`pnpm dev` doit tourner) |
| `node scripts/visee.mjs corsaires` | Vérifie le zoom, le tir en visée et le retour en jeu avec une vraie souris |
| `node scripts/tactile.mjs debout` | Joue avec deux doigts sur un téléphone imité (`couche`, `debout`, `petit`, `tablette`) |
| `node scripts/fumee.mjs` | Photographie le fumigène, du geste jusqu'à la dissipation |
| `node scripts/sons.mjs`, puis `python scripts/sons.py` | Écrit tous les sons du jeu en WAV dans `captures/sons`, puis mesure leur force et dessine leurs spectres |
| `SONS=1 node scripts/play.mjs 45` | Enregistre ce que le joueur entend pendant une partie ; `python scripts/partie.py` contrôle le résultat |
| `sh scripts/vues.sh apres` | Photographie neuf points de vue fixes, pour comparer avant et après (`scripts/vues.py`) |
| `node scripts/mains.mjs vigie` | Photographie les mains dans toutes les positions |
| `sh outils/objets3d.sh` | Modélise les objets du port à partir des dessins de `ressources/objets`, puis les réunit (ComfyUI local et Blender) ; `outils/loin.py` en tire la version légère, affichée de loin |
| `node scripts/film.mjs tourne scripts/film-plan.json` | Refilme la vidéo de démonstration image par image avec le vrai moteur ; montage et titres dans `film` |
| `node scripts/cout.mjs` | Compare le coût de chaque élément du décor |
| `node scripts/enligne.mjs` | Construit le jeu et le met en ligne sur GitHub Pages (branche `gh-pages`) |
| `node scripts/bench.mjs` | Mesure la fluidité sur chaque puce graphique (`pnpm dev` doit tourner) |

- `src/sim` : les règles du jeu, sans aucun affichage. Ce code pourra tourner tel quel sur un serveur pour le jeu à plusieurs.
- `src/world` : la construction du décor et le calcul de la lumière.
- `src/client` : l'image, le son (`synth.ts` fabrique chaque son par le calcul), les commandes et l'interface.

Le plan complet est dans [PLAN.md](PLAN.md).
