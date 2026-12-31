import React, { useState } from 'react';
import { PublishConfig, SkinPack, WorldPack } from '@airp/schema';
import { PlayerApp } from '@airp/player';
import { Monitor, RotateCcw, Smartphone } from 'lucide-react';

interface LivePlaytestPanelProps {
  world: WorldPack;
  skin: SkinPack;
  publishConfig: PublishConfig;
}

export const LivePlaytestPanel: React.FC<LivePlaytestPanelProps> = ({
  world,
  skin,
  publishConfig,
}) => {
  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [instanceKey, setInstanceKey] = useState(1);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-950">
      {/* Compact Playtest Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900/70 px-4 py-2 text-xs">
        <div className="flex items-center gap-3 text-slate-300">
          <span className="font-medium text-white">内嵌实时试玩窗口</span>
          <span className="text-slate-600">·</span>
          <span className="text-slate-400">
            WASD/方向键移动 · E/空格互动 · 1-6 切换快捷栏 · F 使用道具/咒语
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg bg-slate-950 p-0.5 border border-slate-800">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 transition ${
                viewport === 'desktop' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              桌面视口
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 transition ${
                viewport === 'mobile' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              移动端触控视口
            </button>
          </div>

          <button
            type="button"
            onClick={() => setInstanceKey((k) => k + 1)}
            className="flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1 text-slate-200 hover:bg-slate-800 whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重载初始态
          </button>
        </div>
      </div>

      {/* Canvas Container */}
      <div className="flex flex-1 items-center justify-center overflow-hidden bg-slate-950 p-0 sm:p-2">
        <div
          className={`relative overflow-hidden transition-all duration-200 ${
            viewport === 'mobile'
              ? 'h-[min(780px,100%)] w-[390px] rounded-2xl border border-slate-700 shadow-2xl'
              : 'h-full w-full rounded-lg border border-slate-800/80'
          }`}
        >
          <PlayerApp
            key={`${world.id}_${skin.id}_${instanceKey}`}
            worldPack={world}
            skinPack={skin}
            publishConfig={{ ...publishConfig, lockChronicleToPlayerView: false }}
            forceTouchControls={viewport === 'mobile'}
            embeddedInStudio
          />
        </div>
      </div>
    </div>
  );
};
