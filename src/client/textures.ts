import * as THREE from 'three';
import { Rng } from '../sim/math';
import type { Group } from '../world/build';

const S = 512;
type Px = [number, number, number, number]; // r, g, b sRGB 0..1 + hauteur (alpha)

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

/** Appareillage de pierres ou de planches : distance au joint et identifiant du bloc. */
function blocks(u: number, v: number, rows: number, cols: number, jitter: number, seed: number) {
  const y = v * rows, row = Math.floor(y), fy = y - row;
  const h = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453; return s - Math.floor(s); };
  const x = u * cols + (row % 2) * 0.5 + h(row, 9) * jitter;
  const wrap = (c: number) => ((c % cols) + cols) % cols;
  let c = Math.floor(x);
  const edge = (k: number) => k + (h(wrap(k), row) - 0.5) * jitter;
  if (x < edge(c)) c--; else if (x >= edge(c + 1)) c++;
  const x0 = edge(c), x1 = edge(c + 1);
  const dx = Math.min(x - x0, x1 - x) / cols, dy = Math.min(fy, 1 - fy) / rows;
  return { d: Math.min(dx, dy), dx, dy, id: h(wrap(c) + 3, row + 5), id2: h(wrap(c) + 11, row + 2) };
}
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

const PAINT: Partial<Record<Group, (u: number, v: number) => Px>> = (() => {
  const N = noise(5), M = noise(77);
  return {
    sol: (u, v) => {
      const w = (N(u, v, 9, 3) - 0.5) * 0.012, b = blocks(u + w, v - w, 14, 11, 0.42, 3);
      const j = ss(0.002, 0.011, b.d), g = N(u, v, 32, 3), h = j * (0.72 + 0.28 * g);
      const k = mix(0.3, 0.52 + 0.17 * b.id + 0.14 * (g - 0.5), j);
      const warm = b.id2;
      return [k * mix(1.02, 1.12, warm), k * mix(0.98, 0.99, warm), k * mix(0.96, 0.84, warm), h];
    },
    quai: (u, v) => {
      const b = blocks(u, v, 3, 2, 0.12, 8), j = ss(0.001, 0.007, b.d), g = N(u, v, 24, 4), s = M(u, v, 4, 4);
      const pit = ss(0.7, 0.82, N(u, v, 64, 2)), k = mix(0.42, 0.66 + 0.09 * b.id + 0.16 * (g - 0.5) + 0.14 * (s - 0.5) - pit * 0.12, j);
      return [k * 1.03, k * 0.97, k * 0.89, j * (0.8 + 0.2 * g)];
    },
    pierre: (u, v) => {
      const w = (N(u, v, 8, 3) - 0.5) * 0.02, b = blocks(u + w, v + w * 0.7, 7, 5, 0.5, 21), j = ss(0.002, 0.016, b.d);
      const g = N(u, v, 28, 4), k = mix(0.47, 0.6 + 0.2 * b.id + 0.24 * (g - 0.5), j) * mix(0.93, 1.05, ss(0, 0.03, b.dy));
      return [k * 1.06, k * mix(0.95, 1.0, b.id2), k * mix(0.76, 0.88, b.id2), j];
    },
    bois: (u, v) => {
      const b = blocks(v, u, 9, 1, 0.3, 4), grain = N(u * 1, v, 6, 5) * 0.5 + 0.5 * Math.abs(Math.sin((u * 60 + N(u, v, 5, 3) * 9)));
      const j = ss(0.001, 0.006, b.dy), k = mix(0.16, 0.42 + 0.16 * b.id + 0.13 * (grain - 0.5), j);
      return [k * 1.18, k * 0.92, k * 0.68, 1];
    },
    tuile: (u, v) => {
      const cols = 8, rows = 5, x = u * cols, y = v * rows, r = Math.floor(y), c = Math.floor(x);
      const a = Math.abs(((x % 1) + 1) % 1 - 0.5) * 2, dy = y - r, h = Math.sin(((c * 7 + (r % rows) * 13) % 29) * 1.7) * 0.5 + 0.5;
      const k = (0.42 + 0.5 * Math.sqrt(1 - a * a * 0.94)) * mix(0.55, 1, ss(0, 0.12, dy)) * (0.82 + 0.26 * h) * (0.86 + 0.3 * N(u, v, 16, 3));
      return [k * 0.86, k * 0.5, k * 0.35, 1];
    },
    enduit: (u, v) => {
      const big = N(u, v, 3, 5), fine = M(u, v, 48, 3), streak = N(u, v * 0.25, 14, 3);
      const patch = ss(0.63, 0.67, M(u, v, 5, 5));
      const k = 0.9 + 0.16 * (big - 0.5) + 0.07 * (fine - 0.5) - 0.12 * ss(0.55, 0.85, streak);
      return [mix(k, 0.82, patch * 0.5), mix(k * 0.995, 0.8, patch * 0.5), mix(k * 0.98, 0.78, patch * 0.5), 1];
    },
    tole: (u, v) => {
      const x = (u * 13) % 1, rib = x < 0.42 ? 1 : x < 0.5 ? mix(1, 0.6, (x - 0.42) / 0.08) : x < 0.92 ? 0.8 : mix(0.8, 1.12, (x - 0.92) / 0.08);
      const rust = ss(0.66, 0.8, N(u, v, 7, 5)), k = rib * (0.88 + 0.16 * M(u, v * 0.3, 10, 4));
      return [mix(k, 0.62, rust), mix(k, 0.4, rust), mix(k, 0.28, rust), 1];
    },
    caisse: (u, v) => {
      const frame = Math.min(u, 1 - u, v, 1 - v), f = frame < 0.115, diag = !f && Math.abs(u - v) < 0.075;
      const planks = blocks(0.2, u, 7, 1, 0, 6), g = N(u, v * 0.2, 22, 4), g2 = N(u * 0.2, v, 22, 4);
      const edge = f ? Math.min(ss(0, 0.012, frame), ss(0.115, 0.103, frame)) : diag ? ss(0.075, 0.063, Math.abs(u - v)) : ss(0.002, 0.012, planks.dy);
      const base = f || diag ? 0.62 : 0.46 + 0.08 * planks.id, k = mix(0.2, base + 0.16 * ((f && (v < 0.115 || v > 0.885) ? g2 : g) - 0.5), edge);
      const nail = f && Math.hypot((((u * 8.7) % 1) - 0.5) / 8.7, frame - 0.057) < 0.008 ? 0.45 : 1;
      return [k * 1.17 * nail, k * 0.93 * nail, k * 0.66 * nail, 1];
    },
    volet: (u, v) => {
      const f = Math.min(u, 1 - u) < 0.12 || Math.min(v, 1 - v) < 0.05 || Math.abs(v - 0.5) < 0.025, y = (v * 17) % 1;
      const k = f ? 0.98 : mix(0.38, 1.04, y);
      return [k, k, k, 1];
    },
  };
})();

export function makeTexture(g: Group, anisotropy: number): THREE.DataTexture | null {
  const paint = PAINT[g];
  if (!paint) return null;
  const size = g === 'volet' ? 128 : g === 'caisse' ? 256 : S;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const p = paint((x + 0.5) / size, (y + 0.5) / size);
    for (let k = 0; k < 4; k++) data[i++] = Math.max(0, Math.min(255, p[k] * 255));
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = anisotropy; t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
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
