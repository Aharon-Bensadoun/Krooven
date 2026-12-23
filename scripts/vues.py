"""Assemble les vues d'un dossier (ou de deux, côte à côte). python scripts/vues.py apres [avant]"""
import sys; from PIL import Image
N = ['rue', 'quai', 'siteA', 'passage', 'halle', 'voieB', 'cour', 'mur', 'facade']; ds = sys.argv[1:]
if len(ds) == 1:
    W = Image.new('RGB', (2400, 1350))
    for i, n in enumerate(N): W.paste(Image.open(f'captures/{ds[0]}/{n}.jpg').resize((800, 450), Image.LANCZOS), (i % 3 * 800, i // 3 * 450))
else:
    W = Image.new('RGB', (1600, 450 * len(N)))
    for i, n in enumerate(N):
        for k, d in enumerate(ds): W.paste(Image.open(f'captures/{d}/{n}.jpg').resize((800, 450), Image.LANCZOS), (k * 800, i * 450))
W.save(f'captures/{ds[0]}/planche.jpg', quality=90)
