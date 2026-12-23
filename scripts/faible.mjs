// Simule un ordinateur plus faible : écran 60 Hz, charge graphique multipliée. Vérifie que la qualité automatique s'adapte.
import { open } from './lib.mjs';
const factor = Number(process.argv[2] ?? 3), mode = process.argv[3] ?? 'auto';
const { browser, page, errors } = await open({ gpu: 'intel' });
await page.evaluate((f) => { const k = krooven, r = k.renderer, set = r.setPixelRatio.bind(r); r.setPixelRatio = (p) => set(p * Math.sqrt(f)); k.quality.apply(); }, factor);
await page.selectOption('#quality', mode); await page.waitForTimeout(1500); await page.click('#jouer'); await page.waitForTimeout(3000); await page.keyboard.down('KeyW');
const res = page.evaluate(() => new Promise((ok) => { const k = krooven, t0 = performance.now(), out = []; let last = t0, w = 0, n = 0, sec = 0; const f = (now) => { w = Math.max(w, now - last); last = now; n++; if ((now - t0) / 1000 >= sec + 1) { sec++; out.push(`${n} i/s (pire ${w.toFixed(0)} ms, finesse ${k.quality.scale.toFixed(2)})`); n = 0; w = 0; } sec < 12 ? requestAnimationFrame(f) : ok(out); }; requestAnimationFrame(f); }));
let x = 960; for (let i = 0; i < 105; i++) { x += i % 40 < 20 ? 14 : -14; await page.mouse.move(x, 540); if (i % 20 === 5) await page.mouse.down(); if (i % 20 === 12) await page.mouse.up(); await page.waitForTimeout(95); }
console.log(`charge x${factor}, ${mode}\n ` + (await res).join('\n ')); console.log(errors[0] ?? 'aucune erreur'); await browser.close();
