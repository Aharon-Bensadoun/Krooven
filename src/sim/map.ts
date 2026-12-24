import type { Side, Vec3 } from './types';

export type Mat =
  | 'sol' | 'quai' | 'pierre' | 'bois' | 'tuile'
  | 'ocre' | 'rose' | 'creme' | 'bleu'
  | 'rouge' | 'sarcelle' | 'acier';

export type SolidKind = 'box' | 'house' | 'crate' | 'container' | 'barrel' | 'ramp' | 'invisible' | 'prop';

/** Objets du port, modelés à part (outils/objets.py). « prop » est leur volume de collision. */
export type PropKind = 'etal' | 'barque' | 'olivier' | 'bougainvillier' | 'tonneau' | 'casier' | 'bacs' | 'ancre' | 'corde';
export interface Prop { kind: PropKind; x: number; y: number; z: number; yaw: number; scale: number }

export interface Solid {
  kind: SolidKind;
  mat: Mat;
  x0: number; y0: number; z0: number;
  x1: number; y1: number; z1: number;
  /** Rampe : direction dans laquelle elle monte. */
  dir?: '+x' | '-x' | '+z' | '-z';
}

export type Zone = 'A' | 'mid' | 'B';

export interface Hold { zone: Zone; pos: Vec3; look: Vec3; crouch?: boolean }
export interface Route { zone: Zone; pts: Vec3[] }

export interface GameMap {
  name: string;
  bounds: { x0: number; z0: number; x1: number; z1: number };
  solids: Solid[];
  props: Prop[];
  spawns: Record<Side, { pos: Vec3; yaw: number }[]>;
  sites: { zone: 'A' | 'B'; x: number; z: number; r: number }[];
  holds: Hold[];
  routes: Route[];
}

const p = (x: number, z: number, y = 0): Vec3 => ({ x, y, z });

/** « Port-Salin » : trois voies ouest-est entre le quai (nord, site A) et la halle aux poissons (sud, site B). */
function buildPortSalin(): GameMap {
  const s: Solid[] = [], props: Prop[] = [];
  const add = (kind: SolidKind, mat: Mat, x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, dir?: Solid['dir']) =>
    s.push({ kind, mat, x0, y0, z0, x1, y1, z1, dir });
  const house = (mat: Mat, x0: number, z0: number, x1: number, z1: number, h: number) => add('house', mat, x0, z0, x1, z1, 0, h);
  const wall = (x0: number, z0: number, x1: number, z1: number, h: number, y0 = 0, mat: Mat = 'pierre') => add('box', mat, x0, z0, x1, z1, y0, y0 + h);
  const crate = (x: number, z: number, size = 1.2, y0 = 0) => add('crate', 'bois', x - size / 2, z - size / 2, x + size / 2, z + size / 2, y0, y0 + size);
  const container = (mat: Mat, x0: number, z0: number, x1: number, z1: number, y0 = 0) => add('container', mat, x0, z0, x1, z1, y0, y0 + 2.6);
  const put = (kind: PropKind, x: number, z: number, yaw = 0, y = 0, scale = 1) => props.push({ kind, x, y, z, yaw, scale });
  const barrel = (x: number, z: number, y0 = 0) => { add('barrel', 'bois', x - 0.32, z - 0.32, x + 0.32, z + 0.32, y0, y0 + 0.95); put('tonneau', x, z, (x * 7.3 + z * 3.1) % 6.28, y0); };
  /** Objet qui arrête les joueurs et les balles : sx, sz et h donnent son volume. */
  const solid = (kind: PropKind, x: number, z: number, sx: number, sz: number, h: number, yaw = 0, y = 0, scale = 1) => { add('prop', kind === 'ancre' ? 'acier' : kind === 'olivier' || kind === 'bougainvillier' ? 'pierre' : 'bois', x - sx / 2, z - sz / 2, x + sx / 2, z + sz / 2, y, y + h); put(kind, x, z, yaw, y, scale); };

  // Sol et quai
  add('box', 'sol', -56, -28.4, 56, 40, -2.5, 0);

  // Façades du pourtour
  house('ocre', -44, 28, -33, 38, 9); house('rose', -33, 28, -20, 38, 7.5); house('creme', -20, 28, -8, 38, 10);
  house('bleu', -8, 28, 6, 38, 8); house('ocre', 6, 28, 18, 38, 9); house('rose', 18, 28, 31, 38, 8.5); house('creme', 31, 28, 44, 38, 10);
  house('creme', -54, -28, -44, -12, 8); house('ocre', -54, -12, -44, 4, 9.5); house('rose', -54, 4, -44, 20, 8); house('bleu', -54, 20, -44, 38, 9);
  house('rose', 44, -28, 54, -10, 7); house('creme', 44, -10, 54, 8, 10.5); house('ocre', 44, 8, 54, 24, 8); house('bleu', 44, 24, 54, 38, 9);

  // Parapet du quai : la mer est derrière
  wall(-44, -28.4, 44, -28, 0.75, 0, 'quai');
  add('invisible', 'pierre', -44, -29, 44, -28, 0, 14);

  // Pâté de maisons nord (entre le quai et la rue centrale)
  house('ocre', -30, -14, -21, -5, 7.5); house('creme', -21, -14, -12, -5, 9);
  house('rose', -8, -14, 1, -5, 8); house('bleu', 1, -14, 10, -5, 9.5);
  house('creme', 14, -14, 23, -5, 8); house('ocre', 23, -14, 32, -5, 9);
  // Pâté de maisons sud (entre la rue centrale et la halle)
  house('creme', -32, 5, -21, 14, 8.5); house('rose', -21, 5, -10, 14, 7.5);
  house('ocre', -6, 5, 3, 14, 9); house('creme', 3, 5, 12, 14, 8);
  house('bleu', 16, 5, 24, 14, 8.5); house('rose', 24, 5, 32, 14, 9.5);

  // Rue centrale : chicane, caisses, terrasse
  wall(-3, -5, -2.2, 1, 4); wall(4.2, -1, 5, 5, 4);
  crate(-14.5, 3.6, 1.4); crate(-13.1, 4.1, 1); crate(-20, -3.9, 1.4); barrel(-18.8, -4.4);
  crate(8.6, -4.1, 1.4); barrel(7.3, 4.3);
  add('ramp', 'quai', 18, -5, 20, 5, 0, 1, '+x');
  add('box', 'quai', 20, -5, 27, 5, 0, 1);
  add('ramp', 'quai', 27, -5, 29, 5, 0, 1, '-x');
  wall(20.1, -5, 20.6, -1.6, 0.95, 1); wall(20.1, 1.9, 20.6, 5, 0.95, 1);
  crate(25, 3.9, 1.2, 1);

  // Quai (voie A)
  container('rouge', -24, -19.4, -18, -17);
  crate(-26.6, -26, 1.4); crate(-25.2, -26.4, 1);
  container('sarcelle', -13.5, -27.2, -7.5, -24.8);
  add('box', 'bois', -6, -28, 1, -22.5, 0, 3.6);
  container('acier', 4, -20.6, 10, -18.2);
  barrel(-6.6, -14.6); barrel(-5.8, -14.5); crate(1.9, -14.8, 1.2);
  crate(12.6, -26.8, 1.4); crate(12.4, -25.4, 1);
  // Site A
  add('box', 'quai', 19, -25.6, 28, -18.4, 0, 0.9);
  add('ramp', 'quai', 17.2, -23.6, 19, -20.6, 0, 0.9, '+x');
  add('ramp', 'quai', 22, -18.4, 25, -16.6, 0, 0.9, '-z');
  add('ramp', 'quai', 28, -23, 29.8, -20.5, 0, 0.9, '-x');
  container('rouge', 21, -25.4, 27, -23, 0.9);
  crate(22.6, -20.4, 1.2, 0.9); crate(23.8, -20.6, 1, 0.9); crate(26.9, -19.2, 1.2, 0.9); barrel(19.6, -19, 0.9);
  crate(15.4, -15, 1.4); crate(15.2, -16.4, 1);
  wall(31, -20, 31.6, -15.5, 1.25);

  // Voie B
  wall(-14, 14, -13.2, 20.6, 3.6); wall(-3, 21.4, -2.2, 28, 3.6);
  crate(-21, 25.4, 1.4); crate(-19.7, 26, 1); crate(-8.2, 15, 1.4); crate(-7, 15.3, 1); barrel(-9.4, 14.6);
  crate(3.5, 26.8, 1.4); crate(4.8, 27.1, 1); crate(4.4, 20.4, 1.2);
  // Porte de la halle
  wall(9.5, 14, 10.5, 16, 4.6); wall(9.5, 19, 10.5, 23, 4.6); wall(9.5, 26.6, 10.5, 28, 4.6);
  wall(9.5, 16, 10.5, 19, 1.8, 2.8); wall(9.5, 23, 10.5, 26.6, 1.8, 2.8);
  // Site B : la halle
  add('box', 'tuile', 13.6, 15.2, 30.4, 27.4, 4.5, 4.8);
  for (const x of [14.6, 22, 29.4]) for (const z of [16.4, 26.4]) wall(x - 0.28, z - 0.28, x + 0.28, z + 0.28, 4.5);
  solid('etal', 19.25, 19.6, 3.5, 1.2, 1.05); solid('etal', 25.25, 23.2, 3.5, 1.2, 1.05, Math.PI);
  crate(17.2, 24.4, 1.2); crate(18.4, 24.6, 1); crate(17.4, 24.5, 1, 1.2);
  container('sarcelle', 25.6, 16.6, 28, 20.6);
  barrel(21.5, 25.4); barrel(22.6, 17.2);

  // Cour de la Vigie
  container('sarcelle', 35.6, -7, 38, -1); crate(35.4, 11, 1.4); crate(35.2, 12.4, 1);
  wall(33.4, 18, 34, 24.5, 1.25); crate(40.5, -19, 1.4); barrel(41.7, -19.4); crate(41, 25.4, 1.4);
  // Cour des Corsaires
  container('rouge', -36, 7, -33.6, 13); crate(-34.6, -9.4, 1.4); crate(-34.9, -8, 1); crate(-42, -23, 1.4); barrel(-42.6, -21.6); crate(-42, 22.4, 1.4);

  // Arbres et fleurs en pot, à l'angle des maisons
  const H = Math.PI / 2;
  for (const [x, z, k] of [[-29.3, -4.4, 0], [-12.7, -4.4, 1], [14.7, -4.4, 0], [-31.3, 4.4, 1], [-10.7, 4.4, 0], [11.3, 4.4, 1], [31.3, 4.4, 0], [-29.3, -14.6, 1], [-12.8, -14.6, 0], [9.3, -14.6, 0], [31.3, -14.6, 1], [-31.3, 14.6, 0], [-20.4, 14.6, 1], [2.3, 14.6, 0], [31.2, 14.6, 1],
    [-32.3, 27.4, 1], [-12, 27.4, 0], [32.3, 27.4, 0], [-43.4, -11.3, 0], [-43.4, 9.6, 1], [43.4, -9.4, 0], [43.4, 9.6, 1]] as const) solid(k ? 'bougainvillier' : 'olivier', x, z, 0.56, 0.56, 0.62, k ? 0 : x);
  // Matériel de pêche le long du quai et près de la halle
  for (const [x, z, a] of [[-31, -27.3, 0.1], [-2.6, -21.9, 0.05], [31.4, -27.3, 3.2], [-15.8, 15, 3.1], [12.4, 27.3, 0.05]] as const) { add('prop', 'bois', x - 0.8, z - 0.475, x + 0.8, z + 0.475, 0, 0.5); put('casier', x - 0.42, z, a); put('casier', x + 0.44, z + 0.05, a + 0.22); }
  for (const [x, z, a, n] of [[-38.2, -27.4, 0.1, 2], [10.4, -27.4, 0, 1], [36.4, -27.4, 0.2, 2], [31.5, 21.2, H, 1]] as const) for (let k = 0; k < n; k++) solid('casier', x, z, k ? 0.6 : a === H ? 0.55 : 0.85, a === H ? 0.85 : 0.55, 0.42, a + k * 0.3, k * 0.42);
  put('casier', -42, -23, 0.5, 1.4); put('casier', 12.6, -26.8, 1.2, 1.4); put('casier', 3.5, 26.8, 0.3, 1.4); put('corde', 41, 25.4, 0, 1.4); put('corde', -42, 22.4, 0, 1.4);
  for (const [x, z, a] of [[2, -27.3, 0.1], [12.2, 14.7, 0], [24.6, 27.2, 0.05], [28.9, 21.6, H], [-20.4, -16.8, 0.1], [-27.6, 27.4, 0]] as const) solid('bacs', x, z, a === H ? 0.6 : 0.8, a === H ? 0.8 : 0.6, 0.8, a);
  for (const x of [-35.2, -23.2, 4.8, 16.8, 32.8]) put('corde', x, -27.45, x);
  solid('ancre', -42.9, -14.6, 0.9, 0.9, 1.1, H); solid('ancre', 33.2, -24.9, 0.9, 0.9, 1.1, 0.3); solid('ancre', 42.9, 15, 0.9, 0.9, 1.1, -H);
  // Barques tirées au sec
  solid('barque', -37, -17.6, 4.1, 1.5, 0.95, 0, 0, 0.88); solid('barque', 38, -23.6, 4.1, 1.5, 0.95, Math.PI, 0, 0.88);

  return {
    name: 'Port-Salin',
    bounds: { x0: -44, z0: -28, x1: 44, z1: 28 },
    solids: s, props,
    spawns: {
      corsaires: [0, -2.6, 2.6, -5.2, 5.2].map((z, i) => ({ pos: p(-41.6 + (i === 0 ? 3.6 : 0), z), yaw: -Math.PI / 2 })),
      vigie: [1.6, -1, 4.2, -3.6, 6.8].map((z, i) => ({ pos: p(42.2 - (i === 0 ? 3.6 : 0), z), yaw: Math.PI / 2 })),
    },
    sites: [{ zone: 'A', x: 23.5, z: -21.5, r: 6 }, { zone: 'B', x: 22, z: 21.4, r: 6.5 }],
    holds: [
      { zone: 'A', pos: p(28.8, -19.2), look: p(6, -21.6, 1.4) },
      { zone: 'A', pos: p(32.4, -17.6), look: p(10, -17, 1.4) },
      { zone: 'A', pos: p(20.4, -22, 0.9), look: p(2, -20, 1.4) },
      { zone: 'A', pos: p(16.6, -15), look: p(2, -16.4, 1.4) },
      { zone: 'A', pos: p(25.6, -20.6, 0.9), look: p(12, -20, 1.4), crouch: true },
      { zone: 'mid', pos: p(21.4, -3.2, 1), look: p(0, 2, 1.5) },
      { zone: 'mid', pos: p(21.4, 3.4, 1), look: p(0, -2, 1.5) },
      { zone: 'mid', pos: p(30.5, 2), look: p(18, 0, 1.6) },
      { zone: 'mid', pos: p(12, -8), look: p(6, 0, 1.4) },
      { zone: 'B', pos: p(28.4, 25), look: p(10, 24.8, 1.4) },
      { zone: 'B', pos: p(25, 24.6), look: p(10, 24.8, 1.4), crouch: true },
      { zone: 'B', pos: p(19.2, 21), look: p(10, 17.5, 1.4), crouch: true },
      { zone: 'B', pos: p(34.8, 21), look: p(12, 22, 1.4) },
      { zone: 'B', pos: p(14.2, 11), look: p(14, 0, 1.4) },
    ],
    routes: [
      { zone: 'A', pts: [p(-30, -22), p(-10, -20), p(2.5, -21.8), p(14, -21.8), p(20.5, -21.8, 0.9)] },
      { zone: 'A', pts: [p(-30, -22), p(-10, -18), p(3, -16.2), p(13.4, -17.5), p(23.5, -19, 0.9)] },
      { zone: 'A', pts: [p(-24, 0), p(-5, 3), p(1, 0), p(12, -4), p(12, -13), p(18, -19), p(25.6, -21.4, 0.9)] },
      { zone: 'A', pts: [p(-24, -1), p(-10, -3), p(-10, -15), p(2.5, -17), p(16, -22), p(24.6, -21.8, 0.9)] },
      { zone: 'mid', pts: [p(-24, 0), p(-5, 3), p(1, 0), p(12, 0), p(23, 0, 1), p(32, 2)] },
      { zone: 'B', pts: [p(-34, 19), p(-16, 23), p(-6, 19), p(6, 24.8), p(13, 24.8), p(21.5, 22)] },
      { zone: 'B', pts: [p(-34, 19), p(-16, 23), p(-6, 19), p(6, 17.5), p(13, 17.5), p(22, 21.4)] },
      { zone: 'B', pts: [p(-24, 1), p(-5, 3), p(1, 0), p(12, 1), p(14, 12), p(16, 18), p(22.4, 21.4)] },
      { zone: 'B', pts: [p(-24, 1), p(-8, 2), p(-8, 13), p(-5, 18), p(6, 24), p(13, 24.8), p(22, 24)] },
    ],
  };
}

export const PORT_SALIN = buildPortSalin();

const BOX_FACES: readonly number[][] = [
  [0, 1, 3, 2], [5, 4, 6, 7], [4, 0, 2, 6], [1, 5, 7, 3], [2, 3, 7, 6], [4, 5, 1, 0],
];

/** Sommets d'un solide : 8 coins, le plancher (y0) d'abord écrasé pour les rampes. */
export function solidCorners(s: Solid): Vec3[] {
  const out: Vec3[] = [];
  for (let i = 0; i < 8; i++) {
    const hx = i & 1, hy = i & 2, hz = i & 4;
    // Ordre : bit0 = x, bit1 = y, bit2 = z inversé (0 = z1) pour des faces orientées vers l'extérieur
    const x = hx ? s.x1 : s.x0;
    const z = hz ? s.z0 : s.z1;
    let y = hy ? s.y1 : s.y0;
    if (s.kind === 'ramp' && hy) {
      const high = s.dir === '+x' ? x === s.x1 : s.dir === '-x' ? x === s.x0 : s.dir === '+z' ? z === s.z1 : z === s.z0;
      y = high ? s.y1 : s.y0 + 0.001;
    }
    out.push({ x, y, z });
  }
  return out;
}

/** Faces (4 indices, sens anti-horaire vu de l'extérieur) : +z, -z, -x, +x, +y, -y. */
export const solidFaces = BOX_FACES;

export function mapTriangles(map: GameMap): { positions: Float32Array; indices: Uint32Array } {
  const pos: number[] = [], idx: number[] = [];
  for (const s of map.solids) {
    const base = pos.length / 3;
    for (const c of solidCorners(s)) pos.push(c.x, c.y, c.z);
    for (const f of solidFaces) idx.push(base + f[0], base + f[1], base + f[2], base + f[0], base + f[2], base + f[3]);
  }
  return { positions: new Float32Array(pos), indices: new Uint32Array(idx) };
}
