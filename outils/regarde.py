"""Photo d'un objet allégé, devant et derrière. blender -b -P outils/regarde.py -- nom sortie.png"""
import bpy, sys, os, math
nom, out = sys.argv[sys.argv.index('--') + 1:][:2]; ops = bpy.ops; ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
ops.import_scene.gltf(filepath=os.path.abspath(f'captures/3d/objet-{nom}-jeu.glb')); o = [x for x in sc.objects if x.type == 'MESH'][0]; p = o.data.materials[0].node_tree.nodes['Principled BSDF']; p.inputs['Roughness'].default_value = 1
o.parent = None; o.rotation_mode = 'XYZ'; o.rotation_euler = (math.pi / 2, 0, 0) if False else o.rotation_euler; q = o.copy(); sc.collection.objects.link(q); q.location.x = 1.15; q.rotation_euler.z += math.pi
c = bpy.data.cameras.new('c'); k = bpy.data.objects.new('c', c); sc.collection.objects.link(k); k.location = (0.57, -3.2, 1.5); k.rotation_euler = (math.radians(65), 0, 0); c.lens = 48; sc.camera = k
l = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); l.data.energy = 3; l.rotation_euler = (0.7, 0.4, 0.3); sc.collection.objects.link(l); w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.6, .65, .75, 1)
sc.render.engine = 'BLENDER_EEVEE'; sc.view_settings.view_transform = 'Standard'; sc.render.resolution_x, sc.render.resolution_y = 900, 450; sc.render.filepath = os.path.abspath(out); ops.render.render(write_still=True)
