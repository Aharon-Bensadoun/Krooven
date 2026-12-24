"""Mesure les sons écrits par sons.mjs : force perçue, crête, durée, hauteur moyenne ; dessine leurs spectrogrammes. python scripts/sons.py"""
import glob, os, re, sys
import numpy as np
from scipy.io import wavfile
from scipy.signal import spectrogram
from PIL import Image, ImageDraw
D = 'captures/sons'
def poids(f):  # courbe A : ce que l'oreille retient de chaque hauteur
    f = np.maximum(f, 1.0) ** 2; r = 12194**2 * f**2 / ((f + 20.6**2) * np.sqrt((f + 107.7**2) * (f + 737.9**2)) * (f + 12194**2)); return r * 1.2589
def force(x, sr):  # niveau perçu du passage de 50 ms le plus fort, en dB
    n = int(sr * .05); x = np.pad(x, (0, max(0, n - len(x)))); X = np.fft.rfft(x); y = np.fft.irfft(X * poids(np.fft.rfftfreq(len(x), 1 / sr)), len(x))
    e = np.convolve(y**2, np.ones(n) / n, 'valid').max(); return 10 * np.log10(e + 1e-12)
def centre(x, sr): X = np.abs(np.fft.rfft(x))**2; f = np.fft.rfftfreq(len(x), 1 / sr); return (X * f).sum() / X.sum()
vieux = {os.path.basename(p)[:-4]: np.fromfile(p, np.float32).astype(float) for p in glob.glob(D + '/vieux/*.f32')}
if vieux: print('anciens :', '  '.join(f'{n} {force(x, 44100):.1f}' for n, x in sorted(vieux.items())))
groupes = {}
for p in sorted(glob.glob(D + '/*.wav')):
    n = os.path.basename(p)[:-4]
    if n.startswith('lieu'): continue
    sr, x = wavfile.read(p); x = x / 32768; groupes.setdefault(re.sub(r'\d+$', '', n), []).append((sr, x if x.ndim == 1 else x[:, 0]))
print(f"{'son':10}{'nb':>3}{'durée':>7}{'crête':>7}{'force dB':>10}{'écart':>7}{'centre Hz':>11}{'début':>8}{'fin':>8}")
cases = []
for n, L in groupes.items():
    F = [force(x, sr) for sr, x in L]; print(f"{n:10}{len(L):3}{np.mean([len(x) / sr for sr, x in L]):7.2f}{max(np.abs(x).max() for _, x in L):7.2f}{np.mean(F):10.1f}{max(F) - min(F):7.1f}{np.mean([centre(x, sr) for sr, x in L]):11.0f}{max(abs(x[0]) for _, x in L):8.3f}{max(abs(x[-1]) for _, x in L):8.3f}")
    sr, x = L[0]; x = x[:int(sr * 4)]; f, t, S = spectrogram(x, sr, nperseg=512, noverlap=384); Y = 10 * np.log10(S + 1e-12); Y = np.clip((Y - Y.max() + 70) / 70, 0, 1)
    q = np.geomspace(60, sr / 2.01, 110); im = np.stack([Y[np.searchsorted(f, v).clip(0, len(f) - 1)] for v in q[::-1]]); im = Image.fromarray((np.stack([im**.8, im**1.7, .25 + .5 * im * (1 - im)], 2) * 255).astype(np.uint8)).resize((232, 150)); c = Image.new('RGB', (240, 172), (14, 16, 24)); c.paste(im, (4, 18)); ImageDraw.Draw(c).text((6, 3), f'{n}  {len(x) / sr:.2f} s', fill=(255, 255, 255)); cases.append(c)
W = Image.new('RGB', (240 * 8, 172 * -(-len(cases) // 8)))
for i, c in enumerate(cases): W.paste(c, (i % 8 * 240, i // 8 * 172))
W.save(D + '/planche.png')
