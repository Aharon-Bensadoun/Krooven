// Planche de contrôle de l'arme en main : repos, tir, étapes du rechargement (vraies touches).
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ width: 1200, height: 675 });
await page.check(`input[value=${process.argv[2] ?? 'vigie'}]`, { force: true });
await page.click('#jouer'); await page.waitForTimeout(3600);
const at = async (n) => page.screenshot({ path: `captures/arme-${process.argv[3] ?? ''}${n}.png` });
await page.evaluate(() => { for (const p of krooven.sim.players) if (p.team !== krooven.me.team) { p.brain = null; } });
await at(0); await page.mouse.down(); await page.waitForTimeout(260); await at(1); await page.mouse.up(); await page.waitForTimeout(400);
for (let i = 0; i < 6; i++) {
  // Fige l'animation à un instant précis du rechargement
  await page.keyboard.press('KeyR'); await page.waitForFunction((k) => { const m = krooven.me, s = krooven.sim; return m.reloadEnd > 0 && 1 - (m.reloadEnd - s.time) / 2.3 >= k; }, [0.12, 0.3, 0.45, 0.61, 0.79, 0.93][i], { polling: 'raf', timeout: 4000 }).catch(() => {});
  await at(2 + i); await page.waitForFunction(() => krooven.me.reloadEnd === 0 || krooven.me.reloadEnd < 0); await page.mouse.down(); await page.waitForTimeout(60); await page.mouse.up(); await page.waitForTimeout(150);
}
console.log(errors.length ? errors.join('\n') : 'aucune erreur'); await browser.close();
