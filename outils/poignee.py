"""Prépare une main fermée, dessinée autour d'une barre verte, pour la vue du joueur : retire la barre, met la main à l'échelle et dans son repère.
blender -b -P outils/poignee.py -- corsaire [largeur de la main en mètres]
Repère de sortie (dans le jeu) : origine au centre de la prise, +Y le long de la barre côté pouce, +X vers l'avant-bras."""
import bpy, sys, os, math, random, time
import numpy as np, bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
A = sys.argv[sys.argv.index('--') + 1:]; nom = A[0]; LARGE = float(A[1]) if len(A) > 1 else 0.098; ECART = 0.008; TRIS = 9000; TEX = 1024
t0 = time.time(); dit = lambda *a: print(f'[{time.time() - t0:5.1f}s]', *a, flush=True); ops = bpy.ops
ops.wm.read_factory_settings(use_empty=True); ops.import_scene.gltf(filepath=os.path.abspath(f'captures/3d/poing-{nom}.glb')); sc = bpy.context.scene
o = [x for x in sc.objects if x.type == 'MESH'][0]; bpy.context.view_layer.objects.active = o; ops.object.select_all(action='DESELECT'); o.select_set(True)
ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); ops.object.transform_apply(location=True, rotation=True, scale=True); me = o.data

# 1. Couleur de chaque face, lue dans la texture : la barre est la seule chose verte
nt = me.materials[0].node_tree; p = nt.nodes['Principled BSDF']; img = p.inputs['Base Color'].links[0].from_node.image
W, H = img.size; px = np.empty(W * H * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(H, W, 4)[:, :, :3]
nl = len(me.loops); uv = np.empty(nl * 2, np.float32); me.uv_layers[0].uv.foreach_get('vector', uv); uv = uv.reshape(-1, 2)
deb = np.array([f.loop_start for f in me.polygons]); fv = np.array([list(f.vertices) for f in me.polygons]); v = np.array([x.co for x in me.vertices])
def couleur(q): return px[np.clip((q[:, 1] * H).astype(int), 0, H - 1), np.clip((q[:, 0] * W).astype(int), 0, W - 1)]
c = np.mean([couleur(uv[deb + i] * 0.8 + (uv[deb] + uv[deb + 1] + uv[deb + 2]) / 3 * 0.2) for i in range(3)], 0)
vert = (c[:, 1] > 0.12) & (c[:, 1] > 1.45 * c[:, 0]) & (c[:, 1] > 1.45 * c[:, 2]); dit(len(fv), 'faces dont', int(vert.sum()), 'de barre')
assert vert.sum() > 200, 'barre introuvable'

# 2. Axe et rayon de la barre
centre = v[fv].mean(1); aire = np.linalg.norm(np.cross(v[fv[:, 1]] - v[fv[:, 0]], v[fv[:, 2]] - v[fv[:, 0]]), axis=1) / 2
g = centre[vert]; w = aire[vert]; m = np.average(g, 0, w); axe = np.linalg.svd((g - m) * np.sqrt(w)[:, None], full_matrices=False)[2][0]
if axe[2] < 0: axe = -axe   # le pouce est en haut du dessin
for _ in range(6):   # la main cache une partie de la barre : on recentre sur un vrai cercle
    e1 = np.cross(axe, [0, 1, 0]); e1 /= np.linalg.norm(e1); e2 = np.cross(axe, e1); d = g - m; q = np.stack([d @ e1, d @ e2], 1)
    s = np.linalg.lstsq(np.c_[q * 2, np.ones(len(q))] * np.sqrt(w)[:, None], (q ** 2).sum(1) * np.sqrt(w), rcond=None)[0]; m = m + e1 * s[0] + e2 * s[1]
d = g - m; ray = float(np.average(np.linalg.norm(d - np.outer(d @ axe, axe), axis=1), weights=w))

# 3. La main : tout ce qui n'est pas la barre, sans les miettes vertes du bord
bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); ote = set(np.nonzero(vert)[0].tolist())
bords = {}
for f in bm.faces:
    for x in f.verts: bords.setdefault(tuple(round(a, 5) for a in x.co), []).append(f.index)
voisin = lambda i: {j for x in bm.faces[i].verts for j in bords[tuple(round(a, 5) for a in x.co)]}
verdatre = (c[:, 1] > 1.12 * c[:, 0]) & (c[:, 1] > 1.12 * c[:, 2])
for _ in range(3): ote |= {j for i in list(ote) for j in voisin(i) if verdatre[j]}
reste = set(range(len(fv))) - ote; iles = []
while reste:
    pile = [reste.pop()]; ile = set(pile)
    while pile:
        for j in voisin(pile.pop()):
            if j in reste: reste.discard(j); ile.add(j); pile.append(j)
    iles.append(ile)
iles.sort(key=len, reverse=True); garde = set().union(*[i for i in iles if len(i) > 0.02 * len(iles[0])]); dit('morceaux', [len(i) for i in iles[:6]], 'gardés', len(garde))
k = np.array(sorted(garde)); dm = centre[k] - m; le = dm @ axe; rad = dm - np.outer(le, axe); rr = np.linalg.norm(rad, axis=1)

# 4. Repère : milieu des doigts, direction de l'avant-bras, taille
prise = rr < ray * 1.9; haut, bas = np.percentile(le[prise], [96, 4]); loin = rr > ray * 4; av = np.average(dm[loin], 0, aire[k][loin]); ax = av - axe * (av @ axe); ax /= np.linalg.norm(ax)
milieu = m + axe * (haut + bas) / 2; ech = LARGE / (haut - bas); dit('barre : rayon', round(ray * ech, 4), 'm, main', LARGE, 'm, avant-bras', [round(float(t) * ech, 3) for t in (av @ ax, av @ axe)], 'longueur', round(float(rr.max()) * ech, 3))
R = np.stack([ax, np.cross(axe, ax), axe]); T = Matrix.Diagonal((ech, ech, ech, 1)) @ Matrix(R.tolist()).to_4x4() @ Matrix.Translation(Vector((-milieu).tolist()))
bm.transform(T); marque = bm.faces.layers.int.new('jette')
for f in bm.faces: f[marque] = int(f.index not in garde)

# Peau seule : l'IA double l'intérieur du gant et de la manche. On regarde ce qui se voit, la barre encore en place
b = bm.copy(); jette = b.faces.layers.int['jette']; bmesh.ops.remove_doubles(b, verts=b.verts, dist=2e-5); b.normal_update(); b.faces.ensure_lookup_table(); b.faces.index_update(); bvh = BVHTree.FromBMesh(b)
hasard = random.Random(3); rayons = [Vector((hasard.gauss(0, 1), hasard.gauss(0, 1), hasard.gauss(0, 1))).normalized() for _ in range(32)]
def ouverture(f_): n_ = f_.normal; o_ = f_.calc_center_median() + n_ * 0.0005; return sum(bvh.ray_cast(o_, (d + n_ * 1.02).normalized())[0] is None for d in rayons) / len(rayons)
ciel = [ouverture(f_) for f_ in b.faces]; vus = {f_ for f_, q in zip(b.faces, ciel) if q > 0}
for _ in range(2): vus |= {g for f_ in vus for v_ in f_.verts for g in v_.link_faces}
def doublure(f_):   # envers d'un tissu : peu de ciel, et juste derrière une face bien visible qui regarde de l'autre côté
    if ciel[f_.index] > 0.4: return False
    h = bvh.ray_cast(f_.calc_center_median() - f_.normal * 0.0005, -f_.normal, 0.02); return h[2] is not None and b.faces[h[2]].normal.dot(f_.normal) < -0.4 and ciel[h[2]] > max(0.35, ciel[f_.index] + 0.12)
envers = {f_ for f_ in vus if doublure(f_)}; vus = {f_ for f_ in vus - envers if not f_[jette]}; dit('peau', len(vus), 'sur', len(b.faces), 'doublure', len(envers))
bmesh.ops.delete(b, geom=[f_ for f_ in b.faces if f_ not in vus], context='FACES'); reste = set(b.verts); petits = []
while reste:
    pile = [reste.pop()]; ile = [pile[0]]
    while pile:
        for e in pile.pop().link_edges:
            for v_ in e.verts:
                if v_ in reste: reste.discard(v_); pile.append(v_); ile.append(v_)
    if len(ile) < 120: petits += ile
bmesh.ops.delete(b, geom=petits, context='VERTS'); bmesh.ops.holes_fill(b, edges=[e for e in b.edges if e.is_boundary], sides=16); bmesh.ops.triangulate(b, faces=[f_ for f_ in b.faces if len(f_.verts) > 3])
bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[marque]], context='FACES')

# 5. Manche allongée au-delà du poignet, pour toujours sortir de l'écran
u = np.array([av @ ax, 0, av @ axe]); u /= np.linalg.norm(u)
le_long = lambda x: x.co.x * u[0] + x.co.z * u[2]
fin = max(le_long(x) for x in b.verts); coupe = fin * 0.83; debut = coupe - 0.045; dit('avant-bras', round(fin, 3), 'coupé à', round(coupe, 3))
for m_ in (bm, b): bmesh.ops.bisect_plane(m_, geom=[*m_.verts, *m_.edges, *m_.faces], plane_co=Vector((u * coupe).tolist()), plane_no=Vector(u.tolist()), clear_outer=True)   # le bout coupé par le bord du dessin est gris : on l'enlève
for x in [*bm.verts, *b.verts]:
    t = le_long(x)
    if t > debut: x.co += Vector((u * (t - debut) * (0.36 - coupe) / (coupe - debut)).tolist())
    # Doigts écartés de quelques millimètres : le garde-main est plus gros que la barre du dessin
    r = (x.co.x ** 2 + x.co.y ** 2) ** 0.5; q = min(1, max(0, (0.11 - r) / 0.06)); q = q * q * (3 - 2 * q) * ECART
    if r > 1e-4: x.co.x *= (r + q) / r; x.co.y *= (r + q) / r
bm.to_mesh(me); bm.free(); me.update()

# 6. Version légère, avec ses propres textures recopiées depuis la fine
haut = o; me = bpy.data.meshes.new('main'); b.to_mesh(me); b.free(); bas = bpy.data.objects.new('main', me); sc.collection.objects.link(bas)
def seul(*x): ops.object.select_all(action='DESELECT'); [y.select_set(True) for y in x]; bpy.context.view_layer.objects.active = x[-1]
seul(bas); mo = bas.modifiers.new('d', 'DECIMATE'); mo.ratio = min(1, TRIS / len(me.polygons)); mo.use_collapse_triangulate = True; ops.object.modifier_apply(modifier='d'); ops.object.shade_smooth()
while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
me.uv_layers.new(name='UV'); ops.object.mode_set(mode='EDIT'); ops.mesh.select_all(action='SELECT'); ops.uv.smart_project(angle_limit=math.radians(70), island_margin=0.001, area_weight=0.6); ops.uv.average_islands_scale(); ops.uv.pack_islands(rotate=True, scale=True, margin_method='ADD', margin=0.003); ops.object.mode_set(mode='OBJECT'); dit('allégée', len(me.polygons))
sc.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
for d in pr.devices: d.use = d.type == 'OPTIX'
sc.cycles.device = 'GPU'; nh = nt; ph = p; nh.links.new(ph.inputs['Base Color'].links[0].from_socket, ph.inputs['Emission Color']); ph.inputs['Emission Strength'].default_value = 1
mat = bpy.data.materials.new(nom); mat.use_nodes = True; nt = mat.node_tree; me.materials.clear(); me.materials.append(mat)
def image(n, couleur):
    im = bpy.data.images.new(f'{nom}-{n}', TEX, TEX, alpha=True); im.generated_color = (0, 0, 0, 0); im.colorspace_settings.name = 'sRGB' if couleur else 'Non-Color'; x = nt.nodes.new('ShaderNodeTexImage'); x.image = im; return im, x
coul, ncoul = image('couleur', True); norm, nnorm = image('relief', False); occ, nocc = image('ombre', False)
def cuit(genre, noeud, ech, marge): nt.nodes.active = noeud; sc.cycles.samples = ech; seul(haut, bas); ops.object.bake(type=genre, use_selected_to_active=True, cage_extrusion=0.003, max_ray_distance=0.008, margin=marge)
cuit('EMIT', ncoul, 16, 0); cuit('NORMAL', nnorm, 24, 8)
haut.hide_render = True; nt.nodes.active = nocc; sc.cycles.samples = 96; sc.world = sc.world or bpy.data.worlds.new('m'); sc.world.light_settings.distance = 0.06; seul(bas); ops.object.bake(type='AO', margin=8); dit('textures')
pix = lambda im: np.array(im.pixels[:], np.float32).reshape(TEX, TEX, 4)
c = pix(coul); su = (c[..., 3] > 0.99) & (c[..., :3].max(-1) > 0.002) & ~((c[..., 1] > 1.3 * c[..., 0]) & (c[..., 1] > 1.3 * c[..., 2]) & (c[..., 1] > 0.1))   # sans reste de barre
for _ in range(60):
    if su.all(): break
    som = np.zeros_like(c[..., :3]); nb = np.zeros((TEX, TEX), np.float32)
    for q_, d in ((0, 1), (0, -1), (1, 1), (1, -1)): q = np.roll(su, d, q_); som += np.roll(c[..., :3], d, q_) * q[..., None]; nb += q
    neuf = ~su & (nb > 0); c[neuf, :3] = som[neuf] / nb[neuf, None]; su |= neuf
c[..., 3] = 1; x = np.clip(c[..., :3], 0, 1); x = np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)   # la couleur est rendue en lumière brute : on la ramène en couleur d'écran
g = x.mean(-1, keepdims=True); x = np.clip(g + (x - g) * (0.88 if nom == 'vigie' else 1), 0, 1) ** (1 if nom == 'vigie' else np.array([1.4, 1.22, 1.3]));   # cuir et gants du corsaire : plus profonds
c[..., :3] = x * (0.45 + 0.55 * pix(occ)[..., :1] ** 0.9); coul.pixels[:] = c.ravel(); coul.update()
p = nt.nodes['Principled BSDF']; nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(ncoul.outputs[0], p.inputs['Base Color']); nt.links.new(nnorm.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], p.inputs['Normal']); nt.nodes.remove(nocc)
haut.name = 'fine'; bas.name = 'main'; f = os.path.abspath(f'captures/3d/{nom}-main-jeu.glb'); seul(bas)
ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True, export_image_format='AUTO', export_animations=False, export_tangents=True, export_yup=True)
dit('FINI', nom, len(me.polygons), 'triangles', os.path.getsize(f) // 1024, 'Ko')
