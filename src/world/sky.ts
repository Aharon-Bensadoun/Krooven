/** Ciel d'après l'orage. La même formule sert au calcul de la lumière (Node) et à l'affichage (GLSL). */
const n = Math.hypot(0.8, 0.52, 0.45);
export const SUN = { x: -0.8 / n, y: 0.52 / n, z: -0.45 / n };
/** Luminance du soleil sur une surface blanche qui lui fait face. */
export const SUN_COLOR: readonly [number, number, number] = [3.7, 2.45, 1.38];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export function skyColor(x: number, y: number, z: number): [number, number, number] {
  const s = Math.max(0, x * SUN.x + y * SUN.y + z * SUN.z);
  if (y < 0) return [0.2, 0.24, 0.29]; // mer et lointain
  const flat = Math.hypot(x, z) || 1;
  const toward = Math.pow(Math.max(0, (x * SUN.x + z * SUN.z) / flat / Math.hypot(SUN.x, SUN.z)) * 0.5 + 0.5, 2);
  const h = Math.pow(y, 0.5);
  const glow = Math.pow(s, 6) * 0.45;
  return [
    mix(mix(0.5, 1.02, toward), 0.17, h) + glow,
    mix(mix(0.46, 0.6, toward), 0.3, h) + glow * 0.58,
    mix(mix(0.56, 0.36, toward), 0.52, h) + glow * 0.22,
  ];
}

export const SKY_GLSL = /* glsl */ `
const vec3 SUN = vec3(${SUN.x.toFixed(6)}, ${SUN.y.toFixed(6)}, ${SUN.z.toFixed(6)});
vec3 skyBase(vec3 d) {
  float s = max(0.0, dot(d, SUN));
  float y = max(d.y, 0.0);
  float toward = pow(max(0.0, dot(normalize(d.xz + 1e-5), normalize(SUN.xz))) * 0.5 + 0.5, 2.0);
  float h = sqrt(y);
  vec3 hor = mix(vec3(0.5, 0.46, 0.56), vec3(1.02, 0.6, 0.36), toward);
  return mix(hor, vec3(0.17, 0.3, 0.52), h) + pow(s, 6.0) * 0.45 * vec3(1.0, 0.58, 0.22);
}`;
