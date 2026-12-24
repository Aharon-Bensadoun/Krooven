import { beforeAll, describe, expect, it } from 'vitest';
import { nearMiss, placeAt } from '../src/client/audio';
import { footing, puddle } from '../src/client/footing';
import { allSounds, placeResponse, PLACES, VARIANTS, type Clip, type Place } from '../src/client/synth';
import { makeNoise } from '../src/client/textures';
import { Level } from '../src/sim/level';
import { PORT_SALIN } from '../src/sim/map';

const clips = [...allSounds()], peak = (d: Float32Array) => d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

describe('sons fabriqués', () => {
  it('chaque variante existe, sans trou ni saturation', () => {
    expect(clips.length).toBe(Object.values(VARIANTS).reduce((a, b) => a + b, 0));
    for (const { name, k, clip } of clips) for (const d of clip.ch) {
      const m = peak(d); expect(Number.isFinite(d.reduce((a, b) => a + b, 0)), name + k).toBe(true);
      expect(m, name + k).toBeGreaterThan(0.1); expect(m, name + k).toBeLessThanOrEqual(0.9);
    }
  });
  it('commence et finit en silence, sans claquement', () => {
    for (const { name, k, clip } of clips) if (name !== 'sea' && name !== 'wind') for (const d of clip.ch) { expect(Math.abs(d[0]), name + k).toBeLessThan(0.01); expect(Math.abs(d[d.length - 1]), name + k).toBeLessThan(0.01); }
  });
  it('les boucles de mer et de vent se referment sans raccord', () => {
    for (const { name, clip } of clips) if (name === 'sea' || name === 'wind') for (const d of clip.ch) {
      let step = 0; for (let i = 1; i < d.length; i++) step = Math.max(step, Math.abs(d[i] - d[i - 1]));
      expect(Math.abs(d[0] - d[d.length - 1])).toBeLessThanOrEqual(step);
    }
  });
  it('tient en mémoire sur un téléphone, et reste identique d’un lancement à l’autre', () => {
    expect(clips.reduce((s, { clip }) => s + clip.ch.length * clip.ch[0].length * 4, 0)).toBeLessThan(20e6);
    const again = allSounds().next().value as { clip: Clip }; expect(Array.from(again.clip.ch[0].slice(0, 2000))).toEqual(Array.from(clips[0].clip.ch[0].slice(0, 2000)));
  });
  it('l’écho de chaque lieu s’éteint', () => {
    for (const p of Object.keys(PLACES) as Place[]) for (const d of placeResponse(p).ch) expect(peak(d.slice(-2000))).toBeLessThan(peak(d) * 0.05);
  });
});

describe('ce que l’oreille perçoit', () => {
  it('reconnaît la halle, le quai et les ruelles', () => {
    expect(placeAt({ x: 22, y: 1.6, z: 21 }).halle).toBe(1); expect(placeAt({ x: 0, y: 1.6, z: -20 }).quai).toBe(1); expect(placeAt({ x: 0, y: 1.6, z: 3 }).rue).toBe(1);
    for (let x = -42; x < 43; x += 3.1) for (let z = -27; z < 28; z += 2.7) { const w = placeAt({ x, y: 1.6, z }); expect(w.halle + w.quai + w.rue).toBeCloseTo(1); for (const v of Object.values(w)) expect(v).toBeGreaterThanOrEqual(0); }
  });
  it('une balle siffle seulement si elle frôle', () => {
    const ear = { x: 0, y: 1.6, z: 0 }, from = { x: -20, y: 1.6, z: 1 };
    expect(nearMiss(from, { x: 20, y: 1.6, z: 1 }, ear)!.d).toBeCloseTo(1); expect(nearMiss(from, { x: 20, y: 1.6, z: 9 }, ear)).toBeNull();
    expect(nearMiss(from, { x: -4, y: 1.6, z: 1 }, ear)).toBeNull(); expect(nearMiss({ x: -1, y: 1.6, z: 1 }, { x: 20, y: 1.6, z: 1 }, ear)).toBeNull();
  });
});

describe('bruit des pas', () => {
  let level: Level; const noise = makeNoise().image.data as Uint8Array, at = (x: number, z: number, y = 0) => footing(level, noise, { x, y, z });
  beforeAll(async () => { level = await Level.load(PORT_SALIN); });
  it('suit la matière du sol', () => {
    expect(at(-21, -18, 2.6)).toBe('tole'); expect(at(-2, -25, 3.6)).toBe('bois'); expect(at(-14.5, 3.6, 1.4)).toBe('bois'); expect(['dalle', 'flaque']).toContain(at(23, 0, 1));
  });
  it('quelques flaques, sans noyer la ville', () => {
    let wet = 0, n = 0; for (let x = -43; x < 43; x += 0.7) for (let z = -27; z < 27; z += 0.7) { n++; if (puddle(noise, x, z)) wet++; }
    expect(wet / n).toBeGreaterThan(0.03); expect(wet / n).toBeLessThan(0.3);
  });
});
