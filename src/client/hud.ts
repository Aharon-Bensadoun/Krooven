import type { GameMap } from '../sim/map';
import type { Player } from '../sim/player';
import { NONSTOP, type Sim } from '../sim/sim';
import { cloudState, SMOKE } from '../sim/smoke';
import type { Side } from '../sim/types';
import { KR7 } from '../sim/weapon';

export const SIDE_NAME: Record<Side, string> = { corsaires: 'Corsaires', vigie: 'Vigie' };
const GUN = '<svg viewBox="0 0 34 13" aria-hidden="true"><path d="M0 4h9V2h11v1h13v2H22v2h-5l1 5h-3l-2-5h-2l-1 3H8l1-4H4L0 9z"/></svg>';
const CAN = '<svg viewBox="0 0 14 26" aria-hidden="true"><path d="M5 0h4v3h2v3h1a2 2 0 0 1 2 2v3H0V8a2 2 0 0 1 2-2h1V3h2zM0 13h14v9H0zM0 24h14v0a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2z"/></svg>';
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Interface de jeu. Le DOM n'est touché que lorsqu'une valeur change. */
export class Hud {
  /** Textes pour le doigt plutôt que pour la souris. */
  tactile = false;
  private q = <T extends HTMLElement>(s: string) => this.root.querySelector<T>(s)!;
  private cache = new Map<string, string>();
  private radarBg: HTMLCanvasElement;
  private rx: CanvasRenderingContext2D;
  private annonceEnd = 0;
  private touch = 0; private veil = 0;
  private hits: { el: HTMLElement; x: number; z: number; t: number }[] = [];
  private feedTimers: { el: HTMLElement; t: number }[] = [];
  private cross: HTMLElement[];

  constructor(private root: HTMLElement, private map: GameMap) {
    root.innerHTML = `
      <div class="voile"></div><div class="degats"></div>
      <div class="viseur"><i></i><i></i><i></i><i></i></div><div class="touche"></div>
      <div class="score"><div class="camp a"><b>0</b><span class="pions"></span></div><div class="chrono"><span></span><small></small></div><div class="camp b"><b>0</b><span class="pions"></span></div></div>
      <canvas class="radar" width="380" height="256"></canvas><div class="fps" hidden></div>
      <div class="vie"><b>100</b><div class="jauge"><i></i></div></div>
      <div class="munitions"><em></em><b>30</b><span>90</span><u title="Fumigène">${CAN}</u></div>
      <div class="fil" role="log"></div><div class="annonce" role="status"><b></b><span></span></div>
      <div class="spectateur" hidden></div><div class="tableau" hidden></div>`;
    this.cross = [...root.querySelectorAll<HTMLElement>('.viseur i')];
    this.rx = this.q<HTMLCanvasElement>('.radar').getContext('2d')!;
    this.radarBg = this.drawMap();
  }

  /** Écrit une valeur seulement si elle a changé. */
  private set(key: string, v: string, f: (v: string) => void) { if (this.cache.get(key) !== v) { this.cache.set(key, v); f(v); } }

  private drawMap() {
    const c = document.createElement('canvas'); c.width = 380; c.height = 256; const x = c.getContext('2d')!;
    x.fillStyle = 'rgba(245,236,220,.42)'; x.fillRect(...this.xy(-44, -28), 88 * this.k, 56 * this.k);
    for (const s of this.map.solids) {
      if (s.kind === 'invisible' || s.mat === 'sol' || s.y0 > 2 || s.x0 < -44.1 || s.x1 > 44.1 || s.z0 > 27.9) continue;
      const h = s.y1; x.fillStyle = s.kind === 'house' ? 'rgba(13,24,32,.95)' : h > 1.3 ? 'rgba(13,24,32,.7)' : s.mat === 'quai' ? 'rgba(245,236,220,.16)' : 'rgba(13,24,32,.36)';
      const [a, b] = this.xy(s.x0, s.z0); x.fillRect(a, b, (s.x1 - s.x0) * this.k, (s.z1 - s.z0) * this.k);
    }
    x.font = '400 30px "Saira Stencil One", Impact'; x.fillStyle = 'rgba(255,183,101,.95)'; x.textAlign = 'center'; x.textBaseline = 'middle';
    for (const s of this.map.sites) { const [a, b] = this.xy(s.x, s.z); x.fillText(s.zone, a, b); }
    return c;
  }
  private k = 380 / 92;
  private xy(x: number, z: number): [number, number] { return [(x + 46) * this.k, 128 + z * this.k]; }

  radar(sim: Sim, me: Player, view: Player, yaw: number) {
    const x = this.rx; x.clearRect(0, 0, 380, 256); x.drawImage(this.radarBg, 0, 0);
    const col = (t: number) => (sim.sideOf(t as 0 | 1) === 'corsaires' ? '#f07a45' : '#56c3cc');
    for (const c of sim.smoke.clouds) {
      const s = cloudState(c, sim.time), [a, b] = this.xy(c.pos.x, c.pos.z);
      x.globalAlpha = 0.75 * s.left; x.fillStyle = '#e9e4da'; x.beginPath(); x.arc(a, b, (0.4 + 0.6 * s.open) * (SMOKE.reach + 0.6) * this.k, 0, 7); x.fill(); x.globalAlpha = 1;
    }
    for (const p of sim.players) {
      const ally = p.team === me.team, i = sim.intel[me.team];
      if (!p.alive || (!ally && !(i && sim.time - i.t < 1.2 && Math.hypot(i.pos.x - p.pos.x, i.pos.z - p.pos.z) < 1.5))) continue;
      const [a, b] = this.xy(p.pos.x, p.pos.z), y = p === view ? yaw : p.yaw;
      x.fillStyle = p === view ? '#fff' : col(p.team);
      x.save(); x.translate(a, b); x.rotate(-y); x.beginPath(); x.moveTo(0, -12); x.lineTo(7.5, 8); x.lineTo(0, 4); x.lineTo(-7.5, 8); x.fill(); x.restore();
    }
  }

  update(sim: Sim, me: Player, view: Player, o: { dt: number; now: number; yaw: number; gap: number; playing: boolean; fps: string | null }) {
    const left = Math.max(0, sim.phaseEnd - sim.time), s = Math.ceil(left);
    this.set('t', sim.phase === 'over' ? '–:––' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, (v) => (this.q('.chrono span').textContent = v));
    this.set('tp', String(sim.phase === 'live' && left < 15), (v) => this.q('.chrono').classList.toggle('presse', v === 'true'));
    this.set('r', sim.phase === 'freeze' ? 'Préparez-vous' : sim.nonstop ? `Premier à ${NONSTOP.winAt}` : `Manche ${sim.round}`, (v) => (this.q('.chrono small').textContent = v));
    for (const [t, sel] of [[me.team, '.camp.a'], [me.team === 0 ? 1 : 0, '.camp.b']] as const) {
      const el = this.q(sel), side = sim.sideOf(t);
      this.set('c' + sel, side, (v) => (el.className = `camp ${sel.slice(-1)} ${v}`));
      this.set('s' + sel, String(sim.score[t]), (v) => (el.querySelector('b')!.textContent = v));
      this.set('p' + sel, sim.players.filter((p) => p.team === t).map((p) => (p.alive ? 1 : 0)).sort().reverse().join(''), (v) => (el.querySelector('.pions')!.innerHTML = [...v].map((c) => `<i${c === '0' ? ' class="mort"' : ''}></i>`).join('')));
    }
    this.set('hp', String(view.hp), (v) => { this.q('.vie b').textContent = v; this.q('.jauge i').style.transform = `scaleX(${+v / 100})`; this.q('.vie').classList.toggle('basse', +v <= 30); });
    this.set('am', String(view.ammo), (v) => { this.q('.munitions b').textContent = v; this.q('.munitions').classList.toggle('basse', +v <= 7); });
    this.set('re', String(view.reserve), (v) => (this.q('.munitions span').textContent = v));
    this.set('fu', String(view.smokes), (v) => this.q('.munitions u').classList.toggle('vide', v === '0'));
    this.set('wn', view.reloadEnd > 0 ? 'Rechargement' : KR7.name, (v) => (this.q('.munitions em').textContent = v));
    this.set('vis', String(o.playing), (v) => (this.q('.viseur').hidden = v !== 'true'));
    if (o.playing) {
      const g = Math.round(o.gap);
      this.set('g', String(g), () => { this.cross[0].style.left = `${-g - 9}px`; this.cross[1].style.left = `${g}px`; this.cross[2].style.top = `${-g - 9}px`; this.cross[3].style.top = `${g}px`; });
    }
    this.set('fps', o.fps ?? '', (v) => { const f = this.q('.fps'); f.hidden = !v; f.textContent = v; });
    this.set('spec', me.alive || sim.phase === 'over' ? '' : sim.nonstop ? `Retour dans <b>${Math.max(1, Math.ceil(me.respawnAt - sim.time))}</b>` : view === me ? 'Vous êtes à terre' : `Vous suivez <b>${esc(view.name)}</b><small>${this.tactile ? 'Touchez l’écran : joueur suivant. Bouton de saut : accélérer.' : 'Clic : joueur suivant. Espace : accélérer.'}</small>`, (v) => { const e = this.q('.spectateur'); e.hidden = !v; e.innerHTML = v; });

    this.touch = Math.max(0, this.touch - o.dt * 5); this.q('.touche').style.opacity = String(Math.min(1, this.touch));
    this.veil = Math.max(0, this.veil - o.dt * 1.8); this.q('.voile').style.opacity = String(Math.min(0.85, this.veil + (me.alive && me.hp < 30 ? 0.22 : 0)));
    if (this.annonceEnd && o.now > this.annonceEnd) { this.annonceEnd = 0; this.q('.annonce').classList.remove('vue'); }
    this.hits = this.hits.filter((h) => { if (o.now > h.t || !me.alive) { h.el.remove(); return false; } const a = Math.atan2(-(h.x - me.pos.x), -(h.z - me.pos.z)) - o.yaw; h.el.style.transform = `rotate(${-a}rad)`; h.el.style.opacity = String(Math.min(1, (h.t - o.now) * 1.6)); return true; });
    this.feedTimers = this.feedTimers.filter((f) => { if (o.now > f.t) { f.el.remove(); return false; } return true; });
    this.radar(sim, me, view, o.yaw);
  }

  say(title: string, sub: string, side: Side | null, now: number, sec = 3) { const e = this.q('.annonce'); e.className = `annonce vue ${side ?? ''}`; e.children[0].textContent = title; e.children[1].textContent = sub; this.annonceEnd = now + sec; }
  /** Efface l'annonce et le voile rouge au retour en jeu. */
  quiet() { this.annonceEnd = 0; this.veil = 0; this.q('.annonce').classList.remove('vue'); }
  hitMark(kill: boolean, head: boolean) { this.touch = kill ? 1.9 : 1; this.q('.touche').style.color = kill ? '#ff5a45' : head ? '#ffb765' : '#fff'; }
  hurt(x: number, z: number, dmg: number, now: number) { this.veil = Math.min(1, this.veil + 0.22 + dmg / 110); const el = document.createElement('i'); this.q('.degats').append(el); this.hits.push({ el, x, z, t: now + 1.4 }); }
  kill(sim: Sim, by: Player, v: Player, head: boolean, me: Player, now: number) {
    const el = document.createElement('div'); if (by === me || v === me) el.className = 'moi';
    el.innerHTML = `<span class="${sim.sideOf(by.team)}">${esc(by.name)}</span>${GUN}${head ? '<b class="tete">Tête</b>' : ''}<span class="${sim.sideOf(v.team)}">${esc(v.name)}</span>`;
    this.q('.fil').append(el); this.feedTimers.push({ el, t: now + 5.5 }); if (this.feedTimers.length > 6) this.feedTimers.shift()!.el.remove();
  }
  scores(sim: Sim, me: Player, show: boolean) {
    const e = this.q('.tableau'); if (e.hidden === !show && !show) return; e.hidden = !show; if (!show) return;
    const html = ([me.team, me.team === 0 ? 1 : 0] as const).map((t) => `<table class="${sim.sideOf(t)}"><caption>${SIDE_NAME[sim.sideOf(t)]} ${sim.score[t]}</caption><tr><th>Joueur</th><th>Éliminations</th><th>Morts</th><th>Têtes</th><th>Dégâts</th></tr>${sim.players.filter((p) => p.team === t).sort((a, b) => b.kills - a.kills || b.damage - a.damage).map((p) => `<tr class="${p === me ? 'moi' : ''} ${p.alive ? '' : 'mort'}"><td>${esc(p.name)}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.headshots}</td><td>${p.damage}</td></tr>`).join('')}</table>`).join('');
    this.set('sc', html, (v) => (e.innerHTML = v));
  }
  reset() { this.q('.fil').innerHTML = ''; this.q('.degats').innerHTML = ''; this.feedTimers = []; this.hits = []; this.touch = this.veil = 0; this.q('.annonce').classList.remove('vue'); }
}
