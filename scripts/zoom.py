from PIL import Image
W = Image.new('RGB', (2400, 1400)); L = ['visage', 'mains', 'flancD', 'flancG', 'dos', 'sol']
for j, s in enumerate(['corsaires', 'vigie']):
    for i, n in enumerate(L): W.paste(Image.open(f'captures/zoom-{s}-{n}.png').convert('RGB').crop((100, 0, 700, 700)).resize((400, 466)), (i * 400, j * 466))
W.crop((0, 0, 2400, 932)).save('captures/zoom.jpg', quality=93)
