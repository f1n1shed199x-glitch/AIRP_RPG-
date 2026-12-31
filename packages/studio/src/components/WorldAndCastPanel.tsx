import React, { useMemo, useRef, useState } from 'react';
import {
  CharacterCard,
  CharacterCardSchema,
  SkinPack,
  SkinPackSchema,
  WorldPack,
  WorldPackSchema,
} from '@airp/schema';
import { ProceduralAtlas } from '@airp/engine';
import { Download, ImagePlus, Palette, Trash2, Upload, UserPlus } from 'lucide-react';

interface WorldAndCastPanelProps {
  world: WorldPack;
  skin: SkinPack;
  onUpdateWorld: (next: WorldPack) => void;
  onUpdateSkin: (next: SkinPack) => void;
}

function downloadJson(obj: unknown, filename: string) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const WorldAndCastPanel: React.FC<WorldAndCastPanelProps> = ({
  world,
  skin,
  onUpdateWorld,
  onUpdateSkin,
}) => {
  const [subTab, setSubTab] = useState<'cast' | 'skin' | 'world'>('cast');
  const [selectedCharId, setSelectedCharId] = useState(world.characters[0]?.id || '');
  const [spriteKey, setSpriteKey] = useState('char:npc_mira');
  const [notice, setNotice] = useState<string | null>(null);

  const worldFileRef = useRef<HTMLInputElement>(null);
  const skinFileRef = useRef<HTMLInputElement>(null);
  const charFileRef = useRef<HTMLInputElement>(null);
  const spriteImgRef = useRef<HTMLInputElement>(null);

  const atlas = useMemo(() => new ProceduralAtlas(skin), [skin]);
  const selectedChar = world.characters.find((c) => c.id === selectedCharId) || world.characters[0];

  const notify = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const handleImportWorld = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = WorldPackSchema.parse(JSON.parse(await file.text()));
      onUpdateWorld(parsed);
      notify(`已导入 WorldPack：${parsed.name}`);
    } catch (err) {
      notify(`WorldPack 校验失败：${String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleImportSkin = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = SkinPackSchema.parse(JSON.parse(await file.text()));
      onUpdateSkin(parsed);
      notify(`已导入 SkinPack：${parsed.name}`);
    } catch (err) {
      notify(`SkinPack 校验失败：${String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleImportCharacter = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const card = CharacterCardSchema.parse(JSON.parse(await file.text()));
      const exists = world.characters.some((c) => c.id === card.id);
      const nextChars = exists
        ? world.characters.map((c) => (c.id === card.id ? card : c))
        : [...world.characters, card];
      onUpdateWorld({ ...world, characters: nextChars });
      setSelectedCharId(card.id);
      notify(`已导入人物卡：${card.name}`);
    } catch (err) {
      notify(`人物卡校验失败：${String(err)}`);
    } finally {
      e.target.value = '';
    }
  };

  const handleUploadSpritePng = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !spriteKey.trim()) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      onUpdateSkin({
        ...skin,
        customSpriteSheets: {
          ...skin.customSpriteSheets,
          [spriteKey.trim()]: dataUrl,
        },
      });
      notify(`已绑定自定义贴图：${spriteKey.trim()}`);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const updateChar = (patch: Partial<CharacterCard>) => {
    if (!selectedChar) return;
    onUpdateWorld({
      ...world,
      characters: world.characters.map((c) => (c.id === selectedChar.id ? { ...c, ...patch } : c)),
    });
  };

  const handleAddBlankChar = () => {
    const id = `npc_custom_${Date.now().toString(36)}`;
    const firstMap = world.maps[0]?.mapId || 'map_home';
    const firstAct = world.activities[0]?.id || 'idle_walk';
    const newChar: CharacterCard = {
      id,
      name: '新角色',
      title: '旅人',
      bio: '初来乍到的神秘访客。',
      speechStyle: '平和克制。',
      hiddenSecret: '怀揣着一封尚未寄出的信件。',
      relationships: {},
      giftPreferences: { loved: [], liked: [], disliked: [] },
      initialAffinity: 15,
      psychAxes: [],
      personalWorldBook: [],
      appearance: {
        skinTone: '#f2c9a0',
        hairColor: '#475569',
        outfitPrimary: '#0f766e',
        outfitSecondary: '#fef3c7',
        accessory: 'scarf',
        hairStyle: 'short',
      },
      defaultSchedule: [{ startHour: 0, endHour: 24, mapId: firstMap, activityId: firstAct }],
      scheduleOverrides: [],
      greetings: ['你好，很高兴在这里遇见你。'],
    };
    onUpdateWorld({ ...world, characters: [...world.characters, newChar] });
    setSelectedCharId(id);
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-1 text-xs border border-slate-800">
          <button
            type="button"
            onClick={() => setSubTab('cast')}
            className={`rounded-md px-3.5 py-1.5 transition ${
              subTab === 'cast' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-white'
            }`}
          >
            人物卡装配 ({world.characters.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('skin')}
            className={`rounded-md px-3.5 py-1.5 transition ${
              subTab === 'skin' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-white'
            }`}
          >
            SkinPack 调色板与自定义图集
          </button>
          <button
            type="button"
            onClick={() => setSubTab('world')}
            className={`rounded-md px-3.5 py-1.5 transition ${
              subTab === 'world' ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-white'
            }`}
          >
            WorldPack 世界书与历法
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input ref={worldFileRef} type="file" accept=".json" className="hidden" onChange={handleImportWorld} />
          <input ref={skinFileRef} type="file" accept=".json" className="hidden" onChange={handleImportSkin} />
          <input ref={charFileRef} type="file" accept=".json" className="hidden" onChange={handleImportCharacter} />

          <button
            type="button"
            onClick={() => worldFileRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5 text-amber-400" />
            导入 WorldPack
          </button>
          <button
            type="button"
            onClick={() => downloadJson(world, `${world.id}.worldpack.json`)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            导出 WorldPack
          </button>
          <button
            type="button"
            onClick={() => skinFileRef.current?.click()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5 text-sky-400" />
            导入 SkinPack
          </button>
          <button
            type="button"
            onClick={() => downloadJson(skin, `${skin.id}.skinpack.json`)}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-slate-200 hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5" />
            导出 SkinPack
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-xs text-emerald-300">
          {notice}
        </div>
      )}

      {/* TAB 1: Character Cards */}
      {subTab === 'cast' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_1fr]">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">角色列表</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => charFileRef.current?.click()}
                  className="rounded border border-slate-700 px-2 py-1 text-[11px] text-slate-300 hover:bg-slate-800"
                >
                  导入卡
                </button>
                <button
                  type="button"
                  onClick={handleAddBlankChar}
                  className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-white hover:bg-slate-700"
                >
                  <UserPlus className="h-3 w-3" /> 新建
                </button>
              </div>
            </div>

            {world.characters.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSelectedCharId(c.id)}
                className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition ${
                  selectedChar?.id === c.id
                    ? 'border-amber-500/50 bg-slate-900 text-white'
                    : 'border-slate-800/80 bg-slate-950/40 text-slate-300 hover:bg-slate-900/60'
                }`}
              >
                <img
                  src={atlas.getPortraitDataUrl(c)}
                  alt={c.name}
                  className="pixel-canvas h-10 w-10 rounded border border-slate-700 bg-slate-950 shrink-0"
                />
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{c.name}</div>
                  <div className="truncate text-[11px] text-slate-400">{c.title}</div>
                </div>
              </button>
            ))}
          </div>

          {selectedChar && (
            <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
                <div className="flex items-center gap-3.5">
                  <img
                    src={atlas.getPortraitDataUrl(selectedChar)}
                    alt={selectedChar.name}
                    className="pixel-canvas h-16 w-16 rounded-lg border border-slate-700 bg-slate-950"
                  />
                  <div>
                    <div className="font-mono text-xs text-slate-400">ID: {selectedChar.id}</div>
                    <h3 className="text-base font-semibold text-white">{selectedChar.name} · {selectedChar.title}</h3>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => downloadJson(selectedChar, `${selectedChar.id}.character.json`)}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  导出单张人物卡
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-xs">
                <div>
                  <label className="mb-1 block text-slate-400">姓名</label>
                  <input
                    type="text"
                    value={selectedChar.name}
                    onChange={(e) => updateChar({ name: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">头衔 / 身份</label>
                  <input
                    type="text"
                    value={selectedChar.title}
                    onChange={(e) => updateChar({ title: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-slate-400">人设简介</label>
                  <textarea
                    rows={2}
                    value={selectedChar.bio}
                    onChange={(e) => updateChar({ bio: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">说话风格</label>
                  <input
                    type="text"
                    value={selectedChar.speechStyle}
                    onChange={(e) => updateChar({ speechStyle: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-slate-400">隐藏秘密（有限视角隔离）</label>
                  <input
                    type="text"
                    value={selectedChar.hiddenSecret}
                    onChange={(e) => updateChar({ hiddenSecret: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
                  />
                </div>
              </div>

              <div className="border-t border-slate-800 pt-4 text-xs">
                <div className="mb-2 font-medium text-slate-300">默认作息表 ({selectedChar.defaultSchedule.length} 时段)</div>
                <div className="space-y-1.5 text-slate-400 font-mono">
                  {selectedChar.defaultSchedule.map((s, i) => (
                    <div key={i}>
                      {String(s.startHour).padStart(2, '0')}:00 - {String(s.endHour).padStart(2, '0')}:00 · {s.mapId} · {s.activityId}
                    </div>
                  ))}
                  {selectedChar.scheduleOverrides.length > 0 && (
                    <div className="pt-1 text-amber-400">
                      条件化日程覆写：{selectedChar.scheduleOverrides.map((ov) => ov.label).join('、')}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SkinPack */}
      {subTab === 'skin' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Palette className="h-4 w-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-white">程序化像素图集调色板</h3>
              </div>
              <div className="flex items-center gap-1 rounded-lg bg-slate-950 p-1 text-xs">
                {([16, 32] as const).map((px) => (
                  <button
                    key={px}
                    type="button"
                    onClick={() => onUpdateSkin({ ...skin, pixelScale: px })}
                    className={`rounded px-2.5 py-1 font-mono ${
                      skin.pixelScale === px ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-400'
                    }`}
                  >
                    {px}px
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              {Object.entries(skin.palette).map(([k, color]) => (
                <label key={k} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                  <span className="font-mono text-slate-300">{k}</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[11px] text-slate-500">{color}</span>
                    <input
                      type="color"
                      value={color}
                      onChange={(e) =>
                        onUpdateSkin({
                          ...skin,
                          palette: { ...skin.palette, [k]: e.target.value },
                        })
                      }
                      className="h-6 w-7 cursor-pointer rounded border-0 bg-transparent"
                    />
                  </div>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <div className="flex items-center gap-2">
              <ImagePlus className="h-4 w-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-white">自定义贴图覆盖 (customSpriteSheets)</h3>
            </div>
            <p className="text-xs leading-relaxed text-slate-400">
              遵循统一资产键约定：<code className="text-slate-200">tileset:grass</code>、<code className="text-slate-200">char:npc_mira</code>、<code className="text-slate-200">portrait:npc_mira</code>、<code className="text-slate-200">item:item_hoe</code>。未覆写项自动由内置程序化像素图集实时绘制。
            </p>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={spriteKey}
                onChange={(e) => setSpriteKey(e.target.value)}
                placeholder="例如 portrait:npc_mira 或 tileset:grass"
                className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-slate-100"
              />
              <input
                ref={spriteImgRef}
                type="file"
                accept="image/png,image/webp,image/jpeg"
                className="hidden"
                onChange={handleUploadSpritePng}
              />
              <button
                type="button"
                onClick={() => spriteImgRef.current?.click()}
                className="rounded-lg bg-slate-800 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-700 whitespace-nowrap"
              >
                上传 PNG 贴图
              </button>
            </div>

            <div className="space-y-2 pt-2">
              {Object.keys(skin.customSpriteSheets || {}).length === 0 ? (
                <p className="text-xs text-slate-500">当前完全使用程序化像素图集（0 张自定义覆写贴图）。</p>
              ) : (
                Object.entries(skin.customSpriteSheets).map(([k, url]) => (
                  <div key={k} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                    <div className="flex items-center gap-3">
                      <img src={url} alt={k} className="pixel-canvas h-9 w-9 rounded border border-slate-700 object-contain bg-slate-900" />
                      <span className="font-mono text-xs text-slate-200">{k}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const copy = { ...skin.customSpriteSheets };
                        delete copy[k];
                        onUpdateSkin({ ...skin, customSpriteSheets: copy });
                      }}
                      className="text-slate-500 hover:text-rose-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: WorldPack Lore & Calendar */}
      {subTab === 'world' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 text-xs">
          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <h3 className="text-sm font-semibold text-white">世界基本设定与公共世界书</h3>
            <div>
              <label className="mb-1 block text-slate-400">世界名称</label>
              <input
                type="text"
                value={world.name}
                onChange={(e) => onUpdateWorld({ ...world, name: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">副标题 / 简介</label>
              <input
                type="text"
                value={world.tagline}
                onChange={(e) => onUpdateWorld({ ...world, tagline: e.target.value })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-400">公共世界书条目（每行一条）</label>
              <textarea
                rows={6}
                value={world.globalWorldBook.join('\n')}
                onChange={(e) =>
                  onUpdateWorld({
                    ...world,
                    globalWorldBook: e.target.value
                      .split('\n')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 leading-relaxed text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/50 p-5">
            <h3 className="text-sm font-semibold text-white">历法结构与数值账本</h3>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="mb-1 block text-slate-400">日始时刻</label>
                <input
                  type="number"
                  min={0}
                  max={22}
                  value={world.calendar.dayStartHour}
                  onChange={(e) =>
                    onUpdateWorld({
                      ...world,
                      calendar: { ...world.calendar, dayStartHour: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">深夜 / 宵禁时刻</label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  value={world.calendar.lateOrCurfewHour}
                  onChange={(e) =>
                    onUpdateWorld({
                      ...world,
                      calendar: { ...world.calendar, lateOrCurfewHour: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-slate-400">强制跨日时刻</label>
                <input
                  type="number"
                  min={2}
                  max={24}
                  value={world.calendar.forceRolloverHour}
                  onChange={(e) =>
                    onUpdateWorld({
                      ...world,
                      calendar: { ...world.calendar, forceRolloverHour: Number(e.target.value) },
                    })
                  }
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-slate-100"
                />
              </div>
            </div>
            <div className="space-y-1.5 border-t border-slate-800 pt-3 text-slate-300">
              <div>周期：{world.calendar.cycles.join(' · ')}（每周期 {world.calendar.daysPerCycle} 日）</div>
              <div>天气/环境权重：{world.calendar.weatherWeights.map((w) => `${w.label}(${w.weight})`).join(' · ')}</div>
              <div>
                注册资源：{world.resources.map((r) => `${r.icon} ${r.name} (初始 ${r.initial})`).join(' · ')}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
