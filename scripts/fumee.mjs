// Photos du fumigène : geste, vol, ouverture, trous de balles, vue de l'intérieur. Usage : node scripts/fumee.mjs [sortie] [nvidia|intel]
import { mkdirSync } from 'node:fs';
import { open } from './lib.mjs';
const [dir = 'captures/fumee', gpu = 'nvidia'] = process.argv.slice(2); mkdirSync(dir, { recursive: true });
const { browser, page, errors } = await open({ gpu, width: 1280, height: 720 });
await page.selectOption('#quality', 'haute');
await page.evaluate(() => {
  const K = window.krooven; K.film.on = true;
  window.pose = (x, z, yaw, pitch) => {
    K.film.start({ seed: 1, side: 'corsaires', difficulty: 'mousse', mode: 'continu' }); const s = K.sim; s.phase = 'live'; s.phaseEnd = 999;
    for (const p of s.players) if (p !== K.me) { p.alive = false; p.respawnAt = 1e9; }
    K.me.pos = { x, y: 0.1, z }; K.input.yaw = K.me.yaw = yaw; K.input.pitch = K.me.pitch = pitch; window.cmd = { fwd: 0, side: 0, buttons: 0 };
    K.input.sample = () => ({ yaw: K.input.yaw, pitch: K.input.pitch, ...window.cmd });
  };
  window.passe = (sec, buttons = 0) => { window.cmd.buttons = buttons; for (let i = 0; i < Math.round(sec * 64); i++) { K.film.tick(true); K.film.dessine(1 / 64, 1); } };
});
let n = 0; const photo = async (nom, f, ...a) => { await page.evaluate(f, a); await page.screenshot({ path: `${dir}/${String(n++).padStart(2, '0')}-${nom}.jpg`, type: 'jpeg', quality: 90 }); };
// Le long du quai, soleil dans le dos puis de face
await photo('main', () => { pose(-30, -21, -Math.PI / 2, 0.02); passe(0.5); passe(0.17, 64); });
await photo('lancer', () => passe(0.12)); await photo('vol', () => passe(0.35)); await photo('ouvre', () => { for (let i = 0; i < 200 && !krooven.sim.smoke.clouds.length; i++) passe(1 / 64); passe(0.28); });
await photo('plein', () => passe(1.6)); await photo('trous', () => { krooven.me.pos.x += 7; passe(0.42, 8); }); await photo('trous2', () => passe(0.3)); await photo('visee', () => passe(0.6, 32));
await photo('dedans', () => { const c = krooven.sim.smoke.clouds[0].pos; krooven.me.pos = { x: c.x - 0.5, y: 0.1, z: c.z }; passe(0.3); });
await photo('bord', () => { const c = krooven.sim.smoke.clouds[0].pos; krooven.me.pos = { x: c.x - 4.6, y: 0.1, z: c.z }; passe(0.3); });
await photo('contrejour', () => { const c = krooven.sim.smoke.clouds[0].pos; krooven.me.pos = { x: c.x + 11, y: 0.1, z: c.z }; krooven.input.yaw = Math.PI / 2; passe(0.3); });
await photo('fin', () => { const c = krooven.sim.smoke.clouds[0]; passe(Math.max(0, c.born + 12.2 - krooven.sim.time)); });
console.log(errors.length ? errors.slice(0, 5) : 'aucune erreur'); await browser.close();
