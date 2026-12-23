"""Dessine les objets du port, un par image, prêts pour la 3D. python outils/objets.py [objet ...] graine ..."""
import os, sys; from comfy import *
VUE = "A single isolated object, three-quarter view slightly from above, centered with wide margins, whole object visible, product render on a plain flat light grey background, nothing else. "
QUOI = {
  'tonneau': "One chubby upright wooden wine barrel, warm honey brown oak planks, three dark blue-grey iron hoops with rivets, closed flat top lid.",
  'casier': "One chunky lobster trap: a half-cylinder wooden slat cage with rounded arched top, thick cream rope netting on the front, a small orange float tied on the side.",
  'filet': "One heaped pile of folded teal green fishing net forming a low soft mound, with five round bright orange floats and a thick cream rope lying on it, solid chunky sculpted shape.",
  'olivier': "One small Mediterranean olive tree with a short twisted trunk and one dense round ball of silvery green chunky leaves, planted in a big round terracotta pot with a thick rim.",
  'bougainvillier': "One lush bougainvillea bush with dense chunky magenta pink flowers and few green leaves, planted in a square blue and white glazed ceramic planter box.",
  'etal': "One long rectangular fishmonger market counter, wide low wooden box counter painted teal with cream trim, its flat top is filled with crushed ice, rows of silver and pink fish, lemons and a few red crabs, no roof, no legs, solid down to the ground.",
  'bacs': "One stack of three rectangular plastic fish crates, bright blue, yellow and white, slightly misaligned, thick rounded rims, the top one filled with ice and silver fish.",
  'barque': "One small traditional Mediterranean wooden rowing fishing boat, rounded chubby white hull with a wide teal stripe and red bottom, two wooden bench seats inside, side view three-quarter.",
  'ancre': "One big old iron ship anchor standing upright, chunky dark blue-grey metal with a little rust, a thick cream rope wrapped around its shank, on a small square stone base.",
  'corde': "One thick coil of cream mooring rope neatly rolled as a low round drum on the ground, chunky strands, open hole in the middle.",
}
STYLE = " Stylized AAA hero shooter 3D game prop, hand-painted textures, bold clean smooth shapes, slightly exaggerated chunky proportions, crisp colour blocks, soft even studio lighting, no shadow on the background."
if __name__ == '__main__':
    os.makedirs('captures/concepts', exist_ok=True); qui = [a for a in sys.argv[1:] if a in QUOI] or list(QUOI); graines = [int(a) for a in sys.argv[1:] if a.isdigit()] or [1, 2, 3]
    jobs = [(f'objet-{q}-{n}', reprend(z_image(VUE + QUOI[q] + STYLE, n, 1024, 1024))) for q in qui for n in graines]
    for nom, p in jobs: fetch(wait(p)['o']['images'][0], f'captures/concepts/{nom}.png')
    from PIL import Image
    W = Image.new('RGB', (300 * len(qui), 300 * len(graines)))
    for i, (nom, _) in enumerate(jobs): W.paste(Image.open(f'captures/concepts/{nom}.png').convert('RGB').resize((300, 300)), (i // len(graines) * 300, i % len(graines) * 300))
    W.save('captures/concepts/objets.jpg', quality=90)
