import {
  SkinPack,
  SkinPackSchema,
  WorldPack,
  WorldPackSchema,
  Condition,
} from './types';

export interface ValidationIssue {
  id: string;
  severity: 'error' | 'warning';
  code: string;
  path: string;
  targetType: 'world' | 'map' | 'warp' | 'anchor' | 'hotspot' | 'character' | 'timeline' | 'item' | 'skin';
  targetId: string;
  mapId?: string;
  message: string;
  suggestion: string;
}

export interface ValidationReport {
  valid: boolean;
  errorCount: number;
  warningCount: number;
  issues: ValidationIssue[];
}

const VALID_SPRITE_KEY_PREFIXES = ['tileset:', 'char:', 'portrait:', 'item:'] as const;

export class PackValidator {
  static validate(world: WorldPack, skin: SkinPack): ValidationReport {
    const issues: ValidationIssue[] = [];
    let seq = 1;
    const push = (issue: Omit<ValidationIssue, 'id'>) => {
      issues.push({ ...issue, id: `issue_${seq++}` });
    };

    // 1. Zod schema conformance
    const worldRes = WorldPackSchema.safeParse(world);
    if (!worldRes.success) {
      for (const err of worldRes.error.issues) {
        push({
          severity: 'error',
          code: 'SCHEMA_WORLD_INVALID',
          path: err.path.join('.'),
          targetType: 'world',
          targetId: world?.id || 'world',
          message: `WorldPack 字段校验失败 (${err.path.join('.') || 'root'}): ${err.message}`,
          suggestion: '请对照标准 WorldPack Schema 修正字段类型或补全必填项。',
        });
      }
    }

    const skinRes = SkinPackSchema.safeParse(skin);
    if (!skinRes.success) {
      for (const err of skinRes.error.issues) {
        push({
          severity: 'error',
          code: 'SCHEMA_SKIN_INVALID',
          path: err.path.join('.'),
          targetType: 'skin',
          targetId: skin?.id || 'skin',
          message: `SkinPack 字段校验失败 (${err.path.join('.') || 'root'}): ${err.message}`,
          suggestion: '请检查 SkinPack 的 pixelScale (16 | 32) 与调色板配置。',
        });
      }
    }

    if (!world || !Array.isArray(world.maps)) {
      return this.finalize(issues);
    }

    // Build lookup indexes
    const mapById = new Map(world.maps.map((m) => [m.mapId, m]));
    const npcById = new Map((world.characters || []).map((c) => [c.id, c]));
    const activityById = new Map((world.activities || []).map((a) => [a.id, a]));
    const itemById = new Map((world.items || []).map((i) => [i.id, i]));
    const evidenceById = new Map((world.evidences || []).map((e) => [e.id, e]));
    const resourceById = new Map((world.resources || []).map((r) => [r.id, r]));
    const particleById = new Map((world.environmentParticles || []).map((p) => [p.id, p]));
    const weatherTags = new Set((world.calendar?.weatherWeights || []).map((w) => w.tag));

    // Anchor tag index per map
    const mapAnchorTags = new Map<string, Set<string>>();
    for (const m of world.maps) {
      const tags = new Set<string>();
      for (const a of m.anchors) {
        for (const t of a.tags) tags.add(t);
      }
      mapAnchorTags.set(m.mapId, tags);
    }

    // 2. Calendar clock invariant
    if (world.calendar) {
      if (world.calendar.dayStartHour >= world.calendar.lateOrCurfewHour) {
        push({
          severity: 'error',
          code: 'CALENDAR_HOURS_ORDER',
          path: 'calendar.dayStartHour',
          targetType: 'world',
          targetId: world.id,
          message: `起始时间 (${world.calendar.dayStartHour}) 必须早于深夜/宵禁时间 (${world.calendar.lateOrCurfewHour})。`,
          suggestion: '请调整历法时段使 dayStartHour < lateOrCurfewHour <= forceRolloverHour。',
        });
      }
      if (world.calendar.lateOrCurfewHour > world.calendar.forceRolloverHour) {
        push({
          severity: 'error',
          code: 'CALENDAR_ROLLOVER_ORDER',
          path: 'calendar.forceRolloverHour',
          targetType: 'world',
          targetId: world.id,
          message: `强制跨日时间 (${world.calendar.forceRolloverHour}) 不能早于宵禁时间 (${world.calendar.lateOrCurfewHour})。`,
          suggestion: '建议将 forceRolloverHour 设为 24。',
        });
      }
      for (const w of world.calendar.weatherWeights) {
        if (w.particleRecipeId && !particleById.has(w.particleRecipeId)) {
          push({
            severity: 'warning',
            code: 'MISSING_PARTICLE_RECIPE',
            path: `calendar.weatherWeights.${w.tag}`,
            targetType: 'world',
            targetId: w.tag,
            message: `天气 "${w.label}" 引用了不存在的粒子配方 "${w.particleRecipeId}"。`,
            suggestion: '在 environmentParticles 中补充对应配方 ID，或清空该引用。',
          });
        }
      }
    }

    // 3. Home spawn check
    const spawnMap = mapById.get(world.homeSpawn?.mapId);
    if (!spawnMap) {
      push({
        severity: 'error',
        code: 'DANGLING_HOME_SPAWN',
        path: 'homeSpawn.mapId',
        targetType: 'world',
        targetId: world.homeSpawn?.mapId || 'unknown',
        message: `出生点 homeSpawn 指向不存在的地图 "${world.homeSpawn?.mapId}"。`,
        suggestion: '请将 homeSpawn.mapId 设为已存在的室内或出生场景 mapId。',
      });
    } else {
      const { x, y } = world.homeSpawn;
      if (x < 0 || x >= spawnMap.width || y < 0 || y >= spawnMap.height) {
        push({
          severity: 'error',
          code: 'HOME_SPAWN_OOB',
          path: 'homeSpawn',
          targetType: 'map',
          targetId: spawnMap.mapId,
          mapId: spawnMap.mapId,
          message: `出生点坐标 (${x}, ${y}) 超出地图 ${spawnMap.displayName} 尺寸 (${spawnMap.width}x${spawnMap.height})。`,
          suggestion: '调整出生点坐标至合法可通行地块内。',
        });
      } else if (spawnMap.collision[y * spawnMap.width + x] === 1) {
        push({
          severity: 'warning',
          code: 'HOME_SPAWN_BLOCKED',
          path: 'homeSpawn',
          targetType: 'map',
          targetId: spawnMap.mapId,
          mapId: spawnMap.mapId,
          message: `出生点 (${x}, ${y}) 位于碰撞阻挡瓦片上，可能导致玩家卡住。`,
          suggestion: '将出生点移至碰撞值为 0 的空地。',
        });
      }
    }

    const validateCondition = (cond: Condition | undefined, path: string, targetType: ValidationIssue['targetType'], targetId: string, mapId?: string) => {
      if (!cond) return;
      if (cond.minResource && !resourceById.has(cond.minResource.id)) {
        push({
          severity: 'error',
          code: 'INVALID_CONDITION_RESOURCE',
          path,
          targetType,
          targetId,
          mapId,
          message: `条件引用了不存在的数值资源 "${cond.minResource.id}"。`,
          suggestion: '在 resources 中声明该资源或修正条件 ID。',
        });
      }
      if (cond.maxResource && !resourceById.has(cond.maxResource.id)) {
        push({
          severity: 'error',
          code: 'INVALID_CONDITION_RESOURCE',
          path,
          targetType,
          targetId,
          mapId,
          message: `条件引用了不存在的数值资源 "${cond.maxResource.id}"。`,
          suggestion: '在 resources 中声明该资源或修正条件 ID。',
        });
      }
      if (cond.hasItem && !itemById.has(cond.hasItem.id)) {
        push({
          severity: 'error',
          code: 'INVALID_CONDITION_ITEM',
          path,
          targetType,
          targetId,
          mapId,
          message: `条件引用了不存在的道具/技能 "${cond.hasItem.id}"。`,
          suggestion: '在 items 中添加该物品或修正 ID。',
        });
      }
      if (cond.minAffinity && !npcById.has(cond.minAffinity.npcId)) {
        push({
          severity: 'error',
          code: 'INVALID_CONDITION_NPC',
          path,
          targetType,
          targetId,
          mapId,
          message: `好感条件引用了不存在的角色 "${cond.minAffinity.npcId}"。`,
          suggestion: '检查 characters 中的角色 ID。',
        });
      }
      if (cond.hasEvidence && !evidenceById.has(cond.hasEvidence)) {
        push({
          severity: 'error',
          code: 'INVALID_CONDITION_EVIDENCE',
          path,
          targetType,
          targetId,
          mapId,
          message: `条件引用了不存在的证物 "${cond.hasEvidence}"。`,
          suggestion: '请在 evidences 列表中注册该证物或修正 ID。',
        });
      }
      if (cond.vitalStateIs && !npcById.has(cond.vitalStateIs.npcId)) {
        push({
          severity: 'error',
          code: 'INVALID_CONDITION_VITAL_NPC',
          path,
          targetType,
          targetId,
          mapId,
          message: `生命状态条件引用了不存在的角色 "${cond.vitalStateIs.npcId}"。`,
          suggestion: '检查 characters 中的角色 ID。',
        });
      }
      if (cond.arcStageIs && !npcById.has(cond.arcStageIs.npcId)) {
        push({
          severity: 'error',
          code: 'INVALID_CONDITION_ARC_NPC',
          path,
          targetType,
          targetId,
          mapId,
          message: `弧光阶段条件引用了不存在的角色 "${cond.arcStageIs.npcId}"。`,
          suggestion: '检查 characters 中的角色 ID。',
        });
      }
      if (cond.all) cond.all.forEach((c, i) => validateCondition(c, `${path}.all[${i}]`, targetType, targetId, mapId));
      if (cond.any) cond.any.forEach((c, i) => validateCondition(c, `${path}.any[${i}]`, targetType, targetId, mapId));
    };

    // 4. Maps, Warps, Hotspots, Anchors
    let hasRestHotspot = false;
    for (const m of world.maps) {
      const expectedLen = m.width * m.height;
      if (m.collision.length !== expectedLen) {
        push({
          severity: 'error',
          code: 'MAP_COLLISION_LENGTH',
          path: `maps.${m.mapId}.collision`,
          targetType: 'map',
          targetId: m.mapId,
          mapId: m.mapId,
          message: `地图 "${m.displayName}" 碰撞数组长度 (${m.collision.length}) 与网格 (${expectedLen}) 不一致。`,
          suggestion: '重新导出或修正 collision 数组长度为 width * height。',
        });
      }
      for (const layer of m.layers) {
        if (layer.data.length !== expectedLen) {
          push({
            severity: 'error',
            code: 'MAP_LAYER_LENGTH',
            path: `maps.${m.mapId}.layers.${layer.name}`,
            targetType: 'map',
            targetId: m.mapId,
            mapId: m.mapId,
            message: `地图 "${m.displayName}" 图层 "${layer.name}" 长度 (${layer.data.length}) 与网格 (${expectedLen}) 不一致。`,
            suggestion: '确保每个瓦片层均包含 width * height 个瓦片键。',
          });
        }
      }
      for (const w of m.warps) {
        const target = mapById.get(w.targetMapId);
        if (!target) {
          push({
            severity: 'error',
            code: 'DANGLING_WARP',
            path: `maps.${m.mapId}.warps.${w.id}`,
            targetType: 'warp',
            targetId: w.id,
            mapId: m.mapId,
            message: `传送点 "${w.label || w.id}" 指向不存在的目标地图 "${w.targetMapId}"。`,
            suggestion: '修改 targetMapId 为有效场景，或导入缺失的地图文件。',
          });
        } else if (w.targetX < 0 || w.targetX >= target.width || w.targetY < 0 || w.targetY >= target.height) {
          push({
            severity: 'error',
            code: 'WARP_TARGET_OOB',
            path: `maps.${m.mapId}.warps.${w.id}`,
            targetType: 'warp',
            targetId: w.id,
            mapId: m.mapId,
            message: `传送点 "${w.label || w.id}" 落点 (${w.targetX}, ${w.targetY}) 超出目标地图边界。`,
            suggestion: '调整 targetX/targetY 至目标地图合法范围内。',
          });
        }
        validateCondition(w.lockCondition, `maps.${m.mapId}.warps.${w.id}.lockCondition`, 'warp', w.id, m.mapId);
      }

      for (const h of m.hotspots) {
        if (h.effect.kind === 'rest') hasRestHotspot = true;
        validateCondition(h.condition, `maps.${m.mapId}.hotspots.${h.id}.condition`, 'hotspot', h.id, m.mapId);
        if (h.effect.shopItemIds) {
          for (const itemId of h.effect.shopItemIds) {
            if (!itemById.has(itemId)) {
              push({
                severity: 'error',
                code: 'INVALID_SHOP_ITEM',
                path: `maps.${m.mapId}.hotspots.${h.id}.effect.shopItemIds`,
                targetType: 'hotspot',
                targetId: h.id,
                mapId: m.mapId,
                message: `商店热点 "${h.label}" 包含未注册物品 "${itemId}"。`,
                suggestion: '在 items 列表中补充该物品定义。',
              });
            }
          }
        }
      }
    }

    if (!hasRestHotspot) {
      push({
        severity: 'warning',
        code: 'NO_REST_HOTSPOT',
        path: 'maps',
        targetType: 'world',
        targetId: world.id,
        message: '世界地图中尚未配置任何 rest（休息/跨日）热点。',
        suggestion: '建议在出生室内场景放置床铺/休息热点，完善跨日体验。',
      });
    }

    // 5. Stateful tiles
    for (const st of world.statefulTiles || []) {
      const m = mapById.get(st.mapId);
      if (!m) {
        push({
          severity: 'error',
          code: 'STATEFUL_TILE_INVALID_MAP',
          path: `statefulTiles.${st.id}`,
          targetType: 'map',
          targetId: st.id,
          message: `演进地块 "${st.name}" 绑定了不存在的地图 "${st.mapId}"。`,
          suggestion: '修正 mapId 至有效地图。',
        });
      } else if (st.x >= m.width || st.y >= m.height) {
        push({
          severity: 'error',
          code: 'STATEFUL_TILE_OOB',
          path: `statefulTiles.${st.id}`,
          targetType: 'map',
          targetId: st.id,
          mapId: m.mapId,
          message: `演进地块 "${st.name}" (${st.x}, ${st.y}) 超出地图范围。`,
          suggestion: '将其坐标调整到地图边界内。',
        });
      }
    }

    // 6. Characters, schedules & anchorTag coverage
    for (const c of world.characters || []) {
      const checkSlot = (slot: { mapId: string; activityId: string; anchorTag?: string }, slotPath: string) => {
        const m = mapById.get(slot.mapId);
        if (!m) {
          push({
            severity: 'error',
            code: 'SCHEDULE_INVALID_MAP',
            path: slotPath,
            targetType: 'character',
            targetId: c.id,
            message: `角色 "${c.name}" 日程引用了不存在的地图 "${slot.mapId}"。`,
            suggestion: '选择有效的场景 mapId。',
          });
          return;
        }
        const act = activityById.get(slot.activityId);
        if (!act) {
          push({
            severity: 'error',
            code: 'SCHEDULE_INVALID_ACTIVITY',
            path: slotPath,
            targetType: 'character',
            targetId: c.id,
            mapId: slot.mapId,
            message: `角色 "${c.name}" 日程引用了不存在的行为 "${slot.activityId}"。`,
            suggestion: '在 activities 词典中添加该动作或改用已有动作。',
          });
          return;
        }
        const requiredTag = slot.anchorTag || act.anchorTag;
        const availableTags = mapAnchorTags.get(slot.mapId);
        if (!availableTags || !availableTags.has(requiredTag)) {
          push({
            severity: 'warning',
            code: 'MISSING_ANCHOR_TAG',
            path: slotPath,
            targetType: 'anchor',
            targetId: requiredTag,
            mapId: slot.mapId,
            message: `角色 "${c.name}" 在地图 "${m.displayName}" 执行 "${act.label}" 需要锚点标签 "${requiredTag}"，但该地图未声明。`,
            suggestion: `请在 "${m.displayName}" 中添加带 "${requiredTag}" 标签的锚点，避免 NPC 原地回退站立。`,
          });
        }
      };

      c.defaultSchedule.forEach((slot, idx) => checkSlot(slot, `characters.${c.id}.defaultSchedule[${idx}]`));
      c.scheduleOverrides.forEach((ov, oi) => {
        validateCondition(ov.condition, `characters.${c.id}.scheduleOverrides[${oi}].condition`, 'character', c.id);
        ov.slots.forEach((slot, si) => checkSlot(slot, `characters.${c.id}.scheduleOverrides[${oi}].slots[${si}]`));
      });
    }

    // 7. Timeline events
    for (const ev of world.timelineEvents || []) {
      if (!mapById.has(ev.locationMapId)) {
        push({
          severity: 'error',
          code: 'TIMELINE_INVALID_MAP',
          path: `timelineEvents.${ev.id}.locationMapId`,
          targetType: 'timeline',
          targetId: ev.id,
          message: `大事件 "${ev.title}" 指向不存在的地图 "${ev.locationMapId}"。`,
          suggestion: '请在大事件编排台中重新指定有效场景。',
        });
      }
      for (const npcId of ev.involvedNpcIds) {
        if (!npcById.has(npcId)) {
          push({
            severity: 'error',
            code: 'TIMELINE_INVALID_NPC',
            path: `timelineEvents.${ev.id}.involvedNpcIds`,
            targetType: 'timeline',
            targetId: ev.id,
            message: `大事件 "${ev.title}" 引用了不存在的角色 "${npcId}"。`,
            suggestion: '从涉及角色中移除无效 ID 或补充对应人物卡。',
          });
        }
      }
      if (ev.envOverride && !weatherTags.has(ev.envOverride) && !particleById.has(ev.envOverride)) {
        push({
          severity: 'warning',
          code: 'TIMELINE_UNKNOWN_ENV',
          path: `timelineEvents.${ev.id}.envOverride`,
          targetType: 'timeline',
          targetId: ev.id,
          message: `大事件 "${ev.title}" 的环境覆写 "${ev.envOverride}" 未在天气或粒子配方中注册。`,
          suggestion: '改为已注册的天气标签或环境粒子配方 ID。',
        });
      }
    }

    // 7b. Evidences, Secrets & Endings
    for (const sec of world.secrets || []) {
      for (const knowerId of sec.initialKnowerIds) {
        if (!npcById.has(knowerId)) {
          push({
            severity: 'error',
            code: 'SECRET_INVALID_KNOWER',
            path: `secrets.${sec.id}.initialKnowerIds`,
            targetType: 'world',
            targetId: sec.id,
            message: `秘密 "${sec.id}" 引用了不存在的初始知情角色 "${knowerId}"。`,
            suggestion: '移除无效角色 ID 或补充对应人物卡。',
          });
        }
      }
    }
    for (const end of world.endings || []) {
      validateCondition(end.when, `endings.${end.id}.when`, 'world', end.id);
    }

    // 7c. Character lies referencing evidences
    for (const c of world.characters || []) {
      for (const lie of c.lies || []) {
        for (const evId of lie.brokenByEvidenceIds) {
          if (!evidenceById.has(evId)) {
            push({
              severity: 'error',
              code: 'LIE_INVALID_EVIDENCE',
              path: `characters.${c.id}.lies.${lie.id}`,
              targetType: 'character',
              targetId: c.id,
              message: `角色 "${c.name}" 的谎言 "${lie.topic}" 引用了不存在的证物 "${evId}"。`,
              suggestion: '请在 evidences 中补充对应证物定义。',
            });
          }
        }
      }
    }

    // 8. SkinPack customSpriteSheets naming convention
    if (skin && skin.customSpriteSheets) {
      for (const [key, val] of Object.entries(skin.customSpriteSheets)) {
        const hasValidPrefix = VALID_SPRITE_KEY_PREFIXES.some((p) => key.startsWith(p));
        if (!hasValidPrefix) {
          push({
            severity: 'warning',
            code: 'SKIN_ASSET_KEY_CONVENTION',
            path: `skin.customSpriteSheets.${key}`,
            targetType: 'skin',
            targetId: key,
            message: `皮肤自定义资源键 "${key}" 不符合命名约定（tileset:* / char:* / portrait:* / item:*）。`,
            suggestion: '请按统一资产键前缀重命名以确保运行时自动识别。',
          });
        }
        if (key.startsWith('char:') && !npcById.has(key.slice(5))) {
          push({
            severity: 'warning',
            code: 'SKIN_ORPHAN_CHAR_SPRITE',
            path: `skin.customSpriteSheets.${key}`,
            targetType: 'skin',
            targetId: key,
            message: `自定义角色贴图 "${key}" 对应的角色 ID 在当前 WorldPack 中不存在。`,
            suggestion: '检查角色 ID 是否一致，或清理冗余贴图。',
          });
        }
        if (!val || typeof val !== 'string') {
          push({
            severity: 'error',
            code: 'SKIN_EMPTY_ASSET_URL',
            path: `skin.customSpriteSheets.${key}`,
            targetType: 'skin',
            targetId: key,
            message: `皮肤资源 "${key}" 路径或 Data URL 为空。`,
            suggestion: '重新上传 PNG 图片或移除该条目。',
          });
        }
      }
    }

    return this.finalize(issues);
  }

  private static finalize(issues: ValidationIssue[]): ValidationReport {
    const errorCount = issues.filter((i) => i.severity === 'error').length;
    const warningCount = issues.filter((i) => i.severity === 'warning').length;
    return {
      valid: errorCount === 0,
      errorCount,
      warningCount,
      issues,
    };
  }
}
