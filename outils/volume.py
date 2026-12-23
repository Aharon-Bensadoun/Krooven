"""Remplit un modèle de petits cubes et en tire une peau fermée."""
import numpy as np
def solide(hv, tri, vx, n):
    lo = hv.min(0) - 3 * vx; dim = np.ceil((hv.max(0) + 3 * vx - lo) / vx).astype(int); peau = np.zeros(dim, bool)
    for i in range(n + 1):
        for j in range(n + 1 - i):
            q = (((tri[:, 0] * i + tri[:, 1] * j + tri[:, 2] * (n - i - j)) / n - lo) / vx).astype(int); peau[q[:, 0], q[:, 1], q[:, 2]] = True
    # Dedans = de la matière dans au moins 5 des 6 directions : les petits trous du modèle ne laissent plus rien entrer
    vus = np.zeros(dim, np.int8)
    for ax in range(3): vus += np.logical_or.accumulate(peau, ax); vus += np.flip(np.logical_or.accumulate(np.flip(peau, ax), ax), ax)
    mur = peau | (vus >= 5); e = np.zeros(dim, bool); e[0] = e[-1] = True; e[:, 0] = e[:, -1] = True; e[:, :, 0] = e[:, :, -1] = True
    # Le vide entre par les bords et avance par lignes entières jusqu'au premier mur
    rang = [np.arange(d, dtype=np.int16).reshape([-1 if a == ax else 1 for a in range(3)]) for ax, d in enumerate(dim)]; avant = -1
    while (total := int(e.sum())) != avant:
        avant = total
        for ax in range(3):
            for inv in (False, True):
                E, M = (np.flip(e, ax), np.flip(mur, ax)) if inv else (e, mur); de = np.maximum.accumulate(np.where(E, rang[ax], np.int16(-1)), ax); dm = np.maximum.accumulate(np.where(M & ~E, rang[ax], np.int16(-1)), ax); E |= (de > dm) & ~M
    plein = ~e
    return lo, dim, peau, plein
def surface(plein, lo, vx):   # un point par cube traversé, une face par arête traversée
    f = plein.astype(np.float32)
    for ax in range(3): f = (np.roll(f, 1, ax) + 2 * f + np.roll(f, -1, ax)) / 4
    f -= 0.45; D = f.shape; som = np.zeros((D[0] - 1, D[1] - 1, D[2] - 1, 3), np.float32); nb = np.zeros((D[0] - 1, D[1] - 1, D[2] - 1), np.float32); faces = []
    c = lambda v: tuple(slice(v[i], D[i] - 1 + v[i]) for i in range(3)); axes = np.eye(3, dtype=int)
    for ax in range(3):
        u, w = axes[(ax + 1) % 3], axes[(ax + 2) % 3]
        for a_ in (0, 1):
            for b_ in (0, 1):
                p = a_ * u + b_ * w; f0 = f[c(p)]; f1 = f[c(p + axes[ax])]; k = (f0 > 0) != (f1 > 0); t = np.where(k, f0 / np.where(k, f0 - f1, 1), 0)
                for q in range(3): som[..., q] += np.where(k, p[q] + (t if q == ax else 0), 0)
                nb += k
    ok = nb > 0; num = np.full(nb.shape, -1, int); num[ok] = np.arange(ok.sum()); pts = np.argwhere(ok) + som[ok] / nb[ok][:, None]
    for ax in range(3):
        u, w = axes[(ax + 1) % 3], axes[(ax + 2) % 3]; f0 = f[tuple(slice(0, D[i] - axes[ax][i]) for i in range(3))]; f1 = f[tuple(slice(axes[ax][i], D[i]) for i in range(3))]
        for sens in (True, False):
            e = np.argwhere((f0 > 0) & (f1 <= 0) if sens else (f0 <= 0) & (f1 > 0)); g = [num[tuple((e - d).T)] for d in (u + w, w, 0 * u, u)]; faces.append(np.stack(g if sens else g[::-1], 1))
    return (pts + 0.5) * vx + lo, np.concatenate(faces)
