import { AcousticZone, Anchor, Hotspot, UniversalMap, Warp } from '@airp/schema';

export interface GridBlueprint {
  mapId: string;
  zoneId: string;
  displayName: string;
  indoor: boolean;
  tileSize: number;
  width: number;
  height: number;
  baseTile: string;
  wallTile?: string;
  rects?: Array<{ x: number; y: number; w: number; h: number; tile: string; layer?: 'ground' | 'decor' | 'overhead'; solid?: boolean }>;
  tiles?: Array<{ x: number; y: number; tile: string; layer?: 'ground' | 'decor' | 'overhead'; solid?: boolean }>;
  borderSolid?: boolean;
  borderOpenings?: Array<{ x: number; y: number; tile?: string }>;
  warps: Warp[];
  hotspots: Hotspot[];
  anchors: Anchor[];
  acousticZones?: AcousticZone[];
}

export function buildUniversalMap(bp: GridBlueprint): UniversalMap {
  const len = bp.width * bp.height;
  const ground = new Array<string>(len).fill(bp.baseTile);
  const decor = new Array<string>(len).fill('');
  const overhead = new Array<string>(len).fill('');
  const collision = new Array<number>(len).fill(0);

  const idx = (x: number, y: number) => y * bp.width + x;

  if (bp.borderSolid) {
    const wall = bp.wallTile || (bp.indoor ? 'wall_wood' : 'tree');
    for (let x = 0; x < bp.width; x++) {
      decor[idx(x, 0)] = wall;
      collision[idx(x, 0)] = 1;
      decor[idx(x, bp.height - 1)] = wall;
      collision[idx(x, bp.height - 1)] = 1;
    }
    for (let y = 0; y < bp.height; y++) {
      decor[idx(0, y)] = wall;
      collision[idx(0, y)] = 1;
      decor[idx(bp.width - 1, y)] = wall;
      collision[idx(bp.width - 1, y)] = 1;
    }
    for (const op of bp.borderOpenings || []) {
      if (op.x >= 0 && op.x < bp.width && op.y >= 0 && op.y < bp.height) {
        decor[idx(op.x, op.y)] = '';
        if (op.tile) ground[idx(op.x, op.y)] = op.tile;
        collision[idx(op.x, op.y)] = 0;
      }
    }
  }

  for (const r of bp.rects || []) {
    for (let dy = 0; dy < r.h; dy++) {
      for (let dx = 0; dx < r.w; dx++) {
        const x = r.x + dx;
        const y = r.y + dy;
        if (x < 0 || x >= bp.width || y < 0 || y >= bp.height) continue;
        const i = idx(x, y);
        if (r.layer === 'decor') decor[i] = r.tile;
        else if (r.layer === 'overhead') overhead[i] = r.tile;
        else ground[i] = r.tile;
        if (r.solid !== undefined) collision[i] = r.solid ? 1 : 0;
      }
    }
  }

  for (const t of bp.tiles || []) {
    if (t.x < 0 || t.x >= bp.width || t.y < 0 || t.y >= bp.height) continue;
    const i = idx(t.x, t.y);
    if (t.layer === 'decor') decor[i] = t.tile;
    else if (t.layer === 'overhead') overhead[i] = t.tile;
    else ground[i] = t.tile;
    if (t.solid !== undefined) collision[i] = t.solid ? 1 : 0;
  }

  // Ensure warps and anchor spots are passable unless specifically solid interactables
  for (const w of bp.warps) {
    for (let dy = 0; dy < w.height; dy++) {
      for (let dx = 0; dx < w.width; dx++) {
        const i = idx(w.x + dx, w.y + dy);
        if (i >= 0 && i < len) collision[i] = 0;
      }
    }
  }

  return {
    mapId: bp.mapId,
    zoneId: bp.zoneId,
    displayName: bp.displayName,
    indoor: bp.indoor,
    tileSize: bp.tileSize,
    width: bp.width,
    height: bp.height,
    layers: [
      { name: 'ground', kind: 'ground', data: ground },
      { name: 'decor', kind: 'decor', data: decor },
      { name: 'overhead', kind: 'overhead', data: overhead },
    ],
    collision,
    warps: bp.warps,
    hotspots: bp.hotspots,
    anchors: bp.anchors,
    ...(bp.acousticZones ? { acousticZones: bp.acousticZones } : {}),
  };
}
