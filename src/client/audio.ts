import type { Vec3 } from '../sim/types';

type Name = 'shot0' | 'toss' | 'clink' | 'pop' | 'hiss' | 'splash' | 'shot1' | 'shot2' | 'far' | 'step0' | 'step1' | 'step2' | 'step3' | 'land' | 'jump' | 'clickA' | 'clickB' | 'bolt' | 'empty' | 'impact' | 'metal' | 'wood' | 'hit' | 'head' | 'kill' | 'hurt' | 'bell' | 'horn' | 'sea' | 'gull' | 'tick';

const RATE = 44100;

/** Tous les sons sont calculés au chargement : aucun fichier à télécharger. */
export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode; private wet!: GainNode; private sfx!: GainNode;
  private buf = {} as Record<Name, AudioBuffer>;
  private reverb!: AudioBuffer;
  private vol = 0.7;
  private ambient: GainNode | null = null;
  private nextGull = 6;
  /** Sur téléphone : placement des sons plus simple, bien moins coûteux. */
  light = false;
  private listener: Vec3 = { x: 0, y: 0, z: 0 };

  /** Fabrique les sons un par un pendant que le menu est affiché, sans jamais bloquer l'image. */
  private ready: Promise<void> | null = null;
  prepare() {
    return (this.ready ??= (async () => {
      for (const _ of this.synth()) if (!this.ctx) await new Promise((ok) => setTimeout(ok, 12));
    })());
  }

  /** À appeler depuis un clic : les navigateurs l'exigent. */
  async start() {
    if (this.ctx) { await this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext({ latencyHint: 'interactive', sampleRate: RATE }));
    await this.prepare();
    this.master = c.createGain(); this.master.gain.value = this.vol;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.16;
    this.master.connect(comp).connect(c.destination);
    this.sfx = c.createGain(); this.sfx.connect(this.master);
    const rev = c.createConvolver(); rev.buffer = this.reverb; this.wet = c.createGain(); this.wet.gain.value = 0.32; this.wet.connect(rev).connect(this.master);
    const sea = c.createBufferSource(); sea.buffer = this.buf.sea; sea.loop = true;
    this.ambient = c.createGain(); this.ambient.gain.value = 0.2; sea.connect(this.ambient).connect(this.master); sea.start();
  }

  set volume(v: number) { this.vol = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03); }
  suspend() { void this.ctx?.suspend(); }
  resume() { void this.ctx?.resume(); }

  setListener(p: Vec3, yaw: number, dt: number) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    this.listener = { ...p };
    const l = c.listener, t = c.currentTime + 0.01;
    if (l.positionX) {
      l.positionX.setTargetAtTime(p.x, t, 0.01); l.positionY.setTargetAtTime(p.y, t, 0.01); l.positionZ.setTargetAtTime(p.z, t, 0.01);
      l.forwardX.setTargetAtTime(-Math.sin(yaw), t, 0.01); l.forwardY.value = 0; l.forwardZ.setTargetAtTime(-Math.cos(yaw), t, 0.01); l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0;
    } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(-Math.sin(yaw), 0, -Math.cos(yaw), 0, 1, 0); }
    this.ambient!.gain.setTargetAtTime(0.1 + 0.26 * Math.max(0, Math.min(1, (6 - p.z) / 34)), t, 0.4);
    this.nextGull -= dt;
    if (this.nextGull < 0) { this.nextGull = 7 + Math.random() * 16; this.at('gull', { x: p.x + (Math.random() - 0.5) * 60, y: 22, z: p.z - 25 - Math.random() * 20 }, 0.5, 0.85 + Math.random() * 0.3); }
  }

  /** Son sans position (interface, arme du joueur). */
  ui(n: Name, gain = 1, rate = 1, delay = 0, wet = 0) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = this.buf[n]; s.playbackRate.value = rate; g.gain.value = gain;
    s.connect(g); g.connect(this.sfx);
    if (wet) { const w = c.createGain(); w.gain.value = wet; g.connect(w).connect(this.wet); }
    s.start(c.currentTime + delay);
  }

  /** Son placé dans l'espace, étouffé par la distance et par les murs. */
  at(n: Name, p: Vec3, gain = 1, rate = 1, muffled = false, ref = 4) {
    const c = this.ctx; if (!c || c.state !== 'running') return;
    const d = Math.hypot(p.x - this.listener.x, p.y - this.listener.y, p.z - this.listener.z);
    if (d > 130) return;
    const s = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter(), pan = c.createPanner();
    s.buffer = this.buf[n]; s.playbackRate.value = rate * (0.97 + Math.random() * 0.06); g.gain.value = gain * (muffled ? 0.62 : 1);
    f.type = 'lowpass'; f.frequency.value = (muffled ? 1500 : 19000) / (1 + d * (muffled ? 0.02 : 0.045));
    pan.panningModel = this.light ? 'equalpower' : 'HRTF'; pan.distanceModel = 'inverse'; pan.refDistance = ref; pan.rolloffFactor = 1.15;
    pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z;
    s.connect(f).connect(g).connect(pan).connect(this.sfx);
    const w = c.createGain(); w.gain.value = Math.min(0.8, 0.15 + d * 0.014); pan.connect(w).connect(this.wet);
    s.start();
  }

  shot(p: Vec3 | null, muffled = false) {
    const n = ('shot' + Math.floor(Math.random() * 3)) as Name;
    if (!p) { this.ui(n, 0.62, 0.98 + Math.random() * 0.04, 0, 0.3); return; }
    const d = Math.hypot(p.x - this.listener.x, p.z - this.listener.z);
    this.at(n, p, 1.25, 1, muffled, 7);
    if (d > 22) this.at('far', p, 0.8, 1, muffled, 16);
  }
  step(p: Vec3 | null, muffled = false) { const n = ('step' + Math.floor(Math.random() * 4)) as Name; if (p) this.at(n, p, 1.5, 1, muffled, 2.6); else this.ui(n, 0.16, 0.95 + Math.random() * 0.1); }
  reload(p: Vec3 | null) {
    const go = (n: Name, t: number, g: number) => { if (p) setTimeout(() => this.at(n, p, g, 1, false, 2.5), t * 1000); else this.ui(n, g * 0.55, 1, t); };
    go('clickA', 0.5, 0.8); go('clickB', 1.38, 1); go('bolt', 1.78, 0.9);
  }
  /** Le fumigène s'ouvre : un choc sourd, puis un long souffle. */
  smoke(p: Vec3, muffled: boolean) { this.at('pop', p, 1.6, 1, muffled, 5); this.at('hiss', p, 0.9, 1, muffled, 3); }
  bells(n: number, rate = 1) { for (let i = 0; i < n; i++) this.ui('bell', 0.4, rate, i * 0.42 - (i % 2 ? 0.16 : 0), 0.35); }

  // --- Synthèse -------------------------------------------------------------

  private make(sec: number, f: (t: number, i: number) => number): AudioBuffer {
    const n = Math.floor(sec * RATE), b = new AudioBuffer({ length: n, sampleRate: RATE, numberOfChannels: 1 }), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = f(i / RATE, i);
    const tail = Math.min(n, 400); for (let i = 0; i < tail; i++) d[n - 1 - i] *= i / tail;
    return b;
  }
  /** Bruit filtré passe-bas (fréquence variable). */
  private noise() { let y = 0, z = 0; const dt = 1 / RATE; return (hz: number) => { const k = 1 - Math.exp(-2 * Math.PI * hz * dt); y += (Math.random() * 2 - 1 - y) * k; z += (y - z) * k; return z; }; }

  private impulse() {
    const n = Math.floor(RATE * 1.7), b = new AudioBuffer({ length: n, sampleRate: RATE, numberOfChannels: 2 });
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch); let y = 0;
      for (let i = 0; i < n; i++) { const t = i / RATE; y += (Math.random() * 2 - 1 - y) * (0.5 * Math.exp(-t * 2.4) + 0.05); d[i] = y * Math.exp(-t * 4.2); }
      // Rebonds nets sur les façades
      for (const [t, g] of [[0.031, 0.5], [0.067, 0.38], [0.118, 0.3], [0.19, 0.2], [0.31, 0.13]]) { const p = Math.floor((t + ch * 0.006) * RATE); for (let i = 0; i < 90; i++) d[p + i] += (Math.random() * 2 - 1) * g * Math.exp(-i / 24); }
    }
    return b;
  }

  private *synth(): Generator<void> {
    this.reverb = this.impulse(); yield;
    const B = this.buf, T = Math.PI * 2;
    for (let k = 0; k < 3; k++) {
      const n1 = this.noise(), n2 = this.noise(), n3 = this.noise(), f = 1 + (k - 1) * 0.04; let ph = 0;
      B[('shot' + k) as Name] = this.make(0.55, (t) => {
        ph += (T * (52 + 165 * Math.exp(-t * 38)) * f) / RATE;
        const crack = (Math.random() * 2 - 1) * Math.exp(-t * 260) * 1.1, body = n1(3400 * Math.exp(-t * 16) + 350) * Math.exp(-t * 21) * 3.4;
        const boom = Math.sin(ph) * Math.exp(-t * 19) * 0.95, tail = n2(900) * Math.exp(-t * 8) * 0.75, mech = t > 0.045 ? n3(6500) * Math.exp(-(t - 0.045) * 130) * 0.7 : 0;
        return Math.tanh((crack + body + boom + tail + mech) * 1.5) * 0.8;
      });
      yield;
    }
    { const a = this.noise(), b = this.noise(); B.far = this.make(1.1, (t) => Math.tanh((a(420) * Math.exp(-t * 5) * 5 + b(1300) * Math.exp(-t * 14) * 2) * Math.min(1, t * 90)) * 0.55); } yield;
    for (let k = 0; k < 4; k++) {
      const a = this.noise(), b = this.noise(), h = 85 + k * 9;
      B[('step' + k) as Name] = this.make(0.2, (t) => (Math.sin(T * h * t) * Math.exp(-t * 48) * 0.5 + a(1500 + k * 260) * Math.exp(-t * 42) * 1.5 + (t > 0.045 ? b(3200) * Math.exp(-(t - 0.045) * 70) * 0.7 : 0)) * Math.min(1, t * 700));
      yield;
    }
    { const a = this.noise(); B.land = this.make(0.32, (t) => Math.sin(T * (72 - t * 60) * t) * Math.exp(-t * 20) * 0.8 + a(1100) * Math.exp(-t * 24) * 1.7); } yield;
    { const a = this.noise(); B.jump = this.make(0.16, (t) => a(1700) * Math.sin(Math.min(1, t / 0.16) * Math.PI) * 0.7); } yield;
    const click = (f: number, d: number, g: number) => { const a = this.noise(); return (t: number) => (t < 0 ? 0 : (Math.sin(T * f * t) * 0.35 + Math.sin(T * f * 2.71 * t) * 0.2 + a(7000) * 1.1) * Math.exp(-t * d) * g); };
    { const a = click(940, 95, 0.9), b = click(620, 60, 0.7); B.clickA = this.make(0.3, (t) => a(t) + b(t - 0.07)); } yield;
    { const a = click(760, 70, 1), b = click(1350, 110, 0.9); B.clickB = this.make(0.3, (t) => a(t) + b(t - 0.035)); } yield;
    { const a = click(1150, 80, 0.8), b = click(820, 55, 1), n = this.noise(); B.bolt = this.make(0.42, (t) => a(t) + b(t - 0.17) + (t < 0.17 ? n(3000) * 0.3 : 0)); } yield;
    { const a = click(1700, 170, 0.8); B.empty = this.make(0.1, a); } yield;
    { const a = this.noise(); B.impact = this.make(0.25, (t) => a(2600 * Math.exp(-t * 20) + 500) * Math.exp(-t * 34) * 2.6); } yield;
    { const a = this.noise(); B.metal = this.make(0.5, (t) => (Math.sin(T * 1870 * t) * 0.3 + Math.sin(T * 2930 * t) * 0.2 + Math.sin(T * 4410 * t) * 0.12) * Math.exp(-t * 15) + a(6000) * Math.exp(-t * 80) * 1.2); } yield;
    { const a = this.noise(); B.wood = this.make(0.22, (t) => Math.sin(T * 310 * t) * Math.exp(-t * 42) * 0.7 + a(1900) * Math.exp(-t * 48) * 1.6); } yield;
    { const a = this.noise(); B.hit = this.make(0.09, (t) => (Math.sin(T * 1250 * t) * 0.4 + a(5000) * 0.9) * Math.exp(-t * 65)); } yield;
    B.head = this.make(0.5, (t) => (Math.sin(T * 2093 * t) * 0.5 + Math.sin(T * 3136 * t) * 0.3 + Math.sin(T * 5274 * t) * 0.14) * Math.exp(-t * 13)); yield;
    B.kill = this.make(0.5, (t) => (Math.sin(T * 523 * t) * Math.exp(-t * 11) + (t > 0.07 ? Math.sin(T * 784 * (t - 0.07)) * Math.exp(-(t - 0.07) * 9) : 0)) * 0.42); yield;
    { const a = this.noise(); B.hurt = this.make(0.26, (t) => Math.sin(T * (130 - t * 160) * t) * Math.exp(-t * 17) * 0.9 + a(800) * Math.exp(-t * 20) * 1.6); } yield;
    // Cloche de quart et corne de brume
    B.bell = this.make(3, (t) => ([[1, 0.5, 1.5], [2.0, 0.34, 2.1], [2.41, 0.26, 2.9], [3.01, 0.2, 3.6], [4.16, 0.14, 5], [5.43, 0.1, 7]] as const).reduce((s, [m, g, d]) => s + Math.sin(T * 622 * m * t) * g * Math.exp(-t * d), 0) * Math.min(1, t * 900) * 0.7); yield;
    { const a = this.noise(); B.horn = this.make(2.4, (t) => { const e = Math.min(1, t * 5) * Math.min(1, (2.4 - t) * 2); let s = 0; for (let h = 1; h < 9; h++) s += (Math.sin(T * 98 * h * t) + Math.sin(T * 98.8 * h * t)) / (h * 1.25); return (s * 0.2 + a(500) * 0.3) * e; }); } yield;
    { const a = this.noise(), b = this.noise(); const L = 12; B.sea = this.make(L, (t) => { const w = (p: number, k: number) => 0.5 - 0.5 * Math.cos((T * k * t) / L + p); return a(480) * (0.8 + 2.6 * w(0, 2) ** 2) + b(2600) * (0.12 + 0.75 * w(0.6, 2) ** 3 + 0.4 * w(2, 3) ** 3); }); } yield;
    { let ph = 0; B.gull = this.make(1.6, (t) => { let s = 0; for (const [t0, d] of [[0, 0.42], [0.5, 0.34], [0.92, 0.3], [1.28, 0.26]]) { const u = (t - t0) / d; if (u > 0 && u < 1) { ph += (T * (1150 + 750 * Math.sin(u * Math.PI) - 250 * u)) / RATE; s = (Math.sin(ph) + Math.sin(ph * 2) * 0.45 + Math.sin(ph * 3) * 0.2) * Math.sin(u * Math.PI) ** 0.7; } } return s * 0.3; }); } yield;
    { const a = this.noise(); B.toss = this.make(0.3, (t) => a(900 + 2600 * Math.sin(Math.min(1, t / 0.3) * Math.PI)) * Math.sin(Math.min(1, t / 0.3) * Math.PI) ** 2 * 1.3); } yield;
    { const a = this.noise(); B.clink = this.make(0.28, (t) => (Math.sin(T * 1240 * t) * 0.4 + Math.sin(T * 2210 * t) * 0.25 + Math.sin(T * 3470 * t) * 0.12) * Math.exp(-t * 26) + a(4200) * Math.exp(-t * 95) * 0.9); } yield;
    { const a = this.noise(), b = this.noise(); B.pop = this.make(0.7, (t) => Math.tanh((Math.sin(T * (95 - t * 60) * t) * Math.exp(-t * 13) * 1.1 + a(1500 * Math.exp(-t * 9) + 260) * Math.exp(-t * 9) * 3.2 + b(5200) * Math.exp(-t * 60)) * 1.2) * 0.75); } yield;
    { const a = this.noise(), b = this.noise(); B.hiss = this.make(4.2, (t) => (a(7000) * 0.9 - b(1400) * 0.35) * Math.min(1, t * 9) * Math.exp(-t * 0.85) * (0.86 + 0.14 * Math.sin(T * 7 * t))); } yield;
    { const a = this.noise(); B.splash = this.make(0.7, (t) => a(2400 * Math.exp(-t * 6) + 300) * Math.min(1, t * 60) * Math.exp(-t * 7) * 2.4); } yield;
    { const a = click(1500, 120, 0.5); B.tick = this.make(0.08, a); } yield;
  }
}
