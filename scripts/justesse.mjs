// Le point rouge touche-t-il là où il vise ? Une cible immobile, de vrais clics, à trois distances. node scripts/justesse.mjs
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ width: 1000, height: 562, gpu: process.env.PUCE ?? 'nvidia' });
await page.check('input[value=continu]', { force: true }); await page.check('input[value=corsaires]', { force: true }); await page.click('#jouer'); await page.waitForTimeout(3600); await page.mouse.move(500, 281);
await page.evaluate(() => { const k = krooven; for (const p of k.sim.players) { p.brain = null; if (p !== k.me) p.spawn({ x: 40, y: 0, z: -4 + p.id }, 0); } });
for (const d of [10, 20, 32]) for (const aim of [false, true]) {
  const seen = await page.evaluate((d) => {
    const k = krooven, m = k.me, e = k.sim.players[5]; m.spawn({ x: -40, y: 0, z: 0 }, 0); e.spawn({ x: -40 + d, y: 0, z: 0 }, 0); e.safeUntil = 0; e.hp = 1e6;
    const a = m.eye(), b = { x: e.pos.x, y: e.pos.y + 1.15, z: e.pos.z }; k.input.yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z)); k.input.pitch = Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)); return k.level.clear(a, b);
  }, d);
  if (aim) await page.mouse.down({ button: 'right' }); await page.waitForTimeout(350);
  const run = async (n, hold) => { const a = await page.evaluate(() => [krooven.sim.players[5].hp, krooven.me.ammo]); if (hold) { await page.mouse.down(); await page.waitForTimeout(hold); await page.mouse.up(); } else for (let i = 0; i < n; i++) { await page.mouse.down(); await page.waitForTimeout(30); await page.mouse.up(); await page.waitForTimeout(420); } const b = await page.evaluate(() => [krooven.sim.players[5].hp, krooven.me.ammo]); await page.waitForTimeout(500); return `${a[1] - b[1]} balles, ${Math.round(a[0] - b[0])} points de dégâts`; };
  console.log(`${d} m`, aim ? 'en visée ' : 'à la hanche', seen ? '' : '(vue bouchée)', '| au coup par coup :', await run(5), '| rafale :', await run(0, 520));
  if (aim) { if (d === 20) { await page.screenshot({ path: 'captures/justesse.png' }); } await page.mouse.up({ button: 'right' }); await page.waitForTimeout(250); }
}
console.log(errors.length ? errors[0] : 'aucune erreur'); await browser.close();
