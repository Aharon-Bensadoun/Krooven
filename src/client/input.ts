import { clamp } from '../sim/math';
import { Btn, type Cmd } from '../sim/types';

/** Touches physiques : ZQSD sur un clavier français, WASD ailleurs, sans réglage. */
const KEYS: Record<string, string> = {
  KeyW: 'fwd', ArrowUp: 'fwd', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'jump', ShiftLeft: 'walk', ShiftRight: 'walk', ControlLeft: 'crouch', KeyC: 'crouch', KeyR: 'reload', KeyG: 'smoke', Tab: 'scores',
};

export class Input {
  yaw = 0; pitch = 0;
  sens = 1;
  /** Ralentit la souris pendant la visée, à proportion du grossissement. */
  zoom = 1;
  /** Mouvement de souris depuis la dernière image, pour le balancement de l'arme. */
  mx = 0; my = 0;
  locked = false;
  private down = new Set<string>();
  private fire = false;
  private aim = false;
  /** Un clic ou une touche très brefs comptent quand même pour un pas de simulation. */
  private latch = 0;
  onLockChange: (locked: boolean) => void = () => {};
  onLockFailed: () => void = () => {};

  constructor(private el: HTMLElement) {
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) this.release();
      if (this.locked || !this.entering) this.onLockChange(this.locked);
    });
    document.addEventListener('pointerlockerror', () => { if (!this.entering) this.onLockFailed(); });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      // Certains navigateurs envoient parfois un saut aberrant au verrouillage de la souris
      if (Math.abs(e.movementX) > 600 || Math.abs(e.movementY) > 600) return;
      const k = 0.0011 * this.sens * this.zoom;
      this.yaw -= e.movementX * k; this.pitch = clamp(this.pitch - e.movementY * k, -1.54, 1.54);
      this.mx += e.movementX; this.my += e.movementY;
    });
    document.addEventListener('mousedown', (e) => { if (this.locked && e.button === 0) { this.fire = true; this.latch |= Btn.Fire; } if (this.locked && e.button === 2) this.aim = true; });
    document.addEventListener('mouseup', (e) => { if (e.button === 0) this.fire = false; if (e.button === 2) this.aim = false; });
    document.addEventListener('contextmenu', (e) => { if (this.locked) e.preventDefault(); });
    document.addEventListener('keydown', (e) => {
      const k = KEYS[e.code]; if (!k || !this.locked) return;
      e.preventDefault(); this.down.add(k);
      if (k === 'jump') this.latch |= Btn.Jump; if (k === 'reload') this.latch |= Btn.Reload; if (k === 'smoke') this.latch |= Btn.Smoke;
    });
    document.addEventListener('keyup', (e) => { const k = KEYS[e.code]; if (k) this.down.delete(k); });
    window.addEventListener('blur', () => this.release());
  }

  private entering = false;
  /** Prend la souris, puis passe en plein écran. Dans une page intégrée, le plein écran relâche la souris : on la reprend. */
  async enter(full: boolean) {
    const held = () => document.pointerLockElement === this.el;
    this.entering = true; await this.lock(); if (full) await this.fullscreen();
    // Certains navigateurs ne préviennent pas : on vérifie, et on redemande au besoin
    for (let i = 0; i < 5 && !held(); i++) { await new Promise((ok) => setTimeout(ok, i ? 120 : 20)); if (!held()) await this.lock(); }
    this.entering = false; if (!held()) this.onLockFailed();
  }

  private async lock() {
    try {
      // Souris brute, sans l'accélération de Windows, quand le navigateur le permet
      await (this.el.requestPointerLock({ unadjustedMovement: true }) as unknown as Promise<void> | undefined);
    } catch {
      try { await (this.el.requestPointerLock() as unknown as Promise<void> | undefined); } catch { /* refusé : enter() s'en charge */ }
    }
  }
  /** Plein écran : Ctrl et W ne ferment plus l'onglet, seul Échap rend la main. */
  async fullscreen() {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await (navigator as unknown as { keyboard?: { lock?(k: string[]): Promise<void> } }).keyboard?.lock?.(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyC', 'KeyG', 'Space', 'Tab', 'ControlLeft']);
    } catch { /* refusé par le navigateur : le jeu reste en fenêtre */ }
  }
  release() { this.down.clear(); this.fire = this.aim = false; this.latch = 0; }
  held(k: string) { return this.down.has(k); }

  sample(): Cmd {
    const d = (k: string) => (this.down.has(k) ? 1 : 0);
    const buttons = this.latch | (d('jump') && Btn.Jump) | (d('crouch') && Btn.Crouch) | (d('walk') && Btn.Walk) | (d('reload') && Btn.Reload) | (d('smoke') && Btn.Smoke) | (this.fire ? Btn.Fire : 0) | (this.aim ? Btn.Aim : 0);
    this.latch = 0;
    return { yaw: this.yaw, pitch: this.pitch, fwd: d('fwd') - d('back'), side: d('right') - d('left'), buttons };
  }
}
