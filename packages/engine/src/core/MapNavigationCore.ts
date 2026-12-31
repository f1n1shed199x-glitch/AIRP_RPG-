import { UniversalMap } from '@airp/schema';

export interface GridPoint {
  x: number;
  y: number;
}

/**
 * Pure map spatial container & pathfinding engine.
 * Enforces strict mapId isolation, sub-stepping wall slide collision, and A* grid navigation.
 */
export class MapNavigationCore {
  public static isTileBlocked(map: UniversalMap, tx: number, ty: number): boolean {
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return true;
    return map.collision[ty * map.width + tx] === 1;
  }

  public static canOccupy(map: UniversalMap, x: number, y: number, radius = 0.28): boolean {
    const samples: Array<[number, number]> = [
      [x - radius, y - radius],
      [x + radius, y - radius],
      [x - radius, y + radius],
      [x + radius, y + radius],
    ];
    for (const [sx, sy] of samples) {
      const tx = Math.floor(sx);
      const ty = Math.floor(sy);
      if (this.isTileBlocked(map, tx, ty)) return false;
    }
    return true;
  }

  /**
   * Sub-stepping movement with smooth axis separation wall sliding.
   */
  public static moveWithSubstepping(
    map: UniversalMap,
    x: number,
    y: number,
    dx: number,
    dy: number,
    radius = 0.28
  ): { x: number; y: number; collided: boolean } {
    const dist = Math.hypot(dx, dy);
    if (dist === 0) return { x, y, collided: false };

    const steps = Math.max(1, Math.ceil(dist / 0.12));
    const sx = dx / steps;
    const sy = dy / steps;
    let cx = x;
    let cy = y;
    let collided = false;

    for (let i = 0; i < steps; i++) {
      if (sx !== 0) {
        const nx = cx + sx;
        if (this.canOccupy(map, nx, cy, radius)) {
          cx = nx;
        } else {
          collided = true;
        }
      }
      if (sy !== 0) {
        const ny = cy + sy;
        if (this.canOccupy(map, cx, ny, radius)) {
          cy = ny;
        } else {
          collided = true;
        }
      }
    }

    return { x: cx, y: cy, collided };
  }

  /**
   * A* Grid Pathfinder with optional dynamic occupied tile avoidance (soft avoidance for NPCs/doorways).
   */
  public static findPath(
    map: UniversalMap,
    startX: number,
    startY: number,
    goalX: number,
    goalY: number,
    occupiedKeys?: Set<string>
  ): GridPoint[] {
    const sx = Math.max(0, Math.min(map.width - 1, Math.floor(startX)));
    const sy = Math.max(0, Math.min(map.height - 1, Math.floor(startY)));
    const gx = Math.max(0, Math.min(map.width - 1, Math.floor(goalX)));
    const gy = Math.max(0, Math.min(map.height - 1, Math.floor(goalY)));

    if (sx === gx && sy === gy) return [];
    if (this.isTileBlocked(map, gx, gy)) return [];

    const key = (x: number, y: number) => `${x},${y}`;
    const open: Array<{ x: number; y: number; g: number; f: number }> = [
      { x: sx, y: sy, g: 0, f: Math.abs(gx - sx) + Math.abs(gy - sy) },
    ];
    const cameFrom = new Map<string, GridPoint>();
    const gScore = new Map<string, number>([[key(sx, sy), 0]]);
    const closed = new Set<string>();

    const dirs: Array<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    let iterations = 0;
    const maxIterations = map.width * map.height * 2;

    while (open.length > 0 && iterations++ < maxIterations) {
      let bestIdx = 0;
      for (let i = 1; i < open.length; i++) {
        if (open[i].f < open[bestIdx].f) bestIdx = i;
      }
      const cur = open.splice(bestIdx, 1)[0];
      const curKey = key(cur.x, cur.y);

      if (cur.x === gx && cur.y === gy) {
        const path: GridPoint[] = [];
        let trace: GridPoint | undefined = { x: gx, y: gy };
        while (trace && !(trace.x === sx && trace.y === sy)) {
          path.push({ x: trace.x + 0.5, y: trace.y + 0.5 });
          trace = cameFrom.get(key(trace.x, trace.y));
        }
        return path.reverse();
      }

      closed.add(curKey);

      for (const [dx, dy] of dirs) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        const nKey = key(nx, ny);
        if (closed.has(nKey)) continue;
        if (this.isTileBlocked(map, nx, ny)) continue;

        const softPenalty = occupiedKeys?.has(nKey) && !(nx === gx && ny === gy) ? 3.5 : 0;
        const tentativeG = cur.g + 1 + softPenalty;
        const prevG = gScore.get(nKey);
        if (prevG === undefined || tentativeG < prevG) {
          cameFrom.set(nKey, { x: cur.x, y: cur.y });
          gScore.set(nKey, tentativeG);
          const h = Math.abs(gx - nx) + Math.abs(gy - ny);
          const existing = open.find((o) => o.x === nx && o.y === ny);
          if (existing) {
            existing.g = tentativeG;
            existing.f = tentativeG + h;
          } else {
            open.push({ x: nx, y: ny, g: tentativeG, f: tentativeG + h });
          }
        }
      }
    }

    return [];
  }
}
