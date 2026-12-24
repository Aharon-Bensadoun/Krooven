# Krooven : plan du jeu

Jeu de tir tactique 3D à la première personne, jouable dans le navigateur. Plan validé le 23 décembre 2026.

## Le jeu

- Genre Counter-Strike : manches 5 contre 5, bombe à poser ou désamorcer, menu d'achat, économie.
- Armes, carte, noms, sons et logo **originaux** : ne rien reprendre de Counter-Strike.
- Univers : port méditerranéen juste après l'orage, soleil rasant, pierre mouillée, reflets. Carte à 3 voies et 2 sites de bombe, lisible pour le jeu avant d'être jolie.
- Effet signature : une fumée que les balles traversent et trouent, en version légère.
- **Solo d'abord** : on joue seul avec des bots coéquipiers et adversaires, plusieurs niveaux de difficulté, sans serveur.
- **En ligne ensuite** : invitation par lien, les bots prennent les places vides.

## Contrainte n°1 : fluide sans carte graphique dédiée

La RTX sert à fabriquer le jeu, jamais à y jouer.

- Base WebGL 2, compatible avec tous les navigateurs actuels. WebGPU en bonus facultatif.
- Éclairage et ombres précalculés (lightmaps). Très peu de lumières dynamiques en jeu.
- Qualité automatique : résolution interne et détails ajustés selon le temps par image.
- Géométrie instanciée ou fusionnée, niveaux de détail, textures KTX2, maillages compressés, aucune allocation dans la boucle de jeu.
- Objectifs **à mesurer** : 60 images/s en 1080p sur la puce Intel Iris Xe, moins de 40 Mo à charger avant de jouer.
- Ce PC a deux GPU : vérifier avec `WEBGL_debug_renderer_info` lequel rend la page avant de donner un chiffre.
- Limite connue : fluidité non garantie sur une machine sans aucune accélération graphique.

## Technique

- TypeScript, Vite, Three.js, Rapier (`@dimforge/rapier3d-simd`), `recast-navigation` pour les bots.
- Versions vues sur npm le 23/12/2026 : three 0.188.0, rapier3d-simd 0.21.0, recast-navigation 0.44.0, vite 8.4.5. Les épingler et vérifier leurs API dans la documentation.
- Simulation (pas fixe, sans dépendance au rendu) séparée de l'affichage, pour pouvoir tourner plus tard sur un serveur Node qui fait autorité.
- Écartés : Bevy (plus lent à mettre au point pour le web) et Sculta (ni squelettes ni animations).

## Fabrication des ressources

1. Image de départ avec les modèles locaux de ComfyUI (`z_image_turbo_bf16`, `qwen_image_2.1_bf16`).
2. Objet 3D avec TRELLIS.2 (licence MIT).
3. Blender sans interface, par scripts Python : réduction du maillage, UV, lumière et textures précalculées, export GLB.

- Armes vues de près et bras : modélisés par script dans Blender, pour des arêtes nettes.
- Personnages : TRELLIS.2 les produit sans squelette. Prévoir squelette et animations dans Blender, ou des ressources CC0.
- Noter l'origine et la licence de chaque ressource externe.

## Étapes

1. **Sensations** : déplacements, une arme avec recul et dispersion, impacts, sons, bots qui se déplacent, voient et tirent, carte brute, manches simples, interface minimale.
2. **Beauté** : décors, armes, personnages, lumière, fumée, sons.
3. **Jeu complet** : six armes, grenades, économie, bombe, bots plus malins, menus, réglages.
4. **En ligne**.

On s'arrête à la fin de l'étape 1 pour essayer le jeu : on ne continue que si c'est déjà amusant.

### Étape 1 terminée quand

- Une partie solo contre des bots se joue du début à la fin, sans erreur dans la console, testée avec de vraies entrées clavier et souris.
- Images/s (Intel et RTX) et poids du chargement sont mesurés et donnés tels quels.
- Des tests automatiques couvrent déplacement, tir et règles de manche.
- Un `README.md` court explique comment lancer et jouer.

### Étape 2 : contenu et fin

Style retenu : **dessin animé**, comme les personnages. Demandée le 23 décembre 2026, à commencer après la partie complète de contrôle de l'étape 1.

1. **Matières** : pavés, enduits, pierre, bois, tuiles, tôle repeints dans le style des personnages, avec relief, raccords invisibles.
2. **Décor** : façades moins plates (corniches, balcons, enseignes, lampadaires), vrais objets de port (caisses, tonneaux, filets, étals, pots, barques) à la place des formes brutes.
3. **Lumière** : ombres de contact, rayons et poussière dans le soleil, couleurs finales.
4. **Fumée** : un fumigène à lancer, dont la fumée arrête la vue des bots et que les balles trouent.
5. **Sons** : tirs, pas selon le sol, impacts, ambiance de port.

État au 24 décembre 2026 : les cinq points sont faits. Mesuré ce jour sur l'Intel Iris Xe, en 1080p, avec la lumière finale et tous les sons : 62 images/s en qualité haute sans limite, 63 avec trois nuages de fumée ouverts, 59 en automatique sur un écran 60 Hz, 17 Mo à charger.

- **Lumière** : ombre portée de chaque personnage (la sienne comprise) sur le sol au soleil, sol assombri au pied des murs et des objets, vingt faisceaux dorés aux passages entre ombre et soleil, éblouissement face au soleil, couleurs finales. Les objets lointains ont une version légère, ce qui paie tout le reste.
- **Sons** : 107 sons calculés au chargement, aucun fichier audio. Cinq sols (pavés, dalles, bois, tôle, eau), douilles, ricochets, balles qui frôlent, écho propre aux ruelles, au quai et à la halle, mer, vent et bruits du port. Contrôlés par la mesure (niveaux, spectres, enregistrement de parties sans saturation), pas encore à l'oreille.

**Jeu au doigt** (demandé le 24 décembre 2026) : fait. Manche, regard, boutons, aide à la visée, tir automatique, image couchée si le téléphone reste debout. Essayé sur téléphones et tablette imités dans Chrome ; avec un processeur ralenti quatre fois, 38 à 50 images/s selon les essais. Reste à essayer sur de vrais téléphones, surtout un iPhone.

Terminée quand :

- Des vues comparées avant / après de chaque voie et de chaque site montrent un décor du même style que les personnages, sans raccord ni trou visible.
- Les collisions, les lignes de vue et tous les tests restent justes ; la fumée a ses propres tests.
- 60 images/s tenues sur l'Intel Iris Xe en 1080p, fumée comprise, et moins de 40 Mo à charger, mesurés après coup.
- Une partie complète se joue avec de vraies entrées, sans erreur.

## Machine et outils

- Windows 11, i7-1165G7 (4 cœurs), 16 Go de RAM, RTX A6000 48 Go, Intel Iris Xe.
- La RAM est le point faible : petits lots d'objets, et pas de mesure de performance pendant que ComfyUI tourne.
- ComfyUI 0.38.0 : `C:\Users\bensa\source\repos\Minimax_Local\ComfyUI`, lancé par `Lancer_ComfyUI.bat`, API sur `http://127.0.0.1:8188`. Il sert aussi aux vidéos : ne pas casser les workflows existants.
- Poids TRELLIS.2 : `D:\ComfyModels` (`diffusion_models`, `vae`, `clip_vision`). `clip_vision` n'est pas encore déclaré dans `extra_model_paths.yaml`.
- Blender 5.2.6 portable : `D:\Blender\blender-5.2.6-windows-x64\blender.exe`.

## Autorisations

- Accordé : télécharger tout ce qui est nécessaire, depuis des sources officielles et gratuites.
- À demander avant : toute dépense, création de compte, publication en ligne, envoi vers un dépôt distant, effacement hors de ce dossier.
