// Calcule la lumière de la carte (sur tous les cœurs) et l'écrit dans public/bake. Usage : pnpm bake [rayons]
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';

if (isMainThread) {
  const t = performance.now(), rays = Number(process.argv[2] ?? 160), parts = Math.max(1, Math.min(6, availableParallelism() - 2));
  const chunks = await Promise.all(Array.from({ length: parts }, (_, part) => new Promise((ok, ko) => {
    new Worker(new globalThis.URL(import.meta.url), { workerData: { rays, part, parts } }).once('message', ok).once('error', ko);
  })));
  const out = new Uint8Array(chunks[0]);
  for (const c of chunks.slice(1)) for (let i = 8; i < c.length; i++) if (c[i]) out[i] = c[i];
  mkdirSync('public/bake', { recursive: true });
  writeFileSync('public/bake/port-salin.bin', out);
  console.log(`${new DataView(out.buffer).getUint32(4, true)} sommets, ${rays} rayons, ${(out.length / 1024).toFixed(0)} Ko, ${((performance.now() - t) / 1000).toFixed(1)} s sur ${parts} fils`);
  process.exit(0);
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ server: { middlewareMode: true, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
  const load = (f) => vite.ssrLoadModule(f);
  const [{ Level }, { PORT_SALIN }, { bakeLight }] = await Promise.all([load('/src/sim/level.ts'), load('/src/sim/map.ts'), load('/src/world/bake.ts')]);
  const data = bakeLight(await Level.load(PORT_SALIN), workerData.rays, workerData.part, workerData.parts);
  await vite.close();
  parentPort.postMessage(data);
}
