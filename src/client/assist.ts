import { clamp, lookDir, wrapAngle, yawTo } from '../sim/math';
import type { Player } from '../sim/player';
import type { Sim } from '../sim/sim';
import { recoilAt } from '../sim/weapon';

export const ASSIST = {
  /** Portée, et marge angulaire autour du corps où l'aide agit. */
  reach: 45, cone: 0.075,
  /** Rappel vers la cible (par seconde), vitesse maximale (rad/s), et frein du doigt sur la cible. */
  pull: 5, max: 0.8, brake: 0.5,
  /** Tir automatique : portée, délai avant le premier tir, prolongation après. */
  autoReach: 38, delay: 0.09, linger: 0.14,
};

export interface Aid {
  /** Le viseur est sur un ennemi visible. */
  over: boolean;
  /** Proximité du viseur et de l'ennemi, de 0 à 1. */
  near: number;
  yaw: number; pitch: number;
}

/** Aide à la visée au doigt : écart entre le viseur, recul compris, et le corps visible le plus proche. */
export function aid(sim: Sim, me: Player, yaw: number, pitch: number): Aid {
  const out: Aid = { over: false, near: 0, yaw: 0, pitch: 0 }; if (!me.alive) return out;
  const eye = me.eye(), r = recoilAt(me.recoil), y = yaw + r.yaw, p = pitch + r.pitch, dir = lookDir(y, p);
  for (const e of sim.players) {
    if (e.team === me.team || !e.alive) continue;
    const d = Math.hypot(e.pos.x - eye.x, e.pos.z - eye.z); if (d > ASSIST.reach || d < 0.5) continue;
    const dy = wrapAngle(yawTo(eye, e.pos) - y), size = Math.atan(0.2 / d), cone = size + ASSIST.cone;
    if (Math.abs(dy) > cone) continue;
    // En hauteur, on ne corrige que si le viseur sort du corps : viser la tête reste un choix du joueur
    const now = eye.y + Math.tan(p) * d, to = clamp(now, e.eyeY - 0.75, e.eyeY + 0.03), dp = Math.atan2(to - eye.y, d) - p;
    const off = Math.hypot(Math.max(0, Math.abs(dy) - size), dp); if (off > ASSIST.cone) continue;
    const near = 1 - off / ASSIST.cone, hit = e.hitTest(eye, dir);
    if (near < out.near || !sim.sees(eye, { x: e.pos.x, y: to, z: e.pos.z })) continue;
    out.near = near; out.yaw = Math.abs(dy) < size * 0.5 ? 0 : dy; out.pitch = dp; out.over = hit !== null && hit.t < ASSIST.autoReach;
  }
  return out;
}

/** Un pas d'aide : corrige doucement la visée. Renvoie le déplacement à appliquer. */
export function nudge(a: Aid, dt: number): [number, number] {
  const k = (1 - Math.exp(-dt * ASSIST.pull)) * a.near, m = ASSIST.max * dt;
  return [clamp(a.yaw * k, -m, m), clamp(a.pitch * k, -m, m)];
}
