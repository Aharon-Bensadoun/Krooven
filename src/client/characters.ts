import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clamp, lerp } from '../sim/math';
import type { Side } from '../sim/types';
import { RIFLE } from './models';
import type { Scenery } from './scenery';

const MAX = 10;
/** Un peu plus grand que nature : les yeux restent à hauteur de visée une fois les genoux fléchis. */
const SIZE = 1.04;
const EYES = 1.65;
const BONES = ['bassin', 'torse', 'tete', 'brasG', 'avantbrasG', 'mainG', 'cuisseG', 'tibiaG', 'piedG', 'brasD', 'avantbrasD', 'mainD', 'cuisseD', 'tibiaD', 'piedD'] as const;
type Bone = (typeof BONES)[number];
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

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

interface Model { near: THREE.BufferGeometry; far: THREE.BufferGeometry; map: THREE.Texture; normalMap: THREE.Texture | null; order: Bone[]; inverses: THREE.Matrix4[]; j: Record<string, THREE.Vector3> }
export type Models = Record<Side, Model>;
interface Body { near: THREE.SkinnedMesh; far: THREE.SkinnedMesh; bones: Record<Bone, THREE.Bone>; amb: { value: THREE.Color } }

/** Repère d'un os : Y de a vers b, -Z du côté de « fwd ». */
function frame(out: THREE.Matrix4, a: THREE.Vector3, b: THREE.Vector3, fwd: THREE.Vector3, size = 1) {
  fy.subVectors(b, a).normalize(); fz.copy(fwd).negate(); fz.addScaledVector(fy, -fz.dot(fy)).normalize(); fx.crossVectors(fy, fz);
  return out.makeBasis(fx.multiplyScalar(size), fy.multiplyScalar(size), fz.multiplyScalar(size)).setPosition(a);
}
const fx = V(), fy = V(), fz = V();
const FWD = V(0, 0, -1), ELBOW = { G: V(0.25, 0, -1), D: V(-0.25, 0, -1) };

/** Charge les deux personnages et mémorise leur posture de repos. */
export async function loadModels(anisotropy: number): Promise<Models> {
  const loader = new GLTFLoader();
  const one = async (name: string): Promise<Model> => {
    const g = await loader.loadAsync(`./perso/${name}.glb`);
    const meshes: THREE.SkinnedMesh[] = []; let raw: Record<string, number[]> | null = null;
    g.scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); if (o.userData.articulations) raw = o.userData.articulations; });
    const [m, light] = meshes.sort((a, b) => b.geometry.index!.count - a.geometry.index!.count); if (!light || !raw) throw new Error(`Personnage incomplet : ${name}`);
    const j: Record<string, THREE.Vector3> = {}; for (const [k, v] of Object.entries(raw as Record<string, number[]>)) j[k] = V(...(v as [number, number, number]));
    const mat = m.material as THREE.MeshStandardMaterial;
    for (const t of [mat.map, mat.normalMap]) if (t) t.anisotropy = anisotropy;
    const order = m.skeleton.bones.map((b) => b.name as Bone), at = (p: THREE.Vector3) => new THREE.Matrix4().setPosition(p);
    const rest = (b: Bone): THREE.Matrix4 => {
      const M = new THREE.Matrix4(), c = b.slice(-1) as 'G' | 'D';
      switch (b.slice(0, -1)) {
        case 'bras': return frame(M, j['epaule' + c], j['coude' + c], ELBOW[c]);
        case 'avantbras': return frame(M, j['coude' + c], j['poignet' + c], ELBOW[c]);
        case 'main': return frame(M, j['poignet' + c], j['main' + c], FWD);
        case 'cuisse': return frame(M, j['hanche' + c], j['genou' + c], FWD);
        case 'tibia': return frame(M, j['genou' + c], j['cheville' + c], FWD);
        case 'pied': return at(j['cheville' + c]);
      }
      return at(b === 'bassin' ? j.bassin : b === 'torse' ? j.taille : j.cou);
    };
    return { near: m.geometry, far: light.geometry, map: mat.map!, normalMap: mat.normalMap, order, inverses: order.map((b) => rest(b).invert()), j };
  };
  const [corsaires, vigie] = await Promise.all([one('corsaire'), one('vigie')]);
  return { corsaires, vigie };
}

interface Anim { phase: number; vx: number; vz: number; lean: number }

/** Dessine tous les personnages. L'animation est calculée : jambes selon la distance parcourue, bras posés sur l'arme. */
export class Characters {
  readonly group = new THREE.Group();
  private bodies: Record<Side, Body[]>;
  private guns: { mesh: THREE.InstancedMesh; amb: THREE.InstancedBufferAttribute; n: number }[];
  private blobs: THREE.InstancedMesh;
  private anim: Anim[] = Array.from({ length: MAX }, () => ({ phase: Math.random() * 6, vx: 0, vz: 0, lean: 0 }));
  /** Bouche du canon de chaque joueur, pour les traçantes et les flammes. */
  readonly muzzles = Array.from({ length: MAX }, () => V());

  // Objets de travail réutilisés : aucune allocation par image
  private light = new THREE.Color();
  private R = new THREE.Matrix4(); private M = new THREE.Matrix4(); private S = new THREE.Matrix4(); private gunM = new THREE.Matrix4(); private chest = new THREE.Matrix4(); private pelvis = new THREE.Matrix4();
  private q = new THREE.Quaternion(); private q2 = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private a = V(); private b = V(); private j = V(); private t = V(); private u = V(); private w = V(); private pole = V();
  private neck = V(); private waist = V(); private hips = V();

  constructor(private scenery: Scenery, private models: Models) {
    const make = (side: Side): Body => {
      const m = models[side], amb = { value: new THREE.Color() };
      const mat = scenery.patch(new THREE.MeshLambertMaterial({ map: m.map, normalMap: m.normalMap }), { skinned: amb });
      const list = m.order.map((n) => { const b = new THREE.Bone(); b.name = n; b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; });
      const skeleton = new THREE.Skeleton(list, m.inverses), sphere = new THREE.Sphere(V(), 1.6);
      const [near, far] = [m.near, m.far].map((g) => {
        const mesh = new THREE.SkinnedMesh(g, mat); mesh.bind(skeleton, new THREE.Matrix4());
        mesh.matrixAutoUpdate = false; mesh.receiveShadow = true; mesh.visible = false; mesh.boundingSphere = sphere; this.group.add(mesh); return mesh;
      });
      return { near, far, amb, bones: Object.fromEntries(list.map((b) => [b.name, b])) as Record<Bone, THREE.Bone> };
    };
    this.bodies = { corsaires: Array.from({ length: 5 }, () => make('corsaires')), vigie: Array.from({ length: 5 }, () => make('vigie')) };

    const gunMat = scenery.patch(new THREE.MeshLambertMaterial({ vertexColors: true }), { instanced: true });
    this.guns = [true, false].map((fin) => {
      const g = RIFLE.full(fin), mesh = new THREE.InstancedMesh(g, gunMat, MAX), amb = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aAmb', amb); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.receiveShadow = true; this.group.add(mesh);
      return { mesh, amb, n: 0 };
    });

    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d')!, gr = x.createRadialGradient(32, 32, 2, 32, 32, 32);
    gr.addColorStop(0, 'rgba(0,0,0,.7)'); gr.addColorStop(0.45, 'rgba(0,0,0,.36)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), MAX);
    this.blobs.frustumCulled = false; this.blobs.renderOrder = 2;
    this.group.add(this.blobs);
  }

  /** `eye` : position de la caméra, pour choisir la version fine ou légère de chaque personnage. */
  update(poses: readonly Pose[], dt: number, groundY: (i: number) => number, eye?: THREE.Vector3, range = 16) {
    const used = { corsaires: 0, vigie: 0 }; let blobs = 0; for (const g of this.guns) g.n = 0;
    for (const s of ['corsaires', 'vigie'] as const) for (const b of this.bodies[s]) b.near.visible = b.far.visible = false;
    poses.forEach((p, i) => {
      if (!p.visible) return;
      const g = groundY(i), near = !eye || Math.hypot(p.x - eye.x, p.y + 1 - eye.y, p.z - eye.z) < range, body = this.bodies[p.side][used[p.side]++];
      (near ? body.near : body.far).visible = true; this.draw(p, i, dt, body, g, near);
      const k = clamp(1 - (p.y - g) * 0.6, 0.3, 1);
      this.blobs.setMatrixAt(blobs++, this.M.makeScale(k, 1, k).setPosition(p.x, g + 0.015, p.z));
    });
    this.blobs.count = blobs; this.blobs.instanceMatrix.needsUpdate = true;
    for (const g of this.guns) { g.mesh.count = g.n; g.mesh.instanceMatrix.needsUpdate = true; g.amb.needsUpdate = true; }
  }

  /** Coude ou genou entre deux points, plié vers « pole ». Rapproche b si le membre est trop court. */
  private joint(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3) {
    const u = this.u.subVectors(b, a), full = u.length(), d = clamp(full, Math.abs(l1 - l2) + 0.01, (l1 + l2) * 0.998); u.divideScalar(full || 1);
    b.copy(a).addScaledVector(u, d);
    const k = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
    this.w.copy(pole).addScaledVector(u, -pole.dot(u)).normalize();
    return out.copy(a).addScaledVector(u, k).addScaledVector(this.w, h);
  }

  private draw(p: Pose, i: number, dt: number, body: Body, ground: number, near: boolean) {
    const J = this.models[p.side].j, an = this.anim[i], B = body.bones, L = this.light;
    this.scenery.ambient(p.x, p.z, L);
    // Plancher de lumière : un adversaire à l'ombre doit rester lisible
    const lum = Math.max(L.r, L.g, L.b); if (lum < 0.42) L.multiplyScalar(0.42 / Math.max(lum, 0.02));
    body.amb.value.copy(L); body.near.boundingSphere!.center.set(p.x, p.y + 0.9, p.z);
    const set = (b: Bone, local: THREE.Matrix4) => { B[b].matrixWorld.multiplyMatrices(this.R, local); };

    const dying = p.dead >= 0, t = p.dead;
    // Les genoux lâchent, puis le corps bascule dans le sens de la balle
    const buckle = dying ? clamp(t / 0.32, 0, 1) : 0, f = dying ? clamp((t - 0.08) / 0.62, 0, 1) : 0, fall = f * f * (3 - 2 * f), limp = dying ? clamp(t / 0.4, 0, 1) : 0;
    let yaw = p.yaw;
    if (dying) { // le corps se tourne pour finir sur le dos ou sur le ventre, jamais sur la tranche
      let d = Math.atan2(-p.fallX, -p.fallZ) - yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) > Math.PI / 2) d -= Math.sign(d) * Math.PI;
      yaw += d * fall;
    }
    this.R.makeRotationY(yaw);
    if (dying) { this.a.set(p.fallZ, 0, -p.fallX).normalize(); this.R.premultiply(this.S.makeRotationAxis(this.a, fall * 1.5)); }
    this.R.setPosition(p.x, p.y + fall * 0.13, p.z);

    const cs = Math.cos(p.yaw), sn = Math.sin(p.yaw), sm = 1 - Math.exp(-dt * 12);
    an.vx += (p.vx - an.vx) * sm; an.vz += (p.vz - an.vz) * sm;
    const speed = Math.hypot(an.vx, an.vz), run = clamp(speed / 5.5, 0, 1) * (1 - limp), c = clamp(p.crouch + buckle * 0.45 * (1 - fall * 0.8), 0, 1), air = p.grounded || dying ? 0 : 1;
    an.phase += speed * dt * (c > 0.5 ? 3.3 : 2.5);
    // Déplacement dans le repère du corps : x à droite, z vers l'arrière
    const lx = speed > 0.1 ? (an.vx * cs - an.vz * sn) / speed : 0, lz = speed > 0.1 ? (an.vx * sn + an.vz * cs) / speed : -1;

    // Colonne : des yeux vers le bassin, pour que la tête reste exactement là où l'on vise
    const lean = 0.17 + run * 0.13 * Math.max(0, -lz) + c * 0.34 - limp * 0.15, eye = lerp(1.64, 1.14, c), bob = Math.cos(an.phase * 2) * 0.022 * run;
    const twist = lerp(-0.5, -0.15, limp), hipYaw = lerp(-0.3, 0, limp) * (1 - run * 0.5) - lx * 0.45 * run * (lz > 0.3 ? -1 : 1), roll = -lx * 0.07 * run;
    this.neck.set(0.012, eye - (EYES - J.cou.y) * SIZE + bob - limp * 0.02, -0.055);
    this.q.setFromEuler(this.e.set(-lean - p.pitch * -0.25, twist + Math.sin(an.phase) * 0.07 * run, roll));
    this.t.subVectors(J.cou, J.taille).multiplyScalar(SIZE).applyQuaternion(this.q); this.waist.copy(this.neck).sub(this.t);
    this.chest.makeRotationFromQuaternion(this.q).scale(this.t.setScalar(SIZE)).setPosition(this.waist); set('torse', this.chest);
    this.q.setFromEuler(this.e.set(-lean * 0.45, hipYaw - Math.sin(an.phase) * 0.12 * run, roll * 0.5 + Math.sin(an.phase) * 0.05 * run));
    this.t.subVectors(J.taille, J.bassin).multiplyScalar(SIZE).applyQuaternion(this.q); this.hips.copy(this.waist).sub(this.t);
    this.pelvis.makeRotationFromQuaternion(this.q).scale(this.t.setScalar(SIZE)).setPosition(this.hips); set('bassin', this.pelvis);
    this.q.setFromEuler(this.e.set(p.pitch * 0.8 * (1 - limp) - limp * 0.35, limp * 0.4, -0.1 + limp * 0.25));
    set('tete', this.M.makeRotationFromQuaternion(this.q).scale(this.t.setScalar(SIZE)).setPosition(this.neck));

    // Jambes : appui au sol pendant une partie du cycle, puis retour en l'air
    const duty = lerp(0.55, 0.42, run), st = 0.44 * Math.min(1, run * 1.5) * (c > 0.5 ? 0.7 : 1), ankle = J.chevilleG.y * SIZE;
    for (const s of [-1, 1] as const) {
      const C = s < 0 ? 'G' : 'D', H = J['hanche' + C], K = J['genou' + C], A = J['cheville' + C];
      const cyc = (((an.phase / (Math.PI * 2) + (s > 0 ? 0.5 : 0)) % 1) + 1) % 1, stance = cyc < duty, k = stance ? cyc / duty : (cyc - duty) / (1 - duty), sw = k * k * (3 - 2 * k);
      const along = (stance ? 1 - 2 * k : -1 + 2 * sw) * st, lift = stance ? 0 : Math.sin(Math.pow(k, 0.8) * Math.PI) * (0.07 + 0.22 * run) * Math.min(1, run * 3);
      // Talon qui décolle en fin d'appui, pointe relevée à la pose
      const toe = (stance ? -Math.pow(k, 4) * 0.75 : lerp(-0.95, 0.22, Math.min(1, k * 1.25))) * Math.min(1, run * 1.6) * Math.max(0.25, -lz) - air * 0.5 - limp * 0.7;
      this.a.subVectors(H, J.bassin).applyMatrix4(this.pelvis);
      const still = 1 - Math.min(1, run * 2.5);
      this.b.set(s * lerp(0.15, 0.085, run) + lx * along, ankle + lift + Math.max(0, -toe) * 0.1 * (1 - limp) + air * (0.2 + s * 0.07) + limp * (s > 0 ? 0.12 : 0.02), s * 0.17 * still * (1 - limp) + lz * along + air * (0.12 + s * 0.12) + c * 0.13 * s + - limp * (s > 0 ? 0.02 : 0.08));
      const l1 = H.distanceTo(K) * SIZE, l2 = K.distanceTo(A) * SIZE;
      this.joint(this.a, this.b, l1, l2, this.pole.set(s * (0.22 + c * 0.35 + limp * 0.3) + Math.sin(hipYaw) * -0.4, 0.08, -1).normalize(), this.j);
      const kneeF = this.pole; set(`cuisse${C}`, frame(this.M, this.a, this.j, kneeF, SIZE)); set(`tibia${C}`, frame(this.M, this.j, this.b, kneeF, SIZE));
      this.q.setFromEuler(this.e.set(toe, hipYaw * 0.7 - s * (0.12 + c * 0.2), 0)); set(`pied${C}`, this.M.makeRotationFromQuaternion(this.q).scale(this.t.setScalar(SIZE)).setPosition(this.b));
    }

    // Arme dans l'axe du regard, épaulée à droite
    const re = p.reload >= 0 ? Math.min(1, p.reload) : 0, tilt = p.reload >= 0 ? Math.sin(Math.min(1, re * 1.15) * Math.PI) : 0, hop = bob * 0.5;
    this.q2.setFromEuler(this.e.set(p.pitch, 0, 0)); this.a.set(0.085, -0.135, -0.375 + p.kick * 0.045).applyQuaternion(this.q2); this.a.y += eye + hop;
    this.a.y -= tilt * 0.06;
    this.q.setFromEuler(this.e.set(p.pitch + tilt * 0.32 + p.kick * 0.035, 0.02 + tilt * 0.25, tilt * 0.45));
    this.gunM.makeRotationFromQuaternion(this.q).setPosition(this.a);
    this.muzzles[i].copy(RIFLE.muzzle).applyMatrix4(this.gunM).applyMatrix4(this.R);

    for (const s of [-1, 1] as const) {
      const C = s < 0 ? 'G' : 'D', E = J['epaule' + C], K = J['coude' + C], P = J['poignet' + C];
      this.a.subVectors(E, J.taille).applyMatrix4(this.chest);
      // Doigts et pouce dans le repère de l'arme
      const fingers = this.t, thumb = this.neck;
      if (s > 0) { this.b.set(0.022, -0.03, 0.1); fingers.set(-0.1, -0.35, -0.94); thumb.set(-0.25, 0.94, -0.35); }
      else {
        this.b.set(-0.05, -0.04, -0.17); fingers.set(0.42, 0.28, -0.86); thumb.set(-0.85, 0.3, -0.35);
        // Rechargement : la main descend au chargeur, le tire, puis revient
        const g = clamp(re * 7, 0, 1) * (1 - clamp((re - 0.72) * 5, 0, 1)), down = clamp((re - 0.18) * 7, 0, 1) * (1 - clamp((re - 0.42) * 5, 0, 1));
        this.b.lerp(this.u.set(-0.035, -0.17 - down * 0.24, -0.09 + down * 0.14), g); fingers.lerp(this.u.set(0.35, 0.75, -0.5), g); thumb.lerp(this.u.set(-0.6, 0.4, -0.6), g);
      }
      this.b.applyMatrix4(this.gunM); fingers.transformDirection(this.gunM); thumb.transformDirection(this.gunM);
      if (limp) { this.b.lerp(this.u.copy(this.a).add(this.w.set(s * 0.33, -0.2 + fall * 0.32, -0.12)), limp); fingers.lerp(this.u.set(s * 0.8, -0.35, -0.3), limp).normalize(); thumb.lerp(this.u.set(0, 0.5, -0.8), limp).normalize(); }
      if (fall) { // une fois au sol, la main repose par terre à côté du corps
        this.u.copy(this.a).applyMatrix4(this.R); this.w.set(s * 0.32, s > 0 ? 0.24 : -0.2, 0).transformDirection(this.R); this.w.y = 0; this.u.addScaledVector(this.w.normalize(), 0.42); this.u.y = ground + 0.06;
        this.b.lerp(this.u.applyMatrix4(this.S.copy(this.R).invert()), fall);
      }
      this.joint(this.a, this.b, E.distanceTo(K) * SIZE, K.distanceTo(P) * SIZE, (s > 0 ? this.pole.set(0.7, -0.8, 0.25) : this.pole.set(-0.42, -1, 0.05)).normalize(), this.j);
      const back = this.pole.negate();
      set(`bras${C}`, frame(this.M, this.a, this.j, back, SIZE)); set(`avantbras${C}`, frame(this.M, this.j, this.b, back, SIZE));
      set(`main${C}`, frame(this.M, this.b, this.u.copy(this.b).add(fingers), thumb, SIZE));
    }

    // L'arme échappe des mains et tombe à plat
    const gun = this.guns[near ? 0 : 1], n = gun.n++;
    if (dying) {
      const d = clamp(t / 0.5, 0, 1), y0 = p.y + 1.3 * (1 - d * d), side = 0.35 * d;
      this.q.setFromEuler(this.e.set(p.pitch * (1 - d), p.yaw + d * (0.9 + i * 0.7), d * 1.5));
      this.M.makeRotationFromQuaternion(this.q).setPosition(p.x - Math.sin(p.yaw) * 0.4 + cs * side, Math.max(ground + 0.03, y0), p.z - Math.cos(p.yaw) * 0.4 - sn * side);
    } else this.M.multiplyMatrices(this.R, this.gunM);
    gun.mesh.setMatrixAt(n, this.M); gun.amb.setXYZ(n, L.r, L.g, L.b);
  }
}
