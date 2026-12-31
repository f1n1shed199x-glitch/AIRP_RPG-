import { Anchor, Facing, Hotspot, UniversalMap, UniversalMapSchema, Warp } from './types';

export interface TiledProperty {
  name: string;
  type?: string;
  value: unknown;
}

export interface TiledObject {
  id: number;
  name: string;
  type?: string;
  class?: string;
  x: number;
  y: number;
  width?: number;
  height?: number;
  properties?: TiledProperty[];
}

export interface TiledLayer {
  id?: number;
  name: string;
  type: 'tilelayer' | 'objectgroup';
  width?: number;
  height?: number;
  data?: number[];
  objects?: TiledObject[];
  properties?: TiledProperty[];
}

export interface TiledMapJson {
  type?: 'map';
  version?: string;
  tiledversion?: string;
  orientation?: string;
  renderorder?: string;
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  layers: TiledLayer[];
  tilesets?: Array<{
    firstgid: number;
    name: string;
    tileMapping?: Record<number, string>;
  }>;
  properties?: TiledProperty[];
}

export interface MapAdapter<TExternal = unknown> {
  readonly formatName: string;
  importMap(raw: TExternal, fallbackMeta?: { mapId?: string; zoneId?: string; displayName?: string }): UniversalMap;
  exportMap(map: UniversalMap): TExternal;
}

const DEFAULT_GID_TO_TILE: Record<number, string> = {
  0: '',
  1: 'grass',
  2: 'path',
  3: 'water',
  4: 'wood_floor',
  5: 'stone_floor',
  6: 'wall_stone',
  7: 'wall_wood',
  8: 'roof',
  9: 'tree',
  10: 'flowers',
  11: 'fence',
  12: 'table',
  13: 'bed',
  14: 'bookshelf',
  15: 'counter',
  16: 'fountain',
  17: 'mailbox',
  18: 'cauldron',
  19: 'carpet',
  20: 'door',
  21: 'soil_untilled',
  22: 'bench',
  23: 'lantern',
  24: 'crates',
  25: 'podium',
  26: 'rune_floor',
  27: 'astrolabe',
  28: 'banner',
};

const TILE_TO_DEFAULT_GID: Record<string, number> = Object.fromEntries(
  Object.entries(DEFAULT_GID_TO_TILE).map(([k, v]) => [v, Number(k)])
);

function getProp<T>(props: TiledProperty[] | undefined, name: string, fallback: T): T {
  const found = props?.find((p) => p.name === name);
  return found !== undefined ? (found.value as T) : fallback;
}

export function fromTiledJson(
  tiled: TiledMapJson,
  fallbackMeta?: { mapId?: string; zoneId?: string; displayName?: string }
): UniversalMap {
  const width = Math.max(6, tiled.width || 16);
  const height = Math.max(6, tiled.height || 12);
  const tileSize = tiled.tilewidth || 16;

  const customGidMap: Record<number, string> = { ...DEFAULT_GID_TO_TILE };
  if (tiled.tilesets) {
    for (const ts of tiled.tilesets) {
      if (ts.tileMapping) {
        for (const [gidStr, tileKey] of Object.entries(ts.tileMapping)) {
          customGidMap[Number(gidStr)] = tileKey;
        }
      }
    }
  }

  const mapId = getProp<string>(tiled.properties, 'mapId', fallbackMeta?.mapId || `tiled_map_${Date.now()}`);
  const zoneId = getProp<string>(tiled.properties, 'zoneId', fallbackMeta?.zoneId || 'zone_imported');
  const displayName = getProp<string>(tiled.properties, 'displayName', fallbackMeta?.displayName || mapId);
  const indoor = Boolean(getProp<boolean>(tiled.properties, 'indoor', false));

  const layers: UniversalMap['layers'] = [];
  let collision = new Array<number>(width * height).fill(0);
  const warps: Warp[] = [];
  const hotspots: Hotspot[] = [];
  const anchors: Anchor[] = [];

  for (const layer of tiled.layers || []) {
    if (layer.type === 'tilelayer' && Array.isArray(layer.data)) {
      const lower = layer.name.toLowerCase();
      if (lower === 'collision' || lower === 'collisions' || lower === 'solid') {
        collision = layer.data.slice(0, width * height).map((v) => (v > 0 ? 1 : 0));
        while (collision.length < width * height) collision.push(0);
      } else {
        const kind: 'ground' | 'decor' | 'overhead' =
          lower.includes('overhead') || lower.includes('roof')
            ? 'overhead'
            : lower.includes('decor') || lower.includes('object') || lower.includes('furniture')
            ? 'decor'
            : 'ground';
        const data = layer.data.slice(0, width * height).map((gid) => customGidMap[gid] ?? (gid > 0 ? 'grass' : ''));
        while (data.length < width * height) data.push('');
        layers.push({ name: layer.name, kind, data });
      }
    } else if (layer.type === 'objectgroup' && Array.isArray(layer.objects)) {
      for (const obj of layer.objects) {
        const kind = (obj.class || obj.type || layer.name || '').toLowerCase();
        const tx = Math.max(0, Math.min(width - 1, Math.floor(obj.x / tileSize)));
        const ty = Math.max(0, Math.min(height - 1, Math.floor(obj.y / tileSize)));
        const tw = Math.max(1, Math.round((obj.width || tileSize) / tileSize));
        const th = Math.max(1, Math.round((obj.height || tileSize) / tileSize));

        if (kind.includes('warp') || kind.includes('portal') || kind.includes('door')) {
          warps.push({
            id: obj.name || `warp_${obj.id}`,
            x: tx,
            y: ty,
            width: tw,
            height: th,
            targetMapId: getProp<string>(obj.properties, 'targetMapId', mapId),
            targetX: getProp<number>(obj.properties, 'targetX', 2),
            targetY: getProp<number>(obj.properties, 'targetY', 2),
            targetFacing: getProp<Facing>(obj.properties, 'targetFacing', 'down'),
            trigger: getProp<'step' | 'interact'>(obj.properties, 'trigger', 'step'),
            label: getProp<string>(obj.properties, 'label', obj.name || '出口'),
          });
        } else if (kind.includes('anchor') || kind.includes('npc') || kind.includes('seat')) {
          const rawTags = getProp<string>(obj.properties, 'tags', 'idle');
          const tags = Array.isArray(rawTags)
            ? (rawTags as string[])
            : String(rawTags)
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
          anchors.push({
            id: obj.name || `anchor_${obj.id}`,
            x: tx,
            y: ty,
            facing: getProp<Facing>(obj.properties, 'facing', 'down'),
            tags: tags.length > 0 ? tags : ['idle'],
            groupId: getProp<string | undefined>(obj.properties, 'groupId', undefined),
          });
        } else if (kind.includes('hotspot') || kind.includes('interact')) {
          const effectKind = getProp<Hotspot['effect']['kind']>(obj.properties, 'effectKind', 'read');
          hotspots.push({
            id: obj.name || `hotspot_${obj.id}`,
            x: tx,
            y: ty,
            width: tw,
            height: th,
            label: getProp<string>(obj.properties, 'label', obj.name || '互动点'),
            trigger: getProp<'interact' | 'step' | 'item_action'>(obj.properties, 'trigger', 'interact'),
            cooldown: getProp<'none' | 'daily' | 'once'>(obj.properties, 'cooldown', 'none'),
            effect: {
              kind: effectKind,
              title: getProp<string>(obj.properties, 'title', obj.name || '观察'),
              text: getProp<string>(obj.properties, 'text', '这里似乎藏着某种故事。'),
            },
          });
        }
      }
    }
  }

  if (layers.length === 0) {
    layers.push({
      name: 'ground',
      kind: 'ground',
      data: new Array<string>(width * height).fill(indoor ? 'wood_floor' : 'grass'),
    });
  }

  return UniversalMapSchema.parse({
    mapId,
    zoneId,
    displayName,
    indoor,
    tileSize,
    width,
    height,
    layers,
    collision,
    warps,
    hotspots,
    anchors,
  });
}

export function toTiledJson(map: UniversalMap): TiledMapJson {
  const tileLayers: TiledLayer[] = map.layers.map((layer, idx) => ({
    id: idx + 1,
    name: layer.name,
    type: 'tilelayer',
    width: map.width,
    height: map.height,
    data: layer.data.map((key) => TILE_TO_DEFAULT_GID[key] ?? (key ? 1 : 0)),
  }));

  tileLayers.push({
    id: tileLayers.length + 1,
    name: 'collision',
    type: 'tilelayer',
    width: map.width,
    height: map.height,
    data: map.collision,
  });

  let nextObjId = 1;
  const objects: TiledObject[] = [
    ...map.warps.map((w) => ({
      id: nextObjId++,
      name: w.id,
      class: 'warp',
      x: w.x * map.tileSize,
      y: w.y * map.tileSize,
      width: w.width * map.tileSize,
      height: w.height * map.tileSize,
      properties: [
        { name: 'targetMapId', type: 'string', value: w.targetMapId },
        { name: 'targetX', type: 'int', value: w.targetX },
        { name: 'targetY', type: 'int', value: w.targetY },
        { name: 'targetFacing', type: 'string', value: w.targetFacing },
        { name: 'trigger', type: 'string', value: w.trigger },
        { name: 'label', type: 'string', value: w.label || w.id },
      ],
    })),
    ...map.anchors.map((a) => ({
      id: nextObjId++,
      name: a.id,
      class: 'anchor',
      x: a.x * map.tileSize,
      y: a.y * map.tileSize,
      width: map.tileSize,
      height: map.tileSize,
      properties: [
        { name: 'facing', type: 'string', value: a.facing },
        { name: 'tags', type: 'string', value: a.tags.join(',') },
        ...(a.groupId ? [{ name: 'groupId', type: 'string', value: a.groupId }] : []),
      ],
    })),
    ...map.hotspots.map((h) => ({
      id: nextObjId++,
      name: h.id,
      class: 'hotspot',
      x: h.x * map.tileSize,
      y: h.y * map.tileSize,
      width: h.width * map.tileSize,
      height: h.height * map.tileSize,
      properties: [
        { name: 'label', type: 'string', value: h.label },
        { name: 'trigger', type: 'string', value: h.trigger },
        { name: 'cooldown', type: 'string', value: h.cooldown },
        { name: 'effectKind', type: 'string', value: h.effect.kind },
        { name: 'title', type: 'string', value: h.effect.title },
        { name: 'text', type: 'string', value: h.effect.text || '' },
      ],
    })),
  ];

  tileLayers.push({
    id: tileLayers.length + 1,
    name: 'objects',
    type: 'objectgroup',
    objects,
  });

  return {
    type: 'map',
    version: '1.10',
    tiledversion: '1.10.2',
    orientation: 'orthogonal',
    renderorder: 'right-down',
    width: map.width,
    height: map.height,
    tilewidth: map.tileSize,
    tileheight: map.tileSize,
    layers: tileLayers,
    tilesets: [
      {
        firstgid: 1,
        name: 'airp_universal_tiles',
        tileMapping: DEFAULT_GID_TO_TILE,
      },
    ],
    properties: [
      { name: 'mapId', type: 'string', value: map.mapId },
      { name: 'zoneId', type: 'string', value: map.zoneId },
      { name: 'displayName', type: 'string', value: map.displayName },
      { name: 'indoor', type: 'bool', value: map.indoor },
    ],
  };
}

export const TiledMapAdapter: MapAdapter<TiledMapJson> = {
  formatName: 'Tiled JSON (.tmj / .json)',
  importMap: fromTiledJson,
  exportMap: toTiledJson,
};
