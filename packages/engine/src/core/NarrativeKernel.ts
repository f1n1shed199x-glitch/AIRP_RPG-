import {
  CharacterCard,
  DeltaSettlement,
  DeltaSettlementSchema,
  LLMConfig,
  ModelSlotConfig,
  TimelineEvent,
  WorldPack,
} from '@airp/schema';

export type ModelTier = 'reasoning' | 'balanced' | 'fast';

export interface TheaterMessage {
  id: string;
  speakerId: 'player' | 'narrator' | string;
  speakerName: string;
  text: string;
  timestamp: string;
}

export interface TheaterTurnContext {
  world: WorldPack;
  day: number;
  hour: number;
  weatherLabel: string;
  mapName: string;
  participants: CharacterCard[];
  npcAffinity: Record<string, number>;
  npcMemories: Record<string, string[]>;
  npcRumors: Record<string, string[]>;
  globalWorldBookAdditions: string[];
  activeEvent?: TimelineEvent;
  history: TheaterMessage[];
  playerInput: string;
}

export const DEFAULT_LLM_CONFIG: LLMConfig = {
  reasoning: { provider: 'offline', baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o' },
  balanced: { provider: 'offline', baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
  fast: { provider: 'offline', baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
};

async function callClientDirectLLM(
  slot: ModelSlotConfig,
  systemPrompt: string,
  userPrompt: string,
  expectJson = false,
  timeoutMs = 14000
): Promise<string | null> {
  if (!slot || slot.provider === 'offline' || !slot.apiKey.trim()) {
    return null;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    if (slot.provider === 'gemini_rest') {
      const model = slot.model.trim() || 'gemini-2.5-flash';
      const base = (slot.baseUrl.trim() || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/$/, '');
      const url = `${base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(slot.apiKey.trim())}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          generationConfig: {
            temperature: expectJson ? 0.35 : 0.8,
            ...(expectJson ? { responseMimeType: 'application/json' } : {}),
          },
        }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
    }

    // OpenAI-compatible protocol (OpenAI, OpenRouter, DeepSeek, Ollama, LM Studio)
    const base = (slot.baseUrl.trim() || 'https://api.openai.com/v1').replace(/\/$/, '');
    const url = `${base}/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${slot.apiKey.trim()}`,
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: slot.model.trim() || 'gpt-4o-mini',
        temperature: expectJson ? 0.35 : 0.8,
        ...(expectJson ? { response_format: { type: 'json_object' } } : {}),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.choices?.[0]?.message?.content ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractJsonBlock(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export class NarrativeKernel {
  /**
   * Build strictly isolated limited-perspective prompt context per participating NPC.
   */
  public static buildLimitedPerspectivePrompt(ctx: TheaterTurnContext): string {
    const worldBook = [...ctx.world.globalWorldBook, ...ctx.globalWorldBookAdditions].join('\n- ');
    const castBlocks = ctx.participants
      .map((npc) => {
        const aff = ctx.npcAffinity[npc.id] ?? npc.initialAffinity;
        const memories = (ctx.npcMemories[npc.id] || []).slice(-6).join('；') || '暂无特别往事';
        const rumors = (ctx.npcRumors[npc.id] || []).slice(-4).join('；') || '暂无听闻传言';
        const personalLore = npc.personalWorldBook.join('；') || '无';
        return [
          `【角色 ${npc.name} (${npc.id}) · ${npc.title}】`,
          `性格与背景：${npc.bio}`,
          `说话风格：${npc.speechStyle}`,
          `当前与玩家好感：${aff}（隐藏秘密仅在高好感或契机合适时含蓄流露：${npc.hiddenSecret}）`,
          `个人认知边界：${personalLore}`,
          `亲历记忆：${memories}`,
          `听闻流言：${rumors}`,
        ].join('\n');
      })
      .join('\n\n');

    const eventNote = ctx.activeEvent
      ? `\n【当前活跃大事件】${ctx.activeEvent.title}\n事件提要：${ctx.activeEvent.promptBrief}`
      : '';

    return [
      `你是沙盒角色扮演游戏《${ctx.world.name}》的旁白导演（Narrator Director）与在场角色扮演者。`,
      `严格遵守有限信息视角：每个角色只能基于自身人设、个人世界书、亲历记忆和听闻流言发言，不得上帝视角剧透他人未告知的秘密。`,
      `当前场景：${ctx.mapName} | 第 ${ctx.day} 日 ${Math.floor(ctx.hour)}:00 | 天气/氛围：${ctx.weatherLabel}`,
      `公共世界书：\n- ${worldBook}`,
      eventNote,
      `\n在场角色：\n${castBlocks}`,
      `\n输出要求：先用 1 句凝练的中文旁白描写动作或氛围，随后由在场 1-2 位最相关角色自然回应玩家，保持沉浸感与鲜明口吻，总计 120-220 字。`,
    ].join('\n');
  }

  public static async generateTheaterTurn(
    llm: LLMConfig,
    ctx: TheaterTurnContext
  ): Promise<{ narratorLine?: string; replies: Array<{ npcId: string; name: string; text: string }> }> {
    const systemPrompt = this.buildLimitedPerspectivePrompt(ctx);
    const historyText = ctx.history
      .slice(-8)
      .map((m) => `${m.speakerName}：${m.text}`)
      .join('\n');
    const userPrompt = `${historyText ? `此前对话：\n${historyText}\n\n` : ''}玩家发言/行动：${ctx.playerInput}\n\n请以 JSON 返回：{"narrator":"一句氛围描写","replies":[{"npcId":"角色id","text":"角色台词"}]}`;

    const raw = await callClientDirectLLM(llm.reasoning, systemPrompt, userPrompt, true);
    if (raw) {
      const parsed = extractJsonBlock(raw) as {
        narrator?: string;
        replies?: Array<{ npcId: string; text: string }>;
      } | null;
      if (parsed && Array.isArray(parsed.replies) && parsed.replies.length > 0) {
        const validIds = new Set(ctx.participants.map((p) => p.id));
        const replies = parsed.replies
          .filter((r) => r && typeof r.text === 'string' && r.text.trim().length > 0)
          .map((r) => {
            const npc = ctx.participants.find((p) => p.id === r.npcId) || ctx.participants[0];
            return { npcId: validIds.has(r.npcId) ? r.npcId : npc.id, name: npc.name, text: r.text.trim() };
          });
        if (replies.length > 0) {
          return {
            narratorLine: typeof parsed.narrator === 'string' ? parsed.narrator.trim() : undefined,
            replies,
          };
        }
      }
    }

    // Rich Offline Rule-Based Fallback (out-of-the-box playable with zero API key)
    return this.generateOfflineTheaterTurn(ctx);
  }

  private static generateOfflineTheaterTurn(
    ctx: TheaterTurnContext
  ): { narratorLine?: string; replies: Array<{ npcId: string; name: string; text: string }> } {
    const lead = ctx.participants[0];
    const second = ctx.participants[1];
    const input = ctx.playerInput.trim();
    const rumors = ctx.npcRumors[lead.id] || [];
    const aff = ctx.npcAffinity[lead.id] ?? lead.initialAffinity;

    const narratorLine = ctx.activeEvent
      ? `【${ctx.activeEvent.title}】${ctx.mapName}的气氛在${ctx.weatherLabel}中微微紧绷，${lead.name}抬眼望向你，留意着你的表态。`
      : `${ctx.mapName}里光影柔和，${lead.name}停下手中的动作，顺着你的话锋侧耳倾听。`;

    let leadReply = '';
    if (ctx.activeEvent) {
      leadReply = `既然你也关心「${ctx.activeEvent.title}」，那就太好了。你提到“${input.slice(0, 22)}”很有道理——${ctx.activeEvent.promptBrief.slice(0, 44)}我们正需要你的一锤定音。`;
    } else if (/秘密|密室|真相|水闸|星印|遗函/.test(input)) {
      leadReply =
        aff >= 35
          ? `压低声音说吧……其实我一直留心着这件事。${lead.hiddenSecret.replace(/^她|^他/, '我')}`
          : `你打听得真仔细呀。不过这件事眼下还不宜声张，等你在这边再多走动些日子，我自然会告诉你。`;
    } else if (/传闻|消息|最近|事件|活动/.test(input) && rumors.length > 0) {
      leadReply = `说起最近的风声——${rumors[rumors.length - 1]}`;
    } else if (/天气|雨|夜|宵禁|时间/.test(input)) {
      leadReply = `今天的「${ctx.weatherLabel}」确实特别，现在已近 ${Math.floor(ctx.hour)}:00，在${ctx.mapName}里办事可得留意作息。`;
    } else {
      const base = lead.greetings[ctx.history.length % lead.greetings.length];
      leadReply = `${base} 你刚说的“${input.slice(0, 20)}”让我挺有启发，之后有空再多聊聊吧。`;
    }

    const replies = [{ npcId: lead.id, name: lead.name, text: leadReply }];
    if (second) {
      replies.push({
        npcId: second.id,
        name: second.name,
        text: `我也听见了，${lead.name}说得在理。你若有什么盘算，随时算我一份。`,
      });
    }

    return { narratorLine, replies };
  }

  /**
   * Strict Delta Settlement Protocol with whitelist validation & numeric clamping.
   */
  public static async settleTheaterSession(
    llm: LLMConfig,
    ctx: TheaterTurnContext
  ): Promise<DeltaSettlement> {
    const validNpcIds = new Set(ctx.world.characters.map((c) => c.id));
    const validResourceIds = new Set(ctx.world.resources.map((r) => r.id));
    const validFlagKeys = new Set(Object.keys(ctx.world.storyFlags));
    if (ctx.activeEvent?.defaultAftermath.setFlags) {
      for (const k of Object.keys(ctx.activeEvent.defaultAftermath.setFlags)) validFlagKeys.add(k);
    }

    const transcript = ctx.history.map((m) => `${m.speakerName}: ${m.text}`).join('\n');
    const systemPrompt = [
      '你是严谨的游戏状态结算器。根据对话记录输出严格 JSON，用于安全更新沙盒游戏状态。',
      `允许的 npcId 白名单：${Array.from(validNpcIds).join(', ')}`,
      `允许的 resourceId 白名单：${Array.from(validResourceIds).join(', ')}`,
      `允许的 flag 白名单：${Array.from(validFlagKeys).join(', ') || '无'}`,
      'JSON 结构：{"summary":"一句话总结","memories":[{"npcId":"...","text":"..."}],"relationDeltas":{"npcId":5},"psychDeltas":{"npcId":{"axisId":4}},"resourceDeltas":{"resourceId":10},"setFlags":{"flagKey":true}}',
    ].join('\n');

    const raw = await callClientDirectLLM(
      llm.balanced,
      systemPrompt,
      `场景：${ctx.mapName}\n${ctx.activeEvent ? `关联大事件：${ctx.activeEvent.title}\n` : ''}对话记录：\n${transcript}`,
      true,
      12000
    );

    if (raw) {
      const parsed = extractJsonBlock(raw);
      const checked = DeltaSettlementSchema.safeParse(parsed);
      if (checked.success) {
        return this.sanitizeDelta(checked.data, ctx.world, validFlagKeys);
      }
    }

    // Safe deterministic fallback settlement
    const relationDeltas: Record<string, number> = {};
    const memories: Array<{ npcId: string; text: string }> = [];
    const resourceDeltas: Record<string, number> = {};
    const setFlags: Record<string, boolean> = {};

    const playerTurns = ctx.history.filter((m) => m.speakerId === 'player').length;
    const bonus = Math.min(12, Math.max(3, playerTurns * 3));

    for (const p of ctx.participants) {
      relationDeltas[p.id] = bonus;
      memories.push({
        npcId: p.id,
        text: ctx.activeEvent
          ? `第${ctx.day}日在${ctx.mapName}共同经历了「${ctx.activeEvent.title}」。`
          : `第${ctx.day}日在${ctx.mapName}进行了一番愉快交谈。`,
      });
    }

    if (ctx.activeEvent) {
      Object.assign(resourceDeltas, ctx.activeEvent.defaultAftermath.resourceDeltas || {});
      Object.assign(setFlags, ctx.activeEvent.defaultAftermath.setFlags || {});
      for (const [k, v] of Object.entries(ctx.activeEvent.defaultAftermath.relationDeltas || {})) {
        relationDeltas[k] = (relationDeltas[k] || 0) + v;
      }
    }

    return this.sanitizeDelta(
      {
        summary: ctx.activeEvent
          ? ctx.activeEvent.defaultAftermath.summary
          : `在${ctx.mapName}与${ctx.participants.map((p) => p.name).join('、')}深入交谈后，彼此关系更近了一步。`,
        memories,
        relationDeltas,
        psychDeltas: {},
        resourceDeltas,
        setFlags,
      },
      ctx.world,
      validFlagKeys
    );
  }

  public static sanitizeDelta(
    delta: DeltaSettlement,
    world: WorldPack,
    allowedFlags?: Set<string>
  ): DeltaSettlement {
    const npcMap = new Map(world.characters.map((c) => [c.id, c]));
    const resIds = new Set(world.resources.map((r) => r.id));
    const flagKeys = allowedFlags || new Set(Object.keys(world.storyFlags));

    const relationDeltas: Record<string, number> = {};
    for (const [k, v] of Object.entries(delta.relationDeltas || {})) {
      if (npcMap.has(k) && Number.isFinite(v)) relationDeltas[k] = clamp(Math.round(v), -20, 20);
    }

    const psychDeltas: Record<string, Record<string, number>> = {};
    for (const [npcId, axes] of Object.entries(delta.psychDeltas || {})) {
      const char = npcMap.get(npcId);
      if (!char) continue;
      const validAxes = new Set(char.psychAxes.map((a) => a.id));
      const cleanAxes: Record<string, number> = {};
      for (const [axId, val] of Object.entries(axes || {})) {
        if (validAxes.has(axId) && Number.isFinite(val)) cleanAxes[axId] = clamp(Math.round(val), -20, 20);
      }
      if (Object.keys(cleanAxes).length > 0) psychDeltas[npcId] = cleanAxes;
    }

    const resourceDeltas: Record<string, number> = {};
    for (const [k, v] of Object.entries(delta.resourceDeltas || {})) {
      if (resIds.has(k) && Number.isFinite(v)) resourceDeltas[k] = clamp(Math.round(v), -300, 300);
    }

    const setFlags: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(delta.setFlags || {})) {
      if (flagKeys.has(k) && typeof v === 'boolean') setFlags[k] = v;
    }

    const memories = (delta.memories || [])
      .filter((m) => npcMap.has(m.npcId) && m.text.trim().length > 0)
      .slice(0, 6)
      .map((m) => ({ npcId: m.npcId, text: m.text.trim().slice(0, 160) }));

    return {
      summary: (delta.summary || '交谈告一段落。').trim().slice(0, 280),
      memories,
      relationDeltas,
      psychDeltas,
      resourceDeltas,
      setFlags,
    };
  }

  /**
   * Studio AI Director Planner: generates a 3-stage Foreshadow -> Escalation -> Climax TimelineEvent arc.
   */
  public static async planTimelineArc(
    llm: LLMConfig,
    world: WorldPack,
    themeBrief: string,
    startDay: number
  ): Promise<TimelineEvent[]> {
    const mapIds = world.maps.map((m) => `${m.mapId}(${m.displayName})`).join(', ');
    const npcList = world.characters.map((c) => `${c.id}(${c.name}:${c.hiddenSecret})`).join('\n');
    const systemPrompt = [
      `你是《${world.name}》的大事件总导演。请围绕创作者主题生成 3 个递进式大事件（伏笔 → 升级 → 高潮）。`,
      `可用地图：${mapIds}`,
      `可用角色及秘密：\n${npcList}`,
      `返回严格 JSON：{"events":[{"title":"...","triggerDay":${startDay},"locationMapId":"有效mapId","involvedNpcIds":["有效npcId"],"foreshadowDays":1,"foreshadowRumor":"...","publicNotice":"...","promptBrief":"...","aftermathSummary":"...","worldBookEntry":"..."}]}`,
    ].join('\n');

    const raw = await callClientDirectLLM(
      llm.reasoning,
      systemPrompt,
      `剧情主题方向：${themeBrief || '结合角色秘密展开一场牵动全员的阶段性悬念与节庆高潮'}`,
      true,
      16000
    );

    const validMapIds = new Set(world.maps.map((m) => m.mapId));
    const validNpcIds = new Set(world.characters.map((c) => c.id));
    const fallbackMapId = world.maps[Math.min(1, world.maps.length - 1)]?.mapId || world.maps[0].mapId;
    const fallbackNpcs = world.characters.slice(0, 3).map((c) => c.id);

    if (raw) {
      const parsed = extractJsonBlock(raw) as { events?: Array<Record<string, unknown>> } | null;
      if (parsed && Array.isArray(parsed.events) && parsed.events.length > 0) {
        return parsed.events.slice(0, 3).map((ev, i) => {
          const loc = typeof ev.locationMapId === 'string' && validMapIds.has(ev.locationMapId) ? ev.locationMapId : fallbackMapId;
          const npcs = Array.isArray(ev.involvedNpcIds)
            ? (ev.involvedNpcIds.filter((id): id is string => typeof id === 'string' && validNpcIds.has(id)))
            : fallbackNpcs;
          return {
            id: `ev_ai_${Date.now().toString(36)}_${i + 1}`,
            title: String(ev.title || `AI 编排事件 #${i + 1}`),
            source: 'ai_planned' as const,
            triggerDay: Math.max(1, Number(ev.triggerDay) || startDay + i * 2),
            startHour: 10,
            endHour: 21,
            locationMapId: loc,
            involvedNpcIds: npcs.length > 0 ? npcs : fallbackNpcs,
            foreshadowDays: 1,
            foreshadowRumor: String(ev.foreshadowRumor || '镇上悄悄流传起一则意味深长的新传闻。'),
            publicNotice: String(ev.publicNotice || `第 ${startDay + i * 2} 日 · 特别事件即将开启。`),
            promptBrief: String(ev.promptBrief || themeBrief || '角色们因共同悬念齐聚一堂。'),
            scheduleOverrides: [],
            defaultAftermath: {
              summary: String(ev.aftermathSummary || '事件尘埃落定，留下了深远影响。'),
              worldBookEntry: String(ev.worldBookEntry || `第 ${startDay + i * 2} 日发生了重大变局。`),
              resourceDeltas: world.resources[0] ? { [world.resources[0].id]: 30 } : {},
            },
            status: 'planned' as const,
          };
        });
      }
    }

    // Offline intelligent template arc generator
    const topic = themeBrief.trim() || `${world.name}尘封秘辛`;
    const leadNpc = world.characters[0];
    const secondNpc = world.characters[1] || leadNpc;
    const primaryRes = world.resources[0]?.id;

    return [
      {
        id: `ev_ai_${Date.now().toString(36)}_1`,
        title: `【伏笔】${topic} · 异兆初现`,
        source: 'ai_planned',
        triggerDay: startDay,
        startHour: 10,
        endHour: 20,
        locationMapId: fallbackMapId,
        involvedNpcIds: fallbackNpcs.slice(0, 2),
        foreshadowDays: 1,
        foreshadowRumor: `${leadNpc?.name || '镇民'}最近神色凝重，似乎察觉到了与「${topic}」有关的微妙征兆。`,
        publicNotice: `第 ${startDay} 日 · 关于「${topic}」的首个线索将在${world.maps.find((m) => m.mapId === fallbackMapId)?.displayName || '主广场'}浮现。`,
        promptBrief: `围绕「${topic}」的初现端倪，${leadNpc?.name || '同伴'}隐约触及自身秘密（${leadNpc?.hiddenSecret || '一段过往'}），邀请玩家共同调查。`,
        scheduleOverrides: [],
        defaultAftermath: {
          summary: `你与${leadNpc?.name || '同伴'}确认了「${topic}」的真实存在，并锁定了下一步方向。`,
          worldBookEntry: `第 ${startDay} 日，「${topic}」的首批关键线索被记录在案。`,
          resourceDeltas: primaryRes ? { [primaryRes]: 20 } : {},
        },
        status: 'planned',
      },
      {
        id: `ev_ai_${Date.now().toString(36)}_2`,
        title: `【升级】${topic} · 立场交锋`,
        source: 'ai_planned',
        triggerDay: startDay + 2,
        startHour: 11,
        endHour: 21,
        locationMapId: fallbackMapId,
        involvedNpcIds: fallbackNpcs,
        foreshadowDays: 1,
        foreshadowRumor: `${secondNpc?.name || '众人'}对「${topic}」持有不同意见，所有人都在等待当面对质。`,
        publicNotice: `第 ${startDay + 2} 日 · 各方围绕「${topic}」展开公开磋商。`,
        promptBrief: `随着真相逼近，${leadNpc?.name || '一方'}与${secondNpc?.name || '另一方'}因各自立场产生分歧，玩家的调停与抉择将改写局势。`,
        scheduleOverrides: [],
        defaultAftermath: {
          summary: `在你的斡旋下，各方就「${topic}」达成临时共识，决定齐心迎接最终时刻。`,
          worldBookEntry: `第 ${startDay + 2} 日，围绕「${topic}」的分歧经由调停化为合作契机。`,
          resourceDeltas: primaryRes ? { [primaryRes]: 35 } : {},
        },
        status: 'planned',
      },
      {
        id: `ev_ai_${Date.now().toString(36)}_3`,
        title: `【高潮】${topic} · 终章揭晓`,
        source: 'ai_planned',
        triggerDay: startDay + 4,
        startHour: 12,
        endHour: 22,
        locationMapId: fallbackMapId,
        involvedNpcIds: fallbackNpcs,
        foreshadowDays: 2,
        foreshadowRumor: `所有伏笔终于汇聚，整个${world.name}都在议论第 ${startDay + 4} 日的最终揭晓。`,
        publicNotice: `第 ${startDay + 4} 日 · 「${topic}」迎来决定性终章！`,
        promptBrief: `全员齐聚见证「${topic}」的最终结局，尘封的秘密彻底水落石出，并开启${world.name}的新篇章。`,
        scheduleOverrides: [],
        defaultAftermath: {
          summary: `「${topic}」迎来圆满终章，这一天被永远镌刻进《${world.name}》的编年史。`,
          worldBookEntry: `第 ${startDay + 4} 日，「${topic}」尘埃落定，彻底改变了众人的命运轨迹。`,
          resourceDeltas: primaryRes ? { [primaryRes]: 60 } : {},
        },
        status: 'planned',
      },
    ];
  }
}
