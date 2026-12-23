// Visée au clic droit et réapparition, avec de vraies entrées : node scripts/visee.mjs [camp]
import { open } from './lib.mjs';
const side = process.argv[2] ?? 'corsaires', { browser, page, errors } = await open({ width: 1200, height: 675, gpu: process.env.PUCE ?? 'nvidia' });
await page.check('input[value=continu]', { force: true }); await page.check(`input[value=${side}]`, { force: true }); await page.click('#jouer'); await page.waitForTimeout(3600);
const etat = () => page.evaluate(() => { const m = krooven.me; return { visee: +m.aim.toFixed(2), balles: m.ammo, fov: +krooven.camera.fov.toFixed(1), souris: +krooven.input.zoom.toFixed(2), vivant: m.alive }; });
await page.evaluate(() => { for (const p of krooven.sim.players) p.brain = null; });
const photo = (n) => page.screenshot({ path: `captures/visee-${side}-${n}.png` });
await photo('hanche'); console.log('hanche', await etat());
await page.mouse.move(600, 337); await page.mouse.down({ button: 'right' }); await page.waitForTimeout(90); await photo('milieu'); await page.waitForTimeout(500); await photo('visee'); console.log('visée', await etat());
await page.mouse.down({ button: 'left' }); await page.waitForTimeout(330); await photo('tir'); console.log('tir en visée', await etat()); await page.mouse.up({ button: 'left' }); await page.waitForTimeout(500);
await page.mouse.up({ button: 'right' }); await page.waitForTimeout(500); console.log('relâché', await etat());
// Mort puis retour : un adversaire vise le joueur
await page.evaluate(() => { const k = krooven, e = k.sim.players[7]; k.me.hp = 1; k.sim.hurt(k.me, e, 50, 'torse', { ...k.me.pos }, { x: 1, y: 0, z: 0 }, { ...e.pos }); });
const t = Date.now(); await page.waitForTimeout(700); await photo('mort'); console.log('mort', await etat(), await page.textContent('.spectateur'));
await page.waitForFunction(() => krooven.me.alive, null, { timeout: 6000 }); console.log('de retour après', Date.now() - t, 'ms', await etat()); await page.waitForTimeout(500); await photo('retour');
console.log(errors.length ? errors.slice(0, 5).join('\n') : 'aucune erreur'); await browser.close();
