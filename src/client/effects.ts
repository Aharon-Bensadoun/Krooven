import * as THREE from 'three';
import type { Vec3 } from '../sim/types';
import { spot } from './textures';

const N_PART = 420, N_DECAL = 160, N_TRACER = 36, N_FLASH = 12, N_SHELL = 40;
const DUST: Record<string, [number, number, number]> = {
  bois: [0.5, 0.36, 0.22], rouge: [0.45, 0.35, 0.3], sarcelle: [0.35, 0.4, 0.4], acier: [0.4, 0.4, 0.42], ocre: [0.75, 0.55, 0.32], rose: [0.75, 0.5, 0.4], creme: [0.78, 0.7, 0.56], bleu: [0.55, 0.62, 0.66],
};
const METAL = new Set(['rouge', 'sarcelle', 'acier']);

/** Traçantes, éclats, impacts, douilles. Réserves fixes : rien n'est créé pendant la partie. */
export class Effects {
  readonly group = new THREE.Group();
  private pts: THREE.Points; private pPos = new Float32Array(N_PART * 3); private pCol = new Float32Array(N_PART * 4); private pSize = new Float32Array(N_PART);
  private pv = new Float32Array(N_PART * 3); private life = new Float32Array(N_PART); private max = new Float32Array(N_PART); private grow = new Float32Array(N_PART); private grav = new Float32Array(N_PART); private pn = 0;
  private decals: THREE.InstancedMesh; private dn = 0;
  private tracers: THREE.InstancedMesh; private tr = Array.from({ length: N_TRACER }, () => ({ a: new THREE.Vector3(), d: new THREE.Vector3(), len: 0, t: 9 })); private tn = 0;
  private flashes: THREE.InstancedMesh; private fl = Array.from({ length: N_FLASH }, () => ({ p: new THREE.Vector3(), t: 9, s: 1 })); private fn = 0;
  private shells: THREE.InstancedMesh; private sh = Array.from({ length: N_SHELL }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: 0, t: 9, g: 0 })); private sn = 0;
  private M = new THREE.Matrix4(); private q = new THREE.Quaternion(); private a = new THREE.Vector3(); private b = new THREE.Vector3(); private c = new THREE.Vector3(); private d = new THREE.Vector3();
  scale = { value: 600 };

  constructor() {
    const soft = spot((c, s) => { const g = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g.addColorStop(0, '#fff'); g.addColorStop(0.4, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(0, 0, s, s); });
    const g = new THREE.BufferGeometry();
    const dyn = (a: Float32Array, n: number) => new THREE.BufferAttribute(a, n).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', dyn(this.pPos, 3)); g.setAttribute('aCol', dyn(this.pCol, 4)); g.setAttribute('aSize', dyn(this.pSize, 1));
    this.pts = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uMap: { value: soft }, uScale: this.scale },
      vertexShader: 'attribute vec4 aCol; attribute float aSize; uniform float uScale; varying vec4 vC; void main() { vC = aCol; vec4 p = viewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * p; gl_PointSize = aSize * uScale / max(0.1, -p.z); }',
      fragmentShader: 'uniform sampler2D uMap; varying vec4 vC; void main() { float a = texture2D(uMap, gl_PointCoord).a * vC.a; if (a < 0.01) discard; gl_FragColor = vec4(vC.rgb, a); }',
    }));
    this.pts.frustumCulled = false; this.pts.renderOrder = 12;

    const hole = spot((c, s) => {
      const h = s / 2, g2 = c.createRadialGradient(h, h, 0, h, h, h); g2.addColorStop(0, 'rgba(8,7,6,1)'); g2.addColorStop(0.2, 'rgba(14,12,10,.95)'); g2.addColorStop(0.3, 'rgba(48,42,36,.6)'); g2.addColorStop(0.55, 'rgba(40,36,32,.22)'); g2.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g2; c.fillRect(0, 0, s, s); c.strokeStyle = 'rgba(15,12,10,.6)';
      for (let i = 0; i < 6; i++) { const a = i * 1.1; c.beginPath(); c.moveTo(h + Math.cos(a) * 6, h + Math.sin(a) * 6); c.lineTo(h + Math.cos(a + 0.2) * (12 + (i % 3) * 5), h + Math.sin(a + 0.2) * (12 + (i % 3) * 5)); c.stroke(); }
    });
    this.decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: hole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), N_DECAL);
    this.decals.renderOrder = 3;
    const line = spot((c, s) => { const g2 = c.createLinearGradient(0, 0, 0, s); g2.addColorStop(0, 'rgba(255,240,200,0)'); g2.addColorStop(0.5, 'rgba(255,240,200,1)'); g2.addColorStop(1, 'rgba(255,240,200,0)'); c.fillStyle = g2; c.fillRect(0, 0, s, s); }, 32);
    this.tracers = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: line, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, color: 0xffc070 }), N_TRACER);
    const glow = spot((c, s) => { const g2 = c.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); g2.addColorStop(0, 'rgba(255,250,220,1)'); g2.addColorStop(0.25, 'rgba(255,190,90,.8)'); g2.addColorStop(1, 'rgba(255,90,0,0)'); c.fillStyle = g2; c.fillRect(0, 0, s, s); });
    this.flashes = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glow, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), N_FLASH);
    this.shells = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.006, 0.006, 0.032, 6), new THREE.MeshLambertMaterial({ color: 0xd8a040, emissive: 0x4a3010 }), N_SHELL);
    for (const m of [this.decals, this.tracers, this.flashes, this.shells]) { m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.group.add(m); }
    this.tracers.renderOrder = 13; this.flashes.renderOrder = 14;
    this.group.add(this.pts);
  }

  /** Dessine une fois chaque effet, à vide : ses images partent sur la puce avant le premier tir. */
  prepare(draw: () => void) {
    const all = [this.decals, this.tracers, this.flashes, this.shells];
    for (const m of all) m.count = 1;
    draw(); for (const m of all) m.count = 0;
  }
  clear() { this.dn = 0; this.decals.count = 0; this.life.fill(0); this.tr.forEach((t) => (t.t = 9)); this.sh.forEach((s) => (s.t = 9)); }

  private part(p: Vec3, vx: number, vy: number, vz: number, col: readonly number[], alpha: number, size: number, life: number, grow: number, grav: number) {
    const i = this.pn; this.pn = (i + 1) % N_PART;
    this.pPos.set([p.x, p.y, p.z], i * 3); this.pv.set([vx, vy, vz], i * 3); this.pCol.set([col[0], col[1], col[2], alpha], i * 4);
    this.pSize[i] = size; this.life[i] = this.max[i] = life; this.grow[i] = grow; this.grav[i] = grav;
  }

  impact(p: Vec3, n: Vec3, mat: string, dim: number) {
    this.a.set(n.x, n.y, n.z); this.q.setFromUnitVectors(this.b.set(0, 0, 1), this.a);
    const s = METAL.has(mat) ? 0.07 : 0.09 + Math.random() * 0.035;
    this.M.compose(this.b.set(p.x + n.x * 0.006, p.y + n.y * 0.006, p.z + n.z * 0.006), this.q, this.c.set(s, s, s));
    this.decals.setMatrixAt(this.dn % N_DECAL, this.M); this.dn++; this.decals.count = Math.min(this.dn, N_DECAL); this.decals.instanceMatrix.needsUpdate = true;
    const c = (DUST[mat] ?? [0.6, 0.55, 0.47]).map((v) => v * (0.55 + dim * 0.6));
    for (let i = 0; i < 4; i++) this.part(p, n.x * (0.5 + i * 0.3) + rnd(0.35), n.y * (0.5 + i * 0.3) + rnd(0.35) + 0.15, n.z * (0.5 + i * 0.3) + rnd(0.35), c, 0.4, 0.09 + i * 0.03, 0.5 + Math.random() * 0.35, 0.65, 0.4);
    if (METAL.has(mat)) for (let i = 0; i < 6; i++) this.part(p, n.x * 3 + rnd(3), n.y * 3 + rnd(3), n.z * 3 + rnd(3), [1, 0.78, 0.35], 1, 0.022, 0.16 + Math.random() * 0.2, 0, 9);
    else for (let i = 0; i < 4; i++) this.part(p, n.x * 2 + rnd(1.6), n.y * 2 + rnd(1.6) + 0.8, n.z * 2 + rnd(1.6), c.map((v) => v * 0.7), 1, 0.026, 0.45, 0, 9.8);
  }

  hit(p: Vec3, d: Vec3, head: boolean) {
    for (let i = 0; i < (head ? 12 : 7); i++) this.part(p, d.x * 1.4 + rnd(1.1), d.y + rnd(1) + 0.5, d.z * 1.4 + rnd(1.1), [0.36, 0.03, 0.025], 0.75, 0.05 + Math.random() * 0.05, 0.28 + Math.random() * 0.2, 0.35, 4);
  }

  tracer(a: THREE.Vector3, to: Vec3) {
    const t = this.tr[this.tn++ % N_TRACER];
    t.a.copy(a); t.d.set(to.x - a.x, to.y - a.y, to.z - a.z); t.len = t.d.length(); if (t.len < 3) { t.t = 9; return; }
    t.d.divideScalar(t.len); t.t = 0;
  }
  muzzle(p: THREE.Vector3) { const f = this.fl[this.fn++ % N_FLASH]; f.p.copy(p); f.t = 0; f.s = 0.4 + Math.random() * 0.25; }
  smoke(p: Vec3) { this.part(p, rnd(0.15), 0.35, rnd(0.15), [0.7, 0.68, 0.66], 0.13, 0.05, 0.6, 0.35, -0.2); }
  /** Filet de fumée derrière le fumigène. */
  wisp(p: Vec3) { this.part(p, rnd(0.2), 0.3, rnd(0.2), [0.82, 0.8, 0.78], 0.3, 0.07, 0.7, 0.5, -0.3); }
  /** Bouffée d'ouverture du fumigène, au ras du sol. */
  pop(p: Vec3) { for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; this.part({ x: p.x, y: p.y + 0.15, z: p.z }, Math.cos(a) * 5, 0.8 + rnd(0.6), Math.sin(a) * 5, [0.86, 0.84, 0.82], 0.5, 0.35, 0.9, 1.6, -0.2); } }
  /** Gerbe d'eau. */
  splash(p: Vec3) { for (let i = 0; i < 14; i++) this.part(p, rnd(1.4), 3 + Math.random() * 2.4, rnd(1.4), [0.75, 0.85, 0.9], 0.8, 0.06, 0.7, 0.05, 11); }
  shell(p: THREE.Vector3, v: THREE.Vector3, ground: number) { const s = this.sh[this.sn++ % N_SHELL]; s.p.copy(p); s.v.copy(v); s.r.set(Math.random() * 6, Math.random() * 6, 0); s.w = 18 + Math.random() * 14; s.t = 0; s.g = ground + 0.008; }

  update(dt: number, cam: THREE.Camera) {
    for (let i = 0; i < N_PART; i++) {
      if (this.life[i] <= 0) { this.pSize[i] = 0; continue; }
      this.life[i] -= dt; const k = i * 3, drag = Math.exp(-dt * 2.2);
      this.pv[k + 1] -= this.grav[i] * dt;
      for (let j = 0; j < 3; j++) { this.pPos[k + j] += this.pv[k + j] * dt; this.pv[k + j] *= drag; }
      this.pSize[i] += this.grow[i] * dt; const f = this.life[i] / this.max[i];
      if (this.grow[i] > 0) this.pCol[i * 4 + 3] *= Math.exp(-dt * 3.2 * (1.3 - f)); if (f <= 0) this.pSize[i] = 0;
    }
    for (const a of ['position', 'aCol', 'aSize']) this.pts.geometry.attributes[a].needsUpdate = true;

    let n = 0;
    for (const t of this.tr) {
      if (t.t > 1) continue;
      t.t += dt; const head = Math.min(t.len, t.t * 260), tail = Math.max(0, head - 7); if (tail >= t.len - 0.5) { t.t = 9; continue; }
      const L = head - tail; if (L < 0.2) continue;
      this.a.copy(t.a).addScaledVector(t.d, (head + tail) / 2); this.b.subVectors(cam.position, this.a).cross(t.d).normalize(); this.c.crossVectors(t.d, this.b);
      const w = 0.018 + this.a.distanceTo(cam.position) * 0.0012;
      this.M.makeBasis(this.d.copy(t.d).multiplyScalar(L), this.b.multiplyScalar(w), this.c).setPosition(this.a);
      this.tracers.setMatrixAt(n++, this.M);
    }
    this.tracers.count = n; this.tracers.instanceMatrix.needsUpdate = true;
    n = 0;
    for (const f of this.fl) { if (f.t > 0.05) continue; f.t += dt; this.M.compose(f.p, cam.quaternion, this.c.setScalar(f.s)); this.flashes.setMatrixAt(n++, this.M); }
    this.flashes.count = n; this.flashes.instanceMatrix.needsUpdate = true;
    n = 0;
    for (const s of this.sh) {
      if (s.t > 6) continue; s.t += dt;
      if (s.w > 0) { s.v.y -= 9.8 * dt; s.p.addScaledVector(s.v, dt); s.r.x += s.w * dt; s.r.z += s.w * 0.6 * dt; if (s.p.y < s.g) { s.p.y = s.g; s.v.y *= -0.35; s.v.x *= 0.5; s.v.z *= 0.5; s.w *= 0.4; if (Math.abs(s.v.y) < 0.4) { s.w = 0; s.r.x = Math.PI / 2; } } }
      this.M.compose(s.p, this.q.setFromEuler(s.r), this.c.setScalar(1)); this.shells.setMatrixAt(n++, this.M);
    }
    this.shells.count = n; this.shells.instanceMatrix.needsUpdate = true;
  }
}
const rnd = (k: number) => (Math.random() * 2 - 1) * k;
