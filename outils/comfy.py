"""Petit client pour ComfyUI (http://127.0.0.1:8188). Les images passent par le dossier temporaire de ComfyUI, rien n'est ajouté à ses sorties."""
import json, sys, time, urllib.parse, urllib.request
API = 'http://127.0.0.1:8188'

def post(prompt):
    r = urllib.request.Request(API + '/prompt', json.dumps({'prompt': prompt}).encode(), {'Content-Type': 'application/json'})
    try: return json.load(urllib.request.urlopen(r))['prompt_id']
    except urllib.error.HTTPError as e: sys.exit(e.read().decode()[:3000])

def reprend(prompt):
    """Comme post, mais retrouve un travail identique déjà fait ou en attente au lieu de le relancer."""
    lit = lambda u: json.load(urllib.request.urlopen(API + u)); q = lit('/queue'); faits = lit('/history?max_items=200')
    for pid, p in [(i, h['prompt'][2]) for i, h in faits.items() if h['status'].get('status_str') == 'success'] + [(e[1], e[2]) for e in q['queue_running'] + q['queue_pending']]:
        if {k: v['inputs'] for k, v in p.items()} == {k: v['inputs'] for k, v in prompt.items()}: return pid
    return post(prompt)

def wait(pid, limit=600):
    t = time.time()
    while time.time() - t < limit:
        h = json.load(urllib.request.urlopen(f'{API}/history/{pid}'))
        if pid in h:
            s = h[pid]['status']
            if s.get('status_str') == 'error': sys.exit(json.dumps(s['messages'][-1])[:3000])
            return h[pid]['outputs']
        time.sleep(0.5)
    sys.exit('trop long')

def fetch(f, dest):
    q = urllib.parse.urlencode({'filename': f['filename'], 'subfolder': f.get('subfolder', ''), 'type': f['type']})
    open(dest, 'wb').write(urllib.request.urlopen(f'{API}/view?{q}').read())

def z_image(text, seed, w=832, h=1216):
    return {
        'u': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'z_image_turbo_bf16.safetensors', 'weight_dtype': 'default'}},
        'c': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'qwen_3_4b.safetensors', 'type': 'lumina2', 'device': 'default'}},
        'v': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'ae.safetensors'}},
        'p': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['c', 0], 'text': text}},
        'n': {'class_type': 'ConditioningZeroOut', 'inputs': {'conditioning': ['p', 0]}},
        'l': {'class_type': 'EmptySD3LatentImage', 'inputs': {'width': w, 'height': h, 'batch_size': 1}},
        'm': {'class_type': 'ModelSamplingAuraFlow', 'inputs': {'model': ['u', 0], 'shift': 3}},
        'k': {'class_type': 'KSampler', 'inputs': {'model': ['m', 0], 'positive': ['p', 0], 'negative': ['n', 0], 'latent_image': ['l', 0], 'seed': seed, 'steps': 8, 'cfg': 1, 'sampler_name': 'res_multistep', 'scheduler': 'simple', 'denoise': 1}},
        'd': {'class_type': 'VAEDecode', 'inputs': {'samples': ['k', 0], 'vae': ['v', 0]}},
        'o': {'class_type': 'PreviewImage', 'inputs': {'images': ['d', 0]}},
    }
