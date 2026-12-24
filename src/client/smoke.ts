import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Level } from '../sim/level';
import { DT } from '../sim/sim';
import { cloudState, puffAt, SMOKE, type Cloud, type Puff, type SmokeField } from '../sim/smoke';
import { SUN, SUN_COLOR } from '../world/sky';
import { FOG_PARS, type Scenery } from './scenery';

const MAX = 8 * SMOKE.puffs, HOLES = 10;
const f3 = (v: { x: number; y: number; z: number } | readonly number[]) => (Array.isArray(v) ? v : [(v as { x: number }).x, (v as { y: number }).y, (v as { z: number }).z]).map((n: number) => n.toFixed(5)).join(', ');

/** Corps métallique du fumigène, bandes comprises. Hauteur 14 cm. */
export function canister() {
  const part = (r: number, h: number, y: number, c: number) => {
    const g = new THREE.CylinderGeometry(r, r, h, 14).translate(0, y, 0).deleteAttribute('uv'), k = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) k.toArray(a, i * 3);
    return g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  };
  return mergeGeometries([part(0.031, 0.1, 0, 0x3f6f74), part(0.0325, 0.018, 0.026, 0xf0a04a), part(0.0325, 0.008, -0.045, 0x24343c), part(0.02, 0.02, 0.06, 0xb9b4a8), part(0.012, 0.012, 0.074, 0x24343c)]);
}

/** Dessine les nuages : des boules bourgeonnantes, opaques, donc légères pour la puce graphique et nettes comme un dessin. */
export class SmokeView {
  readonly group = new THREE.Group();
  private geo = new THREE.InstancedBufferGeometry();
  private ball = new Float32Array(MAX * 4); private light = new Float32Array(MAX * 4);
  private mesh: THREE.Mesh; private veil: THREE.Mesh; private cans: THREE.InstancedMesh;
  private time = { value: 0 }; private holeN = { value: 0 };
  private holeA = Array.from({ length: HOLES }, () => new THREE.Vector4()); private holeD = Array.from({ length: HOLES }, () => new THREE.Vector3());
  private veilK = { value: 0 }; private veilC = { value: new THREE.Color() };
  private lights = new Map<number, Float32Array>();
  private col = new THREE.Color(); private M = new THREE.Matrix4(); private Q = new THREE.Quaternion(); private E = new THREE.Euler(); private P = new THREE.Vector3(); private one = new THREE.Vector3(1, 1, 1);

  constructor(private level: Level, private scenery: Scenery, detail: number) {
    const ico = mergeVertices(new THREE.IcosahedronGeometry(1, detail).deleteAttribute('uv').deleteAttribute('normal'));
    this.geo.setAttribute('position', ico.attributes.position); this.geo.setIndex(ico.index); this.geo.instanceCount = 0;
    this.geo.setAttribute('aBall', new THREE.InstancedBufferAttribute(this.ball, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aLight', new THREE.InstancedBufferAttribute(this.light, 4).setUsage(THREE.DynamicDrawUsage));
    // Douze bosses, une par sommet d'icosaèdre : leurs creux dessinent les volutes
    const g = (1 + Math.sqrt(5)) / 2, l = Math.hypot(1, g), dirs = [[0, 1, g], [0, 1, -g], [1, g, 0], [1, -g, 0], [g, 0, 1], [-g, 0, 1]].map((d) => d.map((n) => n / l));
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { t: this.time, uN: this.holeN, uA: { value: this.holeA }, uD: { value: this.holeD } },
      vertexShader: /* glsl */ `
        attribute vec4 aBall; attribute vec4 aLight; uniform float t; varying vec3 vN, vW, vA; varying float vLit, vCrease, vTone;
        float bump(vec3 n) { float m = 0.0; ${dirs.map((d) => `m = max(m, abs(dot(n, vec3(${f3(d)}))));`).join(' ')} return sqrt((m - 0.71) / 0.29); }
        void main() {
          float s = float(gl_InstanceID) * 1.7, a = s + t * 0.16 * (mod(float(gl_InstanceID), 2.0) * 2.0 - 1.0), c = cos(a), d = sin(a);
          mat3 R = mat3(c, 0.0, -d, 0.0, 1.0, 0.0, d, 0.0, c) * mat3(1.0, 0.0, 0.0, 0.0, cos(s), sin(s), 0.0, -sin(s), cos(s));
          vec3 n = position, u = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0.0, 1.0, 0.0)) : cross(n, vec3(1.0, 0.0, 0.0))), v = cross(n, u);
          const float H = 0.46; const float e = 0.07;
          vCrease = bump(n);
          vec3 p = n * (0.6 + H * vCrease), pu = normalize(n + u * e), pv = normalize(n + v * e);
          pu *= 0.6 + H * bump(pu); pv *= 0.6 + H * bump(pv);
          vN = R * normalize(cross(pu - p, pv - p)); if (dot(vN, R * n) < 0.0) vN = -vN;
          vec4 w = vec4(aBall.xyz + R * p * aBall.w, 1.0); vW = w.xyz; vLit = aLight.w; vA = aLight.rgb; vTone = 0.86 + 0.16 * fract(s * 0.613);
          gl_Position = projectionMatrix * viewMatrix * w;
        }`,
      fragmentShader: /* glsl */ `
        uniform int uN; uniform vec4 uA[${HOLES}]; uniform vec3 uD[${HOLES}]; varying vec3 vN, vW, vA; varying float vLit, vCrease, vTone; ${FOG_PARS}
        void main() {
          // Tunnels des balles, au bord irrégulier
          for (int i = 0; i < ${HOLES}; i++) { if (i >= uN) break; vec3 q = vW - uA[i].xyz; float k = dot(q, uD[i]); if (k > 0.0 && length(q - uD[i] * k) < uA[i].w * (0.88 + 0.16 * sin(vW.y * 19.0 + vW.x * 13.0 + vW.z * 17.0))) discard; }
          vec3 S = vec3(${f3(SUN)}), V = normalize(cameraPosition - vW), N = normalize(vN);
          vec3 sun = vec3(${f3(SUN_COLOR as unknown as number[])}), c;
          if (gl_FrontFacing) {
            float l = dot(N, S), soft = smoothstep(-0.35, 0.75, l), hard = smoothstep(0.02, 0.2, l);
            float nv = max(dot(N, V), 0.0), rim = mix(0.6, 1.0, smoothstep(0.02, 0.62, nv)), up = (0.68 + 0.32 * N.y) * vTone, crease = mix(0.62, 1.0, smoothstep(0.56, 0.84, vCrease));
            float back = pow(max(dot(-V, S), 0.0), 3.0) * pow(1.0 - nv, 2.0);
            c = vA * vec3(0.94, 0.97, 1.05) * up * crease * mix(rim, 1.0, 0.3) + sun * vLit * (0.13 * soft + 0.12 * hard) * mix(0.5, 1.0, crease) * rim * vTone + sun * vLit * back * 0.22;
          } else c = vA * 0.8 + sun * vLit * 0.09;
          gl_FragColor = vec4(c * vec3(0.86, 0.85, 0.84), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          vec3 toP = vW - cameraPosition; float d = length(toP), f = 1.0 - exp(-d * d * 0.00006 - d * 0.0011); gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(toP / max(d, 0.001)), f * 0.85);
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 5;
    // Dans la fumée : un voile sur toute l'image, sous l'arme
    this.veil = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: { uK: this.veilK, uC: this.veilC, t: this.time, uNoise: { value: scenery.noise } },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uK, t; uniform vec3 uC; uniform sampler2D uNoise; varying vec2 vP;
        void main() {
          float n = texture2D(uNoise, vP * 0.11 + vec2(t * 0.012, t * -0.02)).r * 0.65 + texture2D(uNoise, vP * 0.27 - vec2(t * 0.03, t * 0.017)).g * 0.35;
          gl_FragColor = vec4(uC * (0.82 + 0.36 * n), clamp(uK * (1.12 + (n - 0.5) * 0.5) - 0.1 * (1.0 - uK), 0.0, 0.96));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.veil.frustumCulled = false; this.veil.renderOrder = 40;
    this.cans = new THREE.InstancedMesh(canister(), new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x20242a }), 10);
    this.cans.frustumCulled = false; this.cans.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.cans.count = 0;
    this.group.add(this.mesh, this.veil, this.cans); this.mesh.visible = this.veil.visible = false;
  }

  /** Dessine une fois chaque pièce à vide, pour ne rien préparer en pleine partie. */
  prepare(draw: () => void) { this.mesh.visible = this.veil.visible = true; this.geo.instanceCount = this.cans.count = 1; draw(); this.mesh.visible = this.veil.visible = false; this.geo.instanceCount = this.cans.count = 0; }

  /** Lumière de chaque bouffée, calculée une fois à l'ouverture : le soleil l'atteint-il, et quelle clarté règne ici ? */
  private lightOf(c: Cloud) {
    let a = this.lights.get(c.n); if (a) return a;
    a = new Float32Array(c.puffs.length * 4);
    c.puffs.forEach((p, i) => {
      let lit = 0; for (const [x, y] of [[0, 0.2], [0.5, 0.9], [-0.5, 0.9]]) if (!this.level.raycast({ x: p.x + x, y: p.y + y, z: p.z }, SUN, 60)) lit += 1 / 3;
      const k = this.scenery.ambient(p.x, p.z, this.col), low = Math.max(k.r, k.g, k.b), up = low < 0.3 ? 0.3 / Math.max(low, 0.02) : 1;
      a!.set([k.r * up, k.g * up, k.b * up, lit], i * 4);
    });
    this.lights.set(c.n, a); if (this.lights.size > 24) this.lights.delete(this.lights.keys().next().value!);
    return a;
  }

  update(field: SmokeField, now: number, acc: number, eye: THREE.Vector3, clock: number, wisp: (p: THREE.Vector3) => void) {
    this.time.value = clock % 1000; const p: Puff = { x: 0, y: 0, z: 0, r: 0 }; let n = 0, h = 0;
    for (const c of field.clouds.slice(-8)) {
      const s = cloudState(c, now + acc), L = this.lightOf(c);
      for (let i = 0; i < c.puffs.length; i++, n++) { puffAt(c, i, s, p); this.ball.set([p.x, p.y + (1 - s.left) * 0.7, p.z, p.r * 1.06], n * 4); this.light.set(L.subarray(i * 4, i * 4 + 4), n * 4); }
      for (const o of c.holes) { if (h >= HOLES) break; const age = (now + acc - o.t) / SMOKE.holeLife; this.holeA[h].set(o.from.x, o.from.y, o.from.z, SMOKE.hole * Math.min(1, age * 14) * Math.sqrt(Math.max(0, 1 - age))); this.holeD[h++].set(o.dir.x, o.dir.y, o.dir.z); }
    }
    this.holeN.value = h; this.geo.instanceCount = n; this.mesh.visible = n > 0;
    if (n) { this.geo.attributes.aBall.needsUpdate = true; this.geo.attributes.aLight.needsUpdate = true; }

    const k = n ? field.inside(eye, now + acc) : 0; this.veilK.value = k; this.veil.visible = k > 0.01;
    if (this.veil.visible) { // clarté de la bouffée la plus proche
      let best = 0, bd = Infinity; for (let i = 0; i < n; i++) { const d = Math.hypot(this.ball[i * 4] - eye.x, this.ball[i * 4 + 1] - eye.y, this.ball[i * 4 + 2] - eye.z); if (d < bd) { bd = d; best = i; } }
      const l = this.light, w = l[best * 4 + 3] * 0.12; this.col.setRGB((l[best * 4] + SUN_COLOR[0] * w) * 0.8, (l[best * 4 + 1] + SUN_COLOR[1] * w) * 0.79, (l[best * 4 + 2] + SUN_COLOR[2] * w) * 0.78);
      this.veilC.value.lerp(this.col, this.veilC.value.r === 0 ? 1 : 0.12);
    }

    n = 0;
    for (const g of field.grenades) {
      if (n >= 10) break; const b = g.rest ? 0 : DT - acc;
      this.P.set(g.pos.x - g.vel.x * b, g.pos.y - g.vel.y * b, g.pos.z - g.vel.z * b); this.E.set(g.rest ? Math.PI / 2 : g.t * 11, g.n * 1.3, g.rest ? 0 : g.t * 4);
      this.cans.setMatrixAt(n++, this.M.compose(this.P, this.Q.setFromEuler(this.E), this.one)); if (Math.random() < 0.5) wisp(this.P);
    }
    this.cans.count = n; this.cans.instanceMatrix.needsUpdate = true;
  }
}
