// Où part le temps de calcul sur un téléphone imité (processeur ralenti 4 fois). Usage : node scripts/profil-tel.mjs
import { open } from './lib.mjs';
const { browser, page } = await open({ gpu: 'intel', width: 844, height: 390, phone: 3 }), cdp = await page.context().newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 }); await page.tap('#jouer'); await page.waitForTimeout(4000);
await page.evaluate(() => { let i = 0; setInterval(() => { const k = krooven; k.sim.smoke.toss(k.me.eye(), k.input.yaw + [0, 0.7, -0.7][i++ % 3], 0.1, { x: 0, y: 0, z: 0 }); }, 3000); });
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); const f0 = await page.evaluate(() => krooven.stats.frames); await cdp.send('Profiler.start'); await page.waitForTimeout(12000);
const { profile } = await cdp.send('Profiler.stop'), frames = (await page.evaluate(() => krooven.stats.frames)) - f0, by = new Map(profile.nodes.map((n) => [n.id, n])), self = new Map(), parent = new Map();
for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
const name = (n) => `${n.callFrame.functionName || '(anonyme)'} ${n.callFrame.url.split('/').pop().split('?')[0]}:${n.callFrame.lineNumber + 1}`, total = new Map();
profile.samples.forEach((id, i) => { const dt = profile.timeDeltas[i] / 1000, seen = new Set(); self.set(name(by.get(id)), (self.get(name(by.get(id))) ?? 0) + dt); for (let k = id; k !== undefined; k = parent.get(k)) { const m = name(by.get(k)); if (!seen.has(m)) { seen.add(m); total.set(m, (total.get(m) ?? 0) + dt); } } });
const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${(v / frames).toFixed(2).padStart(6)} ms  ${k}`).join('\n');
console.log(frames, 'images\n— propre\n' + top(self, 22) + '\n— total\n' + top(total, 34)); await browser.close();
