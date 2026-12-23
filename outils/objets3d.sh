#!/bin/sh
# Modélise les objets du port à partir de leurs dessins (nom:triangles), les allège, puis les réunit. À lancer depuis le dossier du jeu.
B=${BLENDER:-/d/Blender/blender-5.2.6-windows-x64/blender.exe}
set -- ${@:-tonneau:900 bacs:1500 corde:2000 casier:1300 etal:2600 barque:1800 ancre:1000 olivier:3400 bougainvillier:4000}
for x; do n=${x%:*}
  [ -s captures/3d/objet-$n.glb ] || python outils/modele3d.py ressources/objets/$n.png captures/3d/objet-$n.glb 42 30000 1024 512 | tail -1 | sed "s/^/$n : /"
  "$B" -b -P outils/allege.py -- $n ${x#*:} 2>&1 | grep -E "FINI|^Error|Traceback|line [0-9]" | grep -v HIP
done
python outils/assemble.py
