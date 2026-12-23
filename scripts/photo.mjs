// Photos du décor à des endroits choisis : node scripts/photo.mjs sortie "x,y,z>x,y,z[>ouverture]" … (position > point regardé)
import { mkdirSync } from 'node:fs';
import { open } from './lib.mjs';
const [dir, ...vues] = process.argv.slice(2); mkdirSync(dir, { recursive: true }); const { browser, page, errors } = await open({ gpu: 'nvidia', width: 1280, height: 720 });
await page.selectOption('#quality', 'haute'); await page.evaluate(() => { const K = window.krooven; K.film.on = true; K.film.start({ seed: 1, side: 'corsaires', difficulty: 'mousse', mode: 'continu' }); document.getElementById('hud').style.visibility = 'hidden'; });
for (const [i, v] of vues.entries()) {
  await page.evaluate((v) => { const K = window.krooven, [p, c, o] = v.split('>').map((x) => x.split(',').map(Number)); K.film.camera = (k) => { k.position.set(...p); k.lookAt(...c); k.fov = o?.[0] ?? 60; k.updateProjectionMatrix(); }; K.film.dessine(1 / 60, 0); K.film.dessine(1 / 60, 0); }, v);
  await page.screenshot({ path: `${dir}/${String(i).padStart(2, '0')}.jpg`, type: 'jpeg', quality: 92 });
}
console.log(errors.length ? errors.slice(0, 4) : 'aucune erreur'); await browser.close();
