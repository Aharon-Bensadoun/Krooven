import { beforeAll, describe, expect, it } from 'vitest';
import { Level } from '../src/sim/level';
import { PORT_SALIN } from '../src/sim/map';
import { dist2D } from '../src/sim/math';
import { Nav } from '../src/sim/nav';
import { MOVE, Player } from '../src/sim/player';
import { DT, NONSTOP, Sim, TICK } from '../src/sim/sim';
import { Btn, type Cmd } from '../src/sim/types';
import { KR7, spreadAngle } from '../src/sim/weapon';

let level: Level, nav: Nav;
beforeAll(async () => { level = await Level.load(PORT_SALIN); nav = await Nav.load(PORT_SALIN); }, 30_000);

const cmd = (o: Partial<Cmd> = {}): Cmd => ({ yaw: 0, pitch: 0, fwd: 0, side: 0, buttons: 0, ...o });
const none = { x: 0, y: 0, z: 0 };
const at = (x: number, z: number, y = 0) => { const p = new Player(0, 'Test', 0, true); p.spawn({ x, y, z }, 0); return p; };

describe('partie en continu', () => {
  const make = (o: Partial<ConstructorParameters<typeof Sim>[2]> = {}) => {
    const s = new Sim(level, nav, { seed: 7, difficulty: 'capitaine', side: 'corsaires', humans: [], mode: 'continu', ...o });
    s.phase = 'live'; s.phaseEnd = s.time + NONSTOP.live;
    return s;
  };
  const kill = (s: Sim, victim: Player, by: Player) => { victim.safeUntil = 0; victim.hp = 1; s.hurt(victim, by, 50, 'torse', { ...victim.pos }, { x: 1, y: 0, z: 0 }, { ...by.pos }); };

  it('ramène un joueur à terre après le délai, sans attendre son équipe', () => {
    const s = make({ humans: ['Moi'] }), me = s.players[0];
    for (const q of s.players) q.brain = null;
    kill(s, me, s.players[5]);
    expect(me.alive).toBe(false);
    let t = 0;
    while (!me.alive && t < 10) { s.step(new Map()); t += DT; }
    expect(t).toBeGreaterThan(NONSTOP.respawn - 0.05);
    expect(t).toBeLessThan(NONSTOP.respawn + 0.1);
    expect([me.hp, me.ammo]).toEqual([100, KR7.mag]);
    expect(s.phase).toBe('live');
  });
  it('réapparaît hors de vue et loin des adversaires', () => {
    const s = make({ humans: ['Moi'] }), me = s.players[0], foes = s.players.filter((q) => q.team === 1);
    for (const q of s.players) q.brain = null;
    const holds = level.map.holds;
    for (let n = 0; n < 25; n++) {
      foes.forEach((q, i) => q.spawn(holds[(n * 3 + i) % holds.length].pos, 0));
      kill(s, me, foes[0]);
      for (let i = 0; i < TICK * 4 && !me.alive; i++) s.step(new Map());
      expect(me.alive).toBe(true);
      for (const q of foes) {
        expect(level.clear(q.eye(), me.eye())).toBe(false);
        expect(dist2D(q.pos, me.pos)).toBeGreaterThan(8);
      }
    }
  });
  it('protège un court instant au retour, jusqu’au premier tir', () => {
    const s = make({ humans: ['Moi'] }), me = s.players[0], foe = s.players[5];
    for (const q of s.players) q.brain = null;
    const hit = () => s.hurt(me, foe, 20, 'torse', { ...me.pos }, { x: 1, y: 0, z: 0 }, { ...foe.pos });
    kill(s, me, foe);
    while (!me.alive) s.step(new Map());
    hit(); expect(me.hp).toBe(100);
    for (let i = 0; i < 20; i++) s.step(new Map([[0, cmd({ yaw: me.yaw, buttons: Btn.Fire })]]));
    hit(); expect(me.hp).toBe(80);
  });
  it('compte les éliminations et s’arrête au but', () => {
    const s = make();
    for (const q of s.players) q.brain = null;
    s.score = [0, NONSTOP.winAt - 1];
    kill(s, s.players[0], s.players[5]);
    expect(s.score[1]).toBe(NONSTOP.winAt);
    expect(s.phase).toBe('over');
    expect(s.events.find((e) => e.t === 'match-end')).toMatchObject({ winner: 1 });
  });
  it('annonce une égalité si le temps s’écoule à score égal', () => {
    const s = make();
    s.score = [4, 4]; s.phaseEnd = s.time;
    s.step(new Map());
    expect(s.events.find((e) => e.t === 'match-end')).toMatchObject({ winner: null });
  });
  it('garde les bots en mouvement et au combat pendant deux minutes', () => {
    const s = make();
    const deaths = () => s.players.reduce((n, q) => n + q.deaths, 0), half: number[] = [];
    for (let i = 0; i < TICK * 120 && s.phase === 'live'; i++) { s.step(new Map()); s.events.length = 0; if (i === TICK * 60) half.push(deaths()); }
    expect(half[0]).toBeGreaterThan(4);
    expect(deaths() - half[0]).toBeGreaterThan(4);
    expect(s.score[0] + s.score[1]).toBe(deaths());
  }, 30_000);
});

describe('visée au clic droit', () => {
  const aimed = (buttons: number, seconds = 0.4, o: Partial<Cmd> = {}) => { const p = at(-38, 20); for (let i = 0; i < seconds * TICK; i++) { p.move(level, cmd({ buttons, ...o }), DT, none, []); p.updateWeapon(cmd({ buttons, ...o }), i * DT, DT, []); } return p; };
  it('épaule puis relâche', () => {
    const p = aimed(Btn.Aim);
    expect(p.aim).toBe(1);
    for (let i = 0; i < TICK * 0.4; i++) p.updateWeapon(cmd(), 1 + i * DT, DT, []);
    expect(p.aim).toBe(0);
  });
  it('resserre le tir et ralentit la marche', () => {
    const base = { speed: 0, grounded: true, crouch: 0, recoil: 6 };
    expect(spreadAngle({ ...base, aim: 1 })).toBeLessThan(spreadAngle(base) * 0.5);
    expect(aimed(Btn.Aim, 1, { fwd: 1 }).speed).toBeCloseTo(MOVE.run * KR7.aimSpeed, 1);
  });
  it('s’interrompt pendant le rechargement', () => {
    const p = aimed(Btn.Aim); p.ammo = 3;
    for (let i = 0; i < TICK * 0.5; i++) p.updateWeapon(cmd({ buttons: Btn.Aim | Btn.Reload }), 2 + i * DT, DT, []);
    expect(p.reloadEnd).toBeGreaterThan(0);
    expect(p.aim).toBe(0);
  });
});
