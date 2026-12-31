import React, { useEffect, useRef, useState } from 'react';
import {
  fromTiledJson,
  SkinPack,
  TiledMapJson,
  toTiledJson,
  UniversalMap,
  WorldPack,
} from '@airp/schema';
import { CanvasRenderer } from '@airp/engine';
import { Download, Layers, Upload } from 'lucide-react';

interface MapInspectorPanelProps {
  world: WorldPack;
  skin: SkinPack;
  selectedMapId: string;
  highlightTargetId?: string;
  onSelectMapId: (mapId: string) => void;
  onImportMap: (map: UniversalMap) => void;
}

export const MapInspectorPanel: React.FC<MapInspectorPanelProps> = ({
  world,
  skin,
  selectedMapId,
  highlightTargetId,
  onSelectMapId,
  onImportMap,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<CanvasRenderer | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [showCollision, setShowCollision] = useState(true);
  const [showWarps, setShowWarps] = useState(true);
  const [showAnchors, setShowAnchors] = useState(true);
  const [showHotspots, setShowHotspots] = useState(true);
  const [showStatefulTiles, setShowStatefulTiles] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const map = world.maps.find((m) => m.mapId === selectedMapId) || world.maps[0];

  useEffect(() => {
    rendererRef.current = new CanvasRenderer(skin);
  }, [skin]);

  useEffect(() => {
    if (!canvasRef.current || !rendererRef.current || !map) return;
    const stages: Record<string, number> = {};
    for (const st of world.statefulTiles) stages[st.id] = st.initialStage;

    rendererRef.current.render(canvasRef.current, {
      world,
      skin,
      map,
      player: { x: map.width / 2, y: map.height / 2, facing: 'down', animFrame: 0 },
      npcs: [],
      statefulTileStages: stages,
      hour: 12,
      weatherTag: world.calendar.weatherWeights[0]?.tag || 'clear',
      dt: 0,
      debugOverlay: {
        showCollision,
        showWarps,
        showAnchors,
        showHotspots,
        showStatefulTiles,
        highlightTargetId,
      },
    });
  }, [world, skin, map, showCollision, showWarps, showAnchors, showHotspots, showStatefulTiles, highlightTargetId]);

  const handleExportTiled = () => {
    if (!map) return;
    const tiled = toTiledJson(map);
    const blob = new Blob([JSON.stringify(tiled, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${map.mapId}.tmj`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setStatusMsg(`已导出 Tiled 地图：${map.mapId}.tmj`);
  };

  const handleImportTiled = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const raw = JSON.parse(text) as TiledMapJson;
      const baseName = file.name.replace(/\.(tmj|json)$/i, '');
      const imported = fromTiledJson(raw, {
        mapId: baseName,
        displayName: `${baseName} (Tiled)`,
      });
      onImportMap(imported);
      onSelectMapId(imported.mapId);
      setStatusMsg(`已无损导入 Tiled 地图「${imported.displayName}」(${imported.width}×${imported.height})`);
    } catch (err) {
      setStatusMsg(`导入失败：${String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const mapStateful = world.statefulTiles.filter((st) => st.mapId === map?.mapId);

  return (
    <div className="flex h-full flex-col lg:flex-row overflow-hidden">
      {/* Left Map List & Layer Toggles */}
      <div className="w-full lg:w-72 shrink-0 overflow-y-auto border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950/40 p-4 space-y-5">
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-medium text-slate-400">物理场景列表 (mapId)</h3>
            <span className="font-mono text-[11px] tabular-nums text-slate-500">{world.maps.length} 张</span>
          </div>
          <div className="space-y-1">
            {world.maps.map((m) => (
              <button
                key={m.mapId}
                type="button"
                onClick={() => onSelectMapId(m.mapId)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs transition ${
                  map?.mapId === m.mapId
                    ? 'bg-slate-800 text-white font-medium'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                }`}
              >
                <div className="min-w-0">
                  <div className="truncate">{m.displayName}</div>
                  <div className="font-mono text-[10px] text-slate-500">
                    {m.mapId} · {m.width}×{m.height}
                  </div>
                </div>
                <span className="text-[11px] text-slate-500">{m.indoor ? '室内' : '室外'}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="border-t border-slate-800 pt-4">
          <h3 className="mb-2.5 flex items-center gap-1.5 text-xs font-medium text-slate-400">
            <Layers className="h-3.5 w-3.5" />
            覆盖层检查开关
          </h3>
          <div className="space-y-2 text-xs text-slate-200">
            <label className="flex items-center justify-between cursor-pointer">
              <span>碰撞阻挡网格 (红)</span>
              <input type="checkbox" checked={showCollision} onChange={(e) => setShowCollision(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>传送点 Warps (蓝)</span>
              <input type="checkbox" checked={showWarps} onChange={(e) => setShowWarps(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>NPC 锚点 Anchors (绿)</span>
              <input type="checkbox" checked={showAnchors} onChange={(e) => setShowAnchors(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>交互热点 Hotspots (琥珀)</span>
              <input type="checkbox" checked={showHotspots} onChange={(e) => setShowHotspots(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>演进地块 StatefulTiles (紫)</span>
              <input type="checkbox" checked={showStatefulTiles} onChange={(e) => setShowStatefulTiles(e.target.checked)} />
            </label>
          </div>
        </div>

        <div className="border-t border-slate-800 pt-4 space-y-2">
          <h3 className="text-xs font-medium text-slate-400">Tiled (.tmj / .json) 双向桥接</h3>
          <input
            ref={fileInputRef}
            type="file"
            accept=".tmj,.json"
            className="hidden"
            onChange={handleImportTiled}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5 text-amber-400" />
            导入 Tiled 地图 (.tmj)
          </button>
          <button
            type="button"
            onClick={handleExportTiled}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            导出当前地图为 .tmj
          </button>
          {statusMsg && <p className="text-[11px] text-emerald-400">{statusMsg}</p>}
        </div>
      </div>

      {/* Right Visual Inspector + Metadata */}
      <div className="flex flex-1 flex-col overflow-hidden">
        <div className="relative flex-1 bg-slate-950">
          <canvas ref={canvasRef} className="pixel-canvas h-full w-full" />
        </div>

        {map && (
          <div className="grid grid-cols-1 gap-4 border-t border-slate-800 bg-slate-900/60 p-4 text-xs sm:grid-cols-3">
            <div>
              <div className="font-medium text-sky-400">传送点 Warps ({map.warps.length})</div>
              <ul className="mt-1 space-y-1 text-slate-300">
                {map.warps.length === 0 ? (
                  <li className="text-slate-500">无</li>
                ) : (
                  map.warps.map((w) => (
                    <li key={w.id} className={highlightTargetId === w.id ? 'text-amber-300 font-semibold' : ''}>
                      • {w.label || w.id} → <span className="font-mono">{w.targetMapId}</span> ({w.targetX},{w.targetY})
                      {w.lockCondition ? ' [条件门禁]' : ''}
                    </li>
                  ))
                )}
              </ul>
            </div>

            <div>
              <div className="font-medium text-amber-400">交互热点 Hotspots ({map.hotspots.length})</div>
              <ul className="mt-1 space-y-1 text-slate-300">
                {map.hotspots.length === 0 ? (
                  <li className="text-slate-500">无</li>
                ) : (
                  map.hotspots.map((h) => (
                    <li key={h.id} className={highlightTargetId === h.id ? 'text-amber-300 font-semibold' : ''}>
                      • {h.label} ({h.effect.kind} / {h.cooldown})
                    </li>
                  ))
                )}
              </ul>
            </div>

            <div>
              <div className="font-medium text-emerald-400">
                锚点 Anchors ({map.anchors.length}) · 演进地块 ({mapStateful.length})
              </div>
              <p className="mt-1 text-slate-300 leading-relaxed">
                标签覆盖：{Array.from(new Set(map.anchors.flatMap((a) => a.tags))).join(' · ') || '无'}
              </p>
              <p className="mt-1 font-mono text-[11px] text-slate-500">
                zoneId: {map.zoneId} · tileSize: {map.tileSize}px
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
