import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AcousticZone,
  Anchor,
  fromTiledJson,
  Hotspot,
  SkinPack,
  TiledMapJson,
  toTiledJson,
  UniversalMap,
  Warp,
  WorldPack,
} from '@airp/schema';
import { CanvasRenderer } from '@airp/engine';
import {
  DoorOpen,
  Download,
  Layers,
  MapPin,
  MousePointer2,
  Paintbrush,
  Sparkles,
  Trash2,
  Upload,
  VolumeX,
} from 'lucide-react';
import { EditCommandDraft } from '../commands/editCommands';

type MapTool = 'select' | 'collision' | 'warp' | 'hotspot' | 'anchor' | 'acoustic';

type SelectedEntity =
  | null
  | { kind: 'warp'; id: string }
  | { kind: 'hotspot'; id: string }
  | { kind: 'anchor'; id: string }
  | { kind: 'acoustic'; id: string };

interface MapInspectorPanelProps {
  world: WorldPack;
  skin: SkinPack;
  selectedMapId: string;
  highlightTargetId?: string;
  onSelectMapId: (mapId: string) => void;
  onImportMap: (map: UniversalMap) => void;
  onDispatchCommand: (draft: EditCommandDraft) => void;
}

export const MapInspectorPanel: React.FC<MapInspectorPanelProps> = ({
  world,
  skin,
  selectedMapId,
  highlightTargetId,
  onSelectMapId,
  onImportMap,
  onDispatchCommand,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<CanvasRenderer | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [tool, setTool] = useState<MapTool>('select');
  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity>(null);
  const [showCollision, setShowCollision] = useState(true);
  const [showWarps, setShowWarps] = useState(true);
  const [showAnchors, setShowAnchors] = useState(true);
  const [showHotspots, setShowHotspots] = useState(true);
  const [showStatefulTiles, setShowStatefulTiles] = useState(true);
  const [showAcousticZones, setShowAcousticZones] = useState(true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Batch collision drag state
  const dragPaintVal = useRef<0 | 1 | null>(null);
  const pendingChanges = useRef<Map<string, { x: number; y: number; value: 0 | 1 }>>(new Map());
  const [draftCollision, setDraftCollision] = useState<number[] | null>(null);

  // Inline property form state
  const [formDraft, setFormDraft] = useState<Record<string, unknown>>({});

  const baseMap = world.maps.find((m) => m.mapId === selectedMapId) || world.maps[0];
  const renderMap = useMemo<UniversalMap | undefined>(() => {
    if (!baseMap) return undefined;
    if (!draftCollision) return baseMap;
    return { ...baseMap, collision: draftCollision };
  }, [baseMap, draftCollision]);

  // Reset selection when switching maps
  useEffect(() => {
    setSelectedEntity(null);
    setDraftCollision(null);
  }, [selectedMapId]);

  // Sync form draft when selected entity changes
  useEffect(() => {
    if (!baseMap || !selectedEntity) {
      setFormDraft({});
      return;
    }
    if (selectedEntity.kind === 'warp') {
      const w = baseMap.warps.find((x) => x.id === selectedEntity.id);
      if (w) {
        setFormDraft({
          label: w.label || '',
          targetMapId: w.targetMapId,
          targetX: w.targetX,
          targetY: w.targetY,
          trigger: w.trigger,
          lockFlag: w.lockCondition?.flag || '',
          lockedMessage: w.lockedMessage || '',
        });
      }
    } else if (selectedEntity.kind === 'hotspot') {
      const h = baseMap.hotspots.find((x) => x.id === selectedEntity.id);
      if (h) {
        setFormDraft({
          label: h.label,
          effectKind: h.effect.kind,
          effectTitle: h.effect.title,
          effectText: h.effect.text || '',
          grantEvidenceId: h.effect.grantEvidenceIds?.[0] || '',
          cooldown: h.cooldown,
        });
      }
    } else if (selectedEntity.kind === 'anchor') {
      const a = baseMap.anchors.find((x) => x.id === selectedEntity.id);
      if (a) {
        setFormDraft({
          facing: a.facing,
          tagsText: a.tags.join(', '),
          groupId: a.groupId || '',
        });
      }
    } else if (selectedEntity.kind === 'acoustic') {
      const z = (baseMap.acousticZones || []).find((x) => x.id === selectedEntity.id);
      if (z) {
        setFormDraft({
          label: z.label,
          x: z.x,
          y: z.y,
          width: z.width,
          height: z.height,
        });
      }
    }
  }, [baseMap, selectedEntity]);

  useEffect(() => {
    rendererRef.current = new CanvasRenderer(skin);
  }, [skin]);

  useEffect(() => {
    if (!canvasRef.current || !rendererRef.current || !renderMap) return;
    const stages: Record<string, number> = {};
    for (const st of world.statefulTiles) stages[st.id] = st.initialStage;

    rendererRef.current.render(canvasRef.current, {
      world,
      skin,
      map: renderMap,
      player: { x: renderMap.width / 2, y: renderMap.height / 2, facing: 'down', animFrame: 0 },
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
        showAcousticZones,
        highlightTargetId: selectedEntity?.id || highlightTargetId,
      },
    });
  }, [
    world,
    skin,
    renderMap,
    showCollision,
    showWarps,
    showAnchors,
    showHotspots,
    showStatefulTiles,
    showAcousticZones,
    highlightTargetId,
    selectedEntity,
  ]);

  const getTileFromEvent = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current || !baseMap) return null;
    return CanvasRenderer.screenToTile(
      canvasRef.current,
      baseMap,
      skin,
      { x: baseMap.width / 2, y: baseMap.height / 2 },
      e.clientX,
      e.clientY,
      true
    );
  };

  const paintCollisionAt = (tx: number, ty: number, val: 0 | 1) => {
    if (!baseMap) return;
    pendingChanges.current.set(`${tx},${ty}`, { x: tx, y: ty, value: val });
    setDraftCollision((prev) => {
      const next = prev ? [...prev] : [...baseMap.collision];
      next[ty * baseMap.width + tx] = val;
      return next;
    });
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const tile = getTileFromEvent(e);
    if (!tile || !baseMap) return;

    if (tool === 'collision') {
      const cur = baseMap.collision[tile.y * baseMap.width + tile.x];
      const nextVal: 0 | 1 = cur === 1 ? 0 : 1;
      dragPaintVal.current = nextVal;
      pendingChanges.current.clear();
      paintCollisionAt(tile.x, tile.y, nextVal);
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (tool === 'select') {
      const hitWarp = baseMap.warps.find((w) => tile.x >= w.x && tile.x < w.x + w.width && tile.y >= w.y && tile.y < w.y + w.height);
      if (hitWarp) {
        setSelectedEntity({ kind: 'warp', id: hitWarp.id });
        return;
      }
      const hitHotspot = baseMap.hotspots.find((h) => tile.x >= h.x && tile.x < h.x + h.width && tile.y >= h.y && tile.y < h.y + h.height);
      if (hitHotspot) {
        setSelectedEntity({ kind: 'hotspot', id: hitHotspot.id });
        return;
      }
      const hitAnchor = baseMap.anchors.find((a) => a.x === tile.x && a.y === tile.y);
      if (hitAnchor) {
        setSelectedEntity({ kind: 'anchor', id: hitAnchor.id });
        return;
      }
      const hitZone = (baseMap.acousticZones || []).find(
        (z) => tile.x >= z.x && tile.x < z.x + z.width && tile.y >= z.y && tile.y < z.y + z.height
      );
      if (hitZone) {
        setSelectedEntity({ kind: 'acoustic', id: hitZone.id });
        return;
      }
      setSelectedEntity(null);
      return;
    }

    const stamp = Date.now().toString(36);
    if (tool === 'warp') {
      const otherMap = world.maps.find((m) => m.mapId !== baseMap.mapId) || baseMap;
      const newWarp: Warp = {
        id: `warp_${stamp}`,
        x: tile.x,
        y: tile.y,
        width: 1,
        height: 1,
        targetMapId: otherMap.mapId,
        targetX: Math.min(otherMap.width - 2, Math.max(1, Math.floor(otherMap.width / 2))),
        targetY: Math.min(otherMap.height - 2, Math.max(1, Math.floor(otherMap.height / 2))),
        targetFacing: 'down',
        trigger: 'interact',
        label: `通往${otherMap.displayName}`,
      };
      onDispatchCommand({
        author: 'user',
        reason: `放置传送点 (${tile.x},${tile.y})`,
        ops: [{ type: 'upsert_warp', mapId: baseMap.mapId, warp: newWarp }],
      });
      setSelectedEntity({ kind: 'warp', id: newWarp.id });
      setTool('select');
      return;
    }

    if (tool === 'hotspot') {
      const newHs: Hotspot = {
        id: `hs_${stamp}`,
        x: tile.x,
        y: tile.y,
        width: 1,
        height: 1,
        label: '可调查物件',
        trigger: 'interact',
        cooldown: 'once',
        effect: {
          kind: 'story_trigger',
          title: '发现线索',
          text: '你仔细观察了这里，似乎有些不寻常的痕迹。',
        },
      };
      onDispatchCommand({
        author: 'user',
        reason: `放置热点 (${tile.x},${tile.y})`,
        ops: [{ type: 'upsert_hotspot', mapId: baseMap.mapId, hotspot: newHs }],
      });
      setSelectedEntity({ kind: 'hotspot', id: newHs.id });
      setTool('select');
      return;
    }

    if (tool === 'anchor') {
      const newAnchor: Anchor = {
        id: `anchor_${stamp}`,
        x: tile.x,
        y: tile.y,
        facing: 'down',
        tags: ['idle'],
      };
      onDispatchCommand({
        author: 'user',
        reason: `放置锚点 (${tile.x},${tile.y})`,
        ops: [{ type: 'upsert_anchor', mapId: baseMap.mapId, anchor: newAnchor }],
      });
      setSelectedEntity({ kind: 'anchor', id: newAnchor.id });
      setTool('select');
      return;
    }

    if (tool === 'acoustic') {
      const zone: AcousticZone = {
        id: `ac_${stamp}`,
        label: '隔音区',
        x: tile.x,
        y: tile.y,
        width: Math.min(4, baseMap.width - tile.x),
        height: Math.min(4, baseMap.height - tile.y),
      };
      onDispatchCommand({
        author: 'user',
        reason: `放置隔音区 (${tile.x},${tile.y})`,
        ops: [{ type: 'upsert_acoustic_zone', mapId: baseMap.mapId, zone }],
      });
      setSelectedEntity({ kind: 'acoustic', id: zone.id });
      setTool('select');
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (tool !== 'collision' || dragPaintVal.current === null) return;
    const tile = getTileFromEvent(e);
    if (!tile) return;
    paintCollisionAt(tile.x, tile.y, dragPaintVal.current);
  };

  const handleCanvasPointerUp = () => {
    if (tool !== 'collision' || dragPaintVal.current === null || !baseMap) return;
    const changes = Array.from(pendingChanges.current.values());
    dragPaintVal.current = null;
    pendingChanges.current.clear();
    setDraftCollision(null);
    if (changes.length > 0) {
      onDispatchCommand({
        author: 'user',
        reason: `绘制碰撞 (${changes.length} 格)`,
        ops: [{ type: 'set_tile_collision', mapId: baseMap.mapId, changes }],
      });
    }
  };

  const handleSaveEntity = () => {
    if (!baseMap || !selectedEntity) return;
    if (selectedEntity.kind === 'warp') {
      const existing = baseMap.warps.find((x) => x.id === selectedEntity.id);
      if (!existing) return;
      const lockFlag = String(formDraft.lockFlag || '').trim();
      const nextCond = { ...(existing.lockCondition || {}) };
      if (lockFlag) nextCond.flag = lockFlag;
      else delete nextCond.flag;
      const updated: Warp = {
        ...existing,
        label: String(formDraft.label || '').trim() || undefined,
        targetMapId: String(formDraft.targetMapId || existing.targetMapId),
        targetX: Number(formDraft.targetX) || 0,
        targetY: Number(formDraft.targetY) || 0,
        trigger: (formDraft.trigger === 'step' ? 'step' : 'interact'),
        lockCondition: Object.keys(nextCond).length > 0 ? nextCond : undefined,
        lockedMessage: String(formDraft.lockedMessage || '').trim() || undefined,
      };
      onDispatchCommand({
        author: 'user',
        reason: `编辑传送点「${updated.label || updated.id}」`,
        ops: [{ type: 'upsert_warp', mapId: baseMap.mapId, warp: updated }],
      });
    } else if (selectedEntity.kind === 'hotspot') {
      const existing = baseMap.hotspots.find((x) => x.id === selectedEntity.id);
      if (!existing) return;
      const evId = String(formDraft.grantEvidenceId || '').trim();
      const restEvIds = (existing.effect.grantEvidenceIds || []).slice(1).filter((id) => id !== evId);
      const nextEvIds = evId ? [evId, ...restEvIds] : restEvIds;
      const updated: Hotspot = {
        ...existing,
        label: String(formDraft.label || existing.label),
        cooldown: (formDraft.cooldown === 'daily' || formDraft.cooldown === 'none' ? formDraft.cooldown : 'once'),
        effect: {
          ...existing.effect,
          kind: (formDraft.effectKind as Hotspot['effect']['kind']) || existing.effect.kind,
          title: String(formDraft.effectTitle || existing.effect.title),
          text: String(formDraft.effectText || ''),
          grantEvidenceIds: nextEvIds.length > 0 ? nextEvIds : undefined,
        },
      };
      onDispatchCommand({
        author: 'user',
        reason: `编辑热点「${updated.label}」`,
        ops: [{ type: 'upsert_hotspot', mapId: baseMap.mapId, hotspot: updated }],
      });
    } else if (selectedEntity.kind === 'anchor') {
      const existing = baseMap.anchors.find((x) => x.id === selectedEntity.id);
      if (!existing) return;
      const tags = String(formDraft.tagsText || '')
        .split(/[,，]/)
        .map((s) => s.trim())
        .filter(Boolean);
      const updated: Anchor = {
        ...existing,
        facing: (formDraft.facing as Anchor['facing']) || existing.facing,
        tags: tags.length ? tags : ['idle'],
        groupId: String(formDraft.groupId || '').trim() || undefined,
      };
      onDispatchCommand({
        author: 'user',
        reason: `编辑锚点「${updated.id}」`,
        ops: [{ type: 'upsert_anchor', mapId: baseMap.mapId, anchor: updated }],
      });
    } else if (selectedEntity.kind === 'acoustic') {
      const existing = (baseMap.acousticZones || []).find((x) => x.id === selectedEntity.id);
      if (!existing) return;
      const updated: AcousticZone = {
        ...existing,
        label: String(formDraft.label || existing.label),
        x: Math.max(0, Number(formDraft.x) || 0),
        y: Math.max(0, Number(formDraft.y) || 0),
        width: Math.max(1, Number(formDraft.width) || 1),
        height: Math.max(1, Number(formDraft.height) || 1),
      };
      onDispatchCommand({
        author: 'user',
        reason: `编辑隔音区「${updated.label}」`,
        ops: [{ type: 'upsert_acoustic_zone', mapId: baseMap.mapId, zone: updated }],
      });
    }
    setStatusMsg('已保存并写入撤销栈');
    setTimeout(() => setStatusMsg(null), 2000);
  };

  const handleDeleteEntity = () => {
    if (!baseMap || !selectedEntity) return;
    if (selectedEntity.kind === 'warp') {
      onDispatchCommand({
        author: 'user',
        reason: `删除传送点 ${selectedEntity.id}`,
        ops: [{ type: 'delete_warp', mapId: baseMap.mapId, warpId: selectedEntity.id }],
      });
    } else if (selectedEntity.kind === 'hotspot') {
      onDispatchCommand({
        author: 'user',
        reason: `删除热点 ${selectedEntity.id}`,
        ops: [{ type: 'delete_hotspot', mapId: baseMap.mapId, hotspotId: selectedEntity.id }],
      });
    } else if (selectedEntity.kind === 'anchor') {
      onDispatchCommand({
        author: 'user',
        reason: `删除锚点 ${selectedEntity.id}`,
        ops: [{ type: 'delete_anchor', mapId: baseMap.mapId, anchorId: selectedEntity.id }],
      });
    } else if (selectedEntity.kind === 'acoustic') {
      onDispatchCommand({
        author: 'user',
        reason: `删除隔音区 ${selectedEntity.id}`,
        ops: [{ type: 'delete_acoustic_zone', mapId: baseMap.mapId, zoneId: selectedEntity.id }],
      });
    }
    setSelectedEntity(null);
  };

  const handleExportTiled = () => {
    if (!baseMap) return;
    const tiled = toTiledJson(baseMap);
    const blob = new Blob([JSON.stringify(tiled, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseMap.mapId}.tmj`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    setStatusMsg(`已导出 Tiled 地图：${baseMap.mapId}.tmj`);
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

  const mapStateful = world.statefulTiles.filter((st) => st.mapId === baseMap?.mapId);

  return (
    <div className="flex h-full flex-col lg:flex-row overflow-hidden">
      {/* Left Map List & Layer Toggles */}
      <div className="w-full lg:w-64 shrink-0 overflow-y-auto border-b lg:border-b-0 lg:border-r border-slate-800 bg-slate-950/40 p-4 space-y-5">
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
                  baseMap?.mapId === m.mapId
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
            <label className="flex items-center justify-between cursor-pointer">
              <span>隔音区 AcousticZones (青)</span>
              <input type="checkbox" checked={showAcousticZones} onChange={(e) => setShowAcousticZones(e.target.checked)} />
            </label>
          </div>
        </div>

        <div className="border-t border-slate-800 pt-4 space-y-2">
          <h3 className="text-xs font-medium text-slate-400">Tiled (.tmj / .json) 双向桥接</h3>
          <input ref={fileInputRef} type="file" accept=".tmj,.json" className="hidden" onChange={handleImportTiled} />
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

      {/* Right Interactive Editor + Inline Property Panel */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Tool Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/70 px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'select', label: '选择/编辑', icon: MousePointer2 },
                { id: 'collision', label: '碰撞笔刷', icon: Paintbrush },
                { id: 'warp', label: '放传送点', icon: DoorOpen },
                { id: 'hotspot', label: '放热点', icon: Sparkles },
                { id: 'anchor', label: '放锚点', icon: MapPin },
                { id: 'acoustic', label: '放隔音区', icon: VolumeX },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = tool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTool(t.id)}
                  className={`flex items-center gap-1 rounded-md px-2.5 py-1.5 transition ${
                    active
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'border border-slate-700/80 bg-slate-950 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
          <span className="text-[11px] text-slate-400">
            {tool === 'collision' ? '点击或拖拽翻转阻挡格（松开合并撤销）' : tool === 'select' ? '点击画布上的色块选中并编辑属性' : '点击画布任意格放置实体'}
          </span>
        </div>

        {/* Canvas */}
        <div className="relative flex-1 bg-slate-950 min-h-[260px]">
          <canvas
            ref={canvasRef}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            className={`pixel-canvas h-full w-full touch-none ${
              tool === 'collision' ? 'cursor-crosshair' : tool === 'select' ? 'cursor-pointer' : 'cursor-cell'
            }`}
          />
        </div>

        {/* Bottom Property Editor OR Overview Lists */}
        {baseMap && (
          <div className="border-t border-slate-800 bg-slate-900/70 p-4 text-xs">
            {selectedEntity ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-amber-300">
                    正在编辑：
                    {selectedEntity.kind === 'warp'
                      ? '传送点'
                      : selectedEntity.kind === 'hotspot'
                        ? '交互热点'
                        : selectedEntity.kind === 'anchor'
                          ? 'NPC 锚点'
                          : '隔音区'}{' '}
                    <code className="font-mono text-slate-400">{selectedEntity.id}</code>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDeleteEntity}
                      className="flex items-center gap-1 rounded border border-rose-500/40 bg-rose-950/30 px-2.5 py-1 text-rose-300 hover:bg-rose-900/40"
                    >
                      <Trash2 className="h-3 w-3" />
                      删除
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveEntity}
                      className="rounded bg-amber-500 px-3 py-1 font-semibold text-slate-950 hover:bg-amber-400"
                    >
                      保存修改
                    </button>
                  </div>
                </div>

                {selectedEntity.kind === 'warp' && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <input
                      type="text"
                      placeholder="门名称"
                      value={String(formDraft.label || '')}
                      onChange={(e) => setFormDraft({ ...formDraft, label: e.target.value })}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                    <select
                      value={String(formDraft.targetMapId || '')}
                      onChange={(e) => setFormDraft({ ...formDraft, targetMapId: e.target.value })}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    >
                      {world.maps.map((m) => (
                        <option key={m.mapId} value={m.mapId}>{m.displayName}</option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        value={Number(formDraft.targetX || 0)}
                        onChange={(e) => setFormDraft({ ...formDraft, targetX: Number(e.target.value) })}
                        className="w-1/2 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                        placeholder="X"
                      />
                      <input
                        type="number"
                        value={Number(formDraft.targetY || 0)}
                        onChange={(e) => setFormDraft({ ...formDraft, targetY: Number(e.target.value) })}
                        className="w-1/2 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                        placeholder="Y"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="门禁 Flag（留空无锁）"
                      value={String(formDraft.lockFlag || '')}
                      onChange={(e) => setFormDraft({ ...formDraft, lockFlag: e.target.value })}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-amber-200"
                    />
                  </div>
                )}

                {selectedEntity.kind === 'hotspot' && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      placeholder="热点名称"
                      value={String(formDraft.label || '')}
                      onChange={(e) => setFormDraft({ ...formDraft, label: e.target.value })}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                    <select
                      value={String(formDraft.effectKind || 'story_trigger')}
                      onChange={(e) => setFormDraft({ ...formDraft, effectKind: e.target.value })}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    >
                      <option value="story_trigger">剧情/证物触发 (story_trigger)</option>
                      <option value="read">可读物件 (read)</option>
                      <option value="rest">休息跨日 (rest)</option>
                      <option value="shop">商店 (shop)</option>
                      <option value="container">容器 (container)</option>
                    </select>
                    <select
                      value={String(formDraft.grantEvidenceId || '')}
                      onChange={(e) => setFormDraft({ ...formDraft, grantEvidenceId: e.target.value })}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    >
                      <option value="">（不附带证物）</option>
                      {(world.evidences || []).map((ev) => (
                        <option key={ev.id} value={ev.id}>授予证物：{ev.name}</option>
                      ))}
                    </select>
                    <input
                      type="text"
                      placeholder="弹窗标题"
                      value={String(formDraft.effectTitle || '')}
                      onChange={(e) => setFormDraft({ ...formDraft, effectTitle: e.target.value })}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                    <input
                      type="text"
                      placeholder="阅读/发现文案"
                      value={String(formDraft.effectText || '')}
                      onChange={(e) => setFormDraft({ ...formDraft, effectText: e.target.value })}
                      className="sm:col-span-2 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                  </div>
                )}

                {selectedEntity.kind === 'anchor' && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <input
                      type="text"
                      placeholder="标签（逗号分隔）"
                      value={String(formDraft.tagsText || '')}
                      onChange={(e) => setFormDraft({ ...formDraft, tagsText: e.target.value })}
                      className="sm:col-span-2 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                    <select
                      value={String(formDraft.facing || 'down')}
                      onChange={(e) => setFormDraft({ ...formDraft, facing: e.target.value })}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    >
                      <option value="down">朝下</option>
                      <option value="up">朝上</option>
                      <option value="left">朝左</option>
                      <option value="right">朝右</option>
                    </select>
                  </div>
                )}

                {selectedEntity.kind === 'acoustic' && (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                    <input
                      type="text"
                      placeholder="隔音区名称"
                      value={String(formDraft.label || '')}
                      onChange={(e) => setFormDraft({ ...formDraft, label: e.target.value })}
                      className="sm:col-span-2 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-slate-100"
                    />
                    <input
                      type="number"
                      value={Number(formDraft.x || 0)}
                      onChange={(e) => setFormDraft({ ...formDraft, x: Number(e.target.value) })}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                      placeholder="X"
                    />
                    <input
                      type="number"
                      value={Number(formDraft.y || 0)}
                      onChange={(e) => setFormDraft({ ...formDraft, y: Number(e.target.value) })}
                      className="rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-slate-100"
                      placeholder="Y"
                    />
                    <div className="flex gap-1">
                      <input
                        type="number"
                        min={1}
                        value={Number(formDraft.width || 1)}
                        onChange={(e) => setFormDraft({ ...formDraft, width: Number(e.target.value) })}
                        className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-slate-100"
                        placeholder="W"
                      />
                      <input
                        type="number"
                        min={1}
                        value={Number(formDraft.height || 1)}
                        onChange={(e) => setFormDraft({ ...formDraft, height: Number(e.target.value) })}
                        className="w-1/2 rounded border border-slate-700 bg-slate-950 px-1.5 py-1 font-mono text-slate-100"
                        placeholder="H"
                      />
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
                <div>
                  <div className="font-medium text-sky-400">传送点 ({baseMap.warps.length})</div>
                  <ul className="mt-1 space-y-1 text-slate-300 max-h-20 overflow-y-auto">
                    {baseMap.warps.length === 0 ? (
                      <li className="text-slate-500">无</li>
                    ) : (
                      baseMap.warps.map((w) => (
                        <li key={w.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedEntity({ kind: 'warp', id: w.id })}
                            className="text-left hover:text-amber-300"
                          >
                            • {w.label || w.id} → {w.targetMapId}
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                </div>

                <div>
                  <div className="font-medium text-amber-400">交互热点 ({baseMap.hotspots.length})</div>
                  <ul className="mt-1 space-y-1 text-slate-300 max-h-20 overflow-y-auto">
                    {baseMap.hotspots.length === 0 ? (
                      <li className="text-slate-500">无</li>
                    ) : (
                      baseMap.hotspots.map((h) => (
                        <li key={h.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedEntity({ kind: 'hotspot', id: h.id })}
                            className="text-left hover:text-amber-300"
                          >
                            • {h.label} ({h.effect.kind})
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                </div>

                <div>
                  <div className="font-medium text-emerald-400">锚点 ({baseMap.anchors.length}) · 演进地块 ({mapStateful.length})</div>
                  <p className="mt-1 text-slate-400 line-clamp-2">
                    {Array.from(new Set(baseMap.anchors.flatMap((a) => a.tags))).join(' · ') || '无'}
                  </p>
                </div>

                <div>
                  <div className="font-medium text-cyan-400">隔音区 ({(baseMap.acousticZones || []).length})</div>
                  <ul className="mt-1 space-y-1 text-slate-300 max-h-20 overflow-y-auto">
                    {(baseMap.acousticZones || []).length === 0 ? (
                      <li className="text-slate-500">无（可使用「放隔音区」工具或 AI 助手）</li>
                    ) : (
                      (baseMap.acousticZones || []).map((z) => (
                        <li key={z.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedEntity({ kind: 'acoustic', id: z.id })}
                            className="text-left hover:text-amber-300"
                          >
                            • {z.label} ({z.width}×{z.height})
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
