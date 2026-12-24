"""Mixe la musique et les vrais sons du jeu, plan par plan. python scripts/film-son.py plan.json sortie.wav"""
import json, sys
import numpy as np
from math import gcd
from scipy.signal import fftconvolve, butter, sosfilt
from scipy.io import wavfile
SR = 48000; SJ = 44100; plan = json.load(open(sys.argv[1], encoding='utf-8')); D = sum(p['sec'] for p in plan); N = int(SR * D); R = np.random.default_rng(3)
son = lambda n: np.fromfile(f'captures/film/sons/{n}.f32', np.float32).astype(float); cache = {}
def tire(n, rate):
    if n not in cache: cache[n] = son(n)
    x = cache[n]; q = np.arange(0, len(x) - 1, rate * SJ / SR); return np.interp(q, np.arange(len(x)), x)
passe = lambda x, f, g='low', o=1: sosfilt(butter(o, min(f, SR * .48), g, fs=SR, output='sos'), x)
sec, salle = np.zeros((N + SR * 3, 2)), np.zeros((N + SR * 3, 2)); t0 = 0; nb = 0
for p in plan:
    L = json.load(open(f"captures/film/{p['nom']}/sons.json")); vol = p.get('volume', 1)
    for e in L:
        if e['t'] >= p['sec'] or e['n'] in p.get('muets', []): continue
        x = tire(e['n'], e['rate'] * max(.5, e.get('v', 1) ** .6)); g = e['gain'] * vol; pan = 0; w = e.get('wet', 0)
        if 'd' in e:
            d = e['d']; r = e['ref']; g *= r / (r + 1.15 * (max(d, r) - r)) * (.62 if e.get('muffled') else 1); x = passe(x, (1500 if e.get('muffled') else 19000) / (1 + d * (.02 if e.get('muffled') else .045))); pan = np.sin(e['a']) * min(1, d / 3) * .8; w = min(.8, .15 + d * .014)
        if g < .004: continue
        fin = int((p['sec'] - e['t'] + .25) * SR); x = x[:fin].copy(); f = min(len(x), 2400); x[-f:] *= np.linspace(1, 0, f)   # un son ne déborde presque pas sur le plan suivant
        a = (pan + 1) * np.pi / 4; s = np.stack([x * np.cos(a), x * np.sin(a)], 1) * 1.25 * g; i = int((t0 + e['t']) * SR); s = s[:len(sec) - i]; sec[i:i + len(s)] += s; salle[i:i + len(s)] += s * w; nb += 1
    t0 += p['sec']
ir = np.stack([np.interp(np.arange(0, len(son('salle-g')) - 1, SJ / SR), np.arange(len(son('salle-g'))), son('salle-' + c)) for c in 'gd'], 1); ir /= np.sqrt((ir ** 2).sum(0)) * 1.0
w = np.stack([fftconvolve(salle[:, c], ir[:, c])[:len(sec)] for c in range(2)], 1); jeu = (sec + w * .8)[:N]
mer = tire('sea0', 1); mer = np.tile(mer, int(np.ceil(N / len(mer))) + 1); lvl = np.interp(np.arange(N) / SR, [0, 2.6, 3.8, D - 3.8, D - 2.4, D], [.55, .5, .1, .1, .42, .3]); jeu += np.stack([mer[:N], mer[len(mer) // 3:][:N] if len(mer[len(mer) // 3:]) >= N else np.roll(mer, 9000)[:N]], 1) * lvl[:, None]
_, m = wavfile.read('captures/film/musique.wav'); m = m[:N] / 32768; m = np.pad(m, ((0, N - len(m)), (0, 0)))
# La musique s'efface un peu à chaque coup de feu
e = np.abs(sec[:N]).max(1); k = np.exp(-1 / (SR * .16)); bloc = 64; pic = e[:N // bloc * bloc].reshape(-1, bloc).max(1); y = np.zeros(len(pic)); v = 0; kb = k ** bloc
for i, q in enumerate(pic): v = max(q, v * kb); y[i] = v
duck = 1 - .42 * np.clip(np.interp(np.arange(N), np.arange(len(y)) * bloc, y) / .5, 0, 1); x = m * .78 * duck[:, None] + jeu * 1.0
x = np.tanh(x * 1.12) / np.tanh(1.12) * .9; f = int(.45 * SR); x[-f:] *= np.linspace(1, 0, f)[:, None]
wavfile.write(sys.argv[2], SR, (np.clip(x, -1, 1) * 32767).astype(np.int16)); print(nb, 'sons du jeu mixés,', round(D, 3), 's')
