import { SKILLS, type Difficulty } from '../sim/bot';
import { NONSTOP, RULES } from '../sim/sim';
import type { GameMode, Side } from '../sim/types';
import type { QualityMode } from './quality';

export interface Settings { mode: GameMode; side: Side; difficulty: Difficulty; sens: number; volume: number; fov: number; quality: QualityMode; fps: boolean; plein: boolean }
const DEFAULTS: Settings = { mode: 'continu', side: 'vigie', difficulty: 'matelot', sens: 1, volume: 0.7, fov: 74, quality: 'auto', fps: false, plein: true };
const KEY = 'krooven.reglages';

export function loadSettings(): Settings {
  try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { ...DEFAULTS }; }
}

export class Menu {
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
    r.innerHTML = `<main>
      <h1>${title}</h1>
      <p class="accroche">${text ?? (mode === 'pause' ? 'La partie vous attend.' : 'Port-Salin, juste après l’orage. Cinq contre cinq.')}</p>
      ${mode === 'pause' ? '' : `<fieldset><legend>Partie</legend><div class="choix">${radio('mode', 'continu', s.mode, 'En continu', `Retour rapide, ${NONSTOP.winAt} éliminations`)}${radio('mode', 'manches', s.mode, 'Par manches', `Une vie par manche, ${RULES.winAt} à gagner`)}</div></fieldset>
      <fieldset><legend>Votre camp</legend><div class="choix">${radio('side', 'corsaires', s.side, 'Corsaires', 'Ils attaquent', 'corsaires')}${radio('side', 'vigie', s.side, 'Vigie', 'Elle tient le port', 'vigie')}</div></fieldset>
      <fieldset><legend>Niveau des bots</legend><div class="choix">${(Object.keys(SKILLS) as Difficulty[]).map((d, i) => radio('difficulty', d, s.difficulty, SKILLS[d].label, ['Pour débuter', 'Normal', 'Difficile', 'Sans pitié'][i])).join('')}</div></fieldset>`}
      <div class="actions">${mode === 'pause' ? '<button class="principal" id="reprendre">Reprendre</button><button id="quitter">Quitter la partie</button>' : `<button class="principal" id="jouer">${mode === 'fin' ? 'Rejouer' : 'Jouer'}</button>`}</div>
      <div class="reglages">${range('sens', 'Souris', 0.2, 4, 0.05, s.sens)}${range('volume', 'Volume', 0, 1, 0.05, s.volume)}${range('fov', 'Champ de vision', 60, 95, 1, s.fov)}
        <label for="quality">Qualité</label><select id="quality">${(['auto', 'basse', 'moyenne', 'haute'] as const).map((q) => `<option value="${q}" ${q === s.quality ? 'selected' : ''}>${{ auto: 'Automatique', basse: 'Basse', moyenne: 'Moyenne', haute: 'Haute' }[q]}</option>`).join('')}</select>
        <label for="plein">Plein écran</label><div class="cases"><input id="plein" type="checkbox" ${ck(s.plein)}><label for="fps">Images par seconde</label><input id="fps" type="checkbox" ${ck(s.fps)}></div></div>
      <p class="note" hidden></p></main>
      <div class="touches"><kbd class="zqsd">Z Q S D</kbd><span>Se déplacer</span><kbd>Clic gauche</kbd><span>Tirer</span><kbd>Clic droit</kbd><span>Viser (zoom)</span><kbd>Espace</kbd><span>Sauter</span><kbd>R</kbd><span>Recharger</span><kbd>G</kbd><span>Lancer un fumigène</span><kbd>C ou Ctrl</kbd><span>S’accroupir</span><kbd>Tab</kbd><span>Scores</span><kbd>Maj</kbd><span>Marcher sans bruit</span><kbd>Échap</kbd><span>Pause</span></div>`;
    r.hidden = false;
    r.querySelector('#jouer')?.addEventListener('click', () => this.onPlay());
    r.querySelector('#reprendre')?.addEventListener('click', () => this.onResume());
    r.querySelector('#quitter')?.addEventListener('click', () => this.show('accueil'));
    r.querySelectorAll<HTMLInputElement>('input[type=radio]').forEach((i) => i.addEventListener('change', () => { (this.s as unknown as Record<string, string>)[i.name] = i.value; this.save(); }));
    const out = (i: HTMLInputElement) => { (i.nextElementSibling as HTMLOutputElement).value = i.id === 'volume' ? `${Math.round(+i.value * 100)} %` : i.id === 'fov' ? `${i.value}°` : (+i.value).toFixed(2); };
    r.querySelectorAll<HTMLInputElement>('input[type=range]').forEach((i) => { out(i); i.addEventListener('input', () => { (this.s as unknown as Record<string, number>)[i.id] = +i.value; out(i); this.save(); }); });
    r.querySelector<HTMLSelectElement>('#quality')!.addEventListener('change', (e) => { this.s.quality = (e.target as HTMLSelectElement).value as QualityMode; this.save(); });
    for (const id of ['fps', 'plein'] as const) r.querySelector<HTMLInputElement>(`#${id}`)!.addEventListener('change', (e) => { this.s[id] = (e.target as HTMLInputElement).checked; this.save(); });
    // Affiche les vraies touches du clavier branché
    const kb = (navigator as unknown as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard;
    kb?.getLayoutMap?.().then((m) => { const e = r.querySelector('.zqsd'); if (e) e.textContent = ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map((k) => (m.get(k) ?? '').toUpperCase()).join(' '); }).catch(() => {});
  }
  note(t: string) { const n = this.root.querySelector<HTMLElement>('.note'); if (n) { n.hidden = false; n.textContent = t; } }
  hide() { this.root.hidden = true; }
}
