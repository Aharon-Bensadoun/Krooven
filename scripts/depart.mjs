// Vues du départ de manche, avec les coéquipiers qui s'élancent : node scripts/depart.mjs <camp>
import { open } from './lib.mjs';
const side = process.argv[2] ?? 'vigie', { browser, page, errors } = await open({ width: 1200, height: 675 });
await page.check(`input[value=${side}]`, { force: true }); await page.click('#jouer');
for (const [i, ms] of [1200, 2500, 700, 700, 800].entries()) { await page.waitForTimeout(ms); await page.screenshot({ path: `captures/depart-${side}-${i}.png` }); }
console.log(side, errors.length ? errors.join('\n') : 'aucune erreur'); await browser.close();
