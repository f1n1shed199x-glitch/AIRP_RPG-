import { PublishConfig, SkinPack, WorldPack } from '@airp/schema';
import { buildUniversalMap } from './mapBuilder';

export function createBlankProject(): {
  worldPack: WorldPack;
  skinPack: SkinPack;
  publishConfig: PublishConfig;
} {
  const uid = `world_custom_${Date.now().toString(36)}`;
  const skinPack: SkinPack = {
    schemaVersion: '1.0.0',
    id: `skin_${uid}`,
    name: '自定义像素皮肤 (16px)',
    styleTag: 'custom-16px',
    pixelScale: 16,
    palette: {
      grass: '#4d8b55',
      grassAccent: '#63a36b',
      path: '#c2b296',
      water: '#3b82a6',
      waterHighlight: '#7dd3fc',
      floor: '#a8835b',
      floorAccent: '#8e6b46',
      wall: '#52525b',
      wallTop: '#27272a',
      roof: '#9f4f3f',
      furniture: '#785032',
      furnitureAccent: '#e5c687',
      glow: '#fde047',
      uiAccent: '#f59e0b',
    },
    customSpriteSheets: {},
  };

  const worldPack: WorldPack = {
    schemaVersion: '1.0.0',
    id: uid,
    name: '未命名新世界',
    tagline: '从零创建的自由 AIRP 沙盒工程',
    genreTag: '自定义题材',
    homeSpawn: {
      mapId: 'map_home',
      x: 6,
      y: 5,
      facing: 'down',
    },
    calendar: {
      cycles: ['第一纪'],
      daysPerCycle: 14,
      weekdays: ['一日', '二日', '三日', '四日', '五日', '六日', '七日'],
      dayStartHour: 7,
      lateOrCurfewHour: 22,
      forceRolloverHour: 24,
      lateOrCurfewLabel: '夜深',
      realMinutesPerGameHour: 5,
      timeTints: [
        { id: 'day', label: '白昼', startHour: 7, endHour: 18, rgba: 'rgba(255,255,255,0)' },
        { id: 'night', label: '夜晚', startHour: 18, endHour: 24, rgba: 'rgba(15,23,42,0.4)' },
      ],
      weatherWeights: [
        { tag: 'clear', label: '晴朗', weight: 100 },
      ],
    },
    activities: [
      { id: 'idle_walk', label: '漫步', primitive: 'orbit_anchor', anchorTag: 'center', bubbles: ['💬', '✨'], speed: 1.8 },
    ],
    resources: [
      { id: 'coins', name: '货币', icon: '🪙', initial: 100, min: 0, showInHud: true, isCurrency: true, color: '#f59e0b' },
      { id: 'energy', name: '精力', icon: '⚡', initial: 100, min: 0, max: 100, dailyResetTo: 100, showInHud: true, isCurrency: false, color: '#22c55e' },
    ],
    items: [
      {
        id: 'item_token',
        name: '纪念信物',
        description: '可用于赠送给角色提升好感。',
        icon: '🎁',
        category: 'gift',
        target: 'npc',
        consumable: true,
        giftable: true,
        initialQty: 2,
        price: 30,
        effect: { affinityBonus: 10 },
      },
    ],
    statefulTiles: [],
    environmentParticles: [],
    storyFlags: {},
    triggers: [],
    globalWorldBook: ['这是一个等待创作者描绘的新世界。'],
    maps: [
      buildUniversalMap({
        mapId: 'map_home',
        zoneId: 'zone_start',
        displayName: '初始据点',
        indoor: false,
        tileSize: 16,
        width: 14,
        height: 10,
        baseTile: 'grass',
        wallTile: 'tree',
        borderSolid: true,
        rects: [{ x: 4, y: 4, w: 6, h: 3, tile: 'path', layer: 'ground', solid: false }],
        tiles: [{ x: 3, y: 3, tile: 'bed', layer: 'decor', solid: true }],
        warps: [],
        hotspots: [
          {
            id: 'hs_home_rest',
            x: 3,
            y: 3,
            width: 1,
            height: 1,
            label: '营地休眠',
            trigger: 'interact',
            cooldown: 'none',
            effect: { kind: 'rest', title: '休息至次日', text: '进入下一天？' },
          },
        ],
        anchors: [{ id: 'anc_center', x: 8, y: 5, facing: 'left', tags: ['center'] }],
      }),
    ],
    characters: [
      {
        id: 'npc_guide',
        name: '向导艾尔',
        title: '世界记录官',
        bio: '驻守在初始据点，陪伴创作者测试对话与日程系统。',
        speechStyle: '平和简洁，乐于协助。',
        hiddenSecret: '知晓通往其他平行世界的通道。',
        relationships: {},
        giftPreferences: { loved: ['item_token'], liked: [], disliked: [] },
        initialAffinity: 20,
        psychAxes: [],
        personalWorldBook: [],
        appearance: {
          skinTone: '#f2c9a0',
          hairColor: '#334155',
          outfitPrimary: '#2563eb',
          outfitSecondary: '#e2e8f0',
          accessory: 'cloak',
          hairStyle: 'short',
        },
        defaultSchedule: [{ startHour: 0, endHour: 24, mapId: 'map_home', activityId: 'idle_walk' }],
        scheduleOverrides: [],
        greetings: ['欢迎来到你的新世界！你可以随时在工坊导入 Tiled 地图、自定义角色或规划大事件。'],
      },
    ],
    timelineEvents: [],
  };

  const publishConfig: PublishConfig = {
    gameTitle: '未命名新世界',
    shortName: '新世界',
    version: '1.0.0',
    introText: '由 AIRP Visualized Studio 创作的独立沙盒游戏。',
    lockChronicleToPlayerView: true,
    themeColor: '#0f172a',
    enableTouchControlsAuto: true,
  };

  return { worldPack, skinPack, publishConfig };
}
