/** La scène : l'image du jeu et son interface. Sur un téléphone tenu debout, elle se couche : on joue toujours en largeur, même si la rotation de l'écran est verrouillée. */
export class Stage {
  w = 1; h = 1;
  /** Vrai quand la scène est couchée : son haut est contre le bord droit du téléphone. */
  turned = false;

  constructor(private el: HTMLElement) { this.fit(false); }

  fit(playingTouch: boolean) {
    const W = Math.max(1, window.innerWidth), H = Math.max(1, window.innerHeight);
    this.turned = playingTouch && H > W; this.w = this.turned ? H : W; this.h = this.turned ? W : H;
    this.el.classList.toggle('couchee', this.turned); this.el.style.width = `${this.w}px`; this.el.style.height = `${this.h}px`;
  }

  /** Point de l'écran, dans le repère de la scène. */
  local(x: number, y: number): [number, number] { return this.turned ? [y, this.h - x] : [x, y]; }
}
