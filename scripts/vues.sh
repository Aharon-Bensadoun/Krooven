#!/bin/sh
# Les mêmes points de vue à chaque fois, pour comparer le décor avant / après. Usage : sh scripts/vues.sh <dossier dans captures>
D=${1:-apres}; mkdir -p captures/$D
node scripts/look.mjs $D/rue=-24,1.65,0.5,-88,2 $D/quai=-33,1.65,-21,-90,0 $D/siteA=13,1.65,-20.5,-78,2 $D/passage=-10,1.65,-3,0,3 $D/halle=8,1.65,25,-82,4 $D/voieB=-30,1.65,20,-88,1 $D/cour=36,1.65,2,80,3 $D/mur=-6,1.65,3,-40,0 $D/facade=-16,1.65,2,20,14
