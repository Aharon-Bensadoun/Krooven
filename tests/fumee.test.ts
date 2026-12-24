import { beforeAll, describe, expect, it } from 'vitest';
import { Level } from '../src/sim/level';
import { PORT_SALIN } from '../src/sim/map';
import { dist2D, lookDir, v3, yawTo } from '../src/sim/math';
import { Nav } from '../src/sim/nav';
import { DT, Sim, TICK } from '../src/sim/sim';
import { aimToss, SMOKE, SmokeField } from '../src/sim/smoke';
import { Btn, type Cmd, type SimEvent, type Vec3 } from '../src/sim/types';

let level: Level, nav: Nav;
beforeAll(async () => { level = await Level.load(PORT_SALIN); nav = await Nav.load(PORT_SALIN); }, 30_000);
const cmd = (o: Partial<Cmd> = {}): Cmd => ({ yaw: 0, pitch: 0, fwd: 0, side: 0, buttons: 0, ...o });

/** Longue ligne dégagée du quai, trouvée sur la carte elle-même. */
function lane(): [Vec3, Vec3] {
  for (let z = -26; z < 26; z += 0.5) for (let x = -40; x < 14; x += 2) {
    const a = v3(x, 1.6, z), b = v3(x + 26, 1.6, z);
    if ([-1.2, 0, 1.2].every((o) => [0.3, 1.6, 3].every((y) => level.clear({ ...a, y, z: z + o }, { ...b, y, z: z + o })))) return [a, b];
  }
  throw new Error('aucune ligne dégagée');
}
/** Laisse vivre la fumée. */
function live(f: SmokeField, from: number, sec: number, ev: SimEvent[] = []) { let t = from; for (let i = 0; i < sec * TICK; i++) { t += DT; f.step(level, t, DT, ev); } return t; }
/** Ouvre un nuage au sol, au milieu d'un segment. */
function cloudBetween(a: Vec3, b: Vec3) {
  const f = new SmokeField(); f.toss({ x: (a.x + b.x) / 2, y: 1, z: a.z }, 0, -1.4, v3()); f.grenades[0].vel = v3(0, -1, 0);
  return { f, t: live(f, 0, 3) };
}

describe('fumigène', () => {
  it('part après un court geste, une seule fois, et empêche de tirer pendant ce temps', () => {
    const s = new Sim(level, nav, { seed: 3, difficulty: 'mousse', side: 'vigie', humans: ['Moi'] }), me = s.players[0], seen: string[] = [];
    s.phase = 'live'; s.phaseEnd = s.time + 90; for (const p of s.players) if (p !== me) p.pos = v3(p.pos.x, p.pos.y, p.pos.z);
    let shots = 0;
    for (let i = 0; i < TICK * 0.6; i++) { s.step(new Map([[0, cmd({ yaw: me.yaw, buttons: Btn.Smoke | Btn.Fire })]])); for (const e of s.events) { if (e.t === 'toss') seen.push(e.t); if (e.t === 'shot' && e.id === 0) shots++; } }
    expect(seen).toEqual(['toss']); expect(shots).toBe(0); expect(me.smokes).toBe(0);
    for (let i = 0; i < TICK; i++) { s.step(new Map([[0, cmd({ yaw: me.yaw, buttons: i % 8 < 4 ? Btn.Smoke : 0 })]])); for (const e of s.events) if (e.t === 'toss') seen.push(e.t); }
    expect(seen).toHaveLength(1);
  });

  it('tombe près du point visé et s’ouvre en moins de trois secondes', () => {
    const [a] = lane();
    for (const d of [8, 13, 18]) {
      const f = new SmokeField(), to = v3(a.x + d, 0, a.z), k = aimToss(a, to), ev: SimEvent[] = [];
      f.toss(a, k.yaw, k.pitch, v3()); live(f, 0, 2.8, ev);
      expect(ev.filter((e) => e.t === 'smoke')).toHaveLength(1);
      expect(dist2D(f.clouds[0].pos, to), `à ${d} m`).toBeLessThan(3.5);
      expect(ev.some((e) => e.t === 'bounce')).toBe(true);
    }
  });

  it('gonfle sans traverser les murs', () => {
    let n = 0;
    for (const h of PORT_SALIN.holds) {
      const f = new SmokeField(); f.toss(v3(h.pos.x, h.pos.y + 1.2, h.pos.z), yawTo(h.pos, h.look), 0, v3()); live(f, 0, 3);
      for (const c of f.clouds) for (const p of c.puffs) { n++; expect(level.clear(c.pos, p)).toBe(true); }
    }
    expect(n).toBeGreaterThan(200);
  });

  it('cache ce qui est derrière, pas ce qui est devant, puis se dissipe', () => {
    const [a, b] = lane(), { f, t } = cloudBetween(a, b);
    expect(f.blocks(a, b, t)).toBe(true); expect(f.blocks(b, a, t)).toBe(true);
    expect(f.blocks(a, v3(a.x + 6, 1.6, a.z), t)).toBe(false);
    expect(f.inside(v3((a.x + b.x) / 2, 1.2, a.z), t)).toBeGreaterThan(0.95); expect(f.inside(a, t)).toBe(0);
    const end = live(f, t, SMOKE.life);
    expect(f.clouds).toHaveLength(0); expect(f.blocks(a, b, end)).toBe(false);
  });

  it('laisse voir un instant par le trou d’une balle, et seulement là', () => {
    const [a, b] = lane(), { f, t } = cloudBetween(a, b), dir = lookDir(yawTo(a, b), 0);
    f.pierce(a, dir, 60, t);
    expect(f.blocks(a, b, t + 0.05)).toBe(false); expect(f.blocks(b, a, t + 0.05)).toBe(false);
    expect(f.blocks(a, { ...b, y: 0.4, z: b.z + 1.1 }, t + 0.05)).toBe(true);
    expect(f.blocks(a, b, t + SMOKE.holeLife + 0.05)).toBe(true);
  });

  it('aveugle les bots : ils ne tirent plus sur qui se tient derrière', () => {
    const [a, b] = lane();
    const hits = (smoke: boolean) => {
      const s = new Sim(level, nav, { seed: 5, difficulty: 'legende', side: 'vigie', humans: ['Moi'], mode: 'continu' }), me = s.players[0], foe = s.players[5];
      s.phase = 'live'; s.phaseEnd = s.time + 90;
      for (const p of s.players) if (p !== me && p !== foe) { p.alive = false; p.respawnAt = Infinity; }
      if (smoke) { s.smoke.clouds = cloudBetween(a, b).f.clouds; s.smoke.clouds[0].born = s.time - 2; }
      let n = 0;
      for (let i = 0; i < TICK * 2.5; i++) {
        me.pos = v3(a.x, 0, a.z); foe.pos = v3(b.x, 0, b.z); if (i === 0) foe.yaw = yawTo(b, a); me.hp = 100;
        s.step(new Map([[0, cmd()]])); for (const e of s.events) if (e.t === 'hit' && e.id === 0) n++;
      }
      return n;
    };
    expect(hits(false)).toBeGreaterThan(0); expect(hits(true)).toBe(0);
  });

  it('sert vraiment aux bots, sans noyer la carte', () => {
    let tossed = 0, most = 0;
    for (const seed of [11, 12]) {
      const s = new Sim(level, nav, { seed, difficulty: 'capitaine', side: 'vigie', humans: [], mode: 'continu' });
      for (let i = 0; i < TICK * 60; i++) { s.step(new Map()); for (const e of s.events) if (e.t === 'toss') tossed++; most = Math.max(most, s.smoke.clouds.length); }
    }
    console.log('fumigènes lancés en 2 minutes :', tossed, '; nuages à la fois :', most);
    expect(tossed).toBeGreaterThan(3); expect(most).toBeLessThanOrEqual(5);
  });
});
