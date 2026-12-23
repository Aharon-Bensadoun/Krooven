import type { Level } from '../sim/level';
import { ALBEDO, buildWorld, worldHash, type Group } from './build';
import { skyColor, SUN, SUN_COLOR } from './sky';

/** Échelle d'encodage : valeur = (octet / 255)² × SCALE. */
export const SCALE = 4;
export const GRID_STEP = 1;
const enc = (v: number) => Math.max(0, Math.min(255, Math.round(Math.sqrt(v / SCALE) * 255)));

/**
 * Lumière indirecte de chaque sommet : ciel visible + un rebond du soleil.
 * Avec parts > 1, seuls les points du lot « part » sont calculés, les autres restent à zéro.
 * Format : [empreinte u32][nb sommets u32][RGB par sommet, groupes triés][grille RGB à hauteur d'homme]
 */
export function bakeLight(level: Level, rays: number, part = 0, parts = 1): Uint8Array {
  const world = buildWorld(level.map);
  const names = Object.keys(world).sort() as Group[];
  const total = names.reduce((n, g) => n + world[g]!.pos.length / 3, 0);
  const B = level.map.bounds;
  const gw = Math.round((B.x1 - B.x0) / GRID_STEP), gh = Math.round((B.z1 - B.z0) / GRID_STEP);
  const out = new Uint8Array(8 + total * 3 + gw * gh * 3);
  new DataView(out.buffer).setUint32(0, worldHash(world), true);
  new DataView(out.buffer).setUint32(4, total, true);

  /** Lumière qui arrive de la direction d. */
  const o = { x: 0, y: 0, z: 0 }, d = { x: 0, y: 0, z: 0 };
  const incoming = (acc: number[]) => {
    const hit = level.raycast(o, d, 90);
    if (!hit) { const s = skyColor(d.x, d.y, d.z); acc[0] += s[0]; acc[1] += s[1]; acc[2] += s[2]; return; }
    const a = ALBEDO[hit.mat], n = hit.normal;
    const ndl = n.x * SUN.x + n.y * SUN.y + n.z * SUN.z;
    let sun = 0;
    if (ndl > 0 && hit.t > 0.001) {
      const q = { x: o.x + d.x * hit.t + n.x * 0.03, y: o.y + d.y * hit.t + n.y * 0.03, z: o.z + d.z * hit.t + n.z * 0.03 };
      if (!level.raycast(q, SUN, 80)) sun = ndl;
    }
    // 0.2 : estimation grossière de l'ambiance vue par la surface touchée (second rebond)
    if (hit.t < 0.001) return;
    for (let k = 0; k < 3; k++) acc[k] += a[k] * (SUN_COLOR[k] * sun + 0.2);
  };

  // Les petites pièces (fers, volets, fleurs) se contentent de moins de rayons, et les sommets voisins partagent leur calcul
  const small = new Set<Group>(['peint', 'fin', 'volet', 'verre', 'taille']), seen = new Map<string, number>();
  let w = 8;
  for (const g of names) {
    seen.clear();
    const G = world[g]!, fine = small.has(g) ? 7 : 40, push = g === 'tole' ? 0.13 : 0.05; // la tôle est en retrait dans son volume de collision
    for (let i = 0; i < G.pos.length; i += 3) {
      if ((((w - 8) / 3) >> 6) % parts !== part) { w += 3; continue; }
      const nx = G.nor[i], ny = G.nor[i + 1], nz = G.nor[i + 2];
      const key = [G.pos[i], G.pos[i + 1], G.pos[i + 2]].map((v) => Math.round(v * fine)).join() + [nx, ny, nz].map((v) => Math.round(v * 6)).join();
      const known = seen.get(key);
      if (known) { out.copyWithin(w, known, known + 3); w += 3; continue; }
      seen.set(key, w);
      o.x = G.pos[i] + nx * push; o.y = G.pos[i + 1] + ny * push; o.z = G.pos[i + 2] + nz * push;
      const s = nz >= 0 ? 1 : -1, a = -1 / (s + nz), b = nx * ny * a;
      const tx = 1 + s * nx * nx * a, ty = s * b, tz = -s * nx, bx = b, by = s + ny * ny * a, bz = -ny;
      const acc = [0, 0, 0], rot = ((i * 0.618034) % 1) * Math.PI * 2;
      const far = Math.abs(o.x) > 57 || Math.abs(o.z) > 42; // phare et digue : pas besoin de finesse
      const N = far ? 16 : small.has(g) ? Math.ceil(rays * 0.5) : rays;
      for (let k = 0; k < N; k++) {
        const u = (k + 0.5) / N, ph = k * 2.399963 + rot, r = Math.sqrt(u), c = Math.sqrt(1 - u);
        const lx = Math.cos(ph) * r, ly = Math.sin(ph) * r;
        d.x = tx * lx + bx * ly + nx * c; d.y = ty * lx + by * ly + ny * c; d.z = tz * lx + bz * ly + nz * c;
        incoming(acc);
      }
      out[w++] = enc(acc[0] / N); out[w++] = enc(acc[1] / N); out[w++] = enc(acc[2] / N);
    }
  }
  // Grille pour éclairer ce qui bouge : personnages, arme en main
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) {
    if ((((w - 8) / 3) >> 6) % parts !== part) { w += 3; continue; }
    o.x = B.x0 + (i + 0.5) * GRID_STEP; o.y = 1.2; o.z = B.z0 + (j + 0.5) * GRID_STEP;
    const acc = [0, 0, 0], N = 96;
    for (let k = 0; k < N; k++) {
      const y = 1 - (2 * (k + 0.5)) / N, r = Math.sqrt(1 - y * y), ph = k * 2.399963;
      d.x = Math.cos(ph) * r; d.y = y; d.z = Math.sin(ph) * r;
      incoming(acc);
    }
    out[w++] = enc(acc[0] / N); out[w++] = enc(acc[1] / N); out[w++] = enc(acc[2] / N);
  }
  return out;
}
