"""Réunit les objets du port dans un seul fichier : même image pour tous, tailles réelles, posés au sol. python outils/assemble.py  ->  public/objets/objets.glb"""
import io, json, os, struct
import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import distance_transform_edt
# nom : (mesure imposée en mètres, axe mesuré, place dans l'image, côté de la case, demi-tour)
TAILLE = 2048; G, P = 1024, 512
OBJETS = {'etal': ((3.5, 1.05, 1.2), G, (0, 0)), 'barque': (4.3, G, (G, 0)), 'olivier': (None, 1.75, P, (0, G)), 'bougainvillier': (None, 1.45, P, (P, G)), 'tonneau': (None, .97, P, (G, G)), 'casier': (.85, P, (G + P, G)),
          'bacs': (.8, P, (P, G + P)), 'ancre': (None, 1.5, P, (G, G + P)), 'corde': (.85, P, (G + P, G + P))}
FMT = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; NB = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def lis(f):
    b = open(f, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); brut = b[28 + n:]
    vue = lambda k: (lambda v: brut[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']])(j['bufferViews'][k])
    def acc(k):
        a = j['accessors'][k]; d = np.frombuffer(vue(a['bufferView'])[a.get('byteOffset', 0):], FMT[a['componentType']], a['count'] * NB[a['type']]); return d.reshape(a['count'], -1)
    p = [p for m in j['meshes'] for p in m['primitives']]; assert len(p) == 1, f; p = p[0]; t = j['materials'][p['material']]['pbrMetallicRoughness']['baseColorTexture']['index']; t = j['textures'][t]
    return acc(p['attributes']['POSITION']).astype(float), acc(p['attributes']['NORMAL']).astype(float), acc(p['attributes']['TEXCOORD_0']).astype(float), acc(p['indices']).ravel().astype(np.int64), Image.open(io.BytesIO(vue(j['images'][t['source']]['bufferView']))).convert('RGB')

def tourne(v, a): c, s = np.cos(a), np.sin(a); return np.stack([v[:, 0] * c + v[:, 2] * s, v[:, 1], -v[:, 0] * s + v[:, 2] * c], 1)

atlas = np.zeros((TAILLE, TAILLE, 3), np.uint8); morceaux = b''; vues, accs, meshes, noeuds = [], [], [], []
def range_(d, genre, comp, norm=False, bornes=None, pas=None):
    global morceaux
    morceaux += b'\0' * (-len(morceaux) % 4); v = {'buffer': 0, 'byteOffset': len(morceaux), 'byteLength': len(d.tobytes())}; v.update({'byteStride': pas} if pas else {}); vues.append(v); morceaux += d.tobytes()
    a = {'bufferView': len(vues) - 1, 'componentType': comp, 'count': len(d) if genre != 'SCALAR' else d.size, 'type': genre}; a.update({'normalized': True} if norm else {}); a.update(bornes or {}); accs.append(a); return len(accs) - 1
for nom, r in OBJETS.items():
    f = f'captures/3d/objet-{nom}-jeu.glb'
    if not os.path.exists(f): print('manque', nom); continue
    pos, nor, uv, idx, im = lis(f); long, *reste = r; haut = reste.pop(0) if len(reste) == 3 else None; case, (cx, cy) = reste
    # Grand axe le long de x : rectangle le plus étroit autour de l'objet vu du dessus
    if long: a = min(np.radians(np.arange(0, 180, 1)), key=lambda a: np.ptp(tourne(pos, a)[:, 0]) * np.ptp(tourne(pos, a)[:, 2])); a += np.pi / 2 if np.ptp(tourne(pos, a)[:, 0]) < np.ptp(tourne(pos, a)[:, 2]) else 0; pos, nor = tourne(pos, a), tourne(nor, a)
    lo, hi = pos.min(0), pos.max(0); pos = pos - [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]; dim = hi - lo
    e = np.array(long) / dim if isinstance(long, tuple) else np.repeat(long / dim[0] if long else haut / dim[1], 3); pos = pos * e; nor = nor / e; nor /= np.linalg.norm(nor, axis=1, keepdims=True) + 1e-9
    t = np.array(im.resize((case - 8, case - 8), Image.LANCZOS)); vide = t.sum(2) < 6; i = distance_transform_edt(vide, return_distances=False, return_indices=True); t = t[tuple(i)]
    c = np.pad(t, ((4, 4), (4, 4), (0, 0)), 'edge'); atlas[cy:cy + case, cx:cx + case] = c; uv = (np.clip(uv, 0, 1) * (case - 8) + 4 + [cx, cy]) / TAILLE
    n8 = np.zeros((len(nor), 4), np.int8); n8[:, :3] = np.round(nor * 127); p32 = pos.astype(np.float32)
    at = {'POSITION': range_(p32, 'VEC3', 5126, bornes={'min': p32.min(0).tolist(), 'max': p32.max(0).tolist()}), 'NORMAL': range_(n8, 'VEC3', 5120, True, pas=4), 'TEXCOORD_0': range_(np.round(uv * 65535).astype(np.uint16), 'VEC2', 5123, True)}
    meshes.append({'name': nom, 'primitives': [{'attributes': at, 'indices': range_(idx.astype(np.uint16) if len(pos) < 65536 else idx.astype(np.uint32), 'SCALAR', 5123 if len(pos) < 65536 else 5125), 'material': 0}]}); noeuds.append({'name': nom, 'mesh': len(meshes) - 1})
    print(f'{nom:15s} {len(idx) // 3:5d} triangles {len(pos):5d} sommets, {np.round(np.ptp(pos, axis=0), 2)} m')
o = io.BytesIO(); Image.fromarray(atlas).filter(ImageFilter.UnsharpMask(1.3, 60, 1)).save(o, 'WEBP', quality=87, method=6, use_sharp_yuv=True); morceaux += b'\0' * (-len(morceaux) % 4); vues.append({'buffer': 0, 'byteOffset': len(morceaux), 'byteLength': len(o.getvalue())}); morceaux += o.getvalue(); morceaux += b'\0' * (-len(morceaux) % 4)
j = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(noeuds)))}], 'nodes': noeuds, 'meshes': meshes, 'materials': [{'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': 0}}], 'textures': [{'extensions': {'EXT_texture_webp': {'source': 0}}}],
     'images': [{'bufferView': len(vues) - 1, 'mimeType': 'image/webp'}], 'accessors': accs, 'bufferViews': vues, 'buffers': [{'byteLength': len(morceaux)}], 'extensionsUsed': ['EXT_texture_webp', 'KHR_mesh_quantization'], 'extensionsRequired': ['EXT_texture_webp', 'KHR_mesh_quantization']}
h = json.dumps(j, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); t = 12 + 8 + len(h) + 8 + len(morceaux); os.makedirs('public/objets', exist_ok=True)
open('public/objets/objets.glb', 'wb').write(struct.pack('<III', 0x46546C67, 2, t) + struct.pack('<II', len(h), 0x4E4F534A) + h + struct.pack('<II', len(morceaux), 0x004E4942) + morceaux); print(t // 1024, 'Ko, dont image', len(o.getvalue()) // 1024)
