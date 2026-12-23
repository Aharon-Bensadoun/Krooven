"""Range les textures d'un personnage en WebP : couleur accentuée, relief sans sous-échantillonnage des teintes. python outils/compresse.py nom ..."""
import io, json, struct, sys
from PIL import Image, ImageFilter
for nom in sys.argv[1:]:
    b = open(f'captures/3d/{nom}-jeu.glb', 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); brut = b[28 + n:]; vues = j['bufferViews']; img = {i['bufferView']: i for i in j['images']}; sortie = b''; tailles = {}
    for k, v in enumerate(vues):
        o = v.get('byteOffset', 0); d = brut[o:o + v['byteLength']]
        if k in img:
            im = Image.open(io.BytesIO(d)).convert('RGB'); f = io.BytesIO(); relief = 'relief' in img[k]['name']
            if relief: im.resize((1024, 1024), Image.LANCZOS).save(f, 'WEBP', quality=93, method=6, use_sharp_yuv=True)
            else: im.filter(ImageFilter.UnsharpMask(1.3, 70, 1)).save(f, 'WEBP', quality=88, method=6, use_sharp_yuv=True)
            d = f.getvalue(); img[k]['mimeType'] = 'image/webp'; tailles[img[k]['name']] = len(d) // 1024
        sortie += b'\0' * (-len(sortie) % 4); v['byteOffset'] = len(sortie); v['byteLength'] = len(d); sortie += d
    for t in j['textures']:
        if 'source' in t: t['extensions'] = {'EXT_texture_webp': {'source': t.pop('source')}}
    j['extensionsUsed'] = sorted(set(j.get('extensionsUsed', [])) | {'EXT_texture_webp'}); sortie += b'\0' * (-len(sortie) % 4); j['buffers'] = [{'byteLength': len(sortie)}]
    h = json.dumps(j, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); t = 12 + 8 + len(h) + 8 + len(sortie)
    open(f'public/perso/{nom}.glb', 'wb').write(struct.pack('<III', 0x46546C67, 2, t) + struct.pack('<II', len(h), 0x4E4F534A) + h + struct.pack('<II', len(sortie), 0x004E4942) + sortie); print(nom, t // 1024, 'Ko', tailles)
