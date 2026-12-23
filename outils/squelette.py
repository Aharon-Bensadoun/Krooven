"""Prépare un personnage pour le jeu : enlève l'intérieur, allège, recalcule les textures, attache la peau au squelette, exporte.
blender -b -P outils/squelette.py -- nom"""
import bpy, sys, os, math, time
sys.path.insert(0, os.path.abspath('outils'))
from mathutils import Vector, Matrix
from articulations import charge, articulations
A = sys.argv[sys.argv.index('--') + 1:]; nom = A[0]; BRAS = 'bras' in A[1:]; TEX = 2048; VF = 0.0035   # VF : côté des petits cubes, en mètres
PRES = {'corps': 17000, 'tete': 7000, 'mains': 5000}; LOIN = 4500   # triangles de près et de loin
if BRAS: TEX = 1536; PRES = {'corps': 4500, 'mains': 9000}   # les bras seuls, pour la vue du joueur
t0 = time.time(); dit = lambda *a: print(f'[{time.time() - t0:5.1f}s]', *a, flush=True)
haut = charge(nom); J = articulations(haut, nom)
# Le personnage regarde vers +Y, ce qui donne -Z (l'avant du jeu) après export
R = Matrix.Rotation(math.pi, 4, 'Z'); haut.data.transform(R); J = {k: R @ v for k, v in J.items()}; haut.name = 'haut'
sc = bpy.context.scene; ops = bpy.ops
def seul(*o):
    ops.object.select_all(action='DESELECT'); [x.select_set(True) for x in o]; bpy.context.view_layer.objects.active = o[-1]

# 1. Peau : le modèle d'origine sans ses faces cachées (l'IA double l'intérieur des vêtements)
import numpy as np, bmesh, random
from mathutils.bvhtree import BVHTree
from volume import solide
hv = np.array([v.co for v in haut.data.vertices]); haut.data.calc_loop_triangles(); tri = hv[np.array([t.vertices for t in haut.data.loop_triangles])]
b = bmesh.new(); b.from_mesh(haut.data); bmesh.ops.remove_doubles(b, verts=b.verts, dist=2e-5); b.normal_update(); b.faces.ensure_lookup_table(); bvh = BVHTree.FromBMesh(b)
hasard = random.Random(3); rayons = [Vector((hasard.gauss(0, 1), hasard.gauss(0, 1), hasard.gauss(0, 1))).normalized() for _ in range(24)]
def ouverture(f_):   # part du ciel vue par la face
    n_ = f_.normal; o_ = f_.calc_center_median() + n_ * 0.0008; return sum(bvh.ray_cast(o_, (d + n_ * 1.02).normalized())[0] is None for d in rayons) / len(rayons)
ciel = [ouverture(f_) for f_ in b.faces]; garde = {f_ for f_, q in zip(b.faces, ciel) if q > 0}
for _ in range(3): garde |= {g for f_ in garde for v in f_.verts for g in v.link_faces}
def doublure(f_):   # envers d'un vêtement : peu de ciel, et juste derrière une face bien visible qui regarde de l'autre côté
    if ciel[f_.index] > 0.3: return False
    h = bvh.ray_cast(f_.calc_center_median() - f_.normal * 0.0008, -f_.normal, 0.035); return h[2] is not None and b.faces[h[2]].normal.dot(f_.normal) < -0.4 and ciel[h[2]] > max(0.35, ciel[f_.index] + 0.15)
envers = {f_ for f_ in garde if doublure(f_)}; garde -= envers; dit('doublure enlevée', len(envers))
# Second passage : sans la doublure, ce qui est sous un vêtement ne voit plus que l'envers du tissu
liste = list(garde); sommets = {}; pts_ = []; fs_ = []
for f_ in liste:
    for v in f_.verts:
        if v not in sommets: sommets[v] = len(pts_); pts_.append(v.co.copy())
    fs_.append([sommets[v] for v in f_.verts])
bvh2 = BVHTree.FromPolygons(pts_, fs_); dessous = set()
for f_ in liste:
    if ciel[f_.index] > 0.25: continue
    n_ = f_.normal; o_ = f_.calc_center_median() + n_ * 0.0008; envers_vu = 0
    for d in rayons:
        d_ = (d + n_ * 1.02).normalized(); h = bvh2.ray_cast(o_, d_); envers_vu += h[2] is not None and liste[h[2]].normal.dot(d_) > 0
    if envers_vu > len(rayons) * (0.3 if ciel[f_.index] < 0.1 else 0.55): dessous.add(f_)
garde -= dessous; dit('couches cachées enlevées', len(dessous))
total = len(b.faces); bmesh.ops.delete(b, geom=[f_ for f_ in b.faces if f_ not in garde], context='FACES')
reste = set(b.verts); petits = []
while reste:
    pile = [reste.pop()]; ile = [pile[0]]
    while pile:
        for e in pile.pop().link_edges:
            for v in e.verts:
                if v in reste: reste.discard(v); pile.append(v); ile.append(v)
    if len(ile) < 60: petits += ile
bmesh.ops.delete(b, geom=petits, context='VERTS'); bmesh.ops.holes_fill(b, edges=[e for e in b.edges if e.is_boundary], sides=24); bmesh.ops.triangulate(b, faces=[f_ for f_ in b.faces if len(f_.verts) > 3])
me = bpy.data.meshes.new(nom); b.to_mesh(me); b.free(); bas = bpy.data.objects.new(nom, me); sc.collection.objects.link(bas); seul(bas); dit('faces visibles', len(me.polygons), 'sur', total)

# 2. Allège
if BRAS:
    b = bmesh.new(); b.from_mesh(me); bmesh.ops.delete(b, geom=[v for v in b.verts if abs(v.co.x) < J['epauleG'].x * -1 + 0.05 or (abs(v.co.x) < 0.34 and v.co.z < 1.16)], context='VERTS'); b.to_mesh(me); b.free(); dit('bras seuls', len(me.polygons))
# Visage et mains gardent beaucoup plus de détails que le reste
def zones():
    c = np.array([p.center for p in me.polygons]); t = c[:, 2] > J['cou'].z + 0.03; m = np.abs(c[:, 0]) > abs(J['poignetG'].x) - 0.03; return {'tete': t, 'mains': m, 'corps': ~t & ~m}
def choisit(masque):
    ops.object.mode_set(mode='OBJECT'); me.polygons.foreach_set('select', masque); v = np.zeros(len(me.vertices), bool); e = np.zeros(len(me.edges), bool)
    lv = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', lv); le = np.zeros(len(me.loops), int); me.loops.foreach_get('edge_index', le); ls = np.repeat(masque, [p.loop_total for p in me.polygons]); v[lv[ls]] = True; e[le[ls]] = True
    me.vertices.foreach_set('select', v); me.edges.foreach_set('select', e); ops.object.mode_set(mode='EDIT')
ops.object.mode_set(mode='EDIT'); ops.mesh.select_mode(type='FACE')
for z_, cible in PRES.items():
    ops.object.mode_set(mode='OBJECT'); m_ = zones()[z_]
    if not m_.any(): continue
    choisit(m_); ops.mesh.decimate(ratio=min(1, cible / int(m_.sum())))
ops.object.mode_set(mode='OBJECT'); dit('par zone', {k: int(v.sum()) for k, v in zones().items()})
b = bmesh.new(); b.from_mesh(me); bmesh.ops.triangulate(b, faces=[f for f in b.faces if len(f.verts) > 3]); b.to_mesh(me); b.free()
if me.has_custom_normals: ops.mesh.customdata_custom_splitnormals_clear()
ops.object.shade_smooth(); dit('allégé', len(me.polygons))

# 3. Nouvelles textures, recopiées depuis le modèle fin
while bas.data.uv_layers: bas.data.uv_layers.remove(bas.data.uv_layers[0])
bas.data.uv_layers.new(name='UV')
for z_, m_ in zones().items():
    if m_.any(): choisit(m_); ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.001, area_weight=0.6)
ops.object.mode_set(mode='OBJECT'); uv = me.uv_layers[0].data; co = np.zeros(len(uv) * 2); uv.foreach_get('uv', co); co = co.reshape(-1, 2)
# Même finesse partout, puis davantage pour le visage et les mains
nl = np.array([p.loop_total for p in me.polygons]); aire = np.array([p.area for p in me.polygons]); li = np.array([p.loop_start for p in me.polygons]); t_ = co[li[:, None] + [0, 1, 2]]; auv = np.abs(np.cross(t_[:, 1] - t_[:, 0], t_[:, 2] - t_[:, 0])) / 2
for z_, m_ in zones().items():
    if m_.any(): co[np.repeat(m_, nl)] *= math.sqrt(aire[m_].sum() / max(auv[m_].sum(), 1e-12)) * {'tete': 2.0, 'mains': 1.35, 'corps': 1}[z_]
uv.foreach_set('uv', co.ravel()); choisit(np.ones(len(me.polygons), bool)); ops.uv.select_all(action='SELECT'); ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.0025); ops.object.mode_set(mode='OBJECT')
sc.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
for d in pr.devices: d.use = d.type == 'OPTIX'
sc.cycles.device = 'GPU'
mat = bpy.data.materials.new(nom); mat.use_nodes = True; nt = mat.node_tree; bas.data.materials.clear(); bas.data.materials.append(mat)
def image(n, couleur):
    im = bpy.data.images.new(f'{nom}-{n}', TEX, TEX, alpha=True, float_buffer=n in ('large', 'lieu')); im.generated_color = (0, 0, 0, 0); im.colorspace_settings.name = 'sRGB' if couleur else 'Non-Color'; x = nt.nodes.new('ShaderNodeTexImage'); x.image = im; return im, x
coul, ncoul = image('couleur', True); norm, nnorm = image('relief', False); occ, nocc = image('ombre', False); large, nlarge = image('large', False); lieu, nlieu = image('lieu', False)
for mh in haut.data.materials:   # couleur seule : on la fait briller pour la recopier telle quelle
    n = mh.node_tree; bsdf = next(x for x in n.nodes if x.type == 'BSDF_PRINCIPLED'); s = bsdf.inputs['Base Color'].links
    if s: n.links.new(s[0].from_socket, bsdf.inputs['Emission Color']); bsdf.inputs['Emission Strength'].default_value = 1
def cuit(genre, noeud, ech, avance, portee, marge=0):
    nt.nodes.active = noeud; sc.cycles.samples = ech; seul(haut, bas)
    ops.object.bake(type=genre, use_selected_to_active=True, cage_extrusion=avance, max_ray_distance=portee, margin=marge)
cuit('EMIT', ncoul, 16, 0.012, 0.03); cuit('EMIT', nlarge, 8, 0.04, 0.16); cuit('NORMAL', nnorm, 24, 0.012, 0.03, 8)
# Ombres des creux : calculées sur la peau du jeu elle-même, sans grain
haut.hide_render = True; nt.nodes.active = nocc; sc.cycles.samples = 128; sc.world = sc.world or bpy.data.worlds.new('m'); sc.world.light_settings.distance = 0.25; seul(bas); ops.object.bake(type='AO', margin=8)
# Où se trouve chaque point de la texture sur le corps
geo = nt.nodes.new('ShaderNodeNewGeometry'); em = nt.nodes.new('ShaderNodeEmission'); sortie = nt.nodes['Material Output']; nt.links.new(geo.outputs['Position'], em.inputs[0]); nt.links.new(em.outputs[0], sortie.inputs[0]); nt.nodes.active = nlieu; sc.cycles.samples = 1; ops.object.bake(type='EMIT', margin=0)
nt.links.new(nt.nodes['Principled BSDF'].outputs[0], sortie.inputs[0]); nt.nodes.remove(geo); nt.nodes.remove(em); dit('textures')
pix = lambda im: np.array(im.pixels[:], np.float32).reshape(TEX, TEX, 4)
def srgb(x): x = np.clip(x, 0, 1); return np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)
c = pix(coul); lg = pix(large); L_ = pix(lieu); peint = L_[..., 3] > 0.5; court = (c[..., 3] > 0.99) & (c[..., :3].max(-1) > 0.004); loin_ = (lg[..., 3] > 0.99) & (lg[..., :3].max(-1) > 0.0004)
c[..., :3] = np.where(court[..., None], c[..., :3], np.where(loin_[..., None], srgb(lg[..., :3]), 0)); su = court | loin_; dit('points sans couleur : courte portée', int((peint & ~court).sum()), 'puis', int((peint & ~su).sum()), 'sur', int(peint.sum()))
for _ in range(60):   # de proche en proche, y compris la marge autour des morceaux
    if su.all(): break
    som = np.zeros_like(c[..., :3]); nb = np.zeros((TEX, TEX), np.float32)
    for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)): q = np.roll(su, d, ax); som += np.roll(c[..., :3], d, ax) * q[..., None]; nb += q
    neuf = ~su & (nb > 0); c[neuf, :3] = som[neuf] / nb[neuf, None]; su |= neuf
c[..., 3] = 1; c = c.reshape(-1, 4); a = pix(occ).reshape(-1, 4)[:, :1]
rgb = np.clip(c[:, :3], 0, 1); rgb = rgb ** (0.74 if nom == 'vigie' else 0.95) if not BRAS else rgb ** 0.72   # éclaircit : un adversaire doit se lire à l'ombre
g = rgb.mean(1, keepdims=True); rgb = np.clip(g + (rgb - g) * (0.88 if nom == 'vigie' else 0.72), 0, 1)
froid = np.clip((rgb[:, 1:2] - rgb[:, :1]) * 5, 0, 1) if nom == 'vigie' else 0; rgb = np.clip(rgb * (1 + froid * np.array([[0, -0.1, 0.25]])), 0, 1)   # le soleil doré tire le bleu vers le vert : on compense
rgb = rgb * (0.5 + 0.5 * a ** 0.8)
c[:, :3] = rgb; coul.pixels[:] = c.ravel(); coul.update()
p = nt.nodes['Principled BSDF']; nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(ncoul.outputs[0], p.inputs['Base Color']); nt.links.new(nnorm.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], p.inputs['Normal']); [nt.nodes.remove(x) for x in (nocc, nlarge, nlieu)]

# 4. Squelette
ar = bpy.data.objects.new('squelette', bpy.data.armatures.new('squelette')); sc.collection.objects.link(ar); seul(ar); ops.object.mode_set(mode='EDIT'); E = ar.data.edit_bones
taille = Vector((0, J['cou'].y, 1.08)); bassin = Vector((0, (J['hancheG'].y + J['hancheD'].y) / 2, J['hancheG'].z)); av = Vector((0, 1, 0))
OS = [('bassin', bassin, taille), ('torse', taille, J['cou']), ('tete', J['cou'], Vector((0, J['tete'].y, 1.8)))]
for c in 'GD': OS += [('bras' + c, J['epaule' + c], J['coude' + c]), ('avantbras' + c, J['coude' + c], J['poignet' + c]), ('main' + c, J['poignet' + c], J['main' + c]), ('cuisse' + c, J['hanche' + c], J['genou' + c]), ('tibia' + c, J['genou' + c], J['cheville' + c]), ('pied' + c, J['cheville' + c], J['cheville' + c] + av * 0.17 - Vector((0, 0, 0.08)))]
for n, h, q in OS: e = E.new(n); e.head = h; e.tail = q
ops.object.mode_set(mode='OBJECT')

# 5. Poids : distance de chaque point à chaque os, mesurée à l'intérieur du corps rempli de petits cubes
VX = 0.014; lo, dim, peau, plein = solide(hv, tri, VX, 7); dit('volume', int(plein.sum()), 'cubes pleins dont', int((plein & ~peau).sum()), 'intérieurs')
pas = [(i, j, k) for i in (-1, 0, 1) for j in (-1, 0, 1) for k in (-1, 0, 1) if (i, j, k) > (0, 0, 0)]
def decale(g, v):
    r = np.full_like(g, np.inf); src = tuple(slice(max(0, -a), g.shape[i] - max(0, a)) for i, a in enumerate(v)); dst = tuple(slice(max(0, a), g.shape[i] - max(0, -a)) for i, a in enumerate(v)); r[dst] = g[src]; return r
def distance(h, q):
    d = np.full(dim, np.inf, np.float32); pts = np.array([np.array(h) + (np.array(q) - np.array(h)) * t for t in np.linspace(0.02, 0.98, 60)]); c = ((pts - lo) / VX).astype(int); c = c[plein[c[:, 0], c[:, 1], c[:, 2]]]
    assert len(c), 'os hors du corps'; d[c[:, 0], c[:, 1], c[:, 2]] = 0
    zone = tuple(slice(max(0, a - 30), b + 31) for a, b in zip(c.min(0), c.max(0))); x0 = d[zone]; pl = plein[zone]   # 42 cm autour suffisent
    for _ in range(40):
        x = x0
        for v in pas:
            l = math.sqrt(sum(a * a for a in v)) * VX
            x = np.minimum(x, np.minimum(decale(x0, v), decale(x0, tuple(-a for a in v))) + l)
        x[~pl] = np.inf
        if np.array_equal(x, x0): break
        x0 = x
    d[zone] = x0; return d
for n_, *_ in OS: bas.vertex_groups.new(name=n_)
bv = np.array([v.co for v in bas.data.vertices]); nn = np.array([v.normal for v in bas.data.vertices]); iv = ((bv - nn * VX * 0.8 - lo) / VX).astype(int); iv0 = ((bv - lo) / VX).astype(int)
D = []
for n_, h, q in OS:
    d = distance(h, q); D.append(np.minimum(d[iv[:, 0], iv[:, 1], iv[:, 2]], d[iv0[:, 0], iv0[:, 1], iv0[:, 2]]))
D = np.array(D).T; seuls = int((~np.isfinite(D).any(1)).sum()); droit = np.array([[(Vector(v) - (h + (q - h) * max(0, min(1, (Vector(v) - h).dot(q - h) / (q - h).length_squared)))).length for _, h, q in OS] for v in bv])
D = np.where(np.isfinite(D).any(1, keepdims=True), D, droit); D = np.maximum(D, droit)   # jamais plus près que la ligne droite
noms = [n_ for n_, *_ in OS]; D[:, noms.index('torse')] -= 0.055; D[:, noms.index('bassin')] -= 0.05   # le tronc est large : ses os comptent plus loin que ceux des membres
boite = np.sqrt(np.maximum(np.abs(bv[:, 0]) - 0.125, 0) ** 2 + np.maximum(bv[:, 2] - J['cou'].z, 0) ** 2 + np.maximum(taille.z - bv[:, 2], 0) ** 2) + 0.03; D[:, noms.index('torse')] = np.minimum(D[:, noms.index('torse')], boite)   # le dos suit le tronc, pas le bras
veste = bv[:, 2] > J['hancheG'].z + 0.03
for c_ in 'GD': D[veste, noms.index('cuisse' + c_)] += 0.08
W = 1 / (np.maximum(D, 0.012) ** 4); W[~np.isfinite(W)] = 0
idx = {n_: i for i, (n_, *_) in enumerate(OS)}
# Tête : au-dessus du col, plus la barbe devant et le nœud du bandana derrière
tete = (bv[:, 2] > J['cou'].z + (0.075 if nom == 'corsaire' else 0.06)) | ((nom == 'corsaire') & (bv[:, 2] > J['cou'].z + 0.03) & (((bv[:, 1] > 0.05) & (np.abs(bv[:, 0]) < 0.07)) | (bv[:, 1] < -0.15))); W[tete] = 0; W[tete, idx['tete']] = 1
secours = 1 / np.maximum(droit, 0.012) ** 4; vide = W.sum(1) < 1e-6 * secours.sum(1); W[vide] = secours[vide]; W /= W.sum(1, keepdims=True)
# Adoucit le long de la peau
ed = np.array([e.vertices for e in bas.data.edges])
for _ in range(8):
    S = W.copy(); cnt = np.ones(len(W)); np.add.at(S, ed[:, 0], W[ed[:, 1]]); np.add.at(S, ed[:, 1], W[ed[:, 0]]); np.add.at(cnt, ed[:, 0], 1); np.add.at(cnt, ed[:, 1], 1); W = S / cnt[:, None]; W /= np.maximum(W.sum(1, keepdims=True), 1e-9); W[tete] = 0; W[tete, idx['tete']] = 1
ordre = np.argsort(-W, 1)[:, 4:]; np.put_along_axis(W, ordre, 0, 1); W[W < 0.02] = 0; W /= W.sum(1, keepdims=True); dit('poids, points isolés :', seuls)
for i in range(len(bv)):
    for k in np.nonzero(W[i])[0]: bas.vertex_groups[int(k)].add([i], float(W[i, k]), 'REPLACE')
# Doigts : tendus sur le dessin, ils se referment ici autour de l'arme (l'enroulement part des articulations de la main)
def doigts(o):
    p = np.array([v.co for v in o.data.vertices])
    for c_, angle in (('G', 1.5), ('D', 1.75)):
        k = np.array(J['main' + c_]); u = k - np.array(J['poignet' + c_]); u[1] = 0; u /= np.linalg.norm(u); n_ = np.array([0, 0, -1.0]); n_ -= u * n_.dot(u); n_ /= np.linalg.norm(n_); d = p - k; a = d @ u; h = d @ n_
        # Pouce : il dépasse de la paume, on le couche le long de l'arme
        w = p[:, 1].copy(); cote = (np.sign(p[:, 0]) == np.sign(k[0])) & (np.abs(p[:, 0]) > 0.4) & (a > -0.16); fi = cote & (a > 0.02); wc = (w[fi].min() + w[fi].max()) / 2; bord = (w[fi].max() - w[fi].min()) / 2; po = cote & (a < 0.02) & (w - wc > bord - 0.02)
        bout = po & (w > w[po].max() - 0.012); base = po & (np.abs(w - wc - bord) < 0.008); a0, w0 = a[base].mean(), wc + bord - 0.012; ang = math.atan2(w[bout].mean() - w0, a[bout].mean() - a0); phi = max(0, min(math.radians(75), ang - math.radians(18))); dit('pouce', c_, round(math.degrees(ang)), 'degrés, replié de', round(math.degrees(phi)), 'dépasse de', round(w[po].max() - wc - bord, 3))
        q_ = np.clip((w[po] - wc - bord + 0.02) / 0.035, 0, 1); q_ = q_ * q_ * (3 - 2 * q_) * phi; da, dw = a[po] - a0, w[po] - w0; na, nw = da * np.cos(q_) + dw * np.sin(q_), dw * np.cos(q_) - da * np.sin(q_); p[po] += np.outer(na - da, u); p[po, 1] += nw - dw; a[po] = -1
        m = (a > 0) & (np.sign(p[:, 0]) == np.sign(k[0])) & (np.abs(p[:, 0]) > 0.4); L = a[m].max(); q = angle / L; t = a[m] * q
        p[m] += np.outer(np.sin(t) / q - h[m] * np.sin(t) - a[m], u) + np.outer((1 - np.cos(t)) / q + h[m] * np.cos(t) - h[m], n_)
    o.data.vertices.foreach_set('co', p.ravel()); o.data.update()
doigts(bas)
# Version légère, vue de loin : mêmes textures, même squelette
loin = bas.copy(); loin.data = bas.data.copy(); loin.name = nom + '-loin'; sc.collection.objects.link(loin); seul(loin); m = loin.modifiers.new('d', 'DECIMATE'); m.ratio = LOIN / len(loin.data.polygons); m.use_collapse_triangulate = True; ops.object.modifier_apply(modifier='d')
for o_ in (bas, loin): m = o_.modifiers.new('a', 'ARMATURE'); m.object = ar; o_.parent = ar
ar['articulations'] = {k: [v.x, v.z, -v.y] for k, v in {**J, 'taille': taille, 'bassin': bassin}.items()}
bpy.data.objects.remove(haut)
if BRAS: bpy.data.objects.remove(loin)
seul(*([ar, bas] if BRAS else [ar, bas, loin])); f = os.path.abspath(f"captures/3d/{nom}{'-bras' if BRAS else ''}-jeu.glb")
ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True, export_image_format='AUTO', export_extras=True, export_animations=False, export_tangents=True, export_yup=True, export_skins=True, export_def_bones=False)
dit('FINI', nom, len(bas.data.polygons), 'triangles de près,', '' if BRAS else len(loin.data.polygons), 'de loin,', os.path.getsize(f) // 1024, 'Ko')
