import * as THREE from 'three';
import { clamp, lerp } from '../sim/math';
import type { Side } from '../sim/types';
import { forearm, frame, joint, rig, RIFLE, type Bone, type Models } from './models';
import { SUN_DIR, type Scenery } from './scenery';

const MAX = 10;
/** Un peu plus grand que nature : les yeux restent à hauteur de visée une fois les genoux fléchis. */
const SIZE = 1.04;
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
  /** Ombre au soleil dessinée même si le corps ne l'est pas : c'est ainsi que le joueur voit la sienne. */
  cast?: boolean;
}

interface Body { near: THREE.SkinnedMesh; far: THREE.SkinnedMesh; cast: THREE.SkinnedMesh; bones: Record<Bone, THREE.Bone>; amb: { value: THREE.Color }; ground: { value: number } }

interface Anim { phase: number; vx: number; vz: number; lean: number }

/**
 * Ombre portée au soleil : la silhouette est écrasée sur le sol, dans l'axe des rayons. Elle n'assombrit que ce qui est au soleil,
 * et chaque point du sol une seule fois, grâce au pochoir.
 */
function shadowMaterial(ground: { value: number }, skinned: boolean): THREE.ShadowMaterial {
  const m = new THREE.ShadowMaterial({ color: 0x0b1026, opacity: 0.66, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, stencilWrite: true, stencilRef: 1, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp, side: THREE.DoubleSide });
  m.customProgramCacheKey = () => `krooven-ombre${skinned ? 's' : 'i'}`;
  m.onBeforeCompile = (s) => {
    s.uniforms.uSol = ground;
    const fall = (p: string) => !skinned ? '' : `${p}.xyz -= vec3(${SUN_DIR.toArray().map((v) => v.toFixed(5)).join(', ')}) * ((${p}.y - uSol) / ${SUN_DIR.y.toFixed(5)});`;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uSol;').replace('#include <project_vertex>', `${fall('transformed')} transformedNormal = normalMatrix * vec3(0.0, 1.0, 0.0);\n#include <project_vertex>`);
    s.fragmentShader = s.fragmentShader.replace('( 1.0 - getShadowMask() )', 'getShadowMask()');
  };
  return m;
}

/** Dessine tous les personnages. L'animation est calculée : jambes selon la distance parcourue, bras posés sur l'arme. */
export class Characters {
  readonly group = new THREE.Group();
  private bodies: Record<Side, Body[]>;
  private guns: { mesh: THREE.InstancedMesh; amb: THREE.InstancedBufferAttribute; n: number }[];
  private blobs: THREE.InstancedMesh;
  private gunCast: THREE.InstancedMesh; private flat = new THREE.Matrix4();
  private anim: Anim[] = Array.from({ length: MAX }, () => ({ phase: Math.random() * 6, vx: 0, vz: 0, lean: 0 }));
  /** Ombres des personnages au soleil ; `reaches` dit si le soleil atteint un point. */
  casting = true; castReach = 45; reaches: ((x: number, y: number, z: number) => boolean) | null = null;
  private inSun = new Array<boolean>(MAX).fill(true); private turn = 0;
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
      const mat = scenery.patch(new THREE.MeshLambertMaterial({ map: m.map, normalMap: m.normalMap, side: THREE.DoubleSide }), { skinned: amb });
      const { skeleton, bones } = rig(m), sphere = new THREE.Sphere(V(), 1.6);
      const [near, far] = [m.near, m.far].map((g) => {
        const mesh = new THREE.SkinnedMesh(g, mat); mesh.bind(skeleton, new THREE.Matrix4());
        mesh.matrixAutoUpdate = false; mesh.receiveShadow = true; mesh.visible = false; mesh.boundingSphere = sphere; this.group.add(mesh); return mesh;
      });
      const ground = { value: 0 }, cast = new THREE.SkinnedMesh(m.far, shadowMaterial(ground, true)); cast.bind(skeleton, new THREE.Matrix4());
      cast.matrixAutoUpdate = false; cast.receiveShadow = true; cast.visible = false; cast.boundingSphere = new THREE.Sphere(V(), 2.4); cast.renderOrder = 1; this.group.add(cast);
      return { near, far, cast, amb, bones, ground };
    };
    this.bodies = { corsaires: Array.from({ length: 5 }, () => make('corsaires')), vigie: Array.from({ length: 5 }, () => make('vigie')) };

    const { rifle } = models, gunMat = scenery.patch(new THREE.MeshLambertMaterial({ map: rifle.map, normalMap: rifle.normalMap }), { instanced: true });
    this.guns = [rifle.near, rifle.far].map((g) => {
      const mesh = new THREE.InstancedMesh(g, gunMat, MAX), amb = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aAmb', amb); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.receiveShadow = true; this.group.add(mesh);
      return { mesh, amb, n: 0 };
    });

    this.gunCast = new THREE.InstancedMesh(rifle.far, shadowMaterial({ value: 0 }, false), MAX); this.gunCast.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.gunCast.frustumCulled = false; this.gunCast.receiveShadow = true; this.gunCast.renderOrder = 1; this.group.add(this.gunCast);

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
    const used = { corsaires: 0, vigie: 0 }; let blobs = 0; this.turn++; for (const g of this.guns) g.n = 0; this.gunCast.count = 0;
    for (const s of ['corsaires', 'vigie'] as const) for (const b of this.bodies[s]) b.near.visible = b.far.visible = b.cast.visible = false;
    poses.forEach((p, i) => {
      if (!p.visible && !p.cast) return;
      // Un coéquipier qui traverse la caméra n'est pas dessiné : on ne verrait que l'intérieur de sa tête
      if (eye && p.visible && p.dead < 0 && Math.hypot(p.x - eye.x, p.z - eye.z) < 0.5 && Math.abs(p.y + 1 - eye.y) < 1.2) return;
      const g = groundY(i), near = !eye || Math.hypot(p.x - eye.x, p.y + 1 - eye.y, p.z - eye.z) < range, body = this.bodies[p.side][used[p.side]++];
      if (p.visible) (near ? body.near : body.far).visible = true; const lit = this.casting && this.sunny(p, i, eye); body.cast.visible = lit; body.ground.value = g + 0.012;
      body.cast.boundingSphere!.center.set(p.x - SUN_DIR.x * 1.7, g + 0.2, p.z - SUN_DIR.z * 1.7); this.draw(p, i, dt, body, g, near, lit);
      const k = clamp(1 - (p.y - g) * 0.6, 0.3, 1);
      this.blobs.setMatrixAt(blobs++, this.M.makeScale(k, 1, k).setPosition(p.x, g + 0.015, p.z));
    });
    this.gunCast.instanceMatrix.needsUpdate = true; this.blobs.count = blobs; this.blobs.instanceMatrix.needsUpdate = true;
    for (const g of this.guns) { g.mesh.count = g.n; g.mesh.instanceMatrix.needsUpdate = true; g.amb.needsUpdate = true; }
  }

  /** Tête, taille ou pieds au soleil ? Demandé pour deux personnages par image, à tour de rôle : cela suffit à l'œil. */
  private sunny(p: Pose, i: number, eye?: THREE.Vector3): boolean {
    if (!this.reaches || (eye && Math.hypot(p.x - eye.x, p.z - eye.z) > this.castReach)) return false;
    if ((i + this.turn) % 5 === 0) this.inSun[i] = [0.15, 0.9, 1.6].some((h) => this.reaches!(p.x, p.y + h, p.z));
    return this.inSun[i];
  }

  private draw(p: Pose, i: number, dt: number, body: Body, ground: number, near: boolean, lit: boolean) {
    const J = this.models[p.side].j, an = this.anim[i], B = body.bones, L = this.light;
    this.scenery.ambient(p.x, p.z, L);
    // Plancher de lumière : un adversaire à l'ombre doit rester lisible
    const lum = Math.max(L.r, L.g, L.b); if (lum < 0.55) L.multiplyScalar(0.55 / Math.max(lum, 0.02));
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
    this.neck.set(0.012, eye - (J.tete.y - J.cou.y) * SIZE + bob - limp * 0.02, -0.055);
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
      joint(this.a, this.b, l1, l2, this.pole.set(s * (0.22 + c * 0.35 + limp * 0.3) + Math.sin(hipYaw) * -0.4, 0.08, -1).normalize(), this.j);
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
      joint(this.a, this.b, E.distanceTo(K) * SIZE, K.distanceTo(P) * SIZE, (s > 0 ? this.pole.set(0.7, -0.8, 0.25) : this.pole.set(-0.42, -1, 0.05)).normalize(), this.j);
      const back = this.pole.negate();
      set(`bras${C}`, frame(this.M, this.a, this.j, back, SIZE)); set(`avantbras${C}`, forearm(this.M, J, C, this.j, this.b, back, fingers, thumb, SIZE));
      set(`main${C}`, frame(this.M, this.b, this.u.copy(this.b).add(fingers), thumb, SIZE));
    }

    // L'arme échappe des mains et tombe à plat
    if (dying) {
      const d = clamp(t / 0.5, 0, 1), y0 = p.y + 1.3 * (1 - d * d), side = 0.35 * d;
      this.q.setFromEuler(this.e.set(p.pitch * (1 - d), p.yaw + d * (0.9 + i * 0.7), d * 1.5));
      this.M.makeRotationFromQuaternion(this.q).setPosition(p.x - Math.sin(p.yaw) * 0.4 + cs * side, Math.max(ground + 0.03, y0), p.z - Math.cos(p.yaw) * 0.4 - sn * side);
    } else this.M.multiplyMatrices(this.R, this.gunM);
    if (p.visible) { const gun = this.guns[near ? 0 : 1], n = gun.n++; gun.mesh.setMatrixAt(n, this.M); gun.amb.setXYZ(n, L.r, L.g, L.b); }
    if (lit) { // même écrasement que la silhouette, écrit ici dans la matrice de l'arme
      const kx = -SUN_DIR.x / SUN_DIR.y, kz = -SUN_DIR.z / SUN_DIR.y, y = ground + 0.012;
      this.flat.set(1, kx, 0, -kx * y, 0, 0, 0, y, 0, kz, 1, -kz * y, 0, 0, 0, 1); this.gunCast.setMatrixAt(this.gunCast.count++, this.flat.multiply(this.M));
    }
  }
}
