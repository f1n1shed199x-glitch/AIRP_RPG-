import Dexie, { Table } from 'dexie';
import { LLMConfig, PublishConfig, SkinPack, WorldPack } from '@airp/schema';
import { DEFAULT_LLM_CONFIG } from '@airp/engine';

export interface StudioProjectRecord {
  id: string;
  name: string;
  updatedAt: string;
  worldPack: WorldPack;
  skinPack: SkinPack;
  publishConfig: PublishConfig;
}

export interface StudioBlobAssetRecord {
  id: string; // `${projectId}::${assetKey}`
  projectId: string;
  assetKey: string; // tileset:*, char:*, portrait:*, item:*, cover:*
  fileName: string;
  mimeType: string;
  byteSize: number;
  width: number;
  height: number;
  blob: Blob;
  updatedAt: string;
}

export interface StudioSettingRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

class AirpStudioDatabase extends Dexie {
  projects!: Table<StudioProjectRecord, string>;
  assets!: Table<StudioBlobAssetRecord, string>;
  settings!: Table<StudioSettingRecord, string>;

  constructor() {
    super('airp_studio_projects');
    this.version(1).stores({
      projects: 'id, updatedAt',
    });
    this.version(2).stores({
      projects: 'id, updatedAt',
      assets: 'id, projectId, assetKey, updatedAt',
      settings: 'key',
    });
  }
}

export const studioDb = new AirpStudioDatabase();

/**
 * In-memory LRU ImageBitmap cache backed by Dexie Blob storage.
 * Ensures zero-jank Canvas rendering and explicit GPU memory release via bitmap.close().
 */
class StudioImageBitmapCache {
  private cache = new Map<string, { bitmap: ImageBitmap; byteSize: number; lastAccess: number }>();
  private maxEntries = 64;

  public async getOrDecode(record: StudioBlobAssetRecord): Promise<ImageBitmap | null> {
    const hit = this.cache.get(record.id);
    if (hit) {
      hit.lastAccess = performance.now();
      return hit.bitmap;
    }
    if (typeof createImageBitmap !== 'function') return null;
    try {
      const bitmap = await createImageBitmap(record.blob);
      this.evictIfNeeded();
      this.cache.set(record.id, {
        bitmap,
        byteSize: record.byteSize,
        lastAccess: performance.now(),
      });
      return bitmap;
    } catch {
      return null;
    }
  }

  public has(id: string): boolean {
    return this.cache.has(id);
  }

  public release(id: string) {
    const hit = this.cache.get(id);
    if (hit) {
      hit.bitmap.close();
      this.cache.delete(id);
    }
  }

  public clear() {
    for (const entry of this.cache.values()) {
      entry.bitmap.close();
    }
    this.cache.clear();
  }

  public getStats(): { count: number; totalBytes: number } {
    let totalBytes = 0;
    for (const entry of this.cache.values()) totalBytes += entry.byteSize;
    return { count: this.cache.size, totalBytes };
  }

  private evictIfNeeded() {
    if (this.cache.size < this.maxEntries) return;
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, v] of this.cache.entries()) {
      if (v.lastAccess < oldestTime) {
        oldestTime = v.lastAccess;
        oldestKey = k;
      }
    }
    if (oldestKey) this.release(oldestKey);
  }
}

export const imageBitmapCache = new StudioImageBitmapCache();

export async function saveStudioProject(record: StudioProjectRecord) {
  await studioDb.projects.put({
    ...record,
    updatedAt: new Date().toISOString(),
  });
}

export async function listStudioProjects(): Promise<StudioProjectRecord[]> {
  const all = await studioDb.projects.toArray();
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteStudioProject(id: string) {
  await studioDb.projects.delete(id);
  const assets = await studioDb.assets.where('projectId').equals(id).toArray();
  for (const a of assets) imageBitmapCache.release(a.id);
  await studioDb.assets.where('projectId').equals(id).delete();
}

export async function putStudioBlobAsset(
  projectId: string,
  assetKey: string,
  file: File | Blob,
  fileName = 'asset.png'
): Promise<{ record: StudioBlobAssetRecord; dataUrl: string }> {
  const id = `${projectId}::${assetKey}`;
  imageBitmapCache.release(id);

  let width = 0;
  let height = 0;
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file);
      width = bmp.width;
      height = bmp.height;
      bmp.close();
    } catch {
      // ignore non-image dimensions
    }
  }

  const record: StudioBlobAssetRecord = {
    id,
    projectId,
    assetKey,
    fileName,
    mimeType: file.type || 'image/png',
    byteSize: file.size,
    width,
    height,
    blob: file,
    updatedAt: new Date().toISOString(),
  };

  await studioDb.assets.put(record);
  await imageBitmapCache.getOrDecode(record);
  const dataUrl = await blobToDataUrl(file);
  return { record, dataUrl };
}

export async function listProjectBlobAssets(projectId: string): Promise<StudioBlobAssetRecord[]> {
  const list = await studioDb.assets.where('projectId').equals(projectId).toArray();
  return list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function deleteStudioBlobAsset(id: string) {
  imageBitmapCache.release(id);
  await studioDb.assets.delete(id);
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function loadStudioLLMConfig(): Promise<LLMConfig> {
  try {
    const rec = await studioDb.settings.get('byok_llm_config');
    if (rec?.value) return rec.value as LLMConfig;
  } catch {
    // ignore
  }
  return DEFAULT_LLM_CONFIG;
}

export async function saveStudioLLMConfig(cfg: LLMConfig) {
  await studioDb.settings.put({
    key: 'byok_llm_config',
    value: cfg,
    updatedAt: new Date().toISOString(),
  });
}
