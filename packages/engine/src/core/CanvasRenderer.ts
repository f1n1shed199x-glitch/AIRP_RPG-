import {
  CharacterCard,
  Facing,
  ParticleRecipe,
  SkinPack,
  UniversalMap,
  WorldPack,
} from '@airp/schema';
import { ProceduralAtlas } from '../atlas/ProceduralAtlas';
import { EnvironmentParticles } from './EnvironmentParticles';
import { LiveNpcAgent } from './PrimitiveBehaviorEngine';

export interface StudioDebugOverlayOptions {
  showCollision?: boolean;
  showWarps?: boolean;
  showAnchors?: boolean;
  showHotspots?: boolean;
  showStatefulTiles?: boolean;
  showAcousticZones?: boolean;
  highlightTargetId?: string;
}

export interface RenderFrameState {
  world: WorldPack;
  skin: SkinPack;
  map: UniversalMap;
  player: {
    x: number;
    y: number;
    facing: Facing;
    animFrame: number;
  };
  npcs: LiveNpcAgent[];
  statefulTileStages: Record<string, number>;
  hour: number;
  weatherTag: string;
  activeParticleRecipe?: ParticleRecipe;
  ambientTint?: string;
  dt: number;
  usedHotspotIds?: string[];
  debugOverlay?: StudioDebugOverlayOptions;
}

const FACING_TO_ROW: Record<Facing, number> = {
  down: 0,
  left: 1,
  right: 2,
  up: 3,
};

const PLAYER_APPEARANCE: CharacterCard['appearance'] = {
  skinTone: '#f5cfa6',
  hairColor: '#2d2a32',
  outfitPrimary: '#d97706',
  outfitSecondary: '#fef3c7',
  accessory: 'scarf',
  hairStyle: 'short',
};

export class CanvasRenderer {
  private atlas: ProceduralAtlas;
  private particles = new EnvironmentParticles();
  private staticLayerCache = new Map<string, HTMLCanvasElement>();

  constructor(skin: SkinPack, onAssetLoaded?: () => void) {
    this.atlas = new ProceduralAtlas(skin, () => {
      this.staticLayerCache.clear();
      onAssetLoaded?.();
    });
  }

  public getAtlas(): ProceduralAtlas {
    return this.atlas;
  }

  public updateSkin(skin: SkinPack) {
    this.staticLayerCache.clear();
    this.atlas.updateSkin(skin);
  }

  public invalidateMapCache() {
    this.staticLayerCache.clear();
  }

  private getStaticMapCanvas(map: UniversalMap, skin: SkinPack): HTMLCanvasElement {
    const cacheKey = `${map.mapId}:${skin.id}:${skin.pixelScale}:${map.width}x${map.height}`;
    const existing = this.staticLayerCache.get(cacheKey);
    if (existing) return existing;

    const ts = skin.pixelScale;
    const canvas = document.createElement('canvas');
    canvas.width = map.width * ts;
    canvas.height = map.height * ts;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    for (const layer of map.layers) {
      if (layer.kind === 'overhead') continue;
      for (let y = 0; y < map.height; y++) {
        for (let x = 0; x < map.width; x++) {
          const tileKey = layer.data[y * map.width + x];
          if (!tileKey) continue;
          const tile = this.atlas.getTile(tileKey);
          if (tile) {
            ctx.drawImage(tile, x * ts, y * ts, ts, ts);
          }
        }
      }
    }

    this.staticLayerCache.set(cacheKey, canvas);
    return canvas;
  }

  public static computeViewport(
    canvas: HTMLCanvasElement,
    map: UniversalMap,
    skin: SkinPack,
    player: { x: number; y: number },
    isDebugOverlay: boolean
  ) {
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(240, Math.floor(rect.width));
    const cssH = Math.max(180, Math.floor(rect.height));
    const scaleX = cssW / Math.max(1, rect.width);
    const scaleY = cssH / Math.max(1, rect.height);

    const ts = skin.pixelScale;
    const targetDisplayTile = isDebugOverlay ? 36 : 48;
    const zoom = Math.max(1, Math.round(targetDisplayTile / ts));
    const displayTile = ts * zoom;

    const mapPixelW = map.width * displayTile;
    const mapPixelH = map.height * displayTile;

    let camX = player.x * displayTile - cssW / 2;
    let camY = player.y * displayTile - cssH / 2;

    if (mapPixelW <= cssW) {
      camX = -(cssW - mapPixelW) / 2;
    } else {
      camX = Math.max(0, Math.min(mapPixelW - cssW, camX));
    }

    if (mapPixelH <= cssH) {
      camY = -(cssH - mapPixelH) / 2;
    } else {
      camY = Math.max(0, Math.min(mapPixelH - cssH, camY));
    }

    const offsetX = -Math.round(camX);
    const offsetY = -Math.round(camY);

    return { cssW, cssH, scaleX, scaleY, displayTile, mapPixelW, mapPixelH, camX, camY, offsetX, offsetY };
  }

  public static screenToTile(
    canvas: HTMLCanvasElement,
    map: UniversalMap,
    skin: SkinPack,
    player: { x: number; y: number },
    clientX: number,
    clientY: number,
    isDebugOverlay = true
  ): { x: number; y: number } | null {
    const rect = canvas.getBoundingClientRect();
    const vp = CanvasRenderer.computeViewport(canvas, map, skin, player, isDebugOverlay);
    const px = (clientX - rect.left) * vp.scaleX;
    const py = (clientY - rect.top) * vp.scaleY;
    const tx = Math.floor((px - vp.offsetX) / vp.displayTile);
    const ty = Math.floor((py - vp.offsetY) / vp.displayTile);
    if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return null;
    return { x: tx, y: ty };
  }

  public render(canvas: HTMLCanvasElement, state: RenderFrameState) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vp = CanvasRenderer.computeViewport(canvas, state.map, state.skin, state.player, Boolean(state.debugOverlay));
    const { cssW, cssH, displayTile, mapPixelW, mapPixelH, offsetX, offsetY } = vp;

    const targetW = Math.floor(cssW * dpr);
    const targetH = Math.floor(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(canvas.width / cssW, canvas.height / cssH);
    ctx.imageSmoothingEnabled = false;

    // Fill backdrop
    ctx.fillStyle = state.skin.palette.wallTop;
    ctx.fillRect(0, 0, cssW, cssH);

    const ts = state.skin.pixelScale;

    // 1. Cached static map layers
    const staticCanvas = this.getStaticMapCanvas(state.map, state.skin);
    ctx.drawImage(staticCanvas, 0, 0, staticCanvas.width, staticCanvas.height, offsetX, offsetY, mapPixelW, mapPixelH);

    // 2. Stateful tiles (live evolution visuals)
    for (const st of state.world.statefulTiles) {
      if (st.mapId !== state.map.mapId) continue;
      const stageNum = state.statefulTileStages[st.id] ?? st.initialStage;
      const stageDef = st.stages.find((s) => s.stage === stageNum) || st.stages[0];
      const tile = this.atlas.getTile(stageDef.tileVisual);
      if (tile) {
        ctx.drawImage(tile, offsetX + st.x * displayTile, offsetY + st.y * displayTile, displayTile, displayTile);
      }
    }

    // 3. Subtle warp threshold indicator (ground chevron glow, zero text clutter)
    for (const w of state.map.warps) {
      const wx = offsetX + w.x * displayTile;
      const wy = offsetY + w.y * displayTile;
      ctx.fillStyle = state.skin.palette.glow;
      ctx.globalAlpha = 0.22 + 0.1 * Math.sin(performance.now() * 0.004);
      ctx.fillRect(wx + 4, wy + 4, w.width * displayTile - 8, w.height * displayTile - 8);
      ctx.globalAlpha = 1;
    }

    // 3b. Subtle glowing glint on unexplored interactive hotspots (guides player naturally)
    if (!state.debugOverlay) {
      const usedSet = new Set(state.usedHotspotIds || []);
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.005);
      for (const h of state.map.hotspots) {
        if (usedSet.has(h.id)) continue;
        if (h.effect.kind !== 'story_trigger' && h.effect.kind !== 'read') continue;
        const cx = offsetX + (h.x + h.width / 2) * displayTile;
        const cy = offsetY + (h.y + 0.35) * displayTile;
        ctx.save();
        ctx.globalAlpha = 0.35 + pulse * 0.5;
        ctx.fillStyle = '#fde047';
        ctx.beginPath();
        ctx.arc(cx, cy, 4 + pulse * 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 0.9;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Y-sorted entities (Player + NPCs in current mapId only)
    const charById = new Map(state.world.characters.map((c) => [c.id, c]));
    type DrawEntity = {
      id: string;
      x: number;
      y: number;
      facing: Facing;
      frame: number;
      appearance: CharacterCard['appearance'];
      bubble?: string;
      pulseOffsetY?: number;
      isPlayer?: boolean;
    };

    const entities: DrawEntity[] = [
      {
        id: 'player',
        x: state.player.x,
        y: state.player.y,
        facing: state.player.facing,
        frame: state.player.animFrame,
        appearance: PLAYER_APPEARANCE,
        isPlayer: true,
      },
    ];

    for (const npc of state.npcs) {
      if (npc.mapId !== state.map.mapId) continue;
      const card = charById.get(npc.id);
      if (!card) continue;
      entities.push({
        id: npc.id,
        x: npc.x,
        y: npc.y,
        facing: npc.facing,
        frame: npc.animFrame,
        appearance: card.appearance,
        bubble: npc.bubble,
        pulseOffsetY: npc.pulseOffsetY,
      });
    }

    entities.sort((a, b) => a.y - b.y);

    const spriteW = displayTile;
    const spriteH = Math.round(displayTile * 1.25);

    for (const ent of entities) {
      const sheet = this.atlas.getCharacterSheet(ent.id, ent.appearance);
      const fw = sheet.width / 4;
      const fh = sheet.height / 4;
      const row = FACING_TO_ROW[ent.facing];
      const col = ent.frame % 4;

      const drawX = Math.round(offsetX + ent.x * displayTile - spriteW / 2);
      const drawY = Math.round(offsetY + ent.y * displayTile - spriteH * 0.78 + (ent.pulseOffsetY || 0));

      // Ground shadow
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
      ctx.beginPath();
      ctx.ellipse(
        offsetX + ent.x * displayTile,
        offsetY + ent.y * displayTile + displayTile * 0.12,
        displayTile * 0.28,
        displayTile * 0.14,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();

      ctx.drawImage(sheet, col * fw, row * fh, fw, fh, drawX, drawY, spriteW, spriteH);

      // Subtle overhead lightweight activity/mood micro-bubble ONLY (NO floating nameplates!)
      if (ent.bubble && !state.debugOverlay) {
        const bx = Math.round(offsetX + ent.x * displayTile);
        const by = drawY - 12;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.beginPath();
        ctx.roundRect(bx - 12, by - 11, 24, 20, 6);
        ctx.fill();
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ent.bubble, bx, by);
      }
    }

    // 5. Overhead map layer
    for (const layer of state.map.layers) {
      if (layer.kind !== 'overhead') continue;
      for (let y = 0; y < state.map.height; y++) {
        for (let x = 0; x < state.map.width; x++) {
          const tileKey = layer.data[y * state.map.width + x];
          if (!tileKey) continue;
          const tile = this.atlas.getTile(tileKey);
          if (tile) {
            ctx.drawImage(tile, offsetX + x * displayTile, offsetY + y * displayTile, displayTile, displayTile);
          }
        }
      }
    }

    // 6. Time-of-day color temperature tint & weather ambient tint
    if (!state.debugOverlay) {
      const tint = state.world.calendar.timeTints.find(
        (t) => state.hour >= t.startHour && state.hour < t.endHour
      );
      if (tint && tint.rgba && tint.rgba !== 'rgba(255, 255, 255, 0)') {
        ctx.fillStyle = tint.rgba;
        ctx.fillRect(0, 0, cssW, cssH);
      }
      if (state.ambientTint && !state.map.indoor) {
        ctx.fillStyle = state.ambientTint;
        ctx.fillRect(0, 0, cssW, cssH);
      }

      // 7. Environment particles
      if (state.activeParticleRecipe) {
        const allowIndoor =
          state.activeParticleRecipe.kind === 'candle_sparks' ||
          state.activeParticleRecipe.kind === 'stardust';
        if (!state.map.indoor || allowIndoor) {
          this.particles.tickAndDraw(ctx, state.activeParticleRecipe, state.dt, cssW, cssH);
        }
      }
    }

    // 8. Studio Inspector Overlays (when rendered inside Studio Map Inspector)
    if (state.debugOverlay) {
      this.drawDebugOverlay(ctx, state, offsetX, offsetY, displayTile);
    }

    ctx.restore();
  }

  private drawDebugOverlay(
    ctx: CanvasRenderingContext2D,
    state: RenderFrameState,
    ox: number,
    oy: number,
    tilePx: number
  ) {
    const dbg = state.debugOverlay!;
    ctx.save();

    if (dbg.showCollision) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.32)';
      for (let y = 0; y < state.map.height; y++) {
        for (let x = 0; x < state.map.width; x++) {
          if (state.map.collision[y * state.map.width + x] === 1) {
            ctx.fillRect(ox + x * tilePx + 1, oy + y * tilePx + 1, tilePx - 2, tilePx - 2);
          }
        }
      }
    }

    if (dbg.showWarps) {
      for (const w of state.map.warps) {
        const highlighted = dbg.highlightTargetId === w.id;
        ctx.strokeStyle = highlighted ? '#fde047' : '#38bdf8';
        ctx.lineWidth = highlighted ? 3 : 2;
        ctx.fillStyle = highlighted ? 'rgba(253, 224, 71, 0.35)' : 'rgba(56, 189, 248, 0.25)';
        ctx.fillRect(ox + w.x * tilePx, oy + w.y * tilePx, w.width * tilePx, w.height * tilePx);
        ctx.strokeRect(ox + w.x * tilePx, oy + w.y * tilePx, w.width * tilePx, w.height * tilePx);
      }
    }

    if (dbg.showHotspots) {
      for (const h of state.map.hotspots) {
        const highlighted = dbg.highlightTargetId === h.id;
        ctx.strokeStyle = highlighted ? '#fde047' : '#f59e0b';
        ctx.lineWidth = highlighted ? 3 : 2;
        ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
        ctx.fillRect(ox + h.x * tilePx, oy + h.y * tilePx, h.width * tilePx, h.height * tilePx);
        ctx.strokeRect(ox + h.x * tilePx, oy + h.y * tilePx, h.width * tilePx, h.height * tilePx);
      }
    }

    if (dbg.showAnchors) {
      for (const a of state.map.anchors) {
        const highlighted = dbg.highlightTargetId === a.id || a.tags.includes(dbg.highlightTargetId || '');
        const cx = ox + (a.x + 0.5) * tilePx;
        const cy = oy + (a.y + 0.5) * tilePx;
        ctx.fillStyle = highlighted ? '#fde047' : '#22c55e';
        ctx.beginPath();
        ctx.arc(cx, cy, tilePx * 0.24, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (dbg.showStatefulTiles) {
      for (const st of state.world.statefulTiles) {
        if (st.mapId !== state.map.mapId) continue;
        ctx.strokeStyle = '#a855f7';
        ctx.lineWidth = 2;
        ctx.strokeRect(ox + st.x * tilePx + 2, oy + st.y * tilePx + 2, tilePx - 4, tilePx - 4);
      }
    }

    if (dbg.showAcousticZones && state.map.acousticZones) {
      for (const z of state.map.acousticZones) {
        const highlighted = dbg.highlightTargetId === z.id;
        ctx.save();
        ctx.fillStyle = highlighted ? 'rgba(253, 224, 71, 0.25)' : 'rgba(34, 211, 238, 0.14)';
        ctx.strokeStyle = highlighted ? '#fde047' : '#22d3ee';
        ctx.lineWidth = highlighted ? 3 : 2;
        ctx.setLineDash([5, 4]);
        const zx = ox + z.x * tilePx;
        const zy = oy + z.y * tilePx;
        const zw = z.width * tilePx;
        const zh = z.height * tilePx;
        ctx.fillRect(zx, zy, zw, zh);
        ctx.strokeRect(zx, zy, zw, zh);
        ctx.setLineDash([]);
        ctx.font = 'bold 10px sans-serif';
        ctx.fillStyle = '#a5f3fc';
        ctx.fillText(z.label, zx + 4, zy + 12);
        ctx.restore();
      }
    }

    ctx.restore();
  }
}
