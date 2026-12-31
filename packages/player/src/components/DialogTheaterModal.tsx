import React, { useMemo, useRef, useState } from 'react';
import {
  CharacterCard,
  DeltaSettlement,
  EvidenceDef,
  ItemDef,
  LLMConfig,
  TimelineEvent,
  WorldPack,
} from '@airp/schema';
import { NarrativeKernel, ProceduralAtlas, RuntimeSnapshot, TheaterMessage } from '@airp/engine';
import { FileSearch, Gift, LogOut, Send, Sparkles, X } from 'lucide-react';

interface DialogTheaterModalProps {
  world: WorldPack;
  atlas: ProceduralAtlas;
  snapshot: RuntimeSnapshot;
  participants: CharacterCard[];
  activeEvent?: TimelineEvent;
  llmConfig: LLMConfig;
  giftableItems: Array<{ item: ItemDef; qty: number }>;
  onGiftItem: (npcId: string, itemId: string) => { ok: boolean; reaction: string; delta: number };
  onLieBroken?: (npcId: string, lieId: string, setFlagOnBreak?: string) => void;
  onComplete: (delta: DeltaSettlement | null, resolvedEventId?: string) => void;
}

export const DialogTheaterModal: React.FC<DialogTheaterModalProps> = ({
  world,
  atlas,
  snapshot,
  participants,
  activeEvent,
  llmConfig,
  giftableItems,
  onGiftItem,
  onLieBroken,
  onComplete,
}) => {
  const lead = participants[0];
  const [messages, setMessages] = useState<TheaterMessage[]>(() => {
    const initial: TheaterMessage[] = [];
    if (activeEvent) {
      initial.push({
        id: 'm_ev_intro',
        speakerId: 'narrator',
        speakerName: '旁白导演',
        text: `【大事件 · ${activeEvent.title}】${activeEvent.promptBrief}`,
        timestamp: snapshot.timeText,
      });
    }
    initial.push({
      id: 'm_greet',
      speakerId: lead.id,
      speakerName: lead.name,
      text: lead.greetings[0] || '你好，今天过得怎么样？',
      timestamp: snapshot.timeText,
    });
    return initial;
  });

  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [settling, setSettling] = useState(false);
  const [settlement, setSettlement] = useState<DeltaSettlement | null>(null);
  const [showGiftMenu, setShowGiftMenu] = useState(false);
  const [showEvidenceMenu, setShowEvidenceMenu] = useState(false);
  const [giftTargetId, setGiftTargetId] = useState(lead.id);
  const scrollRef = useRef<HTMLDivElement>(null);

  const ownedEvidences: EvidenceDef[] = useMemo(() => {
    return (world.evidences || []).filter((e) => snapshot.playerEvidence.includes(e.id));
  }, [world.evidences, snapshot.playerEvidence]);

  const portraits = useMemo(() => {
    const map: Record<string, string> = {};
    for (const p of participants) {
      map[p.id] = atlas.getPortraitDataUrl(p);
    }
    return map;
  }, [atlas, participants]);

  const scrollBottom = () => {
    requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    });
  };

  const handleSend = async (customText?: string) => {
    const text = (customText ?? input).trim();
    if (!text || busy || settling) return;
    setInput('');
    const playerMsg: TheaterMessage = {
      id: `m_p_${Date.now()}`,
      speakerId: 'player',
      speakerName: '你',
      text,
      timestamp: snapshot.timeText,
    };
    const nextHistory = [...messages, playerMsg];
    setMessages(nextHistory);
    setBusy(true);
    scrollBottom();

    try {
      const turn = await NarrativeKernel.generateTheaterTurn(llmConfig, {
        world,
        day: snapshot.day,
        hour: snapshot.hour,
        weatherLabel: snapshot.weatherLabel,
        mapName: snapshot.mapName,
        participants,
        npcAffinity: snapshot.npcAffinity,
        npcMemories: snapshot.npcMemories,
        npcRumors: snapshot.npcRumors,
        npcArcStates: snapshot.npcArcStates,
        brokenLieIds: snapshot.brokenLieIds,
        playerEvidenceIds: snapshot.playerEvidence,
        globalWorldBookAdditions: snapshot.globalWorldBookAdditions,
        activeEvent,
        history: nextHistory,
        playerInput: text,
      });

      const appended: TheaterMessage[] = [];
      if (turn.narratorLine) {
        appended.push({
          id: `m_n_${Date.now()}`,
          speakerId: 'narrator',
          speakerName: '旁白导演',
          text: turn.narratorLine,
          timestamp: snapshot.timeText,
        });
      }
      turn.replies.forEach((rep, i) => {
        appended.push({
          id: `m_r_${Date.now()}_${i}`,
          speakerId: rep.npcId,
          speakerName: rep.name,
          text: rep.text,
          timestamp: snapshot.timeText,
        });
      });

      setMessages((prev) => [...prev, ...appended]);
      scrollBottom();
    } finally {
      setBusy(false);
    }
  };

  const handleGift = (itemId: string) => {
    const res = onGiftItem(giftTargetId, itemId);
    if (!res.ok) return;
    const npc = participants.find((p) => p.id === giftTargetId) || lead;
    setMessages((prev) => [
      ...prev,
      {
        id: `m_gift_${Date.now()}`,
        speakerId: 'narrator',
        speakerName: '赠礼互动',
        text: res.reaction,
        timestamp: snapshot.timeText,
      },
    ]);
    setShowGiftMenu(false);
    scrollBottom();
    void npc;
  };

  const handlePresentEvidence = async (ev: EvidenceDef) => {
    if (busy || settling) return;
    setShowEvidenceMenu(false);
    const playerMsg: TheaterMessage = {
      id: `m_ev_${Date.now()}`,
      speakerId: 'player',
      speakerName: '你（出示证物）',
      text: `【出示${ev.kind === 'testimony' ? '证词' : '证物'} · ${ev.name}】请你解释这个怎么回事！`,
      timestamp: snapshot.timeText,
    };
    const nextHistory = [...messages, playerMsg];
    setMessages(nextHistory);
    setBusy(true);
    scrollBottom();

    try {
      const res = await NarrativeKernel.presentEvidenceTurn(
        llmConfig,
        {
          world,
          day: snapshot.day,
          hour: snapshot.hour,
          weatherLabel: snapshot.weatherLabel,
          mapName: snapshot.mapName,
          participants,
          npcAffinity: snapshot.npcAffinity,
          npcMemories: snapshot.npcMemories,
          npcRumors: snapshot.npcRumors,
          npcArcStates: snapshot.npcArcStates,
          brokenLieIds: snapshot.brokenLieIds,
          playerEvidenceIds: snapshot.playerEvidence,
          globalWorldBookAdditions: snapshot.globalWorldBookAdditions,
          activeEvent,
          history: nextHistory,
          playerInput: playerMsg.text,
        },
        ev
      );

      setMessages((prev) => [
        ...prev,
        {
          id: `m_ev_n_${Date.now()}`,
          speakerId: 'narrator',
          speakerName: res.matchedLie ? '异议成立！' : '当庭对质',
          text: res.narratorLine,
          timestamp: snapshot.timeText,
        },
        {
          id: `m_ev_r_${Date.now()}`,
          speakerId: res.reply.npcId,
          speakerName: res.reply.name,
          text: res.reply.text,
          timestamp: snapshot.timeText,
        },
      ]);
      if (res.matchedLie && res.brokenLieId) {
        onLieBroken?.(res.reply.npcId, res.brokenLieId, res.setFlagOnBreak);
      }
      scrollBottom();
    } finally {
      setBusy(false);
    }
  };

  const handleFinishAndSettle = async () => {
    const playerTurns = messages.filter((m) => m.speakerId === 'player').length;
    if (playerTurns === 0 && !activeEvent) {
      onComplete(null);
      return;
    }
    setSettling(true);
    try {
      const delta = await NarrativeKernel.settleTheaterSession(llmConfig, {
        world,
        day: snapshot.day,
        hour: snapshot.hour,
        weatherLabel: snapshot.weatherLabel,
        mapName: snapshot.mapName,
        participants,
        npcAffinity: snapshot.npcAffinity,
        npcMemories: snapshot.npcMemories,
        npcRumors: snapshot.npcRumors,
        globalWorldBookAdditions: snapshot.globalWorldBookAdditions,
        activeEvent,
        history: messages,
        playerInput: '',
      });
      setSettlement(delta);
    } catch {
      onComplete(null);
    } finally {
      setSettling(false);
    }
  };

  const quickPrompts = activeEvent
    ? ['表态支持并提出建议', '询问各方顾虑', '推动事件做出决定']
    : ['聊聊最近的风声与传闻', '询问这里的秘密或往事', '道别前寒暄几句'];

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-3 sm:p-5 backdrop-blur-sm">
      <div className="flex h-[min(86vh,680px)] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl">
        {/* Header: Cast & Mode B indicator */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex -space-x-2 shrink-0">
              {participants.map((p) => (
                <img
                  key={p.id}
                  src={portraits[p.id]}
                  alt={p.name}
                  className="pixel-canvas h-10 w-10 rounded-lg border border-slate-700 bg-slate-800 object-cover"
                />
              ))}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="truncate text-sm font-semibold text-white">
                  {participants.map((p) => p.name).join(' · ')}
                </h2>
                {activeEvent && (
                  <span className="text-xs font-medium text-amber-400 shrink-0">· {activeEvent.title}</span>
                )}
              </div>
              <p className="truncate text-xs text-slate-400">
                {snapshot.mapName} · 好感 {participants.map((p) => `${p.name} ${snapshot.npcAffinity[p.id] ?? p.initialAffinity}`).join(' / ')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(world.evidences?.length || 0) > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowEvidenceMenu((v) => !v);
                  setShowGiftMenu(false);
                }}
                className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition whitespace-nowrap ${
                  showEvidenceMenu
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 text-slate-200 hover:bg-slate-800'
                }`}
              >
                <FileSearch className="h-3.5 w-3.5 text-amber-400" />
                出示证物 ({ownedEvidences.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowGiftMenu((v) => !v);
                setShowEvidenceMenu(false);
              }}
              className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-200 transition hover:bg-slate-800 whitespace-nowrap"
            >
              <Gift className="h-3.5 w-3.5 text-amber-400" />
              赠礼
            </button>
            <button
              type="button"
              onClick={() => onComplete(null)}
              disabled={settling}
              title="暂时离开，保留当前事件状态不结算"
              className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800 whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" />
              暂离
            </button>
            <button
              type="button"
              onClick={handleFinishAndSettle}
              disabled={settling}
              className="flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-100 transition hover:bg-slate-700 whitespace-nowrap"
            >
              <X className="h-3.5 w-3.5" />
              {settling ? '结算中...' : '结算'}
            </button>
          </div>
        </div>

        {/* Evidence Drawer */}
        {showEvidenceMenu && (
          <div className="border-b border-amber-500/30 bg-slate-950/85 px-5 py-3">
            <div className="mb-2 text-xs text-amber-300">
              选择一项合法证物/证词当庭出示（空口质问无法击穿谎言）
            </div>
            {ownedEvidences.length === 0 ? (
              <p className="text-xs text-slate-500">尚未搜集到任何证物或证词，请先探索书房、药剂室、二楼房门与灯塔暗格。</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {ownedEvidences.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => void handlePresentEvidence(ev)}
                    className="flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-slate-900 px-3 py-1.5 text-xs text-amber-100 hover:bg-amber-500/20"
                  >
                    <span>{ev.icon}</span>
                    <span>{ev.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Gift Drawer */}
        {showGiftMenu && (
          <div className="border-b border-slate-800 bg-slate-950/70 px-5 py-3">
            <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
              <span>选择可赠送物品（仅显示 giftable 物品）</span>
              {participants.length > 1 && (
                <div className="flex items-center gap-1.5">
                  <span>赠予：</span>
                  {participants.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setGiftTargetId(p.id)}
                      className={`rounded px-2 py-0.5 text-xs ${
                        giftTargetId === p.id ? 'bg-amber-500 text-slate-950 font-medium' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {giftableItems.length === 0 ? (
              <p className="text-xs text-slate-500">背包中暂无可赠送的礼物，可以去商店选购或采收特产。</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {giftableItems.map(({ item, qty }) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleGift(item.id)}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 hover:border-amber-500/60 hover:bg-slate-800"
                  >
                    <span>{item.icon}</span>
                    <span>{item.name}</span>
                    <span className="tabular-nums text-slate-400">×{qty}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Settlement Recap View or Live Transcript */}
        {settlement ? (
          <div className="flex flex-1 flex-col justify-between p-6">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-amber-400">
                <Sparkles className="h-4 w-4" />
                <h3 className="text-sm font-semibold">剧场状态结算完成（受限 Delta 护栏已校验）</h3>
              </div>
              <p className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 text-sm leading-relaxed text-slate-200">
                {settlement.summary}
              </p>

              {Object.keys(settlement.relationDeltas).length > 0 && (
                <div>
                  <div className="mb-1 text-xs text-slate-400">关系变化</div>
                  <div className="flex flex-wrap gap-4 text-xs tabular-nums text-emerald-400">
                    {Object.entries(settlement.relationDeltas).map(([npcId, val]) => {
                      const name = world.characters.find((c) => c.id === npcId)?.name || npcId;
                      return (
                        <span key={npcId}>
                          {name} {val >= 0 ? `+${val}` : val}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {Object.keys(settlement.resourceDeltas).length > 0 && (
                <div>
                  <div className="mb-1 text-xs text-slate-400">数值变动</div>
                  <div className="flex flex-wrap gap-4 text-xs tabular-nums text-amber-300">
                    {Object.entries(settlement.resourceDeltas).map(([resId, val]) => {
                      const r = world.resources.find((x) => x.id === resId);
                      return (
                        <span key={resId}>
                          {r?.name || resId} {val >= 0 ? `+${val}` : val}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}

              {settlement.memories.length > 0 && (
                <div>
                  <div className="mb-1 text-xs text-slate-400">写入角色记忆</div>
                  <ul className="space-y-1 text-xs text-slate-300">
                    {settlement.memories.map((m, i) => {
                      const name = world.characters.find((c) => c.id === m.npcId)?.name || m.npcId;
                      return <li key={i}>• {name}：{m.text}</li>;
                    })}
                  </ul>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-4">
              <button
                type="button"
                onClick={() => onComplete(settlement, activeEvent?.id)}
                className="rounded-lg bg-amber-500 px-5 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-400"
              >
                应用结算并返回世界
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Messages */}
            <div ref={scrollRef} className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4 text-sm">
              {messages.map((m) => {
                if (m.speakerId === 'narrator') {
                  return (
                    <div key={m.id} className="rounded-lg bg-slate-950/60 px-4 py-2.5 text-xs leading-relaxed text-slate-300">
                      {m.text}
                    </div>
                  );
                }
                const isPlayer = m.speakerId === 'player';
                return (
                  <div key={m.id} className={`flex flex-col ${isPlayer ? 'items-end' : 'items-start'}`}>
                    <span className="mb-1 text-[11px] text-slate-400">{m.speakerName}</span>
                    <div
                      className={`max-w-[84%] rounded-xl px-4 py-2.5 leading-relaxed ${
                        isPlayer
                          ? 'bg-amber-500/20 text-amber-50 border border-amber-500/30'
                          : 'bg-slate-800 text-slate-100 border border-slate-700/70'
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                );
              })}
              {busy && <div className="text-xs text-slate-400">旁白导演与在场角色正在酝酿回应...</div>}
            </div>

            {/* Quick prompts & Input */}
            <div className="border-t border-slate-800 bg-slate-950/50 px-5 py-3">
              <div className="mb-2 flex flex-wrap gap-1.5">
                {quickPrompts.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={busy}
                    onClick={() => handleSend(q)}
                    className="rounded-md border border-slate-800 bg-slate-900 px-2.5 py-1 text-xs text-slate-300 transition hover:border-slate-600 hover:text-white"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="输入你的对话或行动描写..."
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm text-white placeholder-slate-500 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || !input.trim()}
                  className="flex items-center gap-1.5 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Send className="h-4 w-4" />
                  发送
                </button>
              </form>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
