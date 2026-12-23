import * as THREE from 'three';
import { Rng } from '../sim/math';
import type { Group } from '../world/build';

/** Bruit de valeur raccordable, période p. */
function noise(seed: number) {
  const r = new Rng(seed), t = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) t[i] = r.next();
  const at = (x: number, y: number, p: number) => t[(((y % p + p) % p) * 61 + ((x % p + p) % p) * 17 + p * 7) & 4095];
  const n = (x: number, y: number, p: number) => {
    const xi = Math.floor(x), yi = Math.floor(y); let fx = x - xi, fy = y - yi;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi, p), b = at(xi + 1, yi, p), c = at(xi, yi + 1, p), d = at(xi + 1, yi + 1, p);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  return (u: number, v: number, p: number, oct = 4) => {
    let s = 0, a = 0.5, m = 0;
    for (let i = 0; i < oct; i++) { s += a * n(u * p, v * p, p); m += a; a *= 0.5; p *= 2; }
    return s / m;
  };
}

/** Matières peintes du décor, fabriquées par outils/matieres.py. */
const PAINTED = ['sol', 'quai', 'pierre', 'bois', 'tuile', 'enduit', 'taille', 'tole', 'caisse', 'volet'] as const satisfies readonly Group[];
export type Materials = Partial<Record<Group, THREE.Texture>>;
export async function loadMaterials(anisotropy: number): Promise<Materials> {
  const loader = new THREE.TextureLoader();
  return Object.fromEntries(await Promise.all(PAINTED.map(async (g) => {
    const t = await loader.loadAsync(`./matieres/${g}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy; t.colorSpace = THREE.SRGBColorSpace;
    return [g, t] as const;
  })));
}

/** Bruit RG raccordable pour les flaques, la mer et les nuages. */
export function makeNoise(): THREE.DataTexture {
  const a = noise(31), b = noise(99), n = 256, d = new Uint8Array(n * n * 4);
  for (let y = 0, i = 0; y < n; y++) for (let x = 0; x < n; x++) {
    d[i++] = a(x / n, y / n, 6, 5) * 255; d[i++] = b(x / n, y / n, 8, 5) * 255; d[i++] = a(x / n, y / n, 24, 3) * 255; d[i++] = 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

/** Petite texture dessinée au canevas (impacts, lueurs). */
export function spot(draw: (c: CanvasRenderingContext2D, s: number) => void, s = 64): THREE.CanvasTexture {
  const cv = document.createElement('canvas'); cv.width = cv.height = s;
  draw(cv.getContext('2d')!, s);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
