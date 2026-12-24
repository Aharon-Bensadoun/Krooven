import type { Level } from '../sim/level';
import type { Vec3 } from '../sim/types';

/** Ce que l'on a sous la semelle : chaque sol a son bruit de pas. */
export type Footing = 'pave' | 'dalle' | 'bois' | 'tole' | 'flaque';

/** Y a-t-il de l'eau ici ? Même calcul que l'image (Scenery.patch), pour que l'oreille et l'œil soient d'accord. */
export function puddle(noise: ArrayLike<number>, x: number, z: number): boolean {
  const at = (u: number, v: number, c: number) => { const i = (t: number) => Math.floor((t - Math.floor(t)) * 256) & 255; return noise[(i(v) * 256 + i(u)) * 4 + c] / 255; };
  return at(x * 0.031, z * 0.031, 0) * 0.72 + at(z * 0.13, x * 0.13, 1) * 0.36 > 0.572;
}

export function footing(level: Level, noise: ArrayLike<number>, p: Vec3): Footing {
  const h = level.raycast({ x: p.x, y: p.y + 0.4, z: p.z }, { x: 0, y: -1, z: 0 }, 1.2);
  if (!h) return 'pave';
  if ((h.mat === 'sol' || h.mat === 'quai') && h.normal.y > 0.9 && puddle(noise, p.x, p.z)) return 'flaque';
  switch (h.mat) {
    case 'sol': return 'pave';
    case 'bois': return 'bois';
    case 'rouge': case 'sarcelle': case 'acier': return 'tole';
    default: return 'dalle';
  }
}
