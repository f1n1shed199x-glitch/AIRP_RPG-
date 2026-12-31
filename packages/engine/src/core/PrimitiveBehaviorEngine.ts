import {
  ActivityDef,
  Anchor,
  CharacterCard,
  Facing,
  ScheduleSlot,
  TimelineEvent,
  TimelineEventStatus,
  UniversalMap,
  VitalState,
  WorldPack,
} from '@airp/schema';
import { ConditionContext, evaluateCondition } from './ConditionEvaluator';
import { GridPoint, MapNavigationCore } from './MapNavigationCore';

export interface LiveNpcAgent {
  id: string;
  mapId: string;
  x: number;
  y: number;
  facing: Facing;
  animFrame: number;
  animTimer: number;
  activityId: string;
  activityLabel: string;
  targetAnchorId?: string;
  path: GridPoint[];
  bubble?: string;
  bubbleTimer: number;
  stateTimer: number;
  patrolIndex: number;
  stuckTimer: number;
  lastPosX: number;
  lastPosY: number;
  pulseOffsetY: number;
}

export class PrimitiveBehaviorEngine {
  private agents = new Map<string, LiveNpcAgent>();

  public initFromWorld(world: WorldPack, ctx: ConditionContext, activeEvents: TimelineEvent[]) {
    this.agents.clear();
    const mapById = new Map(world.maps.map((m) => [m.mapId, m]));
    const actById = new Map(world.activities.map((a) => [a.id, a]));

    for (const char of world.characters) {
      const slot = this.resolveScheduleSlot(char, ctx, activeEvents);
      const map = mapById.get(slot.mapId) || world.maps[0];
      const act = actById.get(slot.activityId) || world.activities[0];
      const anchor = this.pickAnchor(map, slot.anchorTag || act.anchorTag, char.id);
      const sx = anchor ? anchor.x + 0.5 : Math.min(map.width - 2, 3) + 0.5;
      const sy = anchor ? anchor.y + 0.5 : Math.min(map.height - 2, 3) + 0.5;

      this.agents.set(char.id, {
        id: char.id,
        mapId: map.mapId,
        x: sx,
        y: sy,
        facing: anchor?.facing || 'down',
        animFrame: 0,
        animTimer: 0,
        activityId: act.id,
        activityLabel: act.label,
        targetAnchorId: anchor?.id,
        path: [],
        bubble: act.bubbles[0],
        bubbleTimer: 2 + Math.random() * 4,
        stateTimer: 1 + Math.random() * 3,
        patrolIndex: 0,
        stuckTimer: 0,
        lastPosX: sx,
        lastPosY: sy,
        pulseOffsetY: 0,
      });
    }
  }

  public getAgentsInMap(mapId: string, vitalStates?: Record<string, VitalState>): LiveNpcAgent[] {
    const out: LiveNpcAgent[] = [];
    for (const a of this.agents.values()) {
      if (a.mapId !== mapId) continue;
      if (vitalStates && (vitalStates[a.id] ?? 'alive') !== 'alive') continue;
      out.push(a);
    }
    return out;
  }

  /**
   * Detect active NPC pairs occupying the same map (used for offscreen batched encounter simulation).
   */
  public findSameMapEncounters(
    world: WorldPack,
    ctx: ConditionContext,
    activeEvents: TimelineEvent[],
    vitalStates?: Record<string, VitalState>
  ): Array<{ mapId: string; npcIds: string[] }> {
    const byMap = new Map<string, string[]>();
    for (const char of world.characters) {
      if (vitalStates && (vitalStates[char.id] ?? 'alive') !== 'alive') continue;
      const slot = this.resolveScheduleSlot(char, ctx, activeEvents);
      const list = byMap.get(slot.mapId) || [];
      list.push(char.id);
      byMap.set(slot.mapId, list);
    }
    const encounters: Array<{ mapId: string; npcIds: string[] }> = [];
    for (const [mapId, npcIds] of byMap.entries()) {
      if (npcIds.length >= 2) {
        encounters.push({ mapId, npcIds });
      }
    }
    return encounters;
  }

  public getAgent(npcId: string): LiveNpcAgent | undefined {
    return this.agents.get(npcId);
  }

  public getAllAgents(): LiveNpcAgent[] {
    return Array.from(this.agents.values());
  }

  public resolveScheduleSlot(
    char: CharacterCard,
    ctx: ConditionContext,
    activeEvents: TimelineEvent[]
  ): ScheduleSlot {
    // 1. Active TimelineEvent schedule overrides take highest priority
    for (const ev of activeEvents) {
      const match = ev.scheduleOverrides.find(
        (s) => s.npcId === char.id && ctx.hour >= s.startHour && ctx.hour < s.endHour
      );
      if (match) {
        return {
          startHour: match.startHour,
          endHour: match.endHour,
          mapId: match.mapId,
          activityId: match.activityId,
          anchorTag: match.anchorTag,
        };
      }
    }

    // 2. Conditional CharacterCard scheduleOverrides (sorted by priority desc)
    const sortedOverrides = [...(char.scheduleOverrides || [])].sort((a, b) => b.priority - a.priority);
    for (const ov of sortedOverrides) {
      if (evaluateCondition(ov.condition, ctx)) {
        const slot = ov.slots.find((s) => ctx.hour >= s.startHour && ctx.hour < s.endHour);
        if (slot) return slot;
      }
    }

    // 3. Default schedule
    const def = char.defaultSchedule.find((s) => ctx.hour >= s.startHour && ctx.hour < s.endHour);
    return def || char.defaultSchedule[0];
  }

  private pickAnchor(map: UniversalMap, tag: string, seedStr: string, indexOffset = 0): Anchor | undefined {
    const matching = map.anchors.filter((a) => a.tags.includes(tag));
    if (matching.length === 0) return map.anchors[0];
    let hash = 0;
    for (let i = 0; i < seedStr.length; i++) hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
    return matching[(hash + indexOffset) % matching.length];
  }

  public tick(
    dt: number,
    world: WorldPack,
    ctx: ConditionContext,
    eventStatuses: Record<string, TimelineEventStatus>
  ) {
    const activeEvents = world.timelineEvents.filter((ev) => eventStatuses[ev.id] === 'active');
    const mapById = new Map(world.maps.map((m) => [m.mapId, m]));
    const actById = new Map(world.activities.map((a) => [a.id, a]));

    // Precompute occupied tile keys per map for soft avoidance
    const occupiedByMap = new Map<string, Set<string>>();
    for (const a of this.agents.values()) {
      let set = occupiedByMap.get(a.mapId);
      if (!set) {
        set = new Set();
        occupiedByMap.set(a.mapId, set);
      }
      set.add(`${Math.floor(a.x)},${Math.floor(a.y)}`);
    }

    for (const char of world.characters) {
      const agent = this.agents.get(char.id);
      if (!agent) continue;
      if (ctx.npcVitalStates && (ctx.npcVitalStates[char.id] ?? 'alive') !== 'alive') continue;

      const slot = this.resolveScheduleSlot(char, ctx, activeEvents);
      const targetMap = mapById.get(slot.mapId);
      const act: ActivityDef | undefined = actById.get(slot.activityId);
      if (!targetMap || !act) continue;

      const desiredTag = slot.anchorTag || act.anchorTag;

      // Cross-map transition (strict mapId container isolation)
      if (agent.mapId !== targetMap.mapId) {
        const entryWarp = targetMap.warps[0];
        const anchor = this.pickAnchor(targetMap, desiredTag, char.id);
        agent.mapId = targetMap.mapId;
        agent.x = (entryWarp ? entryWarp.x : anchor ? anchor.x : 2) + 0.5;
        agent.y = (entryWarp ? entryWarp.y : anchor ? anchor.y : 2) + 0.5;
        agent.path = [];
        agent.targetAnchorId = anchor?.id;
        agent.activityId = act.id;
        agent.activityLabel = act.label;
        if (anchor) {
          agent.path = MapNavigationCore.findPath(targetMap, agent.x, agent.y, anchor.x, anchor.y);
        }
        continue;
      }

      // Activity changed within same map
      if (agent.activityId !== act.id) {
        agent.activityId = act.id;
        agent.activityLabel = act.label;
        const anchor = this.pickAnchor(targetMap, desiredTag, char.id);
        agent.targetAnchorId = anchor?.id;
        agent.patrolIndex = 0;
        if (anchor) {
          agent.path = MapNavigationCore.findPath(
            targetMap,
            agent.x,
            agent.y,
            anchor.x,
            anchor.y,
            occupiedByMap.get(targetMap.mapId)
          );
        }
      }

      // Update overhead micro-bubble
      agent.bubbleTimer -= dt;
      if (agent.bubbleTimer <= 0) {
        agent.bubbleTimer = 3.5 + Math.random() * 4.5;
        agent.bubble = act.bubbles[Math.floor(Math.random() * act.bubbles.length)];
      }

      // Follow A* path if walking
      if (agent.path.length > 0) {
        const next = agent.path[0];
        const dx = next.x - agent.x;
        const dy = next.y - agent.y;
        const dist = Math.hypot(dx, dy);
        const step = act.speed * dt;

        if (dist <= step + 0.05) {
          agent.x = next.x;
          agent.y = next.y;
          agent.path.shift();
        } else {
          const vx = (dx / dist) * step;
          const vy = (dy / dist) * step;
          const res = MapNavigationCore.moveWithSubstepping(targetMap, agent.x, agent.y, vx, vy, 0.22);
          agent.x = res.x;
          agent.y = res.y;
          agent.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
        }

        // Walk cycle animation
        agent.animTimer += dt;
        if (agent.animTimer >= 0.18) {
          agent.animTimer = 0;
          agent.animFrame = (agent.animFrame + 1) % 4;
        }

        // Stuck timeout recalculation
        if (Math.hypot(agent.x - agent.lastPosX, agent.y - agent.lastPosY) < 0.01) {
          agent.stuckTimer += dt;
          if (agent.stuckTimer > 1.8) {
            agent.stuckTimer = 0;
            const target = agent.path[agent.path.length - 1];
            if (target) {
              agent.path = MapNavigationCore.findPath(targetMap, agent.x, agent.y, target.x, target.y);
            } else {
              agent.path = [];
            }
          }
        } else {
          agent.stuckTimer = 0;
          agent.lastPosX = agent.x;
          agent.lastPosY = agent.y;
        }
        agent.pulseOffsetY = 0;
        continue;
      }

      // Reached anchor: execute 6 movement primitives deterministically
      agent.animFrame = 0;
      agent.stateTimer -= dt;
      agent.pulseOffsetY = 0;
      const anchor = targetMap.anchors.find((a) => a.id === agent.targetAnchorId);

      switch (act.primitive) {
        case 'occupy_face': {
          if (anchor) agent.facing = anchor.facing;
          break;
        }
        case 'rest_static': {
          if (anchor) agent.facing = anchor.facing;
          break;
        }
        case 'pulse_motion': {
          if (anchor) agent.facing = anchor.facing;
          agent.pulseOffsetY = Math.sin(performance.now() * 0.008) * 2.2;
          break;
        }
        case 'group_interact': {
          // Face nearest other NPC in same group or anchor facing
          const peers = this.getAgentsInMap(targetMap.mapId).filter((p) => p.id !== agent.id);
          let nearest: LiveNpcAgent | undefined;
          let bestDist = 4.5;
          for (const p of peers) {
            const d = Math.hypot(p.x - agent.x, p.y - agent.y);
            if (d < bestDist) {
              bestDist = d;
              nearest = p;
            }
          }
          if (nearest) {
            const dx = nearest.x - agent.x;
            const dy = nearest.y - agent.y;
            agent.facing = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
          } else if (anchor) {
            agent.facing = anchor.facing;
          }
          break;
        }
        case 'orbit_anchor': {
          if (agent.stateTimer <= 0 && anchor) {
            agent.stateTimer = 2.8 + Math.random() * 2.4;
            const offsets: Array<[number, number]> = [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
              [0, 0],
            ];
            const [ox, oy] = offsets[Math.floor(Math.random() * offsets.length)];
            const tx = anchor.x + ox;
            const ty = anchor.y + oy;
            if (!MapNavigationCore.isTileBlocked(targetMap, tx, ty)) {
              agent.path = MapNavigationCore.findPath(
                targetMap,
                agent.x,
                agent.y,
                tx,
                ty,
                occupiedByMap.get(targetMap.mapId)
              );
            }
          }
          break;
        }
        case 'patrol_route': {
          if (agent.stateTimer <= 0) {
            const points = targetMap.anchors.filter((a) => a.tags.includes(desiredTag));
            if (points.length > 1) {
              agent.patrolIndex = (agent.patrolIndex + 1) % points.length;
              const nextAnchor = points[agent.patrolIndex];
              agent.targetAnchorId = nextAnchor.id;
              agent.stateTimer = 2.2 + Math.random() * 1.5;
              agent.path = MapNavigationCore.findPath(
                targetMap,
                agent.x,
                agent.y,
                nextAnchor.x,
                nextAnchor.y,
                occupiedByMap.get(targetMap.mapId)
              );
            } else {
              agent.stateTimer = 3;
            }
          }
          break;
        }
      }
    }
  }
}
