import * as THREE from 'three';
import { Rng } from '../sim/math';

/** Ce qui vit dans l'air du port : mouettes et poussières dorées. Tout est animé par la carte graphique. */
export class Life {
  readonly group = new THREE.Group();
  private time = { value: 0 };
  private eye = { value: new THREE.Vector3() };

  constructor(sun: THREE.Vector3) { this.gulls(); this.dust(sun); }

  update(t: number, eye: THREE.Vector3) { this.time.value = t; this.eye.value.copy(eye); }

  private gulls() {
    // Une mouette : corps effilé, queue, deux ailes en deux segments. L'attribut « w » dit combien chaque point bat des ailes.
    const pos: number[] = [], col: number[] = [], w: number[] = [], idx: number[] = [];
    const v = (x: number, y: number, z: number, c: number[], f = 0) => { pos.push(x, y, z); col.push(...c); w.push(f); return pos.length / 3 - 1; };
    const white = [0.95, 0.94, 0.92], under = [0.62, 0.62, 0.68], grey = [0.55, 0.58, 0.64], dark = [0.09, 0.09, 0.11], beak = [0.95, 0.55, 0.08];
    const nose = v(0, 0.01, -0.34, beak), neck = [v(0.045, 0, -0.24, white), v(0, 0.06, -0.22, white), v(-0.045, 0, -0.24, white), v(0, -0.05, -0.22, white)];
    const mid = [v(0.085, 0, 0, white), v(0, 0.08, 0, white), v(-0.085, 0, 0, white), v(0, -0.09, 0, under)], end = [v(0.09, 0, 0.36, white), v(0, 0.02, 0.24, white), v(-0.09, 0, 0.36, white), v(0, -0.02, 0.24, under)];
    for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; idx.push(nose, neck[n], neck[k], neck[k], neck[n], mid[n], neck[k], mid[n], mid[k], mid[k], mid[n], end[n], mid[k], end[n], end[k]); }
    for (const s of [1, -1]) {
      const a = v(0.05 * s, 0.03, -0.12, white), b = v(0.05 * s, 0.03, 0.12, white), c = v(0.36 * s, 0.03, -0.17, grey, 0.45), d = v(0.36 * s, 0.03, 0.06, grey, 0.45), e = v(0.78 * s, 0.03, 0.02, dark, 1), f = v(0.7 * s, 0.03, 0.08, dark, 0.95);
      idx.push(a, b, d, a, d, c, c, d, f, c, f, e);
    }
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('w', new THREE.Float32BufferAttribute(w, 1)); g.setIndex(idx);
    const r = new Rng(77), path: number[] = [], beat: number[] = [], N = 11;
    for (let i = 0; i < N; i++) { path.push(r.range(-30, 34), r.range(9, 17), i < 7 ? r.range(-50, -26) : r.range(-14, 22), r.range(6, 15)); beat.push(r.next() * 6.28, r.range(0.32, 0.5) * (r.next() < 0.5 ? 1 : -1)); }
    g.setAttribute('path', new THREE.InstancedBufferAttribute(new Float32Array(path), 4)); g.setAttribute('beat', new THREE.InstancedBufferAttribute(new Float32Array(beat), 2)); g.instanceCount = N;
    const m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { t: this.time },
      vertexShader: /* glsl */ `
        attribute float w; attribute vec4 path; attribute vec2 beat; attribute vec3 color; uniform float t; varying vec3 vC;
        void main() {
          float a = beat.x + t * beat.y, s = sign(beat.y);
          // Alterne battements et vol plané
          float go = smoothstep(-0.2, 0.5, sin(t * 0.45 + beat.x * 3.0)), flap = sin(t * 9.0 + beat.x * 5.0) * go;
          vec3 p = position * 1.25; p.y += w * w * (0.34 * flap + 0.1) + (1.0 - w) * flap * -0.03; p.x *= 1.0 - w * 0.12 * abs(flap);
          float roll = -0.42 * s; p.xy = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * p.xy;
          vec2 fw = vec2(-sin(a), cos(a)) * s, rt = vec2(-fw.y, fw.x);
          vec3 c = vec3(path.x + cos(a) * path.w, path.y + sin(t * 0.6 + beat.x) * 0.7, path.z + sin(a) * path.w * 0.8);
          vec3 q = vec3(c.x + rt.x * p.x - fw.x * p.z, c.y + p.y, c.z + rt.y * p.x - fw.y * p.z);
          vC = color * (0.72 + 0.35 * smoothstep(-0.1, 0.1, position.y)); gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0);
        }`,
      fragmentShader: 'varying vec3 vC; void main() { gl_FragColor = vec4(vC, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
    });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; this.group.add(mesh);
  }

  /** Poussières et pollens qui brillent face au soleil, dans une boîte qui suit le regard. */
  private dust(sun: THREE.Vector3) {
    const N = 420, r = new Rng(5), p = new Float32Array(N * 3), g = new THREE.BufferGeometry();
    for (let i = 0; i < N * 3; i++) p[i] = r.next();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: this.time, eye: this.eye, sun: { value: sun } },
      vertexShader: /* glsl */ `
        uniform float t; uniform vec3 eye, sun; varying float vA;
        void main() {
          vec3 box = vec3(18.0, 7.0, 18.0), q = position * box + vec3(t * 0.22, sin(t * 0.3 + position.x * 40.0) * 0.4 - t * 0.05, t * 0.1 + sin(t * 0.4 + position.z * 30.0) * 0.3);
          q = mod(q - eye + box * 0.5, box) - box * 0.5; float d = length(q); vec3 dir = q / max(d, 0.01);
          vA = (0.12 + 0.88 * pow(max(dot(dir, sun) * 0.5 + 0.5, 0.0), 5.0)) * smoothstep(0.6, 1.6, d) * smoothstep(9.0, 5.0, d) * (0.6 + 0.4 * sin(t * 1.7 + position.y * 60.0));
          gl_Position = projectionMatrix * viewMatrix * vec4(eye + q, 1.0); gl_PointSize = clamp(projectionMatrix[1][1] * 9.0 / d, 1.0, 7.0);
        }`,
      fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * smoothstep(0.5, 0.1, d) * vA * 0.5, 1.0); }',
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 5; this.group.add(pts);
  }
}
