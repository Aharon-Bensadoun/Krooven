from PIL import Image
for s in ['corsaires','vigie']:
    a,v,c=[Image.open(f'captures/perso-{s}-{n}.png').convert('RGB') for n in ('angles','visage','action')]
    W=Image.new('RGB',(1800,1500)); W.paste(a.resize((1200,600)),(0,0)); W.paste(v.resize((600,600)),(1200,0)); W.paste(c,(0,600)); W.save(f'captures/personnages-{s}.jpg',quality=91)
