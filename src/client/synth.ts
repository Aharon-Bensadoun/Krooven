/**
 * Fabrique tous les sons du jeu par le calcul : aucun fichier à télécharger.
 * Rien ici ne dépend du navigateur, pour pouvoir les écouter et les mesurer à part.
 */
export const RATE = 44100;
const TAU = Math.PI * 2;

/** Un son : une ou deux pistes, et sa cadence (les fonds sourds se contentent de moins). */
export interface Clip { ch: Float32Array[]; rate: number }
type Mode = readonly [hz: number, gain: number, decay: number];

/** Nombre de variantes de chaque son : on n'entend jamais deux fois de suite le même. */
export const VARIANTS = {
  shot: 4, far: 3, casing: 4, whizz: 3, ricochet: 3,
  pave: 6, dalle: 5, bois: 5, tole: 5, flaque: 4, land: 2, jump: 2, cloth: 3,
  clickA: 1, clickB: 1, bolt: 1, empty: 1, raise: 2,
  impact: 4, metal: 3, wood: 3, fall: 2,
  hit: 1, head: 1, kill: 1, hurt: 2,
  bell: 1, horn: 1, toss: 1, clink: 3, pop: 1, hiss: 1, splash: 2,
  sea: 1, wind: 1, lap: 4, halyard: 4, creak: 3, drip: 4, gull: 4, coo: 2, sail: 2,
} as const;
export type Sfx = keyof typeof VARIANTS;

let seed = 1;
/** Bruit blanc, toujours le même d'un lancement à l'autre. */
const white = () => { seed = (Math.imul(seed, 1664525) + 1013904223) | 0; return seed / 2147483648; };
const rnd = (a: number, b: number) => a + (b - a) * (white() * 0.5 + 0.5);

/** Filtre à deux pôles : passe-bas, passe-bande ou passe-haut selon la sortie lue. */
class Filter {
  private a = 0; private b = 0; private hz = -1; private q = -1; private a1 = 0; private a2 = 0; private a3 = 0; private k = 1;
  low = 0; band = 0; high = 0;
  private rate: number;
  constructor(rate = RATE) { this.rate = rate; }
  run(x: number, hz: number, q = 0.7): this {
    if (hz !== this.hz || q !== this.q) { const g = Math.tan((Math.PI * Math.min(hz, this.rate * 0.45)) / this.rate); this.k = 1 / q; this.a1 = 1 / (1 + g * (g + this.k)); this.a2 = g * this.a1; this.a3 = g * this.a2; this.hz = hz; this.q = q; }
    const v = x - this.b, v1 = this.a1 * this.a + this.a2 * v, v2 = this.b + this.a2 * this.a + this.a3 * v;
    this.a = 2 * v1 - this.a; this.b = 2 * v2 - this.b; this.low = v2; this.band = v1 * this.k; this.high = x - this.k * v1 - v2; return this;
  }
}

const make = (sec: number, rate = RATE) => new Float32Array(Math.round(sec * rate));
/** Ajoute f(t) à partir de l'instant « at ». */
function add(d: Float32Array, at: number, sec: number, f: (t: number) => number, rate = RATE) {
  const i0 = Math.max(0, Math.round(at * rate)), n = Math.min(d.length - i0, Math.round(sec * rate));
  for (let i = 0; i < n; i++) d[i0 + i] += f(i / rate);
}
/** Corps qui résonne : une somme de sinus amortis, calculés par récurrence. */
function ring(d: Float32Array, at: number, modes: readonly Mode[], gain = 1, detune = 0) {
  const i0 = Math.round(at * RATE);
  for (const [hz, g, dec] of modes) {
    const f = hz * (1 + white() * detune), r = Math.exp(-dec / RATE), w = (TAU * f) / RATE, c = 2 * r * Math.cos(w), rr = r * r;
    let y1 = 0, y2 = 0, x = Math.sin(w) * g * gain; const n = Math.min(d.length - i0, Math.ceil((7 / dec) * RATE));
    for (let i = 0; i < n; i++) { const y = c * y1 - rr * y2 + x; x = 0; y2 = y1; y1 = y; d[i0 + i] += y * Math.min(1, i / 12); }
  }
}
/** Souffle filtré avec une enveloppe. */
function puff(d: Float32Array, at: number, sec: number, hz: number | ((t: number) => number), q: number, env: (t: number) => number, kind: 'low' | 'band' | 'high' = 'band') {
  const f = new Filter(), F = typeof hz === 'number' ? () => hz : hz; let i = 0, h = F(0);
  add(d, at, sec, (t) => { if (i++ % 16 === 0) h = F(t); return f.run(white(), h, q)[kind] * env(t); });
}
/** Grains : petits chocs semés au hasard, comme du sable sous une semelle ou des éclats qui retombent. */
function grit(d: Float32Array, at: number, sec: number, n: number, lo: number, hi: number, gain: number) {
  for (let i = 0; i < n; i++) { const u = rnd(0, 1); ring(d, at + u * sec, [[rnd(lo, hi), 1, rnd(260, 700)]], gain * (1 - u * 0.7) * rnd(0.3, 1)); }
}
const hump = (t: number, d: number) => (t < 0 || t > d ? 0 : Math.sin((t / d) * Math.PI));
/** Resserre un son bref : la crête baisse, le corps ressort. Un pas doit s'entendre même sur le haut-parleur d'un téléphone. */
const press = (d: Float32Array, k: number) => { let m = 1e-9; for (const v of d) m = Math.max(m, Math.abs(v)); return saturate(d, k / m); };
const saturate = (d: Float32Array, k: number) => { for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * k); return d; };

/** Met la crête au niveau voulu, ôte la composante continue et adoucit la fin. */
function finish(ch: Float32Array[], peak: number, rate = RATE, loop = false): Clip {
  let m = 1e-9;
  for (const d of ch) { let s = 0; for (const v of d) s += v; s /= d.length; for (let i = 0; i < d.length; i++) { d[i] -= s; m = Math.max(m, Math.abs(d[i])); } }
  for (const d of ch) { const n = d.length, tail = loop ? 0 : Math.min(n >> 1, 700); for (let i = 0; i < n; i++) d[i] *= (peak / m) * Math.min(1, loop ? 1 : (n - 1 - i) / tail) * Math.min(1, loop ? 1 : i / 8); }
  return { ch, rate };
}
/** Boucle sans raccord : la fin se fond dans le début. */
function loop(sec: number, fade: number, rate: number, peak: number, voices: number, f: (ch: number) => (t: number) => number): Clip {
  const out: Float32Array[] = [];
  for (let c = 0; c < voices; c++) {
    const g = f(c), n = Math.round(sec * rate), x = Math.round(fade * rate), raw = new Float32Array(n + x), d = new Float32Array(n);
    for (let i = 0; i < n + x; i++) raw[i] = g(i / rate);
    for (let i = 0; i < n; i++) { const k = i / x; d[i] = i < x ? raw[i] * Math.sqrt(k) + raw[n + i] * Math.sqrt(1 - k) : raw[i]; }
    out.push(d);
  }
  return finish(out, peak, rate, true);
}

// --- Armes --------------------------------------------------------------------

function shot(k: number) {
  const d = make(0.75), f = 1 + (k - 1.5) * 0.035; let ph = 0;
  puff(d, 0, 0.09, 2600, 0.6, (t) => Math.exp(-t * 170) * 2.6, 'high');                       // claquement
  puff(d, 0, 0.3, (t) => (950 * Math.exp(-t * 14) + 260) * f, 0.8, (t) => Math.exp(-t * 24) * 4.6);  // souffle
  add(d, 0, 0.3, (t) => { ph += (TAU * (50 + 190 * Math.exp(-t * 42)) * f) / RATE; return Math.sin(ph) * Math.exp(-t * 17) * 1.5; }); // coup dans la poitrine
  puff(d, 0.02, 0.72, (t) => 1500 * Math.exp(-t * 6) + 180, 0.7, (t) => Math.exp(-t * 8.5) * 0.85, 'low');  // queue
  ring(d, 0.038, [[1720, 0.3, 120], [2870, 0.26, 150], [4630, 0.16, 210]], 0.75, 0.02); ring(d, 0.071, [[1310, 0.26, 130], [2380, 0.24, 160], [3920, 0.12, 200]], 0.7, 0.02); // culasse, aller et retour
  return finish([saturate(d, 1.35)], 0.86);
}
/** Coup lointain : sourd, puis ses échos qui roulent de façade en façade. */
function far() {
  const d = make(1.7); let ph = 0;
  add(d, 0, 0.4, (t) => { ph += (TAU * (46 + 60 * Math.exp(-t * 20))) / RATE; return Math.sin(ph) * Math.exp(-t * 12) * 0.8; });
  puff(d, 0, 0.5, (t) => 900 * Math.exp(-t * 9) + 240, 0.7, (t) => Math.min(1, t * 160) * Math.exp(-t * 11) * 2.6, 'low');
  for (let i = 0; i < 9; i++) { const t0 = 0.09 + i * rnd(0.07, 0.13), g = 1.25 * Math.exp(-t0 * 2.7) * rnd(0.5, 1); puff(d, t0, 0.42, rnd(300, 620), 0.6, (t) => Math.min(1, t * 60) * Math.exp(-t * 13) * g, 'low'); }
  return finish([d], 0.7);
}
/** Douille de laiton qui rebondit. */
function casing(k: number) {
  const d = make(0.62), h = [2950, 3240, 2780, 3420][k], gaps = [0, rnd(0.1, 0.15), rnd(0.07, 0.1), rnd(0.045, 0.06), rnd(0.03, 0.04)]; let t = 0;
  gaps.forEach((g, i) => { t += g; ring(d, t, [[h, 0.7, 52], [h * 1.58, 0.5, 66], [h * 2.41, 0.34, 90], [h * 3.3, 0.16, 130]], 0.62 ** i, 0.012); puff(d, t, 0.006, 6000, 0.7, (u) => Math.exp(-u * 900) * 0.7 * 0.6 ** i, 'high'); });
  return finish([d], 0.6);
}
/** Balle qui passe tout près : claquement sec, puis déchirure de l'air. */
function whizz(k: number) {
  const d = make(0.42), v = [1, 0.82, 1.2][k];
  add(d, 0.012, 0.0008, (t) => (1 - t / 0.0004) * 1.6); puff(d, 0.012, 0.05, 3400, 0.6, (t) => Math.exp(-t * 120) * 2.4, 'high');
  puff(d, 0, 0.4, (t) => (5200 * Math.exp(-t * 7.5) + 520) * v, 2.6, (t) => Math.min(1, t * 130) * Math.exp(-t * 11) * 5);
  return finish([press(d, 1.6)], 0.7);
}
function ricochet(k: number) {
  const d = make(0.95), f0 = [2900, 2350, 3500][k], dec = [2.1, 1.7, 2.8][k]; let ph = 0; const n = new Filter();
  puff(d, 0, 0.05, 2600, 0.7, (t) => Math.exp(-t * 130) * 1.6); grit(d, 0.01, 0.12, 5, 2600, 6400, 0.35);
  add(d, 0.012, 0.92, (t) => { const f = f0 * Math.exp(-t * dec) * (1 + 0.035 * Math.sin(TAU * (31 - t * 14) * t)); ph += (TAU * f) / RATE; const e = Math.min(1, t * 60) * Math.exp(-t * 5.2); return (Math.sin(ph) * 0.34 + Math.sin(ph * 2.01) * 0.12 + n.run(white(), f, 9).band * 0.9) * e; });
  return finish([d], 0.55);
}
const latch = (d: Float32Array, at: number, hz: number, g: number, dec = 85) => { ring(d, at, [[hz, 0.5, dec], [hz * 1.83, 0.36, dec * 1.3], [hz * 2.94, 0.24, dec * 1.7], [hz * 4.6, 0.12, dec * 2.4]], g, 0.01); puff(d, at, 0.02, 4200, 0.7, (t) => Math.exp(-t * 320) * g * 0.8, 'high'); };
const slide = (d: Float32Array, at: number, sec: number, hz: number, g: number) => puff(d, at, sec, (t) => hz * (1 + 0.4 * t / sec), 1.6, (t) => hump(t, sec) * g * (0.75 + 0.25 * Math.sin(t * 420)));
const clickA = () => { const d = make(0.42); slide(d, 0, 0.09, 2300, 0.5); latch(d, 0.085, 880, 0.9); slide(d, 0.11, 0.16, 1500, 0.4); return finish([d], 0.62); };
const clickB = () => { const d = make(0.38); slide(d, 0, 0.07, 1700, 0.45); latch(d, 0.065, 640, 1.1, 62); latch(d, 0.098, 1180, 0.7); return finish([d], 0.72); };
const bolt = () => { const d = make(0.48); latch(d, 0, 1020, 0.6); slide(d, 0.01, 0.15, 2600, 0.75); latch(d, 0.17, 760, 1.15, 58); latch(d, 0.187, 1530, 0.6); return finish([d], 0.72); };
const empty = () => { const d = make(0.12); latch(d, 0, 1650, 1, 150); return finish([d], 0.5); };
const raise = (k: number) => { const d = make(0.24); puff(d, 0, 0.16, 1300 + k * 500, 0.7, (t) => hump(t, 0.16) * 0.8); latch(d, 0.1 + k * 0.02, 1900, 0.22, 170); return finish([d], 0.35); };

// --- Pas ----------------------------------------------------------------------

/** Un pas : le talon, le poids du corps, puis la semelle qui quitte le sol. */
function step(body: readonly Mode[], o: { heel: number; bright: number; scuff: number; grains: number; weight: number; peak: number }): Clip {
  const d = make(0.34), toe = rnd(0.055, 0.078), v = rnd(0.94, 1.07), drag = o.scuff * rnd(0.5, 1);
  add(d, 0, 0.07, (t) => Math.sin(TAU * (88 - t * 420) * t) * Math.exp(-t * 52) * o.weight);
  puff(d, 0, 0.02, o.bright * v, 0.8, (t) => Math.exp(-t * 340) * o.heel); ring(d, 0.001, body.map(([f, g, dec]) => [f * v, g, dec] as const), 1, 0.03);
  puff(d, toe, 0.075, (t) => o.bright * 0.62 * v * (1 + t * 5), 0.9, (t) => hump(t, 0.07) * drag); ring(d, toe, body.map(([f, g, dec]) => [f * v * 1.18, g, dec * 1.3] as const), 0.32, 0.03);
  grit(d, toe * 0.7, 0.085, o.grains, 2800, 7200, 0.26); return finish([press(d, 2.4)], o.peak);
}
const pave = () => step([[182, 0.24, 72], [430, 0.34, 86], [1080, 0.34, 120], [2240, 0.2, 190]], { heel: 3.4, bright: 2700, scuff: 1.5, grains: 9, weight: 0.3, peak: 0.42 });
const dalle = () => step([[238, 0.22, 88], [690, 0.4, 105], [1640, 0.26, 170], [3280, 0.16, 240]], { heel: 3.6, bright: 3900, scuff: 0.95, grains: 4, weight: 0.22, peak: 0.76 });
const boisPas = () => step([[112, 0.36, 30], [196, 0.6, 31], [328, 0.6, 38], [548, 0.46, 50], [940, 0.3, 70], [1610, 0.14, 100]], { heel: 1.9, bright: 1500, scuff: 0.7, grains: 1, weight: 0.25, peak: 0.72 });
const tolePas = () => step([[128, 0.34, 18], [297, 0.5, 15], [571, 0.36, 15], [1013, 0.27, 18], [1690, 0.2, 22], [2870, 0.12, 30]], { heel: 2, bright: 2700, scuff: 0.6, grains: 1, weight: 0.25, peak: 0.42 });
function flaque() {
  const d = make(0.42); puff(d, 0, 0.2, (t) => 700 + 5200 * Math.min(1, t * 9), 0.8, (t) => Math.min(1, t * 90) * Math.exp(-t * 21) * 1.7);
  for (let i = 0; i < 7; i++) { const f = rnd(560, 1700), t0 = rnd(0.02, 0.24); let ph = 0; add(d, t0, 0.06, (t) => { ph += (TAU * f * (1 + t * 9)) / RATE; return Math.sin(ph) * hump(t, 0.05) * 0.32; }); }
  return finish([d], 0.38);
}
const land = (k: number) => { const d = make(0.42); add(d, 0, 0.3, (t) => Math.sin(TAU * (74 + k * 7 - t * 70) * t) * Math.exp(-t * 19) * 0.7); puff(d, 0, 0.12, 1500, 0.7, (t) => Math.exp(-t * 32) * 3.2, 'low'); puff(d, 0.03, 0.13, 2300, 0.8, (t) => hump(t, 0.12) * 1.1); grit(d, 0.03, 0.16, 8, 2600, 6800, 0.2); ring(d, 0.035, [[1450, 0.12, 60], [2700, 0.08, 80]], 0.8, 0.05); return finish([press(d, 1.8)], 0.66); };
const jump = (k: number) => { const d = make(0.24); puff(d, 0, 0.2, (t) => 1500 + k * 300 + t * 2600, 0.7, (t) => hump(t, 0.2) * 0.9); add(d, 0, 0.05, (t) => Math.sin(TAU * 105 * t) * Math.exp(-t * 60) * 0.6); return finish([d], 0.45); };
/** Tissu et sangles : ce que l'on entend de son propre équipement. */
const cloth = (k: number) => { const d = make(0.26); puff(d, 0, 0.2, (t) => 1100 + k * 350 + 1900 * hump(t, 0.2), 0.7, (t) => hump(t, 0.2) ** 1.5 * (0.7 + 0.3 * Math.sin(t * 190 + k)) * 0.9); ring(d, rnd(0.05, 0.12), [[3100 + k * 240, 0.07, 130], [5200, 0.04, 170]], 1, 0.03); return finish([d], 0.3); };

// --- Impacts ------------------------------------------------------------------

const impact = () => { const d = make(0.5); puff(d, 0, 0.12, (t) => 3400 * Math.exp(-t * 26) + 500, 0.7, (t) => Math.exp(-t * 48) * 3); add(d, 0, 0.06, (t) => Math.sin(TAU * 150 * t) * Math.exp(-t * 55) * 0.8); ring(d, 0, [[640, 0.3, 95], [1730, 0.25, 140]], 1, 0.08); grit(d, 0.03, 0.38, 16, 1900, 6200, 0.24); puff(d, 0.04, 0.4, 1700, 0.6, (t) => hump(t, 0.4) * Math.exp(-t * 9) * 0.3); return finish([d], 0.72); };
const metal = (k: number) => { const d = make(1.1), v = [1, 0.88, 1.13][k]; puff(d, 0, 0.03, 4800, 0.7, (t) => Math.exp(-t * 240) * 1.7, 'high'); ring(d, 0, [[206, 0.42, 9], [388, 0.44, 8], [761, 0.4, 9], [1247, 0.33, 11], [2061, 0.26, 14], [3310, 0.2, 19], [5140, 0.12, 27]].map(([f, g, x]) => [f * v, g, x] as const), 1, 0.02); return finish([d], 0.7); };
const wood = () => { const d = make(0.36); puff(d, 0, 0.05, 2300, 0.8, (t) => Math.exp(-t * 95) * 1.8); ring(d, 0, [[215, 0.6, 42], [392, 0.48, 50], [764, 0.3, 66], [1320, 0.18, 90]], 1, 0.07); grit(d, 0.02, 0.2, 7, 900, 2600, 0.24); return finish([d], 0.7); };
/** Un corps et son équipement touchent le sol, en deux temps. */
const fall = () => { const d = make(0.8), t2 = rnd(0.13, 0.19); for (const [t0, g] of [[0, 1], [t2, 0.7]]) { add(d, t0, 0.25, (t) => Math.sin(TAU * (66 - t * 60) * t) * Math.exp(-t * 20) * g); puff(d, t0, 0.2, 1100, 0.7, (t) => Math.exp(-t * 24) * 4 * g, 'low'); } latch(d, t2 + 0.05, 1180, 0.34, 50); latch(d, t2 + 0.13, 1740, 0.2, 60); puff(d, 0.1, 0.4, 1700, 0.7, (t) => hump(t, 0.4) * 0.4); return finish([press(d, 1.8)], 0.66); };
const hit = () => { const d = make(0.11); ring(d, 0, [[1250, 0.45, 70], [2480, 0.2, 100]]); puff(d, 0, 0.05, 3600, 0.8, (t) => Math.exp(-t * 110) * 1.1); return finish([d], 0.6); };
const head = () => { const d = make(0.62); ring(d, 0, [[2093, 0.5, 12], [3136, 0.3, 14], [5274, 0.15, 18], [6890, 0.07, 26]]); puff(d, 0, 0.02, 5200, 0.8, (t) => Math.exp(-t * 300) * 0.9, 'high'); return finish([d], 0.7); };
const kill = () => { const d = make(0.6); ring(d, 0, [[523, 0.5, 11], [1046, 0.12, 15]]); ring(d, 0.07, [[784, 0.5, 9], [1568, 0.12, 13]]); return finish([d], 0.42); };
const hurt = (k: number) => { const d = make(0.34); add(d, 0, 0.3, (t) => Math.sin(TAU * (138 - k * 14 - t * 170) * t) * Math.exp(-t * 16)); puff(d, 0, 0.24, 900, 0.7, (t) => Math.exp(-t * 21) * 2, 'low'); puff(d, 0.01, 0.12, 2200, 1, (t) => hump(t, 0.12) * 0.5); return finish([d], 0.75); };

// --- Port ---------------------------------------------------------------------

const bell = () => { const d = make(3.6); ring(d, 0, [[622, 0.5, 1.4], [625, 0.2, 1.5], [1244, 0.34, 2], [1499, 0.26, 2.8], [1872, 0.2, 3.5], [2588, 0.14, 4.9], [3377, 0.1, 7], [5030, 0.05, 11]]); puff(d, 0, 0.01, 3800, 1, (t) => Math.exp(-t * 600) * 0.5); return finish([d], 0.8); };
const horn = () => { const d = make(2.6), n = new Filter(), o = new Filter(), pha = [0, 0, 0]; add(d, 0, 2.6, (t) => { const e = Math.min(1, t * 4) * Math.min(1, (2.6 - t) * 1.8), v = 1 + 0.004 * Math.sin(TAU * 4.6 * t); let s = 0; [97.6, 98.5, 146.8].forEach((f, i) => { pha[i] = (pha[i] + (f * v) / RATE) % 1; s += (pha[i] * 2 - 1) * (i === 2 ? 0.5 : 1); }); return o.run(s * 0.5 + n.run(white(), 420, 0.7).low * 0.5, 820 * e + 160, 0.9).low * e; }); return finish([d], 0.62); };
const toss = () => { const d = make(0.36); puff(d, 0, 0.32, (t) => 700 + 2700 * hump(t, 0.32), 1.1, (t) => hump(t, 0.32) ** 2 * 1.4); latch(d, 0.02, 2300, 0.16, 120); return finish([d], 0.55); };
const clink = () => { const d = make(0.44); ring(d, 0, [[1180, 0.4, 24], [2170, 0.28, 28], [3480, 0.18, 36], [5120, 0.08, 52]], 1, 0.05); puff(d, 0, 0.02, 4200, 0.8, (t) => Math.exp(-t * 260) * 0.9, 'high'); return finish([d], 0.6); };
const pop = () => { const d = make(0.8); let ph = 0; add(d, 0, 0.6, (t) => { ph += (TAU * (44 + 62 * Math.exp(-t * 14))) / RATE; return Math.sin(ph) * Math.exp(-t * 12) * 1.2; }); puff(d, 0, 0.7, (t) => 1700 * Math.exp(-t * 8) + 240, 0.7, (t) => Math.exp(-t * 8) * 3, 'low'); puff(d, 0, 0.04, 5200, 0.7, (t) => Math.exp(-t * 90), 'high'); return finish([saturate(d, 1.2)], 0.8); };
const hiss = () => { const d = make(4.6), lo = new Filter(); puff(d, 0, 4.6, (t) => 5200 - t * 520, 0.6, (t) => Math.min(1, t * 9) * Math.exp(-t * 0.8) * (0.86 + 0.14 * Math.sin(TAU * 7 * t))); add(d, 0, 4.6, (t) => lo.run(white(), 420, 0.7).low * Math.min(1, t * 5) * Math.exp(-t * 0.9) * 0.7); return finish([d], 0.5); };
const splash = () => { const d = make(0.95); puff(d, 0, 0.8, (t) => 3000 * Math.exp(-t * 5) + 380, 0.7, (t) => Math.min(1, t * 70) * Math.exp(-t * 6.5) * 2.2, 'low'); for (let i = 0; i < 12; i++) { const f = rnd(340, 1250); let ph = 0; add(d, rnd(0.04, 0.7), 0.08, (t) => { ph += (TAU * f * (1 + t * 7)) / RATE; return Math.sin(ph) * hump(t, 0.07) * 0.24; }); } return finish([d], 0.72); };

/** Ressac contre le quai : trois houles qui ne tombent jamais ensemble, différentes à gauche et à droite. */
const sea = () => loop(17, 3, 22050, 0.6, 2, (c) => {
  const a = new Filter(22050), b = new Filter(22050), h = new Filter(22050); let s = 0, f = 0, i = 0;
  return (t) => { if (i++ % 64 === 0) { const w = (p: number, o: number) => Math.max(0, Math.sin((TAU * t) / p + o + c * 0.7)); s = 0.24 + 0.75 * w(6.1, 0) ** 2 + 0.6 * w(8.7, 2) ** 3; f = 0.1 + 0.9 * w(6.1, -0.55) ** 4 + 0.7 * w(8.7, 1.4) ** 5; } const n = white(); return a.run(n, 330, 0.7).low * s * 1.7 + b.run(n, 1300 + f * 700, 0.6).band * f * 0.6 + h.run(n, 4600, 0.7).band * f * f * 0.22; };
});
const wind = () => loop(13, 3, 22050, 0.5, 2, (c) => {
  const a = new Filter(22050), b = new Filter(22050); let g = 0, hz = 400, i = 0;
  return (t) => { if (i++ % 64 === 0) { const u = Math.sin((TAU * t) / 7.3 + c) * 0.5 + Math.sin((TAU * t) / 3.1 + c * 2.1) * 0.3 + Math.sin((TAU * t) / 1.7) * 0.2; g = 0.45 + 0.4 * u; hz = 420 + 190 * u; } const n = white(); return a.run(n, hz, 1.7).band * g + b.run(n, 150, 0.7).low * g * 0.9; };
});
/** Bulles sous une coque. */
const lap = () => { const d = make(0.9), n = 3 + Math.floor(rnd(0, 4)); let t0 = 0.02; for (let i = 0; i < n; i++) { const f = rnd(210, 620), l = rnd(0.05, 0.12); let ph = 0; add(d, t0, l, (t) => { ph += (TAU * f * (1 + (t / l) * 0.7)) / RATE; return Math.sin(ph) * hump(t, l) * 0.75; }); t0 += rnd(0.05, 0.17); } puff(d, 0, 0.7, 900, 0.7, (t) => hump(t, 0.7) * 0.3); return finish([d], 0.5); };
/** Drisse qui tape contre un mât. */
const halyard = (k: number) => { const d = make(1), f = [1180, 1320, 1050, 1460][k]; let t = 0; const n = 1 + (k % 3); for (let i = 0; i <= n; i++) { ring(d, t, [[f, 0.5, 8], [f * 2.32, 0.42, 11], [f * 3.71, 0.22, 16], [f * 5.4, 0.1, 24]], i ? rnd(0.3, 0.8) : 1, 0.004); t += rnd(0.09, 0.26); } return finish([d], 0.5); };
/** Bois qui travaille : une corde frotte, accroche et relâche. */
const creak = (k: number) => { const d = make(1.1), A = new Filter(), B = new Filter(), C = new Filter(), L = [0.8, 0.95, 0.6][k]; let ph = 0; add(d, 0.02, L, (t) => { const u = t / L; ph += (24 + 46 * Math.sin(u * Math.PI) + k * 9 + white() * 6) / RATE; let x = 0; if (ph >= 1) { ph -= 1; x = 9; } return (A.run(x, 390 + k * 60, 7).band + B.run(x, 880 + 120 * u, 8).band * 0.7 + C.run(x, 1720, 9).band * 0.35) * hump(t, L); }); return finish([d], 0.45); };
const drip = (k: number) => { const d = make(0.4), f = [980, 1240, 820, 1530][k]; let ph = 0; add(d, 0, 0.16, (t) => { ph += (TAU * f * (1 + 5 * t)) / RATE; return Math.sin(ph) * Math.min(1, t * 700) * Math.exp(-t * 34); }); puff(d, 0, 0.03, 5200, 0.8, (t) => Math.exp(-t * 170) * 0.4); if (k % 2) grit(d, 0.05, 0.1, 3, 2400, 4600, 0.16); return finish([d], 0.45); };
/** Cris de mouette : un appel long qui retombe, ou de petits rires pressés. */
function gull(k: number) {
  const calls = [[[0, 0.62, 1], [0.7, 0.4, 0.95], [1.15, 0.34, 0.92]], [[0, 0.24, 1.08], [0.27, 0.22, 1.12], [0.52, 0.2, 1.1], [0.75, 0.2, 1.05], [0.98, 0.24, 0.98]], [[0, 0.85, 0.94]], [[0, 0.36, 1.05], [0.5, 0.7, 1]]][k], d = make(1.8), A = new Filter(), B = new Filter();
  for (const [t0, l, p] of calls) { let ph = 0; add(d, t0, l, (t) => { const u = t / l, f = p * (820 + 620 * Math.sin(Math.min(1, u * 2.2) * Math.PI * 0.5) * (1 - 0.55 * u) + 14 * Math.sin(TAU * 27 * t)); ph += (TAU * f) / RATE; let s = 0; for (let h = 1; h < 7; h++) s += Math.sin(ph * h) / h ** 0.8; s += white() * 0.25; return (A.run(s, 1900, 1.6).band + B.run(s, 3300, 2.2).band * 0.7) * Math.min(1, t * 26) * Math.min(1, (l - t) * 14); }); }
  return finish([d], 0.55);
}
const coo = (k: number) => { const d = make(1.4); let ph = 0; for (const [t0, l, f, am] of [[0, 0.28, 330, 0], [0.32, 0.62, 372, 26], [1, 0.24, 318, 0]]) add(d, t0, l, (t) => { ph += (TAU * f * (1 + k * 0.08) * (1 + 0.1 * hump(t, l))) / RATE; return (Math.sin(ph) + Math.sin(ph * 2) * 0.16) * hump(t, l) ** 0.6 * (am ? 0.62 + 0.38 * Math.sin(TAU * am * t) : 1); }); return finish([d], 0.4); };
/** Linge et auvents qui claquent mollement au vent. */
const sail = (k: number) => { const d = make(0.9); for (let i = 0; i < 4 + k; i++) puff(d, rnd(0, 0.6), 0.16, rnd(420, 900), 0.8, (t) => Math.min(1, t * 80) * Math.exp(-t * 24) * 1.2); return finish([d], 0.42); };

const MAKERS: Record<Sfx, (k: number) => Clip> = {
  shot, far, casing, whizz, ricochet, pave, dalle, bois: boisPas, tole: tolePas, flaque, land, jump, cloth, clickA, clickB, bolt, empty, raise,
  impact, metal, wood, fall, hit, head, kill, hurt, bell, horn, toss, clink, pop, hiss, splash, sea, wind, lap, halyard, creak, drip, gull, coo, sail,
};
/** Un son à la fois, pour rendre la main au navigateur entre deux. */
export function* allSounds(): Generator<{ name: Sfx; k: number; clip: Clip }> {
  seed = 20261224;
  for (const name of Object.keys(VARIANTS) as Sfx[]) for (let k = 0; k < VARIANTS[name]; k++) yield { name, k, clip: MAKERS[name](k) };
}

/** Réponse d'un lieu : ruelle étroite, quai ouvert sur la mer, halle couverte. */
export const PLACES = {
  rue: { sec: 1.3, decay: 5.2, bright: 0.5, taps: [[0.023, 0.6], [0.041, 0.5], [0.066, 0.42], [0.098, 0.34], [0.15, 0.24], [0.22, 0.15]] },
  quai: { sec: 1.9, decay: 3.6, bright: 0.22, taps: [[0.12, 0.42], [0.21, 0.3], [0.34, 0.26], [0.52, 0.18], [0.78, 0.1]] },
  halle: { sec: 1.5, decay: 4, bright: 0.38, taps: [[0.011, 0.6], [0.019, 0.55], [0.027, 0.5], [0.038, 0.42], [0.052, 0.36], [0.071, 0.28]] },
} as const;
export type Place = keyof typeof PLACES;
export function placeResponse(p: Place): Clip {
  const { sec, decay, bright, taps } = PLACES[p], ch: Float32Array[] = []; seed = p.length * 7919;
  for (let c = 0; c < 2; c++) {
    const d = make(sec), n = d.length; let y = 0;
    for (let i = 0; i < n; i++) { const t = i / RATE; y += (white() - y) * (bright * Math.exp(-t * 2.6) + 0.04); d[i] = y * Math.exp(-t * decay) * Math.min(1, t * (p === 'quai' ? 9 : 70)) * (p === 'quai' ? 0.6 : 1); }
    for (const [t, g] of taps) { const at = Math.floor((t * (1 + c * 0.07)) * RATE), f = new Filter(); for (let i = 0; i < 260 && at + i < n; i++) d[at + i] += f.run(white(), 2600, 0.6).low * g * Math.exp(-i / 60) * 1.6; }
    ch.push(d);
  }
  return { ch, rate: RATE };
}
