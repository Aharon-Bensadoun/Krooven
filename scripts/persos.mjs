// Planche des personnages : chaque camp sous tous les angles, puis en action. (pnpm dev doit tourner)
import { writeFileSync } from 'node:fs';
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ width: 1920, height: 1080 });
const shots = await page.evaluate(async () => {
  const { Characters } = await import('/src/client/characters.ts');
  const k = krooven, T = k.THREE, r = k.renderer; let scene = k.scenery.group; while (scene.parent) scene = scene.parent;
  const old = scene.children.filter((c) => c !== k.scenery.group); old.forEach((c) => (c.visible = false));
  const cam = new T.PerspectiveCamera(30, 1, 0.05, 700), out = {};
  // Studio suspendu au-dessus de la carte : même soleil, même ciel, rien devant l'appareil photo
  const X = 0, Y = 40, Z = 0, floor = new T.Mesh(new T.CircleGeometry(60, 48).rotateX(-Math.PI / 2), k.scenery.patch(new T.MeshLambertMaterial({ color: 0x8d8478 }), {})); floor.position.y = Y; scene.add(floor);
  const base = { x: X, y: Y, z: Z, yaw: 0, pitch: 0, crouch: 0, vx: 0, vz: 0, grounded: true, kick: 0, reload: -1, dead: -1, fallX: 0, fallZ: 1, visible: true };
  const shoot = (name, poses, pos, look, w, h, fov = 30, steps = 40) => {
    const c = new Characters(k.scenery, k.models); scene.add(c.group);
    for (let i = 0; i < steps; i++) c.update(poses, 1 / 60, () => Y);
    r.setPixelRatio(1); r.setSize(w, h, false); cam.aspect = w / h; cam.fov = fov; cam.position.set(pos[0], Y + pos[1], pos[2]); cam.lookAt(look[0], Y + look[1], look[2]); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    r.clear(); r.render(scene, cam); out[name] = r.domElement.toDataURL('image/png'); scene.remove(c.group);
  };
  for (const side of ['corsaires', 'vigie']) {
    // Même personnage tourné : trois-quarts, profil, dos
    const row = [0.45, 1.45, 2.7, 3.5].map((a, i) => ({ ...base, side, x: X + 1.95 - i * 1.3, yaw: a }));
    shoot(side + '-angles', row, [X, 1.35, Z - 6.2], [X, 0.95, Z], 1800, 900, 26);
    shoot(side + '-visage', [{ ...base, side, yaw: 0.55 }], [X + 0.1, 1.62, Z - 2.0], [X, 1.36, Z - 0.1], 900, 900, 32);
  }
  const act = (side, dz, f) => [
    { ...base, side, x: X - 2.5, yaw: 0.9, vx: -Math.sin(0.9) * 5.5, vz: -Math.cos(0.9) * 5.5 },
    { ...base, side, x: X - 1.15, yaw: 0.5, crouch: 1 },
    { ...base, side, x: X + 0.1, yaw: 0.5, reload: 0.45 },
    { ...base, side, x: X + 1.25, y: Y + 0.6, yaw: 0.7, grounded: false, vx: 2, vz: 3 },
    { ...base, side, x: X + 2.3, yaw: 0.6, dead: 2, fallX: 0.6, fallZ: -0.8 },
  ];
  for (const side of ['corsaires', 'vigie']) shoot(side + '-action', act(side), [X, 1.7, Z - 6.6], [X, 0.85, Z], 1800, 900, 31);
  return out;
});
for (const [n, d] of Object.entries(shots)) writeFileSync(`captures/perso-${n}.png`, Buffer.from(d.split(',')[1], 'base64'));
console.log(errors.length ? errors.slice(0, 5).join('\n') : 'aucune erreur'); await browser.close(); process.exit(0);
