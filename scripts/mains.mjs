// Gros plan des mains : hanche, visée et étapes du rechargement, sans attendre la partie. node scripts/mains.mjs [camp]
import { writeFileSync } from 'node:fs';
import { open } from './lib.mjs';
const side = process.argv[2] ?? 'vigie', { browser, page, errors } = await open({ width: 1200, height: 675, gpu: process.env.PUCE ?? 'nvidia' });
await page.check(`input[value=${side}]`, { force: true }); await page.click('#jouer'); await page.waitForTimeout(3600);
const shots = await page.evaluate(async () => {
  const k = krooven, out = {}, r = k.renderer, T = k.THREE;
  const upd = (o, n = 60) => { for (let i = 0; i < n; i++) k.vm.update({ dt: 1 / 60, mx: 0, my: 0, speed: 0, grounded: true, crouch: 0, aim: 0, reload: -1, aspect: 16 / 9, view: new T.Quaternion(), ambient: new T.Color(0.5, 0.5, 0.55), sunlit: true, ...o }); };
  for (const [n, o] of [['hanche', {}], ['visee', { aim: 1 }], ...[0.12, 0.3, 0.45, 0.61, 0.79, 0.93].map((x) => ['r' + x, { reload: x }])]) {
    upd(o); r.setPixelRatio(1); r.setSize(1200, 675, false); r.setRenderTarget(null); r.autoClear = false; r.setClearColor(0xb9b2a6, 1); r.clear(); r.render(k.vm.scene, k.vm.camera); out[n] = r.domElement.toDataURL('image/png');
  }
  return out;
});
for (const [n, d] of Object.entries(shots)) writeFileSync(`captures/mains-${side}-${n}.png`, Buffer.from(d.split(',')[1], 'base64'));
console.log(Object.keys(shots).join(' '), errors.length ? errors.slice(0, 5).join('\n') : 'aucune erreur'); await browser.close();
