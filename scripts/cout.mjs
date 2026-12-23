// Ce que coûte chaque élément du décor : on les masque tour à tour dans la même partie. node scripts/cout.mjs [intel|nvidia]
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ gpu: process.argv[2] ?? 'intel', vsync: false }); await page.selectOption('#quality', 'haute'); await page.click('#jouer'); await page.waitForTimeout(2500);
const r = await page.evaluate(async () => {
  const K = window.krooven, G = K.scenery.group.children, R = K.renderer, tris = (m) => (m.geometry?.index?.count ?? m.geometry?.attributes?.position?.count ?? 0) / 3;
  const parts = { props: [], fin: K.scenery.fine, barques: K.scenery.boats.map((b) => b.mesh), ...Object.fromEntries(K.scenery.life.group.children.map((o, i) => ['vie' + i + o.type, [o]])), rien2: [] }; for (const m of G) if (m.isMesh && m.material.customProgramCacheKey?.() === 'krooven-r') parts.props.push(m);
  K.quality.scale = 1; const cas = { tout: [], ...parts }, out = {}, wait = (ms) => new Promise((ok) => setTimeout(ok, ms)); for (const k in cas) out[k] = [];
  for (let tour = 0; tour < 5; tour++) for (const k in cas) {
    const old = cas[k].map((m) => m.layers.mask); cas[k].forEach((m) => m.traverse((o) => o.layers.disable(0))); await wait(120);
    const f0 = K.stats.frames, t0 = performance.now(); await wait(1500); out[k].push((performance.now() - t0) / (K.stats.frames - f0)); cas[k].forEach((m) => m.traverse((o) => o.layers.enable(0)));
  }
  const med = (a) => a.sort((x, y) => x - y)[a.length >> 1]; return Object.fromEntries(Object.entries(out).map(([k, a]) => [k, { ms: +med(a).toFixed(1), triangles: Math.round(cas[k].reduce((s, m) => { m.traverse((o) => { s += tris(o); }); return s; }, 0)) }]));
});
console.table(r); console.log(errors.length ? errors.slice(0, 3) : 'aucune erreur'); await browser.close();
