import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CharacterCard,
  DayRolloverReport,
  DeltaSettlement,
  EndingDef,
  ItemDef,
  LLMConfig,
  PublishConfig,
  SkinPack,
  TimelineEvent,
  WorldPack,
} from '@airp/schema';
import { ArcShiftNotice, DEFAULT_LLM_CONFIG, GameRuntimeEngine, RuntimeSnapshot, SandboxOverrides } from '@airp/engine';
import {
  Backpack,
  BookOpen,
  Compass,
  Eye,
  FastForward,
  History,
  Mail,
  Moon,
  Settings,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  deleteGameSlot,
  listGameSaves,
  loadGameSlot,
  loadLLMConfig,
  saveGameSlot,
  saveLLMConfig,
  SaveSlotRecord,
} from '../db/playerDb';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import { BackstageLensModal } from './BackstageLensModal';
import { BagAndCodexModal } from './BagAndCodexModal';
import { ChronicleModal } from './ChronicleModal';
import { DaySummaryModal } from './DaySummaryModal';
import { DialogTheaterModal } from './DialogTheaterModal';
import { PlayerSettingsModal } from './PlayerSettingsModal';
import { TouchControls } from './TouchControls';

export interface PlayerAppProps {
  worldPack: WorldPack;
  skinPack: SkinPack;
  publishConfig?: PublishConfig;
  forceTouchControls?: boolean;
  embeddedInStudio?: boolean;
  sandboxOverrides?: SandboxOverrides;
}

type ActiveModal =
  | null
  | { kind: 'rest_confirm'; title: string; text: string }
  | { kind: 'read'; title: string; text: string }
  | { kind: 'shop'; title: string; text: string; items: ItemDef[] }
  | { kind: 'mailbox' }
  | { kind: 'theater'; participants: CharacterCard[]; activeEvent?: TimelineEvent }
  | { kind: 'day_summary'; report: DayRolloverReport }
  | { kind: 'chronicle' }
  | { kind: 'backstage' }
  | { kind: 'ending'; ending: EndingDef }
  | { kind: 'bag'; tab: 'bag' | 'evidence' | 'codex' | 'lore' }
  | { kind: 'settings' };

export const PlayerApp: React.FC<PlayerAppProps> = ({
  worldPack,
  skinPack,
  publishConfig,
  forceTouchControls = false,
  embeddedInStudio = false,
  sandboxOverrides,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GameRuntimeEngine | null>(null);

  const [snapshot, setSnapshot] = useState<RuntimeSnapshot | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [backstageHint, setBackstageHint] = useState<string | null>(null);
  const [arcShiftBanner, setArcShiftBanner] = useState<ArcShiftNotice | null>(null);
  const [guideCollapsed, setGuideCollapsed] = useState(false);
  const [omniscientUnlocked, setOmniscientUnlocked] = useState<boolean>(Boolean(embeddedInStudio));
  const [llmConfig, setLlmConfig] = useState<LLMConfig>(DEFAULT_LLM_CONFIG);
  const [saves, setSaves] = useState<SaveSlotRecord[]>([]);
  const [showIntro, setShowIntro] = useState(Boolean(publishConfig?.introText) && !sandboxOverrides);
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  const isOnline = useOnlineStatus();
  const toastTimer = useRef<number | null>(null);
  const hintTimer = useRef<number | null>(null);
  const arcTimer = useRef<number | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  };

  const showBackstageHint = (title: string) => {
    setBackstageHint(title);
    if (hintTimer.current) window.clearTimeout(hintTimer.current);
    hintTimer.current = window.setTimeout(() => setBackstageHint(null), 4600);
  };

  const showArcShift = (info: ArcShiftNotice) => {
    setArcShiftBanner(info);
    if (arcTimer.current) window.clearTimeout(arcTimer.current);
    arcTimer.current = window.setTimeout(() => setArcShiftBanner(null), 6500);
  };

  useEffect(() => {
    const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
    setIsTouchDevice(coarse);
  }, []);

  // Initialize or recreate runtime when worldPack or skinPack switches
  useEffect(() => {
    const engine = new GameRuntimeEngine(worldPack, skinPack, {
      onSnapshot: (snap) => setSnapshot(snap),
      onToast: (msg) => showToast(msg),
      onBackstageHint: (entry) => showBackstageHint(entry.title),
      onArcShift: (info) => showArcShift(info),
      onEndingReached: (ending) => {
        if (ending.unlockOmniscient) setOmniscientUnlocked(true);
        setModal({ kind: 'ending', ending });
      },
      onOpenRestConfirm: (title, text) => setModal({ kind: 'rest_confirm', title, text }),
      onOpenReadModal: (title, text) => setModal({ kind: 'read', title, text }),
      onOpenShop: (title, text, items) => setModal({ kind: 'shop', title, text, items }),
      onOpenMailbox: () => setModal({ kind: 'mailbox' }),
      onOpenTheater: (participants, activeEvent) => setModal({ kind: 'theater', participants, activeEvent }),
      onDayRollover: (report) => setModal({ kind: 'day_summary', report }),
      onAutoSave: (state) => {
        if (sandboxOverrides) return;
        const mapName = worldPack.maps.find((m) => m.mapId === state.player.mapId)?.displayName || state.player.mapId;
        void saveGameSlot(worldPack.id, 'autosave', mapName, state).then(() => {
          void listGameSaves(worldPack.id).then(setSaves);
        });
      },
    });
    engineRef.current = engine;
    setModal(null);

    if (sandboxOverrides) {
      setShowIntro(false);
      setSaves([]);
      engine.applySandboxOverrides(sandboxOverrides);
    }

    if (canvasRef.current) {
      engine.attachCanvas(canvasRef.current);
    }

    void loadLLMConfig(worldPack.id).then(setLlmConfig);
    if (!sandboxOverrides) {
      void listGameSaves(worldPack.id).then(setSaves);
    }

    return () => {
      engine.detachCanvas();
    };
  }, [worldPack, skinPack, sandboxOverrides]);

  // Auto-pause world clock whenever any modal or intro splash is open
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setPaused(modal !== null || showIntro);
  }, [modal, showIntro]);

  // Keyboard controls (WASD/Arrows, E/Space interact, F use item, 1-6 hotbar)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (modal !== null || showIntro) return;
      const engine = engineRef.current;
      if (!engine) return;

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      engine.setKeyDown(e.code, true);

      if (e.code === 'KeyE' || e.code === 'Space') {
        engine.interactPrimary();
      } else if (e.code === 'KeyF') {
        engine.useSelectedItem();
      } else if (e.code.startsWith('Digit')) {
        const n = Number(e.code.slice(5)) - 1;
        if (n >= 0 && n < 8) engine.setSelectedHotbarIndex(n);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      engineRef.current?.setKeyDown(e.code, false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [modal, showIntro]);

  const hotbarItems = useMemo(() => {
    if (!snapshot) return [];
    return worldPack.items.filter((i) => (snapshot.inventory[i.id] ?? 0) > 0).slice(0, 7);
  }, [worldPack.items, snapshot]);

  const giftableItems = useMemo(() => {
    if (!snapshot) return [];
    return worldPack.items
      .filter((i) => i.giftable && (snapshot.inventory[i.id] ?? 0) > 0)
      .map((item) => ({ item, qty: snapshot.inventory[item.id] ?? 0 }));
  }, [worldPack.items, snapshot]);

  const showTouch = forceTouchControls || (isTouchDevice && (publishConfig?.enableTouchControlsAuto ?? true));
  const lockedChronicle = publishConfig?.lockChronicleToPlayerView ?? false;

  const handleCloseTheater = (delta: DeltaSettlement | null, resolvedEventId?: string) => {
    if (delta && engineRef.current) {
      engineRef.current.applyDeltaSettlement(delta, resolvedEventId);
      const relNotes = Object.entries(delta.relationDeltas || {}).map(([npcId, v]) => {
        const name = worldPack.characters.find((c) => c.id === npcId)?.name || npcId;
        return `${name} ${v >= 0 ? `+${v}` : v}`;
      });
      showToast(
        relNotes.length > 0 ? `已结算：${relNotes.join(' / ')}` : `已结算：${delta.summary.slice(0, 28)}`
      );
    }
    setModal(null);
  };

  return (
    <div className="relative flex h-full w-full select-none flex-col overflow-hidden bg-slate-950 text-slate-100">
      {/* Main Full-Viewport Pixel Canvas (pure canvas, zero floating nameplates) */}
      <canvas
        ref={canvasRef}
        onClick={() => {
          if (modal === null && !showIntro) {
            engineRef.current?.interactPrimary();
          }
        }}
        className="pixel-canvas block h-full w-full cursor-pointer"
      />

      {/* Compact Top HUD */}
      {snapshot && (
        <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-start justify-between gap-3 p-3 safe-top safe-left safe-right">
          {/* Left: Location, Calendar, Clock & Speed */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-lg border border-slate-800/90 bg-slate-950/82 px-3.5 py-2 text-xs backdrop-blur-md">
            <span className="font-semibold text-white whitespace-nowrap">{snapshot.mapName}</span>
            <span className="text-slate-600">·</span>
            <span className="tabular-nums text-slate-200 whitespace-nowrap">
              {snapshot.cycleName} 第{snapshot.dayInCycle}日 ({snapshot.weekday})
            </span>
            <span className="text-slate-600">·</span>
            <span className={`font-mono font-semibold tabular-nums whitespace-nowrap ${snapshot.isLateOrCurfew ? 'text-amber-400' : 'text-sky-300'}`}>
              {snapshot.clockMode === 'slot' ? `${snapshot.currentSlotLabel} (${snapshot.timeText})` : snapshot.timeText}
            </span>
            <span className="text-slate-400 whitespace-nowrap">{snapshot.weatherLabel}</span>
            {snapshot.isLateOrCurfew && (
              <span className="font-medium text-amber-400 whitespace-nowrap">· {snapshot.lateLabel}</span>
            )}

            <div className="ml-1 flex items-center gap-1 border-l border-slate-800 pl-2">
              {snapshot.clockMode !== 'slot' &&
                [1, 5].map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => engineRef.current?.setTimeScale(spd)}
                    className={`rounded px-1.5 py-0.5 font-mono text-[11px] transition ${
                      snapshot.timeScale === spd
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    {spd}×
                  </button>
                ))}
              <button
                type="button"
                onClick={() => engineRef.current?.jumpToNextTimeSlot()}
                title="推进至下一时段"
                className="flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-slate-700 whitespace-nowrap"
              >
                <FastForward className="h-3 w-3" />
                {snapshot.clockMode === 'slot' ? '下一时段' : ''}
              </button>
            </div>
          </div>

          {/* Right: Resources & Compact Actions */}
          <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-2">
            {/* Resources Ledger */}
            <div className="flex items-center gap-3 rounded-lg border border-slate-800/90 bg-slate-950/82 px-3 py-2 text-xs tabular-nums backdrop-blur-md">
              {worldPack.resources
                .filter((r) => r.showInHud)
                .map((r) => (
                  <span key={r.id} className="flex items-center gap-1 whitespace-nowrap">
                    <span>{r.icon}</span>
                    <span className="font-medium text-white">{snapshot.resources[r.id] ?? r.initial}</span>
                    <span className="hidden sm:inline text-slate-400">{r.name}</span>
                  </span>
                ))}
            </div>

            {/* Compact Menu Bar */}
            <div className="flex items-center gap-1 rounded-lg border border-slate-800/90 bg-slate-950/82 p-1 backdrop-blur-md">
              <button
                type="button"
                onClick={() => setModal({ kind: 'backstage' })}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-amber-200 hover:bg-slate-800 whitespace-nowrap"
                title="幕后窥镜 / 上帝视角"
              >
                <Eye className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden md:inline">窥镜</span>
                {snapshot.backstageFeed.length > 0 && (
                  <span className="font-mono text-[10px] font-semibold text-amber-400">
                    ({snapshot.backstageFeed.length})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setModal({ kind: 'chronicle' })}
                className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-slate-200 hover:bg-slate-800 whitespace-nowrap"
                title="大事件年表与里程碑回溯"
              >
                <BookOpen className="h-3.5 w-3.5 text-sky-400" />
                <span className="hidden md:inline">年表</span>
                {snapshot.activeEvents.length > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-amber-400">({snapshot.activeEvents.length})</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setModal({ kind: 'bag', tab: 'bag' })}
                className="rounded-md p-1.5 text-slate-200 hover:bg-slate-800"
                title="随身行囊"
              >
                <Backpack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setModal({ kind: 'bag', tab: 'codex' })}
                className="rounded-md p-1.5 text-slate-200 hover:bg-slate-800"
                title="人物档案"
              >
                <Users className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setModal({ kind: 'mailbox' })}
                className="relative rounded-md p-1.5 text-slate-200 hover:bg-slate-800"
                title="信箱与来信"
              >
                <Mail className="h-3.5 w-3.5" />
                {snapshot.unreadMailCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 font-mono text-[10px] font-bold text-amber-400">
                    {snapshot.unreadMailCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() =>
                  setModal({
                    kind: 'rest_confirm',
                    title: '快捷休眠跨日',
                    text: '立即结束今天并执行跨日结算（重置体力、演进地块、投递来信并自动存档）？',
                  })
                }
                className="rounded-md p-1.5 text-indigo-300 hover:bg-slate-800"
                title="快捷休眠跨日"
              >
                <Moon className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setModal({ kind: 'settings' })}
                className="rounded-md p-1.5 text-slate-200 hover:bg-slate-800"
                title="存档与模型设置"
              >
                <Settings className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Active Grand Event Banner (non-blocking top-center strip) */}
      {snapshot?.activeEventAtCurrentMap && modal === null && (
        <div className="pointer-events-auto absolute top-16 left-1/2 z-20 -translate-x-1/2 rounded-lg border border-amber-500/40 bg-slate-950/90 px-4 py-2 text-xs text-amber-200 shadow-lg backdrop-blur-md">
          <span className="font-semibold text-amber-400">正在发生 · {snapshot.activeEventAtCurrentMap.title}</span>
          <span className="mx-2 text-slate-600">|</span>
          <span>靠近在场角色按 E 即可开启专属大事件演绎</span>
        </div>
      )}

      {/* Offline Banner */}
      {!isOnline && (
        <div className="pointer-events-none absolute top-16 right-3 z-20 rounded-md border border-amber-500/40 bg-slate-950/85 px-2.5 py-1 text-[11px] text-amber-300">
          离线模式 · 正在使用本机存档与规则引擎
        </div>
      )}

      {/* Collapsible Objective Guide (First-Chapter & Ongoing Guidance) */}
      {snapshot?.activeObjective && modal === null && !showIntro && (
        <div className="pointer-events-auto absolute top-16 left-3 z-20 max-w-xs rounded-lg border border-sky-500/35 bg-slate-950/88 text-xs shadow-lg backdrop-blur-md">
          <button
            type="button"
            onClick={() => setGuideCollapsed((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sky-300 hover:text-sky-200"
          >
            <span className="flex items-center gap-1.5 font-semibold whitespace-nowrap">
              <Compass className="h-3.5 w-3.5 shrink-0" />
              当前指引：{snapshot.activeObjective.title}
            </span>
          </button>
          {!guideCollapsed && (
            <p className="border-t border-slate-800/80 px-3 py-2 text-[11px] leading-relaxed text-slate-300">
              {snapshot.activeObjective.hint}
            </p>
          )}
        </div>
      )}

      {/* Non-blocking 6s Auto-dismiss Character Arc Shift Card */}
      {arcShiftBanner && (
        <div className="pointer-events-auto absolute top-20 right-4 z-40 w-80 rounded-xl border border-amber-400/50 bg-slate-900/95 p-4 text-xs shadow-2xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold text-amber-300">
                人物蜕变 · {arcShiftBanner.npcName}
              </div>
              <div className="mt-0.5 text-[11px] text-amber-100/90">
                {arcShiftBanner.fromLabel} → {arcShiftBanner.toLabel}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setArcShiftBanner(null)}
              className="text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-2 leading-relaxed text-slate-200">{arcShiftBanner.transitionText}</p>
        </div>
      )}

      {/* Toast Feedback */}
      {toast && (
        <div className="pointer-events-none absolute bottom-28 left-1/2 z-30 -translate-x-1/2 rounded-lg border border-slate-700 bg-slate-900/95 px-4 py-2 text-xs font-medium text-slate-100 shadow-xl">
          {toast}
        </div>
      )}

      {/* Subtle Backstage Hint Pill (click to open Backstage Lens) */}
      {backstageHint && modal === null && (
        <button
          type="button"
          onClick={() => {
            setBackstageHint(null);
            setModal({ kind: 'backstage' });
          }}
          className="pointer-events-auto absolute right-4 bottom-24 z-30 flex items-center gap-2 rounded-lg border border-amber-500/40 bg-slate-950/92 px-3.5 py-2 text-xs text-amber-200 shadow-xl backdrop-blur-md transition hover:border-amber-400"
        >
          <Eye className="h-3.5 w-3.5 text-amber-400" />
          <span>{backstageHint} · 点击窥镜</span>
        </button>
      )}

      {/* Adaptive Virtual Touch Controls */}
      {showTouch && modal === null && !showIntro && (
        <TouchControls
          onAxisChange={(x, y) => engineRef.current?.setVirtualAxis(x, y)}
          onInteract={() => engineRef.current?.interactPrimary()}
          onUseItem={() => engineRef.current?.useSelectedItem()}
          interactLabel={snapshot?.nearbyInteractable?.label}
        />
      )}

      {/* Bottom Interaction Prompt + Hotbar */}
      {snapshot && (
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 p-3 safe-bottom">
          {/* Contextual Nearby Prompt (character names live here, never floating on canvas) */}
          {snapshot.nearbyInteractable && modal === null && (
            <button
              type="button"
              onClick={() => engineRef.current?.interactPrimary()}
              className="pointer-events-auto flex items-center gap-2.5 rounded-lg border border-slate-700 bg-slate-950/90 px-4 py-2 text-xs text-white shadow-lg backdrop-blur-md transition hover:border-amber-500/60"
            >
              <span className="rounded bg-amber-500 px-1.5 py-0.5 font-mono text-[11px] font-bold text-slate-950">E</span>
              <span className="font-medium">{snapshot.nearbyInteractable.label}</span>
              {snapshot.nearbyInteractable.sublabel && (
                <span className="text-slate-400">· {snapshot.nearbyInteractable.sublabel}</span>
              )}
            </button>
          )}

          {/* Hotbar */}
          <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-slate-800 bg-slate-950/88 p-1.5 shadow-xl backdrop-blur-md">
            {hotbarItems.map((item, idx) => {
              const selected = idx === snapshot.selectedHotbarIndex;
              const qty = snapshot.inventory[item.id] ?? 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => engineRef.current?.setSelectedHotbarIndex(idx)}
                  title={`${item.name}：${item.description}`}
                  className={`relative flex h-11 w-11 flex-col items-center justify-center rounded-lg border text-base transition ${
                    selected
                      ? 'border-amber-400 bg-amber-500/20 text-white'
                      : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <span className="absolute top-0.5 left-1 font-mono text-[9px] text-slate-500">{idx + 1}</span>
                  <span>{item.icon}</span>
                  {item.consumable && (
                    <span className="absolute right-1 bottom-0.5 font-mono text-[9px] text-slate-300 tabular-nums">
                      {qty}
                    </span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => engineRef.current?.useSelectedItem()}
              className="ml-1 flex h-11 items-center gap-1.5 rounded-lg bg-slate-800 px-3 text-xs font-medium text-amber-300 hover:bg-slate-700 whitespace-nowrap"
              title="快捷键 F"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">使用 (F)</span>
            </button>
          </div>
        </div>
      )}

      {/* Standalone Title Intro Overlay */}
      {showIntro && publishConfig && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/92 p-6 backdrop-blur-md">
          <div className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-7 text-center shadow-2xl">
            {publishConfig.coverDataUrl && (
              <img
                src={publishConfig.coverDataUrl}
                alt={publishConfig.gameTitle}
                referrerPolicy="no-referrer"
                className="mb-5 h-44 w-full rounded-lg object-cover"
              />
            )}
            <p className="text-xs text-amber-400">{worldPack.genreTag} · v{publishConfig.version}</p>
            <h1 className="mt-1.5 text-2xl font-bold text-white">{publishConfig.gameTitle}</h1>
            <p className="mt-3 whitespace-pre-line text-left text-sm leading-relaxed text-slate-300">
              {publishConfig.introText || worldPack.tagline}
            </p>
            <div className="mt-6 flex flex-col gap-2">
              <button
                type="button"
                onClick={() => setShowIntro(false)}
                className="w-full rounded-lg bg-amber-500 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-400"
              >
                进入世界
              </button>
              {saves.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    const st = await loadGameSlot(worldPack.id, saves[0].slotId);
                    if (st) engineRef.current?.loadSaveState(st);
                    setShowIntro(false);
                  }}
                  className="w-full rounded-lg border border-slate-700 py-2 text-xs text-slate-200 hover:bg-slate-800"
                >
                  继续最近存档（第 {saves[0].day} 日 · {saves[0].mapName}）
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modals (all automatically pause world clock) */}
      {modal?.kind === 'rest_confirm' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <h3 className="text-base font-semibold text-white">{modal.title}</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-300">{modal.text}</p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => {
                  setModal(null);
                  engineRef.current?.executeDayRollover(modal.title.includes('快捷') ? 'hud_sleep' : 'rest_hotspot');
                }}
                className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                确认跨日结算
              </button>
            </div>
          </div>
        </div>
      )}

      {modal?.kind === 'read' && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">{modal.title}</h3>
              <button type="button" onClick={() => setModal(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-slate-200">{modal.text}</p>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setModal(null)}
                className="rounded-lg bg-slate-800 px-4 py-1.5 text-xs font-medium text-white hover:bg-slate-700"
              >
                合上
              </button>
            </div>
          </div>
        </div>
      )}

      {modal?.kind === 'shop' && snapshot && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-white">{modal.title}</h3>
                <p className="text-xs text-slate-400">{modal.text}</p>
              </div>
              <button type="button" onClick={() => setModal(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-2.5">
              {modal.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/60 px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xl">{item.icon}</span>
                    <div>
                      <div className="text-sm font-medium text-white">
                        {item.name}{' '}
                        <span className="text-xs text-slate-400 tabular-nums">
                          （持有 {snapshot.inventory[item.id] ?? 0}）
                        </span>
                      </div>
                      <div className="text-xs text-slate-400">{item.description}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.buyShopItem(item.id)}
                    className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold tabular-nums text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
                  >
                    购买 · {item.price}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {modal?.kind === 'mailbox' && snapshot && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-xl border border-slate-700 bg-slate-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
              <h3 className="text-base font-semibold text-white">信箱与来信包裹</h3>
              <button type="button" onClick={() => setModal(null)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-3 overflow-y-auto p-6">
              {snapshot.mailbox.length === 0 ? (
                <p className="text-sm text-slate-400">暂无来信。</p>
              ) : (
                snapshot.mailbox.map((mail) => (
                  <div key={mail.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-4">
                    <div className="flex items-center justify-between text-xs text-slate-400">
                      <span>{mail.sender}</span>
                      <span className="tabular-nums">第 {mail.dayDelivered} 日送达</span>
                    </div>
                    <h4 className="mt-1 text-sm font-semibold text-white">{mail.subject}</h4>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{mail.body}</p>
                    {!mail.claimed && (
                      <button
                        type="button"
                        onClick={() => engineRef.current?.claimMail(mail.id)}
                        className="mt-3 rounded-md bg-amber-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                      >
                        领取信件附件
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {modal?.kind === 'theater' && snapshot && engineRef.current && (
        <DialogTheaterModal
          world={worldPack}
          atlas={engineRef.current.renderer.getAtlas()}
          snapshot={snapshot}
          participants={modal.participants}
          activeEvent={modal.activeEvent}
          llmConfig={llmConfig}
          giftableItems={giftableItems}
          onGiftItem={(npcId, itemId) =>
            engineRef.current?.giftItemToNpc(npcId, itemId) || { ok: false, reaction: '', delta: 0 }
          }
          onLieBroken={(npcId, lieId, flag) => engineRef.current?.recordLieBroken(npcId, lieId, flag)}
          onPrivateChatStarted={(targetId, bystanders) =>
            engineRef.current?.recordPrivateChatSuspicion(targetId, bystanders)
          }
          onComplete={handleCloseTheater}
        />
      )}

      {modal?.kind === 'backstage' && snapshot && (
        <BackstageLensModal
          world={worldPack}
          snapshot={snapshot}
          allowOmniscient={omniscientUnlocked || !lockedChronicle}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'ending' && snapshot && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/88 p-6 backdrop-blur-md">
          <div className="w-full max-w-lg rounded-xl border border-amber-500/40 bg-slate-900 p-7 text-center shadow-2xl">
            <p className="text-xs font-medium text-amber-400">结局达成 · 第 {snapshot.day} 日</p>
            <h2 className="mt-2 text-2xl font-bold text-white">{modal.ending.title}</h2>
            <p className="mt-1.5 text-xs text-slate-300">{modal.ending.subtitle}</p>
            <p className="mt-4 rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-left text-sm leading-relaxed text-slate-200">
              {modal.ending.epilogue}
            </p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => setModal({ kind: 'backstage' })}
                className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
              >
                <Eye className="h-3.5 w-3.5" />
                开启《命运之书》上帝复盘
              </button>
              {snapshot.milestones.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const last = snapshot.milestones[snapshot.milestones.length - 1];
                    engineRef.current?.rollbackToMilestone(last.snapshotId);
                    setModal(null);
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-950/40 px-4 py-2 text-xs text-sky-200 hover:bg-sky-900/50"
                >
                  <History className="h-3.5 w-3.5" />
                  回溯至最近快照改命
                </button>
              )}
              <button
                type="button"
                onClick={() => setModal(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-300 hover:bg-slate-800"
              >
                返回画面
              </button>
            </div>
          </div>
        </div>
      )}

      {modal?.kind === 'day_summary' && (
        <DaySummaryModal report={modal.report} onContinue={() => setModal(null)} />
      )}

      {modal?.kind === 'chronicle' && snapshot && (
        <ChronicleModal
          world={worldPack}
          snapshot={snapshot}
          lockedToPlayerView={lockedChronicle}
          onRollbackMilestone={(snapshotId) => {
            engineRef.current?.rollbackToMilestone(snapshotId);
            setModal(null);
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'bag' && snapshot && engineRef.current && (
        <BagAndCodexModal
          world={worldPack}
          atlas={engineRef.current.renderer.getAtlas()}
          snapshot={snapshot}
          initialTab={modal.tab}
          onSelectHotbarItem={(itemId) => {
            const idx = hotbarItems.findIndex((i) => i.id === itemId);
            if (idx >= 0) engineRef.current?.setSelectedHotbarIndex(idx);
          }}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.kind === 'settings' && snapshot && (
        <PlayerSettingsModal
          worldId={worldPack.id}
          worldName={worldPack.name}
          llmConfig={llmConfig}
          saves={saves}
          onSaveLLMConfig={(cfg) => {
            setLlmConfig(cfg);
            void saveLLMConfig(worldPack.id, cfg);
          }}
          onSaveSlot={async (slotId) => {
            if (sandboxOverrides) {
              showToast('反事实沙盘试玩态已禁用持久存读档，以免覆盖正常进度');
              return;
            }
            const eng = engineRef.current;
            if (!eng) return;
            const st = eng.exportSaveState(slotId);
            await saveGameSlot(worldPack.id, slotId, snapshot.mapName, st);
            setSaves(await listGameSaves(worldPack.id));
            showToast(`已保存至 ${slotId}`);
          }}
          onLoadSlot={async (slotId) => {
            if (sandboxOverrides) {
              showToast('反事实沙盘试玩态已禁用持久存读档，以免覆盖假设状态');
              return;
            }
            const st = await loadGameSlot(worldPack.id, slotId);
            if (st && engineRef.current) {
              engineRef.current.loadSaveState(st);
              setModal(null);
              showToast(`已读取存档（第 ${st.day} 日）`);
            }
          }}
          onDeleteSlot={async (slotId) => {
            if (sandboxOverrides) {
              showToast('反事实沙盘试玩态已禁用删除正常存档');
              return;
            }
            await deleteGameSlot(worldPack.id, slotId);
            setSaves(await listGameSaves(worldPack.id));
          }}
          onRestartWorld={() => {
            const eng = engineRef.current;
            if (!eng) return;
            eng.resetToInitialState();
            if (sandboxOverrides) {
              eng.applySandboxOverrides(sandboxOverrides);
              setModal(null);
              showToast('已重置回当前反事实沙盘初始态');
              return;
            }
            setModal(null);
            showToast('已重新开始新旅程');
          }}
          onClose={() => setModal(null)}
        />
      )}
    </div>
  );
};
