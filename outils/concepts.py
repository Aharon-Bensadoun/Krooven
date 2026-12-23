"""Dessine les personnages en image, dans deux styles, avant de passer en 3D."""
import sys; from comfy import *
POSE = 'Full body front view of a single adult character standing in a relaxed A-pose, arms straight and held slightly away from the body, empty open hands, feet apart, entire figure visible from head to boots, centered, plain light grey studio background, soft even lighting, no weapon, no text.'
WHO = {
  'corsaire': 'A modern Mediterranean corsair raider: weathered athletic man, short dark beard, burnt-orange bandana tied on the head, rust-coloured waxed canvas jacket with rolled sleeves over a dark striped sailor shirt, brown leather chest rig with ammunition pouches, saffron sash at the waist, dark cargo trousers, worn leather boots, fingerless gloves.',
  'vigie': 'A harbour defence officer: athletic woman, navy blue tactical helmet with a teal stripe and ear protection, clear ballistic glasses, navy blue fitted combat jacket, slate grey plate carrier with ammunition pouches and a teal shoulder patch, teal neck scarf, dark grey combat trousers with knee pads, black boots, black gloves.',
}
STYLE = {
  'stylise': 'Stylized AAA hero shooter character design, hand-painted textures, bold clean shapes, slightly exaggerated proportions, strong readable silhouette, crisp colour blocks, 3D game render.',
  'realiste': 'Photorealistic AAA tactical shooter character, realistic human proportions, detailed fabric, leather and metal materials, natural skin, high-end 3D game render.',
}
seeds = [int(a) for a in sys.argv[1:]] or [7]
jobs = [(f'{w}-{s}-{n}', post(z_image(f'{POSE} {WHO[w]} {STYLE[s]}', n))) for s in STYLE for w in WHO for n in seeds]
for name, pid in jobs:
    out = wait(pid); fetch(out['o']['images'][0], f'captures/concepts/{name}.png'); print(name, 'ok', flush=True)
