import { z } from 'zod';

export const FacingSchema = z.enum(['up', 'down', 'left', 'right']);
export type Facing = z.infer<typeof FacingSchema>;

export const MovementPrimitiveSchema = z.enum([
  'occupy_face',
  'group_interact',
  'orbit_anchor',
  'pulse_motion',
  'patrol_route',
  'rest_static',
]);
export type MovementPrimitive = z.infer<typeof MovementPrimitiveSchema>;

export interface Condition {
  flag?: string;
  notFlag?: string;
  minResource?: { id: string; value: number };
  maxResource?: { id: string; value: number };
  hasItem?: { id: string; qty?: number };
  minAffinity?: { npcId: string; value: number };
  minHour?: number;
  maxHour?: number;
  weatherIn?: string[];
  dayGte?: number;
  mapId?: string;
  all?: Condition[];
  any?: Condition[];
}

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.object({
    flag: z.string().optional(),
    notFlag: z.string().optional(),
    minResource: z.object({ id: z.string(), value: z.number() }).optional(),
    maxResource: z.object({ id: z.string(), value: z.number() }).optional(),
    hasItem: z.object({ id: z.string(), qty: z.number().int().positive().optional() }).optional(),
    minAffinity: z.object({ npcId: z.string(), value: z.number() }).optional(),
    minHour: z.number().min(0).max(24).optional(),
    maxHour: z.number().min(0).max(24).optional(),
    weatherIn: z.array(z.string()).optional(),
    dayGte: z.number().int().min(1).optional(),
    mapId: z.string().optional(),
    all: z.array(ConditionSchema).optional(),
    any: z.array(ConditionSchema).optional(),
  })
);

export const TimeTintSchema = z.object({
  id: z.string(),
  label: z.string(),
  startHour: z.number().min(0).max(24),
  endHour: z.number().min(0).max(24),
  rgba: z.string(),
});

export const WeatherWeightSchema = z.object({
  tag: z.string(),
  label: z.string(),
  weight: z.number().positive(),
  particleRecipeId: z.string().optional(),
  ambientTint: z.string().optional(),
});

export const CalendarConfigSchema = z.object({
  cycles: z.array(z.string()).min(1),
  daysPerCycle: z.number().int().min(1).max(90),
  weekdays: z.array(z.string()).min(1),
  dayStartHour: z.number().min(0).max(23),
  lateOrCurfewHour: z.number().min(1).max(24),
  forceRolloverHour: z.number().min(1).max(24),
  lateOrCurfewLabel: z.string().default('夜深'),
  realMinutesPerGameHour: z.number().positive().default(5),
  timeTints: z.array(TimeTintSchema),
  weatherWeights: z.array(WeatherWeightSchema).min(1),
});
export type CalendarConfig = z.infer<typeof CalendarConfigSchema>;

export const ActivityDefSchema = z.object({
  id: z.string(),
  label: z.string(),
  primitive: MovementPrimitiveSchema,
  anchorTag: z.string(),
  bubbles: z.array(z.string()).min(1),
  speed: z.number().positive().default(1.8),
});
export type ActivityDef = z.infer<typeof ActivityDefSchema>;

export const ResourceDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  icon: z.string(),
  initial: z.number(),
  min: z.number().default(0),
  max: z.number().optional(),
  dailyResetTo: z.number().optional(),
  showInHud: z.boolean().default(true),
  isCurrency: z.boolean().default(false),
  color: z.string().default('#f59e0b'),
});
export type ResourceDef = z.infer<typeof ResourceDefSchema>;

export const ItemEffectSchema = z.object({
  resourceDeltas: z.record(z.string(), z.number()).optional(),
  setFlags: z.record(z.string(), z.boolean()).optional(),
  grantItems: z.array(z.object({ id: z.string(), qty: z.number().int() })).optional(),
  tileAction: z.string().optional(),
  hotspotAction: z.string().optional(),
  message: z.string().optional(),
  affinityBonus: z.number().optional(),
});

export const ItemDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  icon: z.string(),
  category: z.enum(['tool', 'spell', 'seed', 'consumable', 'gift', 'key', 'material']),
  target: z.enum(['tile', 'npc', 'hotspot', 'self']),
  consumable: z.boolean().default(false),
  giftable: z.boolean().default(false),
  initialQty: z.number().int().min(0).default(0),
  price: z.number().min(0).default(0),
  resourceCost: z.record(z.string(), z.number()).optional(),
  effect: ItemEffectSchema.optional(),
});
export type ItemDef = z.infer<typeof ItemDefSchema>;

export const StatefulTileStageSchema = z.object({
  stage: z.number().int().min(0),
  label: z.string(),
  tileVisual: z.string(),
  autoAdvanceOnRollover: z.boolean().default(false),
  requiresEnvTags: z.array(z.string()).optional(),
  nextStageOnRollover: z.number().int().min(0).optional(),
  actionTransitions: z.array(
    z.object({
      action: z.string(),
      nextStage: z.number().int().min(0),
      grantItems: z.array(z.object({ id: z.string(), qty: z.number().int() })).optional(),
      resourceDeltas: z.record(z.string(), z.number()).optional(),
      message: z.string().optional(),
    })
  ).default([]),
});

export const StatefulTileDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  mapId: z.string(),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  initialStage: z.number().int().min(0).default(0),
  stages: z.array(StatefulTileStageSchema).min(1),
});
export type StatefulTileDef = z.infer<typeof StatefulTileDefSchema>;

export const ParticleRecipeSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(['rain', 'snow', 'petals', 'fireflies', 'candle_sparks', 'stardust', 'leaves']),
  color: z.string(),
  secondaryColor: z.string().optional(),
  density: z.number().min(4).max(120).default(36),
  speedX: z.number().default(0),
  speedY: z.number().default(24),
  size: z.number().min(1).max(8).default(3),
  opacity: z.number().min(0.1).max(1).default(0.7),
});
export type ParticleRecipe = z.infer<typeof ParticleRecipeSchema>;

export const WarpSchema = z.object({
  id: z.string(),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().min(1).default(1),
  height: z.number().int().min(1).default(1),
  targetMapId: z.string(),
  targetX: z.number().int().min(0),
  targetY: z.number().int().min(0),
  targetFacing: FacingSchema.default('down'),
  trigger: z.enum(['step', 'interact']).default('step'),
  label: z.string().optional(),
  lockCondition: ConditionSchema.optional(),
  lockedMessage: z.string().optional(),
});
export type Warp = z.infer<typeof WarpSchema>;

export const HotspotEffectSchema = z.object({
  kind: z.enum(['rest', 'shop', 'mailbox', 'container', 'read', 'story_trigger', 'unlock_flag', 'sell_box']),
  title: z.string(),
  text: z.string().optional(),
  shopItemIds: z.array(z.string()).optional(),
  grantItems: z.array(z.object({ id: z.string(), qty: z.number().int() })).optional(),
  resourceDeltas: z.record(z.string(), z.number()).optional(),
  setFlags: z.record(z.string(), z.boolean()).optional(),
  appendWorldBook: z.string().optional(),
  requiredHotspotAction: z.string().optional(),
});

export const HotspotSchema = z.object({
  id: z.string(),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().min(1).default(1),
  height: z.number().int().min(1).default(1),
  label: z.string(),
  icon: z.string().optional(),
  trigger: z.enum(['interact', 'step', 'item_action']).default('interact'),
  condition: ConditionSchema.optional(),
  cooldown: z.enum(['none', 'daily', 'once']).default('none'),
  effect: HotspotEffectSchema,
});
export type Hotspot = z.infer<typeof HotspotSchema>;

export const AnchorSchema = z.object({
  id: z.string(),
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  facing: FacingSchema.default('down'),
  tags: z.array(z.string()).min(1),
  groupId: z.string().optional(),
});
export type Anchor = z.infer<typeof AnchorSchema>;

export const MapLayerSchema = z.object({
  name: z.string(),
  kind: z.enum(['ground', 'decor', 'overhead']),
  data: z.array(z.string()), // width * height tile IDs
});

export const UniversalMapSchema = z.object({
  mapId: z.string(),
  zoneId: z.string(),
  displayName: z.string(),
  indoor: z.boolean().default(false),
  tileSize: z.number().int().min(8).max(64).default(16),
  width: z.number().int().min(6).max(128),
  height: z.number().int().min(6).max(128),
  layers: z.array(MapLayerSchema).min(1),
  collision: z.array(z.number().int().min(0).max(1)), // width * height
  warps: z.array(WarpSchema).default([]),
  hotspots: z.array(HotspotSchema).default([]),
  anchors: z.array(AnchorSchema).default([]),
});
export type UniversalMap = z.infer<typeof UniversalMapSchema>;

export const ScheduleSlotSchema = z.object({
  startHour: z.number().min(0).max(24),
  endHour: z.number().min(0).max(24),
  mapId: z.string(),
  activityId: z.string(),
  anchorTag: z.string().optional(),
});
export type ScheduleSlot = z.infer<typeof ScheduleSlotSchema>;

export const ScheduleOverrideSchema = z.object({
  id: z.string(),
  label: z.string(),
  priority: z.number().int().default(10),
  condition: ConditionSchema,
  slots: z.array(ScheduleSlotSchema).min(1),
});
export type ScheduleOverride = z.infer<typeof ScheduleOverrideSchema>;

export const PsychAxisSchema = z.object({
  id: z.string(),
  name: z.string(),
  initial: z.number().min(0).max(100).default(50),
  lowLabel: z.string(),
  highLabel: z.string(),
  thresholdNote: z.string().optional(),
});

export const CharacterAppearanceSchema = z.object({
  skinTone: z.string(),
  hairColor: z.string(),
  outfitPrimary: z.string(),
  outfitSecondary: z.string(),
  accessory: z.enum(['none', 'hat', 'apron', 'glasses', 'scarf', 'cloak', 'hood', 'badge']).default('none'),
  hairStyle: z.enum(['short', 'long', 'bob', 'spiky', 'bun']).default('short'),
});

export const CharacterCardSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  bio: z.string(),
  speechStyle: z.string(),
  hiddenSecret: z.string(),
  relationships: z.record(z.string(), z.string()).default({}),
  giftPreferences: z.object({
    loved: z.array(z.string()).default([]),
    liked: z.array(z.string()).default([]),
    disliked: z.array(z.string()).default([]),
  }),
  initialAffinity: z.number().min(-100).max(100).default(15),
  psychAxes: z.array(PsychAxisSchema).default([]),
  personalWorldBook: z.array(z.string()).default([]),
  appearance: CharacterAppearanceSchema,
  defaultSchedule: z.array(ScheduleSlotSchema).min(1),
  scheduleOverrides: z.array(ScheduleOverrideSchema).default([]),
  greetings: z.array(z.string()).min(1),
});
export type CharacterCard = z.infer<typeof CharacterCardSchema>;

export const TriggerDefSchema = z.object({
  id: z.string(),
  name: z.string(),
  once: z.boolean().default(true),
  condition: ConditionSchema,
  effect: z.object({
    setFlags: z.record(z.string(), z.boolean()).optional(),
    resourceDeltas: z.record(z.string(), z.number()).optional(),
    grantItems: z.array(z.object({ id: z.string(), qty: z.number().int() })).optional(),
    appendWorldBook: z.string().optional(),
    toastMessage: z.string().optional(),
    queueMail: z.object({
      sender: z.string(),
      subject: z.string(),
      body: z.string(),
      attachItems: z.array(z.object({ id: z.string(), qty: z.number().int() })).optional(),
      attachResources: z.record(z.string(), z.number()).optional(),
    }).optional(),
  }),
});
export type TriggerDef = z.infer<typeof TriggerDefSchema>;

export const TimelineEventStatusSchema = z.enum([
  'planned',
  'foreshadowing',
  'active',
  'resolved',
  'altered',
]);
export type TimelineEventStatus = z.infer<typeof TimelineEventStatusSchema>;

export const TimelineEventSchema = z.object({
  id: z.string(),
  title: z.string(),
  source: z.enum(['authored', 'ai_planned']).default('authored'),
  triggerDay: z.number().int().min(1),
  triggerCondition: ConditionSchema.optional(),
  startHour: z.number().min(0).max(24).default(9),
  endHour: z.number().min(0).max(24).default(21),
  locationMapId: z.string(),
  involvedNpcIds: z.array(z.string()).default([]),
  foreshadowDays: z.number().int().min(0).max(14).default(1),
  foreshadowRumor: z.string(),
  publicNotice: z.string(),
  promptBrief: z.string(),
  envOverride: z.string().optional(),
  scheduleOverrides: z.array(
    z.object({
      npcId: z.string(),
      mapId: z.string(),
      activityId: z.string(),
      anchorTag: z.string().optional(),
      startHour: z.number().min(0).max(24),
      endHour: z.number().min(0).max(24),
    })
  ).default([]),
  defaultAftermath: z.object({
    summary: z.string(),
    worldBookEntry: z.string(),
    resourceDeltas: z.record(z.string(), z.number()).optional(),
    relationDeltas: z.record(z.string(), z.number()).optional(),
    setFlags: z.record(z.string(), z.boolean()).optional(),
  }),
  status: TimelineEventStatusSchema.default('planned'),
  resolvedSummary: z.string().optional(),
});
export type TimelineEvent = z.infer<typeof TimelineEventSchema>;

export const WorldPackSchema = z.object({
  schemaVersion: z.string().default('1.0.0'),
  id: z.string().min(1),
  name: z.string().min(1),
  tagline: z.string().default(''),
  genreTag: z.string().default('Sandbox AIRP'),
  homeSpawn: z.object({
    mapId: z.string(),
    x: z.number().int().min(0),
    y: z.number().int().min(0),
    facing: FacingSchema.default('down'),
  }),
  calendar: CalendarConfigSchema,
  activities: z.array(ActivityDefSchema).min(1),
  resources: z.array(ResourceDefSchema).min(1),
  items: z.array(ItemDefSchema).default([]),
  statefulTiles: z.array(StatefulTileDefSchema).default([]),
  environmentParticles: z.array(ParticleRecipeSchema).default([]),
  storyFlags: z.record(z.string(), z.boolean()).default({}),
  triggers: z.array(TriggerDefSchema).default([]),
  globalWorldBook: z.array(z.string()).default([]),
  maps: z.array(UniversalMapSchema).min(1),
  characters: z.array(CharacterCardSchema).default([]),
  timelineEvents: z.array(TimelineEventSchema).default([]),
});
export type WorldPack = z.infer<typeof WorldPackSchema>;

export const SkinPaletteSchema = z.object({
  grass: z.string(),
  grassAccent: z.string(),
  path: z.string(),
  water: z.string(),
  waterHighlight: z.string(),
  floor: z.string(),
  floorAccent: z.string(),
  wall: z.string(),
  wallTop: z.string(),
  roof: z.string(),
  furniture: z.string(),
  furnitureAccent: z.string(),
  glow: z.string(),
  uiAccent: z.string(),
});
export type SkinPalette = z.infer<typeof SkinPaletteSchema>;

export const SkinPackSchema = z.object({
  schemaVersion: z.string().default('1.0.0'),
  id: z.string().min(1),
  name: z.string().min(1),
  styleTag: z.string(),
  pixelScale: z.union([z.literal(16), z.literal(32)]),
  palette: SkinPaletteSchema,
  coverImageUrl: z.string().optional(),
  // Unified asset key convention: tileset:{id}, char:{characterId}, portrait:{characterId}, item:{itemId}
  customSpriteSheets: z.record(z.string(), z.string()).default({}),
});
export type SkinPack = z.infer<typeof SkinPackSchema>;

export const DeltaSettlementSchema = z.object({
  summary: z.string().max(400),
  memories: z.array(
    z.object({
      npcId: z.string(),
      text: z.string().max(240),
    })
  ).default([]),
  relationDeltas: z.record(z.string(), z.number().min(-25).max(25)).default({}),
  psychDeltas: z.record(z.string(), z.record(z.string(), z.number().min(-25).max(25))).default({}),
  resourceDeltas: z.record(z.string(), z.number().min(-500).max(500)).default({}),
  setFlags: z.record(z.string(), z.boolean()).default({}),
});
export type DeltaSettlement = z.infer<typeof DeltaSettlementSchema>;

export const PublishConfigSchema = z.object({
  gameTitle: z.string().min(1),
  shortName: z.string().min(1).max(12),
  version: z.string().default('1.0.0'),
  introText: z.string().default(''),
  iconDataUrl: z.string().optional(),
  coverDataUrl: z.string().optional(),
  lockChronicleToPlayerView: z.boolean().default(true),
  themeColor: z.string().default('#0f172a'),
  enableTouchControlsAuto: z.boolean().default(true),
});
export type PublishConfig = z.infer<typeof PublishConfigSchema>;

export const ModelSlotConfigSchema = z.object({
  provider: z.enum(['offline', 'openai_compat', 'gemini_rest']).default('offline'),
  baseUrl: z.string().default('https://api.openai.com/v1'),
  apiKey: z.string().default(''),
  model: z.string().default('gpt-4o-mini'),
});
export type ModelSlotConfig = z.infer<typeof ModelSlotConfigSchema>;

export const LLMConfigSchema = z.object({
  reasoning: ModelSlotConfigSchema,
  balanced: ModelSlotConfigSchema,
  fast: ModelSlotConfigSchema,
});
export type LLMConfig = z.infer<typeof LLMConfigSchema>;

export const BundledProjectSchema = z.object({
  publishConfig: PublishConfigSchema,
  worldPack: WorldPackSchema,
  skinPack: SkinPackSchema,
  exportedAt: z.string(),
});
export type BundledProject = z.infer<typeof BundledProjectSchema>;

export interface MailMessage {
  id: string;
  dayDelivered: number;
  sender: string;
  subject: string;
  body: string;
  read: boolean;
  claimed: boolean;
  attachItems?: Array<{ id: string; qty: number }>;
  attachResources?: Record<string, number>;
}

export interface ChronicleEntry {
  id: string;
  eventId: string;
  day: number;
  cycleName: string;
  title: string;
  summary: string;
  outcome: 'resolved' | 'altered';
}

export interface DayRolloverReport {
  fromDay: number;
  toDay: number;
  cycleName: string;
  weekday: string;
  weatherLabel: string;
  evolvedTiles: string[];
  mailDelivered: string[];
  resourceChanges: Array<{ id: string; name: string; delta: number; value: number }>;
  chronicleUpdates: string[];
  memoryNotes: string[];
  reason: 'rest_hotspot' | 'hud_sleep' | 'force_rollover';
}

export interface GameSaveState {
  slotId: string;
  worldId: string;
  savedAt: string;
  day: number;
  hour: number; // 0..24 continuous float
  weatherTag: string;
  player: {
    mapId: string;
    x: number;
    y: number;
    facing: Facing;
  };
  resources: Record<string, number>;
  inventory: Record<string, number>;
  selectedHotbarIndex: number;
  storyFlags: Record<string, boolean>;
  firedTriggers: string[];
  hotspotCooldowns: Record<string, { lastDay: number; usedOnce?: boolean }>;
  statefulTileStages: Record<string, number>;
  npcAffinity: Record<string, number>;
  npcPsych: Record<string, Record<string, number>>;
  npcMemories: Record<string, string[]>;
  npcRumors: Record<string, string[]>;
  globalWorldBookAdditions: string[];
  eventStatuses: Record<string, TimelineEventStatus>;
  eventSummaries: Record<string, string>;
  chronicle: ChronicleEntry[];
  mailbox: MailMessage[];
  pendingMail: Omit<MailMessage, 'id' | 'dayDelivered' | 'read' | 'claimed'>[];
}
