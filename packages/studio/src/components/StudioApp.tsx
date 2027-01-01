import React, { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import {
  LLMConfig,
  PackValidator,
  PublishConfig,
  SkinPack,
  UniversalMap,
  ValidationIssue,
  WorldPack,
} from '@airp/schema';
import {
  BLACKREEF_PUBLISH_CONFIG,
  BLACKREEF_SKIN,
  BLACKREEF_WORLD,
  createBlankProject,
  DEFAULT_LLM_CONFIG,
  GREY_TOWER_PUBLISH_CONFIG,
  GREY_TOWER_SKIN,
  GREY_TOWER_WORLD,
  OAKBROOK_PUBLISH_CONFIG,
  OAKBROOK_SKIN,
  OAKBROOK_WORLD,
  SandboxOverrides,
} from '@airp/engine';
import { usePWAInstall } from '@airp/player';
import {
  CalendarClock,
  CheckCircle2,
  Cpu,
  Download,
  Gamepad2,
  Map as MapIcon,
  Redo2,
  Rocket,
  Save,
  ShieldCheck,
  Sparkles,
  Undo2,
  Users,
} from 'lucide-react';
import {
  applyEditCommand,
  EditCommand,
  EditCommandDraft,
} from '../commands/editCommands';
import {
  listStudioProjects,
  loadStudioLLMConfig,
  saveStudioLLMConfig,
  saveStudioProject,
  StudioProjectRecord,
} from '../db/studioDb';
import { ByokDiagnosticsPanel } from './ByokDiagnosticsPanel';
import { CoCreatorSidebar } from './CoCreatorSidebar';
import { DirectorTimelinePanel } from './DirectorTimelinePanel';
import { ExportReleasePanel } from './ExportReleasePanel';
import { LeftFourInOneWorkbench } from './LeftFourInOneWorkbench';
import { LivePlaytestPanel } from './LivePlaytestPanel';
import { MapInspectorPanel } from './MapInspectorPanel';
import { ValidatorPanel } from './ValidatorPanel';
import { WorldAndCastPanel } from './WorldAndCastPanel';

type StudioTab = 'playtest' | 'maps' | 'world_cast' | 'timeline' | 'validator' | 'byok' | 'export';

const TAB_LABELS: Record<StudioTab, string> = {
  playtest: '实时试玩',
  maps: '地图与覆盖层',
  world_cast: '世界观与人物',
  timeline: '大事件导演台',
  validator: '完整性体检',
  byok: 'BYOK 模型与诊断',
  export: '一键打包发行',
};

function deepClone<T>(obj: T): T {
  return JSON.parse(JSON.stringify(obj));
}

interface DocHistoryEntry {
  world: WorldPack;
  publishConfig: PublishConfig;
  command: EditCommand;
}

interface StudioDocState {
  world: WorldPack;
  publishConfig: PublishConfig;
  docGeneration: number;
  revision: number;
  undoStack: DocHistoryEntry[];
  redoStack: DocHistoryEntry[];
}

type StudioDocAction =
  | { type: 'DISPATCH_COMMAND'; command: EditCommand; expectedRevision?: number }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'SET_PUBLISH_CONFIG'; next: PublishConfig }
  | { type: 'RESET_DOC'; world: WorldPack; publishConfig: PublishConfig };

function studioDocReducer(state: StudioDocState, action: StudioDocAction): StudioDocState {
  switch (action.type) {
    case 'DISPATCH_COMMAND': {
      if (action.expectedRevision !== undefined && action.expectedRevision !== state.revision) {
        return state;
      }
      const { nextWorld } = applyEditCommand(state.world, action.command);
      const renamed = nextWorld.name !== state.world.name;
      const nextPublish = renamed
        ? {
            ...state.publishConfig,
            gameTitle: nextWorld.name,
            shortName: nextWorld.name.slice(0, 12),
          }
        : state.publishConfig;
      return {
        ...state,
        world: nextWorld,
        publishConfig: nextPublish,
        revision: state.revision + 1,
        undoStack: [{ world: state.world, publishConfig: state.publishConfig, command: action.command }, ...state.undoStack].slice(0, 40),
        redoStack: [],
      };
    }
    case 'UNDO': {
      if (state.undoStack.length === 0) return state;
      const [head, ...rest] = state.undoStack;
      return {
        ...state,
        world: head.world,
        publishConfig: head.publishConfig,
        revision: state.revision + 1,
        undoStack: rest,
        redoStack: [{ world: state.world, publishConfig: state.publishConfig, command: head.command }, ...state.redoStack].slice(0, 40),
      };
    }
    case 'REDO': {
      if (state.redoStack.length === 0) return state;
      const [head, ...rest] = state.redoStack;
      return {
        ...state,
        world: head.world,
        publishConfig: head.publishConfig,
        revision: state.revision + 1,
        undoStack: [{ world: state.world, publishConfig: state.publishConfig, command: head.command }, ...state.undoStack].slice(0, 40),
        redoStack: rest,
      };
    }
    case 'SET_PUBLISH_CONFIG': {
      const pubCmd: EditCommand = {
        id: `pub_${Date.now().toString(36)}`,
        baseRevision: state.revision,
        author: 'user',
        reason: '修改发行配置',
        ops: [],
        createdAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      };
      return {
        ...state,
        publishConfig: action.next,
        revision: state.revision + 1,
        undoStack: [{ world: state.world, publishConfig: state.publishConfig, command: pubCmd }, ...state.undoStack].slice(0, 40),
        redoStack: [],
      };
    }
    case 'RESET_DOC':
      return {
        world: action.world,
        publishConfig: action.publishConfig,
        docGeneration: state.docGeneration + 1,
        revision: 1,
        undoStack: [],
        redoStack: [],
      };
  }
}

export const StudioApp: React.FC = () => {
  const [activeProjectKey, setActiveProjectKey] = useState<'blackreef' | 'oakbrook' | 'greytower' | string>('blackreef');
  const [doc, dispatchDoc] = useReducer(studioDocReducer, undefined, () => ({
    world: deepClone(BLACKREEF_WORLD),
    publishConfig: deepClone(BLACKREEF_PUBLISH_CONFIG),
    docGeneration: 1,
    revision: 1,
    undoStack: [],
    redoStack: [],
  }));
  const { world, publishConfig, docGeneration, revision, undoStack, redoStack } = doc;
  const [skin, setSkin] = useState<SkinPack>(() => deepClone(BLACKREEF_SKIN));
  const [savedProjects, setSavedProjects] = useState<StudioProjectRecord[]>([]);
  const [llmConfig, setLlmConfig] = useState<LLMConfig>(DEFAULT_LLM_CONFIG);

  const [activeTab, setActiveTab] = useState<StudioTab>('playtest');
  const [selectedMapId, setSelectedMapId] = useState<string>(BLACKREEF_WORLD.homeSpawn.mapId);
  const [highlightTargetId, setHighlightTargetId] = useState<string | undefined>(undefined);
  const [saveToast, setSaveToast] = useState<string | null>(null);

  const [coCreatorOpen, setCoCreatorOpen] = useState(true);
  const [sandboxOverrides, setSandboxOverrides] = useState<SandboxOverrides | null>(null);

  const { isInstallable, isInstalled, install } = usePWAInstall();

  const flashNotice = useCallback((msg: string) => {
    setSaveToast(msg);
    setTimeout(() => setSaveToast(null), 2400);
  }, []);

  const dispatchCommand = useCallback(
    (draft: EditCommandDraft, expectedRevision?: number) => {
      const cmd: EditCommand = {
        ...draft,
        id: `cmd_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
        baseRevision: expectedRevision ?? revision,
        createdAt: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
      };
      dispatchDoc({ type: 'DISPATCH_COMMAND', command: cmd, expectedRevision });
    },
    [revision]
  );

  const handleUndo = useCallback(() => {
    const head = undoStack[0];
    if (!head) return;
    dispatchDoc({ type: 'UNDO' });
    flashNotice(`已撤销：${head.command.reason}`);
  }, [undoStack, flashNotice]);

  const handleRedo = useCallback(() => {
    const head = redoStack[0];
    if (!head) return;
    dispatchDoc({ type: 'REDO' });
    flashNotice(`已重做：${head.command.reason}`);
  }, [redoStack, flashNotice]);

  const handleUpdateWorld = useCallback(
    (next: WorldPack, reason = '手工编辑') => {
      dispatchCommand({
        author: 'user',
        reason,
        ops: [{ type: 'replace_world', nextWorld: next }],
      });
    },
    [dispatchCommand]
  );

  useEffect(() => {
    void listStudioProjects().then(setSavedProjects);
    void loadStudioLLMConfig().then(setLlmConfig);
  }, []);

  // Global Ctrl+Z / Ctrl+Y shortcut (ignore inside text inputs)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const validationReport = useMemo(() => PackValidator.validate(world, skin), [world, skin]);

  const switchToSample = (which: 'blackreef' | 'oakbrook' | 'greytower') => {
    setHighlightTargetId(undefined);
    setSandboxOverrides(null);
    if (which === 'blackreef') {
      setActiveProjectKey('blackreef');
      dispatchDoc({ type: 'RESET_DOC', world: deepClone(BLACKREEF_WORLD), publishConfig: deepClone(BLACKREEF_PUBLISH_CONFIG) });
      setSkin(deepClone(BLACKREEF_SKIN));
      setSelectedMapId(BLACKREEF_WORLD.homeSpawn.mapId);
    } else if (which === 'oakbrook') {
      setActiveProjectKey('oakbrook');
      dispatchDoc({ type: 'RESET_DOC', world: deepClone(OAKBROOK_WORLD), publishConfig: deepClone(OAKBROOK_PUBLISH_CONFIG) });
      setSkin(deepClone(OAKBROOK_SKIN));
      setSelectedMapId(OAKBROOK_WORLD.homeSpawn.mapId);
    } else {
      setActiveProjectKey('greytower');
      dispatchDoc({ type: 'RESET_DOC', world: deepClone(GREY_TOWER_WORLD), publishConfig: deepClone(GREY_TOWER_PUBLISH_CONFIG) });
      setSkin(deepClone(GREY_TOWER_SKIN));
      setSelectedMapId(GREY_TOWER_WORLD.homeSpawn.mapId);
    }
  };

  const handleCreateBlank = () => {
    const blank = createBlankProject();
    setSandboxOverrides(null);
    setActiveProjectKey(blank.worldPack.id);
    dispatchDoc({ type: 'RESET_DOC', world: blank.worldPack, publishConfig: blank.publishConfig });
    setSkin(blank.skinPack);
    setSelectedMapId(blank.worldPack.homeSpawn.mapId);
    setActiveTab('world_cast');
  };

  const handleSaveToStudioDb = async () => {
    const rec: StudioProjectRecord = {
      id: world.id,
      name: world.name,
      updatedAt: new Date().toISOString(),
      worldPack: world,
      skinPack: skin,
      publishConfig,
    };
    await saveStudioProject(rec);
    setSavedProjects(await listStudioProjects());
    flashNotice(`工程「${world.name}」已保存至本机 IndexedDB`);
  };

  const handleLoadSaved = (rec: StudioProjectRecord) => {
    setSandboxOverrides(null);
    setActiveProjectKey(rec.id);
    dispatchDoc({ type: 'RESET_DOC', world: deepClone(rec.worldPack), publishConfig: deepClone(rec.publishConfig) });
    setSkin(deepClone(rec.skinPack));
    setSelectedMapId(rec.worldPack.homeSpawn.mapId);
  };

  const handleLocateIssue = (issue: ValidationIssue) => {
    if (issue.mapId) setSelectedMapId(issue.mapId);
    setHighlightTargetId(issue.targetId);
    if (issue.targetType === 'map' || issue.targetType === 'warp' || issue.targetType === 'anchor' || issue.targetType === 'hotspot') {
      setActiveTab('maps');
    } else if (issue.targetType === 'timeline') {
      setActiveTab('timeline');
    } else {
      setActiveTab('world_cast');
    }
  };

  const handleImportMap = (map: UniversalMap) => {
    const exists = world.maps.some((m) => m.mapId === map.mapId);
    const nextMaps = exists
      ? world.maps.map((m) => (m.mapId === map.mapId ? map : m))
      : [...world.maps, map];
    dispatchCommand({
      author: 'import',
      reason: `导入地图「${map.displayName}」`,
      ops: [{ type: 'replace_world', nextWorld: { ...world, maps: nextMaps } }],
    });
  };

  const handleLaunchSandboxPlaytest = (overrides: SandboxOverrides) => {
    setSandboxOverrides(overrides);
    setActiveTab('playtest');
    flashNotice(`已进入反事实沙盘试玩态：${overrides.label || ''}`);
  };

  const handleSaveLLM = (next: LLMConfig) => {
    setLlmConfig(next);
    void saveStudioLLMConfig(next);
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      {/* Left Sidebar: 4-in-1 Workbench + Primary Views */}
      <aside className="hidden md:flex w-68 shrink-0 flex-col border-r border-slate-800 bg-slate-950">
        {/* Brand Wordmark */}
        <div className="flex h-14 items-center border-b border-slate-800 px-5">
          <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap">
            AIRP Visualized Studio
          </span>
        </div>

        {/* Left 4-in-1 Workbench (Projects / Blob+ImageBitmap Assets / Validator / BYOK) */}
        <LeftFourInOneWorkbench
          activeProjectKey={activeProjectKey}
          currentWorldId={world.id}
          savedProjects={savedProjects}
          validationReport={validationReport}
          llmConfig={llmConfig}
          onSwitchSample={switchToSample}
          onCreateBlank={handleCreateBlank}
          onLoadSavedProject={handleLoadSaved}
          onRefreshSavedProjects={() => void listStudioProjects().then(setSavedProjects)}
          onBindBlobToSkin={(assetKey, dataUrl) =>
            setSkin((prev) => ({
              ...prev,
              customSpriteSheets: { ...prev.customSpriteSheets, [assetKey]: dataUrl },
            }))
          }
          onLocateIssue={handleLocateIssue}
          onOpenByokPage={() => setActiveTab('byok')}
          onOpenValidatorPage={() => setActiveTab('validator')}
        />

        {/* Workspace Navigation */}
        <nav className="flex-1 space-y-1 overflow-y-auto p-3 text-xs">
          {(
            [
              { id: 'playtest', icon: Gamepad2, label: '实时试玩预览' },
              { id: 'maps', icon: MapIcon, label: '地图与覆盖层' },
              { id: 'world_cast', icon: Users, label: '世界观、皮肤与人物' },
              { id: 'timeline', icon: CalendarClock, label: '大事件导演台' },
              { id: 'validator', icon: ShieldCheck, label: 'PackValidator 体检' },
              { id: 'byok', icon: Cpu, label: 'BYOK 模型与诊断' },
              { id: 'export', icon: Rocket, label: '跨平台一键发行' },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 transition whitespace-nowrap ${
                  active
                    ? 'bg-slate-800 text-white font-medium'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className={`h-4 w-4 ${active ? 'text-amber-400' : 'text-slate-500'}`} />
                  {item.label}
                </span>
                {item.id === 'validator' && (
                  <span className={`font-mono text-[11px] tabular-nums ${validationReport.valid ? 'text-emerald-400' : 'text-rose-400'}`}>
                    {validationReport.valid ? 'OK' : validationReport.errorCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom Save & PWA Install */}
        <div className="border-t border-slate-800 p-3 space-y-2">
          <button
            type="button"
            onClick={() => void handleSaveToStudioDb()}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Save className="h-3.5 w-3.5 text-amber-400" />
            保存工程至本机
          </button>
          {!isInstalled && isInstallable && (
            <button
              type="button"
              onClick={() => void install()}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-700/60 bg-sky-950/60 py-1.5 text-xs text-sky-300 hover:bg-sky-900/60"
            >
              <Download className="h-3.5 w-3.5" />
              安装工坊 PWA
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Clean Top Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-6 border-b border-slate-800 bg-slate-950 px-5">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="font-semibold text-white truncate">{world.name}</span>
            <span className="text-slate-600">/</span>
            <span className="text-slate-400 whitespace-nowrap">{TAB_LABELS[activeTab]}</span>
            <span className="hidden lg:inline text-slate-700">·</span>
            <span className="hidden lg:inline text-xs text-slate-400 tabular-nums whitespace-nowrap">
              {skin.pixelScale}px · {world.maps.length} 地图 · {world.characters.length} 角色 · {world.timelineEvents.length} 大事件
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {saveToast && (
              <span className="hidden xl:inline-flex items-center gap-1 text-xs text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {saveToast}
              </span>
            )}
            <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5">
              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                className="rounded p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-30"
                title={undoStack[0] ? `撤销：${undoStack[0].command.reason} (Ctrl+Z)` : '无可撤销操作'}
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                className="rounded p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-30"
                title={redoStack[0] ? `重做：${redoStack[0].command.reason} (Ctrl+Y)` : '无可重做操作'}
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setCoCreatorOpen((v) => !v)}
              className={`hidden md:inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                coCreatorOpen
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-400" />
              AI 共创助手
            </button>
            <div className="flex md:hidden items-center gap-1.5">
              <select
                value={activeProjectKey === 'greytower' ? 'greytower' : activeProjectKey === 'oakbrook' ? 'oakbrook' : 'blackreef'}
                onChange={(e) => switchToSample(e.target.value as 'blackreef' | 'oakbrook' | 'greytower')}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
              >
                <option value="blackreef">黑礁庄园</option>
                <option value="oakbrook">橡木溪谷</option>
                <option value="greytower">灰塔学院</option>
              </select>
              <select
                value={activeTab}
                onChange={(e) => setActiveTab(e.target.value as StudioTab)}
                className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
              >
                {Object.entries(TAB_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('export')}
              className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 whitespace-nowrap shrink-0"
            >
              打包发行游戏
            </button>
          </div>
        </header>

        {/* Active Workspace Viewport + Right Co-Creator Sidebar */}
        <div className="flex flex-1 overflow-hidden">
          <main className="flex-1 overflow-y-auto bg-slate-950 min-w-0">
            {activeTab === 'playtest' && (
              <LivePlaytestPanel
                world={world}
                skin={skin}
                publishConfig={publishConfig}
                sandboxOverrides={sandboxOverrides}
                onClearSandbox={() => setSandboxOverrides(null)}
              />
            )}
            {activeTab === 'maps' && (
              <MapInspectorPanel
                world={world}
                skin={skin}
                selectedMapId={selectedMapId}
                highlightTargetId={highlightTargetId}
                onSelectMapId={(id) => {
                  setSelectedMapId(id);
                  setHighlightTargetId(undefined);
                }}
                onImportMap={handleImportMap}
                onDispatchCommand={dispatchCommand}
              />
            )}
            {activeTab === 'world_cast' && (
              <WorldAndCastPanel
                world={world}
                skin={skin}
                llmConfig={llmConfig}
                onUpdateWorld={handleUpdateWorld}
                onUpdateSkin={setSkin}
              />
            )}
            {activeTab === 'timeline' && (
              <DirectorTimelinePanel
                world={world}
                llmConfig={llmConfig}
                onUpdateWorld={handleUpdateWorld}
                onLaunchSandboxPlaytest={handleLaunchSandboxPlaytest}
              />
            )}
            {activeTab === 'validator' && (
              <ValidatorPanel report={validationReport} onLocateIssue={handleLocateIssue} />
            )}
            {activeTab === 'byok' && (
              <ByokDiagnosticsPanel llmConfig={llmConfig} onSaveLLMConfig={handleSaveLLM} />
            )}
            {activeTab === 'export' && (
              <ExportReleasePanel
                world={world}
                skin={skin}
                publishConfig={publishConfig}
                validationReport={validationReport}
                onUpdatePublishConfig={(next) => dispatchDoc({ type: 'SET_PUBLISH_CONFIG', next })}
                onOpenValidator={() => setActiveTab('validator')}
              />
            )}
          </main>

          {coCreatorOpen && (
            <CoCreatorSidebar
              key={`${world.id}_${docGeneration}`}
              world={world}
              skin={skin}
              llmConfig={llmConfig}
              selectedMapId={selectedMapId}
              activeTab={activeTab}
              docGeneration={docGeneration}
              revision={revision}
              recentHistory={undoStack.map((u) => u.command)}
              canUndo={undoStack.length > 0}
              onApplyProposal={(draft, expectedRevision) => {
                if (expectedRevision !== undefined && expectedRevision !== revision) {
                  flashNotice('工程已变更，旧草案未应用');
                  return;
                }
                dispatchCommand(draft, expectedRevision);
                flashNotice(`已应用：${draft.reason}`);
              }}
              onUndo={handleUndo}
              onClose={() => setCoCreatorOpen(false)}
            />
          )}
        </div>
      </div>
    </div>
  );
};
