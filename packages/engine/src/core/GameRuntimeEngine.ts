import {
  CharacterCard,
  ChronicleEntry,
  DayRolloverReport,
  DeltaSettlement,
  Facing,
  GameSaveState,
  Hotspot,
  ItemDef,
  MailMessage,
  ParticleRecipe,
  SkinPack,
  TimelineEvent,
  TimelineEventStatus,
  UniversalMap,
  WorldPack,
} from '@airp/schema';
import { CanvasRenderer } from './CanvasRenderer';
import { ConditionContext, evaluateCondition } from './ConditionEvaluator';
import { MapNavigationCore } from './MapNavigationCore';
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
  weatherTag: string;
  weatherLabel: string;
  resources: Record<string, number>;
  inventory: Record<string, number>;
  selectedHotbarIndex: number;
  storyFlags: Record<string, boolean>;
  npcAffinity: Record<string, number>;
  npcPsych: Record<string, Record<string, number>>;
  npcMemories: Record<string, string[]>;
  npcRumors: Record<string, string[]>;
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
}

export interface RuntimeCallbacks {
  onSnapshot?: (snap: RuntimeSnapshot) => void;
  onToast?: (msg: string) => void;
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
    for (const c of this.world.characters) {
      this.npcAffinity[c.id] = c.initialAffinity;
      this.npcPsych[c.id] = {};
      for (const ax of c.psychAxes) this.npcPsych[c.id][ax.id] = ax.initial;
      this.npcMemories[c.id] = [];
      this.npcRumors[c.id] = [];
    }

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

  public jumpToNextTimeSlot() {
    const slots = [9, 13, 17, this.world.calendar.lateOrCurfewHour, this.world.calendar.forceRolloverHour - 0.1];
    const next = slots.find((h) => h > this.hour + 0.15);
    if (next !== undefined && next < this.world.calendar.forceRolloverHour) {
      this.hour = next;
      this.evaluateTriggers();
      this.emitSnapshot();
      this.callbacks.onToast?.(`时间推进至 ${this.formatHour(this.hour)}`);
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
    return {
      day: this.day,
      hour: this.hour,
      weatherTag: this.weatherTag,
      mapId: this.player.mapId,
      resources: this.resources,
      inventory: this.inventory,
      storyFlags: this.storyFlags,
      npcAffinity: this.npcAffinity,
    };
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
        npcs: this.behavior.getAgentsInMap(this.player.mapId),
        statefulTileStages: this.statefulTileStages,
        hour: this.hour,
        weatherTag: this.weatherTag,
        activeParticleRecipe: particle,
        ambientTint,
        dt: this.paused ? 0 : rawDt,
      });
    }

    this.rafId = requestAnimationFrame(this.loop);
  };

  private tickSimulation(dt: number) {
    // 1. Advance continuous world clock (default: 1 game hour = realMinutesPerGameHour * 60s)
    const hoursPerRealSec = 1 / Math.max(10, this.world.calendar.realMinutesPerGameHour * 60);
    this.hour += dt * hoursPerRealSec * this.timeScale;

    if (this.hour >= this.world.calendar.forceRolloverHour) {
      this.executeDayRollover('force_rollover');
      return;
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

    // 1. Nearby NPC in same mapId
    const npcs = this.behavior.getAgentsInMap(map.mapId);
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
        .getAgentsInMap(this.player.mapId)
        .filter((a) => a.id !== card.id && Math.hypot(a.x - this.player.x, a.y - this.player.y) <= 3.5)
        .map((a) => this.world.characters.find((c) => c.id === a.id))
        .filter((c): c is CharacterCard => Boolean(c));

      const activeEv = this.getActiveEvents().find((ev) => ev.locationMapId === this.player.mapId);
      this.setPaused(true);
      this.callbacks.onOpenTheater?.([card, ...nearbyOthers.slice(0, 2)], activeEv);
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
        if (eff.resourceDeltas) this.applyResourceDeltas(eff.resourceDeltas);
        if (eff.setFlags) Object.assign(this.storyFlags, eff.setFlags);
        if (eff.appendWorldBook && !this.globalWorldBookAdditions.includes(eff.appendWorldBook)) {
          this.globalWorldBookAdditions.push(eff.appendWorldBook);
        }
        this.evaluateTriggers();
        this.emitSnapshot();
        this.callbacks.onToast?.(eff.text || eff.title);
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
    } else if (npc.giftPreferences.disliked.includes(itemId)) {
      delta = -4;
      reaction = `${npc.name}礼貌地皱了皱眉：“谢谢，不过我对${item.name}实在不算偏爱。”（好感 ${delta}）`;
    } else {
      reaction = `${npc.name}欣然收下了${item.name}。（好感 +${delta}）`;
    }

    this.npcAffinity[npcId] = Math.max(-100, Math.min(100, (this.npcAffinity[npcId] ?? npc.initialAffinity) + delta));
    this.npcMemories[npcId] = [...(this.npcMemories[npcId] || []), `第${this.day}日收到了玩家赠送的${item.name}。`].slice(-12);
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
      this.npcMemories[m.npcId] = [...(this.npcMemories[m.npcId] || []), m.text].slice(-14);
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
        this.eventStatuses[ev.id] = 'resolved';
        this.eventSummaries[ev.id] = delta.summary;
        const cal = this.getCalendarInfo(this.day);
        this.chronicle.unshift({
          id: `chr_${ev.id}_${this.day}`,
          eventId: ev.id,
          day: this.day,
          cycleName: cal.cycleName,
          title: ev.title,
          summary: delta.summary,
          outcome: 'resolved',
        });
        const entry = ev.defaultAftermath.worldBookEntry;
        if (entry && !this.globalWorldBookAdditions.includes(entry)) {
          this.globalWorldBookAdditions.push(entry);
        }
      }
    }

    this.evaluateTriggers();
    this.emitSnapshot();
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
        this.eventStatuses[ev.id] = 'altered';
        this.eventSummaries[ev.id] = ev.defaultAftermath.summary;
        const cal = this.getCalendarInfo(fromDay);
        this.chronicle.unshift({
          id: `chr_${ev.id}_${fromDay}`,
          eventId: ev.id,
          day: fromDay,
          cycleName: cal.cycleName,
          title: ev.title,
          summary: `${ev.defaultAftermath.summary}（你未亲临现场，世界自主推演了余波）`,
          outcome: 'altered',
        });
        if (ev.defaultAftermath.worldBookEntry && !this.globalWorldBookAdditions.includes(ev.defaultAftermath.worldBookEntry)) {
          this.globalWorldBookAdditions.push(ev.defaultAftermath.worldBookEntry);
        }
        if (ev.defaultAftermath.setFlags) Object.assign(this.storyFlags, ev.defaultAftermath.setFlags);
        chronicleUpdates.push(`【自主演化】${ev.title}：${ev.defaultAftermath.summary}`);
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

    // Step 8: Re-schedule all NPCs for the new morning & condense daily memories
    this.behavior.initFromWorld(this.world, this.getConditionContext(), this.getActiveEvents());
    for (const c of this.world.characters) {
      if ((this.npcMemories[c.id]?.length || 0) > 0) {
        memoryNotes.push(`${c.name} 整理了 ${this.npcMemories[c.id].length} 条近期记忆`);
      }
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

      if (this.day >= ev.triggerDay && condOk) {
        if (st !== 'active') {
          this.eventStatuses[ev.id] = 'active';
          notes.push(`【大事件爆发】${ev.title} — 前往目标场景参与演绎！`);
        }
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
      weatherTag: this.weatherTag,
      weatherLabel,
      resources: { ...this.resources },
      inventory: { ...this.inventory },
      selectedHotbarIndex: this.selectedHotbarIndex,
      storyFlags: { ...this.storyFlags },
      npcAffinity: { ...this.npcAffinity },
      npcPsych: JSON.parse(JSON.stringify(this.npcPsych)),
      npcMemories: JSON.parse(JSON.stringify(this.npcMemories)),
      npcRumors: JSON.parse(JSON.stringify(this.npcRumors)),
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
    };
  }

  public emitSnapshot() {
    this.callbacks.onSnapshot?.(this.getSnapshot());
  }

  public exportSaveState(slotId: string): GameSaveState {
    return {
      slotId,
      worldId: this.world.id,
      savedAt: new Date().toISOString(),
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
      chronicle: [...this.chronicle],
      mailbox: [...this.mailbox],
      pendingMail: [...this.pendingMail],
    };
  }

  public loadSaveState(save: GameSaveState) {
    if (save.worldId !== this.world.id) return;
    this.day = save.day;
    this.hour = save.hour;
    this.weatherTag = save.weatherTag;
    this.player = {
      ...save.player,
      animFrame: 0,
      animTimer: 0,
    };
    this.resources = { ...save.resources };
    this.inventory = { ...save.inventory };
    this.selectedHotbarIndex = save.selectedHotbarIndex ?? 0;
    this.storyFlags = { ...save.storyFlags };
    this.firedTriggers = new Set(save.firedTriggers || []);
    this.hotspotCooldowns = save.hotspotCooldowns || {};
    this.statefulTileStages = { ...save.statefulTileStages };
    this.npcAffinity = { ...save.npcAffinity };
    this.npcPsych = save.npcPsych || {};
    this.npcMemories = save.npcMemories || {};
    this.npcRumors = save.npcRumors || {};
    this.globalWorldBookAdditions = [...(save.globalWorldBookAdditions || [])];
    this.eventStatuses = { ...save.eventStatuses };
    this.eventSummaries = { ...save.eventSummaries };
    this.chronicle = [...(save.chronicle || [])];
    this.mailbox = [...(save.mailbox || [])];
    this.pendingMail = [...(save.pendingMail || [])];

    this.behavior.initFromWorld(this.world, this.getConditionContext(), this.getActiveEvents());
    this.emitSnapshot();
  }
}
