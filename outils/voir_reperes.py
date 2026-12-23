import json; from PIL import Image, ImageDraw
W = Image.new('RGB', (2800, 1000))
for n, nom in enumerate(('corsaire', 'vigie')):
    J = json.load(open(f'captures/3d/{nom}-art.json'))
    for i in (0, 1):
        im = Image.open(f'captures/3d/{nom}-rep{i}.png').convert('RGB'); d = ImageDraw.Draw(im); k = 1000 / 1.9
        P = {a: (350 + (v[0] if i == 0 else v[1]) * k, 500 - (v[2] - 0.9) * k) for a, v in J.items()}
        for c in 'GD':
            for a, b in (('epaule', 'coude'), ('coude', 'poignet'), ('poignet', 'main'), ('hanche', 'genou'), ('genou', 'cheville')): d.line([P[a + c], P[b + c]], fill=(255, 230, 0) if c == 'G' else (0, 255, 255), width=3)
        d.line([P['cou'], P['tete']], fill=(255, 0, 255), width=3)
        for x, y in P.values(): d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(255, 0, 0))
        W.paste(im, ((n * 2 + i) * 700, 0))
W.save('captures/3d/reperes.jpg', quality=90)
