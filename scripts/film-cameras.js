// Caméras du film de démonstration. Chaque plan donne des repères [instant 0..1, position, point regardé, ouverture] ; on glisse de l'un à l'autre.
window.cameras = (() => {
  const doux = (x) => x * x * (3 - 2 * x), T = () => window.krooven.THREE; let look = null, pos = null;
  const courbe = (r, u, i0) => { // Catmull-Rom sur les repères
    let i = 0; while (i < r.length - 2 && u > r[i + 1][0]) i++;
    const a = r[Math.max(0, i - 1)], b = r[i], c = r[i + 1], d = r[Math.min(r.length - 1, i + 2)], t = Math.min(1, Math.max(0, (u - b[0]) / (c[0] - b[0])));
    const f = (k, j) => { const [p, q, s, e] = [a, b, c, d].map((z) => (k === 3 ? z[3] : z[k][j])); return 0.5 * (2 * q + (s - p) * t + (2 * p - 5 * q + 4 * s - e) * t * t + (3 * q - p - 3 * s + e) * t * t * t); };
    return { p: [f(1, 0), f(1, 1), f(1, 2)], v: [f(2, 0), f(2, 1), f(2, 2)], o: f(3) };
  };
  const pose = (k, p, v, o, roulis = 0) => { k.position.set(...p); k.lookAt(...v); if (roulis) k.rotateZ(roulis); k.fov = o; k.updateProjectionMatrix(); };
  return {
    /** Ralenti : [[seconde, vitesse], …], en glissant. */
    vitesse(r, t) { let i = 0; while (i < r.length - 1 && t > r[i + 1][0]) i++; const a = r[i], b = r[Math.min(i + 1, r.length - 1)]; return b === a ? a[1] : a[1] + (b[1] - a[1]) * doux(Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0])))); },
    rail(k, t, u, dt, pl) { const c = courbe(pl.reperes, pl.droit ? u : doux(u) * 0.6 + u * 0.4); pose(k, c.p, c.v, c.o); },
    /** Suit le joueur : recul, hauteur, côté (mètres), dans le sens de sa course. */
    suit(k, t, u, dt, pl) {
      const m = window.krooven.me, V = T().Vector3, o = pl.suivi, y = m.yaw + (o.tour ?? 0) * (u - 0.5), s = Math.sin(y), c = Math.cos(y);
      const p = new V(m.pos.x + s * o.recul + c * o.cote, m.pos.y + o.haut, m.pos.z + c * o.recul - s * o.cote), v = new V(m.pos.x - s * (o.devant ?? 0), m.pos.y + (o.vise ?? 1.2), m.pos.z - c * (o.devant ?? 0));
      const e = dt ? 1 - Math.exp(-dt * 7) : 1; if (!pos || pos.distanceTo(p) > 6) { pos = p.clone(); look = v.clone(); } else { pos.lerp(p, e); look.lerp(v, 1 - Math.exp(-dt * 11)); }
      pose(k, pos.toArray(), look.toArray(), o.ouverture ?? 55);
    },
  };
})();
