import {
  ArcRuntimeState,
  BackstageEntry,
  CharacterCard,
  ChronicleEntry,
  DayRolloverReport,
  DeltaSettlement,
  EndingDef,
  Facing,
  GameSaveState,
  Hotspot,
  ItemDef,
  MailMessage,
  MemoryRecord,
  MilestoneSnapshot,
  OffscreenSceneSummary,
  ParticleRecipe,
  SkinPack,
  TimelineEvent,
  TimelineEventStatus,
  UniversalMap,
  VitalState,
  WorldPack,
} from '@airp/schema';
import { CanvasRenderer } from './CanvasRenderer';
import { ConditionContext, evaluateCondition } from './ConditionEvaluator';
import { MapNavigationCore } from './MapNavigationCore';
import { NarrativeKernel } from './NarrativeKernel';
import { LiveNpcAgent, PrimitiveBehaviorEngine } from './PrimitiveBehaviorEngine';

export interface NearbyInteractable {
  kind: 'npc' | 'hotspot' | 'stateful_tile' | 'warp';
  id: string;
  label: string;
  sublabel?: string;
}

export interface RuntimeSnapshot {
  worldId: string;
  mapId: string;
  zoneId: string;
  mapName: string;
  day: number;
  cycleName: string;
  dayInCycle: number;
  weekday: string;
  hour: number;
  timeText: string;
  isLateOrCurfew: boolean;
  lateLabel: string;
  timeScale: number;
  paused: boolean;
  clockMode: 'realtime' | 'slot';
  currentSlotLabel: string;
  weatherTag: string;
  weatherLabel: string;
  resources: Record<string, number>;
  inventory: Record<string, number>;
  selectedHotbarIndex: number;
  storyFlags: Record<string, boolean>;
  playerEvidence: string[];
  npcVitalStates: Record<string, VitalState>;
  npcArcStates: Record<string, ArcRuntimeState>;
  brokenLieIds: string[];
  npcAffinity: Record<string, number>;
  npcPsych: Record<string, Record<string, number>>;
  npcMemories: Record<string, string[]>;
  npcRumors: Record<string, string[]>;
  backstageFeed: BackstageEntry[];
  nightWhispers: string[];
  milestones: MilestoneSnapshot[];
  activeEnding: EndingDef | null;
  latestBackstageToast: string | null;
  globalWorldBookAdditions: string[];
  eventStatuses: Record<string, TimelineEventStatus>;
  eventSummaries: Record<string, string>;
  activeEvents: TimelineEvent[];
  foreshadowingEvents: TimelineEvent[];
  chronicle: ChronicleEntry[];
  mailbox: MailMessage[];
  unreadMailCount: number;
  nearbyInteractable: NearbyInteractable | null;
  activeEventAtCurrentMap: TimelineEvent | null;
  activeObjective: { title: string; hint: string } | null;
  usedHotspotIds: string[];
}

export interface ArcShiftNotice {
  npcId: string;
  npcName: string;
  fromLabel: string;
  toLabel: string;
  transitionText: string;
}

export interface SandboxOverrides {
  label?: string;
  day?: number;
  flags?: Record<string, boolean>;
  evidenceIds?: string[];
  vitalStates?: Record<string, VitalState>;
  arcStageIds?: Record<string, string>;
}

export interface RuntimeCallbacks {
  onSnapshot?: (snap: RuntimeSnapshot) => void;
  onToast?: (msg: string) => void;
  onBackstageHint?: (entry: BackstageEntry) => void;
  onArcShift?: (info: ArcShiftNotice) => void;
  onEndingReached?: (ending: EndingDef) => void;
  onOpenRestConfirm?: (hotspotTitle: string, text: string) => void;
  onOpenShop?: (title: string, text: string, items: ItemDef[]) => void;
  onOpenReadModal?: (title: string, text: string) => void;
  onOpenMailbox?: () => void;
  onOpenTheater?: (npcs: CharacterCard[], activeEvent?: TimelineEvent) => void;
  onDayRollover?: (report: DayRolloverReport) => void;
  onAutoSave?: (state: GameSaveState) => void;
}

export class GameRuntimeEngine {
  public world: WorldPack;
  public skin: SkinPack;
  public renderer: CanvasRenderer;
  public behavior: PrimitiveBehaviorEngine;
  private callbacks: RuntimeCallbacks;

  private canvas: HTMLCanvasElement | null = null;
  private rafId: number | null = null;
  private lastFrameTime = 0;
  private snapshotAccum = 0;

  // Input state
  private keys = new Set<string>();
  private virtualAxis = { x: 0, y: 0 };
  private warpCooldown = 0;

  // Live world state
  private day = 1;
  private hour = 7;
  private timeScale = 1;
  private paused = false;
  private weatherTag = '';
  private player = {
    mapId: '',
    x: 4.5,
    y: 4.5,
    facing: 'down' as Facing,
    animFrame: 0,
    animTimer: 0,
  };
  private resources: Record<string, number> = {};
  private inventory: Record<string, number> = {};
  private selectedHotbarIndex = 0;
  private storyFlags: Record<string, boolean> = {};
  private firedTriggers = new Set<string>();
  private hotspotCooldowns: Record<string, { lastDay: number; usedOnce?: boolean }> = {};
  private statefulTileStages: Record<string, number> = {};
  private npcAffinity: Record<string, number> = {};
  private npcPsych: Record<string, Record<string, number>> = {};
  private npcMemories: Record<string, string[]> = {};
  private npcRumors: Record<string, string[]> = {};
  private globalWorldBookAdditions: string[] = [];
  private eventStatuses: Record<string, TimelineEventStatus> = {};
  private eventSummaries: Record<string, string> = {};
  private chronicle: ChronicleEntry[] = [];
  private mailbox: MailMessage[] = [];
  private pendingMail: Omit<MailMessage, 'id' | 'dayDelivered' | 'read' | 'claimed'>[] = [];
  private branchId = 'main';
  private runtimeEpoch = 1;
  private playerEvidence: string[] = [];
  private npcVitalStates: Record<string, VitalState> = {};
  private npcArcStates: Record<string, ArcRuntimeState> = {};
  private memoryRecords: MemoryRecord[] = [];
  private brokenLieIds = new Set<string>();
  private secretKnowers: Record<string, Array<{ npcId: string; generation: number; text: string }>> = {};
  private backstageFeed: BackstageEntry[] = [];
  private nightWhispers: string[] = [];
  private milestones: MilestoneSnapshot[] = [];
  private activeEndingId: string | undefined = undefined;
  private overheardCache: OffscreenSceneSummary[] = [];
  private latestBackstageToast: string | null = null;
  private lastEncounterSlotKey = '';

  constructor(world: WorldPack, skin: SkinPack, callbacks: RuntimeCallbacks = {}) {
    this.world = world;
    this.skin = skin;
    this.callbacks = callbacks;
    this.renderer = new CanvasRenderer(skin);
    this.behavior = new PrimitiveBehaviorEngine();
    this.resetToInitialState();
  }

  public resetToInitialState() {
    this.day = 1;
    this.hour = this.world.calendar.dayStartHour;
    this.timeScale = 1;
    this.weatherTag = this.world.calendar.weatherWeights[0]?.tag || 'clear';
    this.player = {
      mapId: this.world.homeSpawn.mapId,
      x: this.world.homeSpawn.x + 0.5,
      y: this.world.homeSpawn.y + 0.5,
      facing: this.world.homeSpawn.facing,
      animFrame: 0,
      animTimer: 0,
    };

    this.resources = {};
    for (const r of this.world.resources) this.resources[r.id] = r.initial;

    this.inventory = {};
    for (const item of this.world.items) {
      if (item.initialQty > 0) this.inventory[item.id] = item.initialQty;
    }
    this.selectedHotbarIndex = 0;

    this.storyFlags = { ...(this.world.storyFlags || {}) };
    this.firedTriggers = new Set();
    this.hotspotCooldowns = {};

    this.statefulTileStages = {};
    for (const st of this.world.statefulTiles) this.statefulTileStages[st.id] = st.initialStage;

    this.npcAffinity = {};
    this.npcPsych = {};
    this.npcMemories = {};
    this.npcRumors = {};
    this.npcVitalStates = {};
    this.npcArcStates = {};
    for (const c of this.world.characters) {
      this.npcAffinity[c.id] = c.initialAffinity;
      this.npcPsych[c.id] = {};
      for (const ax of c.psychAxes) this.npcPsych[c.id][ax.id] = ax.initial;
      this.npcMemories[c.id] = [];
      this.npcRumors[c.id] = [];
      this.npcVitalStates[c.id] = c.initialVitalState ?? 'alive';
      if (c.arcStages && c.arcStages.length > 0) {
        this.npcArcStates[c.id] = {
          stageId: c.arcStages[0].id,
          inertiaNotes: [c.arcStages[0].inertiaNote],
        };
      }
    }

    this.branchId = 'main';
    this.runtimeEpoch += 1;
    this.playerEvidence = [];
    this.memoryRecords = [];
    this.brokenLieIds = new Set();
    this.secretKnowers = {};
    for (const sec of this.world.secrets || []) {
      this.secretKnowers[sec.id] = sec.initialKnowerIds.map((npcId) => ({
        npcId,
        generation: 1,
        text: sec.fact,
      }));
    }
    this.backstageFeed = [];
    this.nightWhispers = [];
    this.milestones = [];
    this.activeEndingId = undefined;
    this.overheardCache = [];
    this.latestBackstageToast = null;
    this.lastEncounterSlotKey = '';

    this.globalWorldBookAdditions = [];
    this.eventStatuses = {};
    this.eventSummaries = {};
    for (const ev of this.world.timelineEvents) {
      this.eventStatuses[ev.id] = ev.status || 'planned';
    }
    this.chronicle = [];
    this.mailbox = [
      {
        id: 'mail_welcome',
        dayDelivered: 1,
        sender: `${this.world.name}迎新简讯`,
        subject: `欢迎来到《${this.world.name}》`,
        body: this.world.tagline || '祝你在这里度过自由而难忘的每一天。记得按 E 或点击按钮与人物、设施和地块互动！',
        read: false,
        claimed: true,
      },
    ];
    this.pendingMail = [];

    this.syncTimelineStagesForCurrentDay();
    this.behavior.initFromWorld(this.world, this.getConditionContext(), this.getActiveEvents());
    this.evaluateTriggers();
    this.evaluateSecretPropagation();
    this.captureMilestone(`第 ${this.day} 日 · ${this.getCurrentSlotLabel()}（开局）`);
    this.emitSnapshot();
  }

  public attachCanvas(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    if (this.rafId === null) {
      this.lastFrameTime = performance.now();
      this.loop(this.lastFrameTime);
    }
  }

  public detachCanvas() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.canvas = null;
  }

  public setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      this.keys.clear();
      this.virtualAxis = { x: 0, y: 0 };
    }
    this.emitSnapshot();
  }

  public applySandboxOverrides(overrides: SandboxOverrides) {
    if (typeof overrides.day === 'number' && overrides.day >= 1) {
      this.day = Math.floor(overrides.day);
    }
    if (overrides.flags) {
      for (const [k, v] of Object.entries(overrides.flags)) {
        this.storyFlags[k] = Boolean(v);
      }
    }
    if (overrides.evidenceIds && overrides.evidenceIds.length > 0) {
      const merged = new Set(this.playerEvidence);
      for (const id of overrides.evidenceIds) merged.add(id);
      this.playerEvidence = Array.from(merged);
    }
    if (overrides.vitalStates) {
      for (const [npcId, state] of Object.entries(overrides.vitalStates)) {
        this.npcVitalStates[npcId] = state;
      }
    }
    if (overrides.arcStageIds) {
      for (const [npcId, stageId] of Object.entries(overrides.arcStageIds)) {
        const card = this.world.characters.find((c) => c.id === npcId);
        const stage = card?.arcStages?.find((s) => s.id === stageId);
        if (stage) {
          this.npcArcStates[npcId] = {
            stageId: stage.id,
            inertiaNotes: [stage.inertiaNote],
          };
        }
      }
    }
    this.syncTimelineStagesForCurrentDay();
    this.behavior.initFromWorld(this.world, this.getConditionContext(), this.getActiveEvents());
    this.evaluateSecretPropagation();
    this.evaluateEndings();
    this.emitSnapshot();
  }

  public setTimeScale(scale: number) {
    this.timeScale = scale;
    this.emitSnapshot();
  }

  public setSelectedHotbarIndex(idx: number) {
    this.selectedHotbarIndex = idx;
    this.emitSnapshot();
  }

  public setKeyDown(code: string, down: boolean) {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  public setVirtualAxis(x: number, y: number) {
    this.virtualAxis = { x, y };
  }

  public getCurrentSlotLabel(): string {
    const slots = this.world.calendar.timeSlots;
    if (!slots || slots.length === 0) return this.formatHour(this.hour);
    let current = slots[0];
    for (const s of slots) {
      if (this.hour >= s.hour - 0.05) current = s;
    }
    return current.label;
  }

  public advanceTo(targetHour: number, cause: 'slot' | 'realtime' | 'manual' = 'slot') {
    const clamped = Math.min(this.world.calendar.forceRolloverHour, targetHour);
    this.hour = clamped;

    // Evaluate offscreen encounter & rumor spread once per slot window
    const slotKey = `${this.day}_${this.getCurrentSlotLabel()}`;
    if (slotKey !== this.lastEncounterSlotKey) {
      this.lastEncounterSlotKey = slotKey;
      this.simulateOffscreenSlotEncounters();
    }

    const timelineNotes = this.syncTimelineStagesForCurrentDay();
    for (const n of timelineNotes) {
      this.callbacks.onToast?.(n);
    }
    this.evaluateTriggers();
    this.evaluateSecretPropagation();
    this.evaluateArcProgress();
    this.behavior.initFromWorld(this.world, this.getConditionContext(), this.getActiveEvents());
    this.evaluateEndings();
    this.emitSnapshot();

    if (cause === 'slot') {
      this.callbacks.onToast?.(`时段推进至 · 第 ${this.day} 日 ${this.getCurrentSlotLabel()}`);
    }
  }

  public jumpToNextTimeSlot() {
    const configured = this.world.calendar.timeSlots;
    if (configured && configured.length > 0) {
      const nextSlot = configured.find((s) => s.hour > this.hour + 0.15);
      if (nextSlot && nextSlot.hour < this.world.calendar.forceRolloverHour) {
        this.advanceTo(nextSlot.hour, 'slot');
        return;
      }
      this.executeDayRollover('hud_sleep');
      return;
    }

    const slots = [9, 13, 17, this.world.calendar.lateOrCurfewHour, this.world.calendar.forceRolloverHour - 0.1];
    const next = slots.find((h) => h > this.hour + 0.15);
    if (next !== undefined && next < this.world.calendar.forceRolloverHour) {
      this.advanceTo(next, 'manual');
    } else {
      this.executeDayRollover('hud_sleep');
    }
  }

  public getCurrentMap(): UniversalMap {
    return this.world.maps.find((m) => m.mapId === this.player.mapId) || this.world.maps[0];
  }

  public getHotbarItems(): ItemDef[] {
    return this.world.items.filter((i) => (this.inventory[i.id] ?? 0) > 0);
  }

  public getSelectedItem(): ItemDef | undefined {
    const list = this.getHotbarItems();
    return list[this.selectedHotbarIndex] || list[0];
  }

  public getConditionContext(): ConditionContext {
    const arcStageMap: Record<string, string> = {};
    for (const [id, st] of Object.entries(this.npcArcStates)) {
      arcStageMap[id] = st.stageId;
    }
    return {
      day: this.day,
      hour: this.hour,
      weatherTag: this.weatherTag,
      mapId: this.player.mapId,
      resources: this.resources,
      inventory: this.inventory,
      storyFlags: this.storyFlags,
      npcAffinity: this.npcAffinity,
      playerEvidence: this.playerEvidence,
      npcVitalStates: this.npcVitalStates,
      npcArcStates: arcStageMap,
    };
  }

  public grantEvidence(evidenceId: string, sourceLabel?: string) {
    if (this.playerEvidence.includes(evidenceId)) return;
    const def = this.world.evidences?.find((e) => e.id === evidenceId);
    if (!def) return;
    this.playerEvidence.push(evidenceId);
    this.callbacks.onToast?.(`获得${def.kind === 'testimony' ? '证词' : '证物'}：【${def.name}】`);
    this.pushBackstage({
      kind: 'offscreen_social',
      title: `线索入手 · ${def.name}`,
      detail: sourceLabel || def.description,
      actorIds: def.relatedNpcIds || [],
      spoilerLevel: 'observed',
      mapId: this.player.mapId,
    });
    this.evaluateArcProgress();
    this.evaluateTriggers();
    this.emitSnapshot();
  }

  public recordLieBroken(npcId: string, lieId: string, setFlagOnBreak?: string) {
    this.brokenLieIds.add(lieId);
    if (setFlagOnBreak) {
      this.storyFlags[setFlagOnBreak] = true;
    }
    const npc = this.world.characters.find((c) => c.id === npcId);
    const lie = npc?.lies?.find((l) => l.id === lieId);
    this.pushBackstage({
      kind: 'contradiction',
      title: `证词破防 · ${npc?.name || npcId}`,
      detail: `${npc?.name || npcId}关于「${lie?.topic || '关键事实'}」的说辞被证物当场击穿！`,
      omniscientDetail: lie ? `原定谎言“${lie.coverStory}”已彻底失效。` : undefined,
      actorIds: [npcId],
      spoilerLevel: 'inferred',
      mapId: this.player.mapId,
    });
    this.evaluateArcProgress();
    this.evaluateTriggers();
    this.evaluateEndings();
    this.emitSnapshot();
  }

  public pushBackstage(entry: Omit<BackstageEntry, 'id' | 'branchId' | 'day' | 'hour'>) {
    const full: BackstageEntry = {
      ...entry,
      id: `bs_${this.day}_${Math.floor(this.hour)}_${this.backstageFeed.length + 1}_${Math.random().toString(36).slice(2, 5)}`,
      branchId: this.branchId,
      day: this.day,
      hour: this.hour,
    };
    this.backstageFeed.unshift(full);
    if (this.backstageFeed.length > 60) this.backstageFeed.length = 60;
    this.latestBackstageToast = full.title;
    this.callbacks.onBackstageHint?.(full);
  }

  public recordPrivateChatSuspicion(targetNpcId: string, bystanderIds: string[]) {
    if (bystanderIds.length === 0) return;
    const target = this.world.characters.find((c) => c.id === targetNpcId);
    const onlookers = bystanderIds
      .map((id) => this.world.characters.find((c) => c.id === id))
      .filter((c): c is CharacterCard => Boolean(c));
    if (!target || onlookers.length === 0) return;
    const text = `第${this.day}日，看到你当众将${target.name}拉到一旁私下低语。`;
    for (const o of onlookers) {
      this.npcMemories[o.id] = [...(this.npcMemories[o.id] || []), text].slice(-14);
    }
    this.pushBackstage({
      kind: 'bias_memory',
      title: `私聊引起侧目 · ${onlookers.map((o) => o.name).join('、')}`,
      detail: `你当着${onlookers.map((o) => o.name).join('、')}的面拉走了${target.name}私聊，旁观者记下了这一幕。`,
      actorIds: onlookers.map((o) => o.id),
      spoilerLevel: 'inferred',
      mapId: this.player.mapId,
    });
    this.emitSnapshot();
  }

  public getActiveObjective(): { title: string; hint: string } | null {
    if (this.activeEndingId) return null;
    const list = this.world.objectives;
    if (!list || list.length === 0) return null;
    const ctx = this.getConditionContext();
    for (const obj of list) {
      if (obj.when && !evaluateCondition(obj.when, ctx)) continue;
      if (evaluateCondition(obj.doneWhen, ctx)) continue;
      return { title: obj.title, hint: obj.hint };
    }
    return null;
  }

  public captureMilestone(label: string): MilestoneSnapshot {
    const snapshot: MilestoneSnapshot = {
      snapshotId: `ms_${Date.now().toString(36)}_${this.milestones.length + 1}`,
      label,
      day: this.day,
      hour: this.hour,
      branchId: this.branchId,
      createdAt: new Date().toISOString(),
      state: this.exportSaveState(`milestone_${this.milestones.length + 1}`),
    };
    this.milestones.push(snapshot);
    if (this.milestones.length > 16) this.milestones.shift();
    return snapshot;
  }

  public rollbackToMilestone(snapshotId: string): boolean {
    const target = this.milestones.find((m) => m.snapshotId === snapshotId);
    if (!target) return false;
    const savedMilestones = [...this.milestones];
    const clonedState = JSON.parse(JSON.stringify(target.state)) as GameSaveState;
    this.runtimeEpoch += 1;
    const nextBranch = `branch_${this.runtimeEpoch}`;
    this.loadSaveState(clonedState);
    this.branchId = nextBranch;
    this.milestones = savedMilestones;
    this.activeEndingId = undefined;
    this.paused = false;
    this.callbacks.onToast?.(`已回溯至「${target.label}」（新时间分支：${nextBranch}）`);
    this.emitSnapshot();
    return true;
  }

  public getOverheardSummaryForMap(mapId: string): OffscreenSceneSummary | undefined {
    return this.overheardCache.find((s) => s.mapId === mapId && s.day === this.day);
  }

  public evaluateEndings(): EndingDef | null {
    const defs = [...(this.world.endings || [])].sort((a, b) => b.priority - a.priority);
    if (defs.length === 0) return null;
    const ctx = this.getConditionContext();
    const matched = defs.find((e) => e.when && evaluateCondition(e.when, ctx));
    if (matched && this.activeEndingId !== matched.id) {
      this.activeEndingId = matched.id;
      this.setPaused(true);
      this.callbacks.onEndingReached?.(matched);
      this.emitSnapshot();
      return matched;
    }
    return this.world.endings?.find((e) => e.id === this.activeEndingId) || null;
  }

  private simulateOffscreenSlotEncounters() {
    const active = this.getActiveEvents();
    const encounters = this.behavior.findSameMapEncounters(
      this.world,
      this.getConditionContext(),
      active,
      this.npcVitalStates
    );
    for (const enc of encounters) {
      if (enc.mapId === this.player.mapId) continue;
      const chars = enc.npcIds
        .map((id) => this.world.characters.find((c) => c.id === id))
        .filter((c): c is CharacterCard => Boolean(c));
      if (chars.length < 2) continue;
      const hasImportant = chars.some((c) => c.role === 'core' || c.role === 'major');
      if (!hasImportant) continue;

      const mapName = this.world.maps.find((m) => m.mapId === enc.mapId)?.displayName || enc.mapId;
      const summary: OffscreenSceneSummary = {
        id: `off_${this.day}_${Math.floor(this.hour)}_${enc.mapId}`,
        day: this.day,
        hour: this.hour,
        mapId: enc.mapId,
        participantIds: chars.slice(0, 2).map((c) => c.id),
        summary: `${chars[0].name}与${chars[1].name}在「${mapName}」短暂会面，低声争辩着眼下的疑云。`,
        dialogueSeed: `${chars[0].name}似乎想确认${chars[1].name}今晚的行踪。`,
      };
      this.overheardCache.unshift(summary);
      if (this.overheardCache.length > 20) this.overheardCache.length = 20;

      this.pushBackstage({
        kind: 'offscreen_social',
        title: `离屏暗流 · ${mapName}`,
        detail: `${chars[0].name}与${chars[1].name}私下碰过面。`,
        omniscientDetail: summary.summary,
        actorIds: summary.participantIds,
        spoilerLevel: 'inferred',
        mapId: enc.mapId,
      });
    }
  }

  private evaluateSecretPropagation() {
    const secrets = this.world.secrets || [];
    if (secrets.length === 0) return;
    const aliveChars = this.world.characters.filter(
      (c) => (this.npcVitalStates[c.id] ?? 'alive') === 'alive'
    );
    if (aliveChars.length === 0) return;

    for (const sec of secrets) {
      const flagReady = !sec.triggerFlags?.length || sec.triggerFlags.some((f) => this.storyFlags[f]);
      if (!flagReady) continue;

      const knowers = this.secretKnowers[sec.id] || [];
      const knowerSet = new Set(knowers.map((k) => k.npcId));
      const hasLoudmouth = aliveChars.some(
        (c) => knowerSet.has(c.id) && (c.socialOpenness ?? 40) >= 85
      );
      const ratio = knowerSet.size / aliveChars.length;
      const threshold = sec.viralThresholdRatio ?? 0.3;

      if (hasLoudmouth || ratio >= threshold) {
        let spreadCount = 0;
        for (const c of aliveChars) {
          if (knowerSet.has(c.id)) continue;
          if ((c.socialOpenness ?? 40) < 20) continue; // Extremely reclusive NPCs resist gossip
          const gen = hasLoudmouth ? 3 : 2;
          const text = gen === 3 ? sec.distortedGen3 : sec.distortedGen2;
          knowers.push({ npcId: c.id, generation: gen, text });
          this.npcRumors[c.id] = [...(this.npcRumors[c.id] || []), text].slice(-8);
          this.memoryRecords.push({
            id: `mem_${Date.now().toString(36)}_${spreadCount}`,
            ownerId: c.id,
            day: this.day,
            hour: this.hour,
            rawFact: sec.fact,
            interpretation: text,
            sourceKind: 'rumor',
            generation: gen,
          });
          spreadCount++;
        }
        this.secretKnowers[sec.id] = knowers;
        if (spreadCount > 0) {
          this.pushBackstage({
            kind: 'rumor_spread',
            title: '三人成虎 · 流言引爆',
            detail: `一则走样的传闻迅速在庄园里传开了：“${sec.distortedGen3}”`,
            omniscientDetail: `原始事实：${sec.fact}（因触及高社交节点或传播阈值，已变形写入 ${spreadCount} 名角色记忆）`,
            actorIds: aliveChars.filter((c) => (c.socialOpenness ?? 40) >= 85).map((c) => c.id),
            spoilerLevel: 'inferred',
          });
          this.nightWhispers.unshift(`传闻发酵：不知是谁先起了头，“${sec.distortedGen3}”悄悄挂在了众人嘴边。`);
        }
      }
    }
  }

  private evaluateArcProgress() {
    const ctx = this.getConditionContext();
    for (const char of this.world.characters) {
      const stages = char.arcStages;
      if (!stages || stages.length < 2) continue;
      const runtime = this.npcArcStates[char.id] || {
        stageId: stages[0].id,
        inertiaNotes: [stages[0].inertiaNote],
      };
      const curIdx = stages.findIndex((s) => s.id === runtime.stageId);
      const nextStage = stages[curIdx + 1];
      if (!nextStage) continue;

      const entered = evaluateCondition(nextStage.enterWhen, ctx);
      const catalystMet = !nextStage.catalystFlag || Boolean(this.storyFlags[nextStage.catalystFlag]);

      if (entered && catalystMet) {
        const fromLabel = stages[curIdx]?.label || '';
        runtime.stageId = nextStage.id;
        runtime.liminal = undefined;
        runtime.inertiaNotes = [nextStage.inertiaNote];
        this.npcArcStates[char.id] = runtime;
        this.pushBackstage({
          kind: 'arc_shift',
          title: `弧光蜕变 · ${char.name} →「${nextStage.label}」`,
          detail: nextStage.transitionText,
          omniscientDetail: `旧习惯残余已保留：${nextStage.inertiaNote}`,
          actorIds: [char.id],
          spoilerLevel: 'observed',
        });
        this.callbacks.onArcShift?.({
          npcId: char.id,
          npcName: char.name,
          fromLabel,
          toLabel: nextStage.label,
          transitionText: nextStage.transitionText,
        });
      } else if (entered && !catalystMet && !runtime.liminal) {
        runtime.liminal = {
          fromStageId: stages[curIdx].id,
          toStageId: nextStage.id,
          sinceDay: this.day,
          catalystHint: `旧立场开始动摇，尚缺关键催化事件`,
        };
        this.npcArcStates[char.id] = runtime;
        this.pushBackstage({
          kind: 'arc_shift',
          title: `动摇缓冲 · ${char.name}`,
          detail: `${char.name}嘴上仍维持旧姿态，但内心立场已出现明显裂痕。`,
          actorIds: [char.id],
          spoilerLevel: 'inferred',
        });
      }
    }
  }

  public getActiveEvents(): TimelineEvent[] {
    return this.world.timelineEvents.filter((ev) => this.eventStatuses[ev.id] === 'active');
  }

  public getForeshadowingEvents(): TimelineEvent[] {
    return this.world.timelineEvents.filter((ev) => this.eventStatuses[ev.id] === 'foreshadowing');
  }

  private formatHour(h: number): string {
    const totalMins = Math.floor(h * 60);
    const hh = Math.floor(totalMins / 60) % 24;
    const mm = Math.floor((totalMins % 60) / 5) * 5;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  }

  private getCalendarInfo(dayNum: number) {
    const cal = this.world.calendar;
    const zeroDay = Math.max(0, dayNum - 1);
    const cycleIdx = Math.floor(zeroDay / cal.daysPerCycle) % cal.cycles.length;
    const dayInCycle = (zeroDay % cal.daysPerCycle) + 1;
    const weekday = cal.weekdays[zeroDay % cal.weekdays.length];
    return {
      cycleName: cal.cycles[cycleIdx],
      dayInCycle,
      weekday,
    };
  }

  private getActiveWeatherAndParticle(): {
    weatherLabel: string;
    particle?: ParticleRecipe;
    ambientTint?: string;
  } {
    const activeEventWithEnv = this.getActiveEvents().find((e) => e.envOverride);
    const effectiveTag = activeEventWithEnv?.envOverride || this.weatherTag;

    const wEntry = this.world.calendar.weatherWeights.find((w) => w.tag === effectiveTag);
    const directParticle = this.world.environmentParticles.find((p) => p.id === effectiveTag);
    const particle = directParticle || this.world.environmentParticles.find((p) => p.id === wEntry?.particleRecipeId);

    return {
      weatherLabel: wEntry?.label || directParticle?.label || effectiveTag,
      particle,
      ambientTint: wEntry?.ambientTint,
    };
  }

  private loop = (now: number) => {
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (!this.paused) {
      this.tickSimulation(rawDt);
    }

    if (this.canvas) {
      const { particle, ambientTint } = this.getActiveWeatherAndParticle();
      this.renderer.render(this.canvas, {
        world: this.world,
        skin: this.skin,
        map: this.getCurrentMap(),
        player: this.player,
        npcs: this.behavior.getAgentsInMap(this.player.mapId, this.npcVitalStates),
        statefulTileStages: this.statefulTileStages,
        hour: this.hour,
        weatherTag: this.weatherTag,
        activeParticleRecipe: particle,
        ambientTint,
        dt: this.paused ? 0 : rawDt,
        usedHotspotIds: Object.keys(this.hotspotCooldowns).filter((k) => {
          const cd = this.hotspotCooldowns[k];
          return cd.usedOnce || cd.lastDay === this.day;
        }),
      });
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private tickSimulation(dt: number) {
    // 1. Advance continuous world clock only in realtime mode (slot mode freezes clock during exploration & chat)
    const isSlotMode = this.world.calendar.clockMode === 'slot';
    if (!isSlotMode) {
      const hoursPerRealSec = 1 / Math.max(10, this.world.calendar.realMinutesPerGameHour * 60);
      this.hour += dt * hoursPerRealSec * this.timeScale;

      if (this.hour >= this.world.calendar.forceRolloverHour) {
        this.executeDayRollover('force_rollover');
        return;
      }
    }

    // 2. Player movement (keyboard + virtual joystick)
    let mx = this.virtualAxis.x;
    let my = this.virtualAxis.y;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) my -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) my += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) mx += 1;

    const mag = Math.hypot(mx, my);
    const map = this.getCurrentMap();

    if (mag > 0.05) {
      const nx = mx / Math.max(1, mag);
      const ny = my / Math.max(1, mag);
      const speed = 3.8;
      const moved = MapNavigationCore.moveWithSubstepping(map, this.player.x, this.player.y, nx * speed * dt, ny * speed * dt, 0.28);
      this.player.x = moved.x;
      this.player.y = moved.y;
      this.player.facing = Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 'right' : 'left') : ny > 0 ? 'down' : 'up';
      this.player.animTimer += dt;
      if (this.player.animTimer >= 0.15) {
        this.player.animTimer = 0;
        this.player.animFrame = (this.player.animFrame + 1) % 4;
      }
    } else {
      this.player.animFrame = 0;
    }

    // 3. Check step warps
    if (this.warpCooldown > 0) {
      this.warpCooldown -= dt;
    } else {
      const ptx = Math.floor(this.player.x);
      const pty = Math.floor(this.player.y);
      for (const w of map.warps) {
        if (w.trigger !== 'step') continue;
        if (ptx >= w.x && ptx < w.x + w.width && pty >= w.y && pty < w.y + w.height) {
          this.tryWarp(w.id);
          break;
        }
      }
    }

    // 4. Tick NPC behavior engine
    this.behavior.tick(dt, this.world, this.getConditionContext(), this.eventStatuses);

    // 5. Evaluate story triggers & periodic HUD snapshot
    this.snapshotAccum += dt;
    if (this.snapshotAccum >= 0.2) {
      this.snapshotAccum = 0;
      this.evaluateTriggers();
      this.emitSnapshot();
    }
  }

  private tryWarp(warpId: string) {
    const map = this.getCurrentMap();
    const w = map.warps.find((item) => item.id === warpId);
    if (!w) return;

    if (w.lockCondition && !evaluateCondition(w.lockCondition, this.getConditionContext())) {
      this.warpCooldown = 1.2;
      this.callbacks.onToast?.(w.lockedMessage || '此处目前被封锁，尚未满足通行条件。');
      return;
    }

    const targetMap = this.world.maps.find((m) => m.mapId === w.targetMapId);
    if (!targetMap) return;

    this.player.mapId = targetMap.mapId;
    this.player.x = w.targetX + 0.5;
    this.player.y = w.targetY + 0.5;
    this.player.facing = w.targetFacing;
    this.warpCooldown = 0.7;
    this.evaluateTriggers();
    this.emitSnapshot();
    this.callbacks.onToast?.(`进入 · ${targetMap.displayName}`);
  }

  private getFacingTile(): { tx: number; ty: number } {
    const offsets: Record<Facing, [number, number]> = {
      up: [0, -1],
      down: [0, 1],
      left: [-1, 0],
      right: [1, 0],
    };
    const [dx, dy] = offsets[this.player.facing];
    return {
      tx: Math.floor(this.player.x + dx * 0.8),
      ty: Math.floor(this.player.y + dy * 0.8),
    };
  }

  public findNearbyInteractable(): NearbyInteractable | null {
    const map = this.getCurrentMap();

    // 1. Nearby NPC in same mapId (alive only)
    const npcs = this.behavior.getAgentsInMap(map.mapId, this.npcVitalStates);
    let nearestNpc: LiveNpcAgent | null = null;
    let bestNpcDist = 1.7;
    for (const a of npcs) {
      const d = Math.hypot(a.x - this.player.x, a.y - this.player.y);
      if (d < bestNpcDist) {
        bestNpcDist = d;
        nearestNpc = a;
      }
    }
    if (nearestNpc) {
      const card = this.world.characters.find((c) => c.id === nearestNpc!.id);
      if (card) {
        return {
          kind: 'npc',
          id: card.id,
          label: `与 ${card.name} 交谈`,
          sublabel: `${card.title} · ${nearestNpc.activityLabel}`,
        };
      }
    }

    // 2. Nearby Hotspot
    const { tx, ty } = this.getFacingTile();
    for (const h of map.hotspots) {
      if (h.condition && !evaluateCondition(h.condition, this.getConditionContext())) continue;
      const cx = h.x + h.width / 2;
      const cy = h.y + h.height / 2;
      const dist = Math.hypot(cx - this.player.x, cy - this.player.y);
      const facingMatch = tx >= h.x && tx < h.x + h.width && ty >= h.y && ty < h.y + h.height;
      if (facingMatch || dist <= 1.55) {
        return { kind: 'hotspot', id: h.id, label: h.label, sublabel: h.effect.title };
      }
    }

    // 3. Nearby Stateful Tile
    for (const st of this.world.statefulTiles) {
      if (st.mapId !== map.mapId) continue;
      const dist = Math.hypot(st.x + 0.5 - this.player.x, st.y + 0.5 - this.player.y);
      if (dist <= 1.4 || (st.x === tx && st.y === ty)) {
        const curStage = this.statefulTileStages[st.id] ?? st.initialStage;
        const stageDef = st.stages.find((s) => s.stage === curStage) || st.stages[0];
        return {
          kind: 'stateful_tile',
          id: st.id,
          label: st.name,
          sublabel: stageDef.label,
        };
      }
    }

    // 4. Nearby Interact-triggered Warp (Bugfix: previously never returned)
    for (const w of map.warps) {
      if (w.trigger !== 'interact') continue;
      const cx = w.x + w.width / 2;
      const cy = w.y + w.height / 2;
      const dist = Math.hypot(cx - this.player.x, cy - this.player.y);
      const facingMatch = tx >= w.x && tx < w.x + w.width && ty >= w.y && ty < w.y + w.height;
      if (facingMatch || dist <= 1.6) {
        return { kind: 'warp', id: w.id, label: w.label || '进入', sublabel: '切换场景' };
      }
    }

    return null;
  }

  public interactPrimary() {
    const target = this.findNearbyInteractable();
    if (!target) {
      // Allow using self-target item/spell even in open space
      const sel = this.getSelectedItem();
      if (sel && sel.target === 'self') {
        this.useSelectedItem();
        return;
      }
      this.callbacks.onToast?.('附近没有可互动的角色或设施。');
      return;
    }

    if (target.kind === 'npc') {
      const card = this.world.characters.find((c) => c.id === target.id);
      if (!card) return;
      // Gather all nearby NPCs within 3.5 tiles for potential multi-NPC Mode B theater
      const nearbyOthers = this.behavior
        .getAgentsInMap(this.player.mapId, this.npcVitalStates)
        .filter((a) => a.id !== card.id && Math.hypot(a.x - this.player.x, a.y - this.player.y) <= 3.5)
        .map((a) => this.world.characters.find((c) => c.id === a.id))
        .filter((c): c is CharacterCard => Boolean(c));

      const activeEv = this.getActiveEvents().find((ev) => ev.locationMapId === this.player.mapId);
      this.setPaused(true);
      this.callbacks.onOpenTheater?.([card, ...nearbyOthers.slice(0, 2)], activeEv);
      return;
    }

    if (target.kind === 'warp') {
      this.tryWarp(target.id);
      return;
    }

    if (target.kind === 'hotspot') {
      const map = this.getCurrentMap();
      const hs = map.hotspots.find((h) => h.id === target.id);
      if (hs) this.triggerHotspot(hs);
      return;
    }

    if (target.kind === 'stateful_tile') {
      this.useSelectedItemOnTile(target.id);
    }
  }

  public useSelectedItem() {
    const item = this.getSelectedItem();
    if (!item) {
      this.callbacks.onToast?.('快捷栏中尚未选中道具或咒语。');
      return;
    }

    const qty = this.inventory[item.id] ?? 0;
    if (qty <= 0) {
      this.callbacks.onToast?.(`${item.name} 数量不足。`);
      return;
    }

    // Check resource cost
    if (item.resourceCost) {
      for (const [resId, cost] of Object.entries(item.resourceCost)) {
        if ((this.resources[resId] ?? 0) < cost) {
          const rName = this.world.resources.find((r) => r.id === resId)?.name || resId;
          this.callbacks.onToast?.(`${rName}不足（需要 ${cost}）。`);
          return;
        }
      }
    }

    const nearby = this.findNearbyInteractable();

    if (item.target === 'tile') {
      if (nearby?.kind === 'stateful_tile') {
        this.useSelectedItemOnTile(nearby.id);
      } else {
        this.callbacks.onToast?.(`请靠近可交互地块/工位后再使用【${item.name}】。`);
      }
      return;
    }

    if (item.target === 'hotspot') {
      if (nearby?.kind === 'hotspot') {
        const hs = this.getCurrentMap().hotspots.find((h) => h.id === nearby.id);
        if (hs && hs.effect.requiredHotspotAction && hs.effect.requiredHotspotAction === item.effect?.hotspotAction) {
          this.deductItemAndCost(item);
          if (item.effect?.setFlags) Object.assign(this.storyFlags, item.effect.setFlags);
          if (hs.effect.setFlags) Object.assign(this.storyFlags, hs.effect.setFlags);
          this.evaluateTriggers();
          this.emitSnapshot();
          this.callbacks.onToast?.(item.effect?.message || `对「${hs.label}」施放了【${item.name}】！`);
          return;
        }
      }
      this.callbacks.onToast?.(`附近没有可响应【${item.name}】的机关或封印。`);
      return;
    }

    if (item.target === 'npc') {
      if (nearby?.kind === 'npc' && item.giftable) {
        this.giftItemToNpc(nearby.id, item.id);
      } else {
        this.callbacks.onToast?.(`请靠近角色后再赠出【${item.name}】。`);
      }
      return;
    }

    // Self target
    this.deductItemAndCost(item);
    if (item.effect?.resourceDeltas) this.applyResourceDeltas(item.effect.resourceDeltas);
    if (item.effect?.setFlags) Object.assign(this.storyFlags, item.effect.setFlags);
    this.evaluateTriggers();
    this.emitSnapshot();
    this.callbacks.onToast?.(item.effect?.message || `使用了【${item.name}】。`);
  }

  private deductItemAndCost(item: ItemDef) {
    if (item.resourceCost) {
      for (const [resId, cost] of Object.entries(item.resourceCost)) {
        this.adjustResource(resId, -cost);
      }
    }
    if (item.consumable) {
      this.inventory[item.id] = Math.max(0, (this.inventory[item.id] ?? 0) - 1);
    }
  }

  private useSelectedItemOnTile(tileId: string) {
    const st = this.world.statefulTiles.find((t) => t.id === tileId);
    if (!st) return;

    const item = this.getSelectedItem();
    const curStage = this.statefulTileStages[st.id] ?? st.initialStage;
    const stageDef = st.stages.find((s) => s.stage === curStage) || st.stages[0];

    const actionKey = item?.effect?.tileAction;
    const transition = actionKey
      ? stageDef.actionTransitions.find((tr) => tr.action === actionKey)
      : undefined;

    if (!item || !transition) {
      const hint = stageDef.actionTransitions.length > 0
        ? `当前状态「${stageDef.label}」，请切换对应工具/咒语/种子再试。`
        : `当前状态「${stageDef.label}」，静待跨日演进即可。`;
      this.callbacks.onToast?.(hint);
      return;
    }

    // Check cost
    if (item.resourceCost) {
      for (const [resId, cost] of Object.entries(item.resourceCost)) {
        if ((this.resources[resId] ?? 0) < cost) {
          const rName = this.world.resources.find((r) => r.id === resId)?.name || resId;
          this.callbacks.onToast?.(`${rName}不足！`);
          return;
        }
      }
    }

    this.deductItemAndCost(item);
    this.statefulTileStages[st.id] = transition.nextStage;

    if (transition.grantItems) {
      for (const g of transition.grantItems) {
        this.inventory[g.id] = (this.inventory[g.id] ?? 0) + g.qty;
      }
    }
    if (transition.resourceDeltas) this.applyResourceDeltas(transition.resourceDeltas);

    this.evaluateTriggers();
    this.emitSnapshot();
    this.callbacks.onToast?.(transition.message || `${st.name} 状态已更新。`);
  }

  private triggerHotspot(hs: Hotspot) {
    const cd = this.hotspotCooldowns[hs.id];
    if (hs.cooldown === 'once' && cd?.usedOnce) {
      this.callbacks.onToast?.(`「${hs.label}」已经被探索过了。`);
      return;
    }
    if (hs.cooldown === 'daily' && cd && cd.lastDay === this.day) {
      this.callbacks.onToast?.(`「${hs.label}」今日已经使用过，明日刷新。`);
      return;
    }

    const eff = hs.effect;
    switch (eff.kind) {
      case 'rest': {
        this.setPaused(true);
        this.callbacks.onOpenRestConfirm?.(eff.title, eff.text || '确认休眠并结算今天？');
        break;
      }
      case 'mailbox': {
        this.setPaused(true);
        this.callbacks.onOpenMailbox?.();
        break;
      }
      case 'shop': {
        const items = (eff.shopItemIds || [])
          .map((id) => this.world.items.find((i) => i.id === id))
          .filter((i): i is ItemDef => Boolean(i));
        this.setPaused(true);
        this.callbacks.onOpenShop?.(eff.title, eff.text || '', items);
        break;
      }
      case 'sell_box': {
        const currency = this.world.resources.find((r) => r.isCurrency) || this.world.resources[0];
        let total = 0;
        let soldCount = 0;
        for (const item of this.world.items) {
          if (item.category === 'material' && (this.inventory[item.id] ?? 0) > 0) {
            const qty = this.inventory[item.id];
            total += qty * item.price;
            soldCount += qty;
            this.inventory[item.id] = 0;
          }
        }
        if (soldCount > 0 && currency) {
          this.adjustResource(currency.id, total);
          this.emitSnapshot();
          this.callbacks.onToast?.(`出货 ${soldCount} 件农产，获得 ${total} ${currency.name}！`);
        } else {
          this.callbacks.onToast?.('背包中暂无可出货的农产素材。');
        }
        break;
      }
      case 'unlock_flag': {
        const sel = this.getSelectedItem();
        if (eff.requiredHotspotAction && sel?.effect?.hotspotAction === eff.requiredHotspotAction) {
          this.useSelectedItem();
        } else {
          this.setPaused(true);
          this.callbacks.onOpenReadModal?.(eff.title, eff.text || '需要特定咒语或钥匙。');
        }
        break;
      }
      case 'read': {
        this.setPaused(true);
        this.callbacks.onOpenReadModal?.(eff.title, eff.text || '');
        break;
      }
      case 'container':
      case 'story_trigger': {
        this.hotspotCooldowns[hs.id] = { lastDay: this.day, usedOnce: hs.cooldown === 'once' };
        if (eff.grantItems) {
          for (const g of eff.grantItems) this.inventory[g.id] = (this.inventory[g.id] ?? 0) + g.qty;
        }
        if (eff.grantEvidenceIds) {
          for (const evId of eff.grantEvidenceIds) this.grantEvidence(evId, eff.text || eff.title);
        }
        if (eff.resourceDeltas) this.applyResourceDeltas(eff.resourceDeltas);
        if (eff.setFlags) Object.assign(this.storyFlags, eff.setFlags);
        if (eff.appendWorldBook && !this.globalWorldBookAdditions.includes(eff.appendWorldBook)) {
          this.globalWorldBookAdditions.push(eff.appendWorldBook);
        }
        this.evaluateArcProgress();
        this.evaluateTriggers();
        this.evaluateEndings();
        this.emitSnapshot();
        if (eff.text) {
          this.setPaused(true);
          this.callbacks.onOpenReadModal?.(eff.title, eff.text);
        } else {
          this.callbacks.onToast?.(eff.title);
        }
        break;
      }
    }
  }

  public buyShopItem(itemId: string): boolean {
    const item = this.world.items.find((i) => i.id === itemId);
    const currency = this.world.resources.find((r) => r.isCurrency) || this.world.resources[0];
    if (!item || !currency) return false;
    if ((this.resources[currency.id] ?? 0) < item.price) {
      this.callbacks.onToast?.(`${currency.name}不足！`);
      return false;
    }
    this.adjustResource(currency.id, -item.price);
    this.inventory[item.id] = (this.inventory[item.id] ?? 0) + 1;
    this.emitSnapshot();
    this.callbacks.onToast?.(`购入了 ${item.name} ×1`);
    return true;
  }

  public giftItemToNpc(npcId: string, itemId: string): { ok: boolean; reaction: string; delta: number } {
    const npc = this.world.characters.find((c) => c.id === npcId);
    const item = this.world.items.find((i) => i.id === itemId);
    if (!npc || !item || !item.giftable || (this.inventory[itemId] ?? 0) <= 0) {
      return { ok: false, reaction: '无法赠送该物品。', delta: 0 };
    }
    this.inventory[itemId] = Math.max(0, (this.inventory[itemId] ?? 0) - 1);

    let delta = item.effect?.affinityBonus ?? 6;
    let reaction = `${npc.name}微笑收下了${item.name}：“谢谢你的心意。”`;
    if (npc.giftPreferences.loved.includes(itemId)) {
      delta = Math.max(14, delta + 6);
      reaction = `${npc.name}眼前一亮：“竟然是${item.name}！你真是太懂我了！”（好感 +${delta}）`;
    } else if (npc.giftPreferences.liked.includes(itemId)) {
      delta = Math.max(9, delta + 3);
      reaction = `${npc.name}露出满意的神色：“${item.name}很合我心意，多谢。”（好感 +${delta}）`;
    } else if (npc.giftPreferences.disliked.includes(itemId)) {
      delta = -4;
      reaction = `${npc.name}礼貌地皱了皱眉：“谢谢，不过我对${item.name}实在不算偏爱。”（好感 ${delta}）`;
    } else {
      reaction = `${npc.name}欣然收下了${item.name}。（好感 +${delta}）`;
    }

    this.npcAffinity[npcId] = Math.max(-100, Math.min(100, (this.npcAffinity[npcId] ?? npc.initialAffinity) + delta));
    this.npcMemories[npcId] = [...(this.npcMemories[npcId] || []), `第${this.day}日收到了玩家赠送的${item.name}。`].slice(-12);
    this.evaluateArcProgress();
    this.emitSnapshot();
    this.callbacks.onToast?.(reaction);
    return { ok: true, reaction, delta };
  }

  public claimMail(mailId: string) {
    const mail = this.mailbox.find((m) => m.id === mailId);
    if (!mail) return;
    mail.read = true;
    if (!mail.claimed) {
      mail.claimed = true;
      if (mail.attachItems) {
        for (const a of mail.attachItems) {
          this.inventory[a.id] = (this.inventory[a.id] ?? 0) + a.qty;
        }
      }
      if (mail.attachResources) this.applyResourceDeltas(mail.attachResources);
      this.callbacks.onToast?.(`已领取来信「${mail.subject}」的附件！`);
    }
    this.emitSnapshot();
  }

  public applyDeltaSettlement(delta: DeltaSettlement, resolvedEventId?: string) {
    for (const m of delta.memories) {
      const npc = this.world.characters.find((c) => c.id === m.npcId);
      const biased = npc ? NarrativeKernel.generateBiasedMemory(npc, m.text, this.day) : { interpretation: m.text };
      this.npcMemories[m.npcId] = [...(this.npcMemories[m.npcId] || []), biased.interpretation].slice(-14);
      this.memoryRecords.push({
        id: `mem_${Date.now().toString(36)}_${this.memoryRecords.length + 1}`,
        ownerId: m.npcId,
        day: this.day,
        hour: this.hour,
        rawFact: m.text,
        interpretation: biased.interpretation,
        sourceKind: 'witnessed',
        biasTag: biased.biasTag,
      });
      if (biased.biasTag) {
        this.pushBackstage({
          kind: 'bias_memory',
          title: `偏见记忆 · ${npc?.name || m.npcId}`,
          detail: biased.interpretation,
          omniscientDetail: `客观事实：${m.text}（触发滤镜：${biased.biasTag}）`,
          actorIds: [m.npcId],
          spoilerLevel: 'inferred',
          mapId: this.player.mapId,
        });
      }
    }
    for (const [npcId, val] of Object.entries(delta.relationDeltas)) {
      this.npcAffinity[npcId] = Math.max(-100, Math.min(100, (this.npcAffinity[npcId] ?? 0) + val));
    }
    for (const [npcId, axes] of Object.entries(delta.psychDeltas)) {
      if (!this.npcPsych[npcId]) this.npcPsych[npcId] = {};
      for (const [axId, val] of Object.entries(axes)) {
        this.npcPsych[npcId][axId] = Math.max(0, Math.min(100, (this.npcPsych[npcId][axId] ?? 50) + val));
      }
    }
    this.applyResourceDeltas(delta.resourceDeltas);
    Object.assign(this.storyFlags, delta.setFlags);

    if (resolvedEventId) {
      const ev = this.world.timelineEvents.find((e) => e.id === resolvedEventId);
      if (ev && this.eventStatuses[ev.id] === 'active') {
        const outcomeResult = this.applyTimelineOutcome(ev, 'resolved', delta.summary);
        void outcomeResult;
      }
    }

    this.evaluateArcProgress();
    this.evaluateSecretPropagation();
    this.evaluateTriggers();
    this.evaluateEndings();
    this.emitSnapshot();
  }

  private applyTimelineOutcome(
    ev: TimelineEvent,
    status: 'resolved' | 'altered',
    overrideSummary?: string
  ): string {
    const ctx = this.getConditionContext();
    const outcomes = [...(ev.outcomes || [])].sort((a, b) => b.priority - a.priority);
    const matched = outcomes.find((o) => !o.when || evaluateCondition(o.when, ctx));

    const summary = overrideSummary || matched?.summary || ev.defaultAftermath.summary;
    const worldEntry = matched?.worldBookEntry || ev.defaultAftermath.worldBookEntry;

    if (matched) {
      if (matched.setFlags) Object.assign(this.storyFlags, matched.setFlags);
      if (matched.resourceDeltas) this.applyResourceDeltas(matched.resourceDeltas);
      if (matched.grantEvidenceIds) {
        for (const evId of matched.grantEvidenceIds) this.grantEvidence(evId, matched.summary);
      }
      if (matched.vitalChanges) {
        for (const [npcId, state] of Object.entries(matched.vitalChanges)) {
          this.npcVitalStates[npcId] = state;
          const npcName = this.world.characters.find((c) => c.id === npcId)?.name || npcId;
          if (state !== 'alive') {
            this.pushBackstage({
              kind: 'crime_shadow',
              title: `异常变故 · ${npcName}`,
              detail: `${npcName}在「${ev.title}」中失去行动能力或遇害（${matched.label}）。`,
              omniscientDetail: matched.summary,
              actorIds: [npcId],
              spoilerLevel: 'observed',
              mapId: ev.locationMapId,
            });
            this.nightWhispers.unshift(`夜色深处：${matched.summary}`);
          }
        }
      }
    } else if (ev.defaultAftermath.setFlags) {
      Object.assign(this.storyFlags, ev.defaultAftermath.setFlags);
    }

    this.eventStatuses[ev.id] = status;
    this.eventSummaries[ev.id] = summary;
    const cal = this.getCalendarInfo(this.day);
    this.chronicle.unshift({
      id: `chr_${ev.id}_${this.day}`,
      eventId: ev.id,
      day: this.day,
      cycleName: cal.cycleName,
      title: ev.title,
      summary: status === 'altered' ? `${summary}（你未亲临现场，世界自主推演了余波）` : summary,
      outcome: status,
    });
    if (worldEntry && (ev.propagation !== 'private') && !this.globalWorldBookAdditions.includes(worldEntry)) {
      this.globalWorldBookAdditions.push(worldEntry);
    }
    return summary;
  }

  /**
   * Atomic Day-Rollover Pipeline (triggered by rest hotspot, HUD sleep, or forceRolloverHour)
   */
  public executeDayRollover(reason: DayRolloverReport['reason']) {
    const fromDay = this.day;
    const beforeResources = { ...this.resources };
    const chronicleUpdates: string[] = [];
    const memoryNotes: string[] = [];

    // Step 1: Auto-resolve any unplayed active events from today (world autonomous evolution)
    for (const ev of this.world.timelineEvents) {
      if (this.eventStatuses[ev.id] === 'active') {
        const sum = this.applyTimelineOutcome(ev, 'altered');
        chronicleUpdates.push(`【自主演化】${ev.title}：${sum}`);
      }
    }

    // Step 2: Advance calendar date, reset clock to dayStartHour, reset player to homeSpawn
    this.day += 1;
    this.hour = this.world.calendar.dayStartHour;
    this.player.mapId = this.world.homeSpawn.mapId;
    this.player.x = this.world.homeSpawn.x + 0.5;
    this.player.y = this.world.homeSpawn.y + 0.5;
    this.player.facing = this.world.homeSpawn.facing;

    // Step 3: Refresh daily resources & daily cooldown containers
    for (const r of this.world.resources) {
      if (r.dailyResetTo !== undefined) {
        this.resources[r.id] = r.dailyResetTo;
      }
    }

    // Step 4: Evolve all statefulTiles
    const evolvedTiles: string[] = [];
    for (const st of this.world.statefulTiles) {
      const cur = this.statefulTileStages[st.id] ?? st.initialStage;
      const stageDef = st.stages.find((s) => s.stage === cur);
      if (stageDef?.autoAdvanceOnRollover && stageDef.nextStageOnRollover !== undefined) {
        const nextStage = st.stages.find((s) => s.stage === stageDef.nextStageOnRollover);
        this.statefulTileStages[st.id] = stageDef.nextStageOnRollover;
        evolvedTiles.push(`${st.name} → ${nextStage?.label || '下一阶段'}`);
      }
    }

    // Step 5: Roll next day's weather by weight
    this.weatherTag = this.rollWeightedWeather();

    // Step 6: Evaluate triggers (may queue new async mail) & deliver pending async mail
    this.evaluateTriggers();
    const mailDelivered: string[] = [];
    for (const pm of this.pendingMail) {
      this.mailbox.unshift({
        ...pm,
        id: `mail_${this.day}_${Math.random().toString(36).slice(2, 7)}`,
        dayDelivered: this.day,
        read: false,
        claimed: !(pm.attachItems?.length || (pm.attachResources && Object.keys(pm.attachResources).length)),
      });
      mailDelivered.push(`${pm.sender}：${pm.subject}`);
    }
    this.pendingMail = [];

    // Step 7: Advance timeline lifecycle (planned -> foreshadowing -> active) & inject rumors
    const timelineNotes = this.syncTimelineStagesForCurrentDay();
    chronicleUpdates.push(...timelineNotes);
    this.evaluateSecretPropagation();
    this.evaluateArcProgress();

    // Auto milestone snapshot on new dawn if any event is marked milestone today
    if (this.world.timelineEvents.some((ev) => ev.milestone && ev.triggerDay === this.day)) {
      this.captureMilestone(`第 ${this.day} 日 · ${this.getCurrentSlotLabel()}（关键节点）`);
    }

    // Add quiet night whisper entry
    const nightHint = this.nightWhispers[0];
    if (nightHint && !this.backstageFeed.some((b) => b.kind === 'night_whisper' && b.day === fromDay)) {
      this.pushBackstage({
        kind: 'night_whisper',
        title: `第 ${fromDay} 日 · 庄园夜话`,
        detail: nightHint,
        actorIds: [],
        spoilerLevel: 'inferred',
      });
    }

    // Step 8: Re-schedule all NPCs for the new morning & condense daily memories
    this.behavior.initFromWorld(this.world, this.getConditionContext(), this.getActiveEvents());
    for (const c of this.world.characters) {
      if ((this.npcMemories[c.id]?.length || 0) > 0) {
        memoryNotes.push(`${c.name} 整理了 ${this.npcMemories[c.id].length} 条近期记忆`);
      }
    }

    const ending = this.evaluateEndings();
    if (ending) {
      this.emitSnapshot();
      return;
    }

    const resourceChanges = this.world.resources
      .map((r) => ({
        id: r.id,
        name: r.name,
        delta: (this.resources[r.id] ?? 0) - (beforeResources[r.id] ?? 0),
        value: this.resources[r.id] ?? 0,
      }))
      .filter((x) => x.delta !== 0);

    const cal = this.getCalendarInfo(this.day);
    const { weatherLabel } = this.getActiveWeatherAndParticle();

    const report: DayRolloverReport = {
      fromDay,
      toDay: this.day,
      cycleName: `${cal.cycleName} 第 ${cal.dayInCycle} 日`,
      weekday: cal.weekday,
      weatherLabel,
      evolvedTiles,
      mailDelivered,
      resourceChanges,
      chronicleUpdates,
      memoryNotes: memoryNotes.slice(0, 4),
      reason,
    };

    this.setPaused(true);
    this.callbacks.onAutoSave?.(this.exportSaveState('autosave'));
    this.callbacks.onDayRollover?.(report);
    this.emitSnapshot();
  }

  private syncTimelineStagesForCurrentDay(): string[] {
    const notes: string[] = [];
    const ctx = this.getConditionContext();
    for (const ev of this.world.timelineEvents) {
      const st = this.eventStatuses[ev.id] || 'planned';
      if (st === 'resolved' || st === 'altered') continue;

      const condOk = !ev.triggerCondition || evaluateCondition(ev.triggerCondition, ctx);

      if (this.day === ev.triggerDay && this.hour >= ev.startHour - 0.05 && condOk) {
        if (st !== 'active') {
          this.eventStatuses[ev.id] = 'active';
          notes.push(`【大事件爆发】${ev.title} — 前往目标场景参与演绎！`);
          if (ev.milestone && !this.milestones.some((m) => m.day === this.day && m.label.includes(ev.title))) {
            this.captureMilestone(`第 ${this.day} 日 · ${ev.title}前`);
          }
        }
      } else if (this.day > ev.triggerDay && condOk && st !== 'active') {
        this.eventStatuses[ev.id] = 'active';
        notes.push(`【大事件爆发】${ev.title} — 前往目标场景参与演绎！`);
      } else if (this.day >= ev.triggerDay - ev.foreshadowDays && this.day < ev.triggerDay) {
        if (st !== 'foreshadowing') {
          this.eventStatuses[ev.id] = 'foreshadowing';
          for (const npcId of ev.involvedNpcIds) {
            const list = this.npcRumors[npcId] || [];
            if (!list.includes(ev.foreshadowRumor)) {
              this.npcRumors[npcId] = [...list, ev.foreshadowRumor].slice(-8);
            }
          }
          notes.push(`【大事件预告】${ev.title}（第 ${ev.triggerDay} 日）传闻已开始在角色间流传。`);
        }
      }
    }
    return notes;
  }

  private rollWeightedWeather(): string {
    const weights = this.world.calendar.weatherWeights;
    const total = weights.reduce((acc, w) => acc + w.weight, 0);
    let r = Math.random() * total;
    for (const w of weights) {
      r -= w.weight;
      if (r <= 0) return w.tag;
    }
    return weights[0]?.tag || 'clear';
  }

  private evaluateTriggers() {
    const ctx = this.getConditionContext();
    for (const trig of this.world.triggers) {
      if (trig.once && this.firedTriggers.has(trig.id)) continue;
      if (!evaluateCondition(trig.condition, ctx)) continue;

      this.firedTriggers.add(trig.id);
      if (trig.effect.setFlags) Object.assign(this.storyFlags, trig.effect.setFlags);
      if (trig.effect.resourceDeltas) this.applyResourceDeltas(trig.effect.resourceDeltas);
      if (trig.effect.grantItems) {
        for (const g of trig.effect.grantItems) this.inventory[g.id] = (this.inventory[g.id] ?? 0) + g.qty;
      }
      if (trig.effect.grantEvidenceIds) {
        for (const evId of trig.effect.grantEvidenceIds) this.grantEvidence(evId, trig.name);
      }
      if (trig.effect.appendWorldBook && !this.globalWorldBookAdditions.includes(trig.effect.appendWorldBook)) {
        this.globalWorldBookAdditions.push(trig.effect.appendWorldBook);
      }
      if (trig.effect.queueMail) {
        this.pendingMail.push(trig.effect.queueMail);
      }
      if (trig.effect.toastMessage) {
        this.callbacks.onToast?.(trig.effect.toastMessage);
      }
    }
  }

  private adjustResource(resId: string, delta: number) {
    const def = this.world.resources.find((r) => r.id === resId);
    if (!def) return;
    let next = (this.resources[resId] ?? def.initial) + delta;
    if (def.min !== undefined) next = Math.max(def.min, next);
    if (def.max !== undefined) next = Math.min(def.max, next);
    this.resources[resId] = Math.round(next);
  }

  private applyResourceDeltas(deltas: Record<string, number>) {
    for (const [k, v] of Object.entries(deltas)) {
      this.adjustResource(k, v);
    }
  }

  public getSnapshot(): RuntimeSnapshot {
    const map = this.getCurrentMap();
    const cal = this.getCalendarInfo(this.day);
    const { weatherLabel } = this.getActiveWeatherAndParticle();
    const activeEvents = this.getActiveEvents();
    const activeEventAtCurrentMap = activeEvents.find((ev) => ev.locationMapId === map.mapId) || null;

    return {
      worldId: this.world.id,
      mapId: map.mapId,
      zoneId: map.zoneId,
      mapName: map.displayName,
      day: this.day,
      cycleName: cal.cycleName,
      dayInCycle: cal.dayInCycle,
      weekday: cal.weekday,
      hour: this.hour,
      timeText: this.formatHour(this.hour),
      isLateOrCurfew: this.hour >= this.world.calendar.lateOrCurfewHour,
      lateLabel: this.world.calendar.lateOrCurfewLabel,
      timeScale: this.timeScale,
      paused: this.paused,
      clockMode: this.world.calendar.clockMode || 'realtime',
      currentSlotLabel: this.getCurrentSlotLabel(),
      weatherTag: this.weatherTag,
      weatherLabel,
      resources: { ...this.resources },
      inventory: { ...this.inventory },
      selectedHotbarIndex: this.selectedHotbarIndex,
      storyFlags: { ...this.storyFlags },
      playerEvidence: [...this.playerEvidence],
      npcVitalStates: { ...this.npcVitalStates },
      npcArcStates: JSON.parse(JSON.stringify(this.npcArcStates)),
      brokenLieIds: Array.from(this.brokenLieIds),
      npcAffinity: { ...this.npcAffinity },
      npcPsych: JSON.parse(JSON.stringify(this.npcPsych)),
      npcMemories: JSON.parse(JSON.stringify(this.npcMemories)),
      npcRumors: JSON.parse(JSON.stringify(this.npcRumors)),
      backstageFeed: JSON.parse(JSON.stringify(this.backstageFeed)),
      nightWhispers: [...this.nightWhispers],
      milestones: this.milestones.map((m) => ({
        snapshotId: m.snapshotId,
        label: m.label,
        day: m.day,
        hour: m.hour,
        branchId: m.branchId,
        createdAt: m.createdAt,
        state: m.state,
      })),
      activeEnding: this.world.endings?.find((e) => e.id === this.activeEndingId) || null,
      latestBackstageToast: this.latestBackstageToast,
      globalWorldBookAdditions: [...this.globalWorldBookAdditions],
      eventStatuses: { ...this.eventStatuses },
      eventSummaries: { ...this.eventSummaries },
      activeEvents,
      foreshadowingEvents: this.getForeshadowingEvents(),
      chronicle: [...this.chronicle],
      mailbox: [...this.mailbox],
      unreadMailCount: this.mailbox.filter((m) => !m.read || !m.claimed).length,
      nearbyInteractable: this.findNearbyInteractable(),
      activeEventAtCurrentMap,
      activeObjective: this.getActiveObjective(),
      usedHotspotIds: Object.keys(this.hotspotCooldowns).filter((k) => {
        const cd = this.hotspotCooldowns[k];
        return cd.usedOnce || cd.lastDay === this.day;
      }),
    };
  }

  public emitSnapshot() {
    this.callbacks.onSnapshot?.(this.getSnapshot());
  }

  public exportSaveState(slotId: string): GameSaveState {
    const raw: GameSaveState = {
      slotId,
      worldId: this.world.id,
      savedAt: new Date().toISOString(),
      saveVersion: 2,
      branchId: this.branchId,
      day: this.day,
      hour: this.hour,
      weatherTag: this.weatherTag,
      player: {
        mapId: this.player.mapId,
        x: this.player.x,
        y: this.player.y,
        facing: this.player.facing,
      },
      resources: { ...this.resources },
      inventory: { ...this.inventory },
      selectedHotbarIndex: this.selectedHotbarIndex,
      storyFlags: { ...this.storyFlags },
      firedTriggers: Array.from(this.firedTriggers),
      hotspotCooldowns: JSON.parse(JSON.stringify(this.hotspotCooldowns)),
      statefulTileStages: { ...this.statefulTileStages },
      npcAffinity: { ...this.npcAffinity },
      npcPsych: JSON.parse(JSON.stringify(this.npcPsych)),
      npcMemories: JSON.parse(JSON.stringify(this.npcMemories)),
      npcRumors: JSON.parse(JSON.stringify(this.npcRumors)),
      globalWorldBookAdditions: [...this.globalWorldBookAdditions],
      eventStatuses: { ...this.eventStatuses },
      eventSummaries: { ...this.eventSummaries },
      chronicle: JSON.parse(JSON.stringify(this.chronicle)),
      mailbox: JSON.parse(JSON.stringify(this.mailbox)),
      pendingMail: JSON.parse(JSON.stringify(this.pendingMail)),
      playerEvidence: [...this.playerEvidence],
      npcVitalStates: { ...this.npcVitalStates },
      npcArcStates: JSON.parse(JSON.stringify(this.npcArcStates)),
      memoryRecords: JSON.parse(JSON.stringify(this.memoryRecords)),
      brokenLieIds: Array.from(this.brokenLieIds),
      secretKnowers: JSON.parse(JSON.stringify(this.secretKnowers)),
      backstageFeed: JSON.parse(JSON.stringify(this.backstageFeed)),
      nightWhispers: [...this.nightWhispers],
      activeEndingId: this.activeEndingId,
      overheardCache: JSON.parse(JSON.stringify(this.overheardCache)),
    };
    return JSON.parse(JSON.stringify(raw)) as GameSaveState;
  }

  public loadSaveState(save: GameSaveState) {
    if (save.worldId !== this.world.id) return;
    const copy = JSON.parse(JSON.stringify(save)) as GameSaveState;
    this.branchId = copy.branchId || 'main';
    this.day = copy.day;
    this.hour = copy.hour;
    this.weatherTag = copy.weatherTag;
    this.player = {
      ...copy.player,
      animFrame: 0,
      animTimer: 0,
    };
    this.resources = { ...copy.resources };
    this.inventory = { ...copy.inventory };
    this.selectedHotbarIndex = copy.selectedHotbarIndex ?? 0;
    this.storyFlags = { ...copy.storyFlags };
    this.firedTriggers = new Set(copy.firedTriggers || []);
    this.hotspotCooldowns = copy.hotspotCooldowns || {};
    this.statefulTileStages = { ...copy.statefulTileStages };
    this.npcAffinity = { ...copy.npcAffinity };
    this.npcPsych = copy.npcPsych || {};
    this.npcMemories = copy.npcMemories || {};
    this.npcRumors = copy.npcRumors || {};
    this.globalWorldBookAdditions = [...(copy.globalWorldBookAdditions || [])];
    this.eventStatuses = { ...copy.eventStatuses };
    this.eventSummaries = { ...copy.eventSummaries };
    this.chronicle = [...(copy.chronicle || [])];
    this.mailbox = [...(copy.mailbox || [])];
    this.pendingMail = [...(copy.pendingMail || [])];
    this.playerEvidence = [...(copy.playerEvidence || [])];
    this.npcVitalStates = copy.npcVitalStates || {};
    for (const c of this.world.characters) {
      if (!this.npcVitalStates[c.id]) this.npcVitalStates[c.id] = c.initialVitalState ?? 'alive';
    }
    this.npcArcStates = copy.npcArcStates || {};
    this.memoryRecords = copy.memoryRecords || [];
    this.brokenLieIds = new Set(copy.brokenLieIds || []);
    this.secretKnowers = copy.secretKnowers || {};
    this.backstageFeed = copy.backstageFeed || [];
    this.nightWhispers = copy.nightWhispers || [];
    this.activeEndingId = copy.activeEndingId;
    this.overheardCache = copy.overheardCache || [];

    this.behavior.initFromWorld(this.world, this.getConditionContext(), this.getActiveEvents());
    this.emitSnapshot();
  }
}
