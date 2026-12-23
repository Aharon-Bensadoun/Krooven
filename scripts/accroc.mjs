// Cherche l'origine des images trop longues. Usage : node scripts/accroc.mjs <vsync 0|1> <qualité> [tirer 0|1]
import { open } from './lib.mjs';
const [vs = '0', q = 'haute', shoot = '1'] = process.argv.slice(2);
const { browser, page } = await open({ gpu: 'intel', vsync: vs === '1' });
await page.selectOption('#quality', q);
await page.evaluate(() => {
  window.__l = []; const k = krooven, r = k.renderer, gl = r.getContext(), t0 = performance.now();
  const wrap = (o, n, label) => { const f = o[n].bind(o); o[n] = (...a) => { const t = performance.now(), v = f(...a), d = performance.now() - t; if (d > 40) __l.push(`${((t - t0) / 1000).toFixed(2)} s ${label} ${d.toFixed(0)} ms`); return v; }; };
  for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'linkProgram', 'getProgramParameter', 'compileShader', 'texImage2D', 'bufferData', 'bufferSubData', 'texStorage2D', 'texSubImage2D', 'getUniformLocation', 'getProgramInfoLog', 'getActiveUniform', 'finish', 'clear', 'drawingBufferStorage']) if (gl[n]) wrap(gl, n, n);
  wrap(r, 'render', 'render'); wrap(k.sim.constructor.prototype, 'step', 'step');
  let last = t0; const f = (n) => { if (n - last > 40) __l.push(`${((n - t0) / 1000).toFixed(2)} s image ${(n - last).toFixed(0)} ms (${k.state}, ${k.sim.phase})`); last = n; requestAnimationFrame(f); };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) __l.push(`${((e.startTime - t0) / 1000).toFixed(2)} s tâche ${e.duration.toFixed(0)} ms`); }).observe({ entryTypes: ['longtask'] }); requestAnimationFrame(f);
});
await page.waitForTimeout(2000); await page.click('#jouer'); await page.waitForTimeout(3500); await page.keyboard.down('KeyW');
let x = 960; for (let i = 0; i < 70; i++) { x += i % 40 < 20 ? 14 : -14; await page.mouse.move(x, 540); if (shoot === '1' && i % 20 === 5) await page.mouse.down(); if (i % 20 === 12) await page.mouse.up(); await page.waitForTimeout(95); }
console.log(`vsync ${vs}, ${q}, tir ${shoot} :`, (await page.evaluate(() => __l)).join(' | ') || 'aucune image longue'); await browser.close();
