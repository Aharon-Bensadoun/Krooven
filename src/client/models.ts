import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Side } from '../sim/types';

type C = readonly [number, number, number];

/**
 * Assemble des formes simples et colorées en une seule géométrie.
 * « fin » : pour l'arme tenue devant les yeux. Sinon, version légère : dix personnages sont dessinés à la fois.
 */
export class Kit {
  constructor(private fin = false) {}
  private parts: THREE.BufferGeometry[] = [];
  private add(g: THREE.BufferGeometry, c: C) {
    const q = g.index ? g.toNonIndexed() : g;
    const n = q.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set(c, i * 3);
    q.setAttribute('color', new THREE.BufferAttribute(col, 3));
    for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'color'].includes(k)) q.deleteAttribute(k);
    this.parts.push(q);
    return this;
  }
  /** Boîte arrondie centrée en (x, y, z). */
  box(c: C, w: number, h: number, d: number, x = 0, y = 0, z = 0, o: { r?: number; rx?: number; ry?: number; rz?: number } = {}) {
    const r = Math.min(o.r ?? 0.012, w / 2.01, h / 2.01, d / 2.01);
    const g = this.fin ? new RoundedBoxGeometry(w, h, d, 2, r) : r < 0.013 || Math.max(w, h, d) < 0.07 ? new THREE.BoxGeometry(w, h, d) : new RoundedBoxGeometry(w, h, d, 1, r);
    if (o.rx) g.rotateX(o.rx); if (o.ry) g.rotateY(o.ry); if (o.rz) g.rotateZ(o.rz);
    return this.add(g.translate(x, y, z), c);
  }
  /** Cylindre d'axe Z (canon) ou Y. */
  tube(c: C, r0: number, r1: number, len: number, x = 0, y = 0, z = 0, axis: 'y' | 'z' = 'z', seg = 12, rx = 0) {
    const g = new THREE.CylinderGeometry(r1, r0, len, this.fin ? seg : Math.min(seg, 8));
    if (axis === 'z') g.rotateX(-Math.PI / 2);
    if (rx) g.rotateX(rx);
    return this.add(g.translate(x, y, z), c);
  }
  ball(c: C, rx: number, ry: number, rz: number, x = 0, y = 0, z = 0, seg = 12) {
    if (!this.fin) seg = Math.min(seg, 12);
    return this.add(new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75)).scale(rx, ry, rz).translate(x, y, z), c);
  }
  build() { const g = mergeVertices(mergeGeometries(this.parts)!, 1e-5); g.computeBoundingSphere(); return g; }
}

const STEEL: C = [0.05, 0.055, 0.064], DARK: C = [0.02, 0.022, 0.026], OLIVE_WOOD: C = [0.36, 0.17, 0.06], BRASS: C = [0.62, 0.38, 0.1];

/** Le KR-7 : acier bruni, bois d'olivier, laiton. Bouche vers -Z, origine en haut de la poignée. */
export const RIFLE = {
  muzzle: new THREE.Vector3(0, 0.038, -0.62),
  eject: new THREE.Vector3(0.03, 0.05, -0.08),
  body(fin = true): THREE.BufferGeometry {
    const k = new Kit(fin);
    k.box(STEEL, 0.044, 0.07, 0.29, 0, 0.03, -0.07, { r: 0.008 });
    k.box(DARK, 0.047, 0.026, 0.085, 0.001, 0.046, -0.09, { r: 0.004 });
    k.box(STEEL, 0.026, 0.014, 0.3, 0, 0.071, -0.09, { r: 0.003 });
    for (let i = 0; i < 9; i++) k.box(DARK, 0.03, 0.008, 0.012, 0, 0.079, 0.02 - i * 0.031, { r: 0.002 });
    // Garde-main en bois, ouïes et bague de laiton
    k.box(OLIVE_WOOD, 0.052, 0.058, 0.2, 0, 0.028, -0.315, { r: 0.02 });
    for (let i = 0; i < 4; i++) k.box(DARK, 0.055, 0.011, 0.026, 0, 0.044, -0.25 - i * 0.043, { r: 0.004 });
    k.tube(BRASS, 0.031, 0.031, 0.01, 0, 0.03, -0.42, 'z', 16);
    k.tube(STEEL, 0.0115, 0.0105, 0.18, 0, 0.038, -0.5);
    k.tube(STEEL, 0.008, 0.008, 0.1, 0, 0.062, -0.46);
    k.box(STEEL, 0.022, 0.044, 0.024, 0, 0.052, -0.51, { r: 0.004 });
    k.tube(DARK, 0.017, 0.015, 0.06, 0, 0.038, -0.59);
    for (let i = 0; i < 3; i++) k.box(STEEL, 0.036, 0.007, 0.007, 0, 0.038, -0.572 - i * 0.014, { r: 0.002 });
    // Organes de visée
    k.box(DARK, 0.004, 0.032, 0.006, 0, 0.09, -0.51, { r: 0.001 });
    k.box(DARK, 0.004, 0.026, 0.01, -0.012, 0.09, -0.51, { r: 0.001 }); k.box(DARK, 0.004, 0.026, 0.01, 0.012, 0.09, -0.51, { r: 0.001 });
    k.box(DARK, 0.008, 0.022, 0.012, -0.011, 0.09, 0.03, { r: 0.002 }); k.box(DARK, 0.008, 0.022, 0.012, 0.011, 0.09, 0.03, { r: 0.002 });
    // Poignée, pontet, détente
    k.box(OLIVE_WOOD, 0.034, 0.105, 0.045, 0, -0.045, 0.032, { r: 0.012, rx: 0.3 });
    k.box(STEEL, 0.012, 0.006, 0.07, 0, -0.04, -0.03, { r: 0.002 }); k.box(STEEL, 0.012, 0.036, 0.006, 0, -0.024, -0.064, { r: 0.002 });
    k.box(BRASS, 0.006, 0.026, 0.008, 0, -0.018, -0.02, { r: 0.002, rx: -0.2 });
    // Crosse
    k.box(STEEL, 0.03, 0.036, 0.09, 0, 0.034, 0.1, { r: 0.006 });
    k.box(OLIVE_WOOD, 0.038, 0.062, 0.19, 0, 0.016, 0.21, { r: 0.016, rx: 0.1 }); k.box(OLIVE_WOOD, 0.036, 0.05, 0.1, 0, -0.012, 0.265, { r: 0.014 });
    k.box(DARK, 0.04, 0.118, 0.022, 0, 0.002, 0.318, { r: 0.008 });
    // Plaque gravée
    k.box(BRASS, 0.002, 0.014, 0.05, -0.0225, 0.02, -0.02, { r: 0.0008 });
    return k.build();
  },
  bolt: (fin = true) => new Kit(fin).box(STEEL, 0.03, 0.012, 0.014, -0.034, 0.05, -0.12, { r: 0.004 }).ball(BRASS, 0.009, 0.009, 0.009, -0.052, 0.05, -0.12).build(),
  mag(fin = true): THREE.BufferGeometry {
    const k = new Kit(fin); let y = 0, z = 0;
    for (let i = 0; i < 5; i++) { const a = i * 0.1; k.box(i === 4 ? BRASS : STEEL, 0.027, i === 4 ? 0.014 : 0.044, 0.062, 0, y, z, { r: 0.005, rx: a }); y -= 0.036 * Math.cos(a); z -= 0.036 * Math.sin(a) + 0.001; }
    return k.build().translate(0, -0.02, -0.125);
  },
  /** L'arme des autres joueurs, tout en un. */
  full(fin = false) { return mergeGeometries([RIFLE.body(fin), RIFLE.bolt(fin), RIFLE.mag(fin)])!; },
};

export interface Look { skin: C; coat: C; coatDark: C; pants: C; boots: C; accent: C; glove: C }
export const LOOKS: Record<Side, Look> = {
  corsaires: { skin: [0.5, 0.29, 0.18], coat: [0.52, 0.2, 0.07], coatDark: [0.16, 0.08, 0.045], pants: [0.17, 0.14, 0.11], boots: [0.06, 0.04, 0.03], accent: [0.85, 0.42, 0.07], glove: [0.13, 0.08, 0.05] },
  vigie:     { skin: [0.52, 0.32, 0.21], coat: [0.045, 0.13, 0.24], coatDark: [0.025, 0.05, 0.085], pants: [0.09, 0.12, 0.16], boots: [0.02, 0.022, 0.026], accent: [0.2, 0.68, 0.72], glove: [0.05, 0.07, 0.09] },
};

/** Main gantée refermée sur un cylindre, pour la vue à la première personne. */
export function hand(side: Side, left: boolean): THREE.BufferGeometry {
  const L = LOOKS[side], s = left ? -1 : 1, k = new Kit(true);
  k.box(L.glove, 0.034, 0.078, 0.088, 0.036 * s, -0.004, 0, { r: 0.015 });
  for (let i = 0; i < 4; i++) {
    const z = -0.034 + i * 0.0225;
    k.box(L.glove, 0.05, 0.022, 0.02, 0.01 * s, -0.042, z, { r: 0.009 }).box(L.glove, 0.021, 0.042, 0.02, -0.022 * s, -0.024, z, { r: 0.009 });
    k.box(L.accent, 0.01, 0.012, 0.014, 0.053 * s, 0.024, z, { r: 0.003 });
  }
  k.box(L.glove, 0.022, 0.05, 0.026, 0.022 * s, 0.042, -0.02, { r: 0.01, rz: 0.7 * s });
  return k.build();
}
export const sleeve = (side: Side) => {
  const L = LOOKS[side];
  return new Kit(true).tube(L.coat, 0.075, 0.044, 0.42, 0, 0, 0.21, 'z', 14).tube(L.accent, 0.049, 0.049, 0.025, 0, 0, 0.035, 'z', 14).tube(L.glove, 0.04, 0.036, 0.05, 0, 0, -0.01, 'z', 12).build();
};
