// Cherche les arrêts d'image pendant une partie, et ce qui les accompagne. Usage : node scripts/accroc.mjs [intel|nvidia] [auto|haute] [secondes]
import { open } from './lib.mjs';
const [gpu = 'intel', q = 'auto', s = '20'] = process.argv.slice(2);
const { browser, page, errors, gpuName } = await open({ gpu });
await page.selectOption('#quality', q); await page.click('#jouer');
await page.evaluate(() => {
  const k = krooven, L = window.accrocs = [], T = window.temps = []; let last = performance.now(), p = k.renderer.info.programs.length, tex = k.renderer.info.memory.textures, geo = k.renderer.info.memory.geometries, long = 0;
  new PerformanceObserver((l) => { for (const e of l.getEntries()) long = Math.max(long, e.duration); }).observe({ entryTypes: ['longtask'] });
  const t0 = last, f = (now) => {
    const d = now - last, i = k.renderer.info; last = now; window.appels = Math.max(window.appels ?? 0, i.render.calls); window.tris = Math.max(window.tris ?? 0, i.render.triangles); T.push(d);
    if (d > 120) L.push(`${((now - t0) / 1000).toFixed(1)} s : arrêt de ${d.toFixed(0)} ms, programmes ${p}->${i.programs.length}, textures ${tex}->${i.memory.textures}, géométries ${geo}->${i.memory.geometries}, tâche longue ${long.toFixed(0)} ms, ${k.sim.phase}, ${k.me.alive ? 'vivant' : 'mort'}`);
    p = i.programs.length; tex = i.memory.textures; geo = i.memory.geometries; long = 0; requestAnimationFrame(f);
  }; requestAnimationFrame(f);
});
await page.waitForTimeout(3500); await page.keyboard.down('KeyW'); let x = 960; const end = Date.now() + s * 1000;
for (let i = 0; Date.now() < end; i++) { x += i % 40 < 20 ? 14 : -14; await page.mouse.move(x, 540); if (i % 20 === 5) await page.mouse.down(); if (i % 20 === 12) await page.mouse.up(); if (i % 60 === 30) await page.mouse.down({ button: 'right' }); if (i % 60 === 50) await page.mouse.up({ button: 'right' }); await page.waitForTimeout(80); }
const r = await page.evaluate(() => { const t = temps.slice(60).sort((a, b) => a - b); return { accrocs, ips: Math.round(1000 * t.length / t.reduce((a, b) => a + b, 0)), pire1: Math.round(1000 / t[Math.floor(t.length * 0.99)]), 'appels (max)': appels, 'triangles (max)': tris, rendu: krooven.renderer.domElement.width + 'x' + krooven.renderer.domElement.height }; });
console.log(gpuName.slice(0, 40), r, errors.length ? errors.slice(0, 3) : 'aucune erreur'); await browser.close();
