import { clamp, DEG, dist2D, dist3D, lookDir, pitchTo, Rng, v3, wrapAngle, yawTo } from './math';
import type { Hold, Zone } from './map';
import type { Player } from './player';
import type { Sim } from './sim';
import { aimToss } from './smoke';
import { Btn, type Cmd, type Vec3 } from './types';
import { KR7, recoilAt } from './weapon';

export interface Skill {
  label: string;
  /** Temps avant de réagir à un ennemi aperçu (s). */
  reaction: number;
  /** Vitesse de rotation maximale (rad/s). */
  turn: number;
  /** Erreur de visée au premier regard, puis une fois stabilisée (degrés). */
  aimErr: number;
  aimMin: number;
  settle: number;
  /** Part du recul compensée. */
  comp: number;
  headBias: number;
  /** Hauteur visée sur le corps (fraction de la hauteur des yeux). */
  body: number;
  fov: number;
  hearing: number;
  strafes: boolean;
  quiet: boolean;
}

export type Difficulty = 'mousse' | 'matelot' | 'capitaine' | 'legende';

export const SKILLS: Record<Difficulty, Skill> = {
  mousse:    { label: 'Mousse',    reaction: 0.68, turn: 3.6, aimErr: 7.5, aimMin: 2.1, settle: 1.0,  comp: 0.15, headBias: 0.03, body: 0.58, fov: 95,  hearing: 0.6, strafes: false, quiet: false },
  matelot:   { label: 'Matelot',   reaction: 0.45, turn: 5.5, aimErr: 5,   aimMin: 1.2, settle: 0.65, comp: 0.45, headBias: 0.12, body: 0.62, fov: 105, hearing: 0.85, strafes: true, quiet: false },
  capitaine: { label: 'Capitaine', reaction: 0.3,  turn: 8.5, aimErr: 3.4, aimMin: 0.7, settle: 0.45, comp: 0.72, headBias: 0.3, body: 0.66,  fov: 112, hearing: 1,   strafes: true,  quiet: true },
  legende:   { label: 'Légende',   reaction: 0.2,  turn: 13,  aimErr: 2.2, aimMin: 0.34, settle: 0.3, comp: 0.9,  headBias: 0.55, body: 0.7, fov: 120, hearing: 1.15, strafes: true, quiet: true },
};

interface Known { pos: Vec3; t: number }
type Mode = 'route' | 'hold' | 'hunt';

/** Temps pour rejoindre son poste au coup d'envoi du mode continu. */
const RUSH = 10;

/** Cerveau d'un bot : il ne lit que ce qu'il voit et entend, et rend les mêmes commandes qu'un humain. */
export class BotBrain {
  private rng: Rng;
  private cmd: Cmd = { yaw: 0, pitch: 0, fwd: 0, side: 0, buttons: 0 };
  private nextLook = 0;
  private visible = new Map<number, number>();
  private known = new Map<number, Known>();
  private target: Player | null = null;
  private targetSince = 0;
  private aimHead = false;
  private errX = 0;
  private errY = 0;
  private nextErr = 0;
  private burst = 0;
  private pauseUntil = 0;
  private strafeDir = 0;
  private strafeUntil = 0;
  private crouchFight = false;
  private noise: Known | null = null;
  private alertUntil = 0;

  private mode: Mode = 'route';
  private route: Vec3[] = [];
  private routeI = 0;
  private hold: Hold | null = null;
  private holdUntil = Infinity;
  private path: Vec3[] | null = null;
  private pathI = 0;
  private goal: Vec3 | null = null;
  private nextRepath = 0;
  private startAt = 0;
  private lastIntel = 0;

  private stuckAt = 0;
  private stuckPos = v3();
  private stuckN = 0;
  private dodgeUntil = 0;
  private dodgeDir = 1;
  private jumpUntil = 0;

  /** Point à enfumer, abandonné à `smokeEnd` si l'occasion passe. */
  private smokeAt: Vec3 | null = null;
  private smokeEnd = 0;
  private smokeAsked = 0;
  /** Tire au jugé dans la fumée où l'ennemi vient de disparaître. */
  private sprayUntil = 0;

  constructor(seed: number, private skill: Skill) { this.rng = new Rng(seed); }

  /** Début de manche : l'équipe donne une zone, le bot choisit sa façon d'y aller. */
  startRound(sim: Sim, me: Player, zone: Zone, hold: Hold | null, hunting = false) {
    this.visible.clear(); this.known.clear();
    this.target = null; this.noise = null; this.path = null; this.goal = null;
    this.stuckN = 0; this.stuckAt = 0; this.dodgeUntil = 0; this.jumpUntil = 0; this.pauseUntil = 0;
    this.smokeAt = null; this.smokeAsked = 0; this.sprayUntil = 0;
    this.nextLook = sim.time + this.rng.next() * 0.1;
    this.lastIntel = sim.time;
    if (hunting) { this.startAt = 0; this.hunt(sim, me); }
    else if (hold) {
      // Sans manches, personne ne garde son poste toute la partie
      this.mode = 'hold'; this.hold = hold; this.holdUntil = sim.nonstop ? sim.time + RUSH + this.rng.range(4, 14) : Infinity; this.startAt = 0;
      this.setGoal(sim, me, hold.pos);
    } else {
      this.mode = 'route'; this.hold = null;
      const options = sim.level.map.routes.filter((r) => r.zone === zone);
      // Léger décalage pour que les bots ne marchent pas en file indienne
      this.route = this.rng.pick(options).pts.map((q) => ({ x: q.x + this.rng.range(-0.8, 0.8), y: q.y, z: q.z + this.rng.range(-0.8, 0.8) }));
      this.routeI = 0;
      this.startAt = sim.time + this.rng.range(0, 1.6);
      this.setGoal(sim, me, this.route[0]);
    }
  }

  hear(sim: Sim, me: Player, pos: Vec3, range: number) {
    const d = dist3D(me.pos, pos);
    if (d > range * this.skill.hearing) return;
    const e = d * 0.12;
    this.noise = { pos: { x: pos.x + this.rng.range(-e, e), y: pos.y, z: pos.z + this.rng.range(-e, e) }, t: sim.time };
  }

  hurt(sim: Sim, from: Vec3) {
    if (this.target) return;
    this.noise = { pos: { ...from }, t: sim.time };
    this.alertUntil = sim.time + 2;
  }

  update(sim: Sim, me: Player, dt: number): Cmd {
    const c = this.cmd, now = sim.time;
    c.fwd = 0; c.side = 0; c.buttons = 0; c.yaw = me.yaw; c.pitch = me.pitch;
    if (now >= this.nextLook) { this.look(sim, me); this.nextLook = now + 0.09; }
    if (this.smokeAt && this.tossSmoke(sim, me, dt)) return c;
    if (this.target && this.target.alive) this.fight(sim, me, this.target, dt);
    else this.roam(sim, me, dt);
    return c;
  }

  // --- Perception ---------------------------------------------------------

  private look(sim: Sim, me: Player) {
    const now = sim.time, eye = me.eye(), fwd = lookDir(me.yaw, me.pitch);
    const cosFov = Math.cos((this.skill.fov / 2) * DEG);
    let best: Player | null = null, bestScore = Infinity;
    for (const e of sim.players) {
      if (e.team === me.team) continue;
      if (!e.alive) { this.visible.delete(e.id); this.known.delete(e.id); continue; }
      const head = e.eye();
      const d = dist3D(eye, head);
      const dot = ((head.x - eye.x) * fwd.x + (head.y - eye.y) * fwd.y + (head.z - eye.z) * fwd.z) / Math.max(d, 0.01);
      const seen = (dot > cosFov || d < 1.8) &&
        (sim.sees(eye, head) || sim.sees(eye, { x: e.pos.x, y: e.pos.y + 1.0, z: e.pos.z }));
      if (!seen) { this.visible.delete(e.id); continue; }
      if (!this.visible.has(e.id)) this.visible.set(e.id, now);
      this.known.set(e.id, { pos: { ...e.pos }, t: now });
      sim.report(me.team, e.pos);
      const score = d + Math.acos(clamp(dot, -1, 1)) * 9 - (e === this.target ? 6 : 0);
      if (score < bestScore) { bestScore = score; best = e; }
    }
    if (best !== this.target) {
      const had = this.target;
      this.target = best;
      if (best) {
        // Déjà en alerte : la réaction est plus courte
        const warm = had || now < this.alertUntil ? 0.55 : 1;
        this.targetSince = now - this.skill.reaction * (1 - warm);
        this.aimHead = this.rng.next() < this.skill.headBias;
        this.crouchFight = this.rng.next() < 0.3;
        this.burst = 0; this.nextErr = 0;
      } else if (had && had.alive) {
        const k = this.known.get(had.id);
        if (k) {
          this.noise = { ...k }; this.alertUntil = now + 2.5;
          const chest = { x: k.pos.x, y: k.pos.y + 1.2, z: k.pos.z };
          if (this.skill.strafes && sim.smoke.blocks(eye, chest, now) && this.rng.next() < 0.6) this.sprayUntil = now + this.rng.range(0.35, 0.9);
        }
        this.path = null;
      }
    }
  }

  // --- Combat -------------------------------------------------------------

  private fight(sim: Sim, me: Player, e: Player, dt: number) {
    const now = sim.time, sk = this.skill, c = this.cmd;
    const eye = me.eye();
    const t = now - this.targetSince;
    const d = dist3D(eye, e.pos);
    const aim = v3(e.pos.x, this.aimHead ? e.eyeY + 0.02 : e.pos.y + (e.eyeY - e.pos.y) * sk.body, e.pos.z);

    if (now >= this.nextErr) {
      this.nextErr = now + this.rng.range(0.18, 0.4);
      const settle = Math.max(0, t - sk.reaction * 0.5);
      const lateral = Math.hypot(e.vel.x, e.vel.z) / Math.max(d, 3);
      const mag = (sk.aimMin + (sk.aimErr - sk.aimMin) * Math.exp(-settle / sk.settle) + lateral * sk.aimMin * 5) * DEG;
      const a = this.rng.next() * Math.PI * 2, r = mag * Math.sqrt(this.rng.next());
      this.errX = Math.cos(a) * r; this.errY = Math.sin(a) * r * 0.7;
    }
    const rec = recoilAt(me.recoil);
    const idealYaw = yawTo(eye, aim), idealPitch = pitchTo(eye, aim);
    const reacting = t < sk.reaction;
    this.turn(me, idealYaw + this.errX - rec.yaw * sk.comp, idealPitch + this.errY - rec.pitch * sk.comp, dt, reacting ? 0.45 : 1);

    // Tir
    const off = Math.hypot(wrapAngle(c.yaw + rec.yaw * sk.comp - idealYaw), c.pitch + rec.pitch * sk.comp - idealPitch);
    const tol = Math.max(Math.atan(0.42 / d), 1.1 * DEG) + sk.aimMin * DEG;
    if (this.burst <= 0 && now >= this.pauseUntil) {
      this.burst = d < 9 ? 30 : d < 20 ? 5 + this.rng.int(6) : 2 + this.rng.int(3);
      this.nextErr = 0;
    }
    const steady = d < 7 || me.speed < 2.2;
    if (!reacting && off < tol && steady && this.burst > 0 && me.ammo > 0 && me.reloadEnd === 0) {
      c.buttons |= Btn.Fire;
      if (now >= me.nextFire) {
        this.burst--;
        if (this.burst <= 0) this.pauseUntil = now + this.rng.range(0.22, 0.5) + (d > 25 ? 0.15 : 0);
      }
    }

    // Mal en point ou chargeur vide à découvert : un rideau de fumée devant soi
    if ((me.hp < 45 || me.ammo === 0) && d > 11) this.askSmoke(sim, me, { x: me.pos.x + ((e.pos.x - me.pos.x) / d) * 6, y: me.pos.y, z: me.pos.z + ((e.pos.z - me.pos.z) / d) * 6 }, 0.6);

    // Placement : on se fige pour tirer loin, on se décale entre les rafales et pendant le rechargement
    const reloading = me.reloadEnd > 0 || me.ammo === 0;
    if (sk.strafes && (now < this.pauseUntil || reloading || d < 7)) {
      if (now > this.strafeUntil) {
        this.strafeUntil = now + this.rng.range(0.28, 0.65);
        this.strafeDir = this.rng.next() < 0.5 ? -1 : 1;
      }
      c.side = this.strafeDir;
      if (reloading) c.fwd = -0.7;
    } else if (d > 32 && sk.reaction > 0.25 && this.mode !== 'hold' && now < this.pauseUntil) c.fwd = 1;
    if (this.crouchFight && d > 10 && c.side === 0 && !reacting) c.buttons |= Btn.Crouch;
  }

  // --- Fumigène -------------------------------------------------------------

  /** Envisage un fumigène : assez près, ciel dégagé, et pas déjà trop de fumée dans le quartier. */
  private askSmoke(sim: Sim, me: Player, at: Vec3, chance: number) {
    const now = sim.time, f = sim.smoke, d = dist2D(at, me.pos);
    if (!this.skill.strafes || me.smokes === 0 || this.smokeAt || now < this.smokeAsked) return;
    this.smokeAsked = now + 4;
    if (d < 4 || d > 19 || f.clouds.length + f.grenades.length >= 3 || [...f.clouds, ...f.grenades].some((c) => dist2D(c.pos, at) < 9)) return;
    if (this.rng.next() > chance || !sim.level.clear(me.eye(), { x: at.x, y: at.y + 2.6, z: at.z })) return;
    this.smokeAt = { ...at }; this.smokeEnd = now + 1.4;
  }

  /** Se tourne et lance. Renvoie faux quand c'est fini : le bot reprend son arme. */
  private tossSmoke(sim: Sim, me: Player, dt: number): boolean {
    const a = aimToss(me.eye(), this.smokeAt!);
    if (me.smokes === 0 || sim.time > this.smokeEnd) { this.smokeAt = null; return false; }
    this.turn(me, a.yaw, a.pitch, dt, 1);
    if (me.tossAt > 0 || (Math.abs(wrapAngle(a.yaw - me.yaw)) < 0.06 && Math.abs(a.pitch - me.pitch) < 0.06)) this.cmd.buttons |= Btn.Smoke;
    return true;
  }

  // --- Déplacement hors combat ---------------------------------------------

  private roam(sim: Sim, me: Player, dt: number) {
    const now = sim.time, c = this.cmd;
    if (me.ammo < KR7.mag * 0.55 && me.reloadEnd === 0 && now > this.alertUntil - 1) c.buttons |= Btn.Reload;

    // Un contact tout frais : on garde l'arme pointée dessus un instant
    if (this.noise && now < this.alertUntil && now - this.noise.t < 2.5) {
      const q = { x: this.noise.pos.x, y: this.noise.pos.y + 1.35, z: this.noise.pos.z };
      this.turn(me, yawTo(me.pos, q), pitchTo(me.eye(), q), dt, 0.9);
      if (now < this.sprayUntil && me.ammo > 6 && Math.abs(wrapAngle(yawTo(me.pos, q) - me.yaw)) < 0.12) { c.buttons |= Btn.Fire; c.buttons &= ~Btn.Reload; }
      if (this.mode === 'hold' || now < this.alertUntil - 1.2) { this.separate(sim, me); return; }
    }

    this.decide(sim, me);
    if (now < this.startAt) return;

    const dir = this.follow(sim, me);
    if (dir) {
      const ahead = this.lookAhead(me);
      const n = this.noise;
      if (n && now - n.t < 3 && dist2D(n.pos, me.pos) < 24) ahead.x = n.pos.x, ahead.y = n.pos.y + 1.4, ahead.z = n.pos.z;
      this.turn(me, yawTo(me.pos, ahead), clamp(pitchTo(me.eye(), ahead), -0.25, 0.3), dt, 0.55);
      this.steer(me, dir.x, dir.z);
      if (this.skill.quiet && n && now - n.t < 5 && dist2D(n.pos, me.pos) < 16) c.buttons |= Btn.Walk;
      this.unstick(sim, me);
    } else if (this.hold && this.mode === 'hold') {
      const h = this.hold;
      const n = this.noise;
      const at = n && now - n.t < 4 ? { x: n.pos.x, y: n.pos.y + 1.4, z: n.pos.z } : h.look;
      const sway = Math.sin(now * 0.7 + me.id * 2.1) * 0.13;
      this.turn(me, yawTo(me.pos, at) + (at === h.look ? sway : 0), clamp(pitchTo(me.eye(), at), -0.3, 0.3), dt, 0.45);
      if (h.crouch) c.buttons |= Btn.Crouch;
      this.separate(sim, me);
    }
  }

  private decide(sim: Sim, me: Player) {
    const now = sim.time;
    const intel = sim.intel[me.team];
    const attacking = sim.sideOf(me.team) === 'corsaires';
    const arrived = !this.path || this.pathI >= this.path.length;

    // Une alerte de l'équipe : certains viennent aider
    if (intel && intel.t > this.lastIntel + 5 && now - intel.t < 1.5) {
      this.lastIntel = intel.t;
      const d = dist2D(intel.pos, me.pos);
      const chance = this.mode === 'hunt' ? 0.9 : d < 16 ? 0.7 : attacking ? 0.35 : this.hold?.zone === 'mid' ? 0.6 : 0.3;
      if (d > 5 && this.rng.next() < chance) {
        this.mode = 'hunt'; this.hold = null;
        this.setGoal(sim, me, intel.pos);
        return;
      }
    }

    if (this.mode === 'route' && arrived) {
      this.routeI++;
      if (this.routeI < this.route.length) {
        this.setGoal(sim, me, this.route[this.routeI]);
        // Dernière ligne droite : on aveugle les défenseurs avant d'entrer sur le site
        const s = this.route[this.route.length - 1];
        if (this.routeI === this.route.length - 1) this.askSmoke(sim, me, { x: s.x + 4, y: s.y, z: s.z * 0.9 }, 0.7);
      }
      else {
        // Site atteint : on le tient un moment face aux défenseurs
        const site = this.route[this.route.length - 1];
        this.mode = 'hold';
        this.hold = { zone: 'A', pos: site, look: { x: 38, y: 1.5, z: site.z * 0.6 } };
        this.holdUntil = now + this.rng.range(4, 9);
      }
      return;
    }
    if (this.mode === 'hold') {
      const enemies = sim.aliveCount(me.team === 0 ? 1 : 0), mates = sim.aliveCount(me.team);
      const late = attacking && !sim.nonstop && sim.phaseEnd - now < 45;
      if (now > this.holdUntil || late || (!sim.nonstop && !attacking && enemies === 1 && mates >= 3 && this.rng.next() < 0.004)) this.hunt(sim, me);
      return;
    }
    if (this.mode === 'hunt' && arrived) this.hunt(sim, me);
  }

  private hunt(sim: Sim, me: Player) {
    this.mode = 'hunt'; this.hold = null;
    const intel = sim.intel[me.team];
    if (intel && sim.time - intel.t < 12 && dist2D(intel.pos, me.pos) > 4 && (!sim.nonstop || this.rng.next() < 0.55)) { // en continu, une partie contourne au lieu de suivre le groupe
      this.setGoal(sim, me, intel.pos); this.askSmoke(sim, me, intel.pos, 0.3); return; }
    const far = sim.level.map.holds.filter((h) => dist2D(h.pos, me.pos) > 8);
    this.setGoal(sim, me, this.rng.pick(far).pos);
  }

  private setGoal(sim: Sim, me: Player, goal: Vec3) {
    this.goal = goal;
    this.path = sim.nav.path(me.pos, goal);
    this.pathI = 1;
    this.nextRepath = sim.time + 2;
    if (!this.path) this.path = [];
  }

  /** Direction à suivre sur le chemin, ou null si arrivé. */
  private follow(sim: Sim, me: Player): Vec3 | null {
    if (!this.path && this.goal) this.setGoal(sim, me, this.goal);
    if (!this.path) return null;
    while (this.pathI < this.path.length && dist2D(this.path[this.pathI], me.pos) < (this.pathI === this.path.length - 1 ? 0.45 : 0.55)) this.pathI++;
    if (this.pathI >= this.path.length) {
      // Repoussé loin du poste : on y retourne
      if (this.mode === 'hold' && this.hold && dist2D(this.hold.pos, me.pos) > 1.6 && sim.time > this.nextRepath) this.setGoal(sim, me, this.hold.pos);
      return null;
    }
    const q = this.path[this.pathI];
    const d = Math.max(dist2D(q, me.pos), 0.001);
    return { x: (q.x - me.pos.x) / d, y: 0, z: (q.z - me.pos.z) / d };
  }

  private lookAhead(me: Player): Vec3 {
    let left = 6, prev: Vec3 = me.pos;
    const path = this.path!;
    for (let i = this.pathI; i < path.length; i++) {
      const d = dist2D(prev, path[i]);
      if (d >= left) {
        const k = left / d;
        return { x: prev.x + (path[i].x - prev.x) * k, y: path[i].y + 1.5, z: prev.z + (path[i].z - prev.z) * k };
      }
      left -= d; prev = path[i];
    }
    if (this.hold && this.mode === 'hold') return { ...this.hold.look };
    const f = lookDir(me.yaw, 0);
    return dist2D(prev, me.pos) > 1.2 ? { x: prev.x, y: prev.y + 1.5, z: prev.z } : { x: me.pos.x + f.x * 5, y: me.pos.y + 1.5, z: me.pos.z + f.z * 5 };
  }

  private steer(me: Player, x: number, z: number) {
    // Direction monde vers avant/côté dans le repère du regard
    const s = Math.sin(this.cmd.yaw), k = Math.cos(this.cmd.yaw);
    this.cmd.fwd = -s * x - k * z;
    this.cmd.side = k * x - s * z;
    void me;
  }

  /** À l'arrêt, laisse passer un coéquipier trop proche. */
  private separate(sim: Sim, me: Player) {
    for (const o of sim.players) {
      if (o === me || !o.alive || o.team !== me.team) continue;
      const d = dist2D(o.pos, me.pos);
      if (d < 0.75 && d > 0.01) { this.steer(me, (me.pos.x - o.pos.x) / d, (me.pos.z - o.pos.z) / d); return; }
    }
  }

  private unstick(sim: Sim, me: Player) {
    const now = sim.time;
    if (now < this.dodgeUntil) { this.cmd.side = this.dodgeDir; this.cmd.fwd = 0.3; }
    if (now < this.jumpUntil) this.cmd.buttons |= Btn.Jump;
    if (now < this.stuckAt) return;
    if (this.stuckAt > 0 && dist2D(me.pos, this.stuckPos) < 0.3) {
      this.stuckN++;
      if (this.stuckN % 3 === 1) this.jumpUntil = now + 0.05;
      else { this.dodgeDir = this.rng.next() < 0.5 ? -1 : 1; this.dodgeUntil = now + 0.35; this.path = null; }
      if (this.stuckN > 8) { this.stuckN = 0; this.hunt(sim, me); }
    } else this.stuckN = 0;
    this.stuckPos = { ...me.pos };
    this.stuckAt = now + 0.55;
  }

  /** Tourne vers une direction, sans dépasser la vitesse de rotation du bot. */
  private turn(me: Player, yaw: number, pitch: number, dt: number, k: number) {
    const max = this.skill.turn * k * dt;
    const gain = Math.min(1, (5 + this.skill.turn) * dt);
    const dy = wrapAngle(yaw - me.yaw), dp = clamp(pitch, -1.4, 1.4) - me.pitch;
    this.cmd.yaw = me.yaw + clamp(dy * gain, -max, max);
    this.cmd.pitch = me.pitch + clamp(dp * gain, -max, max);
  }
}
