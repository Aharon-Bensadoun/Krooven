// Le menu tient-il à l'écran ? Trois tailles courantes. node scripts/menu.mjs
import { open } from './lib.mjs';
await Promise.all([[1920, 1080], [1366, 768], [1280, 640]].map(async ([w, h]) => {
  const { browser, page, errors } = await open({ width: w, height: h, gpu: process.env.PUCE ?? 'nvidia' }); await page.waitForTimeout(500); await page.screenshot({ path: `captures/menu-${w}.png` });
  const [a, b] = await page.evaluate(() => { const m = document.querySelector('#menu'); return [m.scrollHeight, m.clientHeight]; }); console.log(`${w}x${h}`, a <= b ? 'tient' : `dépasse de ${a - b} px`, errors.length ? errors[0] : 'aucune erreur'); await browser.close();
}));
