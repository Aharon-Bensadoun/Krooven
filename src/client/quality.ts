import type * as THREE from 'three';
import type { Stage } from './stage';

export type QualityMode = 'auto' | 'basse' | 'moyenne' | 'haute';
const FIXED: Record<Exclude<QualityMode, 'auto'>, number> = { basse: 0.6, moyenne: 0.8, haute: 1 };
/** Image la plus fine calculée : 1080p sur ordinateur, 720p au téléphone, où l'écran est petit et la puce modeste. */
const MAX_PIXELS = 1920 * 1080, MAX_PHONE = 1280 * 720;

/** Résolution interne ajustée en continu pour tenir 60 images par seconde. */
export class Quality {
  scale = 1;
  fps = 60;
  private acc = 0; private n = 0; private good = 0; private ceiling = 1; private cooldown = 2;
  /** Dernière baisse à juger, et durée pendant laquelle on n'en tente plus. */
  private tried: { avg: number; scale: number; ceiling: number; sum: number; n: number } | null = null; private hold = 0; private mean = 1 / 60;

  constructor(private renderer: THREE.WebGLRenderer, public mode: QualityMode, private stage: Stage, private phone = false) { this.setMode(mode); }

  setMode(m: QualityMode) { this.mode = m; this.scale = m === 'auto' ? (this.phone ? 0.8 : 0.9) : FIXED[m]; this.ceiling = 1; this.good = 0; this.cooldown = 1.5; this.tried = null; this.hold = 0; this.apply(); }

  /** Taille de rendu : jamais plus fine que l'écran, ni que l'équivalent 1080p en mode automatique. */
  apply() {
    const { w, h } = this.stage, max = this.phone ? MAX_PHONE : MAX_PIXELS;
    let pr = Math.min(window.devicePixelRatio, 2);
    const px = w * h * pr * pr; if (this.mode !== 'haute' && px > max) pr *= Math.sqrt(max / px);
    this.renderer.setPixelRatio(pr * this.scale); this.renderer.setSize(w, h, false);
  }

  frame(dt: number) {
    if (dt > 0.25) return; // onglet en arrière-plan
    this.acc += dt; this.n++;
    if (this.acc < 0.5) return;
    const avg = this.acc / this.n; this.fps = 1 / avg; this.acc = 0; this.n = 0;
    if (this.mode !== 'auto') return;
    if (this.cooldown > 0) { this.cooldown -= 0.5; return; }
    if (this.hold > 0) this.hold -= 0.5;
    this.mean += (avg - this.mean) * 0.4;
    const t = this.tried;
    if (t) {
      // On juge la baisse sur une seconde et demie, car une mesure isolée est trop bruitée
      t.sum += avg; if (++t.n < 3) return; this.tried = null; const got = t.sum / t.n; this.mean = got;
      if (got > 1 / 57 && got > t.avg * 0.98) { // rien gagné : c'est le calcul qui limite, pas l'image. On rend la netteté.
        this.scale = t.scale; this.ceiling = t.ceiling; this.hold = 10; this.cooldown = 1; this.apply(); return;
      }
    }
    if (avg > 1 / 54 && this.scale > 0.5 && this.hold <= 0) {
      this.tried = { avg: this.mean, scale: this.scale, ceiling: this.ceiling, sum: 0, n: 0 };
      this.ceiling = Math.max(0.5, this.scale - 0.02); // cette finesse ne tient pas : on ne la retente pas tout de suite
      this.scale = Math.max(0.5, this.scale * (avg > 1 / 42 ? 0.8 : 0.9)); this.good = 0; this.cooldown = 1; this.apply();
    } else if (avg < 1 / 58) {
      if (++this.good >= 8 && this.scale < this.ceiling - 0.01) { this.scale = Math.min(this.ceiling, this.scale + 0.07); this.good = 0; this.cooldown = 1; this.apply(); }
      if (this.good > 60) { this.ceiling = 1; this.good = 0; }
    } else this.good = 0;
  }
}
