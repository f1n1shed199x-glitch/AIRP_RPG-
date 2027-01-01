import React, { useRef, useState } from 'react';
import { LLMConfig, TimelineEvent, TimelineEventSchema, TimelineOutcome, WorldPack } from '@airp/schema';
import { NarrativeKernel, SandboxOverrides } from '@airp/engine';
import { ArrowDown, ArrowUp, Download, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { z } from 'zod';
import { EndingSandboxPanel } from './EndingSandboxPanel';

interface DirectorTimelinePanelProps {
  world: WorldPack;
  llmConfig: LLMConfig;
  onUpdateWorld: (next: WorldPack, reason?: string) => void;
  onLaunchSandboxPlaytest: (overrides: SandboxOverrides) => void;
}

export const DirectorTimelinePanel: React.FC<DirectorTimelinePanelProps> = ({
  world,
  llmConfig,
  onUpdateWorld,
  onLaunchSandboxPlaytest,
}) => {
  const [subTab, setSubTab] = useState<'events' | 'endings'>('events');
  const [themeBrief, setThemeBrief] = useState('');
  const [planning, setPlanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const sorted = [...world.timelineEvents].sort((a, b) => a.triggerDay - b.triggerDay);

  const handlePlanArc = async () => {
    setPlanning(true);
    try {
      const maxDay = sorted.reduce((m, e) => Math.max(m, e.triggerDay), 1);
      const draft = await NarrativeKernel.planTimelineArc(llmConfig, world, themeBrief, maxDay + 2);
      onUpdateWorld(
        {
          ...world,
          timelineEvents: [...world.timelineEvents, ...draft],
        },
        'AI 导演生成三幕大事件'
      );
      setThemeBrief('');
      setNotice(`AI 导演已生成 ${draft.length} 幕递进大事件草案（伏笔 → 升级 → 高潮），可直接在下方微调。`);
    } finally {
      setPlanning(false);
    }
  };

  const handleAddEvent = () => {
    const maxDay = sorted.reduce((m, e) => Math.max(m, e.triggerDay), 1);
    const ev: TimelineEvent = {
      id: `ev_manual_${Date.now().toString(36)}`,
      title: '新手工大事件',
      source: 'authored',
      kind: 'main',
      milestone: true,
      propagation: 'public',
      triggerDay: maxDay + 1,
      startHour: 10,
      endHour: 20,
      locationMapId: world.maps[0]?.mapId || 'map_home',
      involvedNpcIds: world.characters.slice(0, 2).map((c) => c.id),
      foreshadowDays: 1,
      foreshadowRumor: '镇上开始议论即将到来的特别日子。',
      publicNotice: `第 ${maxDay + 1} 日 · 特别事件即将开启。`,
      promptBrief: '创作者自定义的阶段性事件提要。',
      scheduleOverrides: [],
      outcomes: [],
      defaultAftermath: {
        summary: '事件圆满落幕。',
        worldBookEntry: `第 ${maxDay + 1} 日发生了一件值得铭记的大事。`,
      },
      status: 'planned',
    };
    onUpdateWorld({ ...world, timelineEvents: [...world.timelineEvents, ev] }, '新增手工大事件');
  };

  const updateEvent = (id: string, patch: Partial<TimelineEvent>, reason = '编辑大事件') => {
    onUpdateWorld(
      {
        ...world,
        timelineEvents: world.timelineEvents.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      },
      reason
    );
  };

  const deleteEvent = (id: string) => {
    onUpdateWorld(
      {
        ...world,
        timelineEvents: world.timelineEvents.filter((e) => e.id !== id),
      },
      '删除大事件'
    );
  };

  const shiftDay = (id: string, delta: number) => {
    const target = world.timelineEvents.find((e) => e.id === id);
    if (!target) return;
    updateEvent(id, { triggerDay: Math.max(1, target.triggerDay + delta) }, '调整大事件日期');
  };

  const addOutcome = (ev: TimelineEvent) => {
    const oc: TimelineOutcome = {
      id: `oc_${Date.now().toString(36)}`,
      label: '新条件分支结果',
      priority: 20,
      when: { flag: '' },
      summary: '满足条件时的剧情走向摘要。',
      worldBookEntry: '写入编年史的结果条目。',
    };
    updateEvent(ev.id, { outcomes: [...(ev.outcomes || []), oc] }, '新增事件分支结果');
  };

  const handleExportTimeline = () => {
    const blob = new Blob([JSON.stringify(world.timelineEvents, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${world.id}.timeline.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const handleImportTimeline = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = z.array(TimelineEventSchema).parse(JSON.parse(await file.text()));
      onUpdateWorld({ ...world, timelineEvents: parsed }, '导入大事件年表');
      setNotice(`已导入 ${parsed.length} 条大事件年表。`);
    } catch (err) {
      setNotice(`大事件年表导入失败：${String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-1 text-xs border border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('events')}
            className={`rounded-md px-3.5 py-1.5 transition ${
              subTab === 'events' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-white'
            }`}
          >
            大事件年表 ({sorted.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('endings')}
            className={`rounded-md px-3.5 py-1.5 transition ${
              subTab === 'endings' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-white'
            }`}
          >
            结局树与反事实沙盘 ({(world.endings || []).length})
          </button>
        </div>

        {subTab === 'events' && (
          <div className="flex items-center gap-2 text-xs">
            <input ref={fileRef} type="file" accept=".json" className="hidden" onChange={handleImportTimeline} />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
            >
              <Upload className="h-3.5 w-3.5" />
              导入年表
            </button>
            <button
              type="button"
              onClick={handleExportTimeline}
              className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
            >
              <Download className="h-3.5 w-3.5" />
              导出年表
            </button>
            <button
              type="button"
              onClick={handleAddEvent}
              className="flex items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-white hover:bg-slate-700"
            >
              <Plus className="h-3.5 w-3.5" />
              新增事件
            </button>
          </div>
        )}
      </div>

      {subTab === 'endings' ? (
        <EndingSandboxPanel
          world={world}
          onUpdateWorld={onUpdateWorld}
          onLaunchSandboxPlaytest={onLaunchSandboxPlaytest}
        />
      ) : (
        <>
          {/* AI Director Arc Generator */}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <input
                type="text"
                value={themeBrief}
                onChange={(e) => setThemeBrief(e.target.value)}
                placeholder="输入想编排的大事件主题（例如：暴风雨夜钟楼停电、外来侦探登岛）..."
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-slate-100 placeholder-slate-500"
              />
              <button
                type="button"
                disabled={planning}
                onClick={handlePlanArc}
                className="flex items-center justify-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {planning ? 'AI 导演构思中...' : 'AI 导演一键规划三幕草案'}
              </button>
            </div>
            {notice && <p className="mt-2.5 text-xs text-emerald-400">{notice}</p>}
          </div>

          {/* Timeline Event List */}
          <div className="space-y-4">
            {sorted.length === 0 ? (
              <p className="rounded-lg border border-slate-800 bg-slate-900/40 p-8 text-center text-sm text-slate-400">
                尚无大事件。点击上方「新增事件」或使用「AI 导演一键规划」创建世界年表。
              </p>
            ) : (
              sorted.map((ev) => (
                <div key={ev.id} className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      <div className="flex items-center gap-1 font-mono text-xs text-amber-400 shrink-0">
                        <button
                          type="button"
                          onClick={() => shiftDay(ev.id, -1)}
                          className="rounded p-1 hover:bg-slate-800 text-slate-400 hover:text-white"
                          title="提前一天"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <span className="tabular-nums font-semibold">第 {ev.triggerDay} 日</span>
                        <button
                          type="button"
                          onClick={() => shiftDay(ev.id, 1)}
                          className="rounded p-1 hover:bg-slate-800 text-slate-400 hover:text-white"
                          title="延后一天"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <input
                        type="text"
                        value={ev.title}
                        onChange={(e) => updateEvent(ev.id, { title: e.target.value })}
                        className="flex-1 rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1 text-sm font-semibold text-white"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <select
                        value={ev.kind || 'main'}
                        onChange={(e) => updateEvent(ev.id, { kind: e.target.value as 'main' | 'side' })}
                        className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-slate-200"
                      >
                        <option value="main">主线</option>
                        <option value="side">支线</option>
                      </select>
                      <select
                        value={ev.propagation || 'public'}
                        onChange={(e) =>
                          updateEvent(ev.id, { propagation: e.target.value as 'private' | 'faction' | 'public' })
                        }
                        className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-slate-200"
                      >
                        <option value="public">公开传播</option>
                        <option value="faction">小圈子传播</option>
                        <option value="private">私密</option>
                      </select>
                      <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(ev.milestone)}
                          onChange={(e) => updateEvent(ev.id, { milestone: e.target.checked })}
                        />
                        里程碑
                      </label>
                      <select
                        value={ev.locationMapId}
                        onChange={(e) => updateEvent(ev.id, { locationMapId: e.target.value })}
                        className="rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
                      >
                        {world.maps.map((m) => (
                          <option key={m.mapId} value={m.mapId}>
                            {m.displayName}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => deleteEvent(ev.id)}
                        className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                        title="删除事件"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                    <div>
                      <label className="mb-1 block text-slate-400">预告期流言（提前 {ev.foreshadowDays} 日）</label>
                      <input
                        type="text"
                        value={ev.foreshadowRumor}
                        onChange={(e) => updateEvent(ev.id, { foreshadowRumor: e.target.value })}
                        className="w-full rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-slate-400">玩家可见公开预告</label>
                      <input
                        type="text"
                        value={ev.publicNotice}
                        onChange={(e) => updateEvent(ev.id, { publicNotice: e.target.value })}
                        className="w-full rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-slate-400">前置条件 Flag（可选）</label>
                      <input
                        type="text"
                        value={ev.triggerCondition?.flag || ''}
                        placeholder="留空则按日期必发"
                        onChange={(e) => {
                          const fv = e.target.value.trim();
                          const nextCond = { ...(ev.triggerCondition || {}) };
                          if (fv) nextCond.flag = fv;
                          else delete nextCond.flag;
                          updateEvent(ev.id, {
                            triggerCondition: Object.keys(nextCond).length > 0 ? nextCond : undefined,
                          });
                        }}
                        className="w-full rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 font-mono text-amber-200"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="mb-1 block text-slate-400">导演剧场提要 (promptBrief)</label>
                      <textarea
                        rows={2}
                        value={ev.promptBrief}
                        onChange={(e) => updateEvent(ev.id, { promptBrief: e.target.value })}
                        className="w-full rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-slate-200"
                      />
                    </div>
                  </div>

                  {/* Conditional Outcomes */}
                  <div className="border-t border-slate-800 pt-3 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-400">条件分支结果 ({(ev.outcomes || []).length})</span>
                      <button
                        type="button"
                        onClick={() => addOutcome(ev)}
                        className="flex items-center gap-1 rounded border border-slate-700 px-2 py-0.5 text-[11px] text-amber-300 hover:bg-slate-800"
                      >
                        <Plus className="h-3 w-3" />
                        新增分支
                      </button>
                    </div>
                    {(ev.outcomes || []).map((oc, idx) => (
                      <div key={oc.id} className="grid grid-cols-1 gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5 sm:grid-cols-[1fr_140px_70px_auto]">
                        <input
                          type="text"
                          value={oc.label}
                          onChange={(e) => {
                            const next = [...(ev.outcomes || [])];
                            next[idx] = { ...oc, label: e.target.value };
                            updateEvent(ev.id, { outcomes: next });
                          }}
                          className="rounded border border-slate-800 bg-slate-900 px-2 py-1 text-slate-100"
                          placeholder="分支标签"
                        />
                        <input
                          type="text"
                          value={oc.when?.flag || ''}
                          onChange={(e) => {
                            const fv = e.target.value.trim();
                            const next = [...(ev.outcomes || [])];
                            next[idx] = { ...oc, when: fv ? { flag: fv } : undefined };
                            updateEvent(ev.id, { outcomes: next });
                          }}
                          className="rounded border border-slate-800 bg-slate-900 px-2 py-1 font-mono text-[11px] text-amber-200"
                          placeholder="条件 Flag"
                        />
                        <input
                          type="number"
                          value={oc.priority}
                          onChange={(e) => {
                            const next = [...(ev.outcomes || [])];
                            next[idx] = { ...oc, priority: Number(e.target.value) || 0 };
                            updateEvent(ev.id, { outcomes: next });
                          }}
                          className="rounded border border-slate-800 bg-slate-900 px-2 py-1 font-mono text-slate-200"
                          title="优先级"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateEvent(ev.id, {
                              outcomes: (ev.outcomes || []).filter((x) => x.id !== oc.id),
                            })
                          }
                          className="text-slate-500 hover:text-rose-400 px-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        <input
                          type="text"
                          value={oc.summary}
                          onChange={(e) => {
                            const next = [...(ev.outcomes || [])];
                            next[idx] = { ...oc, summary: e.target.value };
                            updateEvent(ev.id, { outcomes: next });
                          }}
                          className="sm:col-span-4 rounded border border-slate-800 bg-slate-900 px-2 py-1 text-slate-300"
                          placeholder="结果摘要"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
};
