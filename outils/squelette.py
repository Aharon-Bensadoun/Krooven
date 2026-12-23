"""Prépare un personnage pour le jeu : enlève l'intérieur, allège, recalcule les textures, attache la peau au squelette, exporte.
blender -b -P outils/squelette.py -- nom"""
import bpy, sys, os, math, time
sys.path.insert(0, os.path.abspath('outils'))
from mathutils import Vector, Matrix
from articulations import charge, articulations
A = sys.argv[sys.argv.index('--') + 1:]; nom = A[0]; TEX = 2048; VF = 0.0035   # VF : côté des petits cubes, en mètres
PRES = {'corps': 17000, 'tete': 7000, 'mains': 5000}; LOIN = 4500   # triangles de près et de loin
t0 = time.time(); dit = lambda *a: print(f'[{time.time() - t0:5.1f}s]', *a, flush=True)
haut = charge(nom); J = articulations(haut, nom)
# Le personnage regarde vers +Y, ce qui donne -Z (l'avant du jeu) après export
R = Matrix.Rotation(math.pi, 4, 'Z'); haut.data.transform(R); J = {k: R @ v for k, v in J.items()}; haut.name = 'haut'
sc = bpy.context.scene; ops = bpy.ops
def seul(*o):
    ops.object.select_all(action='DESELECT'); [x.select_set(True) for x in o]; bpy.context.view_layer.objects.active = o[-1]

# 1. Peau d'un seul tenant : on remplit le corps de petits cubes, on tire la surface de ce plein, puis on la plaque sur le modèle d'origine
import numpy as np
hv = np.array([v.co for v in haut.data.vertices]); haut.data.calc_loop_triangles(); tri = hv[np.array([t.vertices for t in haut.data.loop_triangles])]
def voisins(g):   # 6 voisins, sans débordement
    for ax in range(3):
        for d in (1, -1):
            r = np.roll(g, d, ax); sl = [slice(None)] * 3; sl[ax] = 0 if d == 1 else -1; r[tuple(sl)] = False; yield r
AISSELLE, DOIGTS = 1.26, 0.68   # entre ces hauteurs, bras et corps sont deux morceaux distincts
bras = {}   # côté -> cubes du bras, dans la grille fine
def separe(plein, lo, vx):
    """Bras et corps grossissent ensemble depuis leurs os : chaque cube revient au premier arrivé."""
    zs = lo[2] + (np.arange(plein.shape[2]) + 0.5) * vx; xs = lo[0] + (np.arange(plein.shape[0]) + 0.5) * vx; K = np.nonzero((zs > DOIGTS) & (zs < AISSELLE))[0]; k0, k1 = K[0], K[-1] + 1
    permis = plein[:, :, k0:k1].copy(); G = {q: np.zeros(permis.shape, bool) for q in ('corps', 'G', 'D')}; X = np.abs(xs)[:, None]
    for k in range(k0, k1):
        for c_ in 'GD':
            p = [J[q + c_] for q in ('main', 'poignet', 'coude', 'epaule')]; ax_, ay_ = [np.interp(zs[k], [v.z for v in p], [v[i] for v in p]) for i in (0, 1)]
            i, j = int((ax_ - lo[0]) / vx), int((ay_ - lo[1]) / vx); e = round((0.045 if nom == 'corsaire' and zs[k] > J['poignet' + c_].z else 0.01) / vx); G[c_][i - e:i + e + 1, j - e:j + e + 1, k - k0] = True   # manches retroussées : bras plus épais
        G['corps'][:, :, k - k0] = np.broadcast_to(X < min(0.18, abs(ax_) - 0.13), permis.shape[:2])
    for q in G: G[q] &= permis
    libre = permis & ~G['corps'] & ~G['G'] & ~G['D']; actif = True
    while actif:
        actif = False
        for q in G:
            x = np.zeros(permis.shape, bool)
            for r in voisins(G[q]): x |= r
            x &= libre; G[q] |= x; libre &= ~x; actif |= bool(x.any())
    for c_ in 'GD':
        x = G[c_].copy()
        for _ in range(4):   # un vrai vide de 4 cubes : plus mince, il se reboucherait au lissage
            y = x.copy()
            for r in voisins(x): y |= r
            x = y
        contact = x & G['corps']; permis &= ~contact; A = np.zeros(plein.shape, bool); A[:, :, k0:k1] = G[c_]; bras[c_] = A; dit('bras', c_, int(G[c_].sum()), 'cubes, contact avec le corps', int(contact.sum()))
    plein[:, :, k0:k1] = permis
def remplit(vx, n):
    lo = hv.min(0) - 3 * vx; dim = np.ceil((hv.max(0) + 3 * vx - lo) / vx).astype(int); peau = np.zeros(dim, bool)
    for i in range(n + 1):
        for j in range(n + 1 - i):
            q = (((tri[:, 0] * i + tri[:, 1] * j + tri[:, 2] * (n - i - j)) / n - lo) / vx).astype(int); peau[q[:, 0], q[:, 1], q[:, 2]] = True
    # Dedans = de la matière dans au moins 5 des 6 directions : les petits trous du modèle ne laissent plus rien entrer
    vus = np.zeros(dim, np.int8)
    for ax in range(3): vus += np.logical_or.accumulate(peau, ax); vus += np.flip(np.logical_or.accumulate(np.flip(peau, ax), ax), ax)
    mur = peau | (vus >= 5); e = np.zeros(dim, bool); e[0] = e[-1] = True; e[:, 0] = e[:, -1] = True; e[:, :, 0] = e[:, :, -1] = True; front = e.copy()
    while front.any():
        x = np.zeros(dim, bool)
        for r in voisins(front): x |= r
        front = x & ~mur & ~e; e |= front
    plein = ~e
    if not bras: separe(plein, lo, vx)
    return lo, dim, peau & plein, plein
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
lo, dim, peau, plein = remplit(VF, 7); lof = lo; corps = plein & ~bras['G'] & ~bras['D']; P, F = surface(plein, lo, VF); assert (F >= 0).all()
me = bpy.data.meshes.new(nom); me.from_pydata(P.tolist(), [], F.tolist()); me.update(); bas = bpy.data.objects.new(nom, me); sc.collection.objects.link(bas); seul(bas); dit('peau fermée', len(me.polygons), 'faces')
def applique(genre, **k):
    m = bas.modifiers.new('m', genre)
    for q, v in k.items(): setattr(m, q, v)
    ops.object.modifier_apply(modifier='m')
applique('SMOOTH', factor=0.5, iterations=2); 
from mathutils.bvhtree import BVHTree
bvh = BVHTree.FromPolygons([Vector(v) for v in hv], [p.vertices for p in haut.data.polygons]); pose = 0
for v, n_ in [(v, v.normal.copy()) for v in me.vertices]:
    h = bvh.ray_cast(v.co + n_ * 0.005, -n_, 0.09)[0]
    if h is not None: v.co = h; pose += 1
me.update(); dit('plaqué', pose, 'points sur', len(me.vertices)); applique('SMOOTH', factor=0.4, iterations=1)
import bmesh
b = bmesh.new(); b.from_mesh(me); reste = set(b.verts); petits = []; gros = 0
while reste:
    pile = [reste.pop()]; ile = [pile[0]]
    while pile:
        for e in pile.pop().link_edges:
            for v in e.verts:
                if v in reste: reste.discard(v); pile.append(v); ile.append(v)
    if len(ile) < 400: petits += ile
    else: gros += 1
bmesh.ops.delete(b, geom=petits, context='VERTS'); bmesh.ops.triangulate(b, faces=b.faces); ouvertes = sum(e.is_boundary for e in b.edges); b.to_mesh(me); b.free(); dit('morceaux', gros, 'bords ouverts', ouvertes)

# 2. Allège
# Visage et mains gardent beaucoup plus de détails que le reste
def zones():
    c = np.array([p.center for p in me.polygons]); t = c[:, 2] > J['cou'].z + 0.03; m = (np.abs(c[:, 0]) > 0.255) & (c[:, 2] < J['poignetG'].z + 0.03) & (c[:, 2] > 0.66); return {'tete': t, 'mains': m, 'corps': ~t & ~m}
def choisit(masque):
    ops.object.mode_set(mode='OBJECT'); me.polygons.foreach_set('select', masque); v = np.zeros(len(me.vertices), bool); e = np.zeros(len(me.edges), bool)
    lv = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', lv); le = np.zeros(len(me.loops), int); me.loops.foreach_get('edge_index', le); ls = np.repeat(masque, [p.loop_total for p in me.polygons]); v[lv[ls]] = True; e[le[ls]] = True
    me.vertices.foreach_set('select', v); me.edges.foreach_set('select', e); ops.object.mode_set(mode='EDIT')
ops.object.mode_set(mode='EDIT'); ops.mesh.select_mode(type='FACE')
for z_, cible in PRES.items():
    ops.object.mode_set(mode='OBJECT'); m_ = zones()[z_]; choisit(m_); ops.mesh.decimate(ratio=min(1, cible / int(m_.sum())))
ops.object.mode_set(mode='OBJECT'); dit('par zone', {k: int(v.sum()) for k, v in zones().items()})
b = bmesh.new(); b.from_mesh(me); bmesh.ops.triangulate(b, faces=[f for f in b.faces if len(f.verts) > 3]); b.to_mesh(me); b.free()
def autour(g, iv):   # cubes de g dans le voisinage de chaque point
    n_ = np.zeros(len(iv), int)
    for i in range(-2, 3):
        for j in range(-2, 3):
            for k in range(-2, 3): q = np.clip(iv + (i, j, k), 0, np.array(g.shape) - 1); n_ += g[q[:, 0], q[:, 1], q[:, 2]]
    return n_
def cote_bras(p):   # 0 = corps, 1 = bras G, 2 = bras D
    iv = ((p - lof) / VF).astype(int); z = (p[:, 2] > DOIGTS - 0.01) & (p[:, 2] < AISSELLE - 0.005); nc = autour(corps, iv); return np.where(z & (autour(bras['G'], iv) > nc), 1, np.where(z & (autour(bras['D'], iv) > nc), 2, 0))
pts = np.array([v.co for v in me.vertices]); cb = cote_bras(pts); b = bmesh.new(); b.from_mesh(me); mixtes = [f for f in b.faces if len({cb[v.index] for v in f.verts}) > 1 and max(v.co.z for v in f.verts) < AISSELLE - 0.005]
bmesh.ops.delete(b, geom=mixtes, context='FACES'); bmesh.ops.holes_fill(b, edges=[e for e in b.edges if e.is_boundary], sides=40); bmesh.ops.triangulate(b, faces=[f for f in b.faces if len(f.verts) > 3]); b.to_mesh(me); b.free(); dit('facettes entre bras et corps supprimées :', len(mixtes))
if me.has_custom_normals: ops.mesh.customdata_custom_splitnormals_clear()
ops.object.shade_smooth(); dit('allégé', len(me.polygons))

# 3. Nouvelles textures, recopiées depuis le modèle fin
while bas.data.uv_layers: bas.data.uv_layers.remove(bas.data.uv_layers[0])
bas.data.uv_layers.new(name='UV')
for z_, m_ in zones().items(): choisit(m_); ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.001, area_weight=0.6)
ops.object.mode_set(mode='OBJECT'); uv = me.uv_layers[0].data; co = np.zeros(len(uv) * 2); uv.foreach_get('uv', co); co = co.reshape(-1, 2)
# Même finesse partout, puis davantage pour le visage et les mains
nl = np.array([p.loop_total for p in me.polygons]); aire = np.array([p.area for p in me.polygons]); li = np.array([p.loop_start for p in me.polygons]); t_ = co[li[:, None] + [0, 1, 2]]; auv = np.abs(np.cross(t_[:, 1] - t_[:, 0], t_[:, 2] - t_[:, 0])) / 2
for z_, m_ in zones().items(): co[np.repeat(m_, nl)] *= math.sqrt(aire[m_].sum() / max(auv[m_].sum(), 1e-12)) * {'tete': 2.0, 'mains': 1.35, 'corps': 1}[z_]
uv.foreach_set('uv', co.ravel()); choisit(np.ones(len(me.polygons), bool)); ops.uv.select_all(action='SELECT'); ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.0025); ops.object.mode_set(mode='OBJECT')
sc.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
for d in pr.devices: d.use = d.type == 'OPTIX'
sc.cycles.device = 'GPU'
mat = bpy.data.materials.new(nom); mat.use_nodes = True; nt = mat.node_tree; bas.data.materials.clear(); bas.data.materials.append(mat)
def image(n, couleur):
    im = bpy.data.images.new(f'{nom}-{n}', TEX, TEX); im.colorspace_settings.name = 'sRGB' if couleur else 'Non-Color'; x = nt.nodes.new('ShaderNodeTexImage'); x.image = im; return im, x
coul, ncoul = image('couleur', True); norm, nnorm = image('relief', False); occ, nocc = image('ombre', False)
for mh in haut.data.materials:   # couleur seule : on la fait briller pour la recopier telle quelle
    n = mh.node_tree; bsdf = next(x for x in n.nodes if x.type == 'BSDF_PRINCIPLED'); s = bsdf.inputs['Base Color'].links
    if s: n.links.new(s[0].from_socket, bsdf.inputs['Emission Color']); bsdf.inputs['Emission Strength'].default_value = 1
    haut_bsdf = bsdf
def cuit(genre, noeud, ech, **k):
    nt.nodes.active = noeud; sc.cycles.samples = ech; seul(haut, bas)
    ops.object.bake(type=genre, use_selected_to_active=True, cage_extrusion=0.012, max_ray_distance=0.03, margin=8, **k)
cuit('EMIT', ncoul, 16); cuit('NORMAL', nnorm, 24)
# Ombres des creux : calculées sur la peau du jeu elle-même, sans grain
haut.hide_render = True; nt.nodes.active = nocc; sc.cycles.samples = 128; sc.world = sc.world or bpy.data.worlds.new('m'); sc.world.light_settings.distance = 0.25; seul(bas); ops.object.bake(type='AO', margin=8); dit('textures')
c = np.array(coul.pixels[:]).reshape(-1, 4); a = np.array(occ.pixels[:]).reshape(-1, 4)[:, :1]
rgb = np.clip(c[:, :3], 0, 1); rgb = rgb ** (0.8 if nom == 'vigie' else 0.95)   # éclaircit : un adversaire doit se lire à l'ombre
g = rgb.mean(1, keepdims=True); rgb = np.clip(g + (rgb - g) * 0.88, 0, 1)
froid = np.clip((rgb[:, 1:2] - rgb[:, :1]) * 5, 0, 1) if nom == 'vigie' else 0; rgb = np.clip(rgb * (1 + froid * np.array([[0, -0.1, 0.25]])), 0, 1)   # le soleil doré tire le bleu vers le vert : on compense
rgb = rgb * (0.45 + 0.55 * a ** 0.8)
c[:, :3] = rgb; coul.pixels[:] = c.ravel(); coul.update()
p = nt.nodes['Principled BSDF']; nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(ncoul.outputs[0], p.inputs['Base Color']); nt.links.new(nnorm.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], p.inputs['Normal']); nt.nodes.remove(nocc)

# 4. Squelette
ar = bpy.data.objects.new('squelette', bpy.data.armatures.new('squelette')); sc.collection.objects.link(ar); seul(ar); ops.object.mode_set(mode='EDIT'); E = ar.data.edit_bones
taille = Vector((0, J['cou'].y, 1.08)); bassin = Vector((0, (J['hancheG'].y + J['hancheD'].y) / 2, J['hancheG'].z)); av = Vector((0, 1, 0))
OS = [('bassin', bassin, taille), ('torse', taille, J['cou']), ('tete', J['cou'], Vector((0, J['tete'].y, 1.8)))]
for c in 'GD': OS += [('bras' + c, J['epaule' + c], J['coude' + c]), ('avantbras' + c, J['coude' + c], J['poignet' + c]), ('main' + c, J['poignet' + c], J['main' + c]), ('cuisse' + c, J['hanche' + c], J['genou' + c]), ('tibia' + c, J['genou' + c], J['cheville' + c]), ('pied' + c, J['cheville' + c], J['cheville' + c] + av * 0.17 - Vector((0, 0, 0.08)))]
for n, h, q in OS: e = E.new(n); e.head = h; e.tail = q
ops.object.mode_set(mode='OBJECT')

# 5. Poids : distance de chaque point à chaque os, mesurée à l'intérieur du corps rempli de petits cubes
VX = 0.014; lo, dim, peau, plein = remplit(VX, 7); dit('volume', int(plein.sum()), 'cubes pleins dont', int((plein & ~peau).sum()), 'intérieurs')
pas = [(i, j, k) for i in (-1, 0, 1) for j in (-1, 0, 1) for k in (-1, 0, 1) if (i, j, k) > (0, 0, 0)]
def decale(g, v):
    r = np.full_like(g, np.inf); src = tuple(slice(max(0, -a), g.shape[i] - max(0, a)) for i, a in enumerate(v)); dst = tuple(slice(max(0, a), g.shape[i] - max(0, -a)) for i, a in enumerate(v)); r[dst] = g[src]; return r
def distance(h, q):
    d = np.full(dim, np.inf, np.float32); pts = np.array([np.array(h) + (np.array(q) - np.array(h)) * t for t in np.linspace(0.02, 0.98, 60)]); c = ((pts - lo) / VX).astype(int); c = c[plein[c[:, 0], c[:, 1], c[:, 2]]]
    assert len(c), 'os hors du corps'; d[c[:, 0], c[:, 1], c[:, 2]] = 0
    for _ in range(30):
        x = d
        for v in pas:
            l = math.sqrt(sum(a * a for a in v)) * VX
            x = np.minimum(x, np.minimum(decale(d, v), decale(d, tuple(-a for a in v))) + l)
        x[~plein] = np.inf; d = x
    return d
for n_, *_ in OS: bas.vertex_groups.new(name=n_)
bv = np.array([v.co for v in bas.data.vertices]); nn = np.array([v.normal for v in bas.data.vertices]); iv = ((bv - nn * VX * 0.8 - lo) / VX).astype(int); iv0 = ((bv - lo) / VX).astype(int)
D = []
for n_, h, q in OS:
    d = distance(h, q); D.append(np.minimum(d[iv[:, 0], iv[:, 1], iv[:, 2]], d[iv0[:, 0], iv0[:, 1], iv0[:, 2]]))
D = np.array(D).T; seuls = int((~np.isfinite(D).any(1)).sum()); droit = np.array([[(Vector(v) - (h + (q - h) * max(0, min(1, (Vector(v) - h).dot(q - h) / (q - h).length_squared)))).length for _, h, q in OS] for v in bv])
D = np.where(np.isfinite(D).any(1, keepdims=True), D, droit); D = np.maximum(D, droit)   # jamais plus près que la ligne droite
W = 1 / (np.maximum(D, 0.012) ** 4); W[~np.isfinite(W)] = 0
idx = {n_: i for i, (n_, *_) in enumerate(OS)}
tete = bv[:, 2] > J['cou'].z + 0.075; W[tete] = 0; W[tete, idx['tete']] = 1
zone = (bv[:, 2] > DOIGTS - 0.01) & (bv[:, 2] < AISSELLE - 0.005); cb = cote_bras(bv); interdit = np.zeros(W.shape, bool)
for q, c_ in ((1, 'G'), (2, 'D')):
    mb = [idx[k + c_] for k in ('bras', 'avantbras', 'main')]; interdit[np.ix_(cb == q, [i for i in range(len(OS)) if i not in mb])] = True; interdit[np.ix_(zone & (cb != q), mb)] = True
interdit[np.ix_(bv[:, 2] <= DOIGTS - 0.01, [idx[k + c_] for c_ in 'GD' for k in ('bras', 'avantbras', 'main')])] = True
secours = np.where(interdit, 0, 1 / np.maximum(droit, 0.012) ** 4)
def cloisonne(W): W = np.where(interdit, 0, W); vide = W.sum(1) < 1e-6 * secours.sum(1); W[vide] = secours[vide]; return W
W = cloisonne(W); W /= np.maximum(W.sum(1, keepdims=True), 1e-30)
# Adoucit le long de la peau
ed = np.array([e.vertices for e in bas.data.edges])
for _ in range(5):
    S = W.copy(); cnt = np.ones(len(W)); np.add.at(S, ed[:, 0], W[ed[:, 1]]); np.add.at(S, ed[:, 1], W[ed[:, 0]]); np.add.at(cnt, ed[:, 0], 1); np.add.at(cnt, ed[:, 1], 1); W = cloisonne(S / cnt[:, None]); W /= np.maximum(W.sum(1, keepdims=True), 1e-9); W[tete] = 0; W[tete, idx['tete']] = 1
ordre = np.argsort(-W, 1)[:, 4:]; np.put_along_axis(W, ordre, 0, 1); W[W < 0.02] = 0; W /= W.sum(1, keepdims=True); dit('poids, points isolés :', seuls)
for i in range(len(bv)):
    for k in np.nonzero(W[i])[0]: bas.vertex_groups[int(k)].add([i], float(W[i, k]), 'REPLACE')
# Version légère, vue de loin : mêmes textures, même squelette
loin = bas.copy(); loin.data = bas.data.copy(); loin.name = nom + '-loin'; sc.collection.objects.link(loin); seul(loin); m = loin.modifiers.new('d', 'DECIMATE'); m.ratio = LOIN / len(loin.data.polygons); m.use_collapse_triangulate = True; ops.object.modifier_apply(modifier='d')
for o_ in (bas, loin): m = o_.modifiers.new('a', 'ARMATURE'); m.object = ar; o_.parent = ar
ar['articulations'] = {k: [v.x, v.z, -v.y] for k, v in {**J, 'taille': taille, 'bassin': bassin}.items()}
bpy.data.objects.remove(haut)
seul(ar, bas, loin); f = os.path.abspath(f'captures/3d/{nom}-jeu.glb')
ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True, export_image_format='AUTO', export_extras=True, export_animations=False, export_tangents=True, export_yup=True, export_skins=True, export_def_bones=False)
dit('FINI', nom, len(bas.data.polygons), 'triangles de près,', len(loin.data.polygons), 'de loin,', os.path.getsize(f) // 1024, 'Ko')
