import bpy, os, sys
sys.path.insert(0, os.path.abspath('outils'))
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=os.path.abspath('captures/3d/arme.glb'))
o = [x for x in bpy.context.scene.objects if x.type == 'MESH'][0]; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
v = [p.co for p in o.data.vertices]; print('BORNES', [(round(min(p[i] for p in v), 3), round(max(p[i] for p in v), 3)) for i in range(3)])
sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.color_type = 'TEXTURE'; sc.display.shading.light = 'FLAT'; sc.render.resolution_x = 2000; sc.render.resolution_y = 800
c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); c.data.type = 'ORTHO'; c.data.ortho_scale = 1.0; sc.collection.objects.link(c); sc.camera = c
for i, (p, r) in enumerate((((0, -5, 0), (1.5708, 0, 0)), ((0, 5, 0), (1.5708, 0, 3.14159)), ((0, 0, 5), (0, 0, 0)))): c.location = p; c.rotation_euler = r; sc.render.filepath = os.path.abspath(f'captures/3d/arme-v{i}.png'); bpy.ops.render.render(write_still=True)
