import React, { useEffect, useRef, useState } from 'react';
import { LLMConfig, ValidationIssue, ValidationReport } from '@airp/schema';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Crosshair,
  FilePlus2,
  FolderKanban,
  Image as ImageIcon,
  ShieldCheck,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  deleteStudioBlobAsset,
  deleteStudioProject,
  imageBitmapCache,
  listProjectBlobAssets,
  putStudioBlobAsset,
  StudioBlobAssetRecord,
  StudioProjectRecord,
} from '../db/studioDb';

export type WorkbenchPane = 'projects' | 'assets' | 'validator' | 'byok';

interface LeftFourInOneWorkbenchProps {
  activeProjectKey: string;
  currentWorldId: string;
  savedProjects: StudioProjectRecord[];
  validationReport: ValidationReport;
  llmConfig: LLMConfig;
  onSwitchSample: (which: 'blackreef' | 'oakbrook' | 'greytower') => void;
  onCreateBlank: () => void;
  onLoadSavedProject: (rec: StudioProjectRecord) => void;
  onRefreshSavedProjects: () => void;
  onBindBlobToSkin: (assetKey: string, dataUrl: string) => void;
  onLocateIssue: (issue: ValidationIssue) => void;
  onOpenByokPage: () => void;
  onOpenValidatorPage: () => void;
}

const BitmapThumb: React.FC<{ record: StudioBlobAssetRecord }> = ({ record }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    void imageBitmapCache.getOrDecode(record).then((bmp) => {
      if (cancelled || !bmp || !canvasRef.current) return;
      const ctx = canvasRef.current.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, 36, 36);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(bmp, 0, 0, 36, 36);
    });
    return () => {
      cancelled = true;
    };
  }, [record]);

  return (
    <canvas
      ref={canvasRef}
      width={36}
      height={36}
      className="pixel-canvas h-9 w-9 shrink-0 rounded border border-slate-700 bg-slate-900"
    />
  );
};

export const LeftFourInOneWorkbench: React.FC<LeftFourInOneWorkbenchProps> = ({
  activeProjectKey,
  currentWorldId,
  savedProjects,
  validationReport,
  llmConfig,
  onSwitchSample,
  onCreateBlank,
  onLoadSavedProject,
  onRefreshSavedProjects,
  onBindBlobToSkin,
  onLocateIssue,
  onOpenByokPage,
  onOpenValidatorPage,
}) => {
  const [pane, setPane] = useState<WorkbenchPane>('projects');
  const [blobAssets, setBlobAssets] = useState<StudioBlobAssetRecord[]>([]);
  const [assetKeyInput, setAssetKeyInput] = useState('tileset:grass');
  const [cacheStats, setCacheStats] = useState(() => imageBitmapCache.getStats());
  const [assetMsg, setAssetMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const reloadAssets = async () => {
    const list = await listProjectBlobAssets(currentWorldId);
    setBlobAssets(list);
    setCacheStats(imageBitmapCache.getStats());
  };

  useEffect(() => {
    void reloadAssets();
  }, [currentWorldId, pane]);

  const handleUploadBlob = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !assetKeyInput.trim()) return;
    try {
      const key = assetKeyInput.trim();
      const { record, dataUrl } = await putStudioBlobAsset(currentWorldId, key, file, file.name);
      onBindBlobToSkin(key, dataUrl);
      await reloadAssets();
      setAssetMsg(`已存入 Blob (${record.width}×${record.height}) 并解码 ImageBitmap`);
      setTimeout(() => setAssetMsg(null), 3000);
    } finally {
      e.target.value = '';
    }
  };

  const handleClearBitmapCache = () => {
    imageBitmapCache.clear();
    setCacheStats(imageBitmapCache.getStats());
    setAssetMsg('已释放全部 GPU ImageBitmap 缓存');
    setTimeout(() => setAssetMsg(null), 2400);
  };

  return (
    <div className="flex flex-col border-b border-slate-800">
      {/* 4-in-1 Workbench Segmented Selector */}
      <div className="grid grid-cols-4 gap-1 border-b border-slate-800/80 bg-slate-950 p-2 text-[11px]">
        {(
          [
            { id: 'projects', label: '项目', icon: FolderKanban },
            { id: 'assets', label: '资产', icon: ImageIcon },
            { id: 'validator', label: '体检', icon: ShieldCheck },
            { id: 'byok', label: '模型', icon: Cpu },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = pane === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPane(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 rounded-md py-1.5 transition ${
                active
                  ? 'bg-slate-800 text-amber-400 font-medium'
                  : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span className="whitespace-nowrap">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Active Workbench Pane Content */}
      <div className="max-h-64 overflow-y-auto p-3.5 text-xs">
        {pane === 'projects' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>内置三题材示例</span>
              <button
                type="button"
                onClick={onCreateBlank}
                className="flex items-center gap-1 text-slate-300 hover:text-amber-400"
              >
                <FilePlus2 className="h-3 w-3" />
                空白
              </button>
            </div>

            <button
              type="button"
              onClick={() => onSwitchSample('blackreef')}
              className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                activeProjectKey === 'blackreef'
                  ? 'border-amber-500/70 bg-slate-900 text-white'
                  : 'border-slate-800/80 bg-slate-950 text-slate-300 hover:bg-slate-900/60'
              }`}
            >
              <div className="font-semibold">《黑礁庄园：七声潮钟》</div>
              <div className="mt-0.5 text-[11px] text-amber-300/80">孤岛推理 · 证物/窥镜/回溯</div>
            </button>

            <button
              type="button"
              onClick={() => onSwitchSample('oakbrook')}
              className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                activeProjectKey === 'oakbrook'
                  ? 'border-amber-500/60 bg-slate-900 text-white'
                  : 'border-slate-800/80 bg-slate-950 text-slate-300 hover:bg-slate-900/60'
              }`}
            >
              <div className="font-semibold">《橡木溪谷》</div>
              <div className="mt-0.5 text-[11px] text-slate-400">田园生活 · 16px 像素</div>
            </button>

            <button
              type="button"
              onClick={() => onSwitchSample('greytower')}
              className={`w-full rounded-lg border px-2.5 py-2 text-left transition ${
                activeProjectKey === 'greytower'
                  ? 'border-indigo-400/60 bg-slate-900 text-white'
                  : 'border-slate-800/80 bg-slate-950 text-slate-300 hover:bg-slate-900/60'
              }`}
            >
              <div className="font-semibold">《灰塔学院》</div>
              <div className="mt-0.5 text-[11px] text-slate-400">奇幻魔法 · 32px 高清像素</div>
            </button>

            {savedProjects.length > 0 && (
              <div className="pt-1.5 space-y-1">
                <div className="text-[11px] text-slate-500">Dexie 本机工程 ({savedProjects.length})</div>
                {savedProjects.map((sp) => (
                  <div
                    key={sp.id}
                    className={`flex items-center justify-between gap-1 rounded px-2 py-1 ${
                      activeProjectKey === sp.id ? 'bg-slate-800 text-amber-300' : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onLoadSavedProject(sp)}
                      className="truncate text-left flex-1"
                    >
                      {sp.name}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteStudioProject(sp.id);
                        onRefreshSavedProjects();
                      }}
                      className="text-slate-500 hover:text-rose-400"
                      title="删除本机工程"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {pane === 'assets' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
              <span>Blob 库 ({blobAssets.length}) · 位图缓存 {cacheStats.count}</span>
              <button
                type="button"
                onClick={handleClearBitmapCache}
                className="text-slate-400 hover:text-amber-400"
                title="释放 ImageBitmap 显存缓存"
              >
                清缓存
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={assetKeyInput}
                onChange={(e) => setAssetKeyInput(e.target.value)}
                placeholder="tileset:grass / char:id"
                className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-[11px] text-slate-100"
              />
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/webp,image/jpeg"
                className="hidden"
                onChange={handleUploadBlob}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] font-medium text-white hover:bg-slate-700 shrink-0"
              >
                <Upload className="h-3 w-3 text-amber-400" />
                上传
              </button>
            </div>

            {assetMsg && <p className="text-[11px] text-emerald-400">{assetMsg}</p>}

            {blobAssets.length === 0 ? (
              <p className="text-[11px] leading-relaxed text-slate-500">
                暂无 Blob 资产。上传 PNG/WebP 将直接持久化至 Dexie Blob 表并缓存为 ImageBitmap。
              </p>
            ) : (
              <div className="space-y-1.5">
                {blobAssets.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between gap-2 rounded border border-slate-800 bg-slate-900/60 p-1.5"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <BitmapThumb record={a} />
                      <div className="min-w-0">
                        <div className="truncate font-mono text-[11px] text-slate-200">{a.assetKey}</div>
                        <div className="font-mono text-[10px] tabular-nums text-slate-500">
                          {a.width}×{a.height} · {(a.byteSize / 1024).toFixed(1)}KB
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteStudioBlobAsset(a.id);
                        await reloadAssets();
                      }}
                      className="text-slate-500 hover:text-rose-400 shrink-0"
                      title="删除资产"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {pane === 'validator' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-medium">
                {validationReport.valid ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="text-emerald-300">契约校验通过</span>
                  </>
                ) : (
                  <>
                    <XCircle className="h-3.5 w-3.5 text-rose-400" />
                    <span className="text-rose-300">{validationReport.errorCount} 项错误</span>
                  </>
                )}
              </span>
              <button
                type="button"
                onClick={onOpenValidatorPage}
                className="text-[11px] text-amber-400 hover:underline"
              >
                详细报告
              </button>
            </div>

            {validationReport.issues.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                0 错误 · 0 警告。全部地图、锚点与皮肤资产键均已通过 PackValidator。
              </p>
            ) : (
              <div className="space-y-1.5">
                {validationReport.issues.slice(0, 6).map((issue) => (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => onLocateIssue(issue)}
                    className="flex w-full items-start gap-2 rounded border border-slate-800 bg-slate-900/50 p-2 text-left hover:border-slate-700"
                  >
                    {issue.severity === 'error' ? (
                      <XCircle className="mt-0.5 h-3.5 w-3.5 text-rose-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 text-amber-400 shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[10px] text-slate-300">{issue.code}</div>
                      <div className="line-clamp-2 text-[11px] text-slate-400">{issue.message}</div>
                    </div>
                    <Crosshair className="mt-0.5 h-3 w-3 text-slate-500 shrink-0" />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {pane === 'byok' && (
          <div className="space-y-2.5">
            <div className="text-[11px] text-slate-400">三档 BYOK 模型路由状态</div>
            {(
              [
                { k: 'reasoning', name: '高推理槽' },
                { k: 'balanced', name: '均衡槽' },
                { k: 'fast', name: '极速轻量槽' },
              ] as const
            ).map((row) => {
              const slot = llmConfig[row.k];
              return (
                <div
                  key={row.k}
                  className="flex items-center justify-between rounded border border-slate-800 bg-slate-900/60 px-2.5 py-1.5"
                >
                  <span className="text-slate-300">{row.name}</span>
                  <span className="font-mono text-[10px] text-slate-400 truncate max-w-[115px]">
                    {slot.provider === 'offline' ? '离线规则保底' : slot.model}
                  </span>
                </div>
              );
            })}
            <button
              type="button"
              onClick={onOpenByokPage}
              className="w-full rounded-lg bg-slate-800 py-1.5 text-xs font-medium text-amber-300 hover:bg-slate-700"
            >
              打开 BYOK 设置与连通诊断
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
