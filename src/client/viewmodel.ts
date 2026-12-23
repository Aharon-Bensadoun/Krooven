import * as THREE from 'three';
import { clamp, lerp } from '../sim/math';
import type { Side } from '../sim/types';
import { hand, RIFLE, sleeve } from './models';
import { SUN_COLOR } from '../world/sky';
import { SUN_DIR } from './scenery';
import { spot } from './textures';

const ease = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** L'arme et les mains du joueur, dessinées par-dessus le monde avec leur propre angle de vue. */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.02, 5);
  private root = new THREE.Group();
  private gun = new THREE.Group();
  private mag: THREE.Mesh; private bolt: THREE.Mesh;
  private left = new THREE.Group(); private right = new THREE.Group();
  private sun = new THREE.DirectionalLight(0xffffff, 0);
  private amb = new THREE.HemisphereLight(0xffffff, 0x554433, 1);
  private flash: THREE.Mesh;
  private mat: THREE.MeshStandardMaterial;
  private side: Side | null = null;
  private swayX = 0; private swayY = 0; private bob = 0; private bobAmt = 0; private land = 0; private landV = 0;
  private kick = 0; private kickV = 0; private rise = 0; private riseV = 0; private roll = 0;
  private flashT = 0; private draw = 0; private lit = 1; private boltT = 1;
  readonly muzzle = new THREE.Vector3();

  constructor(env: THREE.Texture) {
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0.3, envMap: env, envMapIntensity: 0.6 });
    this.mag = new THREE.Mesh(RIFLE.mag(), this.mat); this.bolt = new THREE.Mesh(RIFLE.bolt(), this.mat);
    this.gun.add(new THREE.Mesh(RIFLE.body(), this.mat), this.mag, this.bolt);
    this.root.add(this.gun);
    const star = spot((c, s) => {
      const h = s / 2; c.translate(h, h);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, h); g.addColorStop(0, 'rgba(255,250,225,1)'); g.addColorStop(0.18, 'rgba(255,205,110,.9)'); g.addColorStop(0.5, 'rgba(255,120,30,.28)'); g.addColorStop(1, 'rgba(255,80,0,0)');
      c.fillStyle = g; c.beginPath();
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, r = i % 2 ? h * 0.3 : h * (0.7 + (i % 4) * 0.1); c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      c.fill();
    }, 128);
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({ map: star, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.flash.position.copy(RIFLE.muzzle).z -= 0.05; this.flash.visible = false; this.gun.add(this.flash);
    this.gun.add(this.left, this.right);
    this.scene.add(this.root, this.sun, this.sun.target, this.amb);
  }

  setSide(side: Side) {
    if (side === this.side) return;
    this.side = side;
    for (const g of [this.left, this.right]) { for (const m of g.children) (m as THREE.Mesh).geometry.dispose(); g.clear(); }
    const rough = new THREE.MeshLambertMaterial({ vertexColors: true });
    const hr = new THREE.Mesh(hand(side, false), rough); hr.rotation.x = 0.3; this.right.add(hr);
    const sr = new THREE.Mesh(sleeve(side), rough); sr.position.set(0.03, -0.012, 0.045); sr.rotation.set(0.5, 0.22, 0); this.right.add(sr);
    const hl = new THREE.Mesh(hand(side, true), rough); this.left.add(hl);
    const sl = new THREE.Mesh(sleeve(side), rough); sl.position.set(-0.036, -0.03, 0.03); sl.rotation.set(0.72, -0.42, 0); this.left.add(sl);
    this.right.position.set(0, -0.045, 0.03);
  }

  equip() { this.draw = 0; this.kick = this.rise = 0; }
  shot() { this.kickV += 1.25; this.riseV += 0.62; this.roll = (Math.random() - 0.5) * 0.05; this.flashT = 0.045; this.flash.rotation.z = Math.random() * 6; this.flash.scale.setScalar(0.75 + Math.random() * 0.55); this.boltT = 0; }
  landed(v: number) { this.landV -= clamp(v * 0.035, 0.05, 0.4); }

  update(o: { dt: number; mx: number; my: number; speed: number; grounded: boolean; crouch: number; reload: number; aspect: number; view: THREE.Quaternion; ambient: THREE.Color; sunlit: boolean }) {
    const { dt } = o;
    this.camera.aspect = o.aspect; this.camera.updateProjectionMatrix();
    const s = 1 - Math.exp(-dt * 11);
    this.swayX += (clamp(-o.mx * 0.0011, -0.045, 0.045) - this.swayX) * s; this.swayY += (clamp(o.my * 0.0011, -0.035, 0.035) - this.swayY) * s;
    const run = o.grounded ? clamp(o.speed / 5.5, 0, 1) : 0;
    this.bobAmt += (run - this.bobAmt) * (1 - Math.exp(-dt * 9)); this.bob += dt * (5 + o.speed * 1.15);
    // Ressorts : recul, relèvement, atterrissage
    const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.kickV += (-260 * this.kick - 24 * this.kickV) * h; this.kick += this.kickV * h;
      this.riseV += (-190 * this.rise - 20 * this.riseV) * h; this.rise += this.riseV * h;
      this.landV += (-140 * this.land - 17 * this.landV) * h; this.land += this.landV * h;
    }
    this.roll *= Math.exp(-dt * 12); this.draw = Math.min(1, this.draw + dt * 2.4); this.boltT = Math.min(1, this.boltT + dt / 0.075);
    const up = 1 - ease(0, 1, this.draw), bx = Math.sin(this.bob) * 0.011 * this.bobAmt, by = -Math.abs(Math.cos(this.bob)) * 0.012 * this.bobAmt + Math.sin(performance.now() * 0.0013) * 0.0014;

    this.root.position.set(0.135 + bx + this.swayX * 0.6 - o.crouch * 0.012, -0.165 + by + this.swayY * 0.5 + this.land - up * 0.22 + o.crouch * 0.008, -0.37 + this.kick * 0.95);
    this.root.rotation.set(this.rise * 0.9 + this.swayY * 0.8 - up * 0.9 + this.land * 0.6, this.swayX * 0.9 + 0.012, this.roll + this.swayX * 0.7 + bx * 1.4 - this.bobAmt * 0.015);

    // Rechargement : on incline, on retire, on enfonce, on arme la culasse
    const r = o.reload;
    this.gun.rotation.set(0, 0, 0); this.gun.position.set(0, 0, 0); this.mag.position.set(0, 0, 0); this.mag.rotation.set(0, 0, 0); this.mag.visible = true;
    this.left.position.set(-0.004, 0.022, -0.31); this.left.rotation.set(0, 0, 0);
    let boltZ = this.boltT < 1 ? Math.sin(this.boltT * Math.PI) * 0.05 : 0;
    if (r >= 0) {
      const tilt = ease(0, 0.14, r) * (1 - ease(0.86, 1, r));
      this.gun.rotation.set(tilt * 0.3, tilt * 0.28, tilt * -0.42); this.gun.position.set(tilt * -0.035, tilt * 0.03, tilt * 0.02);
      const out = ease(0.2, 0.36, r) * (1 - ease(0.44, 0.6, r)), tap = Math.exp(-(((r - 0.61) / 0.02) ** 2));
      this.gun.position.y += tap * 0.012;
      this.mag.position.set(-0.03 * out, -0.3 * out, 0.05 * out); this.mag.rotation.x = out * 0.5;
      const grab = ease(0.08, 0.2, r) * (1 - ease(0.64, 0.72, r)), pull = ease(0.68, 0.76, r) * (1 - ease(0.88, 0.97, r));
      const L = this.left.position;
      L.x = lerp(L.x, this.mag.position.x - 0.006, grab); L.y = lerp(L.y, -0.115 + this.mag.position.y, grab); L.z = lerp(L.z, -0.14 + this.mag.position.z, grab);
      const slide = ease(0.765, 0.81, r) * (1 - ease(0.82, 0.845, r)); boltZ = slide * 0.075;
      L.x = lerp(L.x, -0.045, pull); L.y = lerp(L.y, 0.045, pull); L.z = lerp(L.z, -0.115 + boltZ, pull); this.left.rotation.set(pull * 0.35, 0, pull * 0.25);
    }
    this.bolt.position.z = boltZ;

    this.flashT -= dt; this.flash.visible = this.flashT > 0;
    // Éclairage repris du monde : soleil masqué à l'ombre, ambiance locale, lueur du tir
    this.lit += ((o.sunlit ? 1 : 0) - this.lit) * (1 - Math.exp(-dt * 9));
    this.sun.color.setRGB(...SUN_COLOR); this.sun.intensity = Math.PI * 0.62 * this.lit;
    const q = o.view.clone().invert(); this.sun.position.copy(SUN_DIR).applyQuaternion(q);
    const f = this.flashT > 0 ? 0.32 : 0;
    const lum = Math.max(o.ambient.r, o.ambient.g, o.ambient.b); if (lum < 0.3) o.ambient.multiplyScalar(0.3 / Math.max(lum, 0.02));
    this.amb.color.setRGB(o.ambient.r + f, o.ambient.g + f * 0.7, o.ambient.b + f * 0.35); this.amb.groundColor.copy(this.amb.color).multiplyScalar(0.45); this.amb.intensity = Math.PI * 1.05;
    this.amb.position.set(0, 1, 0).applyQuaternion(q);
    this.mat.envMapIntensity = 0.08 + 0.2 * clamp(o.ambient.g * 1.4, 0, 1);
    this.root.updateMatrixWorld(true); this.muzzle.copy(RIFLE.muzzle).applyMatrix4(this.gun.matrixWorld);
  }
}
