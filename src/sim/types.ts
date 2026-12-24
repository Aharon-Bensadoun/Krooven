export interface Vec3 { x: number; y: number; z: number }

/** Les Corsaires attaquent, la Vigie défend. */
export type Side = 'corsaires' | 'vigie';
export type TeamId = 0 | 1;
/** Continu : on réapparaît sans attendre. Manches : une seule vie par manche. */
export type GameMode = 'continu' | 'manches';

export const Btn = { Jump: 1, Crouch: 2, Walk: 4, Fire: 8, Reload: 16, Aim: 32, Smoke: 64 } as const;

/** Intention d'un joueur pour un pas de simulation. Humains et bots passent par la même porte. */
export interface Cmd {
  yaw: number;
  pitch: number;
  /** -1 (recule) à 1 (avance) */
  fwd: number;
  /** -1 (gauche) à 1 (droite) */
  side: number;
  buttons: number;
}

export type HitPart = 'tete' | 'torse' | 'ventre' | 'jambes';

export type SimEvent =
  | { t: 'shot'; id: number; from: Vec3; to: Vec3; hitWorld: boolean; normal: Vec3; mat: string; hitPlayer: boolean }
  | { t: 'hit'; id: number; by: number; part: HitPart; dmg: number; pos: Vec3; dir: Vec3; from: Vec3 }
  | { t: 'kill'; id: number; by: number; head: boolean; dir: Vec3 }
  | { t: 'spawn'; id: number }
  | { t: 'step'; id: number; pos: Vec3 }
  | { t: 'jump'; id: number; pos: Vec3 }
  | { t: 'land'; id: number; pos: Vec3; speed: number }
  | { t: 'reload'; id: number }
  | { t: 'empty'; id: number }
  | { t: 'toss'; id: number; pos: Vec3 }
  | { t: 'bounce'; pos: Vec3; speed: number }
  | { t: 'splash'; pos: Vec3 }
  | { t: 'smoke'; pos: Vec3 }
  | { t: 'round-start'; round: number }
  | { t: 'round-live' }
  | { t: 'round-end'; winner: TeamId; reason: 'elimination' | 'temps' }
  | { t: 'swap' }
  | { t: 'match-end'; winner: TeamId | null };
