import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LLMConfig, SkinPack, WorldPack } from '@airp/schema';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Send,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react';
import { EditCommand, EditCommandDraft, previewEditCommand } from '../commands/editCommands';
import { CoCreatorMessage, proposeCoCreatorCommand } from '../coCreator/coCreatorAgent';

interface CoCreatorSidebarProps {
  world: WorldPack;
  skin: SkinPack;
  llmConfig: LLMConfig;
  selectedMapId: string;
  activeTab: string;
  docGeneration: number;
  revision: number;
  recentHistory: EditCommand[];
  canUndo: boolean;
  onApplyProposal: (draft: EditCommandDraft, expectedRevision?: number) => void;
  onUndo: () => void;
  onClose: () => void;
}

const QUICK_PROMPTS_BY_TAB: Record<string, string[]> = {
  maps: ['在当前地图设置隔音区', '在当前地图添加证物「染血怀表」', '给当前地图的门加锁'],
  world_cast: ['新增角色 叫艾伦 身份是记者', '为角色新增弧光阶段「决裂」', '在当前地图添加证物「旧信封」'],
  timeline: ['第2天新增大事件「暴风雨停电」', '新增结局「破晓协定」', '新增目标「调查大厅异响」'],
  default: ['新增角色 叫艾伦 身份是记者', '在当前地图添加证物「染血怀表」', '第2天新增大事件「暴风雨停电」'],
};

const ProposalCard: React.FC<{
  world: WorldPack;
  skin: SkinPack;
  currentDocGeneration: number;
  currentRevision: number;
  projectId?: string;
  docGeneration?: number;
  baseRevision?: number;
  draft: EditCommandDraft;
  mode: 'llm' | 'offline_parser';
  status: 'pending' | 'applied' | 'discarded';
  onApply: () => void;
  onDiscard: () => void;
}> = ({ world, skin, currentDocGeneration, currentRevision, projectId, docGeneration, baseRevision, draft, mode, status, onApply, onDiscard }) => {
  const preview = useMemo(() => previewEditCommand(world, skin, draft), [world, skin, draft]);
  const isStaleProject =
    Boolean(projectId && projectId !== world.id) ||
    (docGeneration !== undefined && docGeneration !== currentDocGeneration) ||
    (baseRevision !== undefined && baseRevision !== currentRevision);
  const canApply = preview.validationAfter.valid && !isStaleProject;

  return (
    <div className="mt-2.5 rounded-lg border border-slate-700/80 bg-slate-950/90 p-3 text-[11px] space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-amber-300 truncate">{draft.reason}</span>
        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300 shrink-0">
          {mode === 'llm' ? 'BYOK AI' : '离线解析'}
        </span>
      </div>

      <ul className="space-y-1 text-slate-300">
        {preview.summaryLines.map((line, i) => (
          <li key={i} className="leading-snug">• {line}</li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {preview.validationAfter.valid ? (
          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300 border border-emerald-500/30">
            <CheckCircle2 className="h-3 w-3" />
            契约通过 (0 错误)
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded bg-rose-500/10 px-1.5 py-0.5 text-[10px] text-rose-300 border border-rose-500/30">
            <AlertTriangle className="h-3 w-3" />
            {preview.validationAfter.errorCount} 错误
            {preview.newErrorCount > 0 ? ` (+${preview.newErrorCount})` : ''}
          </span>
        )}
        {preview.reachabilityWarnings.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300 border border-amber-500/30">
            <AlertTriangle className="h-3 w-3" />
            {preview.reachabilityWarnings.length} 处可达性提醒
          </span>
        )}
      </div>

      {preview.reachabilityWarnings.length > 0 && (
        <div className="rounded border border-amber-500/20 bg-amber-950/20 px-2 py-1.5 text-[10px] text-amber-200/90 space-y-0.5">
          {preview.reachabilityWarnings.slice(0, 3).map((w, i) => (
            <div key={i}>! {w}</div>
          ))}
        </div>
      )}

      {status === 'pending' ? (
        <div className="space-y-1.5 pt-1">
          {!canApply && (
            <div className="text-[10px] text-rose-300">
              {isStaleProject ? '工程或修订版本已变更，此草案已过期，请丢弃后重新生成。' : '草案存在契约校验错误，已阻止应用。'}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!canApply}
              onClick={onApply}
              className="flex flex-1 items-center justify-center gap-1 rounded-md bg-amber-500 py-1.5 font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <Check className="h-3.5 w-3.5" />
              应用变更
            </button>
            <button
              type="button"
              onClick={onDiscard}
              className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-300 hover:bg-slate-800"
            >
              丢弃
            </button>
          </div>
        </div>
      ) : (
        <div className={`text-[10px] font-medium ${status === 'applied' ? 'text-emerald-400' : 'text-slate-500'}`}>
          {status === 'applied' ? '✓ 已应用（可随时撤销）' : '已丢弃'}
        </div>
      )}
    </div>
  );
};

export const CoCreatorSidebar: React.FC<CoCreatorSidebarProps> = ({
  world,
  skin,
  llmConfig,
  selectedMapId,
  activeTab,
  docGeneration,
  revision,
  recentHistory,
  canUndo,
  onApplyProposal,
  onUndo,
  onClose,
}) => {
  const [messages, setMessages] = useState<CoCreatorMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: '你好！我是共创工作台助手。直接用自然语言告诉我你想加角色、埋证物、划隔音区、排大事件或加结局，我会先生成带 Diff 与可达性体检的草案，你确认后再写入工程（与手工编辑共用同一套撤销/重做栈）。',
    },
  ]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const projectIdRef = useRef(world.id);
  const reqSeqRef = useRef(0);

  useEffect(() => {
    projectIdRef.current = world.id;
    reqSeqRef.current += 1;
    setSending(false);
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        text: `已绑定工程「${world.name}」。直接用自然语言告诉我你想加角色、埋证物、划隔音区、排大事件或加结局，我会先生成带 Diff 与可达性体检的草案，你确认后再写入工程（与手工编辑共用同一套撤销/重做栈）。`,
      },
    ]);
  }, [world.id]);

  const hasLiveLLM =
    (llmConfig.reasoning.provider !== 'offline' && Boolean(llmConfig.reasoning.apiKey.trim())) ||
    (llmConfig.balanced.provider !== 'offline' && Boolean(llmConfig.balanced.apiKey.trim()));

  const quickPrompts = QUICK_PROMPTS_BY_TAB[activeTab] || QUICK_PROMPTS_BY_TAB.default;

  const submitPrompt = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text || sending) return;
    const userMsg: CoCreatorMessage = { id: `u_${Date.now()}`, role: 'user', text };
    setMessages((prev) => [...prev, userMsg]);
    if (raw === undefined) setInput('');
    const reqProjectId = world.id;
    const reqDocGen = docGeneration;
    const reqRev = revision;
    const seq = ++reqSeqRef.current;
    setSending(true);
    try {
      const res = await proposeCoCreatorCommand(llmConfig, world, selectedMapId, text, messages);
      if (projectIdRef.current !== reqProjectId || reqSeqRef.current !== seq) return;
      const assistantMsg: CoCreatorMessage = {
        id: `a_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        role: 'assistant',
        text: res.reply,
        proposal: res.command
          ? {
              projectId: reqProjectId,
              docGeneration: reqDocGen,
              baseRevision: reqRev,
              command: res.command,
              mode: res.mode,
              status: 'pending',
            }
          : undefined,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      if (reqSeqRef.current === seq) {
        setMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            text: `生成共创草案时出错：${err instanceof Error ? err.message : '未知错误'}，请重试。`,
          },
        ]);
      }
    } finally {
      if (reqSeqRef.current === seq) setSending(false);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    }
  };

  const handleApply = (msgId: string, draft: EditCommandDraft, expectedRevision?: number) => {
    onApplyProposal(draft, expectedRevision);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.proposal
          ? { ...m, proposal: { ...m.proposal, status: 'applied' } }
          : m
      )
    );
  };

  const handleDiscard = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.proposal
          ? { ...m, proposal: { ...m.proposal, status: 'discarded' } }
          : m
      )
    );
  };

  return (
    <aside className="flex h-full w-80 lg:w-96 shrink-0 flex-col border-l border-slate-800 bg-slate-950 text-xs">
      {/* Header */}
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-800 px-4">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 text-amber-400 shrink-0" />
          <span className="font-semibold text-white truncate">AI 共创助手</span>
          <span
            className={`rounded px-1.5 py-0.5 text-[10px] shrink-0 ${
              hasLiveLLM
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            {hasLiveLLM ? 'BYOK 已连接' : '离线规则'}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          title="收起共创助手"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Quick Prompts */}
      <div className="border-b border-slate-800/80 bg-slate-900/40 px-3 py-2">
        <div className="mb-1.5 text-[10px] text-slate-500">快捷共创指令（点击即拟定草案）</div>
        <div className="flex flex-wrap gap-1.5">
          {quickPrompts.map((qp) => (
            <button
              key={qp}
              type="button"
              disabled={sending}
              onClick={() => void submitPrompt(qp)}
              className="rounded-md border border-slate-700/80 bg-slate-900 px-2 py-1 text-[11px] text-slate-300 hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-50"
            >
              {qp}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Messages */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-xl px-3 py-2.5 leading-relaxed ${
              m.role === 'user'
                ? 'ml-6 bg-amber-500/15 border border-amber-500/30 text-amber-100'
                : 'mr-2 bg-slate-900/80 border border-slate-800 text-slate-200'
            }`}
          >
            <div className="whitespace-pre-wrap">{m.text}</div>
            {m.proposal && (
              <ProposalCard
                world={world}
                skin={skin}
                currentDocGeneration={docGeneration}
                currentRevision={revision}
                projectId={m.proposal.projectId}
                docGeneration={m.proposal.docGeneration}
                baseRevision={m.proposal.baseRevision}
                draft={m.proposal.command}
                mode={m.proposal.mode}
                status={m.proposal.status}
                onApply={() => handleApply(m.id, m.proposal!.command, m.proposal!.baseRevision)}
                onDiscard={() => handleDiscard(m.id)}
              />
            )}
          </div>
        ))}
        {sending && (
          <div className="mr-6 rounded-xl border border-slate-800 bg-slate-900/60 px-3 py-2 text-slate-400">
            正在构思结构化变更并执行可达性体检...
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Collapsible Recent Edit History */}
      <div className="border-t border-slate-800 bg-slate-900/40">
        <button
          type="button"
          onClick={() => setShowHistory((v) => !v)}
          className="flex w-full items-center justify-between px-3 py-2 text-[11px] text-slate-400 hover:text-slate-200"
        >
          <span className="flex items-center gap-1.5">
            <History className="h-3.5 w-3.5" />
            最近变更历史 ({recentHistory.length})
          </span>
          {showHistory ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>
        {showHistory && (
          <div className="max-h-40 overflow-y-auto border-t border-slate-800/80 px-3 py-2 space-y-1.5">
            {recentHistory.length === 0 ? (
              <div className="text-[11px] text-slate-500">暂无变更记录。</div>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!canUndo}
                  onClick={onUndo}
                  className="mb-1 flex w-full items-center justify-center gap-1 rounded border border-slate-700 bg-slate-900 py-1 text-[11px] text-slate-200 hover:bg-slate-800 disabled:opacity-40"
                >
                  <Undo2 className="h-3 w-3" />
                  撤销最近一步
                </button>
                {recentHistory.slice(0, 8).map((cmd) => (
                  <div key={cmd.id} className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-slate-300">
                      <span className="mr-1 rounded bg-slate-800 px-1 py-0.5 text-[9px] text-amber-300">
                        {cmd.author === 'co_creator_ai' ? 'AI' : cmd.author === 'import' ? '导入' : '手工'}
                      </span>
                      {cmd.reason}
                    </span>
                    <span className="font-mono text-[10px] text-slate-500 shrink-0">{cmd.createdAt}</span>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      {/* Input Area */}
      <div className="border-t border-slate-800 p-3">
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submitPrompt();
              }
            }}
            placeholder="例如：在当前地图添加证物「染血怀表」…"
            className="flex-1 resize-none rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-amber-500/60 focus:outline-none"
          />
          <button
            type="button"
            disabled={sending || !input.trim()}
            onClick={() => void submitPrompt()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-500 text-slate-950 hover:bg-amber-400 disabled:opacity-40"
            title="发送"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
};
