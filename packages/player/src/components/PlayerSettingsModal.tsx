import React, { useEffect, useState } from 'react';
import { LLMConfig, ModelSlotConfig } from '@airp/schema';
import { SaveSlotRecord } from '../db/playerDb';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { Cpu, Download, HardDrive, RotateCcw, Trash2, X } from 'lucide-react';

interface PlayerSettingsModalProps {
  worldId: string;
  worldName: string;
  llmConfig: LLMConfig;
  saves: SaveSlotRecord[];
  onSaveLLMConfig: (cfg: LLMConfig) => void;
  onSaveSlot: (slotId: string) => void;
  onLoadSlot: (slotId: string) => void;
  onDeleteSlot: (slotId: string) => void;
  onRestartWorld: () => void;
  onClose: () => void;
}

const SLOT_META: Array<{ key: keyof LLMConfig; title: string; desc: string }> = [
  { key: 'reasoning', title: '高推理槽', desc: '用于 Mode B 深度剧场演绎与复杂剧情推进' },
  { key: 'balanced', title: '均衡槽', desc: '用于对话 Delta 状态结算、流言与大事件余波' },
  { key: 'fast', title: '极速轻量槽', desc: '用于即时微互动与轻度响应' },
];

export const PlayerSettingsModal: React.FC<PlayerSettingsModalProps> = ({
  worldId,
  worldName,
  llmConfig,
  saves,
  onSaveLLMConfig,
  onSaveSlot,
  onLoadSlot,
  onDeleteSlot,
  onRestartWorld,
  onClose,
}) => {
  const [tab, setTab] = useState<'saves' | 'llm'>('saves');
  const [draft, setDraft] = useState<LLMConfig>(llmConfig);
  const [savedBanner, setSavedBanner] = useState(false);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIosHint, setShowIosHint] = useState(false);

  useEffect(() => {
    setDraft(llmConfig);
  }, [llmConfig]);

  const updateSlot = (key: keyof LLMConfig, patch: Partial<ModelSlotConfig>) => {
    setDraft((prev) => ({
      ...prev,
      [key]: { ...prev[key], ...patch },
    }));
  };

  const handleApplyLLM = () => {
    onSaveLLMConfig(draft);
    setSavedBanner(true);
    setTimeout(() => setSavedBanner(false), 2000);
  };

  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[86vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-3.5">
          <div className="flex items-center gap-1 rounded-lg bg-slate-800 p-1 text-xs">
            <button
              type="button"
              onClick={() => setTab('saves')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                tab === 'saves' ? 'bg-slate-950 text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
            >
              <HardDrive className="h-3.5 w-3.5" />
              存档与安装
            </button>
            <button
              type="button"
              onClick={() => setTab('llm')}
              className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 transition ${
                tab === 'llm' ? 'bg-slate-950 text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              三档 BYOK 模型路由
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
            aria-label="关闭设置"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'saves' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">独立存档空间</h3>
                  <p className="mt-0.5 font-mono text-xs text-slate-400">
                    IndexedDB: airp_game_{worldId}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {!isInstalled && isInstallable && (
                    <button
                      type="button"
                      onClick={() => void install()}
                      className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
                    >
                      <Download className="h-3.5 w-3.5" />
                      安装为离线应用
                    </button>
                  )}
                  {!isInstalled && isIOS && !isInstallable && (
                    <button
                      type="button"
                      onClick={() => setShowIosHint((v) => !v)}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                    >
                      iOS 添加至主屏幕
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onRestartWorld}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    重置新开档
                  </button>
                </div>
              </div>

              {showIosHint && (
                <div className="rounded-lg border border-slate-700 bg-slate-950/70 p-3 text-xs text-slate-300">
                  在 Safari 底部工具栏点击「分享」图标，然后选择「添加到主屏幕」，即可离线全屏游玩《{worldName}》。
                </div>
              )}

              <div className="space-y-2.5">
                {['autosave', 'slot_1', 'slot_2', 'slot_3'].map((slotId) => {
                  const rec = saves.find((s) => s.slotId === slotId);
                  const label = slotId === 'autosave' ? '跨日自动存档' : `手动存档位 ${slotId.slice(-1)}`;
                  return (
                    <div
                      key={slotId}
                      className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-950/50 px-4 py-3"
                    >
                      <div>
                        <div className="text-sm font-medium text-white">{label}</div>
                        <div className="text-xs text-slate-400 tabular-nums">
                          {rec
                            ? `第 ${rec.day} 日 · ${rec.mapName} · ${new Date(rec.savedAt).toLocaleString()}`
                            : '空槽位'}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {slotId !== 'autosave' && (
                          <button
                            type="button"
                            onClick={() => onSaveSlot(slotId)}
                            className="rounded-md bg-amber-500 px-3 py-1 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                          >
                            保存
                          </button>
                        )}
                        {rec && (
                          <>
                            <button
                              type="button"
                              onClick={() => onLoadSlot(slotId)}
                              className="rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800"
                            >
                              读取
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteSlot(slotId)}
                              className="rounded-md p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-400"
                              title="删除存档"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'llm' && (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-slate-400">
                纯客户端直连配置（BYOK）：密钥仅保存在您的本机浏览器存储中，绝不经由第三方中转。保持「离线规则保底」即可零配置开箱畅玩。
              </p>

              {SLOT_META.map((meta) => {
                const slot = draft[meta.key];
                return (
                  <div key={meta.key} className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/50 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-medium text-white">{meta.title}</div>
                        <div className="text-xs text-slate-400">{meta.desc}</div>
                      </div>
                      <select
                        value={slot.provider}
                        onChange={(e) =>
                          updateSlot(meta.key, {
                            provider: e.target.value as ModelSlotConfig['provider'],
                            baseUrl:
                              e.target.value === 'gemini_rest'
                                ? 'https://generativelanguage.googleapis.com/v1beta'
                                : 'https://api.openai.com/v1',
                            model: e.target.value === 'gemini_rest' ? 'gemini-2.5-flash' : 'gpt-4o-mini',
                          })
                        }
                        className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-100"
                      >
                        <option value="offline">离线规则模板保底（免密钥）</option>
                        <option value="openai_compat">OpenAI 兼容（DeepSeek/OpenRouter/Ollama）</option>
                        <option value="gemini_rest">Gemini 原生 REST 协议</option>
                      </select>
                    </div>

                    {slot.provider !== 'offline' && (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">Base URL</label>
                          <input
                            type="text"
                            value={slot.baseUrl}
                            onChange={(e) => updateSlot(meta.key, { baseUrl: e.target.value })}
                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">Model 名称</label>
                          <input
                            type="text"
                            value={slot.model}
                            onChange={(e) => updateSlot(meta.key, { model: e.target.value })}
                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-400">API Key（仅存本机）</label>
                          <input
                            type="password"
                            value={slot.apiKey}
                            onChange={(e) => updateSlot(meta.key, { apiKey: e.target.value })}
                            placeholder="sk-... 或 AIza..."
                            className="w-full rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs text-slate-100"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="flex items-center justify-end gap-3 pt-2">
                {savedBanner && <span className="text-xs text-emerald-400">模型配置已保存至本机</span>}
                <button
                  type="button"
                  onClick={handleApplyLLM}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                >
                  保存本机模型配置
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
