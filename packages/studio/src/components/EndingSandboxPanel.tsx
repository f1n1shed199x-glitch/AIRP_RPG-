import React, { useEffect, useMemo, useState } from 'react';
import { Condition, EndingDef, VitalState, WorldPack } from '@airp/schema';
import { evaluateCondition, SandboxOverrides } from '@airp/engine';
import { CheckCircle2, FlaskConical, Play, Plus, Trash2 } from 'lucide-react';

interface EndingSandboxPanelProps {
  world: WorldPack;
  onUpdateWorld: (next: WorldPack, reason?: string) => void;
  onLaunchSandboxPlaytest: (overrides: SandboxOverrides) => void;
}

function collectConditionRefs(cond: Condition | undefined, flags: Set<string>, evidences: Set<string>, vitals: Set<string>, arcs: Set<string>) {
  if (!cond) return;
  if (cond.flag) flags.add(cond.flag);
  if (cond.notFlag) flags.add(cond.notFlag);
  if (cond.hasEvidence) evidences.add(cond.hasEvidence);
  if (cond.vitalStateIs) vitals.add(cond.vitalStateIs.npcId);
  if (cond.arcStageIs) arcs.add(cond.arcStageIs.npcId);
  if (cond.all) cond.all.forEach((c) => collectConditionRefs(c, flags, evidences, vitals, arcs));
  if (cond.any) cond.any.forEach((c) => collectConditionRefs(c, flags, evidences, vitals, arcs));
}

function condConflictsWithState(cond: Condition, flags: Record<string, boolean>): boolean {
  if (cond.flag && flags[cond.flag] === false) return true;
  if (cond.notFlag && flags[cond.notFlag] === true) return true;
  if (cond.all) return cond.all.some((c) => condConflictsWithState(c, flags));
  return false;
}

function applyConditionToState(
  cond: Condition | undefined,
  nextFlags: Record<string, boolean>,
  nextEvidences: Set<string>,
  nextVitals: Record<string, VitalState>,
  nextArcs: Record<string, string>,
  dayRef: { value: number }
) {
  if (!cond) return;
  if (cond.flag) nextFlags[cond.flag] = true;
  if (cond.notFlag) nextFlags[cond.notFlag] = false;
  if (cond.hasEvidence) nextEvidences.add(cond.hasEvidence);
  if (cond.vitalStateIs) nextVitals[cond.vitalStateIs.npcId] = cond.vitalStateIs.state;
  if (cond.arcStageIs) nextArcs[cond.arcStageIs.npcId] = cond.arcStageIs.stageId;
  if (cond.dayGte) dayRef.value = Math.max(dayRef.value, cond.dayGte);
  if (cond.all) cond.all.forEach((c) => applyConditionToState(c, nextFlags, nextEvidences, nextVitals, nextArcs, dayRef));
  if (cond.any && cond.any.length > 0) {
    const preferred = cond.any.find((b) => !condConflictsWithState(b, nextFlags)) || cond.any[0];
    applyConditionToState(preferred, nextFlags, nextEvidences, nextVitals, nextArcs, dayRef);
  }
}

function maxDayInCondition(cond: Condition | undefined): number {
  if (!cond) return 0;
  let m = cond.dayGte || 0;
  if (cond.all) for (const c of cond.all) m = Math.max(m, maxDayInCondition(c));
  if (cond.any) for (const c of cond.any) m = Math.max(m, maxDayInCondition(c));
  return m;
}

function buildInitialInventory(world: WorldPack): Record<string, number> {
  const inv: Record<string, number> = {};
  for (const it of world.items) {
    if (it.initialQty > 0) inv[it.id] = it.initialQty;
  }
  return inv;
}

function buildInitialArcs(world: WorldPack): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of world.characters) {
    if (c.arcStages && c.arcStages.length > 0) {
      out[c.id] = c.arcStages[0].id;
    }
  }
  return out;
}

export const EndingSandboxPanel: React.FC<EndingSandboxPanelProps> = ({
  world,
  onUpdateWorld,
  onLaunchSandboxPlaytest,
}) => {
  const [simDay, setSimDay] = useState(1);
  const [simFlags, setSimFlags] = useState<Record<string, boolean>>(() => ({ ...(world.storyFlags || {}) }));
  const [simEvidences, setSimEvidences] = useState<string[]>([]);
  const [simVitals, setSimVitals] = useState<Record<string, VitalState>>({});
  const [simArcs, setSimArcs] = useState<Record<string, string>>(() => buildInitialArcs(world));
  const [backtrackNotice, setBacktrackNotice] = useState<string | null>(null);

  useEffect(() => {
    setSimDay(1);
    setSimFlags({ ...(world.storyFlags || {}) });
    setSimEvidences([]);
    setSimVitals({});
    setSimArcs(buildInitialArcs(world));
    setBacktrackNotice(null);
  }, [world.id]);

  const endings = useMemo(
    () => [...(world.endings || [])].sort((a, b) => b.priority - a.priority),
    [world.endings]
  );

  const refs = useMemo(() => {
    const flags = new Set<string>(Object.keys(world.storyFlags || {}));
    const evidences = new Set<string>((world.evidences || []).map((e) => e.id));
    const vitals = new Set<string>();
    const arcs = new Set<string>();
    for (const e of world.endings || []) collectConditionRefs(e.when, flags, evidences, vitals, arcs);
    for (const ev of world.timelineEvents) {
      collectConditionRefs(ev.triggerCondition, flags, evidences, vitals, arcs);
      for (const oc of ev.outcomes || []) collectConditionRefs(oc.when, flags, evidences, vitals, arcs);
    }
    for (const c of world.characters) {
      if (c.arcStages && c.arcStages.length > 0) arcs.add(c.id);
    }
    return {
      flags: Array.from(flags),
      evidences: Array.from(evidences),
      vitalNpcIds: Array.from(vitals),
      arcNpcIds: Array.from(arcs),
    };
  }, [world]);

  const evalCtx = useMemo(
    () => ({
      day: simDay,
      hour: world.calendar.dayStartHour,
      weatherTag: world.calendar.weatherWeights[0]?.tag || 'clear',
      mapId: world.homeSpawn.mapId,
      resources: Object.fromEntries(world.resources.map((r) => [r.id, r.initial])),
      inventory: buildInitialInventory(world),
      storyFlags: simFlags,
      playerEvidence: simEvidences,
      npcAffinity: Object.fromEntries(world.characters.map((c) => [c.id, c.initialAffinity])),
      npcVitalStates: Object.fromEntries(
        world.characters.map((c) => [c.id, simVitals[c.id] || c.initialVitalState || 'alive'])
      ),
      npcArcStates: simArcs,
    }),
    [simDay, simFlags, simEvidences, simVitals, simArcs, world]
  );

  // Strict parity with GameRuntimeEngine.evaluateEndings(): endings without `when` do NOT auto-match
  const matchedEnding = useMemo(
    () => endings.find((e) => Boolean(e.when) && evaluateCondition(e.when, evalCtx)) || null,
    [endings, evalCtx]
  );

  const updateEndings = (nextEndings: EndingDef[], reason: string) => {
    onUpdateWorld({ ...world, endings: nextEndings }, reason);
  };

  const handleAddEnding = () => {
    const id = `ending_${Date.now().toString(36)}`;
    const next: EndingDef = {
      id,
      title: '新分支结局',
      subtitle: '自定义条件结局',
      priority: 40,
      when: { flag: `${id}_flag` },
      epilogue: '在这段故事的尾声，你做出的选择塑就了全新的命运。',
      unlockOmniscient: true,
    };
    updateEndings([...(world.endings || []), next], '新增结局');
  };

  const handleFillEnding = (ending: EndingDef) => {
    const nf = { ...simFlags };
    const ne = new Set(simEvidences);
    const nv = { ...simVitals };
    const na = { ...simArcs };
    const dayRef = { value: simDay };
    applyConditionToState(ending.when, nf, ne, nv, na, dayRef);
    const nextEvList = Array.from(ne);
    setSimDay(dayRef.value);
    setSimFlags(nf);
    setSimEvidences(nextEvList);
    setSimVitals(nv);
    setSimArcs(na);

    // Verify whether target ending actually wins under priority order
    const testCtx = {
      ...evalCtx,
      day: dayRef.value,
      storyFlags: nf,
      playerEvidence: nextEvList,
      npcVitalStates: Object.fromEntries(
        world.characters.map((c) => [c.id, nv[c.id] || c.initialVitalState || 'alive'])
      ),
      npcArcStates: na,
    };
    const winner = endings.find((e) => Boolean(e.when) && evaluateCondition(e.when, testCtx)) || null;
    if (!ending.when) {
      setBacktrackNotice(`结局「${ending.title}」未配置触发条件 (when)，运行时不会自动触发。`);
    } else if (winner && winner.id !== ending.id) {
      const reasonText = winner.priority > ending.priority ? '更高优先级' : '同优先级排在前面的';
      setBacktrackNotice(`注意：${reasonText}结局「${winner.title}」同时满足条件并覆盖了「${ending.title}」，请在右侧取消冲突 Flag。`);
    } else if (!winner) {
      setBacktrackNotice(`注意：填充后仍未命中「${ending.title}」，请检查复合条件中的数值/好感限制。`);
    } else {
      setBacktrackNotice(`已精确填充条件：当前沙盘最高优先级命中「${ending.title}」。`);
    }
  };

  const handleLaunch = () => {
    onLaunchSandboxPlaytest({
      label: matchedEnding ? `目标验证：${matchedEnding.title}` : `沙盘第 ${simDay} 日`,
      day: simDay,
      flags: { ...simFlags },
      evidenceIds: [...simEvidences],
      vitalStates: { ...simVitals },
      arcStageIds: { ...simArcs },
    });
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.15fr_0.85fr] text-xs">
      {/* Left: Endings Tree */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">结局树配置 ({endings.length})</h3>
            <p className="text-[11px] text-slate-400">按优先级降序判定，命中最高优先级条件者胜出。</p>
          </div>
          <button
            type="button"
            onClick={handleAddEnding}
            className="flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 font-medium text-white hover:bg-slate-700"
          >
            <Plus className="h-3.5 w-3.5" />
            新增结局
          </button>
        </div>

        {endings.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6 text-center text-slate-400">
            暂未配置结局。点击「新增结局」或让 AI 共创助手生成。
          </div>
        ) : (
          endings.map((ed) => {
            const isMatched = Boolean(ed.when) && evaluateCondition(ed.when, evalCtx);
            const isWinner = matchedEnding?.id === ed.id;
            return (
              <div
                key={ed.id}
                className={`rounded-xl border p-4 space-y-2.5 ${
                  isWinner
                    ? 'border-emerald-500/60 bg-emerald-950/20'
                    : isMatched
                      ? 'border-amber-500/40 bg-slate-900/60'
                      : 'border-slate-800 bg-slate-900/40'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <input
                      type="text"
                      value={ed.title}
                      onChange={(e) =>
                        updateEndings(
                          (world.endings || []).map((x) => (x.id === ed.id ? { ...x, title: e.target.value } : x)),
                          `编辑结局「${ed.title}」`
                        )
                      }
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-sm font-semibold text-white min-w-0 flex-1"
                    />
                    <span className="font-mono text-[10px] text-slate-400 shrink-0">P</span>
                    <input
                      type="number"
                      value={ed.priority}
                      onChange={(e) =>
                        updateEndings(
                          (world.endings || []).map((x) =>
                            x.id === ed.id ? { ...x, priority: Number(e.target.value) || 0 } : x
                          ),
                          `调整结局优先级`
                        )
                      }
                      className="w-14 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-slate-200"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isWinner && (
                      <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        当前命中
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleFillEnding(ed)}
                      className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-200 hover:bg-amber-500/20"
                    >
                      一键填充此结局条件
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateEndings(
                          (world.endings || []).filter((x) => x.id !== ed.id),
                          `删除结局「${ed.title}」`
                        )
                      }
                      className="rounded p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="text"
                    value={ed.subtitle}
                    placeholder="副标题"
                    onChange={(e) =>
                      updateEndings(
                        (world.endings || []).map((x) => (x.id === ed.id ? { ...x, subtitle: e.target.value } : x)),
                        '修改结局副标题'
                      )
                    }
                    className="rounded border border-slate-800 bg-slate-950 px-2 py-1 text-slate-300"
                  />
                  <input
                    type="text"
                    value={ed.when?.flag || ''}
                    placeholder="主触发 Flag（可选，留空为保底结局）"
                    onChange={(e) => {
                      const flagVal = e.target.value.trim();
                      updateEndings(
                        (world.endings || []).map((x) => {
                          if (x.id !== ed.id) return x;
                          const nextWhen = { ...(x.when || {}) };
                          if (flagVal) nextWhen.flag = flagVal;
                          else delete nextWhen.flag;
                          return { ...x, when: Object.keys(nextWhen).length ? nextWhen : undefined };
                        }),
                        '修改结局触发 Flag'
                      );
                    }}
                    className="rounded border border-slate-800 bg-slate-950 px-2 py-1 font-mono text-[11px] text-amber-200"
                  />
                </div>

                <textarea
                  rows={2}
                  value={ed.epilogue}
                  onChange={(e) =>
                    updateEndings(
                      (world.endings || []).map((x) => (x.id === ed.id ? { ...x, epilogue: e.target.value } : x)),
                      '修改结局尾声'
                    )
                  }
                  className="w-full rounded border border-slate-800 bg-slate-950 px-2 py-1.5 text-slate-200"
                />

                {ed.when && (
                  <div className="font-mono text-[10px] text-slate-500 truncate">
                    完整条件：{JSON.stringify(ed.when)}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Right: Counterfactual Sandbox */}
      <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4 h-fit">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-amber-300">
            <FlaskConical className="h-4 w-4" />
            反事实沙盘推演
          </h3>
          <div className="flex items-center gap-2">
            <span className="text-slate-400">模拟天数</span>
            <select
              value={simDay}
              onChange={(e) => setSimDay(Number(e.target.value))}
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
            >
              {Array.from(
                { length: Math.max(5, simDay, ...endings.map((e) => maxDayInCondition(e.when))) },
                (_, i) => i + 1
              ).map((d) => (
                <option key={d} value={d}>第 {d} 日</option>
              ))}
            </select>
          </div>
        </div>

        {/* Live Outcome Banner */}
        {backtrackNotice && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-3 py-2 text-[11px] text-amber-200">
            {backtrackNotice}
          </div>
        )}
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/30 p-3 space-y-1">
          <div className="text-[10px] text-emerald-300">当前假设状态触发结局</div>
          {matchedEnding ? (
            <>
              <div className="text-sm font-bold text-white">{matchedEnding.title}</div>
              <div className="text-[11px] text-emerald-100/80 leading-relaxed">{matchedEnding.epilogue}</div>
            </>
          ) : (
            <div className="text-slate-400">当前条件下未命中任何结局。</div>
          )}
        </div>

        {/* Story Flags */}
        {refs.flags.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">剧情 Flags</div>
            <div className="flex flex-wrap gap-1.5">
              {refs.flags.map((f) => {
                const on = Boolean(simFlags[f]);
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setSimFlags((prev) => ({ ...prev, [f]: !prev[f] }))}
                    className={`rounded border px-2 py-1 font-mono text-[10px] transition ${
                      on
                        ? 'border-amber-500/70 bg-amber-500/20 text-amber-200'
                        : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {on ? '✓ ' : ''}{f}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Evidences */}
        {refs.evidences.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">玩家持有证物</div>
            <div className="flex flex-wrap gap-1.5">
              {refs.evidences.map((id) => {
                const ev = world.evidences?.find((x) => x.id === id);
                const on = simEvidences.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() =>
                      setSimEvidences((prev) =>
                        prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                      )
                    }
                    className={`rounded border px-2 py-1 text-[11px] transition ${
                      on
                        ? 'border-sky-500/70 bg-sky-500/20 text-sky-200'
                        : 'border-slate-700 bg-slate-950 text-slate-400'
                    }`}
                  >
                    {ev?.icon || '🔍'} {ev?.name || id}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Vital States */}
        {refs.vitalNpcIds.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">关键角色状态</div>
            <div className="space-y-1.5">
              {refs.vitalNpcIds.map((npcId) => {
                const ch = world.characters.find((c) => c.id === npcId);
                return (
                  <div key={npcId} className="flex items-center justify-between gap-2">
                    <span className="text-slate-300">{ch?.name || npcId}</span>
                    <select
                      value={simVitals[npcId] || ch?.initialVitalState || 'alive'}
                      onChange={(e) =>
                        setSimVitals((prev) => ({ ...prev, [npcId]: e.target.value as VitalState }))
                      }
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
                    >
                      <option value="alive">存活 (alive)</option>
                      <option value="incapacitated">重伤/失能</option>
                      <option value="missing">失踪</option>
                      <option value="dead">死亡 (dead)</option>
                    </select>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Arc Stages */}
        {refs.arcNpcIds.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">角色弧光阶段</div>
            <div className="space-y-1.5">
              {refs.arcNpcIds.map((npcId) => {
                const ch = world.characters.find((c) => c.id === npcId);
                if (!ch?.arcStages?.length) return null;
                return (
                  <div key={npcId} className="flex items-center justify-between gap-2">
                    <span className="text-slate-300">{ch.name}</span>
                    <select
                      value={simArcs[npcId] || ch.arcStages[0].id}
                      onChange={(e) =>
                        setSimArcs((prev) => ({ ...prev, [npcId]: e.target.value }))
                      }
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-slate-200"
                    >
                      {ch.arcStages.map((st) => (
                        <option key={st.id} value={st.id}>{st.label}</option>
                      ))}
                    </select>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Affected Timeline Event Outcomes */}
        {world.timelineEvents.some((ev) => ev.outcomes && ev.outcomes.length > 0) && (
          <div className="border-t border-slate-800 pt-3 space-y-1.5">
            <div className="text-[11px] font-medium text-slate-400">受影响的大事件分支结果</div>
            {world.timelineEvents
              .filter((ev) => ev.outcomes && ev.outcomes.length > 0)
              .map((ev) => {
                const sortedOutcomes = [...(ev.outcomes || [])].sort((a, b) => b.priority - a.priority);
                const hit = sortedOutcomes.find((o) => !o.when || evaluateCondition(o.when, evalCtx));
                return (
                  <div key={ev.id} className="rounded border border-slate-800 bg-slate-950/60 px-2.5 py-1.5">
                    <div className="font-medium text-slate-200">第 {ev.triggerDay} 日 · {ev.title}</div>
                    <div className="text-[11px] text-amber-300/90">
                      → {hit ? hit.label : '默认余波'}
                    </div>
                  </div>
                );
              })}
          </div>
        )}

        <button
          type="button"
          onClick={handleLaunch}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-amber-500 py-2.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
        >
          <Play className="h-3.5 w-3.5" />
          带此假设状态进入实时试玩
        </button>
      </div>
    </div>
  );
};
