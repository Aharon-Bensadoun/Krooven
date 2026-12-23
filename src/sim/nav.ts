import { init, NavMeshQuery, type NavMesh } from 'recast-navigation';
import { generateSoloNavMesh } from 'recast-navigation/generators';
import { mapTriangles, type GameMap } from './map';
import type { Vec3 } from './types';

const CS = 0.15, CH = 0.1;
const EXT = { x: 1.5, y: 1.2, z: 1.5 };

/** Recherche de chemin des bots sur un maillage de navigation calculé depuis la carte. */
export class Nav {
  private static ready: Promise<void> | null = null;
  readonly mesh: NavMesh;
  private query: NavMeshQuery;

  static async load(map: GameMap): Promise<Nav> {
    Nav.ready ??= init();
    await Nav.ready;
    const { positions, indices } = mapTriangles(map);
    const res = generateSoloNavMesh(positions, indices, {
      cs: CS, ch: CH,
      walkableRadius: Math.ceil(0.42 / CS),
      walkableHeight: Math.ceil(1.85 / CH),
      walkableClimb: Math.floor(0.38 / CH),
      walkableSlopeAngle: 45,
      bounds: [[map.bounds.x0 - 0.5, -0.5, map.bounds.z0 - 0.5], [map.bounds.x1 + 0.5, 4.2, map.bounds.z1 + 0.5]],
    });
    if (!res.success) throw new Error('Navigation : ' + res.error);
    return new Nav(res.navMesh);
  }

  private constructor(mesh: NavMesh) {
    this.mesh = mesh;
    this.query = new NavMeshQuery(mesh);
  }

  closest(p: Vec3): Vec3 | null {
    const r = this.query.findClosestPoint(p, { halfExtents: EXT });
    return r.success && r.polyRef ? { x: r.point.x, y: r.point.y, z: r.point.z } : null;
  }

  /** Chemin complet, ou null si la destination n'est pas atteignable. */
  path(from: Vec3, to: Vec3): Vec3[] | null {
    const r = this.query.computePath(from, to, { halfExtents: EXT });
    if (!r.success || r.path.length === 0) return null;
    const end = r.path[r.path.length - 1];
    if (Math.hypot(end.x - to.x, end.z - to.z) > 1.8) return null;
    return r.path.map((q) => ({ x: q.x, y: q.y, z: q.z }));
  }
}
