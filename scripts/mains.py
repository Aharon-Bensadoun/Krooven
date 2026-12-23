"""Planche des mains. python scripts/mains.py camp"""
import sys
from PIL import Image
c=sys.argv[1]; L=['hanche','visee','r0.12','r0.3','r0.45','r0.61','r0.79','r0.93']; W=Image.new('RGB',(2400,1575))
for k,n in enumerate(L[:2]): W.paste(Image.open(f'captures/mains-{c}-{n}.png').convert('RGB').crop((300,175,1200,675)).resize((1200,667),Image.LANCZOS),(k*1200,0))
for k,n in enumerate(L[2:]): W.paste(Image.open(f'captures/mains-{c}-{n}.png').convert('RGB').resize((800,450),Image.LANCZOS),(k%3*800,670+k//3*452))
W.save(f'captures/mains-{c}.jpg',quality=91)
