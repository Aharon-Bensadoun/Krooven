// Enregistre l'activité interne de Chrome et liste les tâches les plus longues.
import { open } from './lib.mjs';
import { readFileSync } from 'node:fs';
const vsync = process.argv[2] === '1', trace = process.argv[3] === '1';
const { browser, page } = await open({ gpu: 'intel', vsync });
await page.selectOption('#quality', 'haute'); await page.click('#jouer'); await page.waitForTimeout(3500); await page.keyboard.down('KeyW');
const start = () => browser.startTracing(page, { path: 'captures/trace.json', categories: ['gpu', 'toplevel', 'viz'] });
const worst = page.evaluate(() => new Promise((ok) => { let last = performance.now(), end = last + 4500, w = 0, at = 0; const s = last; const f = (n) => { if (n - last > w) { w = n - last; at = n - s; } last = n; n < end ? requestAnimationFrame(f) : ok({ w, at }); }; requestAnimationFrame(f); }));
let x = 960; for (let i = 0; i < 40; i++) { if (trace && i === 11) await start(); x += i % 40 < 20 ? 14 : -14; await page.mouse.move(x, 540); if (i % 20 === 5) await page.mouse.down(); if (i % 20 === 12) await page.mouse.up(); await page.waitForTimeout(95); }
console.log('vsync', vsync, await worst); if (trace) await browser.stopTracing(); await browser.close(); if (!trace) process.exit(0);
const ev = JSON.parse(readFileSync('captures/trace.json', 'utf8')).traceEvents, names = new Map();
for (const e of ev) if (e.name === 'thread_name') names.set(e.pid + '/' + e.tid, e.args.name);
const t0 = Math.min(...ev.filter((e) => e.ts > 0).map((e) => e.ts).slice(0, 5000));
console.log(ev.filter((e) => e.ph === 'X' && e.dur > 150000).sort((a, b) => b.dur - a.dur).slice(0, 22).map((e) => `${((e.ts - t0) / 1e6).toFixed(2)}s ${(e.dur / 1000).toFixed(0)}ms [${names.get(e.pid + '/' + e.tid)}] ${e.name} ${JSON.stringify(e.args ?? {}).slice(0, 130)}`).join('\n') || 'aucune tâche longue');
