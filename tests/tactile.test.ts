import { beforeAll, describe, expect, it, vi } from 'vitest';
import { aid, ASSIST, nudge } from '../src/client/assist';
import { Quality } from '../src/client/quality';
import { Level } from '../src/sim/level';
import { PORT_SALIN } from '../src/sim/map';
import { v3, yawTo } from '../src/sim/math';
import { Nav } from '../src/sim/nav';
import { DT, Sim } from '../src/sim/sim';
import type { Vec3 } from '../src/sim/types';

let level: Level, nav: Nav;
beforeAll(async () => { level = await Level.load(PORT_SALIN); nav = await Nav.load(PORT_SALIN); }, 30_000);

/** Un joueur et un seul ennemi, face à face à 14 m sur le quai. */
function duel() {
  const s = new Sim(level, nav, { seed: 1, difficulty: 'mousse', side: 'vigie', humans: ['Moi'], mode: 'continu' }), me = s.players[0], foe = s.players[5];
  s.phase = 'live'; for (const p of s.players) if (p !== me && p !== foe) p.alive = false;
  let at: [Vec3, Vec3] | null = null;
  for (let z = -26; z < 26 && !at; z += 0.5) for (let x = -40; x < 26 && !at; x += 2) if ([0.3, 1.6].every((y) => [-1, 0, 1].every((o) => level.clear(v3(x, y, z + o), v3(x + 14, y, z + o))))) at = [v3(x, 0, z), v3(x + 14, 0, z)];
  me.pos = at![0]; foe.pos = at![1]; return { s, me, foe, yaw: yawTo(me.pos, foe.pos) };
}

describe('visée au doigt', () => {
  it('reconnaît un ennemi sous le viseur, pas un allié, ni un ennemi derrière un mur', () => {
    const { s, me, foe, yaw } = duel(); expect(aid(s, me, yaw, -0.03).over).toBe(true); expect(aid(s, me, yaw + 0.5, 0).near).toBe(0);
    const mate = s.players[1]; mate.alive = true; mate.pos = foe.pos; foe.alive = false; expect(aid(s, me, yaw, -0.03)).toMatchObject({ over: false, near: 0 }); mate.alive = false; foe.alive = true;
    const hidden: Vec3[] = [];
    for (let x = me.pos.x - 30; x < me.pos.x + 30; x += 3) for (let z = me.pos.z - 30; z < me.pos.z + 30; z += 3) { const p = v3(x, 0, z); if (level.fits(p, false) && [0.2, 0.9, 1.3, 1.8].every((y) => !level.clear(me.eye(), v3(x, y, z)))) hidden.push(p); }
    expect(hidden.length).toBeGreaterThan(20);
    for (const p of hidden) { foe.pos = { ...p }; expect(aid(s, me, yawTo(me.pos, p), -0.03)).toMatchObject({ over: false, near: 0 }); }
  });
  it('ne voit pas à travers la fumée', () => {
    const { s, me, foe, yaw } = duel(), m = v3((me.pos.x + foe.pos.x) / 2, 0.5, me.pos.z);
    s.smoke.toss(m, 0, -1.4, v3()); for (let i = 0; i < 200; i++) s.smoke.step(level, s.time + i * DT, DT, []); s.time += 200 * DT;
    expect(s.smoke.clouds).toHaveLength(1); expect(aid(s, me, yaw, -0.03)).toMatchObject({ over: false, near: 0 });
  });
  it('ramène doucement le viseur, sans jamais l’arracher au joueur', () => {
    const { s, me, yaw } = duel(); let y = yaw + 0.06, most = 0;
    for (let i = 0; i < 64; i++) { const [d] = nudge(aid(s, me, y, -0.03), DT); most = Math.max(most, Math.abs(d)); y += d; }
    expect(Math.abs(y - yaw)).toBeLessThan(0.02); expect(most).toBeLessThanOrEqual(ASSIST.max * DT + 1e-9);
  });
  it('laisse viser la tête', () => { const { s, me, foe, yaw } = duel(), p = Math.atan2(foe.eyeY - me.eyeY, 14); expect(aid(s, me, yaw, p).pitch).toBeCloseTo(0, 3); });
});

describe('netteté automatique', () => {
  const run = (cost: (scale: number) => number, sec: number) => {
    vi.stubGlobal('window', { devicePixelRatio: 2 });
    const q = new Quality({ setPixelRatio() {}, setSize() {} } as never, 'auto', { w: 844, h: 390 } as never, true); let t = 0; const seen: number[] = [];
    while (t < sec) { const dt = Math.max(1 / 60, cost(q.scale)); q.frame(dt); t += dt; seen.push(q.scale); }
    vi.unstubAllGlobals(); return seen.slice(seen.length >> 1).reduce((a, b) => a + b, 0) / (seen.length - (seen.length >> 1));
  };
  it('baisse quand la puce graphique peine', () => expect(run((s) => 0.026 * s * s + 0.002, 30)).toBeLessThan(0.8));
  it('garde l’image nette quand c’est le calcul qui limite', () => expect(run(() => 0.022, 60)).toBeGreaterThan(0.75)); // départ à 0,8 au téléphone
  it('reste au maximum quand tout va bien', () => expect(run(() => 0.01, 30)).toBeGreaterThan(0.95));
});
