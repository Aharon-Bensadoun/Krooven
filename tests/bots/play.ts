import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { Difficulty } from '../../src/sim/bot';
import { Level } from '../../src/sim/level';
import { PORT_SALIN } from '../../src/sim/map';
import { dist2D } from '../../src/sim/math';
import { Nav } from '../../src/sim/nav';
import { Sim, TICK } from '../../src/sim/sim';


/** Joue des parties entières entre bots et relève ce qui compte pour le plaisir de jeu. */
function play(level: Level, nav: Nav, difficulty: Difficulty, seed: number) {
  const s = new Sim(level, nav, { seed, difficulty, side: 'corsaires', humans: [] });
  const none = new Map();
  const r = { rounds: 0, elim: 0, atk: 0, roundTime: 0, firstBlood: 0, kills: 0, heads: 0, shots: 0, hits: 0, stuck: 0, dist: 0, worst: '' };
  let live = 0, blood = false;
  const last = s.players.map((p) => ({ pos: { ...p.pos }, t: 0, want: 0 }));
  const t0 = performance.now();
  let ticks = 0;
  while (s.phase !== 'over' && ticks < TICK * 60 * 30) {
    s.step(none); ticks++;
    for (const e of s.events) {
      if (e.t === 'round-live') { live = s.time; blood = false; }
      if (e.t === 'round-end') { r.rounds++; r.roundTime += s.time - live; if (e.reason === 'elimination') r.elim++; if (s.sideOf(e.winner) === 'corsaires') r.atk++; }
      if (e.t === 'kill') { r.kills++; if (e.head) r.heads++; r.dist += dist2D(s.players[e.id].pos, s.players[e.by].pos); if (!blood) { blood = true; r.firstBlood += s.time - live; } }
      if (e.t === 'shot') { r.shots++; if (e.hitPlayer) r.hits++; }
    }
    if (s.phase === 'live') s.players.forEach((p, i) => {
      // Bloqué : veut avancer depuis 4 s sans avoir bougé de 50 cm
      const l = last[i];
      if (!p.alive || dist2D(p.pos, l.pos) > 0.5 || p.speed < 0.8) { l.pos = { ...p.pos }; l.t = s.time; }
      else if (s.time - l.t > 4) { r.stuck++; r.worst = `${p.pos.x.toFixed(1)},${p.pos.z.toFixed(1)}`; l.t = s.time; }
    });
  }
  const ms = (performance.now() - t0) / ticks;
  const n = r.rounds;
  return { difficulty, seed, score: s.score.join('-'), rounds: n, elim: +(r.elim / n).toFixed(2), attaque: +(r.atk / n).toFixed(2), duree: +(r.roundTime / n).toFixed(0), premierSang: +(r.firstBlood / n).toFixed(0), killsParManche: +(r.kills / n).toFixed(1), tete: +(r.heads / r.kills).toFixed(2), precision: +(r.hits / r.shots).toFixed(2), distance: +(r.dist / r.kills).toFixed(0), bloques: r.stuck, ou: r.worst, msParPas: +ms.toFixed(3), over: s.phase === 'over' };
}

/** Un fichier de test par niveau : ils tournent en parallèle. Les chiffres vont dans captures/bots-*.json. */
export function testDifficulty(d: Difficulty) {
  it(`${d} : les parties vont au bout, sans bot bloqué`, async () => {
    const level = await Level.load(PORT_SALIN), nav = await Nav.load(PORT_SALIN);
    const res = [play(level, nav, d, 11), play(level, nav, d, 23), play(level, nav, d, 37)];
    mkdirSync('captures', { recursive: true });
    writeFileSync(`captures/bots-${d}.json`, JSON.stringify(res));
    for (const r of res) {
      expect(r.over).toBe(true);
      expect(r.killsParManche).toBeGreaterThan(3);
      expect(r.bloques, `bloqué en ${r.ou}`).toBeLessThanOrEqual(2);
      expect(r.msParPas).toBeLessThan(4);
    }
    const mean = (k: 'elim' | 'duree') => res.reduce((a, r) => a + r[k], 0) / res.length;
    expect(mean('elim')).toBeGreaterThan(0.6);
    expect(mean('duree')).toBeLessThan(80);
  }, 90_000);
}
