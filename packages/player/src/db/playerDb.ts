import Dexie, { Table } from 'dexie';
import { GameSaveState, LLMConfig } from '@airp/schema';
import { DEFAULT_LLM_CONFIG } from '@airp/engine';

export interface SaveSlotRecord {
  slotId: string;
  savedAt: string;
  day: number;
  mapName: string;
  state: GameSaveState;
}

export interface SettingRecord {
  key: string;
  value: unknown;
}

class AirpPlayerDatabase extends Dexie {
  saves!: Table<SaveSlotRecord, string>;
  settings!: Table<SettingRecord, string>;

  constructor(worldId: string) {
    super(`airp_game_${worldId}`);
    this.version(1).stores({
      saves: 'slotId, savedAt',
      settings: 'key',
    });
  }
}

const dbPool = new Map<string, AirpPlayerDatabase>();

export function getPlayerDb(worldId: string): AirpPlayerDatabase {
  const safeId = worldId.replace(/[^a-zA-Z0-9_-]/g, '_');
  let db = dbPool.get(safeId);
  if (!db) {
    db = new AirpPlayerDatabase(safeId);
    dbPool.set(safeId, db);
  }
  return db;
}

export async function saveGameSlot(worldId: string, slotId: string, mapName: string, state: GameSaveState) {
  try {
    const db = getPlayerDb(worldId);
    await db.saves.put({
      slotId,
      savedAt: state.savedAt,
      day: state.day,
      mapName,
      state,
    });
  } catch {
    // Fallback for restricted file:// environments where IndexedDB may be disabled
    try {
      localStorage.setItem(`airp_game_${worldId}_save_${slotId}`, JSON.stringify({ slotId, savedAt: state.savedAt, day: state.day, mapName, state }));
    } catch {
      // ignore storage quota errors
    }
  }
}

export async function listGameSaves(worldId: string): Promise<SaveSlotRecord[]> {
  try {
    const db = getPlayerDb(worldId);
    const list = await db.saves.toArray();
    return list.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  } catch {
    const out: SaveSlotRecord[] = [];
    for (const slot of ['autosave', 'slot_1', 'slot_2', 'slot_3']) {
      const raw = localStorage.getItem(`airp_game_${worldId}_save_${slot}`);
      if (raw) {
        try {
          out.push(JSON.parse(raw));
        } catch {
          // ignore
        }
      }
    }
    return out;
  }
}

export async function loadGameSlot(worldId: string, slotId: string): Promise<GameSaveState | null> {
  try {
    const db = getPlayerDb(worldId);
    const rec = await db.saves.get(slotId);
    return rec?.state ?? null;
  } catch {
    const raw = localStorage.getItem(`airp_game_${worldId}_save_${slotId}`);
    if (!raw) return null;
    try {
      return (JSON.parse(raw) as SaveSlotRecord).state;
    } catch {
      return null;
    }
  }
}

export async function deleteGameSlot(worldId: string, slotId: string) {
  try {
    const db = getPlayerDb(worldId);
    await db.saves.delete(slotId);
  } catch {
    localStorage.removeItem(`airp_game_${worldId}_save_${slotId}`);
  }
}

export async function loadLLMConfig(worldId: string): Promise<LLMConfig> {
  try {
    const db = getPlayerDb(worldId);
    const rec = await db.settings.get('llm_config');
    if (rec?.value) return rec.value as LLMConfig;
  } catch {
    const raw = localStorage.getItem(`airp_game_${worldId}_llm_config`);
    if (raw) {
      try {
        return JSON.parse(raw) as LLMConfig;
      } catch {
        // ignore
      }
    }
  }
  return DEFAULT_LLM_CONFIG;
}

export async function saveLLMConfig(worldId: string, cfg: LLMConfig) {
  try {
    const db = getPlayerDb(worldId);
    await db.settings.put({ key: 'llm_config', value: cfg });
  } catch {
    localStorage.setItem(`airp_game_${worldId}_llm_config`, JSON.stringify(cfg));
  }
}
