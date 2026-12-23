import * as THREE from 'three';
import { clamp } from '../sim/math';
import type { Side } from '../sim/types';
import { frame, joint, rig, RIFLE, type Bone, type Models } from './models';
import { SUN_COLOR } from '../world/sky';
import { SUN_DIR } from './scenery';
import { spot } from './textures';

const ease = (a: number, b: number, x: number) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

type P3 = [number, number, number];
/** Prise de l'arme : poignets, direction des doigts et du pouce dans le repère du fusil ; épaules et coudes dans celui de la caméra. */
export const HOLD: { right: Record<'wrist' | 'fingers' | 'thumb' | 'shoulder' | 'pole', P3>; left: Record<'wrist' | 'fingers' | 'thumb' | 'shoulder' | 'pole', P3>; mag: P3; bolt: P3 } = {
  right: { wrist: [0.03, -0.05, 0.12], fingers: [-0.12, -0.3, -0.94], thumb: [-0.25, 0.94, -0.3], shoulder: [0.22, -0.36, 0.08], pole: [0.75, -0.65, 0.1] },
  left: { wrist: [-0.03, -0.068, -0.185], fingers: [0.24, 0.3, -0.92], thumb: [-0.88, 0.42, -0.2], shoulder: [-0.07, -0.33, -0.14], pole: [-0.7, -0.7, 0.1] },
  mag: [-0.062, -0.1, -0.05], bolt: [-0.1, -0.01, -0.0],
};

/** L'arme et les mains du joueur, dessinées par-dessus le monde avec leur propre angle de vue. */
export class Viewmodel {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(52, 1, 0.02, 5);
  private root = new THREE.Group();
  private gun = new THREE.Group();
  private mag: THREE.Mesh; private bolt: THREE.Mesh;
  /** Bras du personnage choisi : poignets et doigts suivent l'arme, les coudes sont calculés. */
  private arms: Record<Side, { mesh: THREE.SkinnedMesh; bones: Record<Bone, THREE.Bone> }>;
  private left = new THREE.Vector3(); private grab = 0; private pull = 0;
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3(); private f = new THREE.Vector3(); private t = new THREE.Vector3(); private p = new THREE.Vector3(); private u = new THREE.Vector3();
  private sun = new THREE.DirectionalLight(0xffffff, 0);
  private amb = new THREE.HemisphereLight(0xffffff, 0x554433, 1);
  private flash: THREE.Mesh;
  private mat: THREE.MeshStandardMaterial;
  private side: Side | null = null;
  private swayX = 0; private swayY = 0; private bob = 0; private bobAmt = 0; private land = 0; private landV = 0;
  private kick = 0; private kickV = 0; private rise = 0; private riseV = 0; private roll = 0;
  private flashT = 0; private draw = 0; private lit = 1; private boltT = 1;
  readonly muzzle = new THREE.Vector3();

  constructor(env: THREE.Texture, private models: Models) {
    this.mat = new THREE.MeshStandardMaterial({ map: models.rifle.map, normalMap: models.rifle.normalMap, roughness: 0.42, metalness: 0.22, envMap: env, envMapIntensity: 0.6 });
    this.mag = new THREE.Mesh(models.rifle.mag, this.mat); this.bolt = new THREE.Mesh(models.rifle.bolt, this.mat);
    this.gun.add(new THREE.Mesh(models.rifle.body, this.mat), this.mag, this.bolt);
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
    const arm = (side: Side) => {
      const s = models.arms[side], { skeleton, bones } = rig(s), mat = new THREE.MeshLambertMaterial({ map: s.map, normalMap: s.normalMap, side: THREE.DoubleSide }), mesh = new THREE.SkinnedMesh(s.near, mat);
      // Remonte les tons sombres : des gants noirs à contre-jour ne seraient qu'une tache
      mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = pow(diffuseColor.rgb, vec3(0.7));'); };
      mesh.bind(skeleton, new THREE.Matrix4()); mesh.matrixAutoUpdate = false; mesh.frustumCulled = false; mesh.visible = false; this.scene.add(mesh); return { mesh, bones };
    };
    this.arms = { corsaires: arm('corsaires'), vigie: arm('vigie') };
    this.scene.add(this.root, this.sun, this.sun.target, this.amb);
  }

  setSide(side: Side) {
    this.side = side;
    for (const s of ['corsaires', 'vigie'] as const) this.arms[s].mesh.visible = s === side;
  }

  /** Pose les deux bras sur l'arme. Tout est exprimé dans le repère de l'arme, puis de la caméra. */
  private poseArms() {
    if (!this.side) return;
    const { bones } = this.arms[this.side], J = this.models.arms[this.side].j, G = this.gun.matrixWorld;
    for (const s of [-1, 1] as const) {
      const C = s < 0 ? 'G' : 'D', E = J['epaule' + C], K = J['coude' + C], P = J['poignet' + C], { f, t } = this;
      if (s > 0) { this.b.set(...HOLD.right.wrist); f.set(...HOLD.right.fingers); t.set(...HOLD.right.thumb); this.a.set(...HOLD.right.shoulder); this.p.set(...HOLD.right.pole); }
      else {
        const L = HOLD.left; this.b.copy(this.left); this.a.set(...L.shoulder); this.p.set(...L.pole);
        f.set(...L.fingers).lerp(this.u.set(0.42, 0.62, -0.66), this.grab).lerp(this.u.set(0.75, 0.25, -0.6), this.pull);
        t.set(...L.thumb).lerp(this.u.set(-0.5, 0.62, -0.6), this.grab).lerp(this.u.set(-0.2, 0.95, 0.1), this.pull);
      }
      this.b.applyMatrix4(G); f.transformDirection(G); t.transformDirection(G);
      this.a.x += this.swayX * 0.4; this.a.y += this.land * 0.5;
      joint(this.a, this.b, E.distanceTo(K), K.distanceTo(P), this.p.normalize(), this.c);
      const back = this.p.negate();
      frame(bones[`bras${C}`].matrixWorld, this.a, this.c, back); frame(bones[`avantbras${C}`].matrixWorld, this.c, this.b, back);
      frame(bones[`main${C}`].matrixWorld, this.b, this.u.copy(this.b).add(f), t);
    }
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
    this.left.set(...HOLD.left.wrist); this.grab = this.pull = 0;
    let boltZ = this.boltT < 1 ? Math.sin(this.boltT * Math.PI) * 0.05 : 0;
    if (r >= 0) {
      const tilt = ease(0, 0.14, r) * (1 - ease(0.86, 1, r));
      this.gun.rotation.set(tilt * 0.3, tilt * 0.28, tilt * -0.42); this.gun.position.set(tilt * -0.035, tilt * 0.03, tilt * 0.02);
      const out = ease(0.2, 0.36, r) * (1 - ease(0.44, 0.6, r)), tap = Math.exp(-(((r - 0.61) / 0.02) ** 2));
      this.gun.position.y += tap * 0.012;
      this.mag.position.set(-0.03 * out, -0.3 * out, 0.05 * out); this.mag.rotation.x = out * 0.5;
      const grab = ease(0.08, 0.2, r) * (1 - ease(0.64, 0.72, r)), pull = ease(0.68, 0.76, r) * (1 - ease(0.88, 0.97, r));
      const slide = ease(0.765, 0.81, r) * (1 - ease(0.82, 0.845, r)); boltZ = slide * 0.075; this.grab = grab; this.pull = pull;
      // Du garde-main au chargeur, puis au levier d'armement
      this.left.lerp(this.u.set(...HOLD.mag).add(this.mag.position), grab).lerp(this.u.set(...HOLD.bolt).setZ(HOLD.bolt[2] + boltZ), pull);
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
    this.root.updateMatrixWorld(true); this.poseArms(); this.muzzle.copy(RIFLE.muzzle).applyMatrix4(this.gun.matrixWorld);
  }
}
