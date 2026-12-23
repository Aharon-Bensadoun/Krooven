from PIL import Image
W = Image.new('RGB', (2400, 900))
for k, n in enumerate(['v0', 'c0', 'v2', 'c3', 'v5', 'c6']): W.paste(Image.open(f'captures/arme-{n}.png').convert('RGB').resize((800, 450)), (k % 3 * 800, k // 3 * 450))
W.save('captures/arme-planche.jpg', quality=92)
