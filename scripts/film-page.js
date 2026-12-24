// Dans la page : un pilote qui joue vraiment (mêmes commandes qu'au clavier et à la souris), et un magnétoscope de ses commandes.
window.studio = (() => {
  const K = window.krooven, DT = 1 / 64, B = { Fire: 0, Aim: 32 }, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), cl = (v, a, b) => Math.min(b, Math.max(a, v));
  document.head.insertAdjacentHTML('beforeend', '<style>body.sans-hud #hud{visibility:hidden}</style>');
  let Btn, recoilAt; const ready = Promise.all([import('/src/sim/types.ts'), import('/src/sim/weapon.ts')]).then(([a, b]) => { Btn = a.Btn; recoilAt = b.recoilAt; });
  // --- Pilote ---
  function pilote(o) {
    let way = 0, yaw = 0, pitch = 0, vy = 0, vp = 0, tgt = -1, since = 0, burst = 0, rest = 0, strafe = 1, flip = 0, n = 0, stuck = 0, lx = 0, lz = 0, wander = 0;
    const seen = (e) => { const me = K.me, a = { x: me.pos.x, y: me.eyeY, z: me.pos.z }; return K.level.clear(a, { x: e.pos.x, y: e.pos.y + 1.25, z: e.pos.z }); };
    return {
      get way() { return way; },
      reset() { yaw = K.me.yaw; pitch = 0; vy = vp = 0; tgt = -1; let b = 1e9; o.route.forEach((p, i) => { const d = Math.hypot(p[0] - K.me.pos.x, p[1] - K.me.pos.z); if (d < b) { b = d; way = i; } }); },
      step() {
        const me = K.me, sim = K.sim, t = sim.time; n++;
        if (!me.alive) return { yaw, pitch, fwd: 0, side: 0, buttons: 0 };
        // Cible : la plus proche visible devant soi
        const foes = sim.players.filter((e) => e.alive && e.team !== me.team && t > e.safeUntil).map((e) => ({ e, d: Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z), a: Math.abs(wrap(Math.atan2(me.pos.x - e.pos.x, me.pos.z - e.pos.z) - yaw)) })).filter((f) => f.d < 48 && (f.a < 0.95 || f.d < 9) && seen(f.e)).sort((a, b) => a.d + a.a * 14 - b.d - b.a * 14);
        const cur = foes.find((f) => f.e.id === tgt) ?? foes[0]; if (!cur) tgt = -1; else if (cur.e.id !== tgt) { tgt = cur.e.id; since = t; burst = 0; rest = 0; }
        // Chemin
        let wp = o.route[way % o.route.length]; if (Math.hypot(wp[0] - me.pos.x, wp[1] - me.pos.z) < 1.3) wp = o.route[++way % o.route.length];
        let dx = wp[0] - me.pos.x, dz = wp[1] - me.pos.z; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
        // Regard
        let wantY, wantP, w, buttons = 0; wander += DT;
        const rec = recoilAt(me.recoil);
        if (cur && t - since > 0.08) {
          const head = cur.d < 26 && burst < 4, h = cur.e.pos.y + (cur.e.crouch > 0.5 ? (head ? 1.12 : 0.8) : head ? 1.6 : 1.25), lead = 0.05;
          wantY = Math.atan2(me.pos.x - cur.e.pos.x - cur.e.vel.x * lead, me.pos.z - cur.e.pos.z - cur.e.vel.z * lead) - rec.yaw; wantP = Math.atan2(h - me.eyeY, cur.d) - rec.pitch; w = 16;
        } else { const nx = o.route[(way + 1) % o.route.length], k = cl(1 - dl / 7, 0, 1) * 0.8, ax = wp[0] + (nx[0] - wp[0]) * k, az = wp[1] + (nx[1] - wp[1]) * k; wantY = Math.atan2(me.pos.x - ax, me.pos.z - az) + Math.sin(wander * 0.9) * 0.1; wantP = -0.02 + Math.sin(wander * 0.6) * 0.015; w = 4.5; }
        const ey = wrap(wantY - yaw), ep = wantP - pitch; vy += (w * w * ey - 2 * w * vy) * DT; vp += (w * w * ep - 2 * w * vp) * DT; vy = cl(vy, -7, 7); yaw += vy * DT; pitch = cl(pitch + vp * DT, -1.2, 1.2);
        let mx = dx, mz = dz, speed = 1;
        if (cur) {
          const zoom = o.zoom === 'toujours' || (o.zoom === 'loin' && cur.d > 9); if (zoom) buttons |= Btn.Aim;
          const err = Math.hypot(wrap(yaw + rec.yaw - Math.atan2(me.pos.x - cur.e.pos.x, me.pos.z - cur.e.pos.z)), 0), ok = err < Math.atan(0.3 / cur.d) && (!zoom || me.aim > 0.8);
          if (ok && t > rest && me.reloadEnd <= 0 && t - since > 0.16) { buttons |= Btn.Fire; if (me.lastShot >= t - DT * 1.5) burst++; if (burst > (cur.d > 18 ? 6 : 10)) { burst = 0; rest = t + 0.18; } }
          if (t > flip) { flip = t + 0.55 + ((n * 7919) % 100) / 160; strafe = -strafe; }
          const rx = Math.cos(yaw), rz = -Math.sin(yaw), f = cur.d > 14 ? 0.55 : 0; mx = rx * strafe + dx * f; mz = rz * strafe + dz * f; speed = zoom ? 0.55 : cur.d > 6 ? 0.28 : 0.6;
        } else if ((me.ammo < 12 || (o.recharge && me.ammo < 24)) && me.reloadEnd <= 0 && t - since > 0.5) buttons |= Btn.Reload;
        // Bloqué ? on saute
        if (n % 24 === 0) { stuck = !cur && Math.hypot(me.pos.x - lx, me.pos.z - lz) < 0.35 ? stuck + 1 : 0; lx = me.pos.x; lz = me.pos.z; if (stuck > 1) buttons |= Btn.Jump; if (stuck > 6) { way++; stuck = 0; } }
        const s = Math.sin(yaw), c = Math.cos(yaw), ml = Math.hypot(mx, mz) || 1; mx = (mx / ml) * speed; mz = (mz / ml) * speed;
        return { yaw, pitch, fwd: -s * mx - c * mz, side: c * mx - s * mz, buttons };
      },
    };
  }
  /** Distance dégagée devant les yeux, en moyenne sur trois directions. */
  const vue = (m) => { let s = 0; for (const a of [-0.35, 0, 0.35]) { const h = K.level.raycast({ x: m.pos.x, y: m.eyeY, z: m.pos.z }, { x: -Math.sin(m.yaw + a), y: 0, z: -Math.cos(m.yaw + a) }, 30); s += h ? h.t : 30; } return Math.round(s / 3); };
  /** Joue une partie sans l'afficher et note tout : commandes, éliminations, position. */
  async function joue(o, sec) {
    await ready; K.film.on = true; K.film.start(o); const p = pilote(o), cmds = [], notes = [], trace = []; p.reset(); let was = true;
    K.input.sample = () => { if (K.me.alive && !was) p.reset(); was = K.me.alive; const c = p.step(); cmds.push(c); return c; };
    const n = Math.round(sec * 64); for (let i = 0; i < n; i++) {
      K.film.tick(true); const me = K.me; if (i % 8 === 0) trace.push([+me.pos.x.toFixed(1), +me.pos.z.toFixed(1), +me.speed.toFixed(1), me.alive ? me.hp : 0, vue(me)]);
      for (const e of K.sim.events) if (e.t === 'kill' && (e.by === me.id || e.id === me.id)) notes.push({ i, quoi: e.id === me.id ? 'mort' : 'tue', tete: e.head, d: +Math.hypot(K.sim.players[e.by].pos.x - K.sim.players[e.id].pos.x, K.sim.players[e.by].pos.z - K.sim.players[e.id].pos.z).toFixed(1), x: +me.pos.x.toFixed(1), z: +me.pos.z.toFixed(1) }); else if (e.t === 'reload' && e.id === me.id) notes.push({ i, quoi: 'recharge' });
      if (K.sim.phase === 'over') break;
    }
    return { o, cmds, notes, trace };
  }
  // --- Magnétoscope ---
  let tape = null, k = 0, acc = 0, log = [], vt = 0, allure = 1; const last = { yaw: 0, pitch: 0 };
  /** Rejoue la bande jusqu'à l'instant « de » (en pas), sans afficher. */
  async function cale(b, de) {
    await ready; K.film.on = true; tape = b; k = 0; acc = 0; K.film.camera = null; K.film.start(b.o); K.input.sample = () => tape.cmds[k++] ?? tape.cmds.at(-1);
    while (k < de - 100) K.film.tick(true);
    while (k < de) { K.film.tick(true); const c = tape.cmds[k - 1]; if (K.me.alive) { K.input.yaw = last.yaw = c.yaw; K.input.pitch = last.pitch = c.pitch; } K.film.dessine(DT, 1); } // élan : l'arme, les fumées et la vue sont en place à la première image
    vt = 0; log = [];
  }
  const S = K.sound; // les sons sont notés, puis mixés à part
  S.ui = (n, gain = 1, rate = 1, delay = 0, wet = 0) => log.push({ t: vt + delay / allure, n: S.pick(n), gain: gain * S.trim(n), rate, wet, v: allure });
  S.at = (n, p, gain = 1, rate = 1, muffled = false, ref = 4, delay = 0) => { const c = K.camera, d = Math.hypot(p.x - c.position.x, p.y - c.position.y, p.z - c.position.z); if (d < 130) log.push({ t: vt + delay / allure, n: S.pick(n), gain: gain * S.trim(n), rate, v: allure, muffled, ref, d, a: Math.atan2(p.x - c.position.x, -(p.z - c.position.z)) + c.rotation.y }); };
  S.setListener = (p) => { S.listener = { ...p }; };
  const out = document.createElement('canvas'), ctx = out.getContext('2d', { alpha: false }), N = 8;
  /** Une image de film : huit poses pendant l'ouverture de l'obturateur, moyennées (flou de mouvement naturel). */
  function image(v, cam, hud) {
    if (!out.isConnected) { const g = K.renderer.domElement; out.width = 1920; out.height = 1080; out.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:1'; g.after(out); document.getElementById('hud')?.style.setProperty('z-index', '2'); }
    const dt = (1 / 60) * v; allure = v; document.body.classList.toggle('sans-hud', !hud); K.film.camera = cam ?? null;
    for (let s = 0; s < N; s++) {
      const h = s === 0 ? dt * (1 - (N - 1) / 16) : dt / 16; acc += h; while (acc >= DT) { K.film.tick(true); acc -= DT; }
      const a = acc / DT, q = tape.cmds[Math.max(0, k - 2)], r = tape.cmds[Math.max(0, k - 1)]; if (K.me.alive) { const y = q.yaw + wrap(r.yaw - q.yaw) * a, p = q.pitch + (r.pitch - q.pitch) * a; K.input.mx = -wrap(y - last.yaw) / 0.0011; K.input.my = -(p - last.pitch) / 0.0011; K.input.yaw = last.yaw = y; K.input.pitch = last.pitch = p; }
      K.film.dessine(h, a); ctx.globalAlpha = 1 / (s + 1); ctx.drawImage(K.renderer.domElement, 0, 0, 1920, 1080);
    }
    vt += 1 / 60;
  }
  return { joue, cale, image, get log() { return log; }, get temps() { return k; }, moi: () => ({ x: K.me.pos.x, y: K.me.pos.y, z: K.me.pos.z, yaw: K.me.yaw, vivant: K.me.alive }) };
})();
