"""Gros plans d'un modèle au repos (flancs, dos), avec couleurs puis en gris. blender -b -P outils/flanc.py -- modele.glb sortie"""
import bpy, os, sys, math
from mathutils import Vector
src, dst = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.abspath(src)); sc = bpy.context.scene
ms = sorted([o for o in sc.objects if o.type == 'MESH'], key=lambda o: -len(o.data.polygons)); [bpy.data.objects.remove(o) for o in ms[1:]]; o = ms[0]
for m in list(o.modifiers): o.modifiers.remove(m)
for a in [x for x in sc.objects if x.type == 'ARMATURE']: a.hide_render = True
o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
v = [p.co for p in o.data.vertices]; z0, z1 = min(p.z for p in v), max(p.z for p in v); k = 1.8 / (z1 - z0); cx = (min(p.x for p in v) + max(p.x for p in v)) / 2
for p in o.data.vertices: p.co = Vector(((p.co.x - cx) * k, p.co.y * k, (p.co.z - z0) * k))
sc.render.engine = 'BLENDER_WORKBENCH'; sc.render.resolution_x = sc.render.resolution_y = 600; sc.render.film_transparent = False
c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); c.data.type = 'ORTHO'; c.data.ortho_scale = 0.75; sc.collection.objects.link(c); sc.camera = c
for j, t in enumerate(('TEXTURE', 'SINGLE')):
    sc.display.shading.color_type = t; sc.display.shading.light = 'STUDIO'
    for i, a in enumerate((40, 90, 140, 220)): r = math.radians(a); d = Vector((math.cos(r), math.sin(r), -0.1)); c.location = Vector((0, 0, 1.1)) + d * 3; c.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler(); sc.render.filepath = os.path.abspath(f'{dst}-{j}{i}.png'); bpy.ops.render.render(write_still=True)
