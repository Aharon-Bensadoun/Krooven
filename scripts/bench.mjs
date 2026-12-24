// Mesure la fluidité en jeu, en 1920 x 1080, sur chaque puce graphique. Usage : node scripts/bench.mjs
import { open } from './lib.mjs';
const runs = [
  { nom: 'Intel, qualité haute, sans limite', gpu: 'intel', vsync: false, q: 'haute' },
  { nom: 'Intel, automatique, écran 60 Hz', gpu: 'intel', vsync: true, q: 'auto' },
  { nom: 'Fumée partout, Intel, qualité haute, sans limite', gpu: 'intel', vsync: false, q: 'haute', fumee: true },
  { nom: 'Téléphone imité (844 x 390, Intel, processeur ralenti 4 fois)', gpu: 'intel', vsync: true, q: 'auto', width: 844, height: 390, phone: 3, frein: 4, fumee: true },
  { nom: 'RTX, qualité haute, sans limite', gpu: 'nvidia', vsync: false, q: 'haute' },
];
const only = process.argv[2];
for (const r of runs) {
  if (only && !r.nom.startsWith(only)) continue;
  const { browser, page, errors, gpuName, loadMs } = await open(r);
  if (r.frein) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: r.frein });
  await page.selectOption('#quality', r.q); await (r.phone ? page.tap('#jouer') : page.click('#jouer')); await page.waitForTimeout(3500);
  await page.keyboard.down('KeyW');
  // Pire cas : trois nuages gardés ouverts autour du joueur, sans l'aveugler
  if (r.fumee) await page.evaluate(() => { let i = 0; setInterval(() => { const k = krooven, a = k.input.yaw + [0, 0.7, -0.7][i++ % 3]; k.sim.smoke.toss(k.me.eye(), a, 0.1, { x: 0, y: 0, z: 0 }); }, 3000); });
  const res = page.evaluate(() => new Promise((ok) => {
    const t = [], k = krooven, s0 = { ...k.stats }; let last = performance.now(), end = last + 11000, calls = 0, tris = 0, worst = 0, when = '';
    const f = (now) => { if (now - last > worst) { worst = now - last; when = ((now - end + 11000) / 1000).toFixed(1) + ' s, ' + (k.me.alive ? 'vivant' : 'mort') + ', manche ' + k.sim.round + ' ' + k.sim.phase; } t.push(now - last); last = now; calls = Math.max(calls, k.renderer.info.render.calls); tris = Math.max(tris, k.renderer.info.render.triangles); if (now < end) requestAnimationFrame(f); else {
      t.sort((a, b) => a - b); const n = t.length, sum = t.reduce((a, b) => a + b, 0), fr = k.stats.frames - s0.frames;
      ok({ ips: Math.round(1000 * n / sum), 'pire 1 % (ips)': Math.round(1000 / t[Math.floor(n * 0.99)]), 'image la plus longue (ms)': +t[n - 1].toFixed(1), 'à': when, 'calcul par image (ms)': +((k.stats.cpuMs - s0.cpuMs) / fr).toFixed(2), 'dont simulation': +((k.stats.simMs - s0.simMs) / fr).toFixed(2), finesse: +k.quality.scale.toFixed(2), rendu: k.renderer.domElement.width + 'x' + k.renderer.domElement.height, appels: calls, triangles: tris });
    } }; requestAnimationFrame(f);
  }));
  let x = 960; for (let i = 0; i < 100; i++) { x += i % 40 < 20 ? 14 : -14; await page.mouse.move(x, 540); if (i % 20 === 5) await page.mouse.down(); if (i % 20 === 12) await page.mouse.up(); await page.waitForTimeout(95); }
  console.log(r.nom, '|', gpuName.replace(/^ANGLE \(|, D3D11\)$/g, ''), '| prêt en', loadMs, 'ms'); console.log(await res, errors.length ? errors.slice(0, 3) : 'aucune erreur');
  await browser.close();
}
