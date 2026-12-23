// Cherche de belles prises puis les filme image par image. Tout est joué par le vrai moteur du jeu.
//   node scripts/film.mjs cherche <route> <camp> <zoom: loin|toujours|non> <graine de départ> <nombre> [secondes]
//   node scripts/film.mjs tourne <plan.json>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { open } from './lib.mjs';
export const ROUTES = {
  quai: [[-30, -22], [-16, -21], [-3, -20.4], [6, -22.6], [14, -21.8], [16, -18], [9, -16.4], [2, -16.6], [-6, -17.5], [-16, -15.7], [-27, -18]],
  rue: [[-28, -1], [-16, 0.5], [-7, 3], [-0.5, 2.6], [1.4, -1.5], [9, 0.5], [15, 1], [12, -8], [12, -13], [2, -17], [-10, -15.5], [-10, -6], [-16, 0]],
  halle: [[-34, 17], [-24, 21], [-15, 23], [-6, 19], [0, 18], [7, 24.8], [14, 24.8], [20, 22], [24, 18.6], [30, 24], [33, 16], [14, 16], [7, 17.5], [-4, 18.4], [-12, 23]],
  est: [[36, 0], [31.5, 0.8], [30, 9], [35, 16], [30, 24.8], [22, 25], [16, 21.4], [12, 24.8], [4, 23.5], [-5, 18], [5, 17.6], [14, 17.6], [14, 8], [23, 0], [32, 1]],
  estquai: [[36, -6], [36, -14], [30.4, -14.8], [17, -14], [15, -21.8], [8, -22.4], [1.8, -20.4], [-8, -20.5], [-20, -22], [-8, -17], [4, -16.5], [16, -17.5], [30, -16]],
};
const [mode, ...a] = process.argv.slice(2);
async function page() { const p = await open({ gpu: 'nvidia', query: 'test' }); await p.page.selectOption('#quality', 'haute'); await p.page.addScriptTag({ path: 'scripts/film-page.js' }); return p; }

if (mode === 'cherche') {
  const [route, side, zoom, g0, nb, sec = '45'] = a, M = 3; mkdirSync('captures/film/bandes', { recursive: true });
  const seeds = Array.from({ length: +nb }, (_, i) => +g0 + i), all = [], tot = [];
  await Promise.all(Array.from({ length: M }, async () => {
    const { browser, page: p } = await page();
    while (seeds.length) {
      const seed = seeds.shift(), b = await p.evaluate(([o, s]) => studio.joue(o, s), [{ seed, side, difficulty: 'mousse', mode: 'continu', route: ROUTES[route], zoom: zoom === 'non' ? '' : zoom }, +sec]);
      writeFileSync(`captures/film/bandes/${route}-${side}-${zoom}-${seed}.json`, JSON.stringify(b));
      tot.push([seed, b.notes.filter((n) => n.quoi === 'tue').length, b.notes.filter((n) => n.quoi === 'mort').length].join(':'));
      // Meilleures fenêtres de 5 s : beaucoup d'éliminations, joueur vivant tout du long
      const T = b.notes.filter((n) => n.quoi === 'tue'), D = b.notes.filter((n) => n.quoi === 'mort').map((n) => n.i);
      for (const t of T) { const de = t.i - 80, fin = de + 320, k = T.filter((x) => x.i >= t.i && x.i < fin - 30); if (de < 100 || D.some((d) => d > de - 20 && d < fin)) continue; all.push({ seed, de, tues: k.length, tetes: k.filter((x) => x.tete).length, quand: k.map((x) => +((x.i - de) / 64).toFixed(1)).join(' '), dist: k.map((x) => x.d).join(' '), vue: Math.min(...b.trace.slice(de >> 3, (k.at(-1).i + 8) >> 3).map((q) => q[4])), vie: b.trace[Math.floor((k.at(-1).i + 20) / 8)]?.[3], ou: `${k[0].x},${k[0].z}`, fin: +((k.at(-1).i - de) / 64).toFixed(1) }); }
    }
    await browser.close();
  }));
  const note = (x) => x.tues * 2 + x.tetes + Math.min(x.vie, 70) / 25 + Math.min(x.vue, 12) / 5; all.sort((x, y) => note(y) - note(x)); console.log('graine:éliminations:morts', tot.join(' ')); console.table(all.slice(0, 14)); process.exit(0);
}
if (mode === 'sons') { // les vrais sons du jeu, pour le mixage
  const { browser, page: p } = await page(), dir = 'captures/film/sons'; mkdirSync(dir, { recursive: true });
  const L = await p.evaluate(async () => { const S = window.krooven.sound; await S.prepare(); const b64 = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }; return [...Object.entries(S.buf).map(([n, b]) => [n, b64(b.getChannelData(0))]), ['salle-g', b64(S.reverb.getChannelData(0))], ['salle-d', b64(S.reverb.getChannelData(1))]]; });
  for (const [n, d] of L) writeFileSync(`${dir}/${n}.f32`, Buffer.from(d, 'base64')); console.log(L.length, 'sons'); await browser.close(); process.exit(0);
}
if (mode === 'tourne') {
  const plans = JSON.parse(readFileSync(a[0], 'utf8')).filter((p) => !a[1] || a[1].split(',').includes(p.nom)); const cam = readFileSync('scripts/film-cameras.js', 'utf8');
  await Promise.all(Array.from({ length: 3 }, async () => { while (plans.length) { const pl = plans.shift();
    const dir = `captures/film/${pl.nom}`; mkdirSync(dir, { recursive: true }); const { browser, page: p, errors } = await page(); await p.addScriptTag({ content: cam }); const cdp = await p.context().newCDPSession(p);
    await p.evaluate(([b, de]) => studio.cale(b, de), [JSON.parse(readFileSync(`captures/film/bandes/${pl.bande}.json`, 'utf8')), pl.de]);
    const n = Math.round(pl.sec * 60), pas = +(a[2] ?? 1);
    for (let i = 0; i < n; i++) {
      await p.evaluate(([pl, i, n]) => { const c = pl.camera ? cameras[pl.camera] : null, v = pl.ralenti ? cameras.vitesse(pl.ralenti, i / 60) : pl.vitesse ?? 1; studio.image(v, c && ((k, dt) => c(k, i / 60, i / n, dt, pl)), pl.hud ?? !c); }, [pl, i, n]);
      if (i % pas === 0) { const s = await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true }); writeFileSync(`${dir}/${String(i).padStart(4, '0')}.jpg`, Buffer.from(s.data, 'base64')); }
    }
    writeFileSync(`${dir}/sons.json`, JSON.stringify(await p.evaluate(() => studio.log))); console.log(pl.nom, n, 'images', errors.length ? errors.slice(0, 2) : 'aucune erreur'); await browser.close();
  } }));
  process.exit(0);
}
