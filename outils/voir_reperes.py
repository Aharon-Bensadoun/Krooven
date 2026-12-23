"""Dessine les articulations sur les vues de face et de côté, avec une grille tous les 10 cm."""
import json; from PIL import Image, ImageDraw
W = Image.new('RGB', (2000, 2000))
for n, nom in enumerate(('corsaire', 'vigie')):
    J = json.load(open(f'captures/3d/{nom}-art.json'))
    for i in (0, 1):
        im = Image.open(f'captures/3d/{nom}-rep{i}.png').convert('RGB'); d = ImageDraw.Draw(im); k = 500
        for g in range(-9, 10): x = 500 + g * 50; d.line([x, 0, x, 1000], fill=(120, 120, 60)); d.text((x + 2, 2), f'{g / 10:.1f}', fill=(255, 60, 60))
        for g in range(0, 19): y = 500 - (g / 10 - 0.9) * k; d.line([0, y, 1000, y], fill=(120, 120, 60)); d.text((2, y + 1), f'{g / 10:.1f}', fill=(255, 60, 60))
        P = {a: (500 + (v[0] if i == 0 else v[1]) * k, 500 - (v[2] - 0.9) * k) for a, v in J.items()}
        for c in 'GD':
            for a, b in (('epaule', 'coude'), ('coude', 'poignet'), ('poignet', 'main'), ('hanche', 'genou'), ('genou', 'cheville')): d.line([P[a + c], P[b + c]], fill=(255, 230, 0) if c == 'G' else (0, 255, 255), width=3)
        d.line([P['cou'], P['tete']], fill=(255, 0, 255), width=3)
        for x, y in P.values(): d.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(255, 0, 0))
        W.paste(im, (i * 1000, n * 1000))
W.save('captures/3d/reperes.jpg', quality=90)
