"""Allège un objet du port et refait sa peinture, avec des creux doucement ombrés. blender -b -P outils/allege.py -- nom triangles"""
import bpy, bmesh, sys, os, math, random, time
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
nom, TRIS = sys.argv[sys.argv.index('--') + 1], int(sys.argv[sys.argv.index('--') + 2]); TEX = 1024
t0 = time.time(); dit = lambda *a: print(f'[{time.time() - t0:5.1f}s]', *a, flush=True); ops = bpy.ops
def seul(*o): ops.object.select_all(action='DESELECT'); [x.select_set(True) for x in o]; bpy.context.view_layer.objects.active = o[-1]
ops.wm.read_factory_settings(use_empty=True); ops.import_scene.gltf(filepath=os.path.abspath(f'captures/3d/objet-{nom}.glb')); sc = bpy.context.scene
haut = [x for x in sc.objects if x.type == 'MESH'][0]; seul(haut); ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); ops.object.transform_apply(location=True, rotation=True, scale=True)
d = max(haut.dimensions); haut.data.transform(Matrix.Scale(1 / d, 4))   # plus grand côté = 1
bas = haut.copy(); bas.data = haut.data.copy(); sc.collection.objects.link(bas); seul(bas); me = bas.data
# La surface calculée a plusieurs parois : on ne garde que ce qui se voit du dehors, sinon l'allègement se bloque
b = bmesh.new(); b.from_mesh(me); bmesh.ops.remove_doubles(b, verts=b.verts, dist=0.0002); b.faces.ensure_lookup_table(); plein = len(b.faces); bvh = BVHTree.FromBMesh(b)
hasard = random.Random(3); rayons = [Vector((hasard.gauss(0, 1), hasard.gauss(0, 1), hasard.gauss(0, 1))).normalized() for _ in range(48)]
def dehors(f): n = f.normal; o = f.calc_center_median() + n * 0.0006; return any(bvh.ray_cast(o, (d + n * 1.02).normalized())[0] is None for d in rayons)
vus = {f for f in b.faces if dehors(f)}
bmesh.ops.delete(b, geom=[f for f in b.faces if f not in vus], context='FACES'); bmesh.ops.delete(b, geom=[v for v in b.verts if not v.link_faces], context='VERTS'); bmesh.ops.holes_fill(b, edges=[e for e in b.edges if e.is_boundary], sides=8); bmesh.ops.triangulate(b, faces=b.faces); b.to_mesh(me); b.free(); peau = len(me.polygons)
while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
mo = bas.modifiers.new('d', 'DECIMATE'); mo.ratio = min(1, TRIS / len(me.polygons)); mo.use_collapse_triangulate = True; ops.object.modifier_apply(modifier='d')
seul(bas); ops.object.shade_smooth_by_angle(angle=math.radians(85 if nom in ('olivier', 'bougainvillier') else 50))
me.uv_layers.new(name='UV'); ops.object.mode_set(mode='EDIT'); ops.mesh.select_all(action='SELECT'); ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.002, area_weight=0.6); ops.uv.average_islands_scale(); ops.uv.pack_islands(rotate=True, scale=True, margin_method='ADD', margin=0.004); ops.object.mode_set(mode='OBJECT'); dit(nom, plein, '->', peau, '->', len(me.polygons))
sc.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
for x in pr.devices: x.use = x.type == 'OPTIX'
sc.cycles.device = 'GPU'; nh = haut.data.materials[0].node_tree; ph = nh.nodes['Principled BSDF']; nh.links.new(ph.inputs['Base Color'].links[0].from_socket, ph.inputs['Emission Color']); ph.inputs['Emission Strength'].default_value = 1
mat = bpy.data.materials.new(nom); mat.use_nodes = True; nt = mat.node_tree; me.materials.clear(); me.materials.append(mat)
def image(n, couleur):
    im = bpy.data.images.new(f'{nom}-{n}', TEX, TEX, alpha=True); im.generated_color = (0, 0, 0, 0); im.colorspace_settings.name = 'sRGB' if couleur else 'Non-Color'; x = nt.nodes.new('ShaderNodeTexImage'); x.image = im; return im, x
coul, nc = image('couleur', True); occ, no = image('ombre', False)
def cuit(genre, noeud, ech, marge): nt.nodes.active = noeud; sc.cycles.samples = ech; seul(haut, bas); ops.object.bake(type=genre, use_selected_to_active=True, cage_extrusion=0.03, max_ray_distance=0.08, margin=marge)
cuit('EMIT', nc, 16, 0); sc.world = sc.world or bpy.data.worlds.new('m'); sc.world.light_settings.distance = 0.22; cuit('AO', no, 64, 10); dit('textures')
pix = lambda im: np.array(im.pixels[:], np.float32).reshape(TEX, TEX, 4)
c = pix(coul); su = (c[..., 3] > 0.99) & (c[..., :3].max(-1) > 0.002)
for _ in range(80):
    if su.all(): break
    som = np.zeros_like(c[..., :3]); nb = np.zeros((TEX, TEX), np.float32)
    for q_, k in ((0, 1), (0, -1), (1, 1), (1, -1)): q = np.roll(su, k, q_); som += np.roll(c[..., :3], k, q_) * q[..., None]; nb += q
    neuf = ~su & (nb > 0); c[neuf, :3] = som[neuf] / nb[neuf, None]; su |= neuf
c[~su, :3] = c[su, :3].mean(0); c[..., 3] = 1; x = np.clip(c[..., :3], 0, 1)   # le modèle sort plus pâle que son dessin : on lui rend la même profondeur
di = bpy.data.images.load(os.path.abspath(f'captures/3d/objet-{nom}-detoure.png')); di.colorspace_settings.name = 'Non-Color'; dp = np.array(di.pixels[:], np.float32).reshape(-1, 4)[::7, :3]; Q = [45, 60, 75, 90]; but = np.percentile(dp[dp.sum(1) > 0.12].mean(1), Q); ech = x[su][::37]; ech = ech[ech.sum(1) > 0.25]
gam = {'tonneau': 1.3, 'bacs': 0.78}.get(nom) or min(np.arange(1, 1.5, 0.02), key=lambda k: abs(np.percentile((ech ** k).mean(1), Q) - but).sum()); x = x ** gam; g = x.mean(-1, keepdims=True); x = np.clip(g + (x - g) * (1 - (0.75 if nom == 'bacs' else 0.22) * np.clip((x.max(-1, keepdims=True) - x.min(-1, keepdims=True)) - 0.35, 0, 1) / 0.65), 0, 1); dit('profondeur', round(float(gam), 2))
c[..., :3] = x * (0.42 + 0.58 * pix(occ)[..., :1] ** 0.8); coul.pixels[:] = c.ravel(); coul.update()
nt.links.new(nc.outputs[0], nt.nodes['Principled BSDF'].inputs['Base Color']); nt.nodes.remove(no); f = os.path.abspath(f'captures/3d/objet-{nom}-jeu.glb'); seul(bas)
ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True, export_image_format='AUTO', export_animations=False, export_yup=True); dit('FINI', nom, len(me.polygons), 'triangles', os.path.getsize(f) // 1024, 'Ko')
