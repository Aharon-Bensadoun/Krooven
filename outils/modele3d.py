"""Transforme un dessin en modèle 3D texturé (TRELLIS.2). Usage : python outils/modele3d.py image.png sortie.glb [graine] [triangles] [texture] [finesse : 1536 pour un personnage, 512 pour un objet simple]"""
import hashlib, sys, time, uuid; from comfy import *
src, dest = sys.argv[1:3]; seed = int(sys.argv[3]) if len(sys.argv) > 3 else 42; tris = int(sys.argv[4]) if len(sys.argv) > 4 else 60000; tex = int(sys.argv[5]) if len(sys.argv) > 5 else 2048; fin = int(sys.argv[6]) if len(sys.argv) > 6 else 1536

# L'image va dans le dossier temporaire de ComfyUI, pas dans les fichiers de l'utilisateur
b, name = uuid.uuid4().hex, 'krooven-' + hashlib.sha1(open(src, 'rb').read()).hexdigest()[:12] + '.png'   # même dessin, même nom : la forme déjà calculée est réutilisée
body = b''.join([f'--{b}\r\nContent-Disposition: form-data; name="type"\r\n\r\ntemp\r\n--{b}\r\nContent-Disposition: form-data; name="image"; filename="{name}"\r\nContent-Type: image/png\r\n\r\n'.encode(), open(src, 'rb').read(), f'\r\n--{b}--\r\n'.encode()])
urllib.request.urlopen(urllib.request.Request(API + '/upload/image', body, {'Content-Type': f'multipart/form-data; boundary={b}'})).read()

g = {}
def n(key, kind, **inp): g[key] = {'class_type': kind, 'inputs': inp}
n('img', 'LoadImage', image=f'{name} [temp]')
n('bgm', 'LoadBackgroundRemovalModel', bg_removal_name='birefnet.safetensors'); n('mask', 'RemoveBackground', bg_removal_model=['bgm', 0], image=['img', 0])
n('crop', 'ImageCropToMask', images=['img', 0], masks=['mask', 0], width=1024, height=1024, pad_factor=1.1, grow_mask=0, background='#000000')
n('dino', 'CLIPVisionLoader', clip_name='dino_v3_vit_l.safetensors'); n('cond', 'Trellis2Conditioning', clip_vision_model=['dino', 0], image=['crop', 0])
n('net', 'UNETLoader', unet_name='trellis_2_bf16.safetensors', weight_dtype='default')
n('vs', 'VAELoader', vae_name='trellis_2_shape_vae_bf16.safetensors'); n('vt', 'VAELoader', vae_name='trellis_2_texture_vae_bf16.safetensors')
# 1. Volume grossier
n('c1', 'CFGOverride', model=['net', 0], cfg=1, start_percent=0.667, end_percent=1); n('r1', 'RescaleCFG', model=['c1', 0], multiplier=0.7); n('m1', 'ModelSamplingSD3', model=['r1', 0], shift=5)
n('l1', 'EmptyTrellis2LatentStructure', batch_size=1)
S = lambda model, pos, neg, lat, steps, cfg, sched, s: dict(model=model, positive=pos, negative=neg, latent_image=lat, seed=s, steps=steps, cfg=cfg, sampler_name='euler', scheduler=sched, denoise=1)
n('k1', 'KSampler', **S(['m1', 0], ['cond', 0], ['cond', 1], ['l1', 0], 12, 7.5, 'normal', seed)); n('vox', 'VaeDecodeStructureTrellis2', samples=['k1', 0], vae=['vs', 0], resolution='32')
# 2. Forme, puis forme fine
n('c2', 'CFGOverride', model=['net', 0], cfg=1, start_percent=0.769, end_percent=1); n('m2', 'RescaleCFG', model=['c2', 0], multiplier=0.5)
n('s2', 'Trellis2ShapeStage', positive=['cond', 0], negative=['cond', 1], voxel=['vox', 0]); n('k2', 'KSampler', **S(['m2', 0], ['s2', 0], ['s2', 1], ['s2', 2], 20, 7.5, 'normal', seed + 1))
F, C = ('k3', 's3') if fin > 512 else ('k2', 's2')   # objet simple : la première forme suffit
if fin > 512: n('s3', 'Trellis2UpsampleStage', positive=['s2', 0], negative=['s2', 1], shape_latent=['k2', 0], vae=['vs', 0], target_resolution=fin); n('k3', 'KSampler', **S(['m2', 0], ['s3', 0], ['s3', 1], ['s3', 2], 12, 7.5, 'simple', seed + 2))
n('mesh', 'VaeDecodeShapeTrellis', samples=[F, 0], vae=['vs', 0])
# 3. Couleurs
n('s4', 'Trellis2TextureStage', positive=[C, 0], negative=[C, 1], shape_latent=[F, 0]); n('k4', 'KSampler', **S(['net', 0], ['s4', 0], ['s4', 1], ['s4', 2], 12, 1, 'normal', seed + 3))
n('col', 'VaeDecodeTextureTrellis', samples=['k4', 0], vae=['vt', 0], shape_subdivides=['mesh', 1])
# 4. Maillage léger et textures
n('re', 'RemeshMesh', mesh=['mesh', 0], resolution=768 if fin > 512 else 320, sign_mode='udf', **{'sign_mode.qef': False, 'sign_mode.drop_inverted_components': False, 'sign_mode.drop_enclosed_components': False}, band=1, project_back=0, fix_poles=False, smooth_iters=0, drop_small_components=0.01, precluster_max_verts=20000000)
n('dec', 'DecimateMesh', mesh=['re', 0], target_face_count=tris, placement_mode='midpoint'); n('sm', 'MeshSmoothNormals', mesh=['dec', 0], crease_angle=180)
n('uv', 'UnwrapMesh', mesh=['sm', 0], segmenter='pec', resolution=tex, padding=4, weld_distance=0.0002)
n('bake', 'BakeTextureFromVoxel', mesh=['uv', 0], voxel_colors=['col', 0], texture_size=tex, **({'reference_mesh': ['mesh', 0]} if fin > 512 else {}))
if fin > 512: n('nor', 'BakeNormalMapFromMesh', low_poly=['uv', 0], high_poly=['re', 0], resolution=tex, cage_distance=0.05, ignore_backfaces=True)
n('app', 'ApplyTextureToMesh', mesh=['uv', 0], base_color=['bake', 0], metallic=['bake', 1], roughness=['bake', 2], **({'normal_map': ['nor', 0]} if fin > 512 else {}))
n('glb', 'MeshToFile3D', mesh=['app', 0]); n('prev', 'PreviewImage', images=['crop', 0]); n('prev3', 'PreviewImage', images=['bake', 0])
n('save', 'Preview3DAdvanced', model_3d=['glb', 0], viewport_state='', width=1024, height=1024)
t = time.time(); out = wait(reprend(g), 1500); print({k: v for k, v in out.items() if k != 'prev'}); print(f'{time.time() - t:.0f} s')
fetch(out['prev']['images'][0], dest.replace('.glb', '-detoure.png'))
r = out['save']['result'][0].removesuffix(' [temp]'); fetch({'filename': r, 'type': 'temp'}, dest)
