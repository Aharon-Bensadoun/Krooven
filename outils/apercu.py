"""Rend un GLB sous quatre angles. blender -b -P outils/apercu.py -- modele.glb sortie.png"""
import bpy, sys, math, os
from mathutils import Vector
src, dst = map(os.path.abspath, sys.argv[sys.argv.index('--') + 1:][:2])
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene; ms = [o for o in sc.objects if o.type == 'MESH']
bpy.context.view_layer.update(); pts = [o.matrix_world @ Vector(c) for o in ms for c in o.bound_box]
lo = Vector([min(p[i] for p in pts) for i in range(3)]); hi = Vector([max(p[i] for p in pts) for i in range(3)]); mid, h = (lo + hi) / 2, hi.z - lo.z
print('TAILLE', [round(v, 3) for v in hi - lo], 'triangles', sum(len(p.vertices) - 2 for o in ms for p in o.data.polygons), 'sommets', sum(len(o.data.vertices) for o in ms))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.6, 0.7, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.7
l = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); l.data.energy = 3.2; l.data.angle = 0.1; l.rotation_euler = (math.radians(50), 0, math.radians(-35)); sc.collection.objects.link(l)
c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); c.data.type = 'ORTHO'; c.data.ortho_scale = h * 1.08; sc.collection.objects.link(c); sc.camera = c
sc.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = d.type == 'OPTIX'
sc.cycles.device = 'GPU'; sc.cycles.samples = 48; sc.cycles.use_denoising = True; sc.render.resolution_x = 620; sc.render.resolution_y = 900; sc.view_settings.view_transform = 'AgX'
for i, a in enumerate((0, 45, 90, 180)):
    r = math.radians(a - 90); d = Vector((math.cos(r), math.sin(r), 0.12)); c.location = mid + d * h * 3; c.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = f'{dst[:-4]}-{i}.png'; bpy.ops.render.render(write_still=True)
