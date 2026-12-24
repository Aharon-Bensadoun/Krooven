import { PORT_SALIN } from '../sim/map';
import type { Vec3 } from '../sim/types';
import type { Footing } from './footing';
import { allSounds, PLACES, placeResponse, VARIANTS, type Clip, type Place, type Sfx } from './synth';

/** Réglage de chaque son dans le mélange (mesuré avec scripts/sons.py : les forces perçues sont alignées à l'ancienne version). */
const TRIM: Partial<Record<Sfx, number>> = {
  land: 0.55, jump: 0.6, hit: 1.4, head: 1.7, impact: 1.8, metal: 1.8, wood: 1.6, toss: 1.3, clink: 1.8, clickA: 1.55, clickB: 1.75, bolt: 1.4,
  empty: 1.7, splash: 1.2, hiss: 1.4, pop: 0.85, kill: 1.45, gull: 1.2,
};
const ROOF = PORT_SALIN.solids.find((s) => s.mat === 'tuile')!;
const unit = (v: number) => Math.max(0, Math.min(1, v));

/** Où est l'oreille ? Le total fait toujours 1, et l'on passe d'un lieu à l'autre en douceur. */
export function placeAt(p: Vec3): Record<Place, number> {
  const inside = Math.min(p.x - ROOF.x0, ROOF.x1 - p.x, p.z - ROOF.z0, ROOF.z1 - p.z), halle = p.y < ROOF.y0 ? unit(0.5 + inside / 3) : 0;
  const quai = (1 - halle) * unit((-13 - p.z) / 3.5);
  return { halle, quai, rue: 1 - halle - quai };
}

/** Point du trajet le plus proche de l'oreille, si la balle la frôle vraiment avant de s'arrêter. */
export function nearMiss(from: Vec3, to: Vec3, ear: Vec3, reach = 2.6): { pos: Vec3; d: number } | null {
  const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z, L2 = dx * dx + dy * dy + dz * dz;
  if (L2 < 1) return null;
  const t = ((ear.x - from.x) * dx + (ear.y - from.y) * dy + (ear.z - from.z) * dz) / L2;
  if (t * Math.sqrt(L2) < 3 || t > 1) return null; // tirée à bout portant, ou arrêtée avant
  const pos = { x: from.x + dx * t, y: from.y + dy * t, z: from.z + dz * t }, d = Math.hypot(pos.x - ear.x, pos.y - ear.y, pos.z - ear.z);
  return d < reach ? { pos, d } : null;
}

/** Bruits épars du port : d'où ils viennent, tous les combien, et leur force. */
interface Murmur { n: Sfx; every: readonly [number, number]; gain: number; ref: number; from: (p: Vec3) => Vec3 | null }
const any = (a: number, b: number) => a + Math.random() * (b - a);
const BOATS = [-33, -20.5, -3, 8.5, 25, 37].map((x) => ({ x, y: -0.9, z: -31.7 }));
const boat = (p: Vec3) => { const b = BOATS[Math.floor(Math.random() * BOATS.length)]; return Math.hypot(b.x - p.x, b.z - p.z) < 32 ? b : null; };
const around = (p: Vec3, r0: number, r1: number, y: number) => { const a = Math.random() * 6.283, r = any(r0, r1); return { x: p.x + Math.cos(a) * r, y, z: p.z + Math.sin(a) * r }; };
const MURMURS: Murmur[] = [
  { n: 'gull', every: [7, 22], gain: 0.42, ref: 9, from: (p) => ({ x: p.x + any(-30, 30), y: 20, z: Math.min(p.z - 12, any(-46, -28)) }) },
  { n: 'lap', every: [1.2, 3.6], gain: 0.5, ref: 4, from: boat },
  { n: 'creak', every: [5, 13], gain: 0.5, ref: 4, from: boat },
  { n: 'halyard', every: [3, 9], gain: 0.3, ref: 9, from: (p) => ({ x: p.x + any(-26, 26), y: 5, z: -46 }) },
  { n: 'sail', every: [8, 20], gain: 0.3, ref: 4, from: (p) => around(p, 6, 13, 3.4) },
  { n: 'coo', every: [14, 34], gain: 0.22, ref: 6, from: (p) => (placeAt(p).quai > 0.5 ? null : around(p, 8, 18, 8)) },
  { n: 'drip', every: [2.5, 8], gain: 0.16, ref: 3, from: (p) => (placeAt(p).quai > 0.5 ? null : around(p, 4, 9, 0.2)) },
];

/** Tous les sons sont calculés au chargement (voir synth.ts) : aucun fichier à télécharger. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode; private wet!: GainNode; private sfx!: GainNode;
  /** Dernier maillon avant le haut-parleur (écoute de contrôle : scripts/play.mjs). */
  out: GainNode | null = null;
  readonly buf: Record<string, AudioBuffer> = {};
  private last: Partial<Record<Sfx, number>> = {};
  private rooms: Partial<Record<Place, GainNode>> = {};
  private vol = 0.7;
  private sea: { gain: GainNode; tone: BiquadFilterNode } | null = null; private wind: { gain: GainNode; tone: BiquadFilterNode } | null = null;
  private wait = MURMURS.map((m) => any(0.3, 1) * m.every[1]);
  private voices = 0;
  /** Sur téléphone : placement des sons plus simple et un seul écho, bien moins coûteux. */
  light = false;
  listener: Vec3 = { x: 0, y: 0, z: 0 };

  private ready: Promise<void> | null = null; private all: Promise<void> | null = null;
  /** Fabrique les sons un par un pendant que le menu est affiché, sans jamais bloquer l'image. La promesse rendue : tout est prêt, ambiance comprise. */
  prepare(): Promise<void> {
    if (this.all) return this.all;
    let playable!: () => void; this.ready = new Promise((ok) => (playable = ok));
    return (this.all = (async () => {
      let since = performance.now();
      for (const { name, k, clip } of allSounds()) {
        if (name === 'sea') playable(); // le reste n'est que de l'ambiance : on peut déjà jouer
        this.buf[name + k] = this.buffer(clip); if (this.ctx && performance.now() - since < 30) continue; // on attend pour jouer : pas de pause inutile
        await new Promise((ok) => setTimeout(ok, this.ctx ? 0 : 12)); since = performance.now();
      }
    })());
  }
  private buffer({ ch, rate }: Clip) { const b = new AudioBuffer({ length: ch[0].length, sampleRate: rate, numberOfChannels: ch.length }); ch.forEach((d, i) => b.copyToChannel(d as Float32Array<ArrayBuffer>, i)); return b; }

  /** À appeler depuis un clic : les navigateurs l'exigent. */
  async start() {
    if (this.ctx) { await this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: 44100 }));
    void this.prepare().then(() => this.murmur()); await this.ready;
    this.master = c.createGain(); this.master.gain.value = this.vol;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.16;
    const roof = (this.out = c.createGain()); roof.gain.value = 0.86; this.master.connect(comp).connect(roof).connect(c.destination); // un peu de marge : jamais de saturation
    this.sfx = c.createGain(); this.sfx.connect(this.master); this.wet = c.createGain(); this.wet.gain.value = 0.34;
    for (const p of this.light ? (['rue'] as const) : (Object.keys(PLACES) as Place[])) {
      const rev = c.createConvolver(), g = c.createGain(); rev.buffer = this.buffer(placeResponse(p)); g.gain.value = p === 'rue' ? 1 : 0;
      this.wet.connect(g).connect(rev).connect(this.master); this.rooms[p] = g;
    }
  }
  /** La mer et le vent, en boucle, sous tout le reste. */
  private murmur() {
    const c = this.ctx!, bed = (n: Sfx) => { const s = c.createBufferSource(), tone = c.createBiquadFilter(), gain = c.createGain(); s.buffer = this.buf[n + '0']; s.loop = true; tone.type = 'lowpass'; tone.frequency.value = 900; gain.gain.value = 0; s.connect(tone).connect(gain).connect(this.master); s.start(); return { gain, tone }; };
    if (!this.master) return void setTimeout(() => this.murmur(), 100);
    this.sea = bed('sea'); this.wind = bed('wind');
  }

  set volume(v: number) { this.vol = v; if (this.master) this.master.gain.setTargetAtTime(v, this.ctx!.currentTime, 0.03); }
  suspend() { void this.ctx?.suspend(); }
  resume() { void this.ctx?.resume(); }

  setListener(p: Vec3, yaw: number, dt: number) {
    const c = this.ctx; if (!c || c.state !== 'running' || !this.master) return;
    this.listener = { x: p.x, y: p.y, z: p.z };
    const l = c.listener, t = c.currentTime + 0.01;
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.01); l.positionY.setTargetAtTime(p.y, t, 0.01); l.positionZ.setTargetAtTime(p.z, t, 0.01);
      l.forwardX.setTargetAtTime(-Math.sin(yaw), t, 0.01); l.forwardY.value = 0; l.forwardZ.setTargetAtTime(-Math.cos(yaw), t, 0.01); l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(-Math.sin(yaw), 0, -Math.cos(yaw), 0, 1, 0); }
    // Près de l'eau on entend chaque vague ; derrière les maisons, il ne reste qu'une rumeur
    const w = placeAt(p), shore = unit((4 - p.z) / 32);
    for (const k in this.rooms) this.rooms[k as Place]!.gain.setTargetAtTime(this.light ? 1 - 0.45 * w.quai : w[k as Place], t, 0.25);
    this.sea?.gain.gain.setTargetAtTime(0.1 + 0.34 * shore * shore, t, 0.5); this.sea?.tone.frequency.setTargetAtTime(500 + 9000 * shore ** 2.5, t, 0.5);
    this.wind?.gain.gain.setTargetAtTime(0.1 + 0.12 * w.quai - 0.05 * w.halle + 0.03 * Math.max(0, p.y - 2), t, 0.8); this.wind?.tone.frequency.setTargetAtTime(w.halle > 0.5 ? 500 : 2400, t, 0.8);
    if (!this.sea) return;
    MURMURS.forEach((m, i) => { if ((this.wait[i] -= dt) > 0) return; this.wait[i] = any(...m.every) * (this.light ? 1.6 : 1); const q = m.from(p); if (q) this.at(m.n, q, m.gain, any(0.9, 1.1), m.n === 'lap' && w.quai < 0.3, m.ref); });
  }

  /** Une variante au hasard, jamais deux fois la même d'affilée. */
  pick(n: Sfx): string {
    const N = VARIANTS[n] as number, was = this.last[n] ?? -1; let k = Math.floor(Math.random() * N); if (N > 1 && k === was) k = (k + 1) % N;
    this.last[n] = k; return n + k;
  }
  trim(n: Sfx) { return TRIM[n] ?? 1; }
  private open(n: Sfx, rate: number): AudioBufferSourceNode | null {
    const c = this.ctx, b = this.master && this.buf[this.pick(n)]; if (!c || c.state !== 'running' || !b) return null;
    const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; this.voices++; s.onended = () => { this.voices--; }; return s;
  }

  /** Son sans position (interface, arme du joueur). */
  ui(n: Sfx, gain = 1, rate = 1, delay = 0, wet = 0) {
    const s = this.open(n, rate); if (!s) return; const c = this.ctx!, g = c.createGain(); g.gain.value = gain * this.trim(n);
    s.connect(g); g.connect(this.sfx);
    if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w).connect(this.wet); }
    s.start(c.currentTime + delay);
  }

  /** Son placé dans l'espace, étouffé par la distance et par les murs. */
  at(n: Sfx, p: Vec3, gain = 1, rate = 1, muffled = false, ref = 4, delay = 0) {
    const d = Math.hypot(p.x - this.listener.x, p.y - this.listener.y, p.z - this.listener.z);
    if (d > 130 || (this.voices > (this.light ? 22 : 60) && (gain * ref) / Math.max(d, ref) < 0.4)) return; // trop de sons à la fois : les plus faibles s'effacent
    const s = this.open(n, rate * any(0.97, 1.03)); if (!s) return;
    const c = this.ctx!, g = c.createGain(), f = c.createBiquadFilter(), pan = c.createPanner(); g.gain.value = gain * this.trim(n) * (muffled ? 0.62 : 1);
    f.type = 'lowpass'; f.frequency.value = (muffled ? 1500 : 19000) / (1 + d * (muffled ? 0.02 : 0.045));
    pan.panningModel = this.light ? 'equalpower' : 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = ref; pan.rolloffFactor = 1.15;
    pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z;
    s.connect(f).connect(g).connect(pan).connect(this.sfx);
    const w = c.createGain(); w.gain.value = Math.min(0.8, 0.15 + d * 0.014); pan.connect(w).connect(this.wet);
    s.start(c.currentTime + delay);
  }

  shot(p: Vec3 | null, muffled = false) {
    if (!p) { this.ui('shot', 0.62, any(0.98, 1.02), 0, 0.42); return; }
    const d = Math.hypot(p.x - this.listener.x, p.z - this.listener.z), away = unit((d - 14) / 26); // de loin, le claquement laisse place au grondement
    this.at('shot', p, 1.25 * (1 - 0.45 * away), 1, muffled, 7);
    if (away > 0) this.at('far', p, 0.95 * away, 1, muffled, 16);
  }
  /** Douille éjectée : elle retombe une demi-seconde plus tard, à droite du tireur. */
  casing(p: Vec3) { if (!this.light || Math.random() < 0.5) this.at('casing', p, 0.2, 1, false, 2, any(0.36, 0.5)); }
  /** Balle qui frôle la tête : plus elle passe près, plus elle claque. */
  whizz(from: Vec3, to: Vec3) { const m = nearMiss(from, to, this.listener); if (m) this.at('whizz', m.pos, 1.1 - 0.28 * m.d, any(0.92, 1.1), false, 1.6); }
  /** Impact, et parfois un ricochet si la balle arrive en rasant une matière dure. */
  impact(to: Vec3, from: Vec3, normal: Vec3, mat: string) {
    const hard = ['rouge', 'sarcelle', 'acier'].includes(mat), n: Sfx = mat === 'bois' ? 'wood' : hard ? 'metal' : 'impact';
    this.at(n, to, 0.5, 1, false, 2.5); if (mat === 'bois') return;
    const L = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1, face = -((to.x - from.x) * normal.x + (to.y - from.y) * normal.y + (to.z - from.z) * normal.z) / L;
    if (Math.random() < 0.65 * unit((0.6 - face) / 0.45)) this.at('ricochet', to, 0.55, any(0.9, 1.12), false, 3.5, 0.01);
  }
  /** Dans l'eau, on entend la pierre sous l'éclaboussure. */
  step(p: Vec3 | null, on: Footing, muffled = false) {
    if (p && Math.hypot(p.x - this.listener.x, p.z - this.listener.z) > 40) return; // trop loin pour être entendu
    const wet = on === 'flaque', go = (n: Footing, g: number) => { if (p) this.at(n, p, 1.3 * g, 1, muffled, 2.6); else this.ui(n, 0.15 * g, any(0.96, 1.04), 0, 0.12); };
    go(wet ? 'pave' : on, wet ? 0.75 : 1); if (wet) go('flaque', 0.55);
    if (!p && Math.random() < 0.45) this.ui('cloth', 0.05, any(0.9, 1.1), 0.05);
  }
  land(p: Vec3 | null, on: Footing, speed: number, muffled = false) {
    if (p) { this.at('land', p, 1, 1, muffled, 3); this.at(on, p, 0.9, 0.9, muffled, 2.6); return; }
    const g = Math.max(0.1, Math.min(0.5, speed * 0.05)); this.ui('land', g); this.ui(on, g * 0.45, 0.9); this.ui('cloth', 0.09, 0.9, 0.03);
  }
  reload(p: Vec3 | null) {
    const go = (n: Sfx, t: number, g: number) => { if (p) this.at(n, p, g, 1, false, 2.5, t); else this.ui(n, g * 0.55, 1, t, 0.08); };
    go('cloth', 0.12, 0.3); go('clickA', 0.5, 0.8); go('cloth', 0.95, 0.35); go('clickB', 1.38, 1); go('bolt', 1.78, 0.9);
  }
  /** Le fumigène s'ouvre : un choc sourd, puis un long souffle. */
  smoke(p: Vec3, muffled: boolean) { this.at('pop', p, 1.6, 1, muffled, 5); this.at('hiss', p, 0.9, 1, muffled, 3); }
  bells(n: number, rate = 1) { for (let i = 0; i < n; i++) this.ui('bell', 0.4, rate, i * 0.42 - (i % 2 ? 0.16 : 0), 0.35); }
}
