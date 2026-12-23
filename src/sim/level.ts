import RAPIER from '@dimforge/rapier3d-simd-compat';
import { solidCorners, type GameMap, type Mat } from './map';
import type { Vec3 } from './types';
import { v3 } from './math';

const G_WORLD = 1, G_CLIP = 2, G_PROBE = 4;
const groups = (member: number, filter: number) => ((member << 16) | filter) >>> 0;
const SKIN = 0.02;

export const RADIUS = 0.35;
export const STAND_H = 1.8;
export const CROUCH_H = 1.3;

export interface RayHit { t: number; normal: Vec3; mat: Mat }

/** Géométrie de collision de la carte. Aucun état de partie : une instance sert à plusieurs parties. */
export class Level {
  private static ready: Promise<void> | null = null;
  readonly map: GameMap;
  private world: RAPIER.World;
  private ctrl: RAPIER.KinematicCharacterController;
  private stand: RAPIER.Collider;
  private crouch: RAPIER.Collider;
  private crouchShape: RAPIER.Shape;
  private standShape: RAPIER.Shape;
  private mats = new Map<number, Mat>();
  private ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: -1 });

  static async load(map: GameMap): Promise<Level> {
    Level.ready ??= RAPIER.init();
    await Level.ready;
    return new Level(map);
  }

  private constructor(map: GameMap) {
    this.map = map;
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    for (const s of map.solids) {
      let desc: RAPIER.ColliderDesc | null;
      if (s.kind === 'ramp') {
        const pts = new Float32Array(solidCorners(s).flatMap((c) => [c.x, c.y, c.z]));
        desc = RAPIER.ColliderDesc.convexHull(pts);
        if (!desc) throw new Error('Rampe invalide');
      } else {
        desc = RAPIER.ColliderDesc.cuboid((s.x1 - s.x0) / 2, (s.y1 - s.y0) / 2, (s.z1 - s.z0) / 2)
          .setTranslation((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, (s.z0 + s.z1) / 2);
      }
      desc.setCollisionGroups(groups(s.kind === 'invisible' ? G_CLIP : G_WORLD, 0xffff));
      this.mats.set(this.world.createCollider(desc).handle, s.mat);
    }
    const probe = (h: number) =>
      this.world.createCollider(
        RAPIER.ColliderDesc.capsule(h / 2 - RADIUS, RADIUS).setTranslation(0, -50, 0).setCollisionGroups(groups(G_PROBE, 0)),
      );
    this.stand = probe(STAND_H);
    this.crouch = probe(CROUCH_H);
    this.standShape = new RAPIER.Capsule(STAND_H / 2 - RADIUS, RADIUS - 0.02);
    this.crouchShape = new RAPIER.Capsule(CROUCH_H / 2 - RADIUS, RADIUS - 0.02);
    this.ctrl = this.world.createCharacterController(SKIN);
    this.ctrl.setUp({ x: 0, y: 1, z: 0 });
    this.ctrl.setMaxSlopeClimbAngle((46 * Math.PI) / 180);
    this.ctrl.setMinSlopeSlideAngle((50 * Math.PI) / 180);
    this.ctrl.enableAutostep(0.4, 0.15, false);
    this.world.step(); // enregistre les colliders dans la structure de recherche
  }

  /** Déplace un corps depuis ses pieds, en glissant sur les murs. Renvoie le déplacement réel. */
  slide(feet: Vec3, delta: Vec3, crouched: boolean, snap: boolean, out: Vec3): boolean {
    const col = crouched ? this.crouch : this.stand;
    const h = crouched ? CROUCH_H : STAND_H;
    col.setTranslation({ x: feet.x, y: feet.y + h / 2 + SKIN, z: feet.z });
    if (snap) this.ctrl.enableSnapToGround(0.35);
    else this.ctrl.disableSnapToGround();
    this.ctrl.computeColliderMovement(col, delta, undefined, groups(G_PROBE, G_WORLD | G_CLIP));
    const m = this.ctrl.computedMovement();
    out.x = m.x; out.y = m.y; out.z = m.z;
    return this.ctrl.computedGrounded();
  }

  /** La place est-elle libre pour se tenir ici ? */
  fits(feet: Vec3, crouched: boolean): boolean {
    const h = crouched ? CROUCH_H : STAND_H;
    const hit = this.world.intersectionWithShape(
      { x: feet.x, y: feet.y + h / 2 + 0.05, z: feet.z }, { x: 0, y: 0, z: 0, w: 1 },
      crouched ? this.crouchShape : this.standShape, undefined, groups(G_PROBE, G_WORLD | G_CLIP),
    );
    return hit === null;
  }

  raycast(from: Vec3, dir: Vec3, max: number): RayHit | null {
    this.ray.origin = from; this.ray.dir = dir;
    const h = this.world.castRayAndGetNormal(this.ray, max, true, undefined, groups(0xffff, G_WORLD));
    if (!h) return null;
    return { t: h.timeOfImpact, normal: v3(h.normal.x, h.normal.y, h.normal.z), mat: this.mats.get(h.collider.handle) ?? 'pierre' };
  }

  /** Ligne de vue dégagée entre deux points. */
  clear(a: Vec3, b: Vec3): boolean {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < 0.01) return true;
    this.ray.origin = a; this.ray.dir = { x: dx / d, y: dy / d, z: dz / d };
    return this.world.castRay(this.ray, d - 0.02, true, undefined, groups(0xffff, G_WORLD)) === null;
  }
}
