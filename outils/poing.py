"""Dessine une main gauche fermée sur une barre verte (la barre est retirée en 3D). python outils/poing.py [camp ...] graine ..."""
import os, sys; from comfy import *
POSE = ("A single isolated human forearm and hand, product render on a plain flat light grey background, nothing else. The hand firmly grips one single thick smooth cylindrical pole painted flat pure bright green, the pole is perfectly vertical on the left side of the picture and runs from top to bottom. "
        "The forearm comes diagonally from the lower right corner of the picture, wrist straight and relaxed, natural anatomy. The palm side faces the viewer. The four fingers are stacked vertically and wrapped around the pole from the left, clearly separated from each other, visible fingernails on the bare fingertips, the thumb is at the top and closed over the pole, five fingers in total. ")
QUI = {
  'corsaire': "The hand wears a dark brown leather fingerless glove with a stitched wrist strap and small brass buckle, tanned skin, the sleeve is a cognac brown leather jacket sleeve with a thick rolled cream cuff in the middle of the forearm. ",
  'vigie': "The hand wears a dark charcoal grey fingerless tactical glove with padded knuckles and a teal wrist strap, light skin, the sleeve is a navy blue uniform sleeve rolled up in the middle of the forearm. ",
}
STYLE = "Stylized AAA hero shooter 3D game asset, hand-painted textures, bold clean smooth shapes, slightly exaggerated chunky proportions, crisp colour blocks, soft even studio lighting, no shadow on the background."
os.makedirs('captures/concepts', exist_ok=True); qui = [a for a in sys.argv[1:] if a in QUI] or list(QUI); graines = [int(a) for a in sys.argv[1:] if a.isdigit()] or [1, 2, 3, 4]
jobs = [(f'poing-{q}-{n}', post(z_image(POSE + QUI[q] + STYLE, n, 1024, 1024))) for q in qui for n in graines]
for nom, p in jobs: fetch(wait(p)['o']['images'][0], f'captures/concepts/{nom}.png'); print(nom, flush=True)
from PIL import Image
W = Image.new('RGB', (480 * len(graines), 480 * len(qui)))
for i, (nom, _) in enumerate(jobs): W.paste(Image.open(f'captures/concepts/{nom}.png').convert('RGB').resize((480, 480)), (i % len(graines) * 480, i // len(graines) * 480))
W.save('captures/concepts/poings.jpg', quality=90)
