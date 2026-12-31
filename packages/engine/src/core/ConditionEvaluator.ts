import { Condition, VitalState } from '@airp/schema';

export interface ConditionContext {
  day: number;
  hour: number;
  weatherTag: string;
  mapId: string;
  resources: Record<string, number>;
  inventory: Record<string, number>;
  storyFlags: Record<string, boolean>;
  npcAffinity: Record<string, number>;
  playerEvidence?: string[];
  npcVitalStates?: Record<string, VitalState>;
  npcArcStates?: Record<string, string>;
}

export function evaluateCondition(cond: Condition | undefined, ctx: ConditionContext): boolean {
  if (!cond) return true;

  if (cond.flag !== undefined && !ctx.storyFlags[cond.flag]) return false;
  if (cond.notFlag !== undefined && Boolean(ctx.storyFlags[cond.notFlag])) return false;

  if (cond.minResource) {
    const val = ctx.resources[cond.minResource.id] ?? 0;
    if (val < cond.minResource.value) return false;
  }
  if (cond.maxResource) {
    const val = ctx.resources[cond.maxResource.id] ?? 0;
    if (val > cond.maxResource.value) return false;
  }
  if (cond.hasItem) {
    const qty = ctx.inventory[cond.hasItem.id] ?? 0;
    if (qty < (cond.hasItem.qty ?? 1)) return false;
  }
  if (cond.hasEvidence !== undefined) {
    if (!ctx.playerEvidence?.includes(cond.hasEvidence)) return false;
  }
  if (cond.minAffinity) {
    const aff = ctx.npcAffinity[cond.minAffinity.npcId] ?? 0;
    if (aff < cond.minAffinity.value) return false;
  }
  if (cond.vitalStateIs) {
    const actual = ctx.npcVitalStates?.[cond.vitalStateIs.npcId] ?? 'alive';
    if (actual !== cond.vitalStateIs.state) return false;
  }
  if (cond.arcStageIs) {
    const actual = ctx.npcArcStates?.[cond.arcStageIs.npcId];
    if (actual !== cond.arcStageIs.stageId) return false;
  }
  if (cond.minHour !== undefined && ctx.hour < cond.minHour) return false;
  if (cond.maxHour !== undefined && ctx.hour > cond.maxHour) return false;
  if (cond.weatherIn && cond.weatherIn.length > 0 && !cond.weatherIn.includes(ctx.weatherTag)) return false;
  if (cond.dayGte !== undefined && ctx.day < cond.dayGte) return false;
  if (cond.mapId !== undefined && ctx.mapId !== cond.mapId) return false;

  if (cond.all && !cond.all.every((c) => evaluateCondition(c, ctx))) return false;
  if (cond.any && cond.any.length > 0 && !cond.any.some((c) => evaluateCondition(c, ctx))) return false;

  return true;
}
