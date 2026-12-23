import * as THREE from 'three';
import { clamp, lerp } from '../sim/math';
import type { Side } from '../sim/types';
import { bodyParts, RIFLE } from './models';
import type { Scenery } from './scenery';

const MAX = 10;
type Part = 'torso' | 'hips' | 'head' | 'upperArm' | 'foreArm' | 'thigh' | 'shin';
const PER: Record<Part, number> = { torso: 1, hips: 1, head: 1, upperArm: 2, foreArm: 2, thigh: 2, shin: 2 };

export interface Pose {
  side: Side;
  x: number; y: number; z: number;
  yaw: number; pitch: number; crouch: number;
  vx: number; vz: number; grounded: boolean;
  /** Recul de l'arme (0..1), avancement du rechargement (-1 si aucun). */
  kick: number; reload: number;
  /** Secondes depuis la mort, ou -1 ; direction de la balle fatale. */
  dead: number; fallX: number; fallZ: number;
  visible: boolean;
}

interface Anim { phase: number; vx: number; vz: number }

/** Dessine tous les personnages en une vingtaine d'appels, animés par calcul (cinématique inverse). */
export class Characters {
  readonly group = new THREE.Group();
  private meshes = new Map<Side, Record<Part, THREE.InstancedMesh>>();
  private guns: THREE.InstancedMesh;
  private blobs: THREE.InstancedMesh;
  private amb = new Map<THREE.InstancedMesh, THREE.InstancedBufferAttribute>();
  private anim: Anim[] = Array.from({ length: MAX }, () => ({ phase: Math.random() * 6, vx: 0, vz: 0 }));
  private counts = new Map<THREE.InstancedMesh, number>();
  private light = new THREE.Color();
  /** Bouche du canon de chaque joueur, pour les traçantes et les flammes. */
  readonly muzzles = Array.from({ length: MAX }, () => new THREE.Vector3());

  // Objets de travail réutilisés : aucune allocation par image
  private R = new THREE.Matrix4(); private M = new THREE.Matrix4(); private T = new THREE.Matrix4(); private S = new THREE.Matrix4();
  private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private a = new THREE.Vector3(); private b = new THREE.Vector3(); private j = new THREE.Vector3();
  private ax = new THREE.Vector3(); private ay = new THREE.Vector3(); private az = new THREE.Vector3();
  private hip = new THREE.Vector3(); private neck = new THREE.Vector3(); private gunP = new THREE.Vector3();
  private sh = new THREE.Vector3(); private ha = new THREE.Vector3(); private pole = new THREE.Vector3();
  private torsoM = new THREE.Matrix4(); private aimM = new THREE.Matrix4();

  constructor(private scenery: Scenery) {
    const mat = () => scenery.patch(new THREE.MeshLambertMaterial({ vertexColors: true }), { instanced: true });
    const make = (g: THREE.BufferGeometry, n: number) => {
      const m = new THREE.InstancedMesh(g, mat(), n);
      const at = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      at.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aAmb', at);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; m.receiveShadow = true;
      this.amb.set(m, at); this.group.add(m);
      return m;
    };
    for (const side of ['corsaires', 'vigie'] as const) {
      const p = bodyParts(side), rec = {} as Record<Part, THREE.InstancedMesh>;
      for (const k of Object.keys(PER) as Part[]) rec[k] = make(p[k], 5 * PER[k]);
      this.meshes.set(side, rec);
    }
    this.guns = make(RIFLE.full(), MAX);
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d')!, gr = x.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,.75)'); gr.addColorStop(0.45, 'rgba(0,0,0,.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.15, 1.15).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MAX);
    this.blobs.frustumCulled = false; this.blobs.renderOrder = 2;
    this.group.add(this.blobs);
  }

  update(poses: readonly Pose[], dt: number, groundY: (i: number) => number) {
    for (const m of this.amb.keys()) this.counts.set(m, 0);
    let blobs = 0;
    poses.forEach((p, i) => {
      if (!p.visible) return;
      this.draw(p, i, dt);
      if (p.dead < 0 || p.dead > 0.5) {
        const g = groundY(i), k = clamp(1 - (p.y - g) * 0.6, 0.3, 1) * (p.dead > 0 ? 1.5 : 1);
        this.blobs.setMatrixAt(blobs++, this.M.makeScale(k, 1, k).setPosition(p.x, g + 0.015, p.z));
      }
    });
    this.blobs.count = blobs; this.blobs.instanceMatrix.needsUpdate = true;
    for (const [m, at] of this.amb) { m.count = this.counts.get(m)!; m.instanceMatrix.needsUpdate = true; at.needsUpdate = true; }
  }

  private put(m: THREE.InstancedMesh, mat: THREE.Matrix4) {
    const n = this.counts.get(m)!; this.counts.set(m, n + 1);
    m.setMatrixAt(n, this.T.multiplyMatrices(this.R, mat));
    this.amb.get(m)!.setXYZ(n, this.light.r, this.light.g, this.light.b);
  }

  /** Oriente une pièce de a vers b (axe Y), étirée à la distance, « avant » proche de -Z donné par fwd. */
  private segment(m: THREE.InstancedMesh, a: THREE.Vector3, b: THREE.Vector3, fwd: THREE.Vector3, stretch = true) {
    const len = this.ay.subVectors(b, a).length(); this.ay.divideScalar(len || 1);
    this.az.copy(fwd).negate().addScaledVector(this.ay, this.ay.dot(fwd)).normalize();
    this.ax.crossVectors(this.ay, this.az);
    if (stretch) this.ay.multiplyScalar(len);
    this.put(m, this.M.makeBasis(this.ax, this.ay, this.az).setPosition(a));
  }

  /** Coude ou genou entre deux points, plié vers « pole ». */
  private joint(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3) {
    const d = Math.min(a.distanceTo(b), l1 + l2 - 0.005), k = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
    this.ay.subVectors(b, a).normalize();
    this.az.copy(pole).addScaledVector(this.ay, -pole.dot(this.ay)).normalize();
    return out.copy(a).addScaledVector(this.ay, k).addScaledVector(this.az, h);
  }

  private draw(p: Pose, i: number, dt: number) {
    const P = this.meshes.get(p.side)!, an = this.anim[i];
    this.scenery.ambient(p.x, p.z, this.light);
    // Plancher de lumière : un adversaire à l'ombre doit rester lisible
    const lum = Math.max(this.light.r, this.light.g, this.light.b); if (lum < 0.34) this.light.multiplyScalar(0.34 / Math.max(lum, 0.02));

    const dying = p.dead >= 0, t = p.dead;
    const f = dying ? clamp(t / 0.55, 0, 1) : 0, fall = dying ? (f < 1 ? f * f * (1.12 - 0.12 * f) : 1) : 0;
    this.R.makeRotationY(p.yaw).setPosition(p.x, p.y, p.z);
    if (dying) {
      // Chute autour des pieds, dans le sens de la balle
      this.a.set(p.fallZ, 0, -p.fallX).normalize();
      this.S.makeRotationAxis(this.a, fall * 1.5); this.S.setPosition(p.x, p.y + fall * 0.12, p.z);
      this.R.makeRotationY(p.yaw); this.R.premultiply(this.S);
    }

    const cs = Math.cos(p.yaw), sn = Math.sin(p.yaw), sm = 1 - Math.exp(-dt * 12);
    an.vx += (p.vx - an.vx) * sm; an.vz += (p.vz - an.vz) * sm;
    const speed = Math.hypot(an.vx, an.vz), run = clamp(speed / 5.5, 0, 1) * (dying ? 1 - f : 1);
    an.phase += speed * dt * (p.crouch > 0.5 ? 2.7 : 2.05);
    // Vitesse dans le repère du corps : x à droite, z vers l'arrière
    const lx = speed > 0.1 ? (an.vx * cs - an.vz * sn) / speed : 0, lz = speed > 0.1 ? (an.vx * sn + an.vz * cs) / speed : -1;
    const c = p.crouch, air = p.grounded ? 0 : 1;
    const hipH = lerp(0.92, 0.5, c) - 0.035 * run + Math.abs(Math.sin(an.phase)) * 0.045 * run - fall * 0.05;
    this.hip.set(lx * 0.03 * run, hipH, 0.03 + c * 0.1 + lz * -0.02 * run);
    const eyeH = lerp(1.64, 1.14, c), nod = p.pitch * 0.5;
    this.neck.set(0, eyeH - 0.13, 0.02 - Math.sin(nod) * -0.05 - 0.02 * run);

    const fwd = this.pole.set(0, 0, -1);
    // Jambes
    const knee = this.j;
    for (let s = -1; s <= 1; s += 2) {
      const ph = an.phase + (s > 0 ? Math.PI : 0), st = 0.36 * run, lift = Math.max(0, Math.sin(ph)) * 0.2 * run;
      this.a.set(s * 0.1 + this.hip.x, hipH - 0.02, this.hip.z);
      this.b.set(s * 0.14 + lx * Math.cos(ph) * st, 0.09 + lift + air * (0.16 + s * 0.05), s * 0.13 * (1 - run) * -1 + lz * Math.cos(ph) * st + air * 0.1 + c * 0.12 * s);
      if (dying) { this.b.x += s * 0.1 * f; this.b.z += (s > 0 ? -0.12 : 0.05) * f; }
      this.joint(this.a, this.b, 0.45, 0.45, fwd.set(s * 0.18, 0.1, -1).normalize(), knee);
      this.segment(P.thigh, this.a, knee, fwd.set(0, 0, -1)); this.segment(P.shin, knee, this.b, fwd.set(s * 0.12, -0.05, -1));
    }
    // Bassin, torse
    fwd.set(0, 0, -1);
    this.M.makeRotationY(lx * -0.18 * run).setPosition(this.hip); this.put(P.hips, this.M);
    this.ay.subVectors(this.neck, this.hip).normalize();
    this.az.set(0, 0, 1).addScaledVector(this.ay, -this.ay.z).normalize(); this.ax.crossVectors(this.ay, this.az);
    const tl = this.neck.distanceTo(this.hip) / 0.56;
    this.torsoM.makeBasis(this.ax, this.ay, this.az).scale(this.a.set(1, clamp(tl, 0.7, 1.12), 1)).setPosition(this.hip);
    this.put(P.torso, this.torsoM);
    // Tête dans l'axe du regard
    this.q.setFromEuler(this.e.set(p.pitch * 0.85 - (dying ? f * 0.5 : 0), 0, dying ? f * 0.4 : 0));
    this.M.makeRotationFromQuaternion(this.q).setPosition(0, eyeH + 0.02, -0.03); this.put(P.head, this.M);

    // Arme dans l'axe de visée, puis bras posés dessus
    this.q.setFromEuler(this.e.set(p.pitch, 0, 0));
    this.gunP.set(0.11, -0.19, -0.24 + p.kick * 0.05).applyQuaternion(this.q); this.gunP.y += eyeH;
    const relax = dying ? f : 0;
    this.gunP.y -= relax * 0.5; this.gunP.z -= relax * 0.15;
    const re = p.reload >= 0 ? Math.sin(Math.min(1, p.reload) * Math.PI) : 0;
    this.q.setFromEuler(this.e.set(p.pitch + re * 0.35 - relax * 0.9 + p.kick * 0.03, relax * 0.7 + 0.02, re * 0.5));
    this.aimM.makeRotationFromQuaternion(this.q).setPosition(this.gunP); this.put(this.guns, this.aimM);
    this.muzzles[i].copy(RIFLE.muzzle).applyMatrix4(this.aimM).applyMatrix4(this.R);
    for (let s = -1; s <= 1; s += 2) {
      this.sh.set(s * 0.2, 0.44, 0).applyMatrix4(this.torsoM);
      if (s > 0) this.ha.set(0.0, -0.05, 0.05); else this.ha.set(-0.01, -0.0 - re * 0.2, -0.3 + re * 0.2);
      this.ha.applyMatrix4(this.aimM);
      if (dying) this.ha.lerp(this.a.set(s * 0.55, hipH + 0.25, -0.15), f * 0.85);
      this.joint(this.sh, this.ha, 0.3, 0.29, fwd.set(s * 0.55, -1, 0.25).normalize(), knee);
      this.segment(P.upperArm, this.sh, knee, fwd.set(0, 0, -1)); this.segment(P.foreArm, knee, this.ha, fwd.set(0, 1, -0.3));
    }
  }
}
