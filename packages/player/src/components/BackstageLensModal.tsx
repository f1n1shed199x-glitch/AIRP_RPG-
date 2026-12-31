import React, { useState } from 'react';
import { BackstageSpoilerLevel, WorldPack } from '@airp/schema';
import { RuntimeSnapshot } from '@airp/engine';
import { Eye, Lock, MessageSquareWarning, MoonStar, Sparkles, X } from 'lucide-react';

interface BackstageLensModalProps {
  world: WorldPack;
  snapshot: RuntimeSnapshot;
  allowOmniscient: boolean;
  onClose: () => void;
}

const MODE_META: Array<{ id: BackstageSpoilerLevel; label: string; desc: string }> = [
  { id: 'observed', label: '克制暗示', desc: '仅显示已亲眼/亲身触发的异常痕迹与蜕变' },
  { id: 'inferred', label: '暗流窥镜', desc: '展示偏见记忆、言行反差、三人成虎谣言与夜话' },
  { id: 'omniscient', label: '完全上帝视角', desc: '揭晓全部秘密真相、原始事实与谎言状态' },
];

const KIND_LABEL: Record<string, string> = {
  bias_memory: '偏见记忆',
  contradiction: '证词破防',
  offscreen_social: '离屏暗流',
  rumor_spread: '三人成虎',
  arc_shift: '弧光蜕变',
  night_whisper: '庄园夜话',
  crime_shadow: '黑影变故',
};

export const BackstageLensModal: React.FC<BackstageLensModalProps> = ({
  world,
  snapshot,
  allowOmniscient,
  onClose,
}) => {
  const initialMode: BackstageSpoilerLevel =
    world.defaultSpoilerMode && (allowOmniscient || world.defaultSpoilerMode !== 'omniscient')
      ? world.defaultSpoilerMode
      : 'inferred';
  const [mode, setMode] = useState<BackstageSpoilerLevel>(initialMode);

  const visibleFeed = snapshot.backstageFeed.filter((entry) => {
    if (mode === 'omniscient') return true;
    if (mode === 'inferred') return entry.spoilerLevel !== 'omniscient';
    return entry.spoilerLevel === 'observed';
  });

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/82 p-4 backdrop-blur-sm">
      <div className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-amber-500/30 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Eye className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-base font-semibold text-white">幕后窥镜 · 上帝视角</h2>
              <p className="text-xs text-slate-400">
                窥镜权限 ≠ 角色认知：看穿暗流后仍需在场景中搜集实锤证物方可当庭质证。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="关闭幕后窥镜"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Selector */}
        <div className="grid grid-cols-3 gap-2 border-b border-slate-800 bg-slate-950/50 px-6 py-3">
          {MODE_META.map((m) => {
            const locked = m.id === 'omniscient' && !allowOmniscient;
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={locked}
                onClick={() => setMode(m.id)}
                className={`rounded-lg border px-3 py-2 text-left transition ${
                  active
                    ? 'border-amber-500/60 bg-amber-500/15 text-amber-200'
                    : locked
                    ? 'border-slate-800/60 bg-slate-900/40 text-slate-600 cursor-not-allowed'
                    : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:border-slate-700'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  {locked && <Lock className="h-3 w-3" />}
                  {m.label}
                </div>
                <div className="mt-0.5 text-[10px] leading-snug opacity-80">
                  {locked ? '达成任意结局或开启上帝视角试玩后解锁' : m.desc}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Night Whispers */}
          {mode !== 'observed' && snapshot.nightWhispers.length > 0 && (
            <div className="rounded-lg border border-indigo-500/30 bg-indigo-950/25 p-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-indigo-300">
                <MoonStar className="h-3.5 w-3.5" />
                庄园夜话切片
              </div>
              <ul className="space-y-1.5 text-xs leading-relaxed text-indigo-100/90">
                {snapshot.nightWhispers.map((w, i) => (
                  <li key={i}>• {w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Backstage Event Feed */}
          <div>
            <div className="mb-2.5 flex items-center justify-between text-xs text-slate-400">
              <span className="flex items-center gap-1.5 font-medium">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                幕后暗流记录 ({visibleFeed.length})
              </span>
            </div>

            {visibleFeed.length === 0 ? (
              <p className="rounded-lg border border-slate-800 bg-slate-950/40 p-5 text-center text-xs text-slate-500">
                暂无符合当前档位的幕后记录。推进时段、与角色交谈或搜集线索后会浮现新细节。
              </p>
            ) : (
              <div className="space-y-2.5">
                {visibleFeed.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-slate-800 bg-slate-950/60 p-3.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                          {KIND_LABEL[entry.kind] || entry.kind}
                        </span>
                        <span className="font-semibold text-white">{entry.title}</span>
                      </div>
                      <span className="font-mono text-[10px] tabular-nums text-slate-500">
                        第 {entry.day} 日 {String(Math.floor(entry.hour)).padStart(2, '0')}:00
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-slate-300">{entry.detail}</p>
                    {mode === 'omniscient' && entry.omniscientDetail && (
                      <p className="mt-1.5 rounded border border-amber-500/20 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                        上帝注解：{entry.omniscientDetail}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Omniscient Secrets & Arc Status */}
          {mode === 'omniscient' && (
            <div className="space-y-4 border-t border-slate-800 pt-4">
              {world.storyDossier && world.storyDossier.length > 0 && (
                <div className="space-y-2.5 rounded-lg border border-amber-500/30 bg-amber-950/20 p-4">
                  <div className="text-xs font-semibold text-amber-300">命运之书 · 完整故事与案情复盘</div>
                  {world.storyDossier.map((sec, i) => (
                    <div key={i} className="space-y-1">
                      <div className="text-xs font-semibold text-white">{sec.title}</div>
                      <p className="whitespace-pre-line text-[11px] leading-relaxed text-slate-200">{sec.body}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
                <MessageSquareWarning className="h-3.5 w-3.5" />
                全员秘密与当前状态
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
                {world.characters.map((c) => {
                  const vital = snapshot.npcVitalStates[c.id] || 'alive';
                  const arc = snapshot.npcArcStates[c.id];
                  const stageName = c.arcStages?.find((s) => s.id === arc?.stageId)?.label;
                  return (
                    <div key={c.id} className="rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-white">{c.name}</span>
                        <span className="text-[10px] text-slate-400">
                          {vital === 'alive' ? '存活' : vital === 'dead' ? '已遇害' : vital}
                          {stageName ? ` · ${stageName}` : ''}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{c.hiddenSecret}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
