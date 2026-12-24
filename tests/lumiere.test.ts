import { describe, expect, it } from 'vitest';
import { contactMap } from '../src/client/light';
import { Level } from '../src/sim/level';
import { PORT_SALIN } from '../src/sim/map';
import { findShafts } from '../src/world/shafts';
import shafts from '../src/world/shafts.json';

describe('lumière', () => {
  it('les faisceaux enregistrés correspondent à la carte (sinon : node scripts/bake.mjs rayons)', async () => {
    const now = findShafts(await Level.load(PORT_SALIN)); expect(now.length).toBe(shafts.length);
    now.forEach((s, i) => { for (const k of ['x', 'y', 'z', 'w', 'l'] as const) expect(s[k]).toBeCloseTo(shafts[i][k], 1); });
  });
  it('le sol s’assombrit au pied des murs, et reste clair au milieu des places', () => {
    const { map, area } = contactMap(PORT_SALIN), { data, width, height } = map.image as { data: Uint8Array; width: number; height: number };
    const at = (x: number, z: number) => data[Math.floor((z - area.y) * area.w * height) * width + Math.floor((x - area.x) * area.z * width)] / 255;
    expect(at(-25, -4.9)).toBeLessThan(0.8); expect(at(-25, 0)).toBeGreaterThan(0.95); expect(at(-14.5, 2.75)).toBeLessThan(at(-14.5, 1.2));
  });
});
