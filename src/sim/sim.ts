import { BotBrain, SKILLS, type Difficulty } from './bot';
import type { Level } from './level';
import type { Hold, Zone } from './map';
import { dist2D, lookDir, Rng, v3 } from './math';
import type { Nav } from './nav';
import { Player } from './player';
import { SmokeField } from './smoke';
import { Btn, type Cmd, type GameMode, type Side, type SimEvent, type TeamId, type Vec3 } from './types';
import { KR7, recoilAt, spreadAngle } from './weapon';

export const TICK = 64;
export const DT = 1 / TICK;

export const RULES = { teamSize: 5, freeze: 3, live: 100, end: 4.5, winAt: 7, swapAfter: 6 } as const;
/** Mode continu : on revient après `respawn` secondes, la première équipe à `winAt` éliminations gagne. */
export const NONSTOP = { live: 600, winAt: 50, respawn: 2.5, protect: 1.5 } as const;

export type Phase = 'freeze' | 'live' | 'end' | 'over';

const NAMES = ['Tramontane', 'Gabian', 'Cabestan', 'Oursin', 'Noroît', 'Farigoule', 'Bourrasque', 'Sardine', 'Levant', 'Goupille', 'Cigale', 'Filou', 'Écoutille', 'Garrigue', 'Pélican', 'Rascasse'];
const IDLE: Cmd = { yaw: 0, pitch: 0, fwd: 0, side: 0, buttons: 0 };

export interface SimOptions {
  seed?: number;
  difficulty: Difficulty;
  /** Camp de l'équipe 0 (celle du joueur) en première mi-temps. */
  side: Side;
  /** « manches » par défaut. */
  mode?: GameMode;
  /** Joueurs humains de l'équipe 0. Les bots prennent toutes les autres places. */
  humans: string[];
}

/** Une partie complète. Pas fixe, sans affichage ni horloge : tourne pareil dans le navigateur et sous Node. */
export class Sim {
  readonly players: Player[] = [];
  /** Événements du dernier pas, à lire avant le suivant. */
  events: SimEvent[] = [];
  time = 0;
  phase: Phase = 'freeze';
  phaseEnd = 0;
  round = 0;
  score: [number, number] = [0, 0];
  swapped = false;
  intel: [{ pos: Vec3; t: number } | null, { pos: Vec3; t: number } | null] = [null, null];
  readonly smoke = new SmokeField();
  private rng: Rng;

  constructor(readonly level: Level, readonly nav: Nav, readonly opts: SimOptions) {
    const seed = opts.seed ?? (Math.random() * 2 ** 31) | 0;
    this.rng = new Rng(seed);
    const names = this.rng.shuffle([...NAMES]);
    for (let i = 0; i < RULES.teamSize * 2; i++) {
      const team: TeamId = i < RULES.teamSize ? 0 : 1;
      const human = i < opts.humans.length;
      const pl = new Player(i, human ? opts.humans[i] : names.pop()!, team, human);
      if (!human) pl.brain = new BotBrain(seed + i * 7919, SKILLS[opts.difficulty]);
      this.players.push(pl);
    }
    this.startRound();
  }

  get nonstop() { return this.opts.mode === 'continu'; }

  sideOf(team: TeamId): Side {
    const first = team === 0 ? this.opts.side : this.opts.side === 'corsaires' ? 'vigie' : 'corsaires';
    if (!this.swapped) return first;
    return first === 'corsaires' ? 'vigie' : 'corsaires';
  }

  aliveCount(team: TeamId) { return this.players.reduce((n, q) => n + (q.alive && q.team === team ? 1 : 0), 0); }

  /** Rien ne cache b à qui regarde depuis a : ni mur, ni fumée. */
  sees(a: Vec3, b: Vec3) { return this.level.clear(a, b) && !this.smoke.blocks(a, b, this.time); }

  /** Un joueur signale un ennemi à son équipe. */
  report(team: TeamId, pos: Vec3) {
    const i = this.intel[team];
    if (i) { i.pos.x = pos.x; i.pos.y = pos.y; i.pos.z = pos.z; i.t = this.time; }
    else this.intel[team] = { pos: { ...pos }, t: this.time };
  }

  step(cmds: ReadonlyMap<number, Cmd>) {
    this.events = [];
    this.time += DT;
    this.advancePhase();

    for (const q of this.players) {
      if (!q.alive) { if (this.nonstop && this.phase === 'live' && this.time >= q.respawnAt) this.respawn(q); continue; }
      const cmd = q.brain ? q.brain.update(this, q, DT) : cmds.get(q.id) ?? { ...IDLE, yaw: q.yaw, pitch: q.pitch };
      q.yaw = cmd.yaw;
      q.pitch = Math.max(-1.55, Math.min(1.55, cmd.pitch));
      const frozen = this.phase === 'freeze' || this.phase === 'over';
      const c = frozen ? { ...cmd, fwd: 0, side: 0, buttons: cmd.buttons & Btn.Crouch } : cmd;
      q.move(this.level, c, DT, this.push(q), this.events);
      if (q.updateSmoke(c, this.time, this.events)) this.smoke.toss(q.eye(), q.yaw, q.pitch, q.vel);
      if (q.updateWeapon(c, this.time, DT, this.events)) this.fire(q);
    }
    this.smoke.step(this.level, this.time, DT, this.events);
    this.spreadNoise();
    if (this.phase === 'live' && !this.nonstop) this.checkElimination();
  }

  /** Écarte doucement deux joueurs qui se chevauchent. */
  private push(q: Player): Vec3 {
    const out = v3();
    for (const o of this.players) {
      if (o === q || !o.alive || Math.abs(o.pos.y - q.pos.y) > 1.5) continue;
      const d = dist2D(o.pos, q.pos);
      if (d < 0.68) {
        const k = ((0.68 - d) * 3.5 * DT) / Math.max(d, 0.05);
        out.x += (q.pos.x - o.pos.x + (d < 0.05 ? 0.05 : 0)) * k;
        out.z += (q.pos.z - o.pos.z) * k;
      }
    }
    return out;
  }

  private fire(q: Player) {
    q.safeUntil = 0;
    const rec = recoilAt(q.recoil);
    const spread = spreadAngle(q);
    q.recoil += 1;
    const a = this.rng.next() * Math.PI * 2, r = spread * Math.sqrt(this.rng.next());
    const dir = lookDir(q.yaw + rec.yaw + Math.cos(a) * r, q.pitch + rec.pitch + Math.sin(a) * r);
    const from = q.eye();
    const wall = this.level.raycast(from, dir, KR7.range);
    let t = wall ? wall.t : KR7.range;
    let victim: Player | null = null;
    let part: 'tete' | 'torse' | 'ventre' | 'jambes' = 'torse';
    for (const e of this.players) {
      if (!e.alive || e.team === q.team) continue; // les balles traversent les alliés
      const h = e.hitTest(from, dir);
      if (h && h.t < t) { t = h.t; victim = e; part = h.part; }
    }
    const to = v3(from.x + dir.x * t, from.y + dir.y * t, from.z + dir.z * t);
    this.events.push({
      t: 'shot', id: q.id, from, to, hitPlayer: victim !== null, hitWorld: !victim && wall !== null,
      normal: wall ? wall.normal : v3(0, 1, 0), mat: wall ? wall.mat : '',
    });
    this.smoke.pierce(from, dir, t, this.time);
    if (!victim) return;
    const dmg = Math.max(1, Math.round(KR7.damage * KR7.mult[part] * Math.pow(KR7.falloff, t / 10)));
    this.hurt(victim, q, dmg, part, to, dir, from);
  }

  hurt(e: Player, by: Player, dmg: number, part: 'tete' | 'torse' | 'ventre' | 'jambes', pos: Vec3, dir: Vec3, from: Vec3) {
    if (this.phase === 'end' || this.phase === 'over' || this.time < e.safeUntil) return;
    const real = Math.min(dmg, e.hp);
    e.hp -= real; by.damage += real;
    e.vel.x *= 0.6; e.vel.z *= 0.6;
    this.events.push({ t: 'hit', id: e.id, by: by.id, part, dmg: real, pos, dir, from });
    if (e.hp > 0) { e.brain?.hurt(this, by.pos); return; }
    e.alive = false; e.deaths++; by.kills++;
    if (part === 'tete') by.headshots++;
    this.events.push({ t: 'kill', id: e.id, by: by.id, head: part === 'tete', dir });
    if (!this.nonstop) return;
    e.respawnAt = this.time + NONSTOP.respawn;
    if (++this.score[by.team] >= NONSTOP.winAt) this.finish();
  }

  private spreadNoise() {
    for (const ev of this.events) {
      const range = ev.t === 'shot' ? 42 : ev.t === 'step' ? 15 : ev.t === 'land' ? 14 : ev.t === 'reload' ? 9 : 0;
      if (!range || !('id' in ev)) continue;
      const src = this.players[ev.id];
      for (const b of this.players) if (b.brain && b.alive && b.team !== src.team) b.brain.hear(this, b, src.pos, range);
    }
  }

  // --- Manches --------------------------------------------------------------

  private advancePhase() {
    if (this.phase === 'over' || this.time < this.phaseEnd) return;
    if (this.phase === 'freeze') {
      this.phase = 'live'; this.phaseEnd = this.time + (this.nonstop ? NONSTOP.live : RULES.live);
      this.events.push({ t: 'round-live' });
    } else if (this.phase === 'live') {
      if (this.nonstop) { this.finish(); return; }
      this.endRound(this.sideOf(0) === 'vigie' ? 0 : 1, 'temps'); // la Vigie n'a qu'à tenir
    } else if (this.score[0] >= RULES.winAt || this.score[1] >= RULES.winAt) {
      this.finish();
    } else {
      if (this.round === RULES.swapAfter) { this.swapped = !this.swapped; this.events.push({ t: 'swap' }); }
      this.startRound();
    }
  }

  private finish() {
    this.phase = 'over';
    this.events.push({ t: 'match-end', winner: this.score[0] === this.score[1] ? null : this.score[0] > this.score[1] ? 0 : 1 });
  }

  /** Remet un joueur en jeu à l'abri : aucun ennemi ne voit l'endroit, et le combat reste à quelques secondes. */
  private respawn(q: Player) {
    const { spawns, holds } = this.level.map, side = this.sideOf(q.team);
    const foes = this.players.filter((o) => o.alive && o.team !== q.team), mates = this.players.filter((o) => o.alive && o.team === q.team);
    let best: { pos: Vec3; yaw: number } = spawns[side][0], top = -Infinity;
    for (const s of [...spawns.corsaires, ...spawns.vigie, ...holds.map((h) => ({ pos: h.pos, yaw: Math.atan2(h.pos.x - h.look.x, h.pos.z - h.look.z) }))]) {
      const eye = v3(s.pos.x, s.pos.y + 1.6, s.pos.z);
      const near = Math.min(60, ...foes.map((o) => dist2D(o.pos, s.pos)));
      let score = near < 14 ? near - 60 : -Math.abs(near - 28); // ni dans les pattes de l'ennemi, ni au bout du monde
      if (foes.some((o) => this.level.clear(o.eye(), eye))) score -= 80;
      if (mates.some((o) => dist2D(o.pos, s.pos) < 1.2)) score -= 40;
      else score -= 7 * mates.filter((o) => dist2D(o.pos, s.pos) < 9).length; // on se répartit au lieu de revenir en grappe
      if (spawns[side].includes(s)) score += 10;
      score += this.rng.next() * 12;
      if (score > top) { top = score; best = s; }
    }
    q.spawn(best.pos, best.yaw); q.safeUntil = this.time + NONSTOP.protect;
    q.brain?.startRound(this, q, 'mid', null, true);
    this.events.push({ t: 'spawn', id: q.id });
  }

  private checkElimination() {
    const a = this.aliveCount(0), b = this.aliveCount(1);
    if (a > 0 && b > 0) return;
    this.endRound(a > 0 ? 0 : 1, 'elimination');
  }

  private endRound(winner: TeamId, reason: 'elimination' | 'temps') {
    this.score[winner]++;
    this.phase = 'end'; this.phaseEnd = this.time + RULES.end;
    this.events.push({ t: 'round-end', winner, reason });
  }

  private startRound() {
    this.round++;
    this.phase = 'freeze'; this.phaseEnd = this.time + RULES.freeze;
    this.intel = [null, null]; this.smoke.clear();
    for (const team of [0, 1] as const) {
      const side = this.sideOf(team);
      const mates = this.players.filter((q) => q.team === team);
      this.level.map.spawns[side].forEach((s, i) => mates[i]?.spawn(s.pos, s.yaw));
      const bots = this.rng.shuffle(mates.filter((q) => q.brain));
      if (side === 'corsaires') this.planAttack(bots); else this.planDefense(bots);
    }
    this.events.push({ t: 'round-start', round: this.round });
  }

  private planAttack(bots: Player[]) {
    const main: Zone = this.rng.next() < 0.5 ? 'A' : 'B';
    const style = this.rng.next();
    bots.forEach((b, i) => {
      let zone: Zone = main;
      if (style < 0.35) zone = i < 3 ? main : 'mid';           // appui par le centre
      else if (style < 0.6) zone = i % 2 ? 'A' : 'B';          // deux fronts
      else if (i === 0) zone = 'mid';                          // tous ensemble, un éclaireur
      b.brain!.startRound(this, b, zone, null);
    });
  }

  private planDefense(bots: Player[]) {
    const pool: Record<Zone, Hold[]> = { A: [], mid: [], B: [] };
    for (const h of this.level.map.holds) pool[h.zone].push(h);
    for (const z of ['A', 'mid', 'B'] as const) this.rng.shuffle(pool[z]);
    const order: Zone[] = this.rng.next() < 0.75 ? ['A', 'B', 'mid', 'A', 'B'] : this.rng.next() < 0.5 ? ['A', 'A', 'mid', 'B', 'A'] : ['B', 'B', 'mid', 'A', 'B'];
    bots.forEach((b, i) => b.brain!.startRound(this, b, order[i], pool[order[i]].pop() ?? this.level.map.holds[i]));
  }
}
