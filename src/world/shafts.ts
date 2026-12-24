import type { Level } from '../sim/level';
import { SUN } from './sky';

/** Faisceau de soleil qui passe entre deux ombres : pied au sol, largeur, longueur en remontant vers le soleil. */
export interface Shaft { x: number; y: number; z: number; w: number; l: number }

const flat = Math.hypot(SUN.x, SUN.z);
/** Horizontale en travers des rayons, et horizontale qui remonte vers le soleil. */
export const ACROSS = { x: -SUN.z / flat, z: SUN.x / flat }, TOWARD = { x: SUN.x / flat, z: SUN.z / flat };

/**
 * Cherche les bandes de sol éclairées et bordées d'ombre des deux côtés : c'est là qu'un rayon se voit dans l'air.
 * Le faisceau s'arrête là où ses bords sortent de l'ombre, puisqu'il se fond alors dans le plein jour.
 */
export function findShafts(level: Level, slice = 1.6, step = 0.2): Shaft[] {
  const B = level.map.bounds, out: Shaft[] = [], reach = 60;
  const ground = (x: number, z: number) => { const h = level.raycast({ x, y: 3.9, z }, { x: 0, y: -1, z: 0 }, 6); return h && h.t > 0.01 ? 3.9 - h.t : null; };
  const lit = (x: number, y: number, z: number) => !level.raycast({ x, y, z }, SUN, 80);
  const inside = (x: number, z: number) => x > B.x0 && x < B.x1 && z > B.z0 && z < B.z1;
  for (let a = -reach; a < reach; a += slice) {
    let from: number | null = null, shade = false;
    for (let u = -reach; u <= reach; u += step) {
      const x = TOWARD.x * a + ACROSS.x * u, z = TOWARD.z * a + ACROSS.z * u, y = inside(x, z) ? ground(x, z) : null;
      const now = y !== null && y < 1.2 && lit(x, y + 0.06, z);
      if (now && from === null && shade) from = u;
      if (!now && from !== null) {
        const w = u - from, c = (u + from) / 2 - step / 2; from = null;
        const fx = TOWARD.x * a + ACROSS.x * c, fz = TOWARD.z * a + ACROSS.z * c, fy = ground(fx, fz);
        if (y !== null && w >= 0.4 && w <= 4.6 && fy !== null && fy < 1.2) {
          let l = 0; const side = w / 2 + 0.55;
          for (let s = 0.3; s < 11; s += 0.3) {
            const dark = [-side, side].filter((k) => !lit(fx + SUN.x * s + ACROSS.x * k, fy + SUN.y * s + 0.06, fz + SUN.z * s + ACROSS.z * k)).length;
            if (dark < 2) break; l = s;
          }
          if (l > 2.2) out.push({ x: +fx.toFixed(2), y: +fy.toFixed(2), z: +fz.toFixed(2), w: +w.toFixed(2), l: +l.toFixed(1) });
        }
      }
      shade = y !== null && !now;
    }
  }
  return out;
}
