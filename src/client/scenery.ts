import * as THREE from 'three';
import type { GameMap, Prop } from '../sim/map';
import { GRID_STEP, SCALE } from '../world/bake';
import { buildWorld, worldHash, type Group } from '../world/build';
import { SKY_GLSL, SUN, SUN_COLOR } from '../world/sky';
import { Life } from './life';
import { contactMap, Sunlight } from './light';
import { mergeProps, type PropSet } from './props';
import { makeNoise, type Materials } from './textures';

/** Quartiers du décor (x, z), et distance au-delà de laquelle les pièces fines ne se voient plus, en mètres. */
const BLOCK = [44, 40], FINE = { block: 22, reach: 42 };
/** Objets du port : côté des groupes en mètres, et part de la distance ci-dessus où l'on montre la forme fine. */
const NEAR = { block: 11, part: 0.38 };
export const SUN_DIR = new THREE.Vector3(SUN.x, SUN.y, SUN.z);

/** Brume dorée vers le soleil, bleutée à l'opposé. Partagée par tous les matériaux du monde. */
export const FOG_PARS = /* glsl */ `
vec3 hazeColor(vec3 d) { float s = max(0.0, dot(d, vec3(${SUN.x.toFixed(5)}, ${SUN.y.toFixed(5)}, ${SUN.z.toFixed(5)}))); return mix(vec3(0.62, 0.61, 0.68), vec3(0.97, 0.72, 0.5), s * s); }`;
const FOG_APPLY = /* glsl */ `
{ vec3 toP = vWPos - cameraPosition; float d = length(toP); float f = 1.0 - exp(-d * d * 0.00006 - d * 0.0011); gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(toP / max(d, 0.001)), f * 0.85); }`;

interface PatchOpts { wet?: boolean; glass?: boolean; round?: boolean; instanced?: boolean; skinned?: { value: THREE.Color } }

export class Scenery {
  readonly group = new THREE.Group();
  readonly sun: THREE.DirectionalLight;
  readonly noise = makeNoise();
  /** Le même bruit, lisible par le reste du jeu : il dit où sont les flaques. */
  get noiseData() { return this.noise.image.data as Uint8Array; }
  /** Ciel flouté par niveaux, pour les reflets. */
  readonly skyEnv: THREE.WebGLCubeRenderTarget;
  private skyBox: THREE.WebGLCubeRenderTarget;
  private time = { value: 0 };
  private fine: THREE.Mesh[] = [];
  private props: { near: THREE.Mesh; far: THREE.Mesh }[] = [];
  private life = new Life(SUN_DIR);
  private contact: ReturnType<typeof contactMap>;
  readonly light = new Sunlight(this.noise);
  private boats: { mesh: THREE.Object3D; ph: number }[] = [];
  private grid: Uint8Array | null = null;
  private gw = 0;
  bakeOk = false;
  /** Distance d'affichage des pièces fines ; réduite au téléphone. */
  reach = FINE.reach;

  constructor(private renderer: THREE.WebGLRenderer, readonly map: GameMap, bake: Uint8Array | null, opts: { shadow: number; materials: Materials; props: PropSet }) {
    this.sun = new THREE.DirectionalLight(new THREE.Color(...SUN_COLOR), Math.PI);
    this.skyBox = this.renderSky(1024, THREE.UnsignedByteType, true);
    this.skyEnv = this.renderSky(128, THREE.HalfFloatType, false);
    this.contact = contactMap(map);
    this.buildWorldMeshes(bake, opts.materials);
    this.buildSkyMesh();
    this.buildSea();
    this.buildProps(opts.props);
    this.buildBoats(opts.props);
    this.setupShadow(opts.shadow);
    this.group.add(this.life.group, this.light.group);
  }

  /** `sunlit` : le soleil est visible depuis l'œil. */
  update(t: number, eye: THREE.Vector3, dt = 0, sunlit = false) {
    this.time.value = t; this.life.update(t, eye); this.light.update(t, dt, sunlit);
    for (const m of this.fine) m.visible = this.renderer.shadowMap.needsUpdate || m.geometry.boundingBox!.distanceToPoint(eye) < this.reach;
    const all = this.renderer.shadowMap.needsUpdate; // l'ombre se calcule avec les formes fines
    for (const { near, far } of this.props) { near.visible = all || near.geometry.boundingBox!.distanceToPoint(eye) < this.reach * NEAR.part; far.visible = !near.visible; }
    for (const b of this.boats) {
      b.mesh.position.y = -1.62 + Math.sin(t * 0.9 + b.ph) * 0.07;
      b.mesh.rotation.z = Math.sin(t * 0.7 + b.ph * 2) * 0.035; b.mesh.rotation.x = Math.sin(t * 0.55 + b.ph) * 0.02;
    }
  }

  /** Lumière ambiante précalculée à un endroit de la carte. */
  ambient(x: number, z: number, out: THREE.Color): THREE.Color {
    const g = this.grid;
    if (!g) return out.setRGB(0.42, 0.42, 0.48);
    const B = this.map.bounds, gh = g.length / 3 / this.gw;
    const fx = Math.min(this.gw - 1.001, Math.max(0, (x - B.x0) / GRID_STEP - 0.5)), fz = Math.min(gh - 1.001, Math.max(0, (z - B.z0) / GRID_STEP - 0.5));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const c = [0, 0, 0]; let w = 0;
    for (const [di, dj, k] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]] as const) {
      const p = ((j + dj) * this.gw + i + di) * 3;
      if (g[p] + g[p + 1] + g[p + 2] < 12) continue; // cellule dans un mur
      for (let q = 0; q < 3; q++) c[q] += (g[p + q] / 255) ** 2 * SCALE * k;
      w += k;
    }
    return w > 0.01 ? out.setRGB(c[0] / w, c[1] / w, c[2] / w) : out.setRGB(0.3, 0.3, 0.34);
  }

  /** Greffe la lumière précalculée, l'eau et la brume sur un matériau Lambert. */
  patch(m: THREE.MeshLambertMaterial, o: PatchOpts = {}): THREE.MeshLambertMaterial {
    m.fog = false;
    m.customProgramCacheKey = () => `krooven-${o.wet ? 'w' : ''}${o.glass ? 'g' : ''}${o.instanced ? 'i' : ''}${o.skinned ? 's' : ''}${o.round ? 'r' : ''}`;
    m.onBeforeCompile = (s) => {
      s.uniforms.uSky = { value: this.skyEnv.texture };
      s.uniforms.uNoise = { value: this.noise }; s.uniforms.uPied = { value: this.contact.map }; s.uniforms.uAire = { value: this.contact.area };
      if (o.skinned) s.uniforms.uAmb = o.skinned;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${o.instanced ? 'attribute vec3 aAmb;' : o.skinned ? 'uniform vec3 uAmb;' : 'attribute vec3 bake;'}\nvarying vec3 vBake; varying vec3 vWPos; varying vec3 vWNor;`)
        .replace('#include <fog_vertex>', o.instanced
          ? `vWPos = (instanceMatrix * vec4(transformed, 1.0)).xyz; vWNor = normalize(mat3(instanceMatrix) * objectNormal); vBake = aAmb * (0.78 + 0.3 * vWNor.y);`
          : o.skinned ? 'vWPos = transformed; vWNor = normalize(objectNormal); vBake = uAmb;'
          : `vWPos = transformed; vWNor = objectNormal; vBake = bake * bake * ${SCALE.toFixed(1)}; vBake += vec3(0.1, 0.105, 0.135) * exp(-dot(vBake, vec3(1.6)));`); // un joueur caché sous la halle doit rester visible
      let f = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform samplerCube uSky; uniform sampler2D uNoise, uPied; uniform vec4 uAire;\nvarying vec3 vBake; varying vec3 vWPos; varying vec3 vWNor;\n${FOG_PARS}`);
      if (o.wet) f = f.replace('#include <map_fragment>', /* glsl */ `
        vec4 tex = texture2D(map, vMapUv); diffuseColor.rgb *= tex.rgb;
        float flatUp = step(0.9, vWNor.y);
        float water = 0.0;
        if (flatUp > 0.5) {
          float n = texture2D(uNoise, vWPos.xz * 0.031).r * 0.72 + texture2D(uNoise, vWPos.zx * 0.13).g * 0.36;
          water = smoothstep(0.535, 0.575, n - (smoothstep(0.03, 0.2, dot(tex.rgb, vec3(0.3, 0.5, 0.2))) - 0.75) * 0.09); // l'eau reste d'abord dans les joints, plus sombres
          diffuseColor.rgb *= mix(0.62, 0.3, water);
        }`);
      // Formes rondes en peu de triangles : on fond la limite entre soleil et ombre propre, sinon elle est hachée
      const fondu = o.round ? ` reflectedLight.directDiffuse *= smoothstep(0.04, 0.42, dot(normalize(vWNor), vec3(${SUN_DIR.toArray().map((v) => v.toFixed(4)).join(', ')})));` : '';
      f = f.replace('#include <aomap_fragment>', fondu + (o.skinned
        ? 'vec3 wN = inverseTransformDirection(normal, viewMatrix); reflectedLight.indirectDiffuse = vBake * (0.8 + 0.38 * wN.y) * diffuseColor.rgb;'
        : o.wet ? 'float pied = flatUp > 0.5 ? texture2D(uPied, (vWPos.xz - uAire.xy) * uAire.zw).r : mix(0.7, 1.0, smoothstep(0.0, 0.6, vWPos.y)); reflectedLight.directDiffuse *= mix(1.0, pied, 0.45); reflectedLight.indirectDiffuse = vBake * pied * diffuseColor.rgb;'
        : 'reflectedLight.indirectDiffuse = vBake * mix(0.66, 1.0, smoothstep(-0.02, 0.55, vWPos.y)) * diffuseColor.rgb;'));
      let extra = '';
      if (o.wet) extra = /* glsl */ `
        if (flatUp > 0.5) {
          vec3 V = normalize(cameraPosition - vWPos);
          vec3 rip = texture2D(uNoise, vWPos.xz * 0.9).rgb - 0.5;
          vec3 N = normalize(vec3(rip.x * mix(0.35, 0.02, water), 1.0, rip.y * mix(0.35, 0.02, water)));
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          float F = 0.03 + 0.97 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
          float open = clamp(dot(vBake, vec3(0.5)) * 1.5 - 0.12, 0.0, 1.0);
          outgoingLight += textureLod(uSky, R, mix(4.0, 0.6, water)).rgb * F * mix(0.6, 1.15, water) * open;
          float lit = directLight.color.g / ${(SUN_COLOR[1] * Math.PI).toFixed(4)};
          outgoingLight += vec3(3.5, 2.4, 1.4) * lit * F * (pow(max(dot(R, vec3(${SUN.x}, ${SUN.y}, ${SUN.z})), 0.0), mix(18.0, 420.0, water)) * mix(0.9, 7.0, water));
        }`;
      if (o.glass) extra = /* glsl */ `
        { vec3 V = normalize(cameraPosition - vWPos); vec3 R = reflect(-V, vWNor);
          float F = 0.08 + 0.92 * pow(1.0 - clamp(dot(vWNor, V), 0.0, 1.0), 4.0);
          outgoingLight = vColor.rgb * (max(vColor.r, 0.06) > 1.0 ? 1.0 : 0.5) + textureLod(uSky, R, 1.0).rgb * F * 0.9 * clamp(dot(vBake, vec3(1.2)), 0.15, 1.0); }`;
      if (o.skinned) extra = /* glsl */ `
        { float side = clamp(dot(wN, normalize(cameraPosition - vWPos)), 0.0, 1.0); outgoingLight += vBake * (diffuseColor.rgb * 0.6 + 0.12) * pow(1.0 - side, 3.0) * smoothstep(0.0, 0.18, side); }`;
      if (o.instanced) extra = /* glsl */ `
        { vec3 V = normalize(cameraPosition - vWPos); float rim = pow(1.0 - clamp(dot(vWNor, V), 0.0, 1.0), 3.0);
          outgoingLight += vBake * rim * 0.55; }`;
      f = f.replace('#include <opaque_fragment>', `${extra}\n#include <opaque_fragment>`).replace('#include <fog_fragment>', FOG_APPLY);
      s.fragmentShader = f;
    };
    return m;
  }

  private buildWorldMeshes(bake: Uint8Array | null, materials: Materials) {
    const world = buildWorld(this.map), names = Object.keys(world).sort() as Group[];
    const total = names.reduce((n, g) => n + world[g]!.pos.length / 3, 0);
    const B = this.map.bounds, cells = Math.round((B.x1 - B.x0) / GRID_STEP) * Math.round((B.z1 - B.z0) / GRID_STEP);
    if (bake && bake.length === 8 + (total + cells) * 3) {
      const dv = new DataView(bake.buffer, bake.byteOffset);
      this.bakeOk = dv.getUint32(0, true) === worldHash(world) && dv.getUint32(4, true) === total;
    }
    if (this.bakeOk) { this.gw = Math.round((B.x1 - B.x0) / GRID_STEP); this.grid = bake!.subarray(8 + total * 3); }
    else console.warn('Lumière précalculée absente ou périmée : lancer « pnpm bake »');
    let at = 8;
    for (const g of names) {
      const G = world[g]!, n = G.pos.length / 3, geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3));
      geo.setAttribute('normal', new THREE.Int8BufferAttribute(G.nor.map((v) => Math.round(v * 127)), 3, true));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(G.col, 3));
      const light = this.bakeOk ? new Uint8Array(bake!.buffer, bake!.byteOffset + at, n * 3).slice() : new Uint8Array(n * 3).fill(80);
      geo.setAttribute('bake', new THREE.BufferAttribute(light, 3, true));
      at += n * 3;
      const mat = this.patch(new THREE.MeshLambertMaterial({ map: materials[g] ?? null, vertexColors: true }), { wet: g === 'sol' || g === 'quai', glass: g === 'verre' });
      // Un morceau par quartier, sur les mêmes sommets : ce qui est hors du champ de vision n'est pas dessiné
      const cells = new Map<number, number[]>(), P = G.pos, [bx, bz] = g === 'fin' ? [FINE.block, FINE.block] : BLOCK;
      for (let t = 0; t < G.idx.length; t += 3) {
        const a = G.idx[t] * 3, key = Math.floor(P[a] / bx) * 100 + Math.floor(P[a + 2] / bz);
        let c = cells.get(key); if (!c) cells.set(key, c = []);
        c.push(G.idx[t], G.idx[t + 1], G.idx[t + 2]);
      }
      for (const idx of cells.values()) {
        const part = new THREE.BufferGeometry(), box = new THREE.Box3(), v = new THREE.Vector3();
        for (const k in geo.attributes) part.setAttribute(k, geo.attributes[k]);
        part.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
        for (const i of idx) box.expandByPoint(v.fromArray(P, i * 3));
        part.boundingBox = box; part.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
        const mesh = new THREE.Mesh(part, mat);
        mesh.castShadow = g !== 'verre'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        if (g === 'fin') this.fine.push(mesh);
      }
    }
  }

  /** L'ombre du décor est calculée une seule fois : elle ne coûte ensuite qu'une lecture de texture. */
  private setupShadow(size: number) {
    const l = this.sun, B = this.map.bounds, target = new THREE.Vector3((B.x0 + B.x1) / 2, 0, (B.z0 + B.z1) / 2);
    l.position.copy(target).addScaledVector(SUN_DIR, 90); l.target.position.copy(target);
    this.group.add(l, l.target);
    l.castShadow = true;
    const view = new THREE.Matrix4().lookAt(l.position, target, new THREE.Vector3(0, 1, 0)).setPosition(l.position).invert();
    const box = new THREE.Box3(), v = new THREE.Vector3();
    for (const x of [B.x0 - 2, B.x1 + 2]) for (const z of [B.z0 - 1, B.z1 + 2]) for (const y of [0, 5]) box.expandByPoint(v.set(x, y, z).applyMatrix4(view));
    const c = l.shadow.camera;
    c.left = box.min.x; c.right = box.max.x; c.bottom = box.min.y; c.top = box.max.y; c.near = 5; c.far = 190;
    l.shadow.mapSize.set(size, size); l.shadow.bias = -0.0006; l.shadow.normalBias = 0.04; l.shadow.radius = 1.4;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false; this.renderer.shadowMap.needsUpdate = true;
  }

  private renderSky(size: number, type: THREE.TextureDataType, clouds: boolean): THREE.WebGLCubeRenderTarget {
    const rt = new THREE.WebGLCubeRenderTarget(size, { type, generateMipmaps: !clouds, minFilter: clouds ? THREE.LinearFilter : THREE.LinearMipmapLinearFilter });
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, toneMapped: false, uniforms: { uNoise: { value: this.noise } },
      vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise; varying vec3 vD; ${SKY_GLSL}
        float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * textureLod(uNoise, p, 0.0).r; p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
        void main() {
          vec3 d = normalize(vD); vec3 c = skyBase(d);
          if (d.y > 0.0) {
            vec2 p = d.xz / (d.y + 0.16) * 0.085;
            vec2 w = vec2(fbm(p * 1.3), fbm(p * 1.3 + 0.37)) - 0.5;
            float n = fbm(p + w * 0.22), n2 = fbm(p + w * 0.22 + normalize(SUN.xz) * 0.018);
            float cover = mix(0.43, 0.5, smoothstep(-0.6, 0.95, dot(normalize(d.xz), normalize(SUN.xz))));
            float dens = smoothstep(cover, cover + 0.075, n) * smoothstep(0.02, 0.2, d.y);
            float thick = smoothstep(cover + 0.02, cover + 0.16, n);
            float rim = clamp((n - n2) * 16.0 + 0.3, 0.0, 1.0); float s = max(0.0, dot(d, SUN));
            vec3 lit = mix(vec3(0.86, 0.6, 0.5), vec3(2.1, 1.12, 0.5), pow(s, 2.0));
            vec3 cloud = mix(lit, mix(vec3(0.2, 0.215, 0.3), lit * 0.55, rim), thick * mix(1.0, 0.75, s));
            c = mix(c, cloud, dens * 0.94);
          }
          float disc = max(0.0, dot(d, SUN)); c += vec3(9.0, 5.6, 2.8) * smoothstep(0.99935, 0.9998, disc) + vec3(1.3, 0.75, 0.34) * pow(disc, 260.0);
          gl_FragColor = vec4(${clouds ? 'sqrt(clamp(c / 4.0, 0.0, 1.0))' : 'min(c, vec3(6.0))'}, 1.0);
        }`,
    });
    const sc = new THREE.Scene(), box = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), mat);
    sc.add(box);
    new THREE.CubeCamera(0.1, 20, rt).update(this.renderer, sc);
    box.geometry.dispose(); mat.dispose();
    return rt;
  }

  private buildSkyMesh() {
    const m = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth, uniforms: { uBox: { value: this.skyBox.texture } },
      vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: /* glsl */ `
        uniform samplerCube uBox; varying vec3 vD; ${FOG_PARS}
        float ridge(float a, float f, float s) { return sin(a * f + s) * 0.5 + sin(a * f * 2.3 + s * 1.7) * 0.28 + sin(a * f * 5.1 + s * 0.6) * 0.12; }
        void main() {
          vec3 d = normalize(vD); vec3 c = textureCube(uBox, d).rgb; c = c * c * 4.0;
          // Ciel lavé par l'orage : bleu profond en haut, miel vers le soleil
          float up = smoothstep(0.02, 0.62, d.y), s = max(dot(d, vec3(${SUN.x.toFixed(5)}, ${SUN.y.toFixed(5)}, ${SUN.z.toFixed(5)})), 0.0), g0 = dot(c, vec3(0.3, 0.55, 0.15));
          c = mix(vec3(g0), c, 1.3) * mix(vec3(1.0), vec3(0.56, 0.86, 1.22), up * (1.0 - 0.75 * s * s)) * (1.0 + vec3(0.2, 0.06, -0.12) * pow(s, 3.0));
          // Collines de la côte, dans la brume
          float a = atan(d.z, d.x);
          float h1 = 0.055 + 0.03 * ridge(a, 3.0, 1.0), h2 = 0.03 + 0.02 * ridge(a, 5.0, 4.0);
          float side = smoothstep(-0.95, -0.35, d.z / max(length(d.xz), 0.01)) ; h1 *= side; h2 *= mix(0.25, 1.0, side);
          vec3 haze = hazeColor(d); haze *= haze;
          c = mix(c, mix(vec3(0.16, 0.2, 0.3), haze, 0.62), step(d.y, h1)); c = mix(c, mix(vec3(0.1, 0.13, 0.17), haze, 0.34), step(d.y, h2));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const sky = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), m);
    sky.frustumCulled = false; sky.renderOrder = 10;
    this.group.add(sky);
  }

  private buildSea() {
    const m = new THREE.ShaderMaterial({
      uniforms: { uSky: { value: this.skyEnv.texture }, uNoise: { value: this.noise }, uT: this.time },
      vertexShader: 'varying vec3 vWPos; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vWPos = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
      fragmentShader: /* glsl */ `
        uniform samplerCube uSky; uniform sampler2D uNoise; uniform float uT; varying vec3 vWPos; ${FOG_PARS}
        void main() {
          vec2 p = vWPos.xz; float dist = length(vWPos - cameraPosition);
          vec2 a = texture2D(uNoise, p * 0.05 + vec2(uT * 0.011, uT * 0.006)).rg - 0.5, b = texture2D(uNoise, p * 0.21 - vec2(uT * 0.018, uT * -0.013)).gr - 0.5;
          vec3 N = normalize(vec3((a + b * 0.8) * 0.5, 1.0).xzy), V = normalize(cameraPosition - vWPos);
          vec3 R = reflect(-V, N); R.y = abs(R.y);
          float F = 0.03 + 0.97 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
          vec3 c = mix(vec3(0.02, 0.085, 0.1), textureLod(uSky, R, 1.2).rgb * 0.9, F) + vec3(0.02, 0.06, 0.055) * (a.x + b.y + 0.35);
          c += vec3(5.0, 3.1, 1.6) * pow(max(dot(R, vec3(${SUN.x}, ${SUN.y}, ${SUN.z})), 0.0), 220.0);
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          float f = 1.0 - exp(-dist * 0.0032); gl_FragColor.rgb = mix(gl_FragColor.rgb, hazeColor(-V), f * 0.8);
        }`,
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(1200, 600).rotateX(-Math.PI / 2), m);
    sea.position.set(0, -1.7, -328.4); sea.renderOrder = 9;
    this.group.add(sea);
  }

  /** Tonneaux, étals, pots, filets… : un seul dessin par quartier. */
  private buildProps(set: PropSet) {
    const mat = this.patch(new THREE.MeshLambertMaterial({ map: set.map }), { round: true }), cells = new Map<string, Prop[]>();
    for (const p of this.map.props) { const k = `${Math.floor(p.x / NEAR.block)} ${Math.floor(p.z / NEAR.block)}`; cells.set(k, [...(cells.get(k) ?? []), p]); }
    for (const list of cells.values()) {
      const [near, far] = [set.shapes, set.far].map((shapes) => {
        const g = mergeProps(list, shapes, (x, z, out) => this.ambient(x, z, out)); if (!g) return null;
        const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; this.group.add(m); return m;
      });
      if (near && far) this.props.push({ near, far });
    }
  }

  /** Barques amarrées le long du quai. */
  private buildBoats(set: PropSet) {
    const hull = set.shapes.barque; if (!hull) return;
    const mat = new THREE.MeshLambertMaterial({ map: set.map, emissiveMap: set.map, emissive: 0x6a6c78 }), tints = [0xffffff, 0xffd9b8, 0xc4dcff].map((c) => { const m = mat.clone(); m.color.set(c); m.emissive.multiply(m.color); return m; });
    [[-33, -31.6, 0.1], [-20.5, -31.8, -0.12], [-3, -31.4, 0.06], [8.5, -31.9, 0.2], [25, -31.6, -0.05], [37, -32.4, 0.3], [-9, -44, 1.1], [18, -58, 0.6]].forEach(([x, z, r], i) => {
      const o = new THREE.Group(), b = new THREE.Mesh(hull, tints[i % 3]);
      b.rotation.y = r + (i % 2 ? Math.PI : 0); b.scale.setScalar(1.35); b.position.y = -0.72; o.add(b); o.position.set(x, -1.62, z);
      this.group.add(o); this.boats.push({ mesh: o, ph: i * 1.7 });
    });
  }
}
