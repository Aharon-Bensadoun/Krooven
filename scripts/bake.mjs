// Calcule la lumière de la carte (sur tous les cœurs) et l'écrit dans public/bake. Usage : pnpm bake [rayons]
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

const charge = async () => {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  return [vite, (f) => vite.ssrLoadModule(f)];
};
/** Repère aussi les faisceaux de soleil. « pnpm bake rayons » ne refait qu'eux. */
async function rayons() {
  const [vite, load] = await charge(), [{ Level }, { PORT_SALIN }, { findShafts }] = await Promise.all([load('/src/sim/level.ts'), load('/src/sim/map.ts'), load('/src/world/shafts.ts')]);
  const r = findShafts(await Level.load(PORT_SALIN)); await vite.close();
  writeFileSync('src/world/shafts.json', `[\n${r.map((s) => '  ' + JSON.stringify(s)).join(',\n')}\n]\n`); console.log(`${r.length} faisceaux de soleil`);
}

if (isMainThread) {
  if (process.argv[2] === 'rayons') { await rayons(); process.exit(0); }
  const t = performance.now(), rays = Number(process.argv[2] ?? 160), parts = Math.max(1, Math.min(6, availableParallelism() - 2));
  const chunks = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((ok, ko) => {
    new Worker(new globalThis.URL(import.meta.url), { workerData: { rays, part, parts } }).once('message', ok).once('error', ko);
  })));
  const out = new Uint8Array(chunks[0]);
  for (const c of chunks.slice(1)) for (let i = 8; i < c.length; i++) if (c[i]) out[i] = c[i];
  mkdirSync('public/bake', { recursive: true });
  writeFileSync('public/bake/port-salin.bin', out);
  await rayons();
  console.log(`${new DataView(out.buffer).getUint32(4, true)} sommets, ${rays} rayons, ${(out.length / 1024).toFixed(0)} Ko, ${((performance.now() - t) / 1000).toFixed(1)} s sur ${parts} fils`);
  process.exit(0);
} else {
  const [vite, load] = await charge();
  const [{ Level }, { PORT_SALIN }, { bakeLight }] = await Promise.all([load('/src/sim/level.ts'), load('/src/sim/map.ts'), load('/src/world/bake.ts')]);
  const data = bakeLight(await Level.load(PORT_SALIN), workerData.rays, workerData.part, workerData.parts);
  await vite.close();
  parentPort.postMessage(data);
}
