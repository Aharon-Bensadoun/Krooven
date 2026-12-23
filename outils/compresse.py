"""Allège un modèle pour le web : textures en WebP, nombres sur 8 ou 16 bits. python outils/compresse.py nom[:taille du relief] ..."""
import io, json, struct, sys
import numpy as np
from PIL import Image, ImageFilter
for arg in sys.argv[1:]:
    nom, _, tr = arg.partition(':'); tr = int(tr or 1024)
    b = open(f'captures/3d/{nom}-jeu.glb', 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); brut = b[28 + n:]; vues = j['bufferViews']; img = {i['bufferView']: i for i in j['images']}; acc = j['accessors']; tailles = {}
    neuf = {}; role = {i: a for m in j['meshes'] for p in m['primitives'] for a, i in p['attributes'].items()}
    lit = lambda v: brut[v.get('byteOffset', 0):v.get('byteOffset', 0) + v['byteLength']]
    for i, a in role.items():
        c = acc[i]; k = c['bufferView']
        if c['componentType'] != 5126 or a == 'POSITION': continue
        assert sum(x.get('bufferView') == k for x in acc) == 1 and not c.get('byteOffset'); d = np.frombuffer(lit(vues[k]), np.float32).reshape(c['count'], -1); c.pop('min', None); c.pop('max', None)
        if a in ('NORMAL', 'TANGENT'):
            q = np.zeros((len(d), 4), np.int8); q[:, :d.shape[1]] = np.round(np.clip(d, -1, 1) * 127); c['componentType'] = 5120; vues[k]['byteStride'] = 4
        elif a.startswith('TEXCOORD'): assert d.min() >= -1e-4 and d.max() <= 1.0001; q = np.round(np.clip(d, 0, 1) * 65535).astype(np.uint16); c['componentType'] = 5123
        elif a.startswith('WEIGHTS'): q = np.round(d * 65535).astype(np.uint16); c['componentType'] = 5123   # 16 bits : sur 8, la peau se hérisse loin du centre de la carte
        else: continue
        c['normalized'] = True; neuf[k] = q.tobytes()
    sortie = b''
    for k, v in enumerate(vues):
        d = neuf.get(k) or lit(v)
        if k in img:
            im = Image.open(io.BytesIO(d)).convert('RGB'); f = io.BytesIO()
            if 'relief' in img[k]['name']: im.resize((tr, tr), Image.LANCZOS).save(f, 'WEBP', quality=93, method=6, use_sharp_yuv=True)
            else: im.filter(ImageFilter.UnsharpMask(1.3, 70, 1)).save(f, 'WEBP', quality=88, method=6, use_sharp_yuv=True)
            d = f.getvalue(); img[k]['mimeType'] = 'image/webp'; tailles[img[k]['name']] = len(d) // 1024
        sortie += b'\0' * (-len(sortie) % 4); v['byteOffset'] = len(sortie); v['byteLength'] = len(d); sortie += d
    for t in j['textures']:
        if 'source' in t: t['extensions'] = {'EXT_texture_webp': {'source': t.pop('source')}}
    j['extensionsUsed'] = sorted(set(j.get('extensionsUsed', [])) | {'EXT_texture_webp', 'KHR_mesh_quantization'}); j['extensionsRequired'] = ['EXT_texture_webp', 'KHR_mesh_quantization']; sortie += b'\0' * (-len(sortie) % 4); j['buffers'] = [{'byteLength': len(sortie)}]
    h = json.dumps(j, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); t = 12 + 8 + len(h) + 8 + len(sortie)
    open(f'public/perso/{nom}.glb', 'wb').write(struct.pack('<III', 0x46546C67, 2, t) + struct.pack('<II', len(h), 0x4E4F534A) + h + struct.pack('<II', len(sortie), 0x004E4942) + sortie); print(nom, t // 1024, 'Ko', tailles)
