"""Dessine le fusil KR-7 (sans chargeur : il reste une pièce à part, pour l'animation). PYTHONPATH=outils python outils/arme.py graines..."""
from comfy import *
T = ('Stylized video game weapon concept art, hand-painted 3D render look, exact side profile view of a single compact assault rifle pointing to the left, isolated on a plain light grey background. '
     'Dark blued steel receiver with clean bevelled edges, smooth polished honey-brown walnut wood handguard with cooling slots and a brass ring, honey-brown walnut wood pistol grip, solid honey-brown walnut wood stock with black rubber butt pad, '
     'short barrel with muzzle brake, front sight post and rear sight, top rail. Curved dark steel magazine with a brass base plate, clear gap between magazine and grip, no sling, no scope, no green. Smooth clean shapes, crisp details, soft studio lighting, whole weapon visible, no hands, no text.')
for g in sys.argv[1:]:
    o = wait(post(z_image(T, int(g), 1344, 768))); im = next(v['images'][0] for v in o.values() if 'images' in v); fetch(im, f'captures/concepts/arme-{g}.png'); print('arme', g)
