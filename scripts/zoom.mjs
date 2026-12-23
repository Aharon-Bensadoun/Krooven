// Gros plans des endroits fragiles : flancs, dos, corps à terre. (pnpm dev doit tourner)
import { writeFileSync } from 'node:fs';
import { open } from './lib.mjs';
const { browser, page, errors } = await open({ width: 1200, height: 800 });
const shots = await page.evaluate(async () => {
  const { Characters } = await import('/src/client/characters.ts');
  const k = krooven, T = k.THREE, r = k.renderer; let scene = k.scenery.group; while (scene.parent) scene = scene.parent;
  scene.children.filter((c) => c !== k.scenery.group).forEach((c) => (c.visible = false));
  const cam = new T.PerspectiveCamera(30, 1, 0.05, 700), out = {}, Y = 40;
  const floor = new T.Mesh(new T.CircleGeometry(60, 48).rotateX(-Math.PI / 2), k.scenery.patch(new T.MeshLambertMaterial({ color: 0x8d8478 }), {})); floor.position.y = Y; scene.add(floor);
  const base = { x: 0, y: Y, z: 0, yaw: 0, pitch: 0, crouch: 0, vx: 0, vz: 0, grounded: true, kick: 0, reload: -1, dead: -1, fallX: 0, fallZ: 1, visible: true };
  const shoot = (name, pose, pos, look, fov) => {
    const c = new Characters(k.scenery, k.models); scene.add(c.group); for (let i = 0; i < 90; i++) c.update([pose], 1 / 60, () => Y);
    r.setPixelRatio(1); r.setSize(800, 700, false); cam.aspect = 8 / 7; cam.fov = fov; cam.position.set(pos[0], Y + pos[1], pos[2]); cam.lookAt(look[0], Y + look[1], look[2]); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    r.clear(); r.render(scene, cam); out[name] = r.domElement.toDataURL('image/png'); scene.remove(c.group);
  };
  for (const side of ['corsaires', 'vigie']) {
    shoot(side + '-flancD', { ...base, side, yaw: 1.5 }, [0, 1.3, -2.4], [0, 1.1, 0], 28);
    shoot(side + '-flancG', { ...base, side, yaw: -1.5 }, [0, 1.3, -2.4], [0, 1.1, 0], 28);
    shoot(side + '-dos', { ...base, side, yaw: 3.5 }, [0, 1.3, -2.6], [0, 1.0, 0], 34);
    shoot(side + '-visage', { ...base, side, yaw: 0.75, reload: 0.3 }, [-0.1, 1.68, -1.3], [-0.05, 1.58, 0], 22);
    shoot(side + '-mains', { ...base, side, yaw: 1.5 }, [-0.3, 1.45, -1.3], [-0.3, 1.45, 0], 30);
    shoot(side + '-sol', { ...base, side, yaw: 0.6, dead: 2, fallX: 0.6, fallZ: -0.8 }, [0.2, 1.7, -2.4], [0.3, 0.15, 0.2], 42);
  }
  return out;
});
for (const [n, d] of Object.entries(shots)) writeFileSync(`captures/zoom-${n}.png`, Buffer.from(d.split(',')[1], 'base64'));
console.log(errors.length ? errors.slice(0, 5).join('\n') : 'aucune erreur'); await browser.close(); process.exit(0);
