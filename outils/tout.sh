#!/bin/sh
# Prépare les deux personnages et leurs bras, puis les allège. À lancer depuis le dossier du jeu.
B=${BLENDER:-/d/Blender/blender-5.2.6-windows-x64/blender.exe}
f() { "$B" -b -P outils/squelette.py -- "$@" 2>&1 | grep --line-buffered -E "^\[|Error|Traceback|line [0-9]" | grep --line-buffered -vE "HIPEW|Deprec|Runtime"; }
f corsaire > captures/3d/log1.txt & f vigie > captures/3d/log2.txt & f corsaire bras > captures/3d/log3.txt & f vigie bras > captures/3d/log4.txt & wait
grep -hE "Error|Trace|line|allégé|isolés|FINI|doublure|cachées|sans couleur" captures/3d/log?.txt
python outils/compresse.py corsaire vigie corsaire-bras vigie-bras
