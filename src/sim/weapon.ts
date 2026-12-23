import { clamp, DEG, lerp } from './math';

/** Le KR-7, fusil d'assaut de Krooven. */
export const KR7 = {
  name: 'KR-7',
  interval: 60 / 630,
  mag: 30,
  reserve: 90,
  reloadTime: 2.3,
  damage: 34,
  range: 120,
  mult: { tete: 4, torse: 1, ventre: 1.25, jambes: 0.75 },
  /** Perte de dégâts par tranche de 10 m. */
  falloff: 0.97,
  /** Visée au clic droit : durée pour épauler, vitesse de marche et grossissement. */
  aimTime: 0.2, aimSpeed: 0.55, zoom: 1.6,
} as const;

/** Recul cumulé (degrés) à chaque balle : il monte, puis part à gauche, puis à droite. Toujours le même, donc maîtrisable. */
const UP = [0, 0.4, 1.0, 1.75, 2.55, 3.35, 4.1, 4.75, 5.25, 5.6, 5.8, 5.9, 6.0, 6.05, 6.1, 6.1, 6.15, 6.2, 6.2, 6.15, 6.2, 6.25, 6.2, 6.2, 6.25, 6.2, 6.2, 6.25, 6.2, 6.2];
const SIDE = [0, 0.05, -0.08, -0.12, 0.1, 0.3, 0.3, -0.1, -0.75, -1.4, -2.0, -2.4, -2.3, -1.7, -0.8, 0.3, 1.3, 2.1, 2.5, 2.4, 1.9, 1.2, 0.4, -0.4, -1.0, -1.3, -1.2, -0.7, 0, 0.5];

export function recoilAt(index: number): { pitch: number; yaw: number } {
  const i = clamp(index, 0, UP.length - 1);
  const a = Math.floor(i), b = Math.min(a + 1, UP.length - 1), t = i - a;
  return { pitch: lerp(UP[a], UP[b], t) * DEG, yaw: lerp(SIDE[a], SIDE[b], t) * DEG };
}

/** Demi-angle du cône de dispersion, en radians. */
export function spreadAngle(o: { speed: number; grounded: boolean; crouch: number; recoil: number; aim?: number }): number {
  const aim = o.aim ?? 0; // en visée, l'arme est calée contre l'épaule
  let s = (0.16 + Math.min(o.recoil, 12) * 0.022) * (1 - 0.6 * aim);
  s += clamp((o.speed - 1.4) / 4, 0, 1) * 2.9 * (1 - 0.45 * aim);
  if (!o.grounded) s += 5;
  else s *= 1 - 0.32 * o.crouch;
  return s * DEG;
}
