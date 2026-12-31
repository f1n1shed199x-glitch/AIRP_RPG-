import React, { useMemo, useState } from 'react';
import { WorldPack } from '@airp/schema';
import { ProceduralAtlas, RuntimeSnapshot } from '@airp/engine';
import { Backpack, BookMarked, FileSearch, Users, X } from 'lucide-react';

interface BagAndCodexModalProps {
  world: WorldPack;
  atlas: ProceduralAtlas;
  snapshot: RuntimeSnapshot;
  initialTab: 'bag' | 'evidence' | 'codex' | 'lore';
  onSelectHotbarItem: (itemId: string) => void;
  onClose: () => void;
}

export const BagAndCodexModal: React.FC<BagAndCodexModalProps> = ({
  world,
  atlas,
  snapshot,
  initialTab,
  onSelectHotbarItem,
  onClose,
}) => {
  const [tab, setTab] = useState<'bag' | 'evidence' | 'codex' | 'lore'>(initialTab);
  const [selectedNpcId, setSelectedNpcId] = useState(world.characters[0]?.id || '');

  const ownedItems = useMemo(
    () => world.items.filter((i) => (snapshot.inventory[i.id] ?? 0) > 0),
    [world.items, snapshot.inventory]
  );

  const selectedNpc = world.characters.find((c) => c.id === selectedNpcId) || world.characters[0];

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-3.5">
          <div className="flex items-center gap-1 rounded-lg bg-slate-800 p-1 text-xs">
            <button
              type="button"
              onClick={() => setTab('bag')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                tab === 'bag' ? 'bg-slate-950 text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Backpack className="h-3.5 w-3.5" />
              随身行囊
            </button>
            {(world.evidences?.length || 0) > 0 && (
              <button
                type="button"
                onClick={() => setTab('evidence')}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                  tab === 'evidence' ? 'bg-slate-950 text-amber-300 font-medium' : 'text-slate-400 hover:text-white'
                }`}
              >
                <FileSearch className="h-3.5 w-3.5" />
                证物袋 ({snapshot.playerEvidence.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab('codex')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                tab === 'codex' ? 'bg-slate-950 text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              人物档案
            </button>
            <button
              type="button"
              onClick={() => setTab('lore')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                tab === 'lore' ? 'bg-slate-950 text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
            >
              <BookMarked className="h-3.5 w-3.5" />
              世界书与旗标
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'bag' && (
            <div className="space-y-3">
              {ownedItems.length === 0 ? (
                <p className="text-sm text-slate-400">行囊空空如也。</p>
              ) : (
                ownedItems.map((item) => {
                  const qty = snapshot.inventory[item.id] ?? 0;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-4 rounded-lg border border-slate-800 bg-slate-950/50 px-4 py-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="text-xl shrink-0">{item.icon}</span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 text-sm font-medium text-white">
                            <span>{item.name}</span>
                            <span className="tabular-nums text-xs text-slate-400">×{qty}</span>
                            {item.giftable && <span className="text-xs text-amber-400">· 可赠礼</span>}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-400">{item.description}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectHotbarItem(item.id);
                          onClose();
                        }}
                        className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        装备至快捷栏
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'evidence' && (
            <div className="space-y-3">
              {snapshot.playerEvidence.length === 0 ? (
                <p className="text-sm text-slate-400">尚未搜集到任何证物或证词，请探索场景中的可疑热点。</p>
              ) : (
                (world.evidences || [])
                  .filter((e) => snapshot.playerEvidence.includes(e.id))
                  .map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-lg border border-amber-500/30 bg-slate-950/60 px-4 py-3"
                    >
                      <div className="flex items-center gap-2 text-sm font-medium text-amber-200">
                        <span>{ev.icon}</span>
                        <span>{ev.name}</span>
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {ev.kind === 'testimony' ? '证词' : '物证'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-300">{ev.description}</p>
                      <p className="mt-1 text-[11px] text-slate-400">{ev.detail}</p>
                    </div>
                  ))
              )}
            </div>
          )}

          {tab === 'codex' && (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-[180px_1fr]">
              <div className="space-y-1.5">
                {world.characters.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedNpcId(c.id)}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition ${
                      selectedNpc?.id === c.id
                        ? 'bg-slate-800 text-white font-medium'
                        : 'text-slate-400 hover:bg-slate-800/50 hover:text-slate-200'
                    }`}
                  >
                    <img
                      src={atlas.getPortraitDataUrl(c)}
                      alt={c.name}
                      className="pixel-canvas h-8 w-8 rounded border border-slate-700 bg-slate-950"
                    />
                    <div className="min-w-0">
                      <div className="truncate">{c.name}</div>
                      <div className="text-[11px] tabular-nums text-slate-400">
                        好感 {snapshot.npcAffinity[c.id] ?? c.initialAffinity}
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              {selectedNpc && (
                <div className="space-y-4">
                  <div className="flex items-start gap-4">
                    <img
                      src={atlas.getPortraitDataUrl(selectedNpc)}
                      alt={selectedNpc.name}
                      className="pixel-canvas h-16 w-16 rounded-lg border border-slate-700 bg-slate-950 shrink-0"
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-semibold text-white">{selectedNpc.name}</h3>
                        {(snapshot.npcVitalStates[selectedNpc.id] || 'alive') !== 'alive' && (
                          <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] text-rose-300">
                            已遇害
                          </span>
                        )}
                        {snapshot.npcArcStates[selectedNpc.id] && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                            {selectedNpc.arcStages?.find((s) => s.id === snapshot.npcArcStates[selectedNpc.id].stageId)?.label}
                            {snapshot.npcArcStates[selectedNpc.id].liminal ? '（动摇中）' : ''}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-amber-400">{selectedNpc.title}</p>
                      <p className="mt-1.5 text-xs leading-relaxed text-slate-300">{selectedNpc.bio}</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                      <div className="text-slate-400">好感度</div>
                      <div className="mt-1 text-lg font-semibold tabular-nums text-white">
                        {snapshot.npcAffinity[selectedNpc.id] ?? selectedNpc.initialAffinity}
                      </div>
                    </div>
                    {selectedNpc.psychAxes.map((ax) => {
                      const val = snapshot.npcPsych[selectedNpc.id]?.[ax.id] ?? ax.initial;
                      return (
                        <div key={ax.id} className="rounded-lg border border-slate-800 bg-slate-950/50 p-3">
                          <div className="flex justify-between text-slate-400">
                            <span>{ax.name}</span>
                            <span className="tabular-nums text-slate-200">{val}/100</span>
                          </div>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div className="h-full bg-amber-400" style={{ width: `${val}%` }} />
                          </div>
                          <div className="mt-1 flex justify-between text-[10px] text-slate-500">
                            <span>{ax.lowLabel}</span>
                            <span>{ax.highLabel}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div>
                    <h4 className="mb-1.5 text-xs font-medium text-slate-400">亲历记忆</h4>
                    {(snapshot.npcMemories[selectedNpc.id] || []).length === 0 ? (
                      <p className="text-xs text-slate-500">暂无共同经历记录，尝试与她/他开启对话或赠礼。</p>
                    ) : (
                      <ul className="space-y-1 text-xs text-slate-300">
                        {(snapshot.npcMemories[selectedNpc.id] || []).map((m, i) => (
                          <li key={i}>• {m}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {(snapshot.npcRumors[selectedNpc.id] || []).length > 0 && (
                    <div>
                      <h4 className="mb-1.5 text-xs font-medium text-amber-400">听闻流言</h4>
                      <ul className="space-y-1 text-xs text-slate-300">
                        {(snapshot.npcRumors[selectedNpc.id] || []).map((r, i) => (
                          <li key={i}>• {r}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'lore' && (
            <div className="space-y-5 text-sm">
              <div>
                <h3 className="mb-2 text-xs font-medium text-slate-400">全局世界书</h3>
                <ul className="space-y-2 text-slate-200">
                  {[...world.globalWorldBook, ...snapshot.globalWorldBookAdditions].map((entry, idx) => (
                    <li key={idx} className="leading-relaxed">• {entry}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="mb-2 text-xs font-medium text-slate-400">当前剧情旗标（Story Flags）</h3>
                <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs">
                  {Object.entries(snapshot.storyFlags).map(([k, v]) => (
                    <span key={k} className={v ? 'text-emerald-400' : 'text-slate-500'}>
                      {k}：{v ? '已达成' : '未触发'}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
