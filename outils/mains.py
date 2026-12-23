"""Vue cotée des mains, de dessus et de face, pour régler le pouce et les doigts. blender -b -P outils/mains.py -- modele.glb sortie"""
import bpy, os, sys
sys.path.insert(0, os.path.abspath('outils')); from mathutils import Vector
src, dst = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.abspath(src)); o = [x for x in bpy.context.scene.objects if x.type == 'MESH'][0]; o.select_set(True); bpy.context.view_layer.objects.active = o
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); v = [p.co for p in o.data.vertices]; z0, z1 = min(p.z for p in v), max(p.z for p in v); k = 1.8 / (z1 - z0); cx = sum(p.x for p in v) / len(v)
for p in o.data.vertices: p.co = Vector(((p.co.x - cx) * k, p.co.y * k, (p.co.z - z0) * k))
xm = max(p.co.x for p in o.data.vertices); q = [p.co for p in o.data.vertices if p.co.x > xm - 0.24]; c0 = Vector([(min(a[i] for a in q) + max(a[i] for a in q)) / 2 for i in range(3)]); print('CENTRE', [round(a, 3) for a in c0], 'x max', round(xm, 3))
sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.color_type = 'TEXTURE'; sc.render.resolution_x = sc.render.resolution_y = 700; c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); c.data.type = 'ORTHO'; c.data.ortho_scale = 0.28; sc.collection.objects.link(c); sc.camera = c
for i, (d, r) in enumerate((((0, 0, 3), (0, 0, 0)), ((0, -3, 0), (1.5708, 0, 0)))): c.location = c0 + Vector(d); c.rotation_euler = r; sc.render.filepath = os.path.abspath(f'{dst}-{i}.png'); bpy.ops.render.render(write_still=True)
