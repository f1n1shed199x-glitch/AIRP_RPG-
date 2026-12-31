import React, { useRef, useState } from 'react';
import { PublishConfig, SkinPack, ValidationReport, WorldPack } from '@airp/schema';
import {
  exportNativeWrapperZip,
  exportSingleFileHtml,
  exportStaticWebPwaZip,
} from '../exporter/gameExporter';
import { CheckCircle2, FileCode2, Globe, Package, ShieldAlert, Upload } from 'lucide-react';

interface ExportReleasePanelProps {
  world: WorldPack;
  skin: SkinPack;
  publishConfig: PublishConfig;
  validationReport: ValidationReport;
  onUpdatePublishConfig: (next: PublishConfig) => void;
  onOpenValidator: () => void;
}

export const ExportReleasePanel: React.FC<ExportReleasePanelProps> = ({
  world,
  skin,
  publishConfig,
  validationReport,
  onUpdatePublishConfig,
  onOpenValidator,
}) => {
  const [busyKind, setBusyKind] = useState<string | null>(null);
  const [lastExport, setLastExport] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);

  const handleUploadCover = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onUpdatePublishConfig({ ...publishConfig, coverDataUrl: String(reader.result || '') });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const runExport = async (kind: 'web_pwa' | 'singlefile' | 'native') => {
    if (!validationReport.valid) {
      setErrorMsg('PackValidator 存在阻断错误，请先前往体检面板修复后再发行。');
      return;
    }
    setBusyKind(kind);
    setErrorMsg(null);
    setLastExport(null);
    try {
      const res =
        kind === 'web_pwa'
          ? await exportStaticWebPwaZip(world, skin, publishConfig)
          : kind === 'singlefile'
          ? await exportSingleFileHtml(world, skin, publishConfig)
          : await exportNativeWrapperZip(world, skin, publishConfig);

      const kb = (res.bytes / 1024).toFixed(1);
      setLastExport(`导出成功：${res.filename}（${kb} KB），已注入洁净初始态（不含创作者存档与密钥）。`);
    } catch (err) {
      setErrorMsg(`打包导出失败：${String(err)}`);
    } finally {
      setBusyKind(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="text-lg font-semibold text-white">跨平台一键发行与封包导出器</h2>
        <p className="mt-1 text-xs text-slate-400">
          基于预构建独立 Player Runtime 模板注入当前 WorldPack、SkinPack 与发行配置，输出纯客户端零依赖完整游戏包。
        </p>
      </div>

      {/* Validator Gate */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 px-5 py-3.5 text-xs">
        <div className="flex items-center gap-2.5">
          {validationReport.valid ? (
            <>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span className="font-medium text-emerald-300">
                PackValidator 准入校验通过（0 错误 · {validationReport.warningCount} 建议）
              </span>
            </>
          ) : (
            <>
              <ShieldAlert className="h-4 w-4 text-rose-400" />
              <span className="font-medium text-rose-300">
                存在 {validationReport.errorCount} 项阻断错误，需先修复方可执行发行封包
              </span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={onOpenValidator}
          className="rounded-md border border-slate-700 px-3 py-1 text-slate-200 hover:bg-slate-800"
        >
          查看完整校验报告
        </button>
      </div>

      {/* Release Configuration */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 text-xs">
        <div className="space-y-3.5 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <h3 className="text-sm font-semibold text-white">发行元信息配置</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-slate-400">游戏发行名称</label>
              <input
                type="text"
                value={publishConfig.gameTitle}
                onChange={(e) => onUpdatePublishConfig({ ...publishConfig, gameTitle: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">PWA 桌面简称（≤12字）</label>
              <input
                type="text"
                maxLength={12}
                value={publishConfig.shortName}
                onChange={(e) => onUpdatePublishConfig({ ...publishConfig, shortName: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-slate-400">版本号</label>
              <input
                type="text"
                value={publishConfig.version}
                onChange={(e) => onUpdatePublishConfig({ ...publishConfig, version: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">主题色 (theme_color)</label>
              <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5">
                <input
                  type="color"
                  value={publishConfig.themeColor}
                  onChange={(e) => onUpdatePublishConfig({ ...publishConfig, themeColor: e.target.value })}
                  className="h-5 w-6 cursor-pointer bg-transparent"
                />
                <span className="font-mono text-slate-300">{publishConfig.themeColor}</span>
              </div>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-slate-400">开场扉页简介</label>
            <textarea
              rows={3}
              value={publishConfig.introText}
              onChange={(e) => onUpdatePublishConfig({ ...publishConfig, introText: e.target.value })}
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
            />
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-200">发行包锁定年表为「玩家沉浸视角」（隐藏未触发剧透）</span>
              <input
                type="checkbox"
                checked={publishConfig.lockChronicleToPlayerView}
                onChange={(e) =>
                  onUpdatePublishConfig({ ...publishConfig, lockChronicleToPlayerView: e.target.checked })
                }
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-slate-200">触屏设备自动启用虚拟摇杆与移动端安全区适配</span>
              <input
                type="checkbox"
                checked={publishConfig.enableTouchControlsAuto}
                onChange={(e) =>
                  onUpdatePublishConfig({ ...publishConfig, enableTouchControlsAuto: e.target.checked })
                }
              />
            </label>
          </div>
        </div>

        {/* Cover & Summary */}
        <div className="flex flex-col justify-between space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">启动封面预览</h3>
              <input ref={coverInputRef} type="file" accept="image/*" className="hidden" onChange={handleUploadCover} />
              <button
                type="button"
                onClick={() => coverInputRef.current?.click()}
                className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800"
              >
                <Upload className="h-3.5 w-3.5" />
                上传启动封面
              </button>
            </div>

            {publishConfig.coverDataUrl ? (
              <img
                src={publishConfig.coverDataUrl}
                alt={publishConfig.gameTitle}
                className="h-40 w-full rounded-lg border border-slate-800 object-cover"
              />
            ) : (
              <div
                className="flex h-40 w-full flex-col items-center justify-center rounded-lg border border-slate-800 text-center p-4"
                style={{ background: `linear-gradient(135deg, ${skin.palette.wallTop}, ${skin.palette.roof})` }}
              >
                <div className="text-lg font-bold text-white">{publishConfig.gameTitle}</div>
                <div className="mt-1 text-xs text-slate-200/80">
                  {world.genreTag} · {skin.pixelScale}px · {world.maps.length} 场景 · {world.characters.length} 角色
                </div>
              </div>
            )}
          </div>

          <div className="space-y-1 border-t border-slate-800 pt-3 text-slate-400 font-mono text-[11px]">
            <div>独立存档命名空间：airp_game_{world.id}</div>
            <div>封装内容：{world.maps.length} 张地图 · {world.characters.length} 人物卡 · {world.timelineEvents.length} 大事件</div>
            <div>洁净发行保障：自动剥离创作者本地存档与模型 API 密钥</div>
          </div>
        </div>
      </div>

      {lastExport && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
          {lastExport}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* 3 Export Targets */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div>
            <div className="flex items-center gap-2 text-sky-400">
              <Globe className="h-5 w-5" />
              <h3 className="text-sm font-semibold text-white">标准静态 Web + PWA</h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              输出含 index.html、manifest.json、sw.js、bundle/world.json、bundle/skin.json 与懒加载 assets/ 的 .zip，兼容任意子目录托管与手机安装离线畅玩。
            </p>
          </div>
          <button
            type="button"
            disabled={!validationReport.valid || busyKind !== null}
            onClick={() => void runExport('web_pwa')}
            className="mt-5 w-full rounded-lg bg-amber-500 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-40"
          >
            {busyKind === 'web_pwa' ? '正在打包 Web+PWA...' : '导出 Web + PWA (.zip)'}
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div>
            <div className="flex items-center gap-2 text-amber-400">
              <FileCode2 className="h-5 w-5" />
              <h3 className="text-sm font-semibold text-white">便携单文件自包含 HTML</h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              以预构建单文件运行时为基底，安全转义并内联全部资产至 window.__AIRP_BUNDLED_PROJECT__。无需服务器，电脑与手机双击 file:// 即开即玩。
            </p>
          </div>
          <button
            type="button"
            disabled={!validationReport.valid || busyKind !== null}
            onClick={() => void runExport('singlefile')}
            className="mt-5 w-full rounded-lg bg-slate-100 py-2.5 text-xs font-semibold text-slate-950 transition hover:bg-white disabled:opacity-40"
          >
            {busyKind === 'singlefile' ? '正在封装单文件 HTML...' : '导出便携单文件 (.html)'}
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-xl border border-slate-800 bg-slate-900/60 p-5">
          <div>
            <div className="flex items-center gap-2 text-indigo-400">
              <Package className="h-5 w-5" />
              <h3 className="text-sm font-semibold text-white">原生封装模板 (Tauri 2 + Capacitor)</h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-400">
              自动将静态游戏成品填入预配置的 Tauri 2（Win/macOS/Linux）与 Capacitor（Android/iOS）工程脚手架，下载即可编译原生安装包。
            </p>
          </div>
          <button
            type="button"
            disabled={!validationReport.valid || busyKind !== null}
            onClick={() => void runExport('native')}
            className="mt-5 w-full rounded-lg border border-slate-700 bg-slate-800 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-700 disabled:opacity-40"
          >
            {busyKind === 'native' ? '正在生成原生模板...' : '导出原生工程模板 (.zip)'}
          </button>
        </div>
      </div>
    </div>
  );
};
