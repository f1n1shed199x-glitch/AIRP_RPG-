import { z } from 'zod';
import {
  AcousticZone,
  AcousticZoneSchema,
  Anchor,
  AnchorSchema,
  CharacterCard,
  CharacterCardSchema,
  ConditionSchema,
  EndingDef,
  EndingDefSchema,
  EvidenceDef,
  EvidenceDefSchema,
  Hotspot,
  HotspotSchema,
  PackValidator,
  SecretDef,
  SecretDefSchema,
  SkinPack,
  TimelineEvent,
  TimelineEventSchema,
  ValidationReport,
  Warp,
  WarpSchema,
  WorldPack,
} from '@airp/schema';

const WorldMetaPatchSchema = z
  .object({
    name: z.string().min(1).optional(),
    tagline: z.string().optional(),
    genreTag: z.string().optional(),
  })
  .strict();

const ObjectiveItemSchema = z
  .object({
    id: z.string().trim().min(1),
    title: z.string().trim().min(1),
    hint: z.string(),
    when: ConditionSchema.optional(),
    doneWhen: ConditionSchema,
  })
  .strict();

export const EditOpSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('set_world_meta'), patch: WorldMetaPatchSchema }).strict(),
  z.object({
    type: z.literal('set_tile_collision'),
    mapId: z.string().trim().min(1),
    changes: z.array(z.object({ x: z.number().int().min(0), y: z.number().int().min(0), value: z.union([z.literal(0), z.literal(1)]) }).strict()).min(1),
  }).strict(),
  z.object({ type: z.literal('upsert_warp'), mapId: z.string().trim().min(1), warp: WarpSchema }).strict(),
  z.object({ type: z.literal('delete_warp'), mapId: z.string().trim().min(1), warpId: z.string().trim().min(1) }).strict(),
  z.object({ type: z.literal('upsert_hotspot'), mapId: z.string().trim().min(1), hotspot: HotspotSchema }).strict(),
  z.object({ type: z.literal('delete_hotspot'), mapId: z.string().trim().min(1), hotspotId: z.string().trim().min(1) }).strict(),
  z.object({ type: z.literal('upsert_anchor'), mapId: z.string().trim().min(1), anchor: AnchorSchema }).strict(),
  z.object({ type: z.literal('delete_anchor'), mapId: z.string().trim().min(1), anchorId: z.string().trim().min(1) }).strict(),
  z.object({ type: z.literal('upsert_acoustic_zone'), mapId: z.string().trim().min(1), zone: AcousticZoneSchema }).strict(),
  z.object({ type: z.literal('delete_acoustic_zone'), mapId: z.string().trim().min(1), zoneId: z.string().trim().min(1) }).strict(),
  z.object({ type: z.literal('upsert_character'), character: CharacterCardSchema }).strict(),
  z.object({ type: z.literal('delete_character'), characterId: z.string().trim().min(1) }).strict(),
  z.object({ type: z.literal('upsert_timeline_event'), event: TimelineEventSchema }).strict(),
  z.object({ type: z.literal('delete_timeline_event'), eventId: z.string().trim().min(1) }).strict(),
  z.object({ type: z.literal('upsert_evidence'), evidence: EvidenceDefSchema }).strict(),
  z.object({ type: z.literal('delete_evidence'), evidenceId: z.string().trim().min(1) }).strict(),
  z.object({ type: z.literal('upsert_secret'), secret: SecretDefSchema }).strict(),
  z.object({ type: z.literal('delete_secret'), secretId: z.string().trim().min(1) }).strict(),
  z.object({ type: z.literal('upsert_ending'), ending: EndingDefSchema }).strict(),
  z.object({ type: z.literal('delete_ending'), endingId: z.string().trim().min(1) }).strict(),
  z.object({ type: z.literal('upsert_objective'), objective: ObjectiveItemSchema }).strict(),
  z.object({ type: z.literal('delete_objective'), objectiveId: z.string().trim().min(1) }).strict(),
]);

export function validateEditOpsBatch(
  rawOps: unknown,
  world: WorldPack
): { valid: true; ops: EditOp[] } | { valid: false; errors: string[] } {
  if (!Array.isArray(rawOps) || rawOps.length === 0) {
    return { valid: false, errors: ['ops 必须为非空数组'] };
  }
  const mapById = new Map(world.maps.map((m) => [m.mapId, m]));
  const parsedOps: EditOp[] = [];
  const errors: string[] = [];

  for (let i = 0; i < rawOps.length; i++) {
    const res = EditOpSchema.safeParse(rawOps[i]);
    if (!res.success) {
      errors.push(`ops[${i}] 格式无效: ${res.error.issues.map((is) => `${is.path.join('.') || 'root'}:${is.message}`).join(', ')}`);
      continue;
    }
    const op = res.data as EditOp;
    if ('mapId' in op && op.mapId) {
      const m = mapById.get(op.mapId);
      if (!m) {
        errors.push(`ops[${i}] 引用了不存在的地图: ${op.mapId}`);
        continue;
      }
      if (op.type === 'set_tile_collision') {
        const bad = op.changes.find((c) => c.x >= m.width || c.y >= m.height);
        if (bad) {
          errors.push(`ops[${i}] 碰撞坐标越界: (${bad.x},${bad.y}) 超出 ${m.width}×${m.height}`);
          continue;
        }
      } else if (op.type === 'upsert_warp') {
        const w = op.warp;
        if (w.x + w.width > m.width || w.y + w.height > m.height) {
          errors.push(`ops[${i}] 传送点矩形越界: (${w.x},${w.y} ${w.width}×${w.height}) 超出 ${m.width}×${m.height}`);
          continue;
        }
        const tm = mapById.get(w.targetMapId);
        if (!tm) {
          errors.push(`ops[${i}] 传送点目标地图不存在: ${w.targetMapId}`);
          continue;
        }
        if (w.targetX >= tm.width || w.targetY >= tm.height) {
          errors.push(`ops[${i}] 传送点落点越界: (${w.targetX},${w.targetY}) 超出 ${tm.width}×${tm.height}`);
          continue;
        }
      } else if (op.type === 'upsert_hotspot') {
        const h = op.hotspot;
        if (h.x + h.width > m.width || h.y + h.height > m.height) {
          errors.push(`ops[${i}] 热点矩形越界: (${h.x},${h.y} ${h.width}×${h.height}) 超出 ${m.width}×${m.height}`);
          continue;
        }
      } else if (op.type === 'upsert_anchor') {
        const a = op.anchor;
        if (a.x >= m.width || a.y >= m.height) {
          errors.push(`ops[${i}] 锚点坐标越界: (${a.x},${a.y}) 超出 ${m.width}×${m.height}`);
          continue;
        }
      } else if (op.type === 'upsert_acoustic_zone') {
        const z = op.zone;
        if (z.x + z.width > m.width || z.y + z.height > m.height) {
          errors.push(`ops[${i}] 隔音区矩形越界: (${z.x},${z.y} ${z.width}×${z.height}) 超出 ${m.width}×${m.height}`);
          continue;
        }
      }
    }
    parsedOps.push(op);
  }

  if (errors.length > 0) return { valid: false, errors };
  return { valid: true, ops: parsedOps };
}

export type EditOp =
  | { type: 'set_world_meta'; patch: Partial<Pick<WorldPack, 'name' | 'tagline' | 'genreTag'>> }
  | { type: 'set_tile_collision'; mapId: string; changes: Array<{ x: number; y: number; value: 0 | 1 }> }
  | { type: 'upsert_warp'; mapId: string; warp: Warp }
  | { type: 'delete_warp'; mapId: string; warpId: string }
  | { type: 'upsert_hotspot'; mapId: string; hotspot: Hotspot }
  | { type: 'delete_hotspot'; mapId: string; hotspotId: string }
  | { type: 'upsert_anchor'; mapId: string; anchor: Anchor }
  | { type: 'delete_anchor'; mapId: string; anchorId: string }
  | { type: 'upsert_acoustic_zone'; mapId: string; zone: AcousticZone }
  | { type: 'delete_acoustic_zone'; mapId: string; zoneId: string }
  | { type: 'upsert_character'; character: CharacterCard }
  | { type: 'delete_character'; characterId: string }
  | { type: 'upsert_timeline_event'; event: TimelineEvent }
  | { type: 'delete_timeline_event'; eventId: string }
  | { type: 'upsert_evidence'; evidence: EvidenceDef }
  | { type: 'delete_evidence'; evidenceId: string }
  | { type: 'upsert_secret'; secret: SecretDef }
  | { type: 'delete_secret'; secretId: string }
  | { type: 'upsert_ending'; ending: EndingDef }
  | { type: 'delete_ending'; endingId: string }
  | { type: 'upsert_objective'; objective: NonNullable<WorldPack['objectives']>[number] }
  | { type: 'delete_objective'; objectiveId: string }
  | { type: 'replace_world'; nextWorld: WorldPack };

export interface EditCommand {
  id: string;
  baseRevision: number;
  author: 'user' | 'co_creator_ai' | 'import';
  reason: string;
  ops: EditOp[];
  createdAt: string;
}

export type EditCommandDraft = Omit<EditCommand, 'id' | 'baseRevision' | 'createdAt'>;

export interface EditCommandPreview {
  nextWorld: WorldPack;
  summaryLines: string[];
  validationBefore: ValidationReport;
  validationAfter: ValidationReport;
  newErrorCount: number;
  reachabilityWarnings: string[];
}

function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

function upsertById<T>(list: T[] | undefined, item: T, getId: (x: T) => string): { next: T[]; updated: boolean } {
  const arr = list ? [...list] : [];
  const id = getId(item);
  const idx = arr.findIndex((x) => getId(x) === id);
  if (idx >= 0) {
    arr[idx] = deepClone(item);
    return { next: arr, updated: true };
  }
  arr.push(deepClone(item));
  return { next: arr, updated: false };
}

export function applyEditCommand(
  world: WorldPack,
  command: Pick<EditCommand, 'ops'>
): { nextWorld: WorldPack; summaryLines: string[] } {
  let next = deepClone(world);
  const summaryLines: string[] = [];

  for (const op of command.ops) {
    switch (op.type) {
      case 'replace_world': {
        next = deepClone(op.nextWorld);
        summaryLines.push(`更新工程状态：${next.name}`);
        break;
      }
      case 'set_world_meta': {
        const allowed: Partial<Pick<WorldPack, 'name' | 'tagline' | 'genreTag'>> = {};
        if (typeof op.patch.name === 'string' && op.patch.name.trim()) allowed.name = op.patch.name;
        if (typeof op.patch.tagline === 'string') allowed.tagline = op.patch.tagline;
        if (typeof op.patch.genreTag === 'string') allowed.genreTag = op.patch.genreTag;
        next = { ...next, ...allowed };
        summaryLines.push(`修改世界信息：${Object.keys(allowed).join('、') || '无变化'}`);
        break;
      }
      case 'set_tile_collision': {
        const map = next.maps.find((m) => m.mapId === op.mapId);
        if (!map) {
          summaryLines.push(`跳过：未找到地图 ${op.mapId}`);
          break;
        }
        if (!Array.isArray(op.changes)) {
          summaryLines.push(`跳过：碰撞变更列表无效`);
          break;
        }
        let changed = 0;
        for (const ch of op.changes) {
          if (ch.x < 0 || ch.y < 0 || ch.x >= map.width || ch.y >= map.height) continue;
          const idx = ch.y * map.width + ch.x;
          if (map.collision[idx] !== ch.value) {
            map.collision[idx] = ch.value;
            changed += 1;
          }
        }
        summaryLines.push(`在「${map.displayName}」修改了 ${changed || op.changes.length} 格碰撞属性`);
        break;
      }
      case 'upsert_warp': {
        const map = next.maps.find((m) => m.mapId === op.mapId);
        if (!map) {
          summaryLines.push(`跳过：未找到地图 ${op.mapId}`);
          break;
        }
        const res = upsertById(map.warps, op.warp, (w) => w.id);
        map.warps = res.next;
        summaryLines.push(`${res.updated ? '更新' : '新增'}传送点「${op.warp.label || op.warp.id}」(${map.displayName} → ${op.warp.targetMapId})`);
        break;
      }
      case 'delete_warp': {
        const map = next.maps.find((m) => m.mapId === op.mapId);
        if (!map) break;
        map.warps = map.warps.filter((w) => w.id !== op.warpId);
        summaryLines.push(`删除传送点 ${op.warpId}（${map.displayName}）`);
        break;
      }
      case 'upsert_hotspot': {
        const map = next.maps.find((m) => m.mapId === op.mapId);
        if (!map) {
          summaryLines.push(`跳过：未找到地图 ${op.mapId}`);
          break;
        }
        const res = upsertById(map.hotspots, op.hotspot, (h) => h.id);
        map.hotspots = res.next;
        summaryLines.push(`${res.updated ? '更新' : '新增'}交互热点「${op.hotspot.label}」@${map.displayName}(${op.hotspot.x},${op.hotspot.y})`);
        break;
      }
      case 'delete_hotspot': {
        const map = next.maps.find((m) => m.mapId === op.mapId);
        if (!map) break;
        map.hotspots = map.hotspots.filter((h) => h.id !== op.hotspotId);
        summaryLines.push(`删除热点 ${op.hotspotId}（${map.displayName}）`);
        break;
      }
      case 'upsert_anchor': {
        const map = next.maps.find((m) => m.mapId === op.mapId);
        if (!map) break;
        const res = upsertById(map.anchors, op.anchor, (a) => a.id);
        map.anchors = res.next;
        summaryLines.push(`${res.updated ? '更新' : '新增'}锚点「${op.anchor.id}」[${op.anchor.tags.join(',')}]`);
        break;
      }
      case 'delete_anchor': {
        const map = next.maps.find((m) => m.mapId === op.mapId);
        if (!map) break;
        map.anchors = map.anchors.filter((a) => a.id !== op.anchorId);
        summaryLines.push(`删除锚点 ${op.anchorId}`);
        break;
      }
      case 'upsert_acoustic_zone': {
        const map = next.maps.find((m) => m.mapId === op.mapId);
        if (!map) break;
        const res = upsertById(map.acousticZones, op.zone, (z) => z.id);
        map.acousticZones = res.next;
        summaryLines.push(`${res.updated ? '更新' : '新增'}隔音区「${op.zone.label}」@${map.displayName}(${op.zone.x},${op.zone.y} ${op.zone.width}×${op.zone.height})`);
        break;
      }
      case 'delete_acoustic_zone': {
        const map = next.maps.find((m) => m.mapId === op.mapId);
        if (!map) break;
        map.acousticZones = (map.acousticZones || []).filter((z) => z.id !== op.zoneId);
        summaryLines.push(`删除隔音区 ${op.zoneId}`);
        break;
      }
      case 'upsert_character': {
        const res = upsertById(next.characters, op.character, (c) => c.id);
        next.characters = res.next;
        summaryLines.push(`${res.updated ? '更新' : '新增'}角色「${op.character.name}」（${op.character.title}）`);
        break;
      }
      case 'delete_character': {
        next.characters = next.characters.filter((c) => c.id !== op.characterId);
        summaryLines.push(`删除角色 ${op.characterId}`);
        break;
      }
      case 'upsert_timeline_event': {
        const res = upsertById(next.timelineEvents, op.event, (e) => e.id);
        next.timelineEvents = res.next;
        summaryLines.push(`${res.updated ? '更新' : '新增'}大事件「${op.event.title}」（第 ${op.event.triggerDay} 日）`);
        break;
      }
      case 'delete_timeline_event': {
        next.timelineEvents = next.timelineEvents.filter((e) => e.id !== op.eventId);
        summaryLines.push(`删除大事件 ${op.eventId}`);
        break;
      }
      case 'upsert_evidence': {
        const res = upsertById(next.evidences, op.evidence, (e) => e.id);
        next.evidences = res.next;
        summaryLines.push(`${res.updated ? '更新' : '新增'}证物「${op.evidence.name}」`);
        break;
      }
      case 'delete_evidence': {
        next.evidences = (next.evidences || []).filter((e) => e.id !== op.evidenceId);
        summaryLines.push(`删除证物 ${op.evidenceId}`);
        break;
      }
      case 'upsert_secret': {
        const res = upsertById(next.secrets, op.secret, (s) => s.id);
        next.secrets = res.next;
        summaryLines.push(`${res.updated ? '更新' : '新增'}秘密「${op.secret.fact.slice(0, 20)}…」`);
        break;
      }
      case 'delete_secret': {
        next.secrets = (next.secrets || []).filter((s) => s.id !== op.secretId);
        summaryLines.push(`删除秘密 ${op.secretId}`);
        break;
      }
      case 'upsert_ending': {
        const res = upsertById(next.endings, op.ending, (e) => e.id);
        next.endings = res.next;
        summaryLines.push(`${res.updated ? '更新' : '新增'}结局「${op.ending.title}」`);
        break;
      }
      case 'delete_ending': {
        next.endings = (next.endings || []).filter((e) => e.id !== op.endingId);
        summaryLines.push(`删除结局 ${op.endingId}`);
        break;
      }
      case 'upsert_objective': {
        const res = upsertById(next.objectives, op.objective, (o) => o.id);
        next.objectives = res.next;
        summaryLines.push(`${res.updated ? '更新' : '新增'}章节目标「${op.objective.title}」`);
        break;
      }
      case 'delete_objective': {
        next.objectives = (next.objectives || []).filter((o) => o.id !== op.objectiveId);
        summaryLines.push(`删除章节目标 ${op.objectiveId}`);
        break;
      }
    }
  }

  return { nextWorld: next, summaryLines };
}

function isRectVisited(
  map: WorldPack['maps'][number],
  visited: Set<number>,
  x: number,
  y: number,
  width: number,
  height: number
): boolean {
  const dirs = [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  for (let dy = 0; dy < height; dy++) {
    for (let dx = 0; dx < width; dx++) {
      const tx = x + dx;
      const ty = y + dy;
      for (const [ox, oy] of dirs) {
        const nx = tx + ox;
        const ny = ty + oy;
        if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
        if (visited.has(ny * map.width + nx)) return true;
      }
    }
  }
  return false;
}

export function checkMapReachability(world: WorldPack): string[] {
  const warnings: string[] = [];
  if (!world.maps.length) return warnings;

  const mapById = new Map(world.maps.map((m) => [m.mapId, m]));
  const spawnMap = mapById.get(world.homeSpawn.mapId);
  if (!spawnMap) {
    warnings.push(`出生点地图 ${world.homeSpawn.mapId} 不存在。`);
    return warnings;
  }

  const visitedByMap = new Map<string, Set<number>>();
  const getVisited = (mapId: string) => {
    let s = visitedByMap.get(mapId);
    if (!s) {
      s = new Set<number>();
      visitedByMap.set(mapId, s);
    }
    return s;
  };

  const sx = Math.max(0, Math.min(spawnMap.width - 1, Math.floor(world.homeSpawn.x)));
  const sy = Math.max(0, Math.min(spawnMap.height - 1, Math.floor(world.homeSpawn.y)));
  if (spawnMap.collision[sy * spawnMap.width + sx] === 1) {
    warnings.push(`出生点 (${sx},${sy}) 位于「${spawnMap.displayName}」的碰撞阻挡格上。`);
    return warnings;
  }

  // True tile-level cross-map BFS starting from homeSpawn
  const queue: Array<{ mapId: string; x: number; y: number }> = [{ mapId: spawnMap.mapId, x: sx, y: sy }];
  getVisited(spawnMap.mapId).add(sy * spawnMap.width + sx);

  const triggeredWarps = new Set<string>();
  const dirs: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (queue.length > 0) {
    const cur = queue.shift()!;
    const curMap = mapById.get(cur.mapId);
    if (!curMap) continue;
    const vis = getVisited(cur.mapId);

    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= curMap.width || ny >= curMap.height) continue;
      const idx = ny * curMap.width + nx;
      if (vis.has(idx) || curMap.collision[idx] === 1) continue;
      vis.add(idx);
      queue.push({ mapId: curMap.mapId, x: nx, y: ny });
    }

    // Trigger any warp reachable from this tile (step warps require overlap; interact warps allow orthogonal adjacency)
    for (const w of curMap.warps) {
      const wKey = `${curMap.mapId}:${w.id}`;
      if (triggeredWarps.has(wKey)) continue;
      const dist =
        Math.abs(cur.x - Math.max(w.x, Math.min(w.x + w.width - 1, cur.x))) +
        Math.abs(cur.y - Math.max(w.y, Math.min(w.y + w.height - 1, cur.y)));
      const canTrigger = w.trigger === 'step' ? dist === 0 : dist <= 1;
      if (!canTrigger) continue;
      triggeredWarps.add(wKey);
      const tMap = mapById.get(w.targetMapId);
      if (!tMap) continue;
      const tx = Math.floor(w.targetX);
      const ty = Math.floor(w.targetY);
      if (tx < 0 || ty < 0 || tx >= tMap.width || ty >= tMap.height) continue;
      const tVis = getVisited(tMap.mapId);
      const tIdx = ty * tMap.width + tx;
      if (!tVis.has(tIdx) && tMap.collision[tIdx] === 0) {
        tVis.add(tIdx);
        queue.push({ mapId: tMap.mapId, x: tx, y: ty });
      }
    }
  }

  for (const m of world.maps) {
    const vis = getVisited(m.mapId);
    if (vis.size === 0) {
      warnings.push(`地图「${m.displayName}」(${m.mapId}) 无法从出生点经可行走路径与传送点到达。`);
      continue;
    }
    for (const w of m.warps) {
      if (!isRectVisited(m, vis, w.x, w.y, w.width, w.height)) {
        warnings.push(`传送点「${w.label || w.id}」(${m.displayName}) 无法从出生点步行抵达（可能被碰撞阻挡或隔绝）。`);
      }
    }
    for (const h of m.hotspots) {
      if (!isRectVisited(m, vis, h.x, h.y, h.width, h.height)) {
        warnings.push(`热点「${h.label}」(${m.displayName}) 无法从出生点步行抵达（可能被碰撞阻挡或隔绝）。`);
      }
    }
  }

  const spawnVisCount = getVisited(spawnMap.mapId).size;
  if (spawnVisCount < 6) {
    warnings.push(`出生点「${spawnMap.displayName}」周围连通的可行走地块仅有 ${spawnVisCount} 格，玩家可能被困住。`);
  }

  return warnings;
}

export function previewEditCommand(
  world: WorldPack,
  skin: SkinPack,
  command: Pick<EditCommand, 'ops'>
): EditCommandPreview {
  const validationBefore = PackValidator.validate(world, skin);
  const { nextWorld, summaryLines } = applyEditCommand(world, command);
  const validationAfter = PackValidator.validate(nextWorld, skin);
  const reachabilityWarnings = checkMapReachability(nextWorld);

  return {
    nextWorld,
    summaryLines,
    validationBefore,
    validationAfter,
    newErrorCount: validationAfter.errorCount - validationBefore.errorCount,
    reachabilityWarnings,
  };
}
