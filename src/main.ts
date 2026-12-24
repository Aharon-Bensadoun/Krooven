import './style.css';
import * as THREE from 'three';
import { footing } from './client/footing';
import { ASSIST, aid, nudge } from './client/assist';
import { Sound } from './client/audio';
import { Characters, type Pose } from './client/characters';
import { loadModels } from './client/models';
import { Effects } from './client/effects';
import { Hud, SIDE_NAME } from './client/hud';
import { Input } from './client/input';
import { grade } from './client/light';
import { loadSettings, Menu } from './client/menu';
import { Quality } from './client/quality';
import { Scenery, SUN_DIR } from './client/scenery';
import { SmokeView } from './client/smoke';
import { loadProps } from './client/props';
import { Stage } from './client/stage';
import { loadMaterials } from './client/textures';
import { Touch } from './client/touch';
import { Viewmodel } from './client/viewmodel';
import { Level } from './sim/level';
import { PORT_SALIN } from './sim/map';
import { clamp, DEG, lerp, wrapAngle } from './sim/math';
import { Nav } from './sim/nav';
import type { Player } from './sim/player';
import { DT, NONSTOP, Sim } from './sim/sim';
import { SMOKE } from './sim/smoke';
import { Btn, type Cmd, type Vec3 } from './sim/types';
import { KR7, recoilAt, spreadAngle } from './sim/weapon';
import { SUN } from './world/sky';

const params = new URLSearchParams(location.search);
const canvas = document.querySelector<HTMLCanvasElement>('#vue')!;
const hudEl = document.querySelector<HTMLElement>('#hud')!;
const menuEl = document.querySelector<HTMLElement>('#menu')!;
/** Téléphone ou tablette : un écran tactile, et ni souris ni pavé. */
const PHONE = navigator.maxTouchPoints > 0 && !matchMedia('(any-pointer: fine)').matches;
/** Part du recul suivie par la caméra ; le reste se lit dans le relèvement de l'arme. */
const VIEW_KICK = 0.6;

interface Snap { x: number; y: number; z: number; yaw: number; pitch: number; crouch: number; eye: number }
const snap = (p: Player): Snap => ({ x: p.pos.x, y: p.pos.y, z: p.pos.z, yaw: p.yaw, pitch: p.pitch, crouch: p.crouch, eye: p.eyeY });

async function boot() {
  menuEl.innerHTML = '<p class="chargement">Chargement du port…</p>';
  const settings = loadSettings(PHONE), light = PHONE || settings.quality === 'basse', stage = new Stage(document.querySelector<HTMLElement>('#scene')!);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: params.get('aa') !== '0', powerPreference: 'high-performance', stencil: true });
  grade(renderer);
  renderer.autoClear = false; renderer.info.autoReset = false;

  const [level, nav, bake, models, materials, props] = await Promise.all([
    Level.load(PORT_SALIN), Nav.load(PORT_SALIN),
    fetch('./bake/port-salin.bin').then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null)).catch(() => null),
    loadModels(light ? 1 : 4),
    loadMaterials(light ? 2 : 8),
    loadProps(light ? 1 : 4),
    document.fonts.load('400 30px "Saira Stencil One"').catch(() => null),
  ]);
  const quality = new Quality(renderer, settings.quality, stage, PHONE);
  const scenery = new Scenery(renderer, PORT_SALIN, bake, { shadow: light ? 2048 : 4096, materials, props });
  if (PHONE) scenery.reach = 28;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.06, 700);
  const chars = new Characters(scenery, models), fx = new Effects(), vm = new Viewmodel(scenery.skyEnv.texture, models);
  if (PHONE) chars.castReach = 14; // au téléphone, seules les ombres proches se voient vraiment
  chars.reaches = (x, y, z) => level.raycast({ x, y, z }, SUN, 60) === null;
  const smoke = new SmokeView(level, scenery, light ? 3 : 5);
  scene.add(scenery.group, chars.group, fx.group, smoke.group);
  const sound = new Sound(), input = new Input(canvas), hud = new Hud(hudEl, PORT_SALIN), menu = new Menu(menuEl, settings);
  const touch = new Touch(document.querySelector<HTMLElement>('#tactile')!, stage, input);
  sound.volume = settings.volume; sound.light = PHONE; input.sens = settings.sens; input.sensT = settings.sensT; input.tactile = menu.tactile = PHONE;
  // Ordinateur à écran tactile : on suit ce qui a servi à toucher « Jouer »
  document.addEventListener('pointerdown', (e) => { if (state !== 'jeu') input.tactile = menu.tactile = e.pointerType !== 'mouse'; }, true);

  let sim = attract(), me = sim.players[0];
  let state: 'accueil' | 'jeu' | 'pause' = 'accueil';
  let prev = sim.players.map(snap);
  let acc = 0, last = performance.now(), clock = 0;
  const deadAt = new Map<number, { t: number; x: number; z: number }>(), kick = new Array<number>(10).fill(0);
  let spec = -1, camY = 0, orbit = 2.2;
  let viewKickP = 0, viewKickY = 0, aim = 0;

  /** Partie de démonstration derrière le menu. */
  function attract() { return new Sim(level, nav, { difficulty: 'capitaine', side: 'corsaires', humans: [] }); }

  function newGame() {
    sim = new Sim(level, nav, { mode: settings.mode, difficulty: settings.difficulty, side: settings.side, humans: ['Vous'] });
    me = sim.players[0]; prev = sim.players.map(snap); acc = 0;
    hud.reset(); roundReset(); hudEl.hidden = false; announceRound();
  }
  function roundReset() {
    deadAt.clear(); fx.clear(); spec = -1; vm.equip(); vm.setSide(sim.sideOf(me.team));
    input.yaw = me.yaw; input.pitch = 0; camY = me.eyeY; viewKickP = viewKickY = 0; prev = sim.players.map(snap);
  }
  function announceRound() {
    const side = sim.sideOf(me.team);
    if (sim.nonstop) { hud.say('En continu', `Premier camp à ${NONSTOP.winAt} éliminations. À terre, on revient aussitôt.`, side, clock, 3.4); return; }
    hud.say(`Manche ${sim.round}`, side === 'corsaires' ? 'Vous attaquez. Éliminez la Vigie avant la fin du temps.' : 'Vous défendez. Tenez le port ou éliminez les Corsaires.', side, clock, 3.4);
  }

  async function enter(fresh: boolean) {
    if (input.tactile) {
      // Son et plein écran se demandent dans le geste même, avant toute attente
      const ready = sound.start(); input.locked = false; const full = input.enterTouch(settings.plein); await ready; if (fresh) newGame();
      state = 'jeu'; menu.hide(); hudEl.hidden = false; touch.show(true); layout(); await full; layout(); return;
    }
    await sound.start();
    if (fresh) newGame();
    state = 'jeu'; menu.hide(); hudEl.hidden = false; layout(); await input.enter(settings.plein);
  }
  /** Taille de l'image, couchée ou non, selon l'écran et le moment. */
  function layout() { const t = state === 'jeu' && input.tactile; stage.fit(t); hudEl.parentElement!.classList.toggle('au-doigt', t); hud.tactile = t; quality.apply(); }
  menu.onPlay = () => void enter(true);
  menu.onResume = () => void enter(false);
  menu.onChange = (s) => { sound.volume = s.volume; input.sens = s.sens; input.sensT = s.sensT; if (quality.mode !== s.quality) quality.setMode(s.quality); };
  input.onLockChange = (locked) => { if (!locked && state === 'jeu') { state = 'pause'; sound.suspend(); if (input.tactile) hudEl.hidden = true; touch.show(false); layout(); if (sim.phase === 'over') finish(); else menu.show('pause'); } else if (locked) sound.resume(); };
  touch.onPause = () => input.leave(); touch.onTap = () => { if (!me.alive && !sim.nonstop) nextSpec(1); };
  input.onLockFailed = () => { if (state === 'jeu') { state = 'pause'; menu.show('pause'); menu.note('Le navigateur n’a pas laissé le jeu prendre la souris. Attendez une seconde, puis cliquez sur Reprendre.'); } };
  function finish() {
    const mine = sim.score[me.team], other = sim.score[me.team === 0 ? 1 : 0];
    menu.show('fin', `${mine === other ? 'Égalité' : mine > other ? 'Victoire' : 'Défaite'}, ${sim.score[me.team]} à ${sim.score[me.team === 0 ? 1 : 0]}. Vous : ${me.kills} élimination${me.kills > 1 ? 's' : ''}, ${me.deaths} mort${me.deaths > 1 ? 's' : ''}.`);
  }
  document.addEventListener('mousedown', () => { if (state === 'jeu' && !input.tactile && !me.alive && !sim.nonstop) nextSpec(1); });
  window.addEventListener('beforeunload', (e) => { if (state === 'jeu' && !params.has('test')) e.preventDefault(); });
  window.addEventListener('resize', layout);
  function nextSpec(step: number) {
    const mates = sim.players.filter((p) => p.team === me.team && p.alive); if (!mates.length) { spec = -1; return; }
    const i = mates.findIndex((p) => p.id === spec); spec = mates[(i + step + mates.length) % mates.length].id;
  }

  const muffled = (p: Vec3) => !level.clear({ x: camera.position.x, y: camera.position.y, z: camera.position.z }, { x: p.x, y: p.y + 1.2, z: p.z });
  const under = (p: Vec3) => footing(level, scenery.noiseData, p);
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

  function handleEvents(playing: boolean) {
    const viewId = playing ? viewed().id : -1, fps = playing && me.alive;
    for (const e of sim.events) switch (e.t) {
      case 'shot': {
        const mine = fps && e.id === me.id, m = chars.muzzles[e.id];
        kick[e.id] = 1;
        if (mine) {
          vm.shot(); sound.shot(null);
          tmp.copy(vm.muzzle).applyQuaternion(camera.quaternion).add(camera.position); fx.tracer(tmp, e.to);
          tmp.set(0.17, -0.09, -0.36).applyQuaternion(camera.quaternion).add(camera.position); tmp2.set(1.7 + Math.random() * 0.6, 1.5 + Math.random() * 0.5, 0.1).applyQuaternion(camera.quaternion);
          fx.shell(tmp, tmp2, me.pos.y); sound.casing({ x: tmp.x + tmp2.x * 0.4, y: me.pos.y, z: tmp.z + tmp2.z * 0.4 });
        } else { fx.muzzle(m); fx.smoke(m); if (Math.random() < 0.75) fx.tracer(m, e.to); if (playing) { sound.shot(e.from, muffled(e.from)); if (e.id !== viewId) sound.whizz(e.from, e.to); } }
        if (e.hitWorld) {
          fx.impact(e.to, e.normal, e.mat, scenery.ambient(e.to.x, e.to.z, amb).g);
          if (playing) sound.impact(e.to, e.from, e.normal, e.mat);
        }
        break;
      }
      case 'hit':
        fx.hit(e.pos, e.dir, e.part === 'tete'); if (!playing) break;
        if (e.by === me.id) { hud.hitMark(false, e.part === 'tete'); sound.ui(e.part === 'tete' ? 'head' : 'hit', e.part === 'tete' ? 0.42 : 0.5); }
        if (e.id === me.id) { hud.hurt(e.from.x, e.from.z, e.dmg, clock); sound.ui('hurt', 0.7); buzz(28); }
        break;
      case 'kill': {
        deadAt.set(e.id, { t: sim.time, x: e.dir.x, z: e.dir.z }); if (!playing) break;
        const by = sim.players[e.by], v = sim.players[e.id];
        hud.kill(sim, by, v, e.head, me, clock); sound.at('fall', v.pos, 0.6, 1, v !== me && muffled(v.pos), 3, 0.42);
        if (by === me) { hud.hitMark(true, e.head); sound.ui('kill', 0.5); buzz(45); }
        if (v === me) { spec = by.id; hud.say('À terre', `${by.name}, à ${Math.round(Math.hypot(by.pos.x - v.pos.x, by.pos.z - v.pos.z))} m${e.head ? ', en pleine tête' : ''}`, null, clock, 2.6); killcamEnd = clock + (sim.nonstop ? 9 : 1.8); }
        else if (e.id === spec) nextSpec(1);
        break;
      }
      case 'spawn': {
        const p = sim.players[e.id]; prev[e.id] = snap(p); deadAt.delete(e.id);
        if (p !== me) break;
        spec = -1; vm.equip(); input.yaw = me.yaw; input.pitch = 0; camY = me.eyeY; viewKickP = viewKickY = 0; hud.quiet(); touch.calm();
        if (playing) sound.ui('bolt', 0.4);
        break;
      }
      case 'step': if (playing) sound.step(e.id === viewId ? null : e.pos, under(e.pos), e.id !== viewId && muffled(e.pos)); break;
      case 'jump': if (playing) { if (e.id === viewId) sound.ui('jump', 0.22); else sound.at('jump', e.pos, 0.6, 1, muffled(e.pos), 2.5); } break;
      case 'land': if (e.id === me.id) vm.landed(e.speed); if (playing) { sound.land(e.id === viewId ? null : e.pos, under(e.pos), e.speed, e.id !== viewId && muffled(e.pos)); } break;
      case 'reload': if (playing) sound.reload(e.id === viewId ? null : sim.players[e.id].pos); break;
      case 'empty': if (e.id === viewId) sound.ui('empty', 0.5); break;
      case 'toss': if (playing) { if (e.id === viewId) sound.ui('toss', 0.5); else sound.at('toss', e.pos, 0.8, 1, muffled(e.pos), 2.5); } break;
      case 'bounce': if (playing) sound.at('clink', e.pos, clamp(e.speed * 0.12, 0.15, 0.9), 1, muffled(e.pos), 3); break;
      case 'splash': fx.splash(e.pos); if (playing) sound.at('splash', e.pos, 0.9, 1, muffled(e.pos), 4); break;
      case 'smoke': fx.pop(e.pos); if (playing) sound.smoke(e.pos, muffled(e.pos)); break;
      case 'round-start': roundReset(); if (playing) announceRound(); break;
      case 'round-live': if (playing) sound.bells(1, 1.12); break;
      case 'round-end': {
        if (!playing) break; const won = e.winner === me.team, side = sim.sideOf(e.winner);
        hud.say(won ? 'Manche gagnée' : 'Manche perdue', e.reason === 'temps' ? 'Le temps est écoulé, le port a tenu.' : `${SIDE_NAME[side]} : dernière équipe debout.`, side, clock, 4);
        if (won) sound.bells(4, 1); else sound.ui('horn', 0.4, 1, 0, 0.3); break;
      }
      case 'swap': if (playing) setTimeout(() => hud.say('Changement de camp', `Vous rejoignez : ${SIDE_NAME[sim.sideOf(me.team)]}`, sim.sideOf(me.team), clock, 3.2), 50); break;
      case 'match-end': if (playing) input.leave(); break;
    }
  }
  let killcamEnd = 0;
  const amb = new THREE.Color(), poses: Pose[] = sim.players.map(() => ({ side: 'corsaires', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, crouch: 0, vx: 0, vz: 0, grounded: true, kick: 0, reload: -1, dead: -1, fallX: 0, fallZ: 1, visible: true }));
  function viewed(): Player {
    if (me.alive || state === 'accueil') return me;
    const s = spec >= 0 ? sim.players[spec] : null;
    if (s && (s.team === me.team ? s.alive : clock < killcamEnd)) return s;
    nextSpec(1); return spec >= 0 ? sim.players[spec] : me;
  }

  const buzz = (ms: number) => { if (input.tactile) navigator.vibrate?.(ms); };
  let overFor = 0, autoUntil = 0;
  /** Au doigt : aide à la visée, puis tir automatique quand le viseur reste sur un ennemi. */
  function help(c: Cmd): Cmd {
    if (!me.alive || sim.phase !== 'live') { input.brake = 1; overFor = 0; return c; }
    const a = aid(sim, me, input.yaw, input.pitch); input.brake = 1 - (1 - ASSIST.brake) * a.near;
    if (touch.aiming || c.fwd || c.side || c.buttons & Btn.Fire || sim.time < autoUntil) { const [y, p] = nudge(a, DT); c.yaw = input.yaw += y; c.pitch = input.pitch = clamp(input.pitch + p, -1.54, 1.54); }
    if (!settings.auto) return c;
    overFor = a.over ? overFor + DT : 0; if (overFor > ASSIST.delay) autoUntil = sim.time + ASSIST.linger;
    if (sim.time < autoUntil) c.buttons |= Btn.Fire;
    return c;
  }

  const cmds = new Map<number, Cmd>();
  function tick(playing: boolean) {
    if (playing) { const c = input.sample(); cmds.set(0, input.tactile ? help(c) : c); } else cmds.clear();
    sim.players.forEach((p, i) => { const s = prev[i]; s.x = p.pos.x; s.y = p.pos.y; s.z = p.pos.z; s.yaw = p.yaw; s.pitch = p.pitch; s.crouch = p.crouch; s.eye = p.eyeY; });
    sim.step(cmds); handleEvents(playing);
  }

  const stats = { frames: 0, simMs: 0, cpuMs: 0 };
  /** Tournage (scripts/film.mjs) : le temps avance image par image, et une caméra libre peut remplacer les yeux du joueur. */
  const film = {
    on: false, camera: null as ((c: THREE.PerspectiveCamera, dt: number) => void) | null, tick,
    /** Affiche l'instant présent ; a : avancement entre deux pas de simulation. */
    dessine(dt: number, a: number) { clock += dt; acc = a * DT; draw(dt, true); },
    start(o: { seed: number; side: typeof settings.side; difficulty: typeof settings.difficulty; mode: typeof settings.mode }) {
      sim = new Sim(level, nav, { ...o, humans: ['Vous'] }); me = sim.players[0]; prev = sim.players.map(snap); acc = 0;
      hud.reset(); roundReset(); hudEl.hidden = false; state = 'jeu'; menu.hide();
    },
  };
  function frame(now: number) {
    requestAnimationFrame(frame);
    const dtReal = (now - last) / 1000; last = now; if (dtReal <= 0 || film.on) return;
    quality.frame(dtReal); advance(Math.min(dtReal, 0.1));
  }
  function advance(dt: number) {
    const t0 = performance.now(), playing = state === 'jeu'; clock += dt;
    if (state !== 'pause') {
      const fast = playing && !me.alive && !sim.nonstop && clock > killcamEnd && input.held('jump') ? 4 : 1;
      acc += dt * fast; let n = 0;
      while (acc >= DT && n++ < 32) { tick(playing); acc -= DT; } if (acc > DT) acc = 0;
      if (!playing && sim.phase === 'over') { sim = attract(); me = sim.players[0]; roundReset(); }
    }
    stats.simMs += performance.now() - t0;
    draw(dt, playing);
    stats.cpuMs += performance.now() - t0; stats.frames++;
  }

  let sighted = false;
  function draw(dt: number, playing: boolean) {
    const a = clamp(acc / DT, 0, 1), inGame = state !== 'accueil', V = viewed(), pv = prev[V.id];
    const first = inGame && me.alive && !film.camera;
    // Visée : on rapproche l'image et on ralentit la souris d'autant
    aim += ((first ? me.aim : 0) - aim) * (1 - Math.exp(-dt * 26)); if (aim < 0.002) aim = 0;
    const up = first && playing && me.aim > 0.15; if (up !== sighted) { sighted = up; if (first && playing) sound.ui('raise', up ? 0.2 : 0.12, up ? 1 : 0.88); }
    const half = Math.tan((settings.fov * DEG) / 2) / lerp(1, KR7.zoom, aim * aim * (3 - 2 * aim)); input.zoom = half / Math.tan((settings.fov * DEG) / 2);
    camera.fov = (2 * Math.atan(half)) / DEG; camera.aspect = stage.w / stage.h; camera.updateProjectionMatrix();
    if (first) {
      const y = lerp(prev[0].eye, me.eyeY, a);
      camY += clamp(y - camY, -0.4, 0.4) * (1 - Math.exp(-dt * 28)); if (Math.abs(y - camY) > 0.35 || !me.grounded) camY = y; // lisse les marches
      const r = recoilAt(me.recoil), s = 1 - Math.exp(-dt * lerp(24, 40, aim)), K = lerp(VIEW_KICK, 1, aim); viewKickP += (r.pitch * K - viewKickP) * s; viewKickY += (r.yaw * K - viewKickY) * s; // en visée, le point suit exactement les balles
      camera.position.set(lerp(prev[0].x, me.pos.x, a), camY, lerp(prev[0].z, me.pos.z, a));
      camera.rotation.set(clamp(input.pitch + viewKickP, -1.55, 1.55), input.yaw + viewKickY, 0, 'YXZ');
    } else if (inGame) {
      const yaw = pv.yaw + wrapAngle(V.yaw - pv.yaw) * a, pitch = lerp(pv.pitch, V.pitch, a);
      const o = tmp.set(lerp(pv.x, V.pos.x, a), lerp(pv.eye, V.eyeY, a) + 0.25, lerp(pv.z, V.pos.z, a));
      const d = tmp2.set(Math.sin(yaw) * Math.cos(pitch) + Math.cos(yaw) * 0.25, 0.12 - Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch) - Math.sin(yaw) * 0.25).normalize();
      const hit = level.raycast(o, d, 2.6), k = hit ? Math.max(0.3, hit.t - 0.2) : 2.4;
      const s = 1 - Math.exp(-dt * 14); o.addScaledVector(d, k); if (camera.position.distanceTo(o) > 8) camera.position.copy(o); else camera.position.lerp(o, s);
      camera.rotation.set(pitch - 0.05, yaw, 0, 'YXZ');
    } else {
      // Lente traversée du quai, au-dessus de l'eau, tournée vers les façades
      orbit += dt * 0.03; const x = Math.cos(orbit) * 30;
      camera.position.set(x, 4.6 + Math.sin(orbit * 1.7) * 1.1, -25.6 + Math.sin(orbit) * 1.6); camera.lookAt(x * 0.35 + Math.sin(orbit) * 26, 2.2, -14.5); camera.rotateY(0.24);
    }
    film.camera?.(camera, dt);
    camera.updateMatrixWorld();

    sim.players.forEach((p, i) => {
      const s = prev[i], q = poses[i], d = deadAt.get(i); kick[i] *= Math.exp(-dt * 16);
      q.side = sim.sideOf(p.team); q.x = lerp(s.x, p.pos.x, a); q.y = lerp(s.y, p.pos.y, a); q.z = lerp(s.z, p.pos.z, a);
      q.yaw = s.yaw + wrapAngle(p.yaw - s.yaw) * a; q.pitch = lerp(s.pitch, p.pitch, a); q.crouch = lerp(s.crouch, p.crouch, a);
      q.vx = p.vel.x; q.vz = p.vel.z; q.grounded = p.grounded; q.kick = kick[i];
      q.reload = p.reloadEnd > 0 ? 1 - (p.reloadEnd - sim.time) / KR7.reloadTime : -1;
      q.dead = p.alive ? -1 : d ? sim.time - d.t + acc : 9; if (d) { q.fallX = d.x; q.fallZ = d.z; }
      q.visible = !(first && i === me.id); q.cast = !q.visible;
    });
    chars.update(poses, dt, (i) => { const q = poses[i]; if (q.grounded) return q.y; const h = level.raycast({ x: q.x, y: q.y + 0.3, z: q.z }, { x: 0, y: -1, z: 0 }, 6); return h ? q.y + 0.3 - h.t : q.y; }, camera.position, { basse: 6, moyenne: 9, auto: 6 + 6 * quality.scale, haute: 14 }[quality.mode] / input.zoom);
    fx.scale.value = renderer.domElement.height / (2 * Math.tan((camera.fov * DEG) / 2)); fx.update(dt, camera);
    const sunlit = level.raycast(camera.position, SUN, 60) === null && !sim.smoke.blocks(camera.position, tmp.copy(camera.position).addScaledVector(SUN_DIR, 12), sim.time); scenery.update(clock, camera.position, dt, sunlit);
    smoke.update(sim.smoke, sim.time, acc, camera.position, clock, (p) => fx.wisp(p));

    renderer.info.reset(); renderer.clear(); renderer.render(scene, camera);
    if (first) {
      const eye = { x: camera.position.x, y: camera.position.y - 0.1, z: camera.position.z };
      vm.update({ dt, mx: input.mx / Math.max(dt * 60, 0.3), my: input.my / Math.max(dt * 60, 0.3), speed: me.speed, grounded: me.grounded, crouch: me.crouch, aim, reload: poses[0].reload, toss: sim.time < me.busyUntil ? 1 - (me.busyUntil - sim.time - acc) / SMOKE.busy : -1, aspect: camera.aspect, view: camera.quaternion, ambient: scenery.ambient(eye.x, eye.z, amb), sunlit: level.raycast(eye, SUN, 60) === null });
      renderer.clearDepth(); renderer.render(vm.scene, vm.camera);
    }
    input.mx = input.my = 0;
    if (inGame) {
      const px = (Math.tan(spreadAngle(me)) / Math.tan((camera.fov * DEG) / 2)) * (stage.h / 2);
      hud.update(sim, me, V, { dt, now: clock, yaw: first ? input.yaw : V.yaw, gap: 3 + Math.min(px, 70), playing: first && aim < 0.5, fps: settings.fps ? `${Math.round(quality.fps)} images/s, finesse ${Math.round(quality.scale * 100)} %` : null });
      if (input.tactile) touch.update(me);
      hud.scores(sim, me, playing && input.held('scores'));
      if (playing) sound.setListener(camera.position, camera.rotation.y, dt);
    } else hudEl.hidden = true;
  }

  // Prépare les programmes graphiques pour éviter un accroc au premier tir
  camera.position.set(-34, 1.7, -22); camera.lookAt(0, 1.6, -21); vm.setSide('vigie');
  renderer.compile(scene, camera); renderer.compile(vm.scene, vm.camera);
  const caches: THREE.Object3D[] = []; vm.scene.traverse((o) => { if (!o.visible) { caches.push(o); o.visible = true; } });
  fx.prepare(() => smoke.prepare(() => { renderer.clear(); renderer.render(scene, camera); renderer.render(vm.scene, vm.camera); }));
  for (const o of caches) o.visible = false; renderer.shadowMap.needsUpdate = true;
  roundReset(); menu.show('accueil');
  requestAnimationFrame(frame); void sound.prepare();

  if (params.has('test')) {
    // Sonde pour les tests automatiques, absente en jeu normal
    Object.assign(window, { krooven: { get sim() { return sim; }, vm, get me() { return me; }, get state() { return state; }, input, camera, renderer, quality, stats, scenery, models, level, settings, tick, THREE, film, sound, hud, fx, smoke, touch, stage, get prev() { return prev; } } });
  }
}

boot().catch((e: unknown) => {
  console.error(e);
  menuEl.innerHTML = `<main><h1>Krooven</h1><p class="accroche">Le jeu n’a pas pu démarrer. Votre navigateur doit accepter WebGL 2 : essayez une version récente de Chrome, Edge ou Firefox, avec l’accélération matérielle activée.</p></main>`;
});
