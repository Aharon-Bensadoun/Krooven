import * as THREE from 'three';
import type { GameMap } from '../sim/map';
import SHAFTS from '../world/shafts.json';
import { SUN } from '../world/sky';

/**
 * Couleurs finales, appliquées par chaque matériau en même temps que la conversion vers l'écran :
 * ombres tirées vers le bleu, lumières vers le miel, couleurs plus franches. Aucune passe d'image en plus.
 */
export function grade(renderer: THREE.WebGLRenderer) {
  const chunk = THREE.ShaderChunk as unknown as Record<string, string>, key = 'tonemapping_pars_fragment';
  if (!chunk[key].includes('KROOVEN')) chunk[key] = chunk[key].replace('vec3 CustomToneMapping( vec3 color ) { return color; }', /* glsl */ `
    vec3 CustomToneMapping( vec3 color ) { // KROOVEN
      color = ACESFilmicToneMapping( color );
      float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) );
      color *= mix( vec3( 0.9, 1.0, 1.24 ), vec3( 1.05, 1.0, 0.92 ), smoothstep( 0.0, 0.34, l ) );
      color = mix( vec3( l ), color, 1.16 );
      color += vec3( 0.0035, 0.006, 0.013 ) * ( 1.0 - smoothstep( 0.0, 0.12, l ) );
      return clamp( color, 0.0, 1.0 );
    }`);
  renderer.toneMapping = THREE.CustomToneMapping;
  // Bord des ombres : quatre lectures fixes au lieu de cinq tirées au hasard. Moins de calcul, et un bord net sans grain.
  const sh = 'shadowmap_pars_fragment', spots = ['-0.7, -0.3', '0.3, -0.7', '0.7, 0.3', '-0.3, 0.7', '0.0, 0.0'];
  chunk[sh] = chunk[sh].replace(/vogelDiskSample\( (\d), 5, phi \) \* radius/g, (_, i: string) => `vec2( ${spots[+i]} ) * radius`)
    .replace(/\+\s*texture\( shadowMap, vec3\( shadowCoord\.xy \+ vec2\( 0\.0, 0\.0 \) \* radius, shadowCoord\.z \) \)\s*\) \* 0\.2/g, ') * 0.25');
}

const CELL = 1 / 8;
/** Assombrissement du sol au pied de chaque mur, caisse ou tonneau : une petite image vue de dessus, calculée au chargement. */
export function contactMap(map: GameMap): { map: THREE.DataTexture; area: THREE.Vector4 } {
  const B = map.bounds, w = Math.round((B.x1 - B.x0) / CELL), h = Math.round((B.z1 - B.z0) / CELL), floor = new Float32Array(w * h), ao = new Float32Array(w * h).fill(1);
  const each = (x0: number, z0: number, x1: number, z1: number, f: (i: number, x: number, z: number) => void) => {
    const a = Math.max(0, Math.floor((x0 - B.x0) / CELL)), b = Math.min(w - 1, Math.ceil((x1 - B.x0) / CELL)), c = Math.max(0, Math.floor((z0 - B.z0) / CELL)), d = Math.min(h - 1, Math.ceil((z1 - B.z0) / CELL));
    for (let j = c; j <= d; j++) for (let i = a; i <= b; i++) f(j * w + i, B.x0 + (i + 0.5) * CELL, B.z0 + (j + 0.5) * CELL);
  };
  const deck = map.solids.filter((s) => s.mat === 'quai' && s.y0 >= 0 && s.y1 <= 1.2);
  for (const s of deck) if (s.kind === 'box') each(s.x0, s.z0, s.x1, s.z1, (i, x, z) => { if (x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) floor[i] = Math.max(floor[i], s.y1); });
  for (const s of map.solids) {
    if (s.kind === 'invisible' || s.mat === 'sol' || s.kind === 'ramp') continue;
    const R = 1.1, round = s.kind === 'barrel' || s.kind === 'prop', depth = s.kind === 'house' ? 0.34 : 0.62, cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2;
    each(s.x0 - R, s.z0 - R, s.x1 + R, s.z1 + R, (i, x, z) => {
      const y = floor[i], high = s.y1 - y; if (s.y0 > y + 0.12 || high < 0.08) return;
      const dx = Math.max(s.x0 - x, 0, x - s.x1), dz = Math.max(s.z0 - z, 0, z - s.z1);
      const d = round && s.x1 - s.x0 < 1.2 ? Math.max(0, Math.hypot(x - cx, z - cz) - (s.x1 - s.x0) / 2) : Math.hypot(dx, dz);
      ao[i] *= 1 - depth * Math.min(1, high / 0.7) * Math.exp(-d * 4.6) * Math.max(0, 1 - d / R);
    });
  }
  const t = new THREE.DataTexture(Uint8Array.from(ao, (v) => Math.round(v * 255)), w, h, THREE.RedFormat);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return { map: t, area: new THREE.Vector4(B.x0, B.z0, 1 / (B.x1 - B.x0), 1 / (B.z1 - B.z0)) };
}

/** Faisceaux de poussière dorée entre deux ombres, et éclat du soleil quand on le regarde. */
export class Sunlight {
  readonly group = new THREE.Group();
  private time = { value: 0 }; private seen = { value: 0 }; private glare: THREE.Mesh;
  readonly shafts: THREE.Mesh;

  constructor(noise: THREE.Texture) {
    const sun = { value: new THREE.Vector3(SUN.x, SUN.y, SUN.z) }, quad = [0, 0, 1, 0, 1, 1, 0, 1];
    const g = new THREE.InstancedBufferGeometry(); g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(quad.flatMap((v, i) => (i % 2 ? [v, 0] : [v])), 3));
    g.setAttribute('foot', new THREE.InstancedBufferAttribute(new Float32Array(SHAFTS.flatMap((s) => [s.x, s.y, s.z])), 3));
    g.setAttribute('size', new THREE.InstancedBufferAttribute(new Float32Array(SHAFTS.flatMap((s) => [s.w, s.l])), 2));
    g.instanceCount = SHAFTS.length;
    const m = new THREE.ShaderMaterial({
      // Mélange « écran » : le faisceau éclaire l'ombre sans jamais brûler ce qui est déjà clair
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcColorFactor, uniforms: { t: this.time, sun, uNoise: { value: noise } },
      vertexShader: /* glsl */ `
        attribute vec3 foot; attribute vec2 size; uniform vec3 sun; varying vec3 vP; varying float vId, vA;
        void main() {
          vec3 a = foot + sun * position.y * size.y, V = cameraPosition - a, side = normalize(cross(sun, V));
          vec3 p = a + side * (position.x - 0.5) * size.x * 1.15;
          float d = length(cameraPosition - (foot + sun * size.y * 0.4));
          // Plus fort à contre-jour, effacé quand on est dedans ou très loin
          vA = (0.42 + 0.58 * pow(max(dot(normalize(p - cameraPosition), sun) * 0.5 + 0.5, 0.0), 2.0)) * smoothstep(0.8, 3.4, d) * (1.0 - smoothstep(26.0, 58.0, d)) * smoothstep(0.02, 0.35, length(cross(sun, normalize(V))));
          vP = vec3(position.x, position.y, position.y * size.y); vId = foot.x * 0.37 + foot.z * 0.71; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float t; uniform sampler2D uNoise; varying vec3 vP; varying float vId, vA;
        void main() {
          float e = smoothstep(0.0, 0.2, min(vP.x, 1.0 - vP.x)), k = vP.x + (texture2D(uNoise, vec2(vP.z * 0.02 + vId, t * 0.004)).b - 0.5) * 0.06;
          float n = texture2D(uNoise, vec2(k * 0.17 + vId + t * 0.0035, vId * 1.7 + t * 0.002)).r, m = texture2D(uNoise, vec2(vP.x * 0.3 + vId - t * 0.006, vP.z * 0.05 - t * 0.012)).g;
          float a = e * smoothstep(0.0, 0.28, vP.y) * (1.0 - smoothstep(0.5, 1.0, vP.y)) * (0.3 + 1.0 * smoothstep(0.36, 0.62, n)) * (0.7 + 0.6 * m);
          gl_FragColor = vec4(vec3(1.0, 0.78, 0.5) * min(a * vA * 0.62, 0.46), 1.0);
        }`,
    });
    this.shafts = new THREE.Mesh(g, m); this.shafts.frustumCulled = false; this.shafts.renderOrder = 6; this.group.add(this.shafts);

    // Éclat : un seul voile rond autour du soleil, qui s'efface dès qu'un toit le cache
    const G = new THREE.PlaneGeometry(2, 2), M = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { sun, seen: this.seen },
      vertexShader: /* glsl */ `
        uniform vec3 sun; varying vec2 vQ;
        void main() { vec4 c = projectionMatrix * vec4(mat3(viewMatrix) * sun, 1.0); vQ = position.xy; float k = projectionMatrix[1][1];
          gl_Position = c.w > 0.05 ? vec4(c.xy / c.w + position.xy * vec2(projectionMatrix[0][0], k) * 0.62, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
      fragmentShader: 'uniform float seen; varying vec2 vQ; void main() { float r = 1.0 - min(length(vQ), 1.0); gl_FragColor = vec4(vec3(1.0, 0.72, 0.42) * (r * r * r * 0.3 + pow(r, 12.0) * 0.45) * seen, 1.0); }',
    });
    this.glare = new THREE.Mesh(G, M); this.glare.frustumCulled = false; this.glare.renderOrder = 20; this.group.add(this.glare);
  }

  /** `open` : le soleil est visible depuis l'œil. */
  update(t: number, dt: number, open: boolean) {
    this.time.value = t; this.seen.value += ((open ? 1 : 0) - this.seen.value) * (1 - Math.exp(-dt * 9)); this.glare.visible = this.seen.value > 0.01;
  }
}
