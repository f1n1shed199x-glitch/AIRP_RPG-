import React, { useState } from 'react';
import { WorldPack } from '@airp/schema';
import { RuntimeSnapshot } from '@airp/engine';
import { BookOpen, Eye, History, Lock, X } from 'lucide-react';

interface ChronicleModalProps {
  world: WorldPack;
  snapshot: RuntimeSnapshot;
  lockedToPlayerView: boolean;
  onRollbackMilestone?: (snapshotId: string) => void;
  onClose: () => void;
}

const STATUS_LABEL: Record<string, string> = {
  planned: '未触发',
  foreshadowing: '预告流言中',
  active: '正在爆发',
  resolved: '已亲历完结',
  altered: '世界自主演化',
};

export const ChronicleModal: React.FC<ChronicleModalProps> = ({
  world,
  snapshot,
  lockedToPlayerView,
  onRollbackMilestone,
  onClose,
}) => {
  const [viewMode, setViewMode] = useState<'player' | 'god'>('player');
  const effectiveMode = lockedToPlayerView ? 'player' : viewMode;

  const visibleEvents = world.timelineEvents.filter((ev) => {
    const st = snapshot.eventStatuses[ev.id] || 'planned';
    if (effectiveMode === 'god') return true;
    return st !== 'planned';
  });

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-base font-semibold text-white">《{world.name}》大事件年表与编年史</h2>
              <p className="text-xs text-slate-400">
                当前第 {snapshot.day} 日 · {snapshot.cycleName} 第 {snapshot.dayInCycle} 日
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!lockedToPlayerView ? (
              <div className="flex items-center rounded-lg bg-slate-800 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode('player')}
                  className={`rounded-md px-2.5 py-1 transition ${
                    viewMode === 'player' ? 'bg-slate-950 text-white font-medium' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  玩家沉浸视角
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('god')}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1 transition ${
                    viewMode === 'god' ? 'bg-slate-950 text-amber-300 font-medium' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  <Eye className="h-3 w-3" />
                  编剧上帝视角
                </button>
              </div>
            ) : (
              <span className="flex items-center gap-1 text-xs text-slate-400">
                <Lock className="h-3 w-3" />
                沉浸视角已锁定
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="关闭年表"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Milestone Timeline Snapshots */}
          {snapshot.milestones.length > 0 && (
            <div>
              <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-medium text-sky-300">
                <History className="h-3.5 w-3.5" />
                关键节点快照（一键回溯改命）
              </h3>
              <div className="flex flex-wrap gap-2">
                {snapshot.milestones.map((ms) => (
                  <button
                    key={ms.snapshotId}
                    type="button"
                    onClick={() => onRollbackMilestone?.(ms.snapshotId)}
                    className="rounded-lg border border-sky-500/30 bg-sky-950/30 px-3 py-1.5 text-xs text-sky-100 transition hover:border-sky-400 hover:bg-sky-900/40"
                  >
                    {ms.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Active & Upcoming Events */}
          <div>
            <h3 className="mb-3 text-xs font-medium text-slate-400">
              {effectiveMode === 'god' ? '全时间轴大事件（含未触发剧透）' : '公开预告与当前活跃事件'}
            </h3>
            {visibleEvents.length === 0 ? (
              <p className="rounded-lg border border-slate-800 bg-slate-950/40 p-4 text-sm text-slate-400">
                目前风平浪静，暂未听到公开预告的大事件。推进日期或与乡邻/师生多交流以捕捉风声。
              </p>
            ) : (
              <div className="space-y-3">
                {visibleEvents.map((ev) => {
                  const st = snapshot.eventStatuses[ev.id] || 'planned';
                  const mapName = world.maps.find((m) => m.mapId === ev.locationMapId)?.displayName || ev.locationMapId;
                  const summary = snapshot.eventSummaries[ev.id];
                  return (
                    <div key={ev.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-4">
                      <div className="flex items-center justify-between gap-3">
                        <h4 className="text-sm font-semibold text-white">{ev.title}</h4>
                        <span className="text-xs tabular-nums text-amber-400">
                          第 {ev.triggerDay} 日 · {STATUS_LABEL[st] || st}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs text-slate-400">
                        地点：{mapName} · 涉及角色：{ev.involvedNpcIds.map((id) => world.characters.find((c) => c.id === id)?.name || id).join('、') || '全员'}
                      </p>
                      <p className="mt-2 text-sm leading-relaxed text-slate-200">
                        {st === 'resolved' || st === 'altered'
                          ? summary || ev.defaultAftermath.summary
                          : st === 'active'
                          ? `${ev.publicNotice}（前往「${mapName}」与在场角色对话即可进入专属 Mode B 演绎！）`
                          : effectiveMode === 'god'
                          ? ev.promptBrief
                          : ev.publicNotice}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Historical Chronicle */}
          <div>
            <h3 className="mb-3 text-xs font-medium text-slate-400">历史编年史与永久世界书</h3>
            {snapshot.chronicle.length === 0 && snapshot.globalWorldBookAdditions.length === 0 ? (
              <p className="text-xs text-slate-500">尚未记入历史事件。亲历或跨日经历大事件后，结果将永久载入编年史。</p>
            ) : (
              <div className="space-y-2.5">
                {snapshot.chronicle.map((c) => (
                  <div key={c.id} className="border-b border-slate-800/80 pb-2.5 text-sm">
                    <div className="text-xs text-slate-400 tabular-nums">
                      第 {c.day} 日 · {c.cycleName} · {c.outcome === 'resolved' ? '亲历结局' : '世界自主演化'}
                    </div>
                    <div className="mt-0.5 font-medium text-slate-100">{c.title}</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{c.summary}</p>
                  </div>
                ))}
                {snapshot.globalWorldBookAdditions.map((entry, idx) => (
                  <div key={idx} className="text-xs text-slate-300">
                    • {entry}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
