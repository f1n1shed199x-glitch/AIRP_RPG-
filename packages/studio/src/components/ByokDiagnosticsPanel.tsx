import React, { useEffect, useState } from 'react';
import { LLMConfig, ModelSlotConfig } from '@airp/schema';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Play,
  RotateCcw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { DEFAULT_LLM_CONFIG } from '@airp/engine';

interface ByokDiagnosticsPanelProps {
  llmConfig: LLMConfig;
  onSaveLLMConfig: (next: LLMConfig) => void;
}

type SlotKey = keyof LLMConfig;

interface DiagnosticResult {
  status: 'idle' | 'running' | 'ok' | 'warn' | 'error';
  latencyMs?: number;
  httpStatus?: number;
  summary: string;
  detail?: string;
  checkedAt?: string;
}

const SLOTS: Array<{ key: SlotKey; title: string; role: string }> = [
  {
    key: 'reasoning',
    title: '高推理槽 (Reasoning)',
    role: '驱动 Mode B 深度剧场演绎与 AI 导演三幕大事件年表规划',
  },
  {
    key: 'balanced',
    title: '均衡槽 (Balanced)',
    role: '驱动受限 JSON Delta 状态结算、跨日记忆整理与大事件余波推演',
  },
  {
    key: 'fast',
    title: '极速轻量槽 (Fast)',
    role: '驱动即时微互动、传闻改写与轻度日常回应',
  },
];

const PROVIDER_PRESETS: Array<{
  label: string;
  provider: ModelSlotConfig['provider'];
  baseUrl: string;
  model: string;
}> = [
  { label: '离线规则模板（免密钥）', provider: 'offline', baseUrl: '', model: 'local-rule-engine' },
  { label: 'OpenAI (GPT-4o)', provider: 'openai_compat', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { label: 'DeepSeek (OpenAI 兼容)', provider: 'openai_compat', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { label: 'OpenRouter', provider: 'openai_compat', baseUrl: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4o-mini' },
  { label: '本地 Ollama', provider: 'openai_compat', baseUrl: 'http://localhost:11434/v1', model: 'qwen2.5:7b' },
  { label: 'Gemini 原生 REST', provider: 'gemini_rest', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', model: 'gemini-2.5-flash' },
];

async function probeModelSlot(slot: ModelSlotConfig): Promise<DiagnosticResult> {
  const checkedAt = new Date().toLocaleTimeString();

  if (slot.provider === 'offline') {
    return {
      status: 'ok',
      latencyMs: 0,
      summary: '离线规则引擎就绪',
      detail: '已启用零密钥本地规则保底，Mode B 剧场、Delta 结算与 AI 导演草案均可离线流畅运行。',
      checkedAt,
    };
  }

  const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(slot.baseUrl.trim());
  if (!slot.apiKey.trim() && !isLocal) {
    return {
      status: 'warn',
      summary: '未填写 API Key',
      detail: '请填写该槽位的本机 API Key，或切换为「离线规则模板」模式。',
      checkedAt,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  const t0 = performance.now();

  try {
    if (slot.provider === 'gemini_rest') {
      const base = (slot.baseUrl.trim() || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
      const model = slot.model.trim() || 'gemini-2.5-flash';
      const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(slot.apiKey.trim())}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'Reply with JSON {"ok":true} only.' }] }],
          generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 24 },
        }),
      });
      const latencyMs = Math.round(performance.now() - t0);
      if (!res.ok) {
        const body = (await res.text()).slice(0, 180);
        return {
          status: 'error',
          latencyMs,
          httpStatus: res.status,
          summary: `HTTP ${res.status} 请求被拒绝`,
          detail:
            res.status === 401 || res.status === 403
              ? 'API Key 无效或未开启 Generative Language API 权限。'
              : res.status === 404
              ? `模型 "${model}" 不存在或不支持 generateContent。`
              : body || '远端接口返回错误。',
          checkedAt,
        };
      }
      const json = await res.json();
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return {
        status: 'ok',
        latencyMs,
        httpStatus: res.status,
        summary: `Gemini REST 连通正常（${latencyMs} ms）`,
        detail: `模型 ${model} 已返回结构化响应：${text.trim().slice(0, 60)}`,
        checkedAt,
      };
    }

    // OpenAI-compatible probe
    const base = (slot.baseUrl.trim() || 'https://api.openai.com/v1').replace(/\/$/, '');
    const model = slot.model.trim() || 'gpt-4o-mini';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (slot.apiKey.trim()) headers.Authorization = `Bearer ${slot.apiKey.trim()}`;

    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      signal: controller.signal,
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 24,
        messages: [{ role: 'user', content: 'Respond with OK' }],
      }),
    });
    const latencyMs = Math.round(performance.now() - t0);
    if (!res.ok) {
      const body = (await res.text()).slice(0, 180);
      return {
        status: 'error',
        latencyMs,
        httpStatus: res.status,
        summary: `HTTP ${res.status} 调用失败`,
        detail:
          res.status === 401
            ? '认证失败（401）：请核对 API Key 与 Base URL 是否匹配。'
            : res.status === 404
            ? `路径或模型不存在（404）：请检查 Base URL 是否包含 /v1 以及模型名 "${model}"。`
            : body || '远端服务返回异常状态。',
        checkedAt,
      };
    }
    const json = await res.json();
    const reply = json?.choices?.[0]?.message?.content || '';
    return {
      status: 'ok',
      latencyMs,
      httpStatus: res.status,
      summary: `OpenAI 兼容接口连通正常（${latencyMs} ms）`,
      detail: `模型 ${model} 响应成功：${String(reply).trim().slice(0, 60)}`,
      checkedAt,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - t0);
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      status: 'error',
      latencyMs,
      summary: isAbort ? '连接超时 (>12s)' : '网络不可达或浏览器 CORS 拦截',
      detail: isLocal
        ? '连接本地模型失败：如使用 Ollama，请设置环境变量 OLLAMA_ORIGINS=* 后重启服务。'
        : isAbort
        ? '目标接口响应超时，运行时会自动回退至离线规则保底以保障存档稳定。'
        : `错误详情：${String(err)}（如遇跨域限制，请使用支持浏览器直连 CORS 的端点）。`,
      checkedAt,
    };
  } finally {
    clearTimeout(timeout);
  }
}

export const ByokDiagnosticsPanel: React.FC<ByokDiagnosticsPanelProps> = ({
  llmConfig,
  onSaveLLMConfig,
}) => {
  const [draft, setDraft] = useState<LLMConfig>(llmConfig);
  const [showKey, setShowKey] = useState<Record<SlotKey, boolean>>({
    reasoning: false,
    balanced: false,
    fast: false,
  });
  const [diag, setDiag] = useState<Record<SlotKey, DiagnosticResult>>({
    reasoning: { status: 'idle', summary: '尚未诊断' },
    balanced: { status: 'idle', summary: '尚未诊断' },
    fast: { status: 'idle', summary: '尚未诊断' },
  });
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setDraft(llmConfig);
  }, [llmConfig]);

  const updateSlot = (key: SlotKey, patch: Partial<ModelSlotConfig>) => {
    setDraft((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  };

  const applyPreset = (key: SlotKey, presetLabel: string) => {
    const preset = PROVIDER_PRESETS.find((p) => p.label === presetLabel);
    if (!preset) return;
    updateSlot(key, {
      provider: preset.provider,
      baseUrl: preset.baseUrl,
      model: preset.model,
    });
  };

  const runProbe = async (key: SlotKey) => {
    setDiag((prev) => ({ ...prev, [key]: { status: 'running', summary: '正在发送连通性探针...' } }));
    const res = await probeModelSlot(draft[key]);
    setDiag((prev) => ({ ...prev, [key]: res }));
  };

  const runAllProbes = async () => {
    await Promise.all(SLOTS.map((s) => runProbe(s.key)));
  };

  const handleSave = () => {
    onSaveLLMConfig(draft);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2400);
  };

  const handleReset = () => {
    setDraft(DEFAULT_LLM_CONFIG);
    onSaveLLMConfig(DEFAULT_LLM_CONFIG);
    setDiag({
      reasoning: { status: 'idle', summary: '已恢复离线保底' },
      balanced: { status: 'idle', summary: '已恢复离线保底' },
      fast: { status: 'idle', summary: '已恢复离线保底' },
    });
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-lg font-semibold text-white">BYOK 三档模型路由与连通诊断</h2>
          <p className="mt-1 text-xs text-slate-400">
            所有 API 密钥仅保存在本机 IndexedDB 中，直接由浏览器发起请求；打包发行独立游戏时会自动剥离创作者密钥。
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-slate-300 hover:bg-slate-800 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重置离线保底
          </button>
          <button
            type="button"
            onClick={() => void runAllProbes()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 font-medium text-sky-300 hover:bg-slate-800 whitespace-nowrap"
          >
            <Activity className="h-3.5 w-3.5" />
            一键诊断全部槽位
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap"
          >
            保存配置
          </button>
        </div>
      </div>

      {/* Security & Fallback Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/50 px-4 py-3 text-xs text-slate-300">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
          <span>
            纯客户端直连架构 · 密钥永不上传服务器 · 超时或异常自动平滑回退至本地规则引擎
          </span>
        </div>
        {savedNotice && <span className="font-medium text-emerald-400">已保存至 Dexie 本机设置</span>}
      </div>

      {/* 3 Tier Cards */}
      <div className="space-y-4">
        {SLOTS.map((meta) => {
          const slot = draft[meta.key];
          const res = diag[meta.key];

          return (
            <div key={meta.key} className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <Cpu className="mt-0.5 h-4 w-4 text-amber-400 shrink-0" />
                  <div>
                    <h3 className="text-sm font-semibold text-white">{meta.title}</h3>
                    <p className="mt-0.5 text-xs text-slate-400">{meta.role}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <select
                    aria-label="快速预设"
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) applyPreset(meta.key, e.target.value);
                      e.target.value = '';
                    }}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
                  >
                    <option value="">快速填入预设...</option>
                    {PROVIDER_PRESETS.map((p) => (
                      <option key={p.label} value={p.label}>
                        {p.label}
                      </option>
                    ))}
                  </select>

                  <select
                    value={slot.provider}
                    onChange={(e) =>
                      updateSlot(meta.key, {
                        provider: e.target.value as ModelSlotConfig['provider'],
                      })
                    }
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-100"
                  >
                    <option value="offline">离线规则保底</option>
                    <option value="openai_compat">OpenAI 兼容协议</option>
                    <option value="gemini_rest">Gemini 原生 REST</option>
                  </select>

                  <button
                    type="button"
                    disabled={res.status === 'running'}
                    onClick={() => void runProbe(meta.key)}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-700 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Play className="h-3 w-3 text-amber-400" />
                    {res.status === 'running' ? '测试中...' : '连通测试'}
                  </button>
                </div>
              </div>

              {slot.provider !== 'offline' && (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 text-xs">
                  <div>
                    <label className="mb-1 block text-slate-400">Base URL</label>
                    <input
                      type="text"
                      value={slot.baseUrl}
                      onChange={(e) => updateSlot(meta.key, { baseUrl: e.target.value })}
                      placeholder="https://api.openai.com/v1"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">模型 ID</label>
                    <input
                      type="text"
                      value={slot.model}
                      onChange={(e) => updateSlot(meta.key, { model: e.target.value })}
                      placeholder="gpt-4o-mini / gemini-2.5-flash"
                      className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-slate-400">API Key（仅存本机）</label>
                    <div className="relative">
                      <input
                        type={showKey[meta.key] ? 'text' : 'password'}
                        value={slot.apiKey}
                        onChange={(e) => updateSlot(meta.key, { apiKey: e.target.value })}
                        placeholder="sk-... / AIza...（本地 Ollama 可留空）"
                        className="w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pr-9 pl-3 font-mono text-slate-100"
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((prev) => ({ ...prev, [meta.key]: !prev[meta.key] }))}
                        className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                        aria-label="切换密钥可见性"
                      >
                        {showKey[meta.key] ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Diagnostic Result Row */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs">
                <div className="flex items-start gap-2">
                  {res.status === 'ok' && <CheckCircle2 className="mt-0.5 h-4 w-4 text-emerald-400 shrink-0" />}
                  {res.status === 'warn' && <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-400 shrink-0" />}
                  {res.status === 'error' && <XCircle className="mt-0.5 h-4 w-4 text-rose-400 shrink-0" />}
                  {res.status === 'idle' && <Activity className="mt-0.5 h-4 w-4 text-slate-500 shrink-0" />}
                  <div>
                    <span
                      className={
                        res.status === 'ok'
                          ? 'font-medium text-emerald-300'
                          : res.status === 'error'
                          ? 'font-medium text-rose-300'
                          : res.status === 'warn'
                          ? 'font-medium text-amber-300'
                          : 'text-slate-400'
                      }
                    >
                      {res.summary}
                    </span>
                    {res.detail && <p className="mt-0.5 text-slate-400">{res.detail}</p>}
                  </div>
                </div>

                {res.checkedAt && (
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {res.httpStatus ? `HTTP ${res.httpStatus} · ` : ''}
                    {res.latencyMs !== undefined ? `${res.latencyMs}ms · ` : ''}
                    {res.checkedAt}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
