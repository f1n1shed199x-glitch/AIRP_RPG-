import React, { useEffect, useRef, useState } from 'react';
import { CharacterCard, LLMConfig, WorldPack } from '@airp/schema';
import { ArcStagePreviewItem, NarrativeKernel } from '@airp/engine';
import { Sparkles } from 'lucide-react';

interface ArcStagePreviewPanelProps {
  world: WorldPack;
  character: CharacterCard;
  llmConfig: LLMConfig;
}

const PRESET_LINES = [
  '昨晚钟声响起时你在哪里？',
  '你是不是隐瞒了什么？',
  '我选择相信你。',
];

const PHASE_STYLES: Record<ArcStagePreviewItem['phaseTag'], string> = {
  initial: 'border-slate-700 bg-slate-950/80 text-slate-200',
  liminal: 'border-amber-500/40 bg-amber-950/20 text-amber-100',
  shifted: 'border-emerald-500/40 bg-emerald-950/20 text-emerald-100',
};

export const ArcStagePreviewPanel: React.FC<ArcStagePreviewPanelProps> = ({
  world,
  character,
  llmConfig,
}) => {
  const [playerLine, setPlayerLine] = useState(PRESET_LINES[0]);
  const [items, setItems] = useState<ArcStagePreviewItem[] | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const reqSeqRef = useRef(0);
  const charContextKey = `${world.id}:${character.id}:${character.speechStyle}:${character.hiddenSecret}:${(character.arcStages || []).map((s) => `${s.id}:${s.label}:${s.inertiaNote}`).join('|')}`;

  useEffect(() => {
    reqSeqRef.current += 1;
    setItems(null);
    setErrorMsg(null);
    setLoading(false);
  }, [charContextKey]);

  const handleRun = async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await NarrativeKernel.previewArcStageReplies(llmConfig, world, character, playerLine);
      if (reqSeqRef.current !== seq) return;
      setItems(res);
    } catch (err) {
      if (reqSeqRef.current === seq) {
        setErrorMsg(`生成对比失败：${err instanceof Error ? err.message : '未知错误'}`);
      }
    } finally {
      if (reqSeqRef.current === seq) setLoading(false);
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/60 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="font-semibold text-amber-300 flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5" />
            同句三阶段对比器（检视弧光是否平稳、不 OOC）
          </h4>
          <p className="mt-0.5 text-[11px] text-slate-400">
            输入同一句玩家台词，并排对比「{character.name}」在初始面具、动摇过渡期与蜕变阶段的回应及旧习惯残余。
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {PRESET_LINES.map((pl) => (
          <button
            key={pl}
            type="button"
            onClick={() => setPlayerLine(pl)}
            className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-amber-500/40 hover:text-amber-200"
          >
            {pl}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2">
        <input
          type="text"
          value={playerLine}
          onChange={(e) => setPlayerLine(e.target.value)}
          placeholder="输入要测试的玩家台词..."
          className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
        />
        <button
          type="button"
          disabled={loading}
          onClick={() => void handleRun()}
          className="rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50 whitespace-nowrap"
        >
          {loading ? '生成对比中...' : '同句三阶段对比'}
        </button>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-[11px] text-rose-200">
          {errorMsg}
        </div>
      )}

      {items && (
        <div className="grid grid-cols-1 gap-3 pt-1 lg:grid-cols-3">
          {items.map((it) => (
            <div key={it.stageId} className={`rounded-lg border p-3 space-y-2 ${PHASE_STYLES[it.phaseTag]}`}>
              <div className="font-semibold text-[11px]">{it.stageLabel}</div>
              <p className="leading-relaxed text-xs">{it.reply}</p>
              <div className="border-t border-white/10 pt-1.5 text-[10px] text-slate-400 space-y-0.5">
                <div>语气变化：{it.toneNote}</div>
                <div className="text-amber-300/90">旧习惯残余：{it.inertiaVisible}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
