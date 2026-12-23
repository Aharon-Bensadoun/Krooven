"""Musique du film de démonstration, entièrement calculée ici : chant de marins et percussions. python scripts/film-musique.py sortie.wav
132 battements par minute : 11 mesures = 20 s ; la rythmique entre à la mesure 3, le final à la mesure 10."""
import sys
import numpy as np
from scipy.signal import fftconvolve, lfilter, butter, sosfilt
from scipy.io import wavfile
SR = 48000; BPM = 132; B = 60 / BPM; M = 4 * B; DUREE = 11 * M; N = int(SR * (DUREE + 2)); R = np.random.default_rng(7)
bus = {k: np.zeros((N, 2)) for k in ('sec', 'salle')}
hz = lambda n: 440 * 2 ** ((n - 69) / 12)
def pose(x, t, g=1, pan=0, salle=0.25):
    i = int(t * SR); x = x[:max(0, N - i)]
    if x.ndim == 1: a = (pan + 1) * np.pi / 4; x = np.stack([x * np.cos(a), x * np.sin(a)], 1) * 1.2
    bus['sec'][i:i + len(x)] += x * g; bus['salle'][i:i + len(x)] += x * g * salle
T = lambda d: np.arange(int(d * SR)) / SR
def scie(f, t, ph=0): p = (f * t + ph) % 1; return 2 * p - 1
def passe(x, f, genre='low', o=2): return sosfilt(butter(o, f, genre, fs=SR, output='sos'), x)
def env(t, d, a=0.01, r=0.08): return np.minimum(1, t / a) * np.clip((d - t) / r, 0, 1)
# --- Instruments ---
def accordeon(n, d, v=1):
    t = T(d + 0.06); f = hz(n); vib = 1 + 0.0025 * np.sin(2 * np.pi * 5.3 * t); x = 0
    for k, (det, g) in enumerate([(0.9965, .8), (1, 1), (1.0042, .8), (2.003, .45), (0.5, .35)]): p = (np.cumsum(f * det * vib) / SR + k * .37) % 1; x = x + g * (np.where(p < 0.34, 1.0, -0.52))
    x = passe(x, min(5200, f * 9)); x = x - passe(x, 180); return x * env(t, d + 0.05, 0.022, 0.06) * (0.85 + 0.15 * np.exp(-t * 6)) * 0.13 * v
def corde(n, d=0.5, v=1):   # mandoline : corde pincée
    f = hz(n); p = int(SR / f); b = R.uniform(-1, 1, p); b = np.convolve(b, [.5, .5], 'same'); L = int(d * SR) + SR // 2; e = np.zeros(L); e[:p] = b; k = 0.4985 if n > 70 else 0.4992
    a = np.zeros(p + 2); a[0] = 1; a[p] = -k; a[p + 1] = -k; x = lfilter([1], a, e); t = np.arange(L) / SR; return (x - passe(x, 140)) * np.clip((d + .45 - t) / .3, 0, 1) * 0.55 * v
def cordes(n, d, v=1, f1=1500, sec=False):   # section de cordes
    t = T(d + (0.03 if sec else 0.5)); x = sum(scie(hz(n) * dt, t, i * .29) for i, dt in enumerate((.993, .9975, 1, 1.0031, 1.0072)))
    x = passe(x, f1 if not sec else f1 * 1.4); a = env(t, d, .008, .05) * (0.35 + 0.65 * np.exp(-t * 13)) if sec else np.minimum(1, t / .25) * np.clip((d + .45 - t) / .45, 0, 1); return x * a * 0.09 * v
def cuivre(n, d, v=1):
    t = T(d + .25); x = sum(scie(hz(n) * dt, t, i * .4) for i, dt in enumerate((.996, 1, 1.0045))); e = np.minimum(1, t / .035) * np.exp(-t * (1.1 / max(d, .2))) * np.clip((d + .22 - t) / .22, 0, 1)
    c = passe(x, 700) * 1.1 + passe(x, 2600) * np.exp(-t * 5) * .9; return np.tanh(c * 0.9) * e * 0.21 * v
def basse(n, d, v=1): t = T(d); f = hz(n); return np.tanh((np.sin(2 * np.pi * f * t) + .45 * passe(scie(f, t), 420)) * 1.5) * env(t, d, .006, .05) * 0.34 * v
def tambour(v=1, f=52, d=.75): t = T(d); ph = 2 * np.pi * np.cumsum(f + 95 * np.exp(-t * 32)) / SR; return (np.tanh(np.sin(ph) * 2.0) * np.exp(-t * 6.2) + passe(R.normal(0, 1, len(t)), 1700) * np.exp(-t * 46) * .8) * .62 * v
def pied(v=1): t = T(.4); ph = 2 * np.pi * np.cumsum(47 + 150 * np.exp(-t * 48)) / SR; return (np.sin(ph) * np.exp(-t * 11) + R.normal(0, 1, len(t)) * np.exp(-t * 420) * .5) * .8 * v
def mains(v=1):
    t = T(.35); x = passe(R.normal(0, 1, len(t)), [900, 4800], 'band'); e = sum(np.where(t > o, np.exp(-(t - o) * k), 0) for o, k in ((0, 160), (.011, 160), (.024, 24))); return x * e * .5 * v
def grelot(v=1): t = T(.09); return passe(R.normal(0, 1, len(t)), 6800, 'high') * np.exp(-t * 55) * .22 * v
def cymbale(d=2.4, v=1, inv=False): t = T(d); x = passe(R.normal(0, 1, (len(t))), 3600, 'high') * np.exp(-t * (3.2 / d * 1.4)) * .3 * v; return x[::-1] * np.linspace(0, 1, len(x)) if inv else x
def souffle(d, v=1):
    t = T(d); x = R.normal(0, 1, len(t)); u = t / d; a = passe(x, 700); b = passe(x, [700, 2500], 'band'); c = passe(x, 2500, 'high'); return (a * (1 - u) + b * u * 1.2 + c * u ** 3) * u ** 2.2 * .34 * v
def chute(v=1): t = T(1.6); return np.sin(2 * np.pi * np.cumsum(28 + 62 * np.exp(-t * 2.6)) / SR) * np.exp(-t * 2.1) * .75 * v
# --- Partition (ré mineur) ---
D, F, G, A, Bb, C, E = 62, 65, 67, 69, 70, 72, 64
ACC = {'Dm': (50, [62, 65, 69]), 'Bb': (46, [62, 65, 70]), 'F': (41, [60, 65, 69]), 'C': (48, [60, 64, 67]), 'Gm': (43, [62, 67, 70]), 'A': (45, [61, 64, 69])}
GRILLE = ['Dm', 'C', 'Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'A', 'Dm', 'Dm']
# Air : (temps en croches dans la mesure, note, durée en croches)
INTRO = [[(0, A, 2), (2, D + 12, 3), (5, C, 1), (6, A, 2)], [(0, G, 2), (2, E, 1), (3, G, 1), (4, A, 3)]]
AIR = [[(0, D, 1), (1, D, 1), (2, F, 1), (3, A, 2), (5, G, 1), (6, F, 1), (7, E, 1)], [(0, D, 1), (1, F, 1), (2, Bb, 2), (4, A, 1), (5, G, 1), (6, F, 2)], [(0, A, 1), (1, A, 1), (2, C, 1), (3, D + 12, 2), (5, C, 1), (6, A, 1), (7, F, 1)], [(0, G, 1), (1, A, 1), (2, G, 1), (3, E, 1), (4, C - 12, 2), (6, E, 1), (7, G, 1)],
       [(0, A, 1), (1, D + 12, 1), (2, D + 12, 1), (3, E + 12, 1), (4, F + 12, 2), (6, E + 12, 1), (7, D + 12, 1)], [(0, D + 12, 1), (1, C, 1), (2, Bb, 1), (3, A, 1), (4, Bb, 2), (6, D + 12, 2)], [(0, E + 12, 1), (1, D + 12, 1), (2, 73, 1), (3, A, 1), (4, 73, 1), (5, E + 12, 1), (6, G + 12, 1), (7, E + 12, 1)]]
h = B / 2
for m, a in enumerate(GRILLE):
    t0 = m * M; b, tri = ACC[a]
    if m < 2:   # entrée : souffle de cordes, accordéon seul, tambours au loin
        for n in [b, b + 12] + tri: pose(cordes(n, M, .55 + .3 * m, 900 + 700 * m), t0, 1, R.uniform(-.5, .5), .6)
        for q, n, d in INTRO[m]: pose(accordeon(n, d * h * .96, 1.0), t0 + q * h, 1, -.12, .5)
        for q in ([0] if m == 0 else [0, 4, 6, 7]): pose(tambour(.6 if m == 0 else .5 + .06 * q), t0 + q * h, 1, .1, .6)
    elif m < 9:   # plein régime
        k = m - 2; fort = k in (0, 4)
        for q in range(8):
            n = b if q not in (3, 6) else b + 12; pose(basse(n - 12 if b > 47 else n, h * .9), t0 + q * h, .95, 0, .03)
            for j, x in enumerate((tri[0], tri[2])): pose(cordes(x, h * .7, 1.0 if q in (0, 3, 6) else .62, 1900, True), t0 + q * h, 1.15, -.55 + 1.1 * j, .22)
        for q in range(16): pose(grelot(1 if q % 4 == 2 else .5), t0 + q * h / 2, 1, .35, .05)
        for q in (0, 3, 4, 6) if k % 2 else (0, 3, 6): pose(pied(1 if q != 3 else .7), t0 + q * h, 1, 0, .06)
        for q in (2, 6): pose(mains(1), t0 + q * h, 1, .05, .35)
        for q, v in ((0, 1), (3, .55), (5, .45), (6, .7)): pose(tambour(v * .75, 58), t0 + q * h, 1, -.2 if q % 2 else .2, .4)
        for q, n, d in AIR[k]:
            pose(accordeon(n, d * h * .92, 1.05), t0 + q * h, 1, -.18, .28)
            for z in range(d * 2): pose(corde(n + 12, .16, .75 if z else 1), t0 + q * h + z * h / 2, .5, .45, .3)
        for n in tri: pose(cuivre(n - 12, h * 2.4, 1.0 if fort else .7), t0, .9, 0, .35); pose(cuivre(n - 12, h * .8, .6), t0 + 3 * h, .8, 0, .35)
        if k == 6:
            for z in range(8): pose(tambour(.35 + .08 * z, 66, .4), t0 + 4 * h + z * h / 2, 1, (-1) ** z * .3, .4)
    elif m == 9:   # final : le thème s'ouvre
        for n in [b - 12, b, b + 12] + tri + [74, 77]: pose(cordes(n, M * 1.75, .85, 2400), t0, .85, R.uniform(-.7, .7), .55)
        for n in [50, 57, 62, 65]: pose(cuivre(n, M * .9, 1.25), t0, .9, 0, .5)
        for q, n, d in [(0, D + 12, 3), (3, F + 12, 1), (4, E + 12, 2), (6, C, 2)]: pose(accordeon(n, d * h * .97, 1.1), t0 + q * h, 1, -.15, .5)
        pose(basse(38, M * .95), t0, .9); [pose(tambour(v, 55), t0 + q * h, 1, 0, .5) for q, v in ((0, 1.1), (4, .6), (6, .5), (7, .7))]
    else:
        for n in [50, 57, 62, 65, 69]: pose(cuivre(n, M * .55, 1.2), t0, .9, 0, .6)
        for n in (D, A, D + 12, F + 12): pose(accordeon(n, M * .62, .7), t0, 1, -.15, .6); pose(corde(n + 12, 1.4, .9), t0, .6, .4, .6)
        pose(basse(38, M * .8), t0, .9); pose(tambour(1.25, 50, 1.4), t0, 1, 0, .7); pose(pied(1.1), t0)
pose(souffle(M * .98), M * 1.02, 1.1, 0, .3); pose(cymbale(M * .9, 1, True), 2 * M - M * .9, .8, 0, .3); pose(chute(), 2 * M, 1); pose(souffle(M * .9), 8.1 * M, .8, 0, .3); pose(chute(), 9 * M, .9)
for t in (2 * M, 4 * M, 6 * M, 9 * M, 10 * M): pose(cymbale(2.6, .9), t, .8, .2, .3)
# --- Salle et finition ---
t = T(2.6); ir = np.stack([passe(R.normal(0, 1, len(t)), 5200) * np.exp(-t * 2.7) * np.minimum(1, t / .012) for _ in range(2)], 1); ir /= np.sqrt((ir ** 2).sum(0)); w = np.stack([fftconvolve(bus['salle'][:, c], ir[:, c])[:N] for c in range(2)], 1); w = w - passe(w.T, 160).T
x = bus['sec'] + w * .85; x = x - .42 * passe(x.T, 125, 'low', 1).T + .38 * passe(x.T, 1700, 'high', 1).T   # moins de graves, plus d'éclat
x = x[:int(SR * (DUREE + 0.02))]; x /= np.percentile(np.abs(x), 99.7); x = np.tanh(x * 1.05) * .82; f = int(.5 * SR); x[-f:] *= np.linspace(1, 0, f)[:, None] ** 1.5
wavfile.write(sys.argv[1], SR, (x * 32767).astype(np.int16)); print('musique :', round(len(x) / SR, 2), 's, niveau max', round(float(np.abs(x).max()), 2), 'niveau', round(float(20 * np.log10(np.sqrt((x ** 2).mean()))), 1), 'dB')
