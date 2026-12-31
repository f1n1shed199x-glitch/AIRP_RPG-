import React from 'react';
import { exportPackJsonSchemas, ValidationIssue, ValidationReport } from '@airp/schema';
import { AlertTriangle, CheckCircle2, Crosshair, Download, XCircle } from 'lucide-react';

interface ValidatorPanelProps {
  report: ValidationReport;
  onLocateIssue: (issue: ValidationIssue) => void;
}

export const ValidatorPanel: React.FC<ValidatorPanelProps> = ({ report, onLocateIssue }) => {
  const handleDownloadJsonSchema = () => {
    const schemas = exportPackJsonSchemas();
    const blob = new Blob([JSON.stringify(schemas, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'airp-packforge-schemas.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <h2 className="text-lg font-semibold text-white">PackValidator 资产完整性体检</h2>
          <p className="mt-1 text-xs text-slate-400">
            基于 @airp/schema 校验悬空 Warp、缺失 anchorTag、无效角色/道具引用及 SkinPack 资产键名约定。
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadJsonSchema}
          className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5 text-amber-400" />
          导出 PackForge 标准 JSON Schema
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
          <div className="text-xs text-slate-400">发行准入状态</div>
          <div className="mt-1.5 flex items-center gap-2 text-base font-semibold">
            {report.valid ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                <span className="text-emerald-400">校验通过 · 可一键打包发行</span>
              </>
            ) : (
              <>
                <XCircle className="h-4 w-4 text-rose-400" />
                <span className="text-rose-400">存在阻断错误 · 需先修复</span>
              </>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
          <div className="text-xs text-slate-400">阻断错误 (Errors)</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-white">
            {report.errorCount}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-900/60 p-4">
          <div className="text-xs text-slate-400">优化建议 (Warnings)</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-white">
            {report.warningCount}
          </div>
        </div>
      </div>

      {/* Issue Table */}
      {report.issues.length === 0 ? (
        <div className="rounded-lg border border-slate-800 bg-slate-900/40 px-6 py-10 text-center">
          <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-400" />
          <h3 className="mt-3 text-sm font-semibold text-white">零错误 · 零警告</h3>
          <p className="mt-1 text-xs text-slate-400">
            全部地图网格、传送点、NPC 日程锚点、大事件引用与皮肤资产键均符合 @airp/schema 契约。
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-900/80 text-slate-400">
              <tr>
                <th className="px-4 py-3 font-medium">级别</th>
                <th className="px-4 py-3 font-medium">代码 / 路径</th>
                <th className="px-4 py-3 font-medium">问题描述与修复建议</th>
                <th className="px-4 py-3 text-right font-medium">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 bg-slate-950/40">
              {report.issues.map((issue) => (
                <tr key={issue.id} className="hover:bg-slate-900/60">
                  <td className="px-4 py-3 whitespace-nowrap">
                    {issue.severity === 'error' ? (
                      <span className="inline-flex items-center gap-1 font-medium text-rose-400">
                        <XCircle className="h-3.5 w-3.5" /> 错误
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-medium text-amber-400">
                        <AlertTriangle className="h-3.5 w-3.5" /> 警告
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-300">
                    <div>{issue.code}</div>
                    <div className="text-[11px] text-slate-500">{issue.path}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-slate-100">{issue.message}</div>
                    <div className="mt-0.5 text-slate-400">{issue.suggestion}</div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => onLocateIssue(issue)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
                    >
                      <Crosshair className="h-3 w-3 text-amber-400" />
                      高亮定位
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
