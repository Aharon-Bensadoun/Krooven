import sys; from PIL import Image
for n in sys.argv[1:]:
    W = Image.new('RGB', (2480, 900))
    for i in range(4): W.paste(Image.open(f'captures/3d/{n}-{i}.png').convert('RGB'), (i * 620, 0))
    W.save(f'captures/3d/{n}-planche.jpg', quality=91)
