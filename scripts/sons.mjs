// Fabrique les sons du jeu hors du navigateur, les écrit en WAV et les mesure. Usage : node scripts/sons.mjs [nom,nom…]
import { mkdirSync, writeFileSync } from 'node:fs';
import { allSounds, placeResponse, PLACES } from '../src/client/synth.ts';
const dir = 'captures/sons', only = process.argv[2]?.split(','); mkdirSync(dir, { recursive: true });
function wav({ ch, rate }) {
  const n = ch[0].length, c = ch.length, b = Buffer.alloc(44 + n * c * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * c * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(c, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * c * 2, 28); b.writeUInt16LE(c * 2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * c * 2, 40);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, ch[k][i])) * 32767), 44 + (i * c + k) * 2);
  return b;
}
let t = performance.now(), total = 0, bytes = 0, n = 0; const slow = {};
for (const { name, k, clip } of allSounds()) {
  const ms = performance.now() - t; total += ms; n++; bytes += clip.ch.length * clip.ch[0].length * 4; slow[name] = Math.max(slow[name] ?? 0, ms);
  if (!only || only.includes(name)) writeFileSync(`${dir}/${name}${k}.wav`, wav(clip)); t = performance.now();
}
for (const p of Object.keys(PLACES)) { const r = placeResponse(p); let m = 0; for (const c of r.ch) for (const v of c) m = Math.max(m, Math.abs(v)); writeFileSync(`${dir}/lieu-${p}.wav`, wav({ rate: r.rate, ch: r.ch.map((c) => c.map((v) => v / m)) })); }
console.log(n, 'sons,', Math.round(total), 'ms en tout,', (bytes / 1e6).toFixed(1), 'Mo en mémoire ; les plus longs à fabriquer :', Object.entries(slow).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${v.toFixed(0)} ms`).join(', '));
