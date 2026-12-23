"""Planche contact : python scripts/contact.py sortie.jpg colonnes largeur image1 image2 …"""
import sys
from PIL import Image
out, col, w = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); fs = sys.argv[4:]; h = w * 9 // 16
im = Image.new('RGB', (col * w, -(-len(fs) // col) * h))
for i, f in enumerate(fs): im.paste(Image.open(f).convert('RGB').resize((w, h), Image.LANCZOS), (i % col * w, i // col * h))
im.save(out, quality=88)
