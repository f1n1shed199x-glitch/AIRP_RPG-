import React from 'react';
import { DayRolloverReport } from '@airp/schema';
import { Sunrise } from 'lucide-react';

interface DaySummaryModalProps {
  report: DayRolloverReport;
  onContinue: () => void;
}

const REASON_LABEL: Record<DayRolloverReport['reason'], string> = {
  rest_hotspot: '在休息处安寝跨日',
  hud_sleep: '通过快捷休眠结束今日',
  force_rollover: '夜深自动结算并迎向次日',
};

export const DaySummaryModal: React.FC<DaySummaryModalProps> = ({ report, onContinue }) => {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-lg rounded-xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 px-6 py-4">
          <div className="flex items-center gap-3">
            <Sunrise className="h-5 w-5 text-amber-400" />
            <div>
              <h2 className="text-base font-semibold text-white">日终结算 · 第 {report.fromDay} 日 → 第 {report.toDay} 日</h2>
              <p className="text-xs text-slate-400">
                {report.cycleName} · {report.weekday} · 今日天象：{report.weatherLabel}
              </p>
            </div>
          </div>
          <span className="text-xs text-slate-400">{REASON_LABEL[report.reason]}</span>
        </div>

        <div className="max-h-[58vh] space-y-4 overflow-y-auto px-6 py-5 text-sm">
          {report.chronicleUpdates.length > 0 && (
            <div>
              <h3 className="mb-1.5 text-xs font-medium text-amber-400">大事件与编年史动态</h3>
              <ul className="space-y-1 text-slate-200">
                {report.chronicleUpdates.map((item, idx) => (
                  <li key={idx} className="leading-relaxed">• {item}</li>
                ))}
              </ul>
            </div>
          )}

          {report.evolvedTiles.length > 0 && (
            <div>
              <h3 className="mb-1.5 text-xs font-medium text-emerald-400">地块与工位演进</h3>
              <ul className="space-y-1 text-slate-200">
                {report.evolvedTiles.map((item, idx) => (
                  <li key={idx}>• {item}</li>
                ))}
              </ul>
            </div>
          )}

          {report.mailDelivered.length > 0 && (
            <div>
              <h3 className="mb-1.5 text-xs font-medium text-sky-400">清晨新到信件与包裹</h3>
              <ul className="space-y-1 text-slate-200">
                {report.mailDelivered.map((item, idx) => (
                  <li key={idx}>• {item}</li>
                ))}
              </ul>
            </div>
          )}

          {report.resourceChanges.length > 0 && (
            <div>
              <h3 className="mb-1.5 text-xs font-medium text-slate-400">数值刷新与变动</h3>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 tabular-nums text-xs text-slate-200">
                {report.resourceChanges.map((rc) => (
                  <span key={rc.id}>
                    {rc.name}：{rc.delta > 0 ? `+${rc.delta}` : rc.delta}（当前 {rc.value}）
                  </span>
                ))}
              </div>
            </div>
          )}

          {report.evolvedTiles.length === 0 &&
            report.mailDelivered.length === 0 &&
            report.chronicleUpdates.length === 0 && (
              <p className="text-slate-400">一夜安宁，清晨的微风拂过熟悉的地方，日常体力与容器已刷新，进度已自动存档。</p>
            )}
        </div>

        <div className="flex items-center justify-between border-t border-slate-800 px-6 py-3.5">
          <span className="text-xs text-slate-400">已自动保存至本机独立存档</span>
          <button
            type="button"
            onClick={onContinue}
            className="rounded-lg bg-amber-500 px-5 py-2 text-sm font-semibold text-slate-950 transition hover:bg-amber-400 whitespace-nowrap shrink-0"
          >
            开启第 {report.toDay} 日
          </button>
        </div>
      </div>
    </div>
  );
};
