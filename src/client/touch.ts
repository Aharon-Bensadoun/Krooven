import type { Player } from '../sim/player';
import type { Input } from './input';
import type { Stage } from './stage';

const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  feu: svg('<path d="M9 21V10c0-4 1.2-6.5 3-8 1.8 1.5 3 4 3 8v11zM8 18.500h8V21H8z"/>'),
  visee: svg('<path d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 2.200a5.8 5.8 0 1 1 0 11.6 5.8 5.8 0 0 1 0-11.600zM11 1h2v6h-2zM11 17h2v6h-2zM1 11h6v2H1zM17 11h6v2h-6z"/>'),
  saut: svg('<path d="M12 3l8 9h-5v5H9v-5H4zM5 19h14v2.500H5z"/>'),
  accroupi: svg('<path d="M12 16l8-9h-5V2H9v5H4zM5 19h14v2.500H5z"/>'),
  recharge: svg('<path d="M12 4a8 8 0 0 1 7.4 5l2.2-.9-.9 6-5.2-3.1 1.9-.8A5.9 5.9 0 0 0 6.3 11l-2-.6A8 8 0 0 1 12 4zM4.6 15l-2.2.9.9-6 5.2 3.1-1.9.8a5.9 5.9 0 0 0 11.1-.8l2 .6A8 8 0 0 1 4.6 15z"/>'),
  fumee: svg('<path d="M7 19a4.5 4.5 0 0 1-.8-8.900A5.5 5.5 0 0 1 16.5 8a5 5 0 0 1 1 9.900c-.8 1.3-2.2 1.9-3.5 1.4-1.5 1.5-4.3 1.5-5.5-.4-.5.1-1 .1-1.5.1z"/>'),
  pause: svg('<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>'),
  scores: svg('<path d="M4 5h16v3H4zM4 10.500h16v3H4zM4 16h16v3H4z"/>'),
};
type Name = keyof typeof ICON;
const LABEL: Record<Name, string> = { feu: 'Tirer', visee: 'Viser', saut: 'Sauter', accroupi: 'S’accroupir', recharge: 'Recharger', fumee: 'Lancer un fumigène', pause: 'Pause', scores: 'Scores' };

/** Commandes au doigt : manche flottant à gauche, regard à droite. Un doigt posé sur un bouton continue de tourner la vue. */
export class Touch {
  onPause: () => void = () => {};
  /** Doigt posé à droite, hors des boutons. */
  onTap: () => void = () => {};
  /** Un doigt guide la visée en ce moment. */
  get aiming() { return this.look.size > 0; }
  private stick: HTMLElement; private knob: HTMLElement;
  private btn = {} as Record<Name, HTMLElement>;
  private move: { id: number; x: number; y: number } | null = null;
  private look = new Map<number, { x: number; y: number; t: number; b: Name | null }>();
  private on = { visee: false, accroupi: false, scores: false };
  private seen = '';

  constructor(private root: HTMLElement, private stage: Stage, private input: Input) {
    root.innerHTML = `<div class="manche"><i></i></div>${(Object.keys(ICON) as Name[]).map((n) => `<button type="button" tabindex="-1" class="b-${n}" data-b="${n}" aria-label="${LABEL[n]}">${ICON[n]}</button>`).join('')}`;
    this.stick = root.querySelector('.manche')!; this.knob = root.querySelector('.manche i')!;
    for (const b of root.querySelectorAll<HTMLElement>('button')) this.btn[b.dataset.b as Name] = b;
    root.addEventListener('pointerdown', (e) => this.start(e));
    root.addEventListener('pointermove', (e) => this.drag(e));
    for (const t of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) root.addEventListener(t, (e) => this.end(e));
    // Ni menu d'appui long, ni loupe, ni zoom à deux doigts, ni clic de souris imité
    for (const t of ['contextmenu', 'selectstart', 'gesturestart', 'dblclick']) root.addEventListener(t, (e) => e.preventDefault());
    root.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  }

  show(on: boolean) { this.root.hidden = !on; if (!on) this.calm(true); }

  /** Rayon du manche, à l'échelle de l'écran. */
  private get r() { return this.stick.offsetWidth / 2 || 56; }

  private start(e: PointerEvent) {
    e.preventDefault(); const [x, y] = this.stage.local(e.clientX, e.clientY), b = ((e.target as HTMLElement).closest('[data-b]') as HTMLElement | null)?.dataset.b as Name | undefined;
    try { this.root.setPointerCapture(e.pointerId); } catch { /* doigt déjà levé */ }
    if (!b && !this.move && x < this.stage.w * 0.42) {
      const r = this.r; this.move = { id: e.pointerId, x: Math.max(r, x), y: Math.min(this.stage.h - r * 0.7, Math.max(r, y)) };
      this.stick.classList.add('pris'); this.drag(e); return;
    }
    this.look.set(e.pointerId, { x, y, t: e.timeStamp, b: b ?? null });
    if (b) this.press(b, true); else this.onTap();
  }

  private drag(e: PointerEvent) {
    const [x, y] = this.stage.local(e.clientX, e.clientY), m = this.move, l = this.look.get(e.pointerId);
    if (m && m.id === e.pointerId) {
      const r = this.r; let dx = x - m.x, dy = y - m.y; const d = Math.hypot(dx, dy);
      if (d > r) { m.x += dx * (1 - r / d); m.y += dy * (1 - r / d); dx *= r / d; dy *= r / d; } // le manche suit le doigt : le demi-tour reste vif
      const k = Math.min(1, d / r), v = k < 0.14 ? 0 : k > 0.82 ? 1 : (k - 0.14) / 0.68, n = Math.max(d, 1e-3) / Math.max(1, d / r);
      this.input.stick.x = (dx / n) * v; this.input.stick.y = (dy / n) * v;
      this.stick.style.left = `${m.x}px`; this.stick.style.top = `${m.y}px`; this.stick.style.bottom = 'auto'; this.knob.style.transform = `translate(${dx * 0.62}px, ${dy * 0.62}px)`;
    } else if (l) {
      const dx = x - l.x, dy = y - l.y, v = Math.hypot(dx, dy) / Math.max(4, e.timeStamp - l.t);
      this.input.turn(dx, dy, 1 + 0.8 * Math.min(1, v / 1.8)); // un geste vif tourne plus
      l.x = x; l.y = y; l.t = e.timeStamp;
    }
  }

  private end(e: PointerEvent) {
    if (this.move?.id === e.pointerId) this.letGo();
    const l = this.look.get(e.pointerId); if (!l) return;
    this.look.delete(e.pointerId); if (l.b) this.press(l.b, false);
  }
  private letGo() { this.move = null; this.input.stick.x = this.input.stick.y = 0; this.stick.classList.remove('pris'); this.stick.removeAttribute('style'); this.knob.style.transform = ''; }

  private press(b: Name, down: boolean) {
    this.btn[b].classList.toggle('presse', down); const i = this.input;
    if (b === 'feu') i.press('fire', down);
    else if (b === 'saut') { if (down && this.on.accroupi) this.toggle('accroupi', false); i.press('jump', down); }
    else if (b === 'recharge') i.press('reload', down);
    else if (b === 'fumee') i.press('smoke', down);
    else if (b === 'pause') { if (!down) this.onPause(); }
    else if (down) this.toggle(b, !this.on[b]);
  }
  private toggle(b: 'visee' | 'accroupi' | 'scores', on: boolean) { this.on[b] = on; this.btn[b].classList.toggle('actif', on); if (b === 'scores') this.root.classList.toggle('scores', on); this.input.press(b === 'visee' ? 'aim' : b === 'accroupi' ? 'crouch' : 'scores', on); }

  /** Au retour en jeu, on se relève et on baisse l'arme. À la pause, on lâche tout. */
  calm(all = false) {
    for (const b of ['visee', 'accroupi'] as const) if (this.on[b]) this.toggle(b, false);
    if (!all) return;
    if (this.on.scores) this.toggle('scores', false);
    for (const l of this.look.values()) if (l.b) this.btn[l.b].classList.remove('presse');
    this.look.clear(); this.letGo();
  }

  /** Reflète l'état du joueur sur les boutons. Le DOM n'est touché qu'au changement. */
  update(me: Player) {
    const s = `${me.smokes}|${me.reloadEnd > 0}|${me.ammo <= 7}|${me.alive}`; if (s === this.seen) return; this.seen = s;
    this.btn.fumee.classList.toggle('vide', me.smokes === 0); this.btn.recharge.classList.toggle('vide', me.reloadEnd > 0); this.btn.recharge.classList.toggle('alerte', me.ammo <= 7 && me.reloadEnd === 0);
    this.root.classList.toggle('mort', !me.alive);
  }
}
