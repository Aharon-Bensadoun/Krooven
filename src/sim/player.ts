import type { BotBrain } from './bot';
import { type Level, CROUCH_H, STAND_H } from './level';
import { clamp, lerp, rayVerticalCapsule, raySphere, v3 } from './math';
import { Btn, type Cmd, type HitPart, type SimEvent, type TeamId, type Vec3 } from './types';
import { SMOKE } from './smoke';
import { KR7 } from './weapon';

export const MOVE = {
  run: 5.5, walk: 2.6, crouch: 2.1,
  gravity: 15.5, jump: 5.95,
  friction: 5.6, accel: 9, stopSpeed: 1.6,
  airAccel: 14, airCap: 0.65,
} as const;

export const EYE_STAND = 1.64;
export const EYE_CROUCH = 1.14;

export class Player {
  alive = true;
  hp = 100;
  pos = v3();
  vel = v3();
  yaw = 0;
  pitch = 0;
  crouch = 0;
  grounded = true;
  ammo: number = KR7.mag;
  reserve: number = KR7.reserve;
  nextFire = 0;
  reloadEnd = 0;
  recoil = 0;
  lastShot = -10;
  /** Visée épaulée, de 0 à 1. */
  aim = 0;
  /** Instant où le joueur mort revient en jeu (mode continu). */
  respawnAt = 0;
  /** Intouchable jusqu'à cet instant après une réapparition, sauf s'il tire. */
  safeUntil = 0;
  /** Fumigènes restants, début du lancer en cours (0 : aucun) et instant où les mains sont de nouveau libres. */
  smokes: number = SMOKE.count;
  tossAt = 0;
  busyUntil = 0;
  private smokeHeld = false;
  /** Le tir à vide ne claque qu'une fois par pression. */
  private triggerHeld = false;
  private jumpHeld = false;
  private stepDist = 0;
  private hull = false;
  private climb = 1;
  kills = 0;
  deaths = 0;
  headshots = 0;
  damage = 0;
  brain: BotBrain | null = null;

  constructor(readonly id: number, readonly name: string, readonly team: TeamId, readonly human: boolean) {}

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  get eyeY() { return this.pos.y + lerp(EYE_STAND, EYE_CROUCH, this.crouch); }
  eye(out: Vec3 = v3()): Vec3 { out.x = this.pos.x; out.y = this.eyeY; out.z = this.pos.z; return out; }

  spawn(pos: Vec3, yaw: number) {
    this.alive = true; this.hp = 100;
    this.pos = { ...pos }; this.vel = v3();
    this.yaw = yaw; this.pitch = 0; this.crouch = 0; this.hull = false; this.climb = 1; this.grounded = true;
    this.ammo = KR7.mag; this.reserve = KR7.reserve;
    this.nextFire = 0; this.reloadEnd = 0; this.recoil = 0; this.lastShot = -10; this.stepDist = 0; this.aim = 0; this.safeUntil = 0;
    this.smokes = SMOKE.count; this.tossAt = 0; this.busyUntil = 0; this.smokeHeld = false;
  }

  move(level: Level, cmd: Cmd, dt: number, push: Vec3, events: SimEvent[]) {
    const wantCrouch = (cmd.buttons & Btn.Crouch) !== 0;
    if (wantCrouch) this.hull = true;
    else if (this.hull && level.fits(this.pos, false)) this.hull = false;
    this.crouch = clamp(this.crouch + (this.hull ? 1 : -1) * dt * 7, 0, 1);

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    let wx = -sin * cmd.fwd + cos * cmd.side;
    let wz = -cos * cmd.fwd - sin * cmd.side;
    const wl = Math.hypot(wx, wz);
    if (wl > 1e-4) { wx /= wl; wz /= wl; }
    const max = this.hull ? MOVE.crouch : cmd.buttons & Btn.Walk ? MOVE.walk : MOVE.run;
    const wish = Math.min(wl, 1) * max * (this.hull ? 1 : 1 - (1 - KR7.aimSpeed) * this.aim);
    const v = this.vel;

    const jump = (cmd.buttons & Btn.Jump) !== 0;
    let jumped = false;
    if (this.grounded) {
      if (jump && !this.jumpHeld) {
        v.y = MOVE.jump; this.grounded = false; jumped = true;
        events.push({ t: 'jump', id: this.id, pos: { ...this.pos } });
      } else {
        const sp = Math.hypot(v.x, v.z);
        if (sp > 0) {
          const k = Math.max(sp - Math.max(sp, MOVE.stopSpeed) * MOVE.friction * dt, 0) / sp;
          v.x *= k; v.z *= k;
        }
        const add = wish - (v.x * wx + v.z * wz);
        if (add > 0) {
          const a = Math.min(MOVE.accel * Math.max(wish, 2.6) * dt, add);
          v.x += wx * a; v.z += wz * a;
        }
      }
    }
    this.jumpHeld = jump;
    if (!this.grounded && !jumped) {
      const add = Math.min(wish, MOVE.airCap) - (v.x * wx + v.z * wz);
      if (add > 0) {
        const a = Math.min(MOVE.airAccel * wish * dt, add);
        v.x += wx * a; v.z += wz * a;
      }
    }
    v.y -= MOVE.gravity * dt;

    // Rapier raccourcit le pas en montée (facteur cos²) : on le compense avec la pente du pas précédent
    const k = this.grounded ? this.climb : 1;
    const want = v3((v.x * dt + push.x) * k, v.y * dt, (v.z * dt + push.z) * k);
    const got = v3();
    const wasGrounded = this.grounded;
    const fall = v.y;
    const ground = level.slide(this.pos, want, this.hull, wasGrounded && !jumped, got);
    this.pos.x += got.x; this.pos.y += got.y; this.pos.z += got.z;

    const wantL = Math.hypot(want.x, want.z), gotL = Math.hypot(got.x, got.z);
    const tan = wasGrounded && got.y > 0 && gotL > 1e-4 ? got.y / gotL : 0;
    this.climb = tan < 0.75 ? 1 + tan * tan : 1;
    // Un mur a mangé une partie du mouvement : la vitesse suit
    if (gotL * this.climb < wantL * 0.97) { v.x = (got.x / k - push.x) / dt; v.z = (got.z / k - push.z) / dt; }
    if (want.y > 0 && got.y < want.y * 0.4) v.y = 0;

    this.grounded = ground && !jumped && v.y <= 0.01;
    if (this.grounded) {
      if (!wasGrounded && fall < -2.5) events.push({ t: 'land', id: this.id, pos: { ...this.pos }, speed: -fall });
      v.y = 0;
      const sp = this.speed;
      if (sp > 3.2) {
        this.stepDist += sp * dt;
        if (this.stepDist > 2.15) { this.stepDist = 0; events.push({ t: 'step', id: this.id, pos: { ...this.pos } }); }
      } else if (sp < 0.5) this.stepDist = 1.4;
    }
    if (this.pos.y < -8) { this.pos.y = 1; v.y = 0; } // filet de sécurité
  }

  /** Gère le lancer du fumigène. Renvoie vrai au pas où il quitte la main. */
  updateSmoke(cmd: Cmd, time: number, events: SimEvent[]): boolean {
    const want = (cmd.buttons & Btn.Smoke) !== 0, fresh = want && !this.smokeHeld; this.smokeHeld = want;
    if (fresh && this.smokes > 0 && this.tossAt === 0 && time >= this.busyUntil) {
      this.tossAt = time; this.busyUntil = time + SMOKE.busy;
      this.reloadEnd = 0; this.nextFire = Math.max(this.nextFire, this.busyUntil); // les deux mains sont prises
    }
    if (this.tossAt === 0 || time < this.tossAt + SMOKE.windup) return false;
    this.tossAt = 0; this.smokes--; events.push({ t: 'toss', id: this.id, pos: { ...this.pos } });
    return true;
  }

  /** Gère détente, cadence, recul et rechargement. Renvoie vrai si une balle part à ce pas. */
  updateWeapon(cmd: Cmd, time: number, dt: number, events: SimEvent[]): boolean {
    if (this.reloadEnd > 0 && time >= this.reloadEnd) {
      const n = Math.min(KR7.mag - this.ammo, this.reserve);
      this.ammo += n; this.reserve -= n; this.reloadEnd = 0;
    }
    const since = time - this.lastShot;
    if (since > KR7.interval * 1.35) this.recoil = Math.max(0, this.recoil - (9 + this.recoil * 5) * dt);

    const aiming = (cmd.buttons & Btn.Aim) !== 0 && this.reloadEnd === 0 && time >= this.busyUntil;
    this.aim = clamp(this.aim + (aiming ? dt : -dt * 1.3) / KR7.aimTime, 0, 1);
    const fire = (cmd.buttons & Btn.Fire) !== 0;
    const canReload = this.reloadEnd === 0 && time >= this.busyUntil && this.ammo < KR7.mag && this.reserve > 0;
    if (canReload && (cmd.buttons & Btn.Reload || (this.ammo === 0 && since > 0.35))) {
      this.reloadEnd = time + KR7.reloadTime;
      events.push({ t: 'reload', id: this.id });
    }
    let shot = false;
    if (fire && this.reloadEnd === 0 && time >= this.nextFire) {
      if (this.ammo > 0) {
        this.ammo--; shot = true;
        // Garde le reste de cadence pour un débit régulier malgré le pas fixe
        this.nextFire = Math.max(this.nextFire, time - dt) + KR7.interval;
        this.lastShot = time;
      } else if (!this.triggerHeld) events.push({ t: 'empty', id: this.id });
    }
    this.triggerHeld = fire;
    return shot;
  }

  /** Premier point du corps touché par un rayon. */
  hitTest(o: Vec3, d: Vec3): { t: number; part: HitPart } | null {
    const h = lerp(STAND_H, CROUCH_H, this.crouch) / STAND_H;
    const { x, y, z } = this.pos;
    const hx = x - Math.sin(this.yaw) * 0.06, hz = z - Math.cos(this.yaw) * 0.06;
    let best = Infinity;
    let part: HitPart = 'torse';
    const th = raySphere(o, d, hx, this.eyeY + 0.03, hz, 0.145);
    if (th >= 0) { best = th; part = 'tete'; }
    const tb = rayVerticalCapsule(o, d, x, z, y + 1.0 * h, y + 1.3 * h, 0.23);
    if (tb >= 0 && tb < best) { best = tb; part = o.y + d.y * tb < y + 1.06 * h ? 'ventre' : 'torse'; }
    const tl = rayVerticalCapsule(o, d, x, z, y + 0.18, y + 0.8 * h, 0.18);
    if (tl >= 0 && tl < best) { best = tl; part = 'jambes'; }
    return best === Infinity ? null : { t: best, part };
  }
}
