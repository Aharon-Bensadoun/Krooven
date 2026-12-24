// Joue pour de vrai (souris et clavier) et prend des captures. Usage : node scripts/play.mjs [secondes] [camp] [niveau] [gpu] [continu|manches]
// Avec SONS=1, enregistre ce que le joueur entend dans captures/sons/partie.wav et compte les sons joués.
// En continu, le score saute près du but à mi-temps, pour voir aussi la fin de partie.
import { mkdirSync, writeFileSync } from 'node:fs';
import { open } from './lib.mjs';
const [sec = '40', side = 'vigie', level = 'matelot', gpu, mode = 'manches'] = process.argv.slice(2);
const W = 1600, H = 900;
const { browser, page, errors, loadMs, gpuName } = await open({ width: W, height: H, gpu });
await page.check(`input[value=${side}]`, { force: true }); await page.check(`input[value=${level}]`, { force: true });
await page.check(`input[value=${mode}]`, { force: true }); await page.click('#jouer'); await page.waitForTimeout(500);
const lock = await page.evaluate(() => ({ locked: document.pointerLockElement?.id ?? null, state: krooven.state, side: krooven.sim.sideOf(0) }));
console.log({ loadMs, gpuName, ...lock });
if (process.env.SONS) await page.waitForFunction(() => krooven.sound.out);
if (process.env.SONS) await page.evaluate(() => {
  const S = krooven.sound, c = S.out.context, t = c.createScriptProcessor(4096, 2, 2), e = (window.ecoute = { blocs: [], compte: {}, rate: c.sampleRate }), pick = S.pick.bind(S);
  S.pick = (n) => { e.compte[n] = (e.compte[n] ?? 0) + 1; return pick(n); };
  t.onaudioprocess = (v) => { const g = v.inputBuffer.getChannelData(0), d = v.inputBuffer.getChannelData(1), b = new Int16Array(g.length * 2); for (let i = 0; i < g.length; i++) { b[i * 2] = Math.max(-1, Math.min(1, g[i])) * 32767; b[i * 2 + 1] = Math.max(-1, Math.min(1, d[i])) * 32767; } e.blocs.push(b); };
  S.out.connect(t).connect(c.destination);
});

let mx = W / 2, my = H / 2; await page.mouse.move(mx, my);
/** Tourne la vue de (dx, dy) pixels de souris ; se recentre par un saut que le jeu ignore. */
async function turn(dx, dy) {
  dx = Math.max(-500, Math.min(500, dx)); dy = Math.max(-300, Math.min(300, dy));
  if (mx + dx < 40 || mx + dx > W - 40 || my + dy < 40 || my + dy > H - 40) { const far = mx < W / 2 ? W - 45 : 45; await page.mouse.move(far, H / 2); mx = far; my = H / 2; }
  mx += dx; my += dy; await page.mouse.move(mx, my);
}
const read = () => page.evaluate(() => {
  const k = krooven, s = k.sim, me = k.me, e = me.eye();
  let best = null;
  for (const p of s.players) {
    if (p.team === me.team || !p.alive) continue;
    const h = p.eye(); h.y -= 0.25; const d = Math.hypot(h.x - e.x, h.y - e.y, h.z - e.z);
    if (k.level.clear(e, h) && (!best || d < best.d)) best = { d, x: h.x, y: h.y, z: h.z };
  }
  const near = s.players.filter((p) => p.team !== me.team && p.alive).sort((a, b) => Math.hypot(a.pos.x - e.x, a.pos.z - e.z) - Math.hypot(b.pos.x - e.x, b.pos.z - e.z))[0];
  return { smokes: me.smokes, clouds: s.smoke.clouds.length, phase: s.phase, round: s.round, score: [...s.score], alive: me.alive, hp: me.hp, ammo: me.ammo, pos: { ...me.pos }, eye: e, zoom: k.input.zoom, yaw: k.input.yaw, pitch: k.input.pitch, target: best, goal: near ? { ...near.pos } : null, kills: me.kills, deaths: me.deaths, state: k.state, fps: k.quality.fps, scale: k.quality.scale };
});
const keys = new Set();
const key = async (c, on) => { if (on && !keys.has(c)) { keys.add(c); await page.keyboard.down(c); } else if (!on && keys.has(c)) { keys.delete(c); await page.keyboard.up(c); } };
let aimed = false; const aim = async (on) => { if (on !== aimed) { aimed = on; await (on ? page.mouse.down({ button: 'right' }) : page.mouse.up({ button: 'right' })); } };
let firing = false; const fire = async (on) => { if (on !== firing) { firing = on; await (on ? page.mouse.down() : page.mouse.up()); } };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const end = Date.now() + Number(sec) * 1000, shots = new Set(), log = []; let n = 0, lastRound = 0, leap = false, stuck = 0, lastPos = null, strafe = 'KeyD';
const snap = async (name) => { if (shots.has(name)) return; shots.add(name); await page.screenshot({ path: `captures/jeu-${name}.png` }); };
while (Date.now() < end) {
  const s = await read(); n++;
  if (s.round !== lastRound) { lastRound = s.round; log.push(`manche ${s.round} score ${s.score} éliminations ${s.kills} morts ${s.deaths} ${s.fps.toFixed(0)} i/s finesse ${s.scale.toFixed(2)}`); }
  if (s.phase === 'over') { await page.waitForTimeout(800); await page.screenshot({ path: 'captures/jeu-fin.png' }); log.push(`FIN ${s.score} état ${s.state}`); break; }
  if (s.phase === 'freeze') { await snap('debut'); }
  if (mode === 'continu' && !leap && Date.now() > end - Number(sec) * 500) { leap = true; log.push(`mi-temps ${s.score} éliminations ${s.kills} morts ${s.deaths} ${s.fps.toFixed(0)} i/s`); await page.evaluate(() => { krooven.sim.score = [44, 44]; }); }
  if (!s.alive) { await fire(false); await aim(false); for (const k of ['KeyW', 'KeyA', 'KeyD']) await key(k, false); await snap('mort'); await key('Space', true); await page.waitForTimeout(150); await snap('spectateur'); continue; }
  await key('Space', false);
  const g = s.target ?? (s.goal ? { x: s.goal.x, y: s.eye.y, z: s.goal.z } : null); if (!g) { await page.waitForTimeout(60); continue; }
  const dy = wrap(Math.atan2(-(g.x - s.eye.x), -(g.z - s.eye.z)) - s.yaw), dp = Math.atan2(g.y - s.eye.y, Math.hypot(g.x - s.eye.x, g.z - s.eye.z)) - s.pitch;
  await turn(-dy / 0.0011 / s.zoom * (s.target ? 0.75 : 0.35), -dp / 0.0011 / s.zoom * 0.75);
  await aim(!!s.target && s.target.d > 9);
  await fire(!!s.target && Math.abs(dy) < 0.05 && s.ammo > 0);
  if (firing) { await snap('tir'); if (aimed && s.zoom < 0.7) await snap('visee'); if (n % 3 === 0) await snap('tir2'); }
  if (s.ammo === 0) await snap('recharge');
  await key('KeyW', !s.target);
  // Un fumigène par vie, lancé quand personne n'est en vue
  if (!s.target && s.phase === 'live' && s.smokes > 0 && n % 12 === 0) { await page.keyboard.press('KeyG'); await page.waitForTimeout(150); await snap('fumigene'); }
  if (s.clouds > 0) await snap('fumee');
  if (lastPos && Math.hypot(s.pos.x - lastPos.x, s.pos.z - lastPos.z) < 0.02 && !s.target && s.phase === 'live') stuck++; else stuck = Math.max(0, stuck - 1);
  if (stuck > 4) { strafe = strafe === 'KeyD' ? 'KeyA' : 'KeyD'; await key('KeyA', strafe === 'KeyA'); await key('KeyD', strafe === 'KeyD'); await page.keyboard.press('Space'); stuck = -14; } else if (stuck === 0) { await key('KeyA', false); await key('KeyD', false); }
  lastPos = s.pos;
}
await page.keyboard.down('Tab'); await page.waitForTimeout(120); await page.screenshot({ path: 'captures/jeu-scores.png' }); await page.keyboard.up('Tab');
const last = await read();
console.log(log.join('\n')); console.log('boucles de jeu du robot :', n, '| vie', last.hp, '| score', last.score, '| éliminations', last.kills, '| morts', last.deaths, '|', last.fps.toFixed(0), 'i/s');
console.log(errors.length ? `ERREURS (${errors.length})\n` + [...new Set(errors)].slice(0, 10).join('\n') : 'aucune erreur');
if (process.env.SONS) {
  const { compte, rate, data } = await page.evaluate(() => { const e = window.ecoute, n = e.blocs.reduce((s, b) => s + b.length, 0), a = new Int16Array(n); let o = 0; for (const b of e.blocs) { a.set(b, o); o += b.length; } const u = new Uint8Array(a.buffer); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return { compte: e.compte, rate: e.rate, data: btoa(s) }; });
  const d = Buffer.from(data, 'base64'), h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + d.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(d.length, 40);
  mkdirSync('captures/sons', { recursive: true }); writeFileSync('captures/sons/partie.wav', Buffer.concat([h, d])); console.log('sons joués :', Object.entries(compte).sort((a, b) => b[1] - a[1]).map(([n, k]) => `${n} ${k}`).join(', '));
}
await browser.close();
