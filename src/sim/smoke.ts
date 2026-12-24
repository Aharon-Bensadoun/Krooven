import type { Level } from './level';
import { clamp, DEG, lookDir, v3, yawTo } from './math';
import type { SimEvent, Vec3 } from './types';

/** Le fumigène : un par vie. Durées en secondes, distances en mètres. */
export const SMOKE = {
  count: 1,
  /** Lancer : vitesse, relèvement au-dessus du regard, délai avant de lâcher, durée sans pouvoir tirer. */
  speed: 17, lift: 8 * DEG, windup: 0.26, busy: 0.72,
  gravity: 15.5, bounce: 0.36, grip: 0.55,
  /** S'ouvre une fois posé et au moins `fuse` après le lancer, ou de force à `maxFuse`. */
  fuse: 1.1, maxFuse: 2.6,
  life: 13, grow: 0.9, fade: 2.2, reach: 3.9, puffs: 24,
  /** Épaisseur de fumée qui cache un joueur, et distance où l'on se devine quand même. */
  opaque: 2, near: 1.6,
  /** Une balle perce un tunnel qui se referme. */
  hole: 0.42, holeLife: 1.1, holes: 8,
} as const;

export interface Grenade { n: number; pos: Vec3; vel: Vec3; t: number; rest: boolean }
export interface Puff { x: number; y: number; z: number; r: number }
export interface Hole { from: Vec3; dir: Vec3; t: number }
export interface Cloud { n: number; pos: Vec3; born: number; puffs: Puff[]; holes: Hole[] }

/** Déploiement du nuage (0 à 1), puis sa disparition (1 à 0). */
export function cloudState(c: Cloud, time: number) {
  const age = time - c.born, u = clamp(age / SMOKE.grow, 0, 1);
  return { open: 1 - (1 - u) ** 3, left: clamp((SMOKE.life - age) / SMOKE.fade, 0, 1) };
}

/** Une bouffée à un instant donné. */
export function puffAt(c: Cloud, i: number, s: { open: number; left: number }, out: Puff): Puff {
  const p = c.puffs[i], o = s.open;
  out.x = c.pos.x + (p.x - c.pos.x) * o; out.y = c.pos.y + (p.y - c.pos.y) * o; out.z = c.pos.z + (p.z - c.pos.z) * o;
  out.r = p.r * (0.3 + 0.7 * o) * Math.sqrt(s.left);
  return out;
}

/** Regard à prendre pour envoyer un fumigène sur un point, rebond compris. */
export function aimToss(from: Vec3, to: Vec3): { yaw: number; pitch: number } {
  const x = Math.max(0.5, Math.hypot(to.x - from.x, to.z - from.z) * 0.97 - 1.6), y = to.y - from.y, v = SMOKE.speed ** 2, g = SMOKE.gravity;
  const disc = v * v - g * (g * x * x + 2 * y * v);
  return { yaw: yawTo(from, to), pitch: (disc < 0 ? Math.PI / 4 : Math.atan((v - Math.sqrt(disc)) / (g * x))) - SMOKE.lift };
}

/** Tout ce qui fume dans la partie. */
export class SmokeField {
  grenades: Grenade[] = [];
  clouds: Cloud[] = [];
  private n = 0;
  private tmp: Puff = { x: 0, y: 0, z: 0, r: 0 };

  clear() { this.grenades = []; this.clouds = []; }

  toss(eye: Vec3, yaw: number, pitch: number, carry: Vec3) {
    const d = lookDir(yaw, Math.min(pitch + SMOKE.lift, 1.4));
    this.grenades.push({
      n: this.n++, pos: v3(eye.x, eye.y - 0.08, eye.z), t: 0, rest: false,
      vel: v3(d.x * SMOKE.speed + carry.x * 0.5, d.y * SMOKE.speed, d.z * SMOKE.speed + carry.z * 0.5),
    });
  }

  step(level: Level, time: number, dt: number, events: SimEvent[]) {
    this.grenades = this.grenades.filter((g) => {
      g.t += dt;
      if (!g.rest) this.fly(level, g, dt, events);
      if (g.pos.y < -1.55) { events.push({ t: 'splash', pos: { ...g.pos } }); return false; }
      if (g.t < SMOKE.maxFuse && !(g.rest && g.t >= SMOKE.fuse)) return true;
      this.clouds.push(this.bloom(level, g, time));
      events.push({ t: 'smoke', pos: { ...g.pos } });
      return false;
    });
    this.clouds = this.clouds.filter((c) => {
      c.holes = c.holes.filter((h) => time - h.t < SMOKE.holeLife);
      return time - c.born < SMOKE.life;
    });
  }

  private fly(level: Level, g: Grenade, dt: number, events: SimEvent[]) {
    const v = g.vel; v.y -= SMOKE.gravity * dt;
    const sp = Math.hypot(v.x, v.y, v.z), d = v3(v.x / sp, v.y / sp, v.z / sp), len = sp * dt;
    const hit = level.raycast(g.pos, d, len + 0.07), go = hit ? Math.max(0, hit.t - 0.07) : len;
    g.pos.x += d.x * go; g.pos.y += d.y * go; g.pos.z += d.z * go;
    if (!hit) return;
    const n = hit.normal, vn = v.x * n.x + v.y * n.y + v.z * n.z;
    if (vn >= 0) return;
    for (const k of ['x', 'y', 'z'] as const) v[k] = (v[k] - vn * n[k]) * SMOKE.grip - vn * n[k] * SMOKE.bounce;
    if (-vn > 1.2) events.push({ t: 'bounce', pos: { ...g.pos }, speed: -vn });
    if (n.y > 0.7 && Math.hypot(v.x, v.y, v.z) < 1.3) g.rest = true;
  }

  /** Le nuage gonfle depuis la grenade et s'arrête aux murs : des bouffées réparties en dôme, chacune au bout d'un rayon. */
  private bloom(level: Level, g: Grenade, time: number): Cloud {
    const up = level.raycast(g.pos, v3(0, 1, 0), 0.9), pos = v3(g.pos.x, g.pos.y + (up ? up.t * 0.5 : 0.75), g.pos.z), puffs: Puff[] = [];
    for (let i = 0; i < SMOKE.puffs; i++) {
      const a = i * 2.39996 + g.n * 1.7, h = -0.12 + (1.05 * (i + 0.5)) / SMOKE.puffs, flat = Math.sqrt(1 - h * h), k = [1, 0.62, 0.85, 0.4][i % 4];
      const want = v3(Math.cos(a) * flat * SMOKE.reach * k, h * SMOKE.reach * 0.62 * k, Math.sin(a) * flat * SMOKE.reach * k), len = Math.hypot(want.x, want.y, want.z);
      const hit = level.raycast(pos, v3(want.x / len, want.y / len, want.z / len), len + 0.6), s = hit ? Math.max(0, hit.t - 0.6) / len : 1;
      puffs.push({ x: pos.x + want.x * s, y: pos.y + want.y * s, z: pos.z + want.z * s, r: (1.35 + 0.4 * ((i * 7) % 5) / 4) * (hit ? 0.8 : 1) });
    }
    return { n: g.n, pos, born: time, puffs, holes: [] };
  }

  /** Traversée d'un nuage par un segment : épaisseur de fumée, entrée et sortie. */
  private through(c: Cloud, a: Vec3, d: Vec3, len: number, time: number): { thick: number; t0: number; t1: number } {
    const out = { thick: 0, t0: Infinity, t1: -Infinity }, mid = (c.pos.x - a.x) * d.x + (c.pos.y - a.y) * d.y + (c.pos.z - a.z) * d.z, m = clamp(mid, 0, len);
    if (Math.hypot(a.x + d.x * m - c.pos.x, a.y + d.y * m - c.pos.y, a.z + d.z * m - c.pos.z) > SMOKE.reach + 1.8) return out;
    const s = cloudState(c, time), p = this.tmp;
    for (let i = 0; i < c.puffs.length; i++) {
      puffAt(c, i, s, p);
      const x = p.x - a.x, y = p.y - a.y, z = p.z - a.z, b = x * d.x + y * d.y + z * d.z, q = p.r * p.r - (x * x + y * y + z * z - b * b);
      if (q <= 0) continue;
      const h = Math.sqrt(q), t0 = Math.max(0, b - h), t1 = Math.min(len, b + h);
      if (t1 <= t0) continue;
      out.thick += t1 - t0; out.t0 = Math.min(out.t0, t0); out.t1 = Math.max(out.t1, t1);
    }
    return out;
  }

  /** La fumée cache-t-elle b à qui regarde depuis a ? */
  blocks(a: Vec3, b: Vec3, time: number): boolean {
    if (!this.clouds.length) return false;
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z); if (len < SMOKE.near) return false;
    const d = v3((b.x - a.x) / len, (b.y - a.y) / len, (b.z - a.z) / len);
    for (const c of this.clouds) {
      const w = this.through(c, a, d, len, time); if (w.thick < SMOKE.opaque) continue;
      const near = (t: number, h: Hole, r: number) => {
        const x = a.x + d.x * t - h.from.x, y = a.y + d.y * t - h.from.y, z = a.z + d.z * t - h.from.z, k = x * h.dir.x + y * h.dir.y + z * h.dir.z;
        return x * x + y * y + z * z - k * k < r * r;
      };
      if (!c.holes.some((h) => { const r = SMOKE.hole * (1 - (time - h.t) / SMOKE.holeLife); return r > 0 && near(w.t0, h, r) && near(w.t1, h, r); })) return true;
    }
    return false;
  }

  /** Une balle passe : elle perce les nuages sur son chemin. */
  pierce(from: Vec3, dir: Vec3, len: number, time: number) {
    for (const c of this.clouds) {
      if (this.through(c, from, dir, len, time).thick < 0.3) continue;
      c.holes.push({ from: { ...from }, dir: { ...dir }, t: time }); if (c.holes.length > SMOKE.holes) c.holes.shift();
    }
  }

  /** À quel point ce point est noyé dans la fumée, de 0 à 1. */
  inside(p: Vec3, time: number): number {
    let k = 0;
    for (const c of this.clouds) {
      if (Math.hypot(p.x - c.pos.x, p.y - c.pos.y, p.z - c.pos.z) > SMOKE.reach + 2.6) continue;
      const s = cloudState(c, time), q = this.tmp;
      for (let i = 0; i < c.puffs.length; i++) { puffAt(c, i, s, q); if (q.r > 0.05) k = Math.max(k, clamp((q.r + 0.55 - Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)) / 0.6, 0, 1)); }
    }
    return k * k * (3 - 2 * k);
  }
}
