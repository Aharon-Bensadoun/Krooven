"""Vérifie l'enregistrement d'une partie (SONS=1 node scripts/play.mjs …) : crête, saturation, niveau seconde par seconde, équilibre."""
import numpy as np
from scipy.io import wavfile
sr, x = wavfile.read('captures/sons/partie.wav'); x = x / 32768
print('durée', round(len(x) / sr, 1), 's ; crête', np.abs(x).max().round(3), '; échantillons saturés', int((np.abs(x) > .999).sum()), '; gauche/droite', np.sqrt((x**2).mean(0)).round(4))
print('niveau par seconde (dB) :', ' '.join(f'{20 * np.log10(np.sqrt((x[i:i + sr]**2).mean()) + 1e-9):.0f}' for i in range(0, len(x) - sr, sr)))
