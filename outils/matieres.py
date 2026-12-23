"""Peint les matières du décor dans le style des personnages : formes arrondies, arêtes éclairées, creux sombres. Tout se raccorde.
python outils/matieres.py [nom ...]   ->  public/matieres/<nom>.webp, et captures/matieres.jpg pour contrôler"""
import os, sys
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

# Couleur moyenne (linéaire) attendue par le calcul de lumière, voir ALBEDO dans src/world/build.ts (le sol est plus clair ici : le jeu l'assombrit ensuite, car il est mouillé)
MOYENNE = {'sol': (.27, .235, .20), 'quai': (.42, .38, .33), 'pierre': (.46, .40, .31), 'bois': (.30, .18, .09), 'tuile': (.45, .17, .08), 'caisse': (.36, .21, .10)}
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
mix = lambda a, b, t: a + (b - a) * t
flou = lambda a, s: gaussian_filter(a, s, mode='wrap')
lin = lambda c: np.where(c <= .04045, c / 12.92, ((np.maximum(c, 0) + .055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-9) ** (1 / 2.4) - .055)

def bruit(rng, n, p, oct=4, etire=(1, 1)):
    """Bruit doux raccordable, entre 0 et 1. p = nombre de bosses sur la largeur ; etire = (vertical, horizontal)."""
    s = np.zeros((n, n)); a = 1.; m = 0.
    for _ in range(oct):
        py, px = max(1, round(p / etire[0])), max(1, round(p / etire[1])); g = rng.random((py, px))
        y, x = np.mgrid[0:n, 0:n] / n; s += a * map_coordinates(g, [y * py, x * px], order=3, mode='grid-wrap'); m += a; a *= .5; p *= 2
    s /= m; return np.clip((s - s.mean()) / (s.std() * 5) + .5, 0, 1)

def pierres(rng, n, taille, rangs, colonnes, joint, rond, gauche=.35, ondule=.01):
    """Rangées de pierres taillées à la main. Rend distance au bord (m, positif dedans), repère local et numéro de chaque pierre."""
    y, x = np.mgrid[0:n, 0:n] / n * taille
    w1, w2 = (bruit(rng, n, 9, 3) - .5) * ondule * 2, (bruit(rng, n, 9, 3) - .5) * ondule * 2; x = x + w1; y = y + w2
    h = 1 + (rng.random(rangs) - .5) * gauche * .5; bords = np.concatenate([[0], np.cumsum(h) / h.sum()]) * taille
    yy = y % taille; r = np.clip(np.searchsorted(bords, yy, 'right') - 1, 0, rangs - 1); d = np.full((n, n), -1.); u = np.zeros((n, n)); v = np.zeros((n, n)); num = np.zeros((n, n), int)
    for k in range(rangs):
        l = 1 + (rng.random(colonnes) - .5) * gauche * 1.6; b = np.concatenate([[0], np.cumsum(l) / l.sum()]) * taille; dec = (k % 2) * taille / colonnes * .5 + rng.random() * taille / colonnes * .3
        m = r == k; xx = (x[m] + dec) % taille; c = np.clip(np.searchsorted(b, xx, 'right') - 1, 0, colonnes - 1)
        cx, cy, hx, hy = (b[c] + b[c + 1]) / 2, (bords[k] + bords[k + 1]) / 2, (b[c + 1] - b[c]) / 2 - joint, (bords[k + 1] - bords[k]) / 2 - joint
        coin = rond * (.6 + .8 * rng.random(colonnes))[c]; qx, qy = np.abs(xx - cx) - hx + coin, np.abs(yy[m] - cy) - hy + coin
        d[m] = coin - np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) - np.minimum(np.maximum(qx, qy), 0); u[m] = (xx - cx) / hx; v[m] = (yy[m] - cy) / hy; num[m] = k * colonnes + c
    return d, u, v, num

def eclaire(h, force, lum=(-.38, -.62, .69)):
    """Lumière peinte dans la matière : jour venant d'en haut à gauche, creux assombris, arêtes claires."""
    n = h.shape[0]; gx, gy = [(np.roll(h, -1, a) - np.roll(h, 1, a)) * .5 * force * n / 1024 for a in (1, 0)]
    k = 1 / np.sqrt(gx * gx + gy * gy + 1); jour = (-gx * lum[0] - gy * lum[1] + lum[2]) * k / lum[2]
    s = n / 1024; creux = np.clip((flou(h, 14 * s) - h) * 1.5, 0, 1); arete = np.clip((h - flou(h, 3.5 * s)) * 6, 0, 1)
    return jour, creux, arete

def peins(base, jour, creux, arete, ombre=(.36, .30, .42), doux=.75, clair=.5):
    """Mélange une couleur avec sa lumière : les ombres tirent vers le violet, les arêtes vers la crème, comme sur les personnages."""
    j = np.clip(jour, .2, 1.6)[..., None]; c = base * mix(1, j, doux); o = np.clip(creux, 0, 1)[..., None]
    c = c * mix(np.ones(3), np.array(ombre), o * .85); a = (np.clip(arete, 0, 1) * clair)[..., None]; return c * (1 - a) + (c * 1.25 + np.array([.16, .14, .10])) * a

def teinte(rng, num, couleurs, poids=None):
    c = np.array(couleurs, float); k = rng.choice(len(c), num.max() + 1, p=poids); return (c[k] * (1 + (rng.random((len(k), 1)) - .5) * .16))[num]

def coups(rng, n, sens=(1, 5)):   # coups de pinceau larges, à bords francs
    b = bruit(rng, n, 10, 3, sens); return (np.round(b * 7) / 7 * .6 + b * .4 - .5)

def sol(rng, n=1024):
    d, u, v, num = pierres(rng, n, 2.7, 13, 9, .006, .034, .42, .014); k = rng.random(num.max() + 1)[num]; pente = (rng.random((num.max() + 1, 2)) - .5)[num]
    use = bruit(rng, n, 22, 3); h = ss(-.004, .045, d) ** .75 * (.82 + .18 * k) + (pente[..., 0] * u + pente[..., 1] * v) * .10 * (d > 0) + (use - .5) * .10 * ss(0, .03, d)
    J, C, A = eclaire(h, 26); b = teinte(rng, num, [(.50, .46, .43), (.56, .50, .45), (.45, .44, .46), (.61, .53, .45), (.52, .45, .42), (.42, .42, .45)], [.26, .22, .17, .13, .14, .08]); C = C * .75
    b = b * (1 + coups(rng, n, (2, 2))[..., None] * .16); b = mix(np.array([.33, .29, .27]) * (1 + (use[..., None] - .5) * .5), b, ss(-.003, .008, d)[..., None]); return peins(b, J, C, A, clair=.34)

def quai(rng, n=1024):
    d, u, v, num = pierres(rng, n, 3, 4, 3, .007, .03, .3, .010); k = rng.random(num.max() + 1)[num]; g = bruit(rng, n, 16, 4)
    trous = ss(.80, .88, bruit(rng, n, 40, 2)) * ss(.02, .06, d); h = ss(-.003, .035, d) ** .7 * .9 + (g - .5) * .14 - trous * .12 + k * .05
    J, C, A = eclaire(h, 24); b = teinte(rng, num, [(.76, .72, .65), (.80, .74, .65), (.70, .68, .64), (.78, .70, .60)]); b = b * (1 + coups(rng, n, (3, 1.4))[..., None] * .13)
    b = mix(np.array([.40, .36, .33]), b, ss(-.002, .006, d)[..., None]); return peins(b, J, C, A, clair=.42)

def pierre(rng, n=1024):
    d, u, v, num = pierres(rng, n, 2.4, 8, 5, .010, .045, .55, .020); k = rng.random(num.max() + 1)[num]; pente = (rng.random((num.max() + 1, 2)) - .5)[num]; g = bruit(rng, n, 18, 4)
    h = ss(-.004, .055, d) ** .7 * (.8 + .25 * k) + (pente[..., 0] * u + pente[..., 1] * v) * .16 * (d > 0) + (g - .5) * .20 * ss(0, .03, d)
    J, C, A = eclaire(h, 26); b = teinte(rng, num, [(.80, .73, .60), (.74, .66, .54), (.84, .76, .62), (.70, .64, .56), (.78, .66, .50), (.66, .62, .57)], [.25, .2, .2, .13, .14, .08])
    b = b * (1 + coups(rng, n, (1.5, 3))[..., None] * .15); b = mix(np.array([.50, .43, .35]) * (1 + (g[..., None] - .5) * .4), b, ss(-.003, .010, d)[..., None]); return peins(b, J, C, A, clair=.45)

def fil(rng, n, u, v, num):   # veines du bois, le long de v ; u en travers
    a = rng.random(num.max() + 1)[num] * 40; o = bruit(rng, n, 5, 3, (5, 1)); f = np.sin((u * 5.5 + a + o * 9) * 2.1) * .5 + .5; return f ** 2.2

def bois(rng, n=1024):
    d, u, v, num = pierres(rng, n, 2, 1, 9, .004, .008, .22, .003); g = fil(rng, n, u, v, num); h = ss(-.002, .016, d) ** .8 - g * .10 + (bruit(rng, n, 20, 3, (6, 1)) - .5) * .10
    J, C, A = eclaire(h, 20); b = teinte(rng, num, [(.66, .49, .33), (.60, .44, .30), (.71, .53, .35), (.56, .42, .31)]) * (1 - g[..., None] * .20) * (1 + coups(rng, n, (6, 1))[..., None] * .18)
    b = mix(np.array([.20, .13, .10]), b, ss(-.002, .004, d)[..., None]); return peins(b, J, C, A, clair=.4)

def tuile(rng, n=1024):
    cols, rangs = 8, 5; y, x = np.mgrid[0:n, 0:n] / n; X, Y = x * cols, y * rangs; c = np.floor(X).astype(int) % cols; j = rng.random(cols)[c] * .10 + rng.random((rangs, cols))[np.floor(Y).astype(int) % rangs, c] * .06; Y = Y + j
    r = np.floor(Y).astype(int) % rangs; a = (X % 1 - .5) * 2; t = 1 - (Y % 1); num = r * cols + c; dos = np.sqrt(np.clip(1 - (a * 1.04) ** 2, 0, 1)); h = dos * (.75 + .25 * t) + t * .25
    J = .55 + .62 * dos + a * -.20; C = ss(.10, 0, 1 - t) * .9 + ss(.72, 1, np.abs(a)) * .95; bord = ss(.10, .02, t) * ss(.98, .80, np.abs(a)); b = teinte(rng, num, [(.86, .47, .30), (.79, .40, .26), (.91, .56, .36), (.72, .36, .26), (.88, .62, .44)], [.32, .26, .2, .14, .08])
    b = b * (1 + coups(rng, n, (4, 1))[..., None] * .16); return peins(b, J, C, bord, ombre=(.34, .22, .26), clair=.6)

def enduit(rng, n=1024):   # neutre : la couleur de la maison vient de la géométrie
    g, t = bruit(rng, n, 4, 5), bruit(rng, n, 26, 3); ecl = bruit(rng, n, 5, 5); m = ss(.815, .828, ecl); h = (t - .5) * .10 + (bruit(rng, n, 9, 3) - .5) * .22 - m * .30
    fente = bruit(rng, n, 6, 4); f = ss(.010, .002, np.abs(fente - .5)) * ss(.70, .80, bruit(rng, n, 3, 2)); h = h - f * .16; J, C, A = eclaire(h, 9); k = .93 + coups(rng, n, (1.4, 2.4)) * .10 + (g - .5) * .16
    b = np.repeat(k[..., None], 3, 2) * np.array([1, .995, .985]); b = mix(b, np.array([.84, .80, .74]), m[..., None] * .6) * (1 - f[..., None] * .22); return peins(b, J, C * .8, A, doux=.8, clair=.30)

def taille(rng, n=512):   # une pierre taillée par image, neutre : arêtes usées, coups de ciseau
    y, x = np.mgrid[0:n, 0:n] / n; w = (bruit(rng, n, 7, 3) - .5) * .035; rx, ry = .035, .06; qx = np.maximum(np.abs(x - .5 + w) - .5 + rx + .008, 0) / rx; qy = np.maximum(np.abs(y - .5 + w) - .5 + ry + .012, 0) / ry
    bord = 1 - np.hypot(qx, qy); g = bruit(rng, n, 9, 4); ciseau = bruit(rng, n, 34, 2, (4, 1)); h = ss(-.1, .75, bord) * .55 + (g - .5) * .13 + (ciseau - .5) * .05
    J, C, A = eclaire(h, 13); k = .95 + coups(rng, n, (1.6, 3)) * .14 + (g - .5) * .12; b = np.repeat(k[..., None], 3, 2) * np.array([1, .99, .97]); b = b * mix(.62, 1, ss(-.25, .12, bord))[..., None]
    return peins(b, J, C * .8, A, doux=.8, clair=.42)

def tole(rng, n=1024):
    y, x = np.mgrid[0:n, 0:n] / n; p = x * 13 % 1; h = ss(.05, .17, p) - ss(.55, .67, p); J, C, A = eclaire(h * 1.0, 11, (-.6, -.2, .77)); rouille = bruit(rng, n, 6, 5); m = ss(.79, .82, rouille + (h < .3) * .02)
    ray = ss(.80, .84, bruit(rng, n, 30, 2, (.3, 6))); k = .92 * (1 + coups(rng, n, (5, 1)) * .14) * mix(.80, 1, h); b = np.repeat(k[..., None], 3, 2); b = mix(b, np.array([.66, .40, .26]) * (.8 + .5 * bruit(rng, n, 40, 2)[..., None]), m[..., None] * .9)
    b = b * (1 + ray[..., None] * .12); return peins(b, J, C * .5, A, doux=.85, clair=.40)

def caisse(rng, n=512):
    y, x = np.mgrid[0:n, 0:n] / n; N = n; cadre = .125; f = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y)); h = np.zeros((N, N)); ton = np.zeros((N, N, 3)); num = np.floor(x * 6).astype(int); p = x * 6 % 1
    T = np.array([(.66, .47, .29), (.60, .42, .27), (.71, .52, .32), (.64, .45, .30), (.68, .50, .30), (.58, .41, .27)]); r = .012; g = (np.sin((x * 60 + bruit(rng, N, 4, 3, (5, 1)) * 14) * 2) * .5 + .5) ** 2; g2 = (np.sin((y * 60 + bruit(rng, N, 4, 3, (1, 5)) * 14) * 2) * .5 + .5) ** 2; ton[:] = T[num] * (1 - g[..., None] * .18)
    h = .35 * ss(0, r * 6, np.minimum(p, 1 - p)) - g * .03
    def planche(m, haut, veine, c):
        nonlocal h, ton
        k = ss(-.002, r, m); h = np.where(m > 0, haut * k + .30 * (1 - k) - veine * .03, h); ton = np.where((m > 0)[..., None], np.array(c) * (1 - veine[..., None] * .16), ton)
    diag = np.sin((x + y) * 42 + 3) * .5 + .5; planche(.082 - np.abs(x - y) / 1.414 * 1.2, .72, diag ** 2 * .8, (.73, .54, .33))
    planche(cadre - np.minimum(x, 1 - x), 1.0, g, (.76, .56, .35)); planche(np.where((y < .5), cadre - y, cadre - 1 + y), 1.06, g2, (.79, .59, .37))
    for cx in (cadre / 2, 1 - cadre / 2):
        for cy in (cadre / 2, 1 - cadre / 2, .36, .64):
            q = np.hypot(x - cx, y - cy); h = h + ss(.015, .008, q) * .35; ton = np.where((q < .014)[..., None], np.array([.34, .31, .33]), ton)
    J, C, A = eclaire(h, 15); d = np.minimum(f / .02, 1); C = np.clip(C * 1.3, 0, 1); A = np.maximum(A, (1 - d) * .55); return peins(ton * (1 + coups(rng, N, (3, 2))[..., None] * .13), J, C, A, clair=.5)

def volet(rng, n=512):   # neutre, teinté par la maison
    y, x = np.mgrid[0:n, 0:n] / n; f = np.minimum(np.minimum(x, 1 - x) / .13, np.minimum(np.minimum(y, 1 - y), np.where(np.abs(y - .5) < .06, .06 - np.abs(y - .5) + .055, 0)) / .055); m = (np.minimum(x, 1 - x) < .13) | (np.minimum(y, 1 - y) < .055) | (np.abs(y - .5) < .035)
    p = y * 15 % 1; lame = ss(0, .16, p) * (1 - .55 * p) * ss(1, .88, p); k = np.where(m, .98, mix(.36, 1.02, lame)); bord = np.minimum(np.minimum(x, 1 - x), np.minimum(y, 1 - y)); trait = ss(.012, .002, np.abs(np.minimum(x, 1 - x) - .13)) * (~(np.minimum(y, 1 - y) < .055)); k = k * (1 - trait * .38) * (1 + ss(.02, .004, bord) * .16) * (1 + coups(rng, n, (5, 1)) * .10)
    return np.repeat(k[..., None], 3, 2) * np.array([1, .99, .97])

TOUT = dict(sol=sol, quai=quai, pierre=pierre, bois=bois, tuile=tuile, enduit=enduit, taille=taille, tole=tole, caisse=caisse, volet=volet)
def fais(nom):
    im = np.clip(TOUT[nom](np.random.default_rng(sum(map(ord, nom)))), 0, 1.3); l = lin(im)
    if nom in MOYENNE:   # même clarté moyenne que celle prévue par le calcul de lumière
        for _ in range(4): l = np.clip(l * (np.array(MOYENNE[nom]) / l.reshape(-1, 3).mean(0)), 0, 1)
    o = (np.clip(srgb(np.clip(l, 0, 1)), 0, 1) * 255 + .5).astype(np.uint8); i = Image.fromarray(o); f = f'public/matieres/{nom}.webp'; i.save(f, 'WEBP', quality=86, method=6, use_sharp_yuv=True); return nom, os.path.getsize(f) // 1024, i.resize((640, 640), Image.LANCZOS)

if __name__ == '__main__':
    os.makedirs('public/matieres', exist_ok=True); noms = sys.argv[1:] or list(TOUT)
    with ProcessPoolExecutor(4) as ex: r = list(ex.map(fais, noms))
    W = Image.new('RGB', (1920, 640 * ((len(r) + 2) // 3)))
    for k, (nom, ko, i) in enumerate(r): W.paste(i, (k % 3 * 640, k // 3 * 640)); print(nom, ko, 'Ko')
    W.save('captures/matieres.jpg', quality=92)
