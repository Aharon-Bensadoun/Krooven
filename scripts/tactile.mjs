// Joue au doigt sur un téléphone imité : pouce gauche sur le manche, pouce droit pour viser. Usage : node scripts/tactile.mjs [couche|debout|petit|tablette] [secondes] [continu|manches] [intel|nvidia]
import { open } from './lib.mjs';
const [forme = 'couche', sec = '20', mode = 'continu', gpu = 'nvidia'] = process.argv.slice(2);
const [width, height] = { couche: [844, 390], debout: [390, 844], petit: [667, 331], tablette: [1180, 820] }[forme];
const { browser, page, errors, loadMs } = await open({ width, height, gpu, phone: 2 });
const cdp = await page.context().newCDPSession(page), snap = (n) => page.screenshot({ path: `captures/tactile-${forme}-${n}.png` });
await snap('menu'); await page.tap(`label:has(input[value=${mode}])`); const debord = await page.evaluate(() => { const m = document.querySelector('#menu'), b = document.querySelector('#jouer').getBoundingClientRect(); return { 'menu à faire défiler (px)': m.scrollHeight - m.clientHeight, 'Jouer visible': b.bottom <= innerHeight && b.top >= 0 }; });
await page.tap('#jouer'); await page.waitForFunction(() => krooven.state === 'jeu'); await page.waitForTimeout(400);

// Doigts, en coordonnées de la scène ; convertis pour l'écran quand elle est couchée
const st = await page.evaluate(() => ({ w: krooven.stage.w, h: krooven.stage.h, turned: krooven.stage.turned })), dev = (p) => (st.turned ? { x: st.h - p.y, y: p.x } : { x: p.x, y: p.y });
const fingers = new Map(), send = (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [...fingers].map(([id, p]) => ({ ...dev(p), id, radiusX: 8, radiusY: 8, force: 1 })) });
const down = async (id, x, y) => { fingers.set(id, { x, y }); await send('touchStart'); }, move = async (id, x, y) => { fingers.set(id, { x, y }); await send('touchMove'); };
const up = async (id) => { if (!fingers.delete(id)) return; await send(fingers.size ? 'touchMove' : 'touchEnd'); };
const centre = (b) => page.evaluate((b) => { const r = document.querySelector(`[data-b=${b}]`).getBoundingClientRect(), [x, y] = krooven.stage.local(r.x + r.width / 2, r.y + r.height / 2); return { x, y }; }, b);
const tap = async (b, ms = 70) => { const c = await centre(b); await down(9, c.x, c.y); await page.waitForTimeout(ms); await up(9); };
const read = () => page.evaluate(() => {
  const k = krooven, s = k.sim, me = k.me, e = me.eye(); let best = null, near = null;
  for (const p of s.players) { if (p.team === me.team || !p.alive) continue; const h = p.eye(); h.y -= 0.3; const d = Math.hypot(h.x - e.x, h.y - e.y, h.z - e.z); if (!near || d < near.d) near = { d, ...h }; if (s.sees(e, h) && (!best || d < best.d)) best = { d, ...h }; }
  return { state: k.state, phase: s.phase, alive: me.alive, hp: me.hp, ammo: me.ammo, smokes: me.smokes, aim: me.aim, crouch: me.crouch, grounded: me.grounded, speed: me.speed, stick: Math.hypot(k.input.stick.x, k.input.stick.y), pos: { ...me.pos }, eye: e, yaw: k.input.yaw, pitch: k.input.pitch, zoom: k.input.zoom, target: best, near, kills: me.kills, deaths: me.deaths, fps: k.quality.fps, scale: k.quality.scale, rendu: `${k.renderer.domElement.width}x${k.renderer.domElement.height}` };
});
const ok = {}, wait = (ms) => page.waitForTimeout(ms), sx = 100, sy = st.h - 95;
await page.waitForFunction(() => krooven.sim.phase === 'live', null, { timeout: 8000 }); await wait(200); await snap('jeu');

// 1. Chaque commande, une par une
let a = await read(); await down(1, sx, sy); await move(1, sx, sy - 30); await move(1, sx, sy - 70); await wait(500); let b = await read(); ok[`manche : avance (${b.speed.toFixed(1)} m/s)`] = b.speed > 3;
await down(2, st.w * 0.62, st.h * 0.4); for (let i = 1; i <= 8; i++) await move(2, st.w * 0.62 + i * 12, st.h * 0.4); await wait(60); let c = await read(); ok['deux doigts : tourne en avançant'] = c.yaw < b.yaw - 0.2 && c.speed > 3; await snap('deux-doigts'); await up(2);
await up(1); await down(1, sx, sy); await move(1, sx, sy - 28); await wait(500); b = await read(); ok[`manche à mi-course : marche sans bruit (manche ${b.stick.toFixed(2)}, ${b.speed.toFixed(1)} m/s)`] = b.stick > 0.3 && b.stick < 0.7 && b.speed < 3.2; await up(1); await wait(500); ok['manche lâché : s’arrête'] = (await read()).speed < 0.3;
if ((await read()).alive) {
  const f = await centre('feu'); a = await read(); await down(3, f.x, f.y); await wait(150); await move(3, f.x - 25, f.y); await move(3, f.x - 50, f.y); await wait(250); b = await read(); await snap('tir'); await up(3); ok['bouton de tir : tire et vise'] = b.ammo < a.ammo && b.yaw > a.yaw + 0.08; await wait(200); a = await read(); await wait(200);
  await tap('visee'); await wait(350); await snap('visee'); ok['viser'] = (await read()).aim > 0.9; await tap('visee'); await tap('accroupi'); await wait(300); ok['s’accroupir'] = (await read()).crouch > 0.9; await tap('saut', 40); ok['sauter'] = !(await read()).grounded; await wait(700);
  await tap('recharge'); await wait(60); ok['recharger'] = await page.evaluate(() => krooven.me.reloadEnd > 0 || krooven.me.ammo === 30); await tap('fumee'); await wait(450); ok['fumigène'] = (await read()).smokes === 0;
}
await tap('scores'); await wait(120); ok['scores'] = await page.isVisible('.tableau'); await snap('scores'); await tap('scores');
await tap('pause'); await wait(150); ok['pause'] = (await read()).state === 'pause'; await snap('pause'); await page.tap('#reprendre'); await wait(300); ok['reprendre'] = (await read()).state === 'jeu';

// 2. Une vraie partie : le tir automatique fait feu, le robot ne touche jamais le bouton
const end = Date.now() + Number(sec) * 1000, k0 = (await read()).kills; let n = 0, stuck = 0, last = null, side = 1, taken = false;
const wrap = (v) => Math.atan2(Math.sin(v), Math.cos(v)); let lx = 0, ly = 0;
while (Date.now() < end) {
  const s = await read(); n++; if (s.state !== 'jeu') break;
  if (!s.alive) { await up(1); await up(2); if (!taken) { taken = true; await snap('mort'); } await wait(80); continue; }
  const g = s.target ?? s.near; if (!g) { await wait(50); continue; }
  if (!fingers.has(2)) { lx = st.w * 0.68; ly = st.h * 0.45; await down(2, lx, ly); }
  const dy = wrap(Math.atan2(-(g.x - s.eye.x), -(g.z - s.eye.z)) - s.yaw), dp = s.target ? Math.atan2(g.y - s.eye.y, Math.hypot(g.x - s.eye.x, g.z - s.eye.z)) - s.pitch : -s.pitch * 0.5;
  lx += Math.max(-45, Math.min(45, -dy / 0.0075)); ly += Math.max(-25, Math.min(25, -dp / 0.006)); await move(2, lx, ly); if (lx < st.w * 0.45 || lx > st.w - 8 || ly < 8 || ly > st.h - 8) await up(2);
  if (last && Math.hypot(s.pos.x - last.x, s.pos.z - last.z) < 0.03 && !s.target) stuck++; else stuck = Math.max(0, stuck - 1); last = s.pos; if (stuck > 5) { side = -side; stuck = -12; }
  if (!fingers.has(1)) await down(1, sx, sy); await move(1, sx + (stuck < 0 ? side * 60 : 0), s.target && s.target.d < 25 ? sy : sy - 60);
  if (s.target && s.ammo < 28) await snap('combat');
}
await up(2); await up(1); const s = await read();
console.log(forme, `${width}x${height}`, st.turned ? 'scène couchée' : 'scène droite', '| prêt en', loadMs, 'ms |', debord); for (const [k, v] of Object.entries(ok)) console.log(v ? '  oui ' : '  NON ', k);
console.log('partie :', n, 'gestes | éliminations', s.kills - k0, '| morts', s.deaths, '|', s.fps.toFixed(0), 'i/s | image', s.rendu, 'finesse', s.scale.toFixed(2)); console.log(errors.length ? 'ERREURS\n' + [...new Set(errors)].slice(0, 6).join('\n') : 'aucune erreur');
await browser.close();
