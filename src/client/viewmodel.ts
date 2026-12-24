import * as THREE from 'three';
import { clamp, lerp } from '../sim/math';
import { SMOKE } from '../sim/smoke';
import type { Side } from '../sim/types';
import { RIFLE, type Models } from './models';
import { SUN_COLOR } from '../world/sky';
import { SUN_DIR } from './scenery';
import { canister } from './smoke';
import { spot } from './textures';

const ease = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

type P3 = [number, number, number];
interface Grip { at: P3; along: P3; arm: P3 }
/** Prises, dans le repère du fusil : centre du poing, ce qu'il serre (côté pouce) et d'où vient l'avant-bras. */
export const HOLD: Record<'right' | 'left' | 'mag' | 'bolt' | 'toss', Grip> = {
  right: { at: [-0.002, -0.075, 0.03], along: [0, 0.93, -0.37], arm: [0.3, 0, 1] },
  left: { at: [-0.002, 0.036, -0.29], along: [0, 0.03, -1], arm: [-0.75, -0.66, 0] },
  mag: { at: [-0.002, -0.13, -0.085], along: [0, 0.95, 0.3], arm: [-0.75, 0, 0.6] },
  bolt: { at: [-0.012, 0.045, -0.08], along: [0.05, 0.1, -1], arm: [-0.78, -0.62, 0.1] },
  // Fumigène : repère de la vue, l'avant-bras vient du bas de l'écran
  toss: { at: [-0.31, 0.07, -0.08], along: [0.74, 0.2, -0.64], arm: [-0.4, -0.88, 0.2] },
};
const gX = new THREE.Vector3(), gY = new THREE.Vector3(), gZ = new THREE.Vector3(), gM = new THREE.Matrix4();
const turnOf = (g: Grip) => { gY.set(...g.along).normalize(); gX.set(...g.arm); gX.addScaledVector(gY, -gX.dot(gY)).normalize(); gZ.crossVectors(gX, gY); return new THREE.Quaternion().setFromRotationMatrix(gM.makeBasis(gX, gY, gZ)); };

/** Centre de la lunette à point, dans le repère du fusil. */
const OPTIC = new THREE.Vector3(-0.003, 0.13, -0.075);

/** Petit viseur à point : un cadre arrondi posé sur le dessus du fusil, avec une vitre à peine teintée. */
function optic(env: THREE.Texture) {
  const g = new THREE.Group(), frameMat = new THREE.MeshStandardMaterial({ color: 0x23272c, roughness: 0.5, metalness: 0.35, envMap: env, envMapIntensity: 0.7 }), trim = new THREE.MeshStandardMaterial({ color: 0xe08a3a, roughness: 0.55, metalness: 0.1, envMap: env, envMapIntensity: 0.5 });
  const round = <T extends THREE.Path>(p: T, w: number, h: number, r: number): T => { p.moveTo(-w + r, -h); p.lineTo(w - r, -h); p.quadraticCurveTo(w, -h, w, -h + r); p.lineTo(w, h - r); p.quadraticCurveTo(w, h, w - r, h); p.lineTo(-w + r, h); p.quadraticCurveTo(-w, h, -w, h - r); p.lineTo(-w, -h + r); p.quadraticCurveTo(-w, -h, -w + r, -h); return p; };
  const solid = (s: THREE.Shape, depth: number, bevel: number) => new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 10 }).translate(0, 0, -depth / 2);
  const ring = round(new THREE.Shape(), 0.0315, 0.0275, 0.0135); ring.holes.push(round(new THREE.Path(), 0.0295, 0.0255, 0.0118));
  const put = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
  put(solid(ring, 0.018, 0.0011), frameMat, 0, 0, 0);
  put(solid(round(new THREE.Shape(), 0.0115, 0.005, 0.003), 0.052, 0.002), frameMat, 0, -0.0345, 0.002);
  put(solid(round(new THREE.Shape(), 0.0155, 0.0028, 0.002), 0.04, 0.0015), frameMat, 0, -0.0425, 0.002);
  put(new THREE.CylinderGeometry(0.005, 0.005, 0.005, 20).rotateZ(Math.PI / 2), trim, 0.0155, -0.0345, 0.004);
  const glass = put(new THREE.PlaneGeometry(0.059, 0.051), new THREE.MeshBasicMaterial({ color: 0x7fd6d0, transparent: true, opacity: 0.07, depthWrite: false }), 0, 0, -0.008); glass.renderOrder = 4;
  g.position.copy(OPTIC); return g;
}

/** L'arme et les mains du joueur, dessinées par-dessus le monde avec leur propre angle de vue. */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.02, 5);
  private root = new THREE.Group();
  private gun = new THREE.Group();
  private mag: THREE.Mesh; private bolt: THREE.Mesh;
  /** Mains du personnage choisi, posées dans le repère du fusil. */
  private hands: Record<Side, { right: THREE.Mesh; left: THREE.Mesh }>;
  private turns = { left: turnOf(HOLD.left), mag: turnOf(HOLD.mag), bolt: turnOf(HOLD.bolt), toss: turnOf(HOLD.toss) };
  private lie = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...HOLD.toss.along).normalize());
  private inv = new THREE.Quaternion();
  private u = new THREE.Vector3();
  private sun = new THREE.DirectionalLight(0xffffff, 0);
  private amb = new THREE.HemisphereLight(0xffffff, 0x554433, 1);
  private flash: THREE.Mesh; private dot: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private mat: THREE.MeshStandardMaterial;
  private can = new THREE.Mesh(canister(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  private side: Side | null = null;
  private swayX = 0; private swayY = 0; private bob = 0; private bobAmt = 0; private land = 0; private landV = 0;
  private kick = 0; private kickV = 0; private rise = 0; private riseV = 0; private roll = 0;
  private flashT = 0; private draw = 0; private lit = 1; private boltT = 1;
  readonly muzzle = new THREE.Vector3();

  constructor(env: THREE.Texture, models: Models) {
    this.mat = new THREE.MeshStandardMaterial({ map: models.rifle.map, normalMap: models.rifle.normalMap, roughness: 0.42, metalness: 0.22, envMap: env, envMapIntensity: 0.6 });
    this.mag = new THREE.Mesh(models.rifle.mag, this.mat); this.bolt = new THREE.Mesh(models.rifle.bolt, this.mat);
    this.gun.add(new THREE.Mesh(models.rifle.body, this.mat), this.mag, this.bolt, optic(env));
    // Le point reste au centre exact de l'écran, là où partent les balles, même quand l'arme bouge autour
    const red = spot((c, s) => { const h = s / 2, g = c.createRadialGradient(h, h, 0, h, h, h); g.addColorStop(0, 'rgba(255,120,90,1)'); g.addColorStop(0.12, 'rgba(255,40,25,1)'); g.addColorStop(0.27, 'rgba(255,24,14,1)'); g.addColorStop(0.34, 'rgba(255,30,20,.35)'); g.addColorStop(0.55, 'rgba(255,30,20,.12)'); g.addColorStop(1, 'rgba(255,30,20,0)'); c.fillStyle = g; c.fillRect(0, 0, s, s); });
    this.dot = new THREE.Mesh(new THREE.PlaneGeometry(0.062, 0.062), new THREE.MeshBasicMaterial({ map: red, transparent: true, depthWrite: false, toneMapped: false }));
    this.dot.position.set(0, 0, -2.4); this.dot.renderOrder = 6; this.dot.visible = false; this.scene.add(this.dot);
    this.root.add(this.gun); this.can.visible = false; this.gun.add(this.can);
    const star = spot((c, s) => {
      const h = s / 2; c.translate(h, h);
      const g = c.createRadialGradient(0, 0, 0, 0, 0, h); g.addColorStop(0, 'rgba(255,250,225,1)'); g.addColorStop(0.18, 'rgba(255,205,110,.9)'); g.addColorStop(0.5, 'rgba(255,120,30,.28)'); g.addColorStop(1, 'rgba(255,80,0,0)');
      c.fillStyle = g; c.beginPath();
      for (let i = 0; i < 14; i++) { const a = (i / 14) * Math.PI * 2, r = i % 2 ? h * 0.3 : h * (0.7 + (i % 4) * 0.1); c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      c.fill();
    }, 128);
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3), new THREE.MeshBasicMaterial({ map: star, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.flash.position.copy(RIFLE.muzzle).z -= 0.05; this.flash.visible = false; this.gun.add(this.flash);
    const pair = (side: Side) => {
      const h = models.hands[side], mat = new THREE.MeshLambertMaterial({ map: h.map, normalMap: h.normalMap, side: THREE.DoubleSide });
      // Remonte les tons sombres : des gants noirs à contre-jour ne seraient qu'une tache
      mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = pow(diffuseColor.rgb, vec3(0.8));'); };
      const right = new THREE.Mesh(h.right, mat), left = new THREE.Mesh(h.left, mat); right.visible = left.visible = false; this.gun.add(right, left);
      right.position.set(...HOLD.right.at); right.quaternion.copy(turnOf(HOLD.right)); return { right, left };
    };
    this.hands = { corsaires: pair('corsaires'), vigie: pair('vigie') };
    this.scene.add(this.root, this.sun, this.sun.target, this.amb);
  }

  setSide(side: Side) {
    this.side = side;
    for (const s of ['corsaires', 'vigie'] as const) this.hands[s].right.visible = this.hands[s].left.visible = s === side;
  }

  equip() { this.draw = 0; this.kick = this.rise = 0; }
  shot() { this.kickV += 1.25; this.riseV += 0.62; this.roll = (Math.random() - 0.5) * 0.05; this.flashT = 0.045; this.flash.rotation.z = Math.random() * 6; this.flash.scale.setScalar(0.75 + Math.random() * 0.55); this.boltT = 0; }
  landed(v: number) { this.landV -= clamp(v * 0.035, 0.05, 0.4); }

  update(o: { dt: number; mx: number; my: number; speed: number; grounded: boolean; crouch: number; aim: number; reload: number; toss: number; aspect: number; view: THREE.Quaternion; ambient: THREE.Color; sunlit: boolean }) {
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

    // De la hanche à l'épaule : en visée, la lunette vient se placer devant l'œil et tout bouge beaucoup moins
    const A = o.aim * o.aim * (3 - 2 * o.aim), arc = Math.sin(A * Math.PI) * 0.012;
    this.root.position.set(
      lerp(0.135 + bx + this.swayX * 0.6 - o.crouch * 0.012, -OPTIC.x + bx * 0.1 + this.swayX * 0.1, A),
      lerp(-0.165 + by + this.swayY * 0.5 + this.land + o.crouch * 0.008, -OPTIC.y + by * 0.1 + this.swayY * 0.08 + this.land * 0.25, A) - up * 0.22 - arc,
      lerp(-0.37 + this.kick * 0.95, -0.125 + this.kick * 0.4, A));
    this.root.rotation.set(lerp(this.rise * 0.9 + this.swayY * 0.8 + this.land * 0.6, this.rise * 0.1, A) - up * 0.9, lerp(this.swayX * 0.9 + 0.012, this.swayX * 0.12, A), lerp(this.roll + this.swayX * 0.7 + bx * 1.4 - this.bobAmt * 0.015, this.roll * 0.3 + this.swayX * 0.25, A));
    this.dot.material.opacity = ease(0.6, 0.95, o.aim); this.dot.visible = o.aim > 0.6;

    // Rechargement : on incline, on retire, on enfonce, on arme la culasse
    const r = o.reload;
    this.gun.rotation.set(0, 0, 0); this.gun.position.set(0, 0, 0); this.mag.position.set(0, 0, 0); this.mag.rotation.set(0, 0, 0); this.mag.visible = true;
    const left = this.hands[this.side ?? 'corsaires'].left; left.position.set(...HOLD.left.at); left.quaternion.copy(this.turns.left);
    let boltZ = this.boltT < 1 ? Math.sin(this.boltT * Math.PI) * 0.05 : 0;
    if (r >= 0) {
      const tilt = ease(0, 0.14, r) * (1 - ease(0.86, 1, r));
      this.gun.rotation.set(tilt * 0.3, tilt * 0.28, tilt * -0.42); this.gun.position.set(tilt * -0.035, tilt * 0.03, tilt * 0.02);
      const out = ease(0.2, 0.36, r) * (1 - ease(0.44, 0.6, r)), tap = Math.exp(-(((r - 0.61) / 0.02) ** 2));
      this.gun.position.y += tap * 0.012;
      this.mag.position.set(-0.03 * out, -0.3 * out, 0.05 * out); this.mag.rotation.x = out * 0.5;
      const grab = ease(0.08, 0.2, r) * (1 - ease(0.64, 0.72, r)), pull = ease(0.68, 0.76, r) * (1 - ease(0.88, 0.97, r));
      const slide = ease(0.765, 0.81, r) * (1 - ease(0.82, 0.845, r)); boltZ = slide * 0.075;
      // Du garde-main au chargeur, puis au levier d'armement
      left.position.lerp(this.u.set(...HOLD.mag.at).add(this.mag.position), grab).lerp(this.u.set(...HOLD.bolt.at).setZ(HOLD.bolt.at[2] + boltZ), pull);
      left.quaternion.slerp(this.turns.mag, grab).slerp(this.turns.bolt, pull);
    }
    this.bolt.position.z = boltZ;

    // Fumigène : la main gauche arme derrière l'épaule, lance, puis revient au garde-main
    const t = o.toss, let_go = SMOKE.windup / SMOKE.busy; this.can.visible = t >= 0 && t < let_go;
    if (t >= 0) {
      const off = ease(0, 0.12, t) * (1 - ease(0.7, 1, t)), back = ease(0.02, 0.2, t) * (1 - ease(0.22, let_go, t)), fwd = ease(0.22, let_go + 0.02, t) * (1 - ease(let_go + 0.04, 0.72, t));
      this.gun.position.set(off * 0.05, off * -0.07, off * 0.04); this.gun.rotation.set(off * 0.12, off * -0.2, off * -0.45); this.gun.updateMatrix();
      const [x, y, z] = HOLD.toss.at; this.inv.copy(this.gun.quaternion).invert();
      this.u.set(x - 0.03 * back + 0.13 * fwd, y + 0.03 * back + 0.05 * fwd - (1 - off) * 0.2, z + 0.1 * back - 0.14 * fwd).sub(this.gun.position).applyQuaternion(this.inv);
      left.position.lerp(this.u, off); left.quaternion.slerp(this.can.quaternion.copy(this.inv).multiply(this.turns.toss), off);
      this.can.position.copy(left.position); this.can.quaternion.copy(this.inv).multiply(this.lie);
    }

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
