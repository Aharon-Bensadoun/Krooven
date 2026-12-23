"""Prépare le fusil : peau fermée, trois pièces (corps, chargeur, levier), version légère, textures. blender -b -P outils/fusil.py"""
import bpy, sys, os, math, time
sys.path.insert(0, os.path.abspath('outils'))
import bmesh, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from volume import solide, surface
t0 = time.time(); dit = lambda *a: print(f'[{time.time() - t0:5.1f}s]', *a, flush=True); TEX = 2048; VX = 0.0016; ops = bpy.ops
ops.wm.read_factory_settings(use_empty=True); ops.import_scene.gltf(filepath=os.path.abspath('captures/3d/arme.glb')); sc = bpy.context.scene
def seul(*o): ops.object.select_all(action='DESELECT'); [x.select_set(True) for x in o]; bpy.context.view_layer.objects.active = o[-1]
haut = [x for x in sc.objects if x.type == 'MESH'][0]; seul(haut); ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); ops.object.transform_apply(location=True, rotation=True, scale=True)
hv = np.array([v.co for v in haut.data.vertices]); haut.data.calc_loop_triangles(); tri = hv[np.array([t.vertices for t in haut.data.loop_triangles])]
lo, dim, peau, plein = solide(hv, tri, VX, 6); P, F = surface(plein, lo, VX); me = bpy.data.meshes.new('fusil'); me.from_pydata(P.tolist(), [], F.tolist()); me.update(); bas = bpy.data.objects.new('fusil', me); sc.collection.objects.link(bas); dit('peau', len(me.polygons))
def applique(o, genre, **k):
    seul(o); m = o.modifiers.new('m', genre)
    for q, v in k.items(): setattr(m, q, v)
    ops.object.modifier_apply(modifier='m')
applique(bas, 'SMOOTH', factor=0.5, iterations=2); bvh = BVHTree.FromPolygons([Vector(v) for v in hv], [p.vertices for p in haut.data.polygons])
for v, n_ in [(v, v.normal.copy()) for v in me.vertices]:
    h = bvh.ray_cast(v.co + n_ * 0.003, -n_, 0.02)[0]
    if h is not None: v.co = h
me.update(); applique(bas, 'SMOOTH', factor=0.3, iterations=1)
# Trois pièces, découpées net
def chargeur(c): return c.z < 0.052 and c.x < (0.045 if c.z > 0.03 else 0.11) and c.x > np.interp(c.z, [-0.16, -0.1, -0.05, 0, 0.05], [0.03, -0.004, -0.024, -0.0385, -0.0435])
def levier(c): return c.y > 0.0275 and -0.09 < c.x < -0.04 and 0.07 < c.z < 0.118
def detache(o, quoi, nom_):
    b = bmesh.new(); b.from_mesh(o.data); c = b.copy(); f = [quoi(x.calc_center_median()) for x in b.faces]
    for m_, garde in ((b, False), (c, True)):
        m_.faces.ensure_lookup_table(); bmesh.ops.delete(m_, geom=[m_.faces[i] for i, q in enumerate(f) if q != garde], context='FACES'); bmesh.ops.holes_fill(m_, edges=[e for e in m_.edges if e.is_boundary], sides=0)
    n = o.copy(); n.data = o.data.copy(); n.name = nom_; sc.collection.objects.link(n); b.to_mesh(o.data); c.to_mesh(n.data); dit(nom_, sum(f), 'faces'); return n
mag = detache(bas, chargeur, 'chargeur'); lev = detache(bas, levier, 'levier'); pieces = [(bas, 15000), (mag, 2600), (lev, 500)]
for o, n in pieces:
    b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.triangulate(b, faces=b.faces); b.to_mesh(o.data); b.free(); applique(o, 'DECIMATE', ratio=min(1, n / len(o.data.polygons)), use_collapse_triangulate=True)
    seul(o); ops.object.shade_smooth_by_angle(angle=math.radians(50)); o.data.uv_layers.new(name='UV')
os_ = [o for o, _ in pieces]; seul(*os_); ops.object.mode_set(mode='EDIT'); ops.mesh.select_all(action='SELECT'); ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.002, area_weight=0.6); ops.uv.select_all(action='SELECT'); ops.uv.average_islands_scale(); ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=0.0025); ops.object.mode_set(mode='OBJECT'); dit('déplié')
sc.render.engine = 'CYCLES'; pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'OPTIX'; pr.get_devices()
for d in pr.devices: d.use = d.type == 'OPTIX'
sc.cycles.device = 'GPU'; mat = bpy.data.materials.new('fusil'); mat.use_nodes = True; nt = mat.node_tree
for o in os_: o.data.materials.clear(); o.data.materials.append(mat)
def image(n, couleur): im = bpy.data.images.new('fusil-' + n, TEX, TEX); im.colorspace_settings.name = 'sRGB' if couleur else 'Non-Color'; x = nt.nodes.new('ShaderNodeTexImage'); x.image = im; return im, x
coul, ncoul = image('couleur', True); norm, nnorm = image('relief', False); occ, nocc = image('ombre', False)
for mh in haut.data.materials:
    n = mh.node_tree; bsdf = next(x for x in n.nodes if x.type == 'BSDF_PRINCIPLED'); s = bsdf.inputs['Base Color'].links
    if s: n.links.new(s[0].from_socket, bsdf.inputs['Emission Color']); bsdf.inputs['Emission Strength'].default_value = 1
for genre, noeud, ech in (('EMIT', ncoul, 16), ('NORMAL', nnorm, 24)):
    nt.nodes.active = noeud; sc.cycles.samples = ech
    for i, o in enumerate(os_): seul(haut, o); ops.object.bake(type=genre, use_selected_to_active=True, cage_extrusion=0.004, max_ray_distance=0.012, margin=8, use_clear=i == 0)
haut.hide_render = True; nt.nodes.active = nocc; sc.cycles.samples = 128; sc.world = sc.world or bpy.data.worlds.new('m'); sc.world.light_settings.distance = 0.06
for i, o in enumerate(os_): seul(o); ops.object.bake(type='AO', margin=8, use_clear=i == 0)
c = np.array(coul.pixels[:]).reshape(-1, 4); a = np.array(occ.pixels[:]).reshape(-1, 4)[:, :1]; rgb = np.clip(c[:, :3], 0, 1); g = rgb.mean(1, keepdims=True)
vert = (rgb[:, 1:2] > rgb[:, :1] * 1.15) & (rgb[:, 1:2] > rgb[:, 2:] * 1.1); rgb = np.where(vert, g * np.array([[1.5, 1.0, 0.42]]) + np.array([[0.12, 0.06, 0]]), rgb)   # le levier vert devient laiton
froid = np.clip((rgb[:, 2:] - rgb[:, :1]) * 6, 0, 1); rgb = rgb * (1 - 0.35 * froid) + g * 0.35 * froid   # acier un peu moins bleu
bois = np.clip((rgb[:, :1] - rgb[:, 2:]) * 4, 0, 1); rgb = rgb * (1 + bois * np.array([[0.05, 0.22, 0.0]]))   # bois plus miel que rouge
c[:, :3] = np.clip(rgb, 0, 1) * (0.4 + 0.6 * a); coul.pixels[:] = c.ravel(); coul.update()
p = nt.nodes['Principled BSDF']; nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(ncoul.outputs[0], p.inputs['Base Color']); nt.links.new(nnorm.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], p.inputs['Normal']); nt.nodes.remove(nocc); dit('textures')
# Repère du jeu : canon vers l'avant, origine en haut de la poignée
from mathutils import Matrix
S = 0.93; M = Matrix.Translation((0, 0, 0.038)) @ Matrix.Rotation(math.pi / 2, 4, 'Z') @ Matrix.Scale(S, 4) @ Matrix.Translation((0.1556, 0.003, -0.095))
for o in os_: o.data.transform(M)
# Versions des autres joueurs : tout en un, de près et de loin
def entier(nom_, n):
    q = []
    for o in os_: x = o.copy(); x.data = o.data.copy(); sc.collection.objects.link(x); q.append(x)
    seul(*q[::-1]); ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = nom_; applique(o, 'DECIMATE', ratio=n / len(o.data.polygons), use_collapse_triangulate=True); return o
tout = os_ + [entier('autre', 5000), entier('autre-loin', 1100)]; seul(*tout); f = os.path.abspath('captures/3d/fusil-jeu.glb')
ops.export_scene.gltf(filepath=f, export_format='GLB', use_selection=True, export_image_format='AUTO', export_animations=False, export_tangents=True, export_yup=True); dit('FINI', {o.name: len(o.data.polygons) for o in tout}, os.path.getsize(f) // 1024, 'Ko')
