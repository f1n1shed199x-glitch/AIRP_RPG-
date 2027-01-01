import { CharacterCard, LLMConfig, WorldPack } from '@airp/schema';
import { ModelTier, NarrativeKernel } from '@airp/engine';
import { EditCommandDraft, validateEditOpsBatch } from '../commands/editCommands';

export interface CoCreatorMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  proposal?: {
    projectId?: string;
    docGeneration?: number;
    baseRevision?: number;
    command: EditCommandDraft;
    mode: 'llm' | 'offline_parser';
    status: 'pending' | 'applied' | 'discarded';
  };
}

export interface CoCreatorResponse {
  reply: string;
  mode: 'llm' | 'offline_parser';
  command?: EditCommandDraft;
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function findMentionedMap(world: WorldPack, text: string, fallbackMapId: string) {
  const exact = world.maps.find((m) => text.includes(m.displayName) || text.includes(m.mapId));
  return exact || world.maps.find((m) => m.mapId === fallbackMapId) || world.maps[0];
}

function findMentionedChar(world: WorldPack, text: string) {
  return world.characters.find((c) => text.includes(c.name) || text.includes(c.id)) || world.characters[0];
}

function findOpenTile(map: WorldPack['maps'][number]): { x: number; y: number } {
  const cx = Math.floor(map.width / 2);
  const cy = Math.floor(map.height / 2);
  for (let r = 0; r < Math.max(map.width, map.height); r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 1 || y < 1 || x >= map.width - 1 || y >= map.height - 1) continue;
        if (map.collision[y * map.width + x] !== 0) continue;
        const occupied =
          map.hotspots.some((h) => h.x === x && h.y === y) ||
          map.warps.some((w) => w.x === x && w.y === y);
        if (!occupied) return { x, y };
      }
    }
  }
  return { x: Math.max(1, cx), y: Math.max(1, cy) };
}

function extractQuotedOrAfter(text: string, patterns: RegExp[], fallback: string): string {
  const quoted = text.match(/[「“"']([^」”"']{1,24})[」”"']/);
  if (quoted) return quoted[1].trim();
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]?.trim()) return m[1].trim().replace(/[，。！？；,.!?]+$/, '');
  }
  return fallback;
}

function parseOffline(world: WorldPack, selectedMapId: string, prompt: string): CoCreatorResponse {
  const text = prompt.trim();
  const targetMap = findMentionedMap(world, text, selectedMapId);

  // 1. Add Character
  if (/新增角色|创建角色|添加角色|新NPC|新建角色/i.test(text)) {
    const name = extractQuotedOrAfter(
      text,
      [/(?:叫|名为|叫做)\s*([^\s，。！？,]{1,10})/, /(?:新增|创建|添加|新建)(?:角色|NPC)\s*([^\s，。！？,]{1,10})/i],
      '新访客'
    );
    const title = extractQuotedOrAfter(text, [/(?:身份是|头衔是|是|作为)\s*([^\s，。！？,]{2,8})/], '神秘客');
    const base = world.characters[0];
    const id = uid('npc_ai');
    const newChar: CharacterCard = {
      id,
      name,
      title,
      bio: `${name}（${title}）因「${world.name}」的异动而现身，言行间带着未明立场。`,
      speechStyle: '措辞谨慎，习惯留三分余地。',
      hiddenSecret: `${name}似乎掌握着一件尚未向任何人透露的旧事。`,
      role: 'major',
      socialOpenness: 60,
      perceptionFilters: [
        {
          topic: '陌生人试探',
          bias: '容易将玩家的直接追问理解为别有用心。',
          trustWeight: -0.25,
        },
      ],
      arcStages: [
        {
          id: `${id}_wavering`,
          label: '心防松动',
          enterWhen: { flag: `${id}_shaken` },
          catalystFlag: `${id}_shaken`,
          transitionText: `${name}在反复对质后意识到独善其身已不可能，态度开始摇摆。`,
          inertiaNote: '即便决定合作，说话仍保持挑剔与克制。',
        },
        {
          id: `${id}_allied`,
          label: '暗中结盟',
          enterWhen: { flag: `${id}_allied` },
          catalystFlag: `${id}_allied`,
          transitionText: `${name}终于放下戒心，决定站在玩家这一边揭露真相。`,
          inertiaNote: '依旧习惯先观察出口与退路。',
        },
      ],
      lies: [
        {
          id: `${id}_lie_1`,
          topic: '行踪',
          coverStory: '昨晚我一直留在房间里休息，什么也没看见。',
          brokenByEvidenceIds: world.evidences?.[0] ? [world.evidences[0].id] : [],
          brokenReaction: `（${name}脸色一白，低声承认自己确实在关键时刻离开过房间。）`,
          setFlagOnBreak: `${id}_shaken`,
        },
      ].filter((l) => l.brokenByEvidenceIds.length > 0),
      initialVitalState: 'alive',
      relationships: base ? { [base.id]: '表面礼貌，实则彼此提防。' } : {},
      giftPreferences: { loved: [], liked: [], disliked: [] },
      initialAffinity: 10,
      psychAxes: [
        { id: 'trust', name: '信任度', initial: 40, lowLabel: '戒备', highLabel: '信赖' },
      ],
      personalWorldBook: [],
      appearance: base
        ? { ...base.appearance, outfitPrimary: '#334155', outfitSecondary: '#e2e8f0' }
        : {
            skinTone: '#f2c9a0',
            hairColor: '#334155',
            outfitPrimary: '#334155',
            outfitSecondary: '#e2e8f0',
            accessory: 'scarf',
            hairStyle: 'short',
          },
      defaultSchedule: [
        {
          startHour: 0,
          endHour: 24,
          mapId: targetMap.mapId,
          activityId: world.activities[0]?.id || 'idle_walk',
        },
      ],
      scheduleOverrides: [],
      greetings: [`“你找我有事？长话短说吧。”`],
    };

    return {
      mode: 'offline_parser',
      reply: `已为你生成角色「${name}」（${title}）的完整草案，附带认知偏见滤镜与两段平稳成长弧光。确认变更后即可应用，也可在「世界观与人物」继续精修。`,
      command: {
        author: 'co_creator_ai',
        reason: `AI 共创：新增角色「${name}」`,
        ops: [{ type: 'upsert_character', character: newChar }],
      },
    };
  }

  // 2. Add Arc Stage
  if (/成长弧光|弧光|黑化|蜕变|阶段/i.test(text) && world.characters.length > 0) {
    const ch = findMentionedChar(world, text);
    const label = extractQuotedOrAfter(text, [/(?:阶段|弧光|蜕变为|黑化为)\s*([^\s，。！？,]{2,12})/], '动摇后的执念');
    const stageId = uid('arc');
    const updated: CharacterCard = {
      ...ch,
      arcStages: [
        ...(ch.arcStages || []),
        {
          id: stageId,
          label,
          enterWhen: { flag: `${stageId}_triggered` },
          catalystFlag: `${stageId}_triggered`,
          transitionText: `${ch.name}在经历关键事件冲击后，进入「${label}」阶段，看问题的角度与底线发生实质改变。`,
          inertiaNote: `仍保留原本「${ch.speechStyle.slice(0, 18)}」的说话惯性，避免突然换人。`,
        },
      ],
    };
    return {
      mode: 'offline_parser',
      reply: `已为「${ch.name}」拟定新成长弧光阶段「${label}」，并自动补齐催化 Flag 与旧习惯残余说明（inertiaNote）。`,
      command: {
        author: 'co_creator_ai',
        reason: `AI 共创：为「${ch.name}」新增弧光阶段「${label}」`,
        ops: [{ type: 'upsert_character', character: updated }],
      },
    };
  }

  // 3. Add Evidence + Hotspot
  if (/证物|线索|证据/i.test(text)) {
    const evName = extractQuotedOrAfter(
      text,
      [/(?:证物|线索|证据)\s*([^\s，。！？,]{2,14})/, /(?:添加|新增|放一个|埋入)\s*([^\s，。！？,]{2,14})/],
      '带泥的信件'
    );
    const evId = uid('ev');
    const hsId = uid('hs_ev');
    const pos = findOpenTile(targetMap);
    return {
      mode: 'offline_parser',
      reply: `已在「${targetMap.displayName}」的空地 (${pos.x},${pos.y}) 拟定证物热点「${evName}」，拾取后会自动加入玩家的证物袋，可用于对话质证。`,
      command: {
        author: 'co_creator_ai',
        reason: `AI 共创：在${targetMap.displayName}添加证物「${evName}」`,
        ops: [
          {
            type: 'upsert_evidence',
            evidence: {
              id: evId,
              name: evName,
              kind: 'physical',
              icon: '🔍',
              description: `在${targetMap.displayName}发现的关键线索：${evName}。`,
              detail: `这件「${evName}」似乎能戳破某位角色关于行踪或动机的说辞。`,
              relatedNpcIds: world.characters.slice(0, 1).map((c) => c.id),
            },
          },
          {
            type: 'upsert_hotspot',
            mapId: targetMap.mapId,
            hotspot: {
              id: hsId,
              x: pos.x,
              y: pos.y,
              width: 1,
              height: 1,
              label: `调查${evName}`,
              trigger: 'interact',
              cooldown: 'once',
              effect: {
                kind: 'story_trigger',
                title: `发现证物：${evName}`,
                text: `你在${targetMap.displayName}仔细搜查后，发现了「${evName}」。它已被收入证物袋，可在与角色对质时出示。`,
                grantEvidenceIds: [evId],
              },
            },
          },
        ],
      },
    };
  }

  // 4. Acoustic Zone / Soundproofing
  if (/隔音|私密区|声学/i.test(text)) {
    const zoneId = uid('ac');
    const w = Math.max(3, Math.floor(targetMap.width * 0.5));
    const h = Math.max(3, Math.floor(targetMap.height * 0.5));
    const x = Math.max(1, Math.floor((targetMap.width - w) / 2));
    const y = Math.max(1, Math.floor((targetMap.height - h) / 2));
    return {
      mode: 'offline_parser',
      reply: `已为「${targetMap.displayName}」划定一片隔音私密区 (${x},${y} ${w}×${h})。应用后可在地图编辑器中选中它微调范围。`,
      command: {
        author: 'co_creator_ai',
        reason: `AI 共创：在${targetMap.displayName}设置隔音区`,
        ops: [
          {
            type: 'upsert_acoustic_zone',
            mapId: targetMap.mapId,
            zone: {
              id: zoneId,
              label: `${targetMap.displayName}隔音区`,
              x,
              y,
              width: w,
              height: h,
            },
          },
        ],
      },
    };
  }

  // 5. Lock a Warp (preserving existing compound conditions)
  if (/加锁|门禁|锁住|上锁/i.test(text) && targetMap.warps.length > 0) {
    const warp = targetMap.warps[0];
    const flag = `unlock_${warp.id}`;
    return {
      mode: 'offline_parser',
      reply: `已拟定为「${targetMap.displayName}」的传送点「${warp.label || warp.id}」添加门禁条件（需要 Flag: \`${flag}\` 才能通行，已保留原有其他门禁条件）。`,
      command: {
        author: 'co_creator_ai',
        reason: `AI 共创：为传送点「${warp.label || warp.id}」添加门禁`,
        ops: [
          {
            type: 'upsert_warp',
            mapId: targetMap.mapId,
            warp: {
              ...warp,
              lockCondition: { ...(warp.lockCondition || {}), flag },
              lockedMessage: warp.lockedMessage || '这扇门紧锁着，似乎需要先找到关键线索或钥匙。',
            },
          },
        ],
      },
    };
  }

  // 6. Add Timeline Event
  if (/大事件|事件|剧情|第\s*\d+\s*天/i.test(text)) {
    const dayMatch = text.match(/第\s*(\d+)\s*[天日]/);
    const maxDay = world.timelineEvents.reduce((m, e) => Math.max(m, e.triggerDay), 1);
    const triggerDay = dayMatch ? Math.max(1, Number(dayMatch[1])) : maxDay + 1;
    const title = extractQuotedOrAfter(
      text,
      [/(?:事件|剧情)\s*([^\s，。！？,]{2,16})/],
      `第 ${triggerDay} 日暗流涌动`
    );
    const evId = uid('ev_tl');
    const altFlag = `${evId}_prevented`;
    return {
      mode: 'offline_parser',
      reply: `已拟定第 ${triggerDay} 日大事件「${title}」，并附带 2 个条件分支结果（默认走向 vs 玩家提前达成 \`${altFlag}\` 改变走向）。`,
      command: {
        author: 'co_creator_ai',
        reason: `AI 共创：新增第 ${triggerDay} 日大事件「${title}」`,
        ops: [
          {
            type: 'upsert_timeline_event',
            event: {
              id: evId,
              title,
              source: 'ai_planned',
              kind: 'main',
              milestone: true,
              propagation: 'public',
              triggerDay,
              startHour: 18,
              endHour: 22,
              locationMapId: targetMap.mapId,
              involvedNpcIds: world.characters.slice(0, 2).map((c) => c.id),
              foreshadowDays: 1,
              foreshadowRumor: `有人低声谈起「${title}」的征兆。`,
              publicNotice: `第 ${triggerDay} 日 · ${title}`,
              promptBrief: `围绕「${title}」展开正面交锋，玩家此前掌握的证物与站队将决定走向。`,
              scheduleOverrides: [],
              outcomes: [
                {
                  id: `${evId}_alt`,
                  label: '玩家提前介入改写',
                  priority: 20,
                  when: { flag: altFlag },
                  summary: `因为你提前介入，「${title}」被扭转成更有利于揭开真相的局面。`,
                  worldBookEntry: `第 ${triggerDay} 日，「${title}」因玩家介入出现转机。`,
                },
                {
                  id: `${evId}_def`,
                  label: '默认走向',
                  priority: 5,
                  summary: `「${title}」按既定轨迹爆发，留下新的悬念。`,
                  worldBookEntry: `第 ${triggerDay} 日，「${title}」如期发生。`,
                },
              ],
              defaultAftermath: {
                summary: `「${title}」落幕，局势进入下一阶段。`,
                worldBookEntry: `第 ${triggerDay} 日发生了「${title}」。`,
              },
              status: 'planned',
            },
          },
        ],
      },
    };
  }

  // 7. Add Ending
  if (/结局/i.test(text)) {
    const title = extractQuotedOrAfter(text, [/结局\s*([^\s，。！？,]{2,14})/], '余烬中的真相');
    const id = uid('end');
    const reqFlag = `${id}_flag`;
    return {
      mode: 'offline_parser',
      reply: `已拟定新结局「${title}」（触发条件暂设为 Flag: \`${reqFlag}\`）。应用后可在「大事件导演台 → 结局树与反事实沙盘」中继续调整条件并测试触发。`,
      command: {
        author: 'co_creator_ai',
        reason: `AI 共创：新增结局「${title}」`,
        ops: [
          {
            type: 'upsert_ending',
            ending: {
              id,
              title,
              subtitle: '自定义分支结局',
              priority: 50,
              when: { flag: reqFlag },
              epilogue: `风波平息之后，你与幸存的人们迎来了「${title}」。那些曾经被掩埋的选择，终于在此刻尘埃落定。`,
              unlockOmniscient: true,
            },
          },
        ],
      },
    };
  }

  // 8. Add Objective / Chapter Guidance
  if (/目标|指引|任务/i.test(text)) {
    const title = extractQuotedOrAfter(text, [/(?:目标|指引|任务)\s*([^\s，。！？,]{2,16})/], '调查现场异样');
    const id = uid('obj');
    return {
      mode: 'offline_parser',
      reply: `已拟定章节引导目标「${title}」，会显示在玩家左上角可折叠指引栏中。`,
      command: {
        author: 'co_creator_ai',
        reason: `AI 共创：新增引导目标「${title}」`,
        ops: [
          {
            type: 'upsert_objective',
            objective: {
              id,
              title,
              hint: `前往「${targetMap.displayName}」查看微光热点或与关键角色交谈。`,
              doneWhen: { flag: `${id}_done` },
            },
          },
        ],
      },
    };
  }

  return {
    mode: 'offline_parser',
    reply:
      '当前为「零 Key 离线规则引擎」，我已能直接处理这些共创指令：\n' +
      '• 「新增角色 叫艾伦 身份是记者」\n' +
      '• 「为角色新增弧光阶段「决裂」」\n' +
      '• 「在当前地图添加证物「染血怀表」」\n' +
      '• 「在当前地图设置隔音区」\n' +
      '• 「给当前地图的门加锁」\n' +
      '• 「第2天新增大事件「暴风雨停电」」\n' +
      '• 「新增结局「破晓协定」」\n' +
      '• 「新增目标「调查大厅脚印」」\n' +
      '如需完全自由的自然语言共创，可在左侧「BYOK 模型与诊断」配置 Gemini / OpenAI 兼容密钥。',
  };
}

export async function proposeCoCreatorCommand(
  llmConfig: LLMConfig,
  world: WorldPack,
  selectedMapId: string,
  prompt: string,
  _history: CoCreatorMessage[]
): Promise<CoCreatorResponse> {
  const tier: ModelTier | null =
    llmConfig.reasoning.provider !== 'offline' && llmConfig.reasoning.apiKey.trim()
      ? 'reasoning'
      : llmConfig.balanced.provider !== 'offline' && llmConfig.balanced.apiKey.trim()
        ? 'balanced'
        : null;

  if (tier) {
    const compactState = {
      name: world.name,
      selectedMapId,
      maps: world.maps.map((m) => ({
        mapId: m.mapId,
        displayName: m.displayName,
        size: `${m.width}x${m.height}`,
        warps: m.warps.map((w) => ({ id: w.id, label: w.label, x: w.x, y: w.y, targetMapId: w.targetMapId })),
      })),
      characters: world.characters.map((c) => ({ id: c.id, name: c.name, title: c.title, role: c.role })),
      evidences: (world.evidences || []).map((e) => ({ id: e.id, name: e.name })),
      timelineEvents: world.timelineEvents.map((e) => ({ id: e.id, title: e.title, triggerDay: e.triggerDay })),
      endings: (world.endings || []).map((e) => ({ id: e.id, title: e.title, priority: e.priority })),
    };

    const sys =
      '你是 AIRP_RPG 游戏共创工作台的架构助手。根据创作者的自然语言指令，输出结构化 EditOp 数组来修改世界包。' +
      '严格只输出 JSON：{ "reply": string, "reason": string, "ops": EditOp[] }。' +
      '支持的 EditOp type：set_world_meta, set_tile_collision, upsert_warp, delete_warp, upsert_hotspot, delete_hotspot, upsert_anchor, delete_anchor, upsert_acoustic_zone, delete_acoustic_zone, upsert_character, delete_character, upsert_timeline_event, delete_timeline_event, upsert_evidence, delete_evidence, upsert_secret, delete_secret, upsert_ending, delete_ending, upsert_objective, delete_objective。' +
      '所有 mapId 必须存在于当前世界；若创作者希望新增内容，必须提供完整的合法对象字段。';

    const usr = `当前世界摘要：${JSON.stringify(compactState)}\n创作者指令：${prompt}`;
    const parsed = (await NarrativeKernel.callStructuredJson(llmConfig, tier, sys, usr)) as {
      reply?: string;
      reason?: string;
      ops?: unknown;
    } | null;

    if (parsed && typeof parsed === 'object') {
      if (parsed.ops !== undefined) {
        const checked = validateEditOpsBatch(parsed.ops, world);
        if (!checked.valid) {
          return {
            mode: 'llm',
            reply: `模型生成的变更指令未通过严格校验，已整批拦截（不会部分写入）：\n${checked.errors.slice(0, 4).map((e) => `• ${e}`).join('\n')}`,
          };
        }
        return {
          mode: 'llm',
          reply: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply : '已生成结构化变更草案，请核对下方 Diff 与体检结果后应用。',
          command: {
            author: 'co_creator_ai',
            reason: typeof parsed.reason === 'string' && parsed.reason.trim() ? parsed.reason : `AI 共创：${prompt.slice(0, 24)}`,
            ops: checked.ops,
          },
        };
      }
      if (typeof parsed.reply === 'string' && parsed.reply.trim()) {
        return { mode: 'llm', reply: parsed.reply };
      }
    }
  }

  const offline = parseOffline(world, selectedMapId, prompt);
  if (offline.command) {
    const checked = validateEditOpsBatch(offline.command.ops, world);
    if (!checked.valid) {
      return {
        mode: 'offline_parser',
        reply: `离线草案未通过结构校验，已拦截：\n${checked.errors.slice(0, 4).map((e) => `• ${e}`).join('\n')}`,
      };
    }
    offline.command.ops = checked.ops;
  }
  return offline;
}
