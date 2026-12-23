import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { Level } from '../src/sim/level';
import { PORT_SALIN } from '../src/sim/map';
import { dist2D, lookDir } from '../src/sim/math';
import { Nav } from '../src/sim/nav';
import { MOVE, Player } from '../src/sim/player';
import { DT, RULES, Sim, TICK } from '../src/sim/sim';
import { Btn, type Cmd, type SimEvent } from '../src/sim/types';
import { KR7, recoilAt, spreadAngle } from '../src/sim/weapon';
import { buildWorld, worldHash } from '../src/world/build';

let level: Level, nav: Nav;
beforeAll(async () => { level = await Level.load(PORT_SALIN); nav = await Nav.load(PORT_SALIN); }, 30_000);

const cmd = (o: Partial<Cmd> = {}): Cmd => ({ yaw: 0, pitch: 0, fwd: 0, side: 0, buttons: 0, ...o });
const none = { x: 0, y: 0, z: 0 };

function run(p: Player, c: Cmd, seconds: number, ev: SimEvent[] = []) {
  p.yaw = c.yaw;
  for (let i = 0; i < seconds * TICK; i++) p.move(level, c, DT, none, ev);
  return ev;
}
const at = (x: number, z: number, y = 0) => { const p = new Player(0, 'Test', 0, true); p.spawn({ x, y, z }, 0); return p; };

describe('déplacements', () => {
  it('atteint la vitesse de course, puis s’arrête net', () => {
    const p = at(-38, 20);
    run(p, cmd({ fwd: 1 }), 1);
    expect(p.speed).toBeCloseTo(MOVE.run, 1);
    run(p, cmd(), 0.5);
    expect(p.speed).toBeLessThan(0.05);
  });
  it('ne court pas plus vite en diagonale', () => {
    const p = at(-38, 20);
    run(p, cmd({ fwd: 1, side: 1 }), 0.8);
    expect(p.speed).toBeLessThanOrEqual(MOVE.run + 0.05);
  });
  it('est bloqué par un mur et glisse le long', () => {
    const p = at(-26, 0);
    run(p, cmd({ yaw: 0, fwd: 1, side: 0.5 }), 2);
    expect(p.pos.z).toBeGreaterThan(-5);
    expect(p.pos.x).toBeGreaterThan(-24);
  });
  it('saute sur une caisse d’un mètre, pas sur une façade', () => {
    let top = 0;
    const p = at(-38, 0);
    for (let i = 0; i < TICK; i++) { p.move(level, cmd({ buttons: i < 3 ? Btn.Jump : 0 }), DT, none, []); top = Math.max(top, p.pos.y); }
    expect(top).toBeGreaterThan(1.03);
    expect(top).toBeLessThan(1.25);
    expect(p.pos.y).toBeCloseTo(0, 1);
  });
  it('monte sur la terrasse par la rampe', () => {
    const p = at(16, 0);
    run(p, cmd({ yaw: -Math.PI / 2, fwd: 1 }), 0.6);
    expect(p.pos.y).toBeGreaterThan(0.05);
    expect(p.speed).toBeGreaterThan(MOVE.run * 0.85); // une pente ne freine presque pas
    run(p, cmd({ yaw: -Math.PI / 2, fwd: 1 }), 0.6);
    expect(p.pos.y).toBeCloseTo(1, 1);
  });
  it('s’accroupit et se relève', () => {
    const p = at(-38, 0);
    run(p, cmd({ buttons: Btn.Crouch }), 0.4);
    expect(p.crouch).toBe(1);
    run(p, cmd(), 0.4);
    expect(p.crouch).toBe(0);
  });
});

describe('arme', () => {
  it('respecte la cadence et vide le chargeur', () => {
    const p = at(0, 0);
    let shots = 0;
    for (let i = 1; i <= TICK; i++) if (p.updateWeapon(cmd({ buttons: Btn.Fire }), i * DT, DT, [])) shots++;
    expect(shots).toBeGreaterThanOrEqual(10);
    expect(shots).toBeLessThanOrEqual(11);
    expect(p.ammo).toBe(KR7.mag - shots);
  });
  it('recharge en prenant dans la réserve', () => {
    const p = at(0, 0);
    p.ammo = 4;
    p.updateWeapon(cmd({ buttons: Btn.Reload }), 1, DT, []);
    p.updateWeapon(cmd(), 1 + KR7.reloadTime + 0.01, DT, []);
    expect([p.ammo, p.reserve]).toEqual([30, 64]);
  });
  it('est précise à l’arrêt, imprécise en courant et en l’air', () => {
    const still = spreadAngle({ speed: 0, grounded: true, crouch: 0, recoil: 0 });
    const running = spreadAngle({ speed: 5.5, grounded: true, crouch: 0, recoil: 0 });
    const air = spreadAngle({ speed: 5.5, grounded: false, crouch: 0, recoil: 0 });
    expect(running).toBeGreaterThan(still * 8);
    expect(air).toBeGreaterThan(running);
  });
  it('a un recul qui monte puis dévie', () => {
    expect(recoilAt(9).pitch).toBeGreaterThan(recoilAt(3).pitch);
    expect(recoilAt(11).yaw).toBeLessThan(0);
    expect(recoilAt(18).yaw).toBeGreaterThan(0);
  });
  it('distingue tête, torse et jambes', () => {
    const p = at(0, 0);
    const aim = (y: number) => p.hitTest({ x: 0, y, z: 10 }, lookDir(0, 0))?.part;
    expect(aim(1.66)).toBe('tete');
    expect(aim(1.3)).toBe('torse');
    expect(aim(0.9)).toBe('ventre');
    expect(aim(0.4)).toBe('jambes');
    expect(aim(2.2)).toBeUndefined();
  });
});

describe('carte', () => {
  it('relie les points de départ, les postes et tous les itinéraires', () => {
    const { spawns, holds, routes } = PORT_SALIN;
    const start = spawns.corsaires[0].pos;
    for (const s of [...spawns.vigie, ...spawns.corsaires]) expect(nav.path(start, s.pos), `départ ${s.pos.x},${s.pos.z}`).not.toBeNull();
    for (const h of holds) expect(nav.path(start, h.pos), `poste ${h.zone} ${h.pos.x},${h.pos.z}`).not.toBeNull();
    for (const r of routes) for (const q of r.pts) expect(nav.path(start, q), `route ${r.zone} ${q.x},${q.z}`).not.toBeNull();
  });
  it('laisse de la place à chaque départ et à chaque poste', () => {
    for (const s of [...PORT_SALIN.spawns.vigie, ...PORT_SALIN.spawns.corsaires]) expect(level.fits(s.pos, false)).toBe(true);
    for (const h of PORT_SALIN.holds) expect(level.fits(h.pos, false), `${h.zone} ${h.pos.x},${h.pos.z}`).toBe(true);
  });
  it('n’offre pas de ligne de vue directe entre les deux départs', () => {
    const eye = (v: { x: number; y: number; z: number }) => ({ ...v, y: 1.64 });
    for (const a of PORT_SALIN.spawns.corsaires) for (const b of PORT_SALIN.spawns.vigie) expect(level.clear(eye(a.pos), eye(b.pos))).toBe(false);
  });
});

describe('manches', () => {
  const make = (o: Partial<ConstructorParameters<typeof Sim>[2]> = {}) =>
    new Sim(level, nav, { seed: 7, difficulty: 'capitaine', side: 'corsaires', humans: [], ...o });

  it('fige les joueurs avant le signal', () => {
    const s = make({ humans: ['Moi'] });
    const start = { ...s.players[0].pos };
    for (let i = 0; i < TICK; i++) s.step(new Map([[0, cmd({ fwd: 1, buttons: Btn.Fire })]]));
    expect(dist2D(s.players[0].pos, start)).toBeLessThan(0.3);
    expect(s.players[0].ammo).toBe(KR7.mag);
  });
  it('donne la manche à la Vigie quand le temps est écoulé', () => {
    const s = make();
    s.phase = 'live'; s.phaseEnd = s.time;
    s.step(new Map());
    expect(s.score).toEqual([0, 1]);
  });
  it('donne la manche à la dernière équipe debout', () => {
    const s = make();
    s.phase = 'live'; s.phaseEnd = s.time + 50;
    for (const q of s.players) if (q.team === 1) q.alive = false;
    s.step(new Map());
    expect(s.score).toEqual([1, 0]);
    expect(s.phase).toBe('end');
  });
  it('échange les camps après six manches et s’arrête à sept victoires', () => {
    const s = make();
    let swaps = 0, over = 0;
    for (let g = 0; g < 200 && s.phase !== 'over'; g++) {
      if (s.phase === 'live') for (const q of s.players) if (q.team === (s.round % 2)) q.alive = false;
      s.phaseEnd = Math.min(s.phaseEnd, s.time);
      s.step(new Map());
      for (const e of s.events) { if (e.t === 'swap') swaps++; if (e.t === 'match-end') over++; }
    }
    expect(swaps).toBe(1);
    expect(over).toBe(1);
    expect(Math.max(...s.score)).toBe(RULES.winAt);
  });
  it('se rejoue à l’identique avec la même graine', () => {
    const trace = () => { const s = make({ seed: 42 }); for (let i = 0; i < TICK * 12; i++) s.step(new Map()); return s.players.map((q) => [q.pos.x, q.pos.z, q.hp]); };
    expect(trace()).toEqual(trace());
  });
});

describe('décor', () => {
  it('a une lumière calculée pour la carte actuelle (sinon : pnpm bake)', () => {
    const b = readFileSync('public/bake/port-salin.bin');
    expect(b.readUInt32LE(0)).toBe(worldHash(buildWorld(PORT_SALIN)));
  });
});
