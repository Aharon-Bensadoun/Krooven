// Coût graphique réel de chaque élément (attend la fin du calcul de la puce). Usage : node scripts/profil.mjs [intel|nvidia]
import { open } from './lib.mjs';
const gpu = process.argv[2] ?? 'intel';
for (const aa of ['1', '0']) {
  const { browser, page } = await open({ gpu, query: `test&aa=${aa}` });
  const out = await page.evaluate(() => {
    const k = krooven, r = k.renderer, gl = r.getContext(), px = new Uint8Array(4); let scene = k.scenery.group; while (scene.parent) scene = scene.parent;
    const cam = k.camera; cam.fov = 74; cam.position.set(-34, 1.7, -22); cam.rotation.set(-0.12, -Math.PI / 2, 0, 'YXZ'); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const time = (n = 24) => { const f = () => { r.clear(); r.render(scene, cam); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); }; f(); f(); const t = performance.now(); for (let i = 0; i < n; i++) f(); return +((performance.now() - t) / n).toFixed(2); };
    const res = {}; r.setPixelRatio(1); r.setSize(1920, 1080, false); res['tout, 1080p'] = time();
    const list = []; scene.traverse((o) => { if (o.isMesh || o.isPoints) list.push(o); });
    for (const o of list) { if (!o.visible) continue; o.visible = false; const t = time(10); o.visible = true; const d = +(res['tout, 1080p'] - t).toFixed(2); if (d > 0.25) res['sans ' + (o.name || o.material.name || o.material.type) + ' (' + (o.geometry.index?.count ?? o.geometry.attributes.position.count) + ')'] = -d; }
    r.setSize(1440, 810, false); res['tout, 75 %'] = time(); r.setSize(960, 540, false); res['tout, 50 %'] = time();
    return res;
  });
  console.log(`lissage ${aa === '1' ? 'oui' : 'non'}`, out); await browser.close();
}
