import {
  ArcRuntimeState,
  CharacterCard,
  DeltaSettlement,
  DeltaSettlementSchema,
  EvidenceDef,
  LLMConfig,
  ModelSlotConfig,
  OffscreenSceneSummary,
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
  npcArcStates?: Record<string, ArcRuntimeState>;
  brokenLieIds?: string[];
  playerEvidenceIds?: string[];
  directorImpulse?: string;
  isPrivate?: boolean;
  globalWorldBookAdditions: string[];
  activeEvent?: TimelineEvent;
  history: TheaterMessage[];
  playerInput: string;
}

export interface EvidencePresentResult {
  matchedLie: boolean;
  brokenLieId?: string;
  setFlagOnBreak?: string;
  narratorLine: string;
  reply: { npcId: string; name: string; text: string };
}

export interface ArcStagePreviewItem {
  stageId: string;
  stageLabel: string;
  phaseTag: 'initial' | 'liminal' | 'shifted';
  reply: string;
  toneNote: string;
  inertiaVisible: string;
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
   * Cache-friendly Prefix 1: World-level static rules & lore (shared across all NPCs & turns).
   */
  public static buildWorldStaticPrefix(world: WorldPack): string {
    const staticLore = world.globalWorldBook.join('\n- ');
    return [
      `你是沙盒角色扮演游戏《${world.name}》的旁白导演（Narrator Director）与在场角色扮演者。`,
      `核心规则：`,
      `1. 严格遵守有限信息视角：每个角色只能基于自身人设、合法证物与亲历/听闻记忆发言，不得上帝视角剧透他人未告知的秘密。`,
      `2. 严禁迎合玩家空口质问：若玩家未出示合法证物/证词就声称知晓隐秘真相，角色必须保持戒备、装傻或反击，绝不轻易认罪。`,
      `公共世界常识：\n- ${staticLore}`,
    ].join('\n');
  }

  /**
   * Cache-friendly Prefix 2: Character semi-static core identity, perception filters, arc stage & cover stories.
   */
  public static buildCharacterSemiStaticPrefix(
    npc: CharacterCard,
    arcState?: ArcRuntimeState,
    brokenLieIds?: string[]
  ): string {
    const stageDef = arcState
      ? npc.arcStages?.find((s) => s.id === arcState.stageId)
      : npc.arcStages?.[0];
    const filterNote = npc.perceptionFilters?.length
      ? npc.perceptionFilters.map((f) => `${f.topic}→${f.bias}`).join('；')
      : '无特殊偏见';
    const arcNote = stageDef
      ? `当前成长阶段：${stageDef.label}（旧习惯残余：${arcState?.inertiaNotes.join('；') || stageDef.inertiaNote}）`
      : '';
    const liminalNote = arcState?.liminal
      ? `【动摇缓冲态】正从旧立场动摇，说话偶尔流露矛盾与迟疑（${arcState.liminal.catalystHint || '仍试图维持旧姿态'}）`
      : '';
    const activeLies = (npc.lies || []).filter((l) => !brokenLieIds?.includes(l.id));
    const lieNote = activeLies.length
      ? `【未击穿的预制说辞】\n${activeLies.map((l) => `- 关于「${l.topic}」：坚持说辞“${l.coverStory}”`).join('\n')}`
      : '';
    const personalLore = npc.personalWorldBook.join('；') || '无';

    return [
      `【角色 ${npc.name} (${npc.id}) · ${npc.title}】`,
      `性格与背景：${npc.bio}`,
      `说话风格：${npc.speechStyle}`,
      `认知偏见滤镜：${filterNote}`,
      `个人认知边界：${personalLore}`,
      arcNote,
      liminalNote,
      lieNote,
    ]
      .filter(Boolean)
      .join('\n');
  }

  /**
   * Dynamic Suffix: Volatile per-turn state (time, weather, memories, dynamic news, active event, evidence).
   */
  public static buildDynamicTurnSuffix(ctx: TheaterTurnContext): string {
    const dynamicLore = ctx.globalWorldBookAdditions.length
      ? `\n最新公开新闻：\n- ${ctx.globalWorldBookAdditions.slice(-6).join('\n- ')}`
      : '';
    const castDynamic = ctx.participants
      .map((npc) => {
        const aff = ctx.npcAffinity[npc.id] ?? npc.initialAffinity;
        const memories = (ctx.npcMemories[npc.id] || []).slice(-6).join('；') || '暂无特别往事';
        const rumors = (ctx.npcRumors[npc.id] || []).slice(-4).join('；') || '暂无听闻传言';
        return `${npc.name}：好感 ${aff} | 隐藏秘密（仅契机与实锤成立时流露：${npc.hiddenSecret}） | 亲历记忆：${memories} | 听闻流言：${rumors}`;
      })
      .join('\n');
    const evidenceNames = (ctx.playerEvidenceIds || [])
      .map((id) => ctx.world.evidences?.find((e) => e.id === id)?.name || id)
      .join('、');
    const eventNote = ctx.activeEvent
      ? `\n【当前活跃大事件】${ctx.activeEvent.title}\n事件提要：${ctx.activeEvent.promptBrief}`
      : '';
    const impulseNote = ctx.directorImpulse ? `\n【导演引力念头】${ctx.directorImpulse}` : '';

    return [
      `\n当前场景：${ctx.mapName} | 第 ${ctx.day} 日 ${Math.floor(ctx.hour)}:00 | 天气/氛围：${ctx.weatherLabel}`,
      dynamicLore,
      eventNote,
      impulseNote,
      evidenceNames ? `玩家已合法掌握的证物（尚未主动出示前角色不知）：${evidenceNames}` : '',
      `\n在场角色实时状态：\n${castDynamic}`,
      `\n输出要求：先用 1 句凝练的中文旁白描写动作或氛围，随后由在场 1-2 位最相关角色自然回应玩家，保持沉浸感与鲜明口吻，总计 120-220 字。`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  /**
   * Build strictly ordered cache-friendly limited-perspective prompt context per participating NPC.
   */
  public static buildLimitedPerspectivePrompt(ctx: TheaterTurnContext): string {
    const prefix1 = this.buildWorldStaticPrefix(ctx.world);
    const prefix2 = ctx.participants
      .map((npc) =>
        this.buildCharacterSemiStaticPrefix(npc, ctx.npcArcStates?.[npc.id], ctx.brokenLieIds)
      )
      .join('\n\n');
    const suffix = this.buildDynamicTurnSuffix(ctx);
    return `${prefix1}\n\n${prefix2}\n${suffix}`;
  }

  /**
   * Generate a biased subjective memory string using the character's perception filters.
   */
  public static generateBiasedMemory(
    char: CharacterCard,
    rawFact: string,
    day: number
  ): { interpretation: string; biasTag?: string } {
    const matched = (char.perceptionFilters || []).find((f) => rawFact.includes(f.topic));
    if (matched) {
      return {
        interpretation: `第${day}日，${char.name}眼中的解读：${matched.bias}（源于：${rawFact}）`,
        biasTag: matched.topic,
      };
    }
    return {
      interpretation: `第${day}日，${rawFact}`,
    };
  }

  /**
   * Ace Attorney-style evidence presentation against a target NPC's cover stories.
   */
  public static async presentEvidenceTurn(
    llm: LLMConfig,
    ctx: TheaterTurnContext,
    evidence: EvidenceDef
  ): Promise<EvidencePresentResult> {
    const target = ctx.participants[0];
    const lie = (target.lies || []).find(
      (l) =>
        !ctx.brokenLieIds?.includes(l.id) &&
        l.brokenByEvidenceIds.includes(evidence.id)
    );

    if (lie) {
      // Deterministic core breakthrough with optional LLM flavor polish
      const systemPrompt = `${this.buildLimitedPerspectivePrompt(ctx)}\n\n玩家刚刚当众出示了致命证物【${evidence.name}】（${evidence.detail}），击穿了${target.name}关于「${lie.topic}」的谎言！请保留破防震惊的台词张力。`;
      const raw = await callClientDirectLLM(
        llm.reasoning,
        systemPrompt,
        `参考破防反应：${lie.brokenReaction}\n请返回 JSON：{"narrator":"一句氛围描写","text":"${target.name}的破防回应"}`,
        true,
        10000
      );
      let narratorLine = `你将【${evidence.name}】重重拍在桌上，空气骤然凝固。${target.name}的脸色瞬间失血！`;
      let replyText = lie.brokenReaction;
      if (raw) {
        const parsed = extractJsonBlock(raw) as { narrator?: string; text?: string } | null;
        if (parsed?.text?.trim()) replyText = parsed.text.trim();
        if (parsed?.narrator?.trim()) narratorLine = parsed.narrator.trim();
      }
      return {
        matchedLie: true,
        brokenLieId: lie.id,
        setFlagOnBreak: lie.setFlagOnBreak,
        narratorLine,
        reply: { npcId: target.id, name: target.name, text: replyText },
      };
    }

    // Check if this evidence already broke a lie or is unrelated
    const alreadyBroken = (target.lies || []).find(
      (l) => ctx.brokenLieIds?.includes(l.id) && l.brokenByEvidenceIds.includes(evidence.id)
    );
    if (alreadyBroken) {
      return {
        matchedLie: false,
        narratorLine: `${target.name}盯着桌上的【${evidence.name}】，沉默地别开视线。`,
        reply: {
          npcId: target.id,
          name: target.name,
          text: `我已经无话可说了……关于「${alreadyBroken.topic}」，那件东西确实证明我说谎了。`,
        },
      };
    }

    return {
      matchedLie: false,
      narratorLine: `你亮出了【${evidence.name}】，${target.name}目光微动，仔细打量了一番。`,
      reply: {
        npcId: target.id,
        name: target.name,
        text: evidence.relatedNpcIds?.includes(target.id)
          ? `这件「${evidence.name}」的确蹊跷……但我劝你最好先理清它的来龙去脉，单凭这个还定不了我的罪。`
          : `这东西确实值得留意，不过它与我刚才说的话并没有直接冲突。或许你该拿给更知情的人看。`,
      },
    };
  }

  /**
   * L1 Offscreen Encounter Summarizer (uses fast tier, zero verbose dialogue tokens).
   */
  public static async summarizeOffscreenEncounter(
    llm: LLMConfig,
    world: WorldPack,
    participants: CharacterCard[],
    mapName: string,
    day: number,
    hour: number
  ): Promise<OffscreenSceneSummary> {
    const names = participants.map((p) => p.name).join('与');
    const fallbackSummary = `第${day}日 ${Math.floor(hour)}:00，${names}在${mapName}短暂碰面，低声交换了几句关切与猜疑后各自散开。`;
    const fallbackSeed = `${participants[0].name}压低声音提醒${participants[1]?.name || '同伴'}留意庄园里的异常动静。`;

    const raw = await callClientDirectLLM(
      llm.fast,
      `你是后台因果摘要器。为两名角色在${mapName}的偶遇生成极短的 JSON 因果摘要，不要写长对白。`,
      `角色：${participants.map((p) => `${p.name}(${p.title}，秘密：${p.hiddenSecret})`).join('；')}\n时间：第${day}日 ${Math.floor(hour)}:00\n返回 JSON：{"summary":"一句话结果","dialogueSeed":"供偷听懒加载展开的一句核心冲突引子"}`,
      true,
      8000
    );

    let summary = fallbackSummary;
    let dialogueSeed = fallbackSeed;
    if (raw) {
      const parsed = extractJsonBlock(raw) as { summary?: string; dialogueSeed?: string } | null;
      if (parsed?.summary?.trim()) summary = parsed.summary.trim().slice(0, 180);
      if (parsed?.dialogueSeed?.trim()) dialogueSeed = parsed.dialogueSeed.trim().slice(0, 140);
    }

    return {
      id: `off_${day}_${Math.floor(hour)}_${participants.map((p) => p.id).join('_')}`,
      day,
      hour,
      mapId: world.maps.find((m) => m.displayName === mapName)?.mapId || world.maps[0].mapId,
      participantIds: participants.map((p) => p.id),
      summary,
      dialogueSeed,
    };
  }

  /**
   * L2 Eavesdropping Lazy Expansion (uses balanced tier only when player enters acoustic range).
   */
  public static async expandOverheardBeat(
    llm: LLMConfig,
    summary: OffscreenSceneSummary,
    participants: CharacterCard[]
  ): Promise<Array<{ speakerName: string; text: string }>> {
    if (summary.expandedLines?.length) return summary.expandedLines;
    const a = participants[0];
    const b = participants[1] || a;

    const raw = await callClientDirectLLM(
      llm.balanced,
      `你是潜行偷听演出器。根据既定因果摘要展开 2-3 句简短窃窃私语，绝不改变既定结果。`,
      `摘要：${summary.summary}\n引子：${summary.dialogueSeed}\n人物：${a.name}(${a.speechStyle})、${b.name}(${b.speechStyle})\n返回 JSON：{"lines":[{"speakerName":"...","text":"..."}]}`,
      true,
      9000
    );

    if (raw) {
      const parsed = extractJsonBlock(raw) as {
        lines?: Array<{ speakerName?: string; text?: string }>;
      } | null;
      if (parsed?.lines?.length) {
        const clean = parsed.lines
          .filter((l) => l.speakerName && l.text)
          .map((l) => ({ speakerName: String(l.speakerName), text: String(l.text) }));
        if (clean.length > 0) return clean;
      }
    }

    return [
      { speakerName: a.name, text: `“……你听见昨晚的动静了吗？别站太近，${summary.dialogueSeed}”` },
      { speakerName: b.name, text: `“嘘！走廊木板会响。这件事在查清前绝不能让外人知道。”` },
    ];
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
    // In private 1v1 mode never chime in; in public mode chime in only when relevant or by chance
    const isRelevantTopic = /大家|众人|谁|凶手|大家|怀疑|传闻|事件/.test(input);
    const shouldChimeIn = !ctx.isPrivate && Boolean(second) && (isRelevantTopic || Boolean(ctx.activeEvent) || Math.random() < 0.35);
    if (shouldChimeIn && second) {
      replies.push({
        npcId: second.id,
        name: second.name,
        text: `（在一旁插话）我也听见了，${lead.name}说得不无道理。若需要旁证，我可以作证。`,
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

  static async callStructuredJson(
    llmConfig: LLMConfig,
    tier: ModelTier,
    systemPrompt: string,
    userPrompt: string
  ): Promise<unknown | null> {
    const slot = llmConfig[tier];
    if (!slot || slot.provider === 'offline' || !slot.apiKey.trim()) return null;
    const raw = await callClientDirectLLM(slot, systemPrompt, userPrompt, true, 18000);
    if (!raw) return null;
    return extractJsonBlock(raw);
  }

  static async previewArcStageReplies(
    llmConfig: LLMConfig,
    world: WorldPack,
    character: CharacterCard,
    playerLine: string
  ): Promise<ArcStagePreviewItem[]> {
    const stages = character.arcStages || [];
    const firstStage = stages[0];
    const lastStage = stages.length > 1 ? stages[stages.length - 1] : stages[0];
    const line = playerLine.trim() || '你是不是还有什么没告诉我？';

    const stageSpecs: Array<{
      stageId: string;
      stageLabel: string;
      phaseTag: 'initial' | 'liminal' | 'shifted';
      context: string;
      inertia: string;
    }> = [
      {
        stageId: 'initial',
        stageLabel: '初始面具',
        phaseTag: 'initial',
        context: `尚未经历催化事件，严守原本设定与伪装。说话风格：${character.speechStyle}。隐藏秘密：${character.hiddenSecret}`,
        inertia: `维持固有习惯：${character.speechStyle}`,
      },
      {
        stageId: firstStage ? `liminal_${firstStage.id}` : 'liminal_default',
        stageLabel: firstStage ? `动摇过渡期（迈向「${firstStage.label}」）` : '动摇过渡期',
        phaseTag: 'liminal',
        context: firstStage
          ? `内心产生裂痕但尚未彻底切换，正在回避与试探之间拉扯。催化趋势：${firstStage.transitionText}`
          : '内心开始动摇，语气出现轻微停顿和防备松动，但仍会下意识回到旧的防御话术。',
        inertia: firstStage ? `旧习惯残余：${firstStage.inertiaNote}` : '仍会用原本的礼貌或冷漠掩饰迟疑。',
      },
      {
        stageId: lastStage ? lastStage.id : 'shifted_default',
        stageLabel: lastStage ? `蜕变阶段 · ${lastStage.label}` : '蜕变阶段 · 卸下伪装',
        phaseTag: 'shifted',
        context: lastStage
          ? `已完成成长蜕变：${lastStage.transitionText}。必须保留旧习惯残余：${lastStage.inertiaNote}`
          : `经历了关键打击后终于坦露部分心意，但骨子里仍带着「${character.speechStyle}」的惯性。`,
        inertia: lastStage ? lastStage.inertiaNote : `仍留有早期「${character.speechStyle}」的痕迹。`,
      },
    ];

    const activeTier: ModelTier =
      llmConfig.balanced.provider !== 'offline' && llmConfig.balanced.apiKey.trim()
        ? 'balanced'
        : llmConfig.reasoning.provider !== 'offline' && llmConfig.reasoning.apiKey.trim()
          ? 'reasoning'
          : 'fast';

    if (llmConfig[activeTier].provider !== 'offline' && llmConfig[activeTier].apiKey.trim()) {
      const sys = `你是《${world.name}》的角色演出审校助手。你要演示同一角色在三个成长弧光阶段，面对玩家同一句话时如何做到“平稳蜕变且保留旧习惯残余（不突然换人/不 OOC）”。严格只输出 JSON：{ "items": [{ "stageId": string, "reply": string, "toneNote": string, "inertiaVisible": string }] }`;
      const usr = `角色：${character.name}（${character.title}）\n简介：${character.bio}\n基础说话风格：${character.speechStyle}\n玩家台词：「${line}」\n请按以下三个阶段分别生成台词（每段 45-90 字，带简短动作描写）：\n${stageSpecs.map((s) => `- ${s.stageId} (${s.stageLabel}): ${s.context}`).join('\n')}`;
      const parsed = await NarrativeKernel.callStructuredJson(llmConfig, activeTier, sys, usr) as { items?: unknown } | null;
      if (parsed && Array.isArray(parsed.items) && parsed.items.length >= 3) {
        const safeItems = parsed.items.filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'));
        if (safeItems.length >= 3) {
          return stageSpecs.map((spec, idx) => {
            const hit = safeItems.find((it) => typeof it.stageId === 'string' && it.stageId === spec.stageId) || safeItems[idx];
            return {
              stageId: spec.stageId,
              stageLabel: spec.stageLabel,
              phaseTag: spec.phaseTag,
              reply: typeof hit?.reply === 'string' ? hit.reply : '',
              toneNote: typeof hit?.toneNote === 'string' ? hit.toneNote : spec.context.slice(0, 28),
              inertiaVisible: typeof hit?.inertiaVisible === 'string' ? hit.inertiaVisible : spec.inertia,
            };
          });
        }
      }
    }

    // Deterministic offline 3-stage comparison (works with zero API key)
    const shortSecret = character.hiddenSecret.slice(0, 22);
    return [
      {
        stageId: stageSpecs[0].stageId,
        stageLabel: stageSpecs[0].stageLabel,
        phaseTag: 'initial',
        reply: `（${character.name}神情镇定，指尖几乎没有停顿。）“你在说什么呢？关于「${line.slice(0, 14)}${line.length > 14 ? '…' : ''}」这种揣测，我听不懂，也没义务逐一解释。”`,
        toneNote: `完全维持初始防御面具（${character.speechStyle.slice(0, 24)}）`,
        inertiaVisible: `守口如瓶，将「${shortSecret}…」牢牢藏在话术背后。`,
      },
      {
        stageId: stageSpecs[1].stageId,
        stageLabel: stageSpecs[1].stageLabel,
        phaseTag: 'liminal',
        reply: `（${character.name}目光微微晃了一下，随即别过脸，沉默了两秒才压低声音。）“……别再用那种眼神问我了。我承认有些事没说全，但现在还不到能摊开的时候。”`,
        toneNote: '动摇过渡期：防备出现裂痕，开始用“沉默/延期”取代干脆否认',
        inertiaVisible: stageSpecs[1].inertia,
      },
      {
        stageId: stageSpecs[2].stageId,
        stageLabel: stageSpecs[2].stageLabel,
        phaseTag: 'shifted',
        reply: `（${character.name}呼出一口长气，抬眼时语气依旧克制，却不再回避你的视线。）“……既然话说到这里，我不再瞒你。有关「${shortSecret}…」的真相，我愿意和你一起面对——但别指望我立刻变得像个圣人。”`,
        toneNote: '蜕变阶段：态度与选择发生实质转向，但绝不凭空抹去原有性格',
        inertiaVisible: stageSpecs[2].inertia,
      },
    ];
  }
}
