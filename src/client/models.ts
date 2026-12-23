import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Side } from '../sim/types';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** Points utiles du KR-7. Bouche vers -Z, origine en haut de la poignée. */
export const RIFLE = { muzzle: V(0, 0.038, -0.62), eject: V(0.03, 0.05, -0.08) };

const BONES = ['bassin', 'torse', 'tete', 'brasG', 'avantbrasG', 'mainG', 'cuisseG', 'tibiaG', 'piedG', 'brasD', 'avantbrasD', 'mainD', 'cuisseD', 'tibiaD', 'piedD'] as const;
export type Bone = (typeof BONES)[number];
export type Joints = Record<string, THREE.Vector3>;
export interface Skin { near: THREE.BufferGeometry; far: THREE.BufferGeometry; map: THREE.Texture; normalMap: THREE.Texture | null; order: Bone[]; inverses: THREE.Matrix4[]; j: Joints }
export interface Rifle { body: THREE.BufferGeometry; mag: THREE.BufferGeometry; bolt: THREE.BufferGeometry; near: THREE.BufferGeometry; far: THREE.BufferGeometry; map: THREE.Texture; normalMap: THREE.Texture | null }
/** Main fermée et son avant-bras, d'une pièce. +Y le long de ce qu'elle tient, côté pouce ; +X vers l'avant-bras. */
export interface Hand { right: THREE.BufferGeometry; left: THREE.BufferGeometry; map: THREE.Texture; normalMap: THREE.Texture | null }
export interface Models { corsaires: Skin; vigie: Skin; hands: Record<Side, Hand>; rifle: Rifle }

const fx = V(), fy = V(), fz = V(), ju = V(), jw = V();
/** Repère d'un os : Y de a vers b, -Z du côté de « fwd ». */
export function frame(out: THREE.Matrix4, a: THREE.Vector3, b: THREE.Vector3, fwd: THREE.Vector3, size = 1) {
  fy.subVectors(b, a).normalize(); fz.copy(fwd).negate(); fz.addScaledVector(fy, -fz.dot(fy)).normalize(); fx.crossVectors(fy, fz);
  return out.makeBasis(fx.multiplyScalar(size), fy.multiplyScalar(size), fz.multiplyScalar(size)).setPosition(a);
}
/** Coude ou genou entre deux points, plié vers « pole ». Rapproche b si le membre est trop court. */
export function joint(a: THREE.Vector3, b: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, out: THREE.Vector3) {
  ju.subVectors(b, a); const full = ju.length(), d = Math.min(Math.max(full, Math.abs(l1 - l2) + 0.01), (l1 + l2) * 0.998); ju.divideScalar(full || 1);
  b.copy(a).addScaledVector(ju, d);
  const k = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
  jw.copy(pole).addScaledVector(ju, -pole.dot(ju)).normalize();
  return out.copy(a).addScaledVector(ju, k).addScaledVector(jw, h);
}

const tu = V(), te = V(), tw = V(), tq = new THREE.Quaternion();
/** Angle dont la main tourne autour de l'avant-bras, par rapport au coude. */
function twist(a: THREE.Vector3, b: THREE.Vector3, back: THREE.Vector3, fingers: THREE.Vector3, thumb: THREE.Vector3) {
  tu.subVectors(b, a).normalize(); te.copy(back).addScaledVector(tu, -back.dot(tu)).normalize();
  tq.setFromUnitVectors(tw.copy(fingers).normalize(), tu); tw.copy(thumb).applyQuaternion(tq);
  return Math.atan2(fx.crossVectors(te, tw).dot(tu), te.dot(tw));
}
/** Avant-bras : partage la torsion entre le coude et le poignet, comme les deux os d'un vrai bras. */
export function forearm(out: THREE.Matrix4, j: Joints, side: 'G' | 'D', a: THREE.Vector3, b: THREE.Vector3, back: THREE.Vector3, fingers: THREE.Vector3, thumb: THREE.Vector3, size = 1, share = 0.62) {
  const P = j['poignet' + side], still = twist(j['coude' + side], P, ELBOW, jw.subVectors(j['main' + side], P), FWD), t = twist(a, b, back, fingers, thumb) - still;
  return frame(out, a, b, te.applyAxisAngle(tu, Math.atan2(Math.sin(t), Math.cos(t)) * share), size);
}

const FWD = V(0, 0, -1), ELBOW = V(0, 0.3, -1);
/** Position de repos d'un os, déduite des articulations. */
function rest(b: Bone, j: Joints): THREE.Matrix4 {
  const M = new THREE.Matrix4(), c = b.slice(-1) as 'G' | 'D';
  switch (b.slice(0, -1)) {
    case 'bras': return frame(M, j['epaule' + c], j['coude' + c], ELBOW);
    case 'avantbras': return frame(M, j['coude' + c], j['poignet' + c], ELBOW);
    case 'main': return frame(M, j['poignet' + c], j['main' + c], FWD);
    case 'cuisse': return frame(M, j['hanche' + c], j['genou' + c], FWD);
    case 'tibia': return frame(M, j['genou' + c], j['cheville' + c], FWD);
    case 'pied': return M.setPosition(j['cheville' + c]);
  }
  return M.setPosition(b === 'bassin' ? j.bassin : b === 'torse' ? j.taille : j.cou);
}

/** Squelette dont les os sont placés à la main, image par image. */
export function rig(skin: Skin) {
  const list = skin.order.map((n) => { const b = new THREE.Bone(); b.name = n; b.matrixAutoUpdate = b.matrixWorldAutoUpdate = false; return b; });
  return { skeleton: new THREE.Skeleton(list, skin.inverses), bones: Object.fromEntries(list.map((b) => [b.name, b])) as Record<Bone, THREE.Bone> };
}

/** Main gauche : la droite vue dans un miroir. */
function mirror(g: THREE.BufferGeometry) {
  const m = g.clone(), { position: p, normal: n, tangent: t } = m.attributes, i = m.index!;
  for (let k = 0; k < p.count; k++) { p.setZ(k, -p.getZ(k)); n.setZ(k, -n.getZ(k)); if (t) { t.setZ(k, -t.getZ(k)); t.setW(k, -t.getW(k)); } }
  for (let k = 0; k < i.count; k += 3) { const a = i.getX(k); i.setX(k, i.getX(k + 1)); i.setX(k + 1, a); }
  return m;
}

export async function loadModels(anisotropy: number): Promise<Models> {
  const loader = new GLTFLoader();
  const textures = (m: THREE.MeshStandardMaterial) => { for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = anisotropy; return { map: m.map!, normalMap: m.normalMap }; };
  const skin = async (name: string): Promise<Skin> => {
    const g = await loader.loadAsync(`./perso/${name}.glb`), meshes: THREE.SkinnedMesh[] = []; let raw: Record<string, number[]> | null = null;
    g.scene.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); if (o.userData.articulations) raw = o.userData.articulations; });
    const [m, light = m] = meshes.sort((a, b) => b.geometry.index!.count - a.geometry.index!.count); if (!m || !raw) throw new Error(`Personnage incomplet : ${name}`);
    const j: Joints = {}; for (const [k, v] of Object.entries(raw as Record<string, number[]>)) j[k] = V(...(v as [number, number, number]));
    const order = m.skeleton.bones.map((b) => b.name as Bone);
    return { near: m.geometry, far: light.geometry, ...textures(m.material as THREE.MeshStandardMaterial), order, inverses: order.map((b) => rest(b, j).invert()), j };
  };
  const rifle = async (): Promise<Rifle> => {
    const g = await loader.loadAsync('./perso/fusil.glb'), part = (n: string) => (g.scene.getObjectByName(n) as THREE.Mesh);
    return { body: part('fusil').geometry, mag: part('chargeur').geometry, bolt: part('levier').geometry, near: part('autre').geometry, far: part('autre-loin').geometry, ...textures(part('fusil').material as THREE.MeshStandardMaterial) };
  };
  const hand = async (name: string): Promise<Hand> => {
    const g = await loader.loadAsync(`./perso/${name}-main.glb`), m = g.scene.getObjectByName('main') as THREE.Mesh; if (!m) throw new Error(`Main introuvable : ${name}`);
    return { right: m.geometry, left: mirror(m.geometry), ...textures(m.material as THREE.MeshStandardMaterial) };
  };
  const [corsaires, vigie, hc, hv, r] = await Promise.all([skin('corsaire'), skin('vigie'), hand('corsaire'), hand('vigie'), rifle()]);
  return { corsaires, vigie, hands: { corsaires: hc, vigie: hv }, rifle: r };
}
