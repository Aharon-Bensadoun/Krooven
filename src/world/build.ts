import { solidCorners, solidFaces, type GameMap, type Mat, type Solid } from '../sim/map';
import { Rng } from '../sim/math';

export type Group = 'sol' | 'quai' | 'pierre' | 'bois' | 'tuile' | 'enduit' | 'taille' | 'tole' | 'caisse' | 'volet' | 'verre' | 'peint' | 'fin';
type RGB = readonly [number, number, number];

/** Couleurs moyennes (linéaires) : teinte des sommets et rebond de lumière. */
export const ALBEDO: Record<Mat, RGB> = {
  sol: [0.17, 0.15, 0.13], quai: [0.42, 0.38, 0.33], pierre: [0.46, 0.4, 0.31], bois: [0.3, 0.18, 0.09], tuile: [0.45, 0.17, 0.08],
  ocre: [0.72, 0.4, 0.14], rose: [0.7, 0.34, 0.24], creme: [0.76, 0.62, 0.42], bleu: [0.34, 0.48, 0.56],
  rouge: [0.5, 0.09, 0.05], sarcelle: [0.05, 0.32, 0.33], acier: [0.33, 0.35, 0.37],
};

/** Taille d'une répétition de texture, en mètres. */
const TILE: Record<Group, number> = { sol: 2.7, quai: 3, pierre: 2.4, bois: 2, tuile: 1.6, enduit: 5, taille: 1, tole: 2.6, caisse: 1, volet: 1, verre: 1, peint: 1, fin: 1 };

/** « fin » : pièces peintes trop petites pour se voir de loin (barreaux, croisillons, fleurs). */
export interface Geo { pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[] }
export type WorldGeo = Partial<Record<Group, Geo>>;

type V = [number, number, number];
const WHITE: RGB = [1, 1, 1];

class Builder {
  readonly out: WorldGeo = {};
  /** Décalage de l'enduit, propre à chaque mur : les mêmes écailles ne tombent jamais au même endroit. */
  shift: [number, number] = [0, 0];
  geo(g: Group): Geo { return (this.out[g] ??= { pos: [], nor: [], uv: [], col: [], idx: [] }); }

  /** Quadrilatère o, o+u, o+u+v, o+v (sens anti-horaire), découpé pour recevoir la lumière précalculée. */
  quad(g: Group, o: V, u: V, v: V, col: RGB | ((s: number, t: number) => RGB), step: number, uvMode: 'metre' | 'unit' | 'uni' = 'metre') {
    const G = this.geo(g), base = G.pos.length / 3;
    const lu = Math.hypot(...u), lv = Math.hypot(...v);
    const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0];
    const nl = Math.hypot(nx, ny, nz) || 1;
    const cu = cuts(lu, step), cv = cuts(lv, step), T = TILE[g];
    // Textures alignées sur le monde, pour que deux blocs voisins se raccordent
    const ou = uvMode === 'unit' ? 0 : (o[0] * u[0] + o[1] * u[1] + o[2] * u[2]) / lu / T;
    const ov = uvMode === 'unit' ? 0 : (o[0] * v[0] + o[1] * v[1] + o[2] * v[2]) / lv / T;
    const [su, sv] = g === 'enduit' ? this.shift : [0, 0];
    for (const b of cv) for (const a of cu) {
      G.pos.push(o[0] + u[0] * a + v[0] * b, o[1] + u[1] * a + v[1] * b, o[2] + u[2] * a + v[2] * b);
      G.nor.push(nx / nl, ny / nl, nz / nl);
      if (uvMode === 'unit') G.uv.push(a, b); else if (uvMode === 'uni') G.uv.push(0.2 + a * 0.6, 0.3 + b * 0.4); else G.uv.push(ou + su + (a * lu) / T, ov + sv + (b * lv) / T);
      const c = typeof col === 'function' ? col(a, b) : col;
      G.col.push(c[0], c[1], c[2]);
    }
    const w = cu.length;
    for (let j = 0; j < cv.length - 1; j++) for (let i = 0; i < w - 1; i++) {
      const p = base + j * w + i;
      G.idx.push(p, p + 1, p + w + 1, p, p + w + 1, p + w);
    }
  }

  box(g: Group, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, col: RGB, step = 1.2, o: { bottom?: boolean; unit?: boolean; hide?: 'x0' | 'x1' | 'z0' | 'z1' } = {}) {
    const m = g === 'taille' ? 'uni' : o.unit ? 'unit' : 'metre', h = o.hide; // hide : la face plaquée contre un mur
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    if (h !== 'z1') this.quad(g, [x0, y0, z1], [dx, 0, 0], [0, dy, 0], col, step, m);
    if (h !== 'z0') this.quad(g, [x1, y0, z0], [-dx, 0, 0], [0, dy, 0], col, step, m);
    if (h !== 'x0') this.quad(g, [x0, y0, z0], [0, 0, dz], [0, dy, 0], col, step, m);
    if (h !== 'x1') this.quad(g, [x1, y0, z1], [0, 0, -dz], [0, dy, 0], col, step, m);
    this.quad(g, [x0, y1, z1], [dx, 0, 0], [0, 0, -dz], col, step, m);
    if (o.bottom) this.quad(g, [x0, y0, z0], [dx, 0, 0], [0, 0, dz], col, step, m);
  }

  cylinder(g: Group, x: number, z: number, y0: number, y1: number, r0: number, r1: number, seg: number, col: RGB | ((t: number) => RGB), rows = 1) {
    const G = this.geo(g);
    for (let j = 0; j < rows; j++) {
      const t0 = j / rows, t1 = (j + 1) / rows;
      const c = typeof col === 'function' ? col((t0 + t1) / 2) : col;
      const base = G.pos.length / 3;
      for (let i = 0; i <= seg; i++) for (const t of [t0, t1]) {
        const a = (i / seg) * Math.PI * 2, r = r0 + (r1 - r0) * t;
        G.pos.push(x + Math.cos(a) * r, y0 + (y1 - y0) * t, z + Math.sin(a) * r);
        G.nor.push(Math.cos(a), 0, Math.sin(a)); G.uv.push(i / seg, t); G.col.push(...c);
      }
      for (let i = 0; i < seg; i++) { const p = base + i * 2; G.idx.push(p, p + 1, p + 3, p, p + 3, p + 2); }
    }
    const c = typeof col === 'function' ? col(1) : col, base = G.pos.length / 3;
    G.pos.push(x, y1, z); G.nor.push(0, 1, 0); G.uv.push(0.5, 0.5); G.col.push(...c);
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      G.pos.push(x + Math.cos(a) * r1, y1, z + Math.sin(a) * r1); G.nor.push(0, 1, 0); G.uv.push(0, 0); G.col.push(...c);
      if (i < seg) G.idx.push(base, base + i + 2, base + i + 1);
    }
  }
}

/** Découpe [0,1] : un pas régulier, plus des lignes serrées aux bords, là où l'ombre de contact se joue. */
function cuts(len: number, step: number): number[] {
  if (len <= step * 0.6) return [0, 1];
  const edge = 0.22 / len;
  const out = [0];
  if (len > 1.2) out.push(edge);
  const n = Math.max(1, Math.round(len / step));
  for (let i = 1; i < n; i++) { const t = i / n; if (t > edge * 1.6 && t < 1 - edge * 1.6) out.push(t); }
  if (len > 1.2) out.push(1 - edge);
  out.push(1);
  return out;
}

const mul = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

const SHUTTERS: RGB[] = [[0.12, 0.3, 0.28], [0.16, 0.27, 0.42], [0.42, 0.5, 0.48], [0.36, 0.12, 0.08], [0.24, 0.32, 0.16]];
/** Pierre de taille des angles, corniches et encadrements. */
const STONE: RGB = [0.7, 0.62, 0.49];
const IRON: RGB = [0.05, 0.065, 0.07], ZINC: RGB = [0.3, 0.33, 0.34];
const FLOWERS: RGB[] = [[0.75, 0.05, 0.1], [0.8, 0.3, 0.42], [0.85, 0.62, 0.12], [0.55, 0.2, 0.6]];
const CLOTH: RGB[] = [[0.75, 0.7, 0.62], [0.62, 0.12, 0.08], [0.1, 0.28, 0.45], [0.8, 0.5, 0.12], [0.7, 0.7, 0.72], [0.1, 0.4, 0.38]];

export function buildWorld(map: GameMap): WorldGeo {
  const b = new Builder(), rng = new Rng(1307), deco = new Rng(4177);
  const B = map.bounds;
  const inside = (x: number, y: number, z: number, skip?: Solid) =>
    map.solids.some((s) => s !== skip && s.kind !== 'invisible' && x > s.x0 - 0.02 && x < s.x1 + 0.02 && y > s.y0 - 0.02 && y < s.y1 + 0.02 && z > s.z0 - 0.02 && z < s.z1 + 0.02);

  for (const s of map.solids) {
    const col = ALBEDO[s.mat], dx = s.x1 - s.x0, dy = s.y1 - s.y0, dz = s.z1 - s.z0;
    switch (s.kind) {
      case 'invisible': break;
      case 'house': house(s); break;
      case 'container': container(s); break;
      case 'crate': b.box('caisse', s.x0, s.y0, s.z0, s.x1, s.y1, s.z1, mul(WHITE, rng.range(0.8, 1.1)), 0.7, { unit: true }); break;
      case 'barrel': case 'prop': break; // modelés à part, voir Scenery.buildProps
      case 'ramp': {
        const c = solidCorners(s);
        for (const f of solidFaces.slice(0, 5)) {
          const [p, q, r, t] = f.map((i) => c[i]);
          const u: V = [q.x - p.x, q.y - p.y, q.z - p.z], v: V = [t.x - p.x, t.y - p.y, t.z - p.z];
          // Les flancs d'une rampe sont des triangles : on ne garde que les faces planes utiles
          const flat = Math.hypot(p.x + r.x - q.x - t.x, p.y + r.y - q.y - t.y, p.z + r.z - q.z - t.z) < 0.01;
          if (flat) { if (Math.hypot(...v) > 0.05 && Math.hypot(...u) > 0.05) b.quad('quai', [p.x, p.y, p.z], u, v, WHITE, 0.8); }
          else tri('quai', p, q, r, t);
        }
        break;
      }
      default:
        if (s.mat === 'sol') {
          b.quad('sol', [s.x0, 0, s.z1], [dx, 0, 0], [0, 0, -dz], WHITE, 0.85);
          b.quad('quai', [s.x1, s.y0, s.z0], [-dx, 0, 0], [0, dy, 0], mul(WHITE, 0.7), 3);
        } else {
          const g: Group = s.mat === 'quai' ? 'quai' : s.mat === 'bois' ? 'bois' : s.mat === 'tuile' ? 'tuile' : 'pierre';
          b.box(g, s.x0, s.y0, s.z0, s.x1, s.y1, s.z1, WHITE, 0.8, { bottom: s.y0 > 0.5 });
          if (g === 'pierre' && s.y0 === 0 && dy > 1 && dx > 0.6 !== dz > 0.6) // chapeau de mur
            b.box('quai', s.x0 - 0.06, s.y1, s.z0 - 0.06, s.x1 + 0.06, s.y1 + 0.09, s.z1 + 0.06, WHITE, 1);
          if (s.mat === 'tuile') b.box('bois', s.x0 + 0.1, s.y0 - 0.16, s.z0 + 0.1, s.x1 - 0.1, s.y0, s.z0 + 0.32, WHITE, 2, { bottom: true });
        }
    }
    void col;
  }

  function tri(g: Group, ...q: { x: number; y: number; z: number }[]) {
    const G = b.geo(g), base = G.pos.length / 3;
    const [p, r, t] = [q[0], q[1], q[2]];
    const ux = r.x - p.x, uy = r.y - p.y, uz = r.z - p.z, vx = t.x - p.x, vy = t.y - p.y, vz = t.z - p.z;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const c of q) { G.pos.push(c.x, c.y, c.z); G.nor.push(nx, ny, nz); G.uv.push((Math.abs(nx) > 0.5 ? c.z : c.x) / 3, c.y / 3); G.col.push(1, 1, 1); }
    G.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  function container(s: Solid) {
    const c = ALBEDO[s.mat], e = 0.09, dark = mul(c, 0.62);
    b.box('tole', s.x0 + e, s.y0 + 0.12, s.z0 + e, s.x1 - e, s.y1 - 0.06, s.z1 - e, c, 0.9);
    for (const y of [s.y0 + 0.02, s.y1 - 0.14]) {
      b.box('peint', s.x0, y, s.z0, s.x1, y + 0.14, s.z0 + e * 1.6, dark, 1, { bottom: true }); b.box('peint', s.x0, y, s.z1 - e * 1.6, s.x1, y + 0.14, s.z1, dark, 1, { bottom: true });
      b.box('peint', s.x0, y, s.z0, s.x0 + e * 1.6, y + 0.14, s.z1, dark, 1, { bottom: true }); b.box('peint', s.x1 - e * 1.6, y, s.z0, s.x1, y + 0.14, s.z1, dark, 1, { bottom: true });
    }
    for (const x of [s.x0, s.x1 - 0.15]) for (const z of [s.z0, s.z1 - 0.15]) b.box('peint', x, s.y0, z, x + 0.15, s.y1, z + 0.15, dark, 0.9);
  }

  function house(s: Solid) {
    const tint = mul(ALBEDO[s.mat], rng.range(0.92, 1.08)), h = s.y1;
    const shutter = rng.pick(SHUTTERS);
    // Soubassement sali par la pluie, haut un peu délavé
    const wall = (_: number, t: number): RGB => { const y = t * h; const k = y < 0.9 ? 0.62 + 0.38 * (y / 0.9) : 1 + 0.06 * (y / h); return mul(tint, k); };
    const dx = s.x1 - s.x0, dz = s.z1 - s.z0;
    const sides: { o: V; u: V; n: [number, number]; len: number }[] = [
      { o: [s.x0, 0, s.z1], u: [dx, 0, 0], n: [0, 1], len: dx }, { o: [s.x1, 0, s.z0], u: [-dx, 0, 0], n: [0, -1], len: dx },
      { o: [s.x0, 0, s.z0], u: [0, 0, dz], n: [-1, 0], len: dz }, { o: [s.x1, 0, s.z1], u: [0, 0, -dz], n: [1, 0], len: dz },
    ];
    for (const w of sides) {
      const mx = w.o[0] + w.u[0] / 2 + w.n[0] * 0.6, mz = w.o[2] + w.u[2] / 2 + w.n[1] * 0.6;
      const seen = mx > B.x0 && mx < B.x1 && mz > B.z0 && mz < B.z1;
      b.shift = [deco.next(), deco.next()];
      if (!seen && !(w.n[1] === -1 && s.z0 >= B.z1)) { b.quad('enduit', w.o, w.u, [0, h, 0], wall, 4); continue; }
      b.quad('enduit', w.o, w.u, [0, h, 0], wall, 1);
      facade(w, h, shutter, s);
    }
    corners(s, h);
    // Corniche et toit de tuiles à deux pentes
    b.box('taille', s.x0 - 0.09, h - 0.42, s.z0 - 0.09, s.x1 + 0.09, h - 0.26, s.z1 + 0.09, STONE, 2, { bottom: true });
    b.box('quai', s.x0 - 0.18, h - 0.28, s.z0 - 0.18, s.x1 + 0.18, h, s.z1 + 0.18, mul(WHITE, 1.05), 1.4, { bottom: true });
    const o = 0.42, y = h, x0 = s.x0 - o, x1 = s.x1 + o, z0 = s.z0 - o, z1 = s.z1 + o, r = Math.min(dx, dz) * 0.22;
    b.box('tuile', x0, y, z0, x1, y + 0.12, z1, mul(WHITE, 0.8), 2.5, { bottom: true });
    if (dx >= dz) {
      const zm = (z0 + z1) / 2;
      b.quad('tuile', [x0, y + 0.12, z1], [x1 - x0, 0, 0], [0, r, zm - z1], WHITE, 2.5); b.quad('tuile', [x1, y + 0.12, z0], [x0 - x1, 0, 0], [0, r, zm - z0], WHITE, 2.5);
      for (const [x, sg] of [[s.x0, -1], [s.x1, 1]] as const) gable(x, sg, true);
    } else {
      const xm = (x0 + x1) / 2;
      b.quad('tuile', [x0, y + 0.12, z0], [0, 0, z1 - z0], [xm - x0, r, 0], WHITE, 2.5); b.quad('tuile', [x1, y + 0.12, z1], [0, 0, z0 - z1], [xm - x1, r, 0], WHITE, 2.5);
      for (const [z, sg] of [[s.z0, -1], [s.z1, 1]] as const) gable(z, sg, false);
    }
    // Cheminées, près du faîte
    for (let k = 0, n = 1 + deco.int(2); k < n; k++) {
      const t = deco.range(0.18, 0.4) + k * 0.42, cx = dx >= dz ? x0 + (x1 - x0) * t : (x0 + x1) / 2 + deco.range(-0.7, 0.7), cz = dx >= dz ? (z0 + z1) / 2 + deco.range(-0.7, 0.7) : z0 + (z1 - z0) * t;
      const top = y + r + deco.range(0.55, 0.95);
      b.box('enduit', cx - 0.32, y + 0.1, cz - 0.42, cx + 0.32, top, cz + 0.42, mul(tint, 0.92), 3);
      b.box('taille', cx - 0.4, top, cz - 0.5, cx + 0.4, top + 0.12, cz + 0.5, STONE, 3, { bottom: true });
      for (const d of [-0.22, 0.22]) b.cylinder('peint', cx, cz + d, top + 0.12, top + 0.48, 0.13, 0.1, 8, [0.42, 0.16, 0.08]);
    }
    function gable(at: number, sg: number, alongX: boolean) {
      const G = b.geo('enduit'), base = G.pos.length / 3;
      const pts: V[] = alongX ? [[at, y, z0], [at, y, z1], [at, y + r, (z0 + z1) / 2]] : [[x0, y, at], [x1, y, at], [(x0 + x1) / 2, y + r, at]];
      for (const p of pts) { G.pos.push(...p); G.nor.push(alongX ? sg : 0, 0, alongX ? 0 : sg); G.uv.push((alongX ? p[2] : p[0]) / 4, p[1] / 4); G.col.push(...tint); }
      const flip = alongX ? sg < 0 : sg > 0;
      if (flip) G.idx.push(base, base + 1, base + 2); else G.idx.push(base, base + 2, base + 1);
    }
  }

  /** Chaînes d'angle : une pierre longue, une pierre courte, là où l'angle est libre. */
  function corners(s: Solid, h: number) {
    for (const [cx, sx] of [[s.x0, -1], [s.x1, 1]] as const) for (const [cz, sz] of [[s.z0, -1], [s.z1, 1]] as const) {
      if (cx + sx < B.x0 && cz + sz < B.z0 || cx < B.x0 + 0.1 && sx < 0 || cx > B.x1 - 0.1 && sx > 0) continue;
      const H = 0.44, n = Math.floor((h - 0.45) / H);
      for (let k = 0; k < n; k++) {
        const y = k * H, long = k % 2 === 0, e = 0.035;
        if (inside(cx + sx * 0.12, y + 0.2, cz - sz * 0.3, s) || inside(cx - sx * 0.3, y + 0.2, cz + sz * 0.12, s)) continue;
        const lx = long ? 0.62 : 0.36, lz = long ? 0.36 : 0.62, c = mul(STONE, deco.range(0.86, 1.1) * (k ? 1 : 0.8));
        const ox = cx + sx * e, oz = cz + sz * e, ix = cx - sx * lx, iz = cz - sz * lz, y0 = k ? y + 0.006 : 0, dy = y + H - 0.006 - y0;
        // Deux faces, et la tranche du dessus et des côtés : le reste est dans le mur
        const faceX = (a: number, z0: number, z1: number, sg: number) => sg > 0 ? b.quad('taille', [a, y0, Math.max(z0, z1)], [0, 0, -Math.abs(z1 - z0)], [0, dy, 0], c, 9, 'unit') : b.quad('taille', [a, y0, Math.min(z0, z1)], [0, 0, Math.abs(z1 - z0)], [0, dy, 0], c, 9, 'unit');
        const faceZ = (a: number, x0: number, x1: number, sg: number) => sg > 0 ? b.quad('taille', [Math.min(x0, x1), y0, a], [Math.abs(x1 - x0), 0, 0], [0, dy, 0], c, 9, 'unit') : b.quad('taille', [Math.max(x0, x1), y0, a], [-Math.abs(x1 - x0), 0, 0], [0, dy, 0], c, 9, 'unit');
        faceX(ox, oz, iz, sx); faceZ(oz, ox, ix, sz); faceZ(iz, ox, cx, -sz); faceX(ix, oz, cz, -sx);
      }
    }
  }

  function facade(w: { o: V; u: V; n: [number, number]; len: number }, h: number, shutter: RGB, s: Solid) {
    const ux = w.u[0] / w.len, uz = w.u[2] / w.len, [nx, nz] = w.n;
    // Petite boîte posée sur la façade : a = position le long du mur, d = saillie
    const put = (g: Group, a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, col: RGB, unit = false) => {
      const xs = [w.o[0] + ux * a0 + nx * d0, w.o[0] + ux * a1 + nx * d1], zs = [w.o[2] + uz * a0 + nz * d0, w.o[2] + uz * a1 + nz * d1];
      b.box(g, Math.min(...xs), y0, Math.min(...zs), Math.max(...xs), y1, Math.max(...zs), col, 3, { bottom: y0 > 0.05, unit, hide: d0 < 0.07 ? (nx ? (nx > 0 ? 'x0' : 'x1') : nz > 0 ? 'z0' : 'z1') : undefined });
    };
    const free = (a0: number, a1: number, y0: number, y1: number, d: number) =>
      [a0, (a0 + a1) / 2, a1].every((a) => [y0, y1].every((y) => !inside(w.o[0] + ux * a + nx * d, y, w.o[2] + uz * a + nz * d, s)));
    const pane = (c: number, y: number, col: RGB) => b.quad('verre', [w.o[0] + ux * (c - 0.43) + nx * 0.06, y, w.o[2] + uz * (c - 0.43) + nz * 0.06], [ux * 0.86, 0, uz * 0.86], [0, 1.5, 0], col, 3, 'unit');
    const n = Math.max(1, Math.floor((w.len - 0.9) / 2.7)), gap = w.len / n;
    const stone: RGB = [1.05, 1.0, 0.92];
    // Soubassement de pierre et bandeau d'étage
    for (let a = 0; a < w.len - 0.01; a += w.len / Math.max(1, Math.round(w.len / 1.6))) {
      const e = Math.min(w.len, a + w.len / Math.max(1, Math.round(w.len / 1.6)));
      if (free(a + 0.1, e - 0.1, 0.1, 0.5, 0.12)) put('pierre', a, e, 0, 0.56, 0, 0.03, mul(WHITE, 0.86));
      if (h > 4.5 && free(a + 0.1, e - 0.1, 3.2, 3.36, 0.12)) put('taille', a, e, 3.2, 3.37, 0, 0.06, STONE);
    }
    // Descente d'eau
    if (w.len > 4 && deco.next() < 0.6 && free(0.8, 1, 0.3, 2.5, 0.2)) {
      const px = w.o[0] + ux * 0.88 + nx * 0.09, pz = w.o[2] + uz * 0.88 + nz * 0.09;
      b.cylinder('peint', px, pz, 0.12, h - 0.3, 0.05, 0.05, 7, ZINC, 3);
      for (const y of [0.9, 3.1, 5.4]) if (y < h - 0.6) b.cylinder('peint', px, pz, y, y + 0.07, 0.07, 0.07, 7, mul(ZINC, 0.7));
    }
    let door = -1;
    if (w.len > 5) door = rng.int(n);
    for (let f = 0; 1 + f * 2.9 + 1.7 < h - 0.4; f++) for (let i = 0; i < n; i++) {
      const c = gap * (i + 0.5), y = 1.05 + f * 2.9;
      if (f === 0 && i === door && free(c - 0.7, c + 0.7, 0.1, 2.3, 0.3)) {
        put('quai', c - 0.72, c + 0.72, 0, 2.42, 0, 0.05, stone);
        put('bois', c - 0.55, c + 0.55, 0.02, 2.25, 0, 0.08, mul(shutter, 3.2));
        put('fin', c + 0.36, c + 0.42, 1.02, 1.1, 0.08, 0.13, [0.6, 0.42, 0.14]);
        put('taille', c - 0.82, c + 0.82, 2.38, 2.54, 0, 0.12, STONE);
        if (rng.next() < 0.55 && free(c - 1.2, c + 1.2, 2.5, 3, 0.9)) awning(c);
        else if (free(c + 0.8, c + 1.2, 2, 2.7, 0.4)) lantern(c + 1.02, 2.15);
        continue;
      }
      if (rng.next() < (f === 0 ? 0.3 : 0.08) || !free(c - 0.95, c + 0.95, y, y + 1.6, 0.25)) continue;
      put('quai', c - 0.55, c + 0.55, y - 0.1, y + 1.62, 0, 0.045, stone);
      pane(c, y, rng.next() < 0.14 ? [1.7, 0.82, 0.27] : [0.05, 0.06, 0.08]);
      put('fin', c - 0.025, c + 0.025, y, y + 1.5, 0.06, 0.085, [0.62, 0.58, 0.5]);
      put('fin', c - 0.43, c + 0.43, y + 0.98, y + 1.03, 0.06, 0.085, [0.62, 0.58, 0.5]);
      put('taille', c - 0.62, c + 0.62, y + 1.58, y + 1.74, 0, 0.1, STONE);
      if (f > 0 && deco.next() < 0.24 && free(c - 1.1, c + 1.1, y - 0.3, y + 1, 0.8)) { balcony(c, y - 0.06); put('volet', c - 1.0, c - 0.56, y, y + 1.5, 0.01, 0.07, shutter, true); put('volet', c + 0.56, c + 1.0, y, y + 1.5, 0.01, 0.07, shutter, true); continue; }
      put('quai', c - 0.62, c + 0.62, y - 0.16, y - 0.06, 0, 0.17, stone);
      if (rng.next() < 0.16) { put('volet', c - 0.44, c, y, y + 1.5, 0.06, 0.11, shutter, true); put('volet', c, c + 0.44, y, y + 1.5, 0.06, 0.11, shutter, true); }
      else { put('volet', c - 1.0, c - 0.56, y, y + 1.5, 0.01, 0.07, shutter, true); put('volet', c + 0.56, c + 1.0, y, y + 1.5, 0.01, 0.07, shutter, true); }
      if (f > 0 && rng.next() < 0.3) { // jardinière fleurie
        put('peint', c - 0.45, c + 0.45, y - 0.06, y + 0.12, 0.05, 0.24, [0.4, 0.17, 0.08]);
        for (let k = 0; k < 7; k++) { const a = c - 0.38 + k * 0.125; put('fin', a - 0.06, a + 0.06, y + 0.1, y + rng.range(0.2, 0.34), 0.07, 0.22, k % 2 ? [0.08, 0.2, 0.05] : rng.pick([[0.7, 0.06, 0.12], [0.75, 0.3, 0.4], [0.1, 0.24, 0.06]] as RGB[])); }
      }
    }
    /** Balcon de fer forgé, avec ses pots de fleurs. */
    function balcony(c: number, y: number) {
      const W = 1.05, D = 0.72, R = 0.92;
      put('taille', c - W, c + W, y - 0.13, y, 0, D, STONE); put('taille', c - W + 0.08, c + W - 0.08, y - 0.21, y - 0.13, 0, D - 0.1, mul(STONE, 0.9));
      for (const a of [-0.7, 0.7]) { put('taille', c + a - 0.09, c + a + 0.09, y - 0.42, y - 0.2, 0, 0.42, mul(STONE, 0.9)); put('taille', c + a - 0.09, c + a + 0.09, y - 0.62, y - 0.42, 0, 0.2, mul(STONE, 0.85)); }
      put('fin', c - W, c + W, y + R, y + R + 0.045, D - 0.06, D, IRON); put('fin', c - W, c + W, y + 0.08, y + 0.11, D - 0.045, D - 0.015, IRON);
      for (const a of [-W, W - 0.05]) { put('fin', c + a, c + a + 0.05, y + R, y + R + 0.045, 0, D, IRON); put('fin', c + a + 0.01, c + a + 0.04, y + 0.08, y + 0.11, 0, D, IRON); for (const d of [0.2, 0.42]) put('fin', c + a + 0.012, c + a + 0.038, y, y + R, d, d + 0.026, IRON); }
      for (let k = 0; k <= 12; k++) { const a = c - W + 0.012 + (k / 12) * (W * 2 - 0.05), e = k % 12 ? 0.026 : 0.045; put('fin', a, a + e, y, y + R, D - 0.03 - e / 2, D - 0.03 + e / 2, IRON); }
      for (let k = 0; k < 3; k++) if (deco.next() < 0.75) {
        const a = c - 0.7 + k * 0.7 + deco.range(-0.1, 0.1), px = w.o[0] + ux * a + nx * 0.5, pz = w.o[2] + uz * a + nz * 0.5;
        b.cylinder('fin', px, pz, y, y + 0.22, 0.1, 0.14, 9, [0.46, 0.17, 0.08]); bush(px, y + 0.3, pz, 0.2, deco.pick(FLOWERS));
      }
    }
    function lantern(a: number, y: number) {
      put('fin', a - 0.04, a + 0.04, y + 0.12, y + 0.42, 0, 0.03, IRON); put('fin', a - 0.018, a + 0.018, y + 0.44, y + 0.48, 0, 0.27, IRON);
      put('fin', a - 0.075, a + 0.075, y + 0.06, y + 0.33, 0.17, 0.32, [2.4, 1.45, 0.6]);
      put('fin', a - 0.11, a + 0.11, y + 0.33, y + 0.38, 0.135, 0.355, IRON); put('fin', a - 0.05, a + 0.05, y + 0.38, y + 0.45, 0.195, 0.295, IRON); put('fin', a - 0.09, a + 0.09, y + 0.02, y + 0.06, 0.155, 0.335, IRON);
      for (const x of [-0.08, 0.06]) for (const d of [0.165, 0.305]) put('fin', a + x, a + x + 0.02, y + 0.06, y + 0.33, d, d + 0.02, IRON);
    }
    function awning(c: number) {
      const red = rng.next() < 0.5;
      for (let k = 0; k < 8; k++) {
        const a = c - 1.2 + k * 0.3, q: RGB = k % 2 ? [0.78, 0.74, 0.66] : red ? [0.62, 0.1, 0.06] : [0.06, 0.26, 0.38];
        const P = (al: number, y: number, d: number): V => [w.o[0] + ux * al + nx * d, y, w.o[2] + uz * al + nz * d];
        const p0 = P(a, 2.55, 0.95), p1 = P(a + 0.3, 2.55, 0.95), p2 = P(a, 3.0, 0.02);
        const u: V = [p1[0] - p0[0], 0, p1[2] - p0[2]], v: V = [p2[0] - p0[0], 0.45, p2[2] - p0[2]];
        b.quad('peint', p0, u, v, q, 3); b.quad('peint', p1, [-u[0], 0, -u[2]], v, mul(q, 0.8), 3);
        b.quad('peint', [p0[0], 2.37, p0[2]], u, [0, 0.18, 0], q, 3);
      }
    }
  }

  /** Touffe de feuilles et de fleurs, en petites facettes. */
  function bush(x: number, y: number, z: number, r: number, bloom: RGB) {
    const G = b.geo('fin');
    for (let k = 0; k < 11; k++) {
      const a = deco.next() * 6.283, e = deco.range(-0.25, 1.1), d = r * deco.range(0.35, 0.85), px = x + Math.cos(a) * Math.cos(e) * d, py = y + Math.sin(e) * d, pz = z + Math.sin(a) * Math.cos(e) * d;
      const q = k % 3 === 0 ? 0.05 : 0.09, c: RGB = k % 3 === 0 ? bloom : mul([0.09, 0.2, 0.05], deco.range(0.7, 1.5)), base = G.pos.length / 3;
      // Petit octaèdre à normales douces
      for (const [i, j, l] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) { G.pos.push(px + i * q, py + j * q, pz + l * q); G.nor.push(i, j, l); G.uv.push(0, 0); G.col.push(...c); }
      for (const [i, j, l] of [[0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0], [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5]] as const) G.idx.push(base + i, base + j, base + l);
    }
  }

  // Linge entre les façades
  const laundry = (x0: number, x1: number, z: number, y: number) => {
    b.box('peint', x0, y, z - 0.01, x1, y + 0.02, z + 0.01, [0.1, 0.1, 0.1], 9);
    for (let x = x0 + 0.35; x < x1 - 0.7;) {
      const wd = rng.range(0.45, 0.85), ht = rng.range(0.6, 1.15), c = rng.pick(CLOTH);
      b.quad('peint', [x, y - ht, z], [wd, 0, 0], [0, ht, 0], c, 0.6); b.quad('peint', [x + wd, y - ht, z], [-wd, 0, 0], [0, ht, 0], c, 0.6);
      x += wd + rng.range(0.1, 0.35);
    }
  };
  laundry(-12, -8, -8, 5.2); laundry(-12, -8, -11.5, 6.1); laundry(10, 14, -9.5, 5.4); laundry(-10, -6, 8, 5.3); laundry(-10, -6, 11.5, 6); laundry(12, 16, 9, 5.6);

  // Quai : bittes d'amarrage, lampadaires, digue et phare
  for (let x = -40; x <= 40; x += 8) { b.cylinder('peint', x, -28.2, 0.75, 1.05, 0.16, 0.13, 10, [0.07, 0.08, 0.09]); b.cylinder('peint', x, -28.2, 1.05, 1.17, 0.22, 0.2, 10, [0.07, 0.08, 0.09]); }
  for (const x of [-36, -16, 14, 34]) {
    b.cylinder('peint', x, -27.6, 0, 4.4, 0.08, 0.05, 8, [0.05, 0.09, 0.09], 3);
    b.box('peint', x - 0.17, 4.4, -27.77, x + 0.17, 4.85, -27.43, [2.6, 1.7, 0.8], 2, { bottom: true });
    b.box('peint', x - 0.24, 4.85, -27.84, x + 0.24, 4.93, -27.36, [0.05, 0.09, 0.09], 2, { bottom: true });
  }
  b.box('quai', 58, -3, -96, 64, 0.8, -40, mul(WHITE, 0.8), 8);
  b.cylinder('peint', 61, -92, 0.8, 17, 1.9, 1.35, 20, (t) => (Math.floor(t * 5) % 2 ? [0.7, 0.13, 0.08] : [0.82, 0.78, 0.7]), 10);
  b.cylinder('peint', 61, -92, 17, 17.4, 2, 2, 20, [0.1, 0.12, 0.13]);
  b.cylinder('peint', 61, -92, 17.4, 19.4, 1, 1, 12, [3, 2.1, 1]);
  b.cylinder('peint', 61, -92, 19.4, 20.6, 1.3, 0.1, 12, [0.7, 0.13, 0.08]);
  return b.out;
}

/** Empreinte de la géométrie : détecte une lumière précalculée périmée. */
export function worldHash(w: WorldGeo): number {
  let h = 2166136261;
  for (const g of Object.keys(w).sort() as Group[]) for (const v of w[g]!.pos) h = Math.imul(h ^ Math.round(v * 100), 16777619);
  return h >>> 0;
}
