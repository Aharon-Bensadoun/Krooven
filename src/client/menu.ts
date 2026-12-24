import { SKILLS, type Difficulty } from '../sim/bot';
import { NONSTOP, RULES } from '../sim/sim';
import type { GameMode, Side } from '../sim/types';
import type { QualityMode } from './quality';

export interface Settings { mode: GameMode; side: Side; difficulty: Difficulty; sens: number; volume: number; fov: number; quality: QualityMode; fps: boolean; plein: boolean; sensT: number; auto: boolean }
const BASE: Settings = { mode: 'continu', side: 'vigie', difficulty: 'matelot', sens: 1, volume: 0.7, fov: 74, quality: 'auto', fps: false, plein: true, sensT: 1, auto: true };
const KEY = 'krooven.reglages';

/** Au téléphone : des bots plus doux, le temps de prendre les commandes en main, et un cadrage plus serré, car l'écran est petit et très large. */
export function loadSettings(phone: boolean): Settings {
  const DEFAULTS: Settings = phone ? { ...BASE, difficulty: 'mousse', fov: 62 } : BASE;
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...DEFAULTS }; }
}

export class Menu {
  /** Réglages et aide pour le doigt plutôt que pour la souris. */
  tactile = false;
  onPlay: () => void = () => {};
  onResume: () => void = () => {};
  onChange: (s: Settings) => void = () => {};

  constructor(private root: HTMLElement, readonly s: Settings) {}

  private save() { try { localStorage.setItem(KEY, JSON.stringify(this.s)); } catch { /* navigation privée */ } this.onChange(this.s); }

  show(mode: 'accueil' | 'pause' | 'fin', text?: string) {
    const s = this.s, r = this.root, ck = (b: boolean) => (b ? 'checked' : '');
    const radio = (name: string, v: string, cur: string, label: string, sub: string, cls = '') => `<label class="${cls}"><input type="radio" name="${name}" value="${v}" ${ck(v === cur)}><span>${label}<small>${sub}</small></span></label>`;
    const range = (id: string, label: string, min: number, max: number, step: number, v: number) => `<label for="${id}">${label}</label><input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${v}"><output></output>`;
    const title = mode === 'accueil' ? 'Krooven' : mode === 'pause' ? 'Pause' : 'Terminé';
    const T = this.tactile, box = (id: string, label: string, v: boolean) => `<label for="${id}">${label}</label><input id="${id}" type="checkbox" ${ck(v)}>`;
    r.classList.toggle('au-doigt', T); r.innerHTML = `<main>
      <h1>${title}</h1>
      <p class="accroche">${text ?? (mode === 'pause' ? 'La partie vous attend.' : 'Port-Salin, juste après l’orage. Cinq contre cinq.')}${T ? '<span class="debout">Le jeu se joue en largeur : tournez le téléphone une fois la partie lancée.</span>' : ''}</p>
      ${mode === 'pause' ? '' : `<div class="options"><fieldset><legend>Partie</legend><div class="choix">${radio('mode', 'continu', s.mode, 'En continu', `Retour rapide, ${NONSTOP.winAt} éliminations`)}${radio('mode', 'manches', s.mode, 'Par manches', `Une vie par manche, ${RULES.winAt} à gagner`)}</div></fieldset>
      <fieldset><legend>Votre camp</legend><div class="choix">${radio('side', 'corsaires', s.side, 'Corsaires', 'Ils attaquent', 'corsaires')}${radio('side', 'vigie', s.side, 'Vigie', 'Elle tient le port', 'vigie')}</div></fieldset>
      <fieldset><legend>Niveau des bots</legend><div class="choix">${(Object.keys(SKILLS) as Difficulty[]).map((d, i) => radio('difficulty', d, s.difficulty, SKILLS[d].label, ['Pour débuter', 'Normal', 'Difficile', 'Sans pitié'][i])).join('')}</div></fieldset></div>`}
      <div class="actions">${mode === 'pause' ? '<button class="principal" id="reprendre">Reprendre</button><button id="quitter">Quitter la partie</button>' : `<button class="principal" id="jouer">${mode === 'fin' ? 'Rejouer' : 'Jouer'}</button>`}</div>
      <div class="reglages">${T ? range('sensT', 'Vitesse du regard', 0.3, 2.5, 0.05, s.sensT) : range('sens', 'Souris', 0.2, 4, 0.05, s.sens)}${range('volume', 'Volume', 0, 1, 0.05, s.volume)}${range('fov', 'Champ de vision', T ? 50 : 60, T ? 80 : 95, 1, s.fov)}
        <label for="quality">Qualité</label><select id="quality">${(['auto', 'basse', 'moyenne', 'haute'] as const).map((q) => `<option value="${q}" ${q === s.quality ? 'selected' : ''}>${{ auto: 'Automatique', basse: 'Basse', moyenne: 'Moyenne', haute: 'Haute' }[q]}</option>`).join('')}</select>
        ${T ? `<label for="auto">Tir automatique</label><div class="cases"><input id="auto" type="checkbox" ${ck(s.auto)}>${document.fullscreenEnabled ? box('plein', 'Plein écran', s.plein) : ''}</div>` : `<label for="plein">Plein écran</label><div class="cases"><input id="plein" type="checkbox" ${ck(s.plein)}>${box('fps', 'Images par seconde', s.fps)}</div>`}</div>
      <p class="note" hidden></p></main>
      ${T ? `<div class="touches doigt"><kbd>Pouce gauche</kbd><span>Se déplacer. Doucement, on ne fait pas de bruit.</span><kbd>Pouce droit</kbd><span>Regarder et viser, même depuis le bouton de tir.</span><kbd>Tir automatique</kbd><span>L’arme tire seule quand le viseur est sur un ennemi.</span></div>` : `<div class="touches"><kbd class="zqsd">Z Q S D</kbd><span>Se déplacer</span><kbd>Clic gauche</kbd><span>Tirer</span><kbd>Clic droit</kbd><span>Viser (zoom)</span><kbd>Espace</kbd><span>Sauter</span><kbd>R</kbd><span>Recharger</span><kbd>G</kbd><span>Lancer un fumigène</span><kbd>C ou Ctrl</kbd><span>S’accroupir</span><kbd>Tab</kbd><span>Scores</span><kbd>Maj</kbd><span>Marcher sans bruit</span><kbd>Échap</kbd><span>Pause</span></div>`}`;
    r.hidden = false;
    r.querySelector('#jouer')?.addEventListener('click', () => this.onPlay());
    r.querySelector('#reprendre')?.addEventListener('click', () => this.onResume());
    r.querySelector('#quitter')?.addEventListener('click', () => this.show('accueil'));
    r.querySelectorAll<HTMLInputElement>('input[type=radio]').forEach((i) => i.addEventListener('change', () => { (this.s as unknown as Record<string, string>)[i.name] = i.value; this.save(); }));
    const out = (i: HTMLInputElement) => { (i.nextElementSibling as HTMLOutputElement).value = i.id === 'volume' ? `${Math.round(+i.value * 100)} %` : i.id === 'fov' ? `${i.value}°` : (+i.value).toFixed(2); };
    r.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((i) => { out(i); i.addEventListener('input', () => { (this.s as unknown as Record<string, number>)[i.id] = +i.value; out(i); this.save(); }); });
    r.querySelector<HTMLSelectElement>('#quality')!.addEventListener('change', (e) => { this.s.quality = (e.target as HTMLSelectElement).value as QualityMode; this.save(); });
    for (const id of ['fps', 'plein', 'auto'] as const) r.querySelector<HTMLInputElement>(`#${id}`)?.addEventListener('change', (e) => { this.s[id] = (e.target as HTMLInputElement).checked; this.save(); });
    // Affiche les vraies touches du clavier branché
    const kb = (navigator as unknown as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard;
    kb?.getLayoutMap?.().then((m) => { const e = r.querySelector('.zqsd'); if (e) e.textContent = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((k) => (m.get(k) ?? '').toUpperCase()).join(' '); }).catch(() => {});
  }
  note(t: string) { const n = this.root.querySelector<HTMLElement>('.note'); if (n) { n.hidden = false; n.textContent = t; } }
  hide() { this.root.hidden = true; }
}
