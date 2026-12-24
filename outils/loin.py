"""Version légère des objets du port, montrée de loin : mêmes places dans l'image, six fois moins de triangles. blender -b -P outils/loin.py  ->  public/objets/loin.glb"""
import bpy, bmesh, math, os
ops = bpy.ops; ops.wm.read_factory_settings(use_empty=True); ops.import_scene.gltf(filepath=os.path.abspath('public/objets/objets.glb'))
for o in [x for x in bpy.context.scene.objects if x.type == 'MESH']:
    ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; n = len(o.data.polygons)
    b = bmesh.new(); b.from_mesh(o.data); bmesh.ops.remove_doubles(b, verts=b.verts, dist=0.0008); b.to_mesh(o.data); b.free()   # recoud les bords de peinture, sinon ils s'ouvrent
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = max(0.26 if o.name in ('olivier', 'bougainvillier') else 0.16, 180 / n); m.use_collapse_triangulate = True; ops.object.modifier_apply(modifier='d')
    ops.object.shade_smooth_by_angle(angle=math.radians(70)); print('LOIN', o.name, n, '->', len(o.data.polygons))
ops.export_scene.gltf(filepath=os.path.abspath('public/objets/loin.glb'), export_format='GLB', export_materials='NONE', export_animations=False, export_yup=True)
