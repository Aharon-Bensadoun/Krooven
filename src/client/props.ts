import * as THREE from 'three';
import { gltfLoader } from './gltf';
import type { Prop, PropKind } from '../sim/map';
import { SCALE } from '../world/bake';

type Shapes = Partial<Record<PropKind, THREE.BufferGeometry>>;
/** Objets du port : une forme par genre, une autre plus légère pour le lointain, une seule image pour tous. */
export interface PropSet { shapes: Shapes; far: Shapes; map: THREE.Texture }

export async function loadProps(anisotropy: number): Promise<PropSet> {
  const shapes: Shapes = {}, far: Shapes = {}; let map = new THREE.Texture();
  // Sans ces objets, le jeu reste jouable : on démarre quand même
  const read = (f: string) => gltfLoader().loadAsync(`./objets/${f}.glb`).catch((e: unknown) => { console.error('Objets du port absents', e); return null; });
  const [g, l] = await Promise.all([read('objets'), read('loin')]);
  g?.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { shapes[m.name as PropKind] = m.geometry; map = (m.material as THREE.MeshStandardMaterial).map ?? map; } });
  l?.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) far[m.name as PropKind] = m.geometry; });
  map.anisotropy = anisotropy;
  return { shapes, far, map };
}

/** Réunit des objets en une seule forme, avec leur lumière ambiante : plus sombre au ras du sol et sous les objets. */
export function mergeProps(list: Prop[], shapes: Shapes, ambient: (x: number, z: number, out: THREE.Color) => THREE.Color): THREE.BufferGeometry | null {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], light: number[] = [], idx: number[] = [], c = new THREE.Color();
  for (const p of list) {
    const g = shapes[p.kind]; if (!g) continue;
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv, base = pos.length / 3, co = Math.cos(p.yaw), si = Math.sin(p.yaw), k = p.scale;
    ambient(p.x, p.z, c).multiplyScalar(1.3).addScalar(0.02);
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), nx = N.getX(i), ny = N.getY(i), nz = N.getZ(i);
      pos.push(p.x + (x * co + z * si) * k, p.y + y * k, p.z + (z * co - x * si) * k); nor.push(nx * co + nz * si, ny, nz * co - nx * si); uv.push(U.getX(i), U.getY(i));
      const ao = (0.45 + 0.55 * Math.min(1, (y * k) / 0.45)) * (0.82 + 0.3 * ny);
      for (const v of [c.r, c.g, c.b]) light.push(Math.sqrt(Math.min(1, Math.max(0, v * ao) / SCALE)));
    }
    for (const i of g.index!.array) idx.push(base + i);
  }
  if (!idx.length) return null;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Int8BufferAttribute(nor.map((v) => Math.round(v * 127)), 3, true));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); out.setAttribute('bake', new THREE.Uint8BufferAttribute(light.map((v) => Math.round(v * 255)), 3, true));
  out.setIndex(idx); out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}
