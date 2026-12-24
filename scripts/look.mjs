// Captures de points de vue fixes. Usage : node scripts/look.mjs [nom=x,y,z,lacet°,tangage° ...]
import { open } from './lib.mjs';
const { browser, page, errors, loadMs, gpuName } = await open({ width: 1600, height: 900, gpu: process.env.PUCE ?? 'nvidia' });
console.log({ loadMs, gpuName });
const views = process.argv.slice(2);
if (!views.length) { await page.waitForTimeout(1200); await page.screenshot({ path: 'captures/menu.png' }); }
for (const v of views) {
  const [name, c] = v.split('='), [x, y, z, yaw, pitch] = c.split(',').map(Number);
  await page.evaluate(([x, y, z, yaw, pitch]) => {
    const k = window.krooven, r = k.renderer; document.querySelector('#menu').hidden = true;
    k.camera.fov = 74; k.camera.position.set(x, y, z); k.camera.rotation.set(pitch * Math.PI / 180, yaw * Math.PI / 180, 0, 'YXZ'); k.camera.updateProjectionMatrix(); k.camera.updateMatrixWorld();
    let scene = k.scenery.group; while (scene.parent) scene = scene.parent;
    k.scenery.update(8, k.camera.position, 1, k.level.raycast(k.camera.position, { x: -0.8 / 1.0554, y: 0.52 / 1.0554, z: -0.45 / 1.0554 }, 60) === null); r.clear(); r.render(scene, k.camera);
    window.__shot = r.domElement.toDataURL('image/jpeg', 0.9);
  }, [x, y, z, yaw, pitch]);
  const data = await page.evaluate(() => window.__shot);
  (await import('node:fs')).writeFileSync(`captures/${name}.jpg`, Buffer.from(data.split(',')[1], 'base64'));
}
console.log(errors.length ? errors.slice(0, 12).join('\n') : 'aucune erreur');
await browser.close();
