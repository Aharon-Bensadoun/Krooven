"""Place les articulations dans le volume du modèle (vue de face : x, hauteur ; la profondeur est mesurée). blender -b -P outils/articulations.py -- nom ..."""
import bpy, sys, os, json
from mathutils import Vector
H = 1.8
def charge(nom):
    bpy.ops.wm.read_factory_settings(use_empty=True); fin = f'captures/3d/{nom}-fin.glb'; bpy.ops.import_scene.gltf(filepath=os.path.abspath(fin if os.path.exists(fin) else f'captures/3d/{nom}.glb'))
    ms = [o for o in bpy.context.scene.objects if o.type == 'MESH']; o = ms[0]
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    v = [p.co for p in o.data.vertices]; z0, z1 = min(p.z for p in v), max(p.z for p in v); k = H / (z1 - z0)
    torse = [p for p in v if z0 + (z1 - z0) * 0.55 < p.z < z0 + (z1 - z0) * 0.75 and abs(p.x) < 0.1]
    cx = sum(p.x for p in v) / len(v); cy = (min(p.y for p in torse) + max(p.y for p in torse)) / 2
    for p in o.data.vertices: p.co = Vector(((p.co.x - cx) * k, (p.co.y - cy) * k, (p.co.z - z0) * k))
    return o
def articulations(o, nom):
    """Avant = -Y dans Blender. Côté D = main droite du personnage = -x vu de face caméra (x négatif)."""
    R = json.load(open('outils/reperes.json'))[nom]; J = {}
    for k, (x, z, *prof) in R.items():   # une troisième valeur impose la profondeur
        for c, s in ((('G', 1), ('D', -1)) if x else (('', 0),)):
            r = 0.045 if x else 0.07
            near = [p.co for p in o.data.vertices if abs(p.co.x - s * x) < r and abs(p.co.z - z) < 0.03]
            ys = sorted(p.y for p in near); n = len(ys)
            y = (ys[int(n * 0.03)] + ys[int(n * 0.97)]) / 2 if n else 0
            J[k + c] = Vector((s * x, prof[0] if prof else y, z))
    return J
if __name__ == '__main__':
    for nom in sys.argv[sys.argv.index('--') + 1:]:
        o = charge(nom); J = articulations(o, nom); sc = bpy.context.scene
        sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.color_type = 'TEXTURE'; sc.display.shading.light = 'STUDIO'; sc.render.resolution_x = 1000; sc.render.resolution_y = 1000
        c = bpy.data.objects.new('c', bpy.data.cameras.new('c')); c.data.type = 'ORTHO'; c.data.ortho_scale = 2.0; sc.collection.objects.link(c); sc.camera = c
        for i, (pos, rot) in enumerate((((0, -5, 0.9), (1.5708, 0, 0)), ((5, 0, 0.9), (1.5708, 0, 1.5708)))):
            c.location = pos; c.rotation_euler = rot; sc.render.filepath = os.path.abspath(f'captures/3d/{nom}-rep{i}.png'); bpy.ops.render.render(write_still=True)
        json.dump({k: list(v) for k, v in J.items()}, open(f'captures/3d/{nom}-art.json', 'w')); print('ART', nom, {k: [round(a, 3) for a in v] for k, v in J.items()})
