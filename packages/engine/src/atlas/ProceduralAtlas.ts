import { CharacterCard, Facing, SkinPack } from '@airp/schema';

function shadeColor(hex: string, percent: number): string {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  const r = Math.min(255, Math.max(0, ((num >> 16) & 0xff) + Math.round(2.55 * percent)));
  const g = Math.min(255, Math.max(0, ((num >> 8) & 0xff) + Math.round(2.55 * percent)));
  const b = Math.min(255, Math.max(0, (num & 0xff) + Math.round(2.55 * percent)));
  return `rgb(${r},${g},${b})`;
}

export class ProceduralAtlas {
  private skin: SkinPack;
  private tileCache = new Map<string, HTMLCanvasElement>();
  private charSheetCache = new Map<string, HTMLCanvasElement>();
  private portraitCache = new Map<string, string>();
  private customImages = new Map<string, HTMLImageElement>();
  private onAssetLoaded?: () => void;

  constructor(skin: SkinPack, onAssetLoaded?: () => void) {
    this.skin = skin;
    this.onAssetLoaded = onAssetLoaded;
    this.preloadCustomSheets();
  }

  public updateSkin(skin: SkinPack) {
    this.skin = skin;
    this.tileCache.clear();
    this.charSheetCache.clear();
    this.portraitCache.clear();
    this.customImages.clear();
    this.preloadCustomSheets();
  }

  private preloadCustomSheets() {
    if (typeof Image === 'undefined') return;
    for (const [key, url] of Object.entries(this.skin.customSpriteSheets || {})) {
      if (!url) continue;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        this.customImages.set(key, img);
        this.onAssetLoaded?.();
      };
      img.src = url;
    }
  }

  public getCustomImage(key: string): HTMLImageElement | undefined {
    const img = this.customImages.get(key);
    return img && img.complete && img.naturalWidth > 0 ? img : undefined;
  }

  public getTile(tileKey: string): HTMLCanvasElement | HTMLImageElement | null {
    if (!tileKey) return null;
    const custom = this.getCustomImage(`tileset:${tileKey}`);
    if (custom) return custom;

    const cached = this.tileCache.get(tileKey);
    if (cached) return cached;

    const s = this.skin.pixelScale;
    const canvas = document.createElement('canvas');
    canvas.width = s;
    canvas.height = s;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingEnabled = false;

    this.drawProceduralTile(ctx, tileKey, s);
    this.tileCache.set(tileKey, canvas);
    return canvas;
  }

  private px(ctx: CanvasRenderingContext2D, s: number, x: number, y: number, w: number, h: number, color: string) {
    const scale = s / 16;
    ctx.fillStyle = color;
    ctx.fillRect(
      Math.round(x * scale),
      Math.round(y * scale),
      Math.max(1, Math.round(w * scale)),
      Math.max(1, Math.round(h * scale))
    );
  }

  private drawProceduralTile(ctx: CanvasRenderingContext2D, key: string, s: number) {
    const p = this.skin.palette;
    const draw = (x: number, y: number, w: number, h: number, c: string) => this.px(ctx, s, x, y, w, h, c);

    switch (key) {
      case 'grass': {
        draw(0, 0, 16, 16, p.grass);
        draw(2, 3, 2, 1, p.grassAccent);
        draw(10, 6, 2, 1, p.grassAccent);
        draw(5, 11, 2, 1, shadeColor(p.grass, -8));
        draw(12, 13, 2, 1, p.grassAccent);
        draw(7, 2, 1, 2, shadeColor(p.grass, -6));
        if (s === 32) {
          draw(3, 8, 1, 1, p.grassAccent);
          draw(13, 3, 1, 1, shadeColor(p.grass, 10));
        }
        break;
      }
      case 'path': {
        draw(0, 0, 16, 16, p.path);
        draw(1, 1, 6, 5, shadeColor(p.path, 6));
        draw(8, 2, 7, 5, shadeColor(p.path, -6));
        draw(2, 8, 6, 6, shadeColor(p.path, -5));
        draw(9, 9, 6, 5, shadeColor(p.path, 5));
        draw(0, 7, 16, 1, shadeColor(p.path, -14));
        draw(7, 0, 1, 16, shadeColor(p.path, -14));
        break;
      }
      case 'water': {
        draw(0, 0, 16, 16, p.water);
        draw(2, 3, 5, 1, p.waterHighlight);
        draw(9, 7, 5, 1, p.waterHighlight);
        draw(3, 12, 6, 1, shadeColor(p.water, -12));
        draw(11, 13, 3, 1, p.waterHighlight);
        break;
      }
      case 'wood_floor': {
        draw(0, 0, 16, 16, p.floor);
        for (let y = 0; y < 16; y += 4) {
          draw(0, y, 16, 1, p.floorAccent);
          draw((y * 3) % 14, y + 1, 1, 3, p.floorAccent);
          draw(2, y + 2, 5, 1, shadeColor(p.floor, 6));
        }
        break;
      }
      case 'stone_floor': {
        draw(0, 0, 16, 16, p.floor);
        draw(0, 0, 16, 1, p.floorAccent);
        draw(0, 8, 16, 1, p.floorAccent);
        draw(8, 0, 1, 8, p.floorAccent);
        draw(4, 8, 1, 8, p.floorAccent);
        draw(1, 2, 6, 5, shadeColor(p.floor, 5));
        draw(6, 10, 8, 5, shadeColor(p.floor, -4));
        break;
      }
      case 'rune_floor': {
        draw(0, 0, 16, 16, shadeColor(p.floor, -6));
        draw(1, 1, 14, 14, p.floor);
        draw(3, 3, 10, 1, p.glow);
        draw(3, 12, 10, 1, p.glow);
        draw(3, 3, 1, 10, p.glow);
        draw(12, 3, 1, 10, p.glow);
        draw(7, 6, 2, 4, p.uiAccent);
        draw(6, 7, 4, 2, p.uiAccent);
        break;
      }
      case 'carpet': {
        draw(0, 0, 16, 16, shadeColor(p.roof, -6));
        draw(1, 1, 14, 14, p.roof);
        draw(2, 2, 12, 1, p.furnitureAccent);
        draw(2, 13, 12, 1, p.furnitureAccent);
        draw(6, 6, 4, 4, shadeColor(p.roof, 10));
        break;
      }
      case 'wall_wood': {
        draw(0, 0, 16, 5, p.wallTop);
        draw(0, 5, 16, 11, p.wall);
        draw(0, 5, 16, 1, shadeColor(p.wall, 12));
        draw(4, 6, 1, 10, p.wallTop);
        draw(11, 6, 1, 10, p.wallTop);
        draw(0, 14, 16, 2, shadeColor(p.wall, -15));
        break;
      }
      case 'wall_stone': {
        draw(0, 0, 16, 5, p.wallTop);
        draw(0, 5, 16, 11, p.wall);
        draw(0, 5, 16, 1, shadeColor(p.wall, 15));
        draw(0, 10, 16, 1, p.wallTop);
        draw(5, 6, 1, 4, p.wallTop);
        draw(12, 6, 1, 4, p.wallTop);
        draw(8, 11, 1, 5, p.wallTop);
        break;
      }
      case 'roof': {
        draw(0, 0, 16, 16, p.roof);
        for (let y = 2; y < 16; y += 4) {
          draw(0, y, 16, 1, shadeColor(p.roof, -16));
          draw(0, y + 1, 16, 1, shadeColor(p.roof, 8));
        }
        break;
      }
      case 'door': {
        draw(0, 0, 16, 16, p.floor);
        draw(2, 1, 12, 14, shadeColor(p.furniture, -10));
        draw(3, 2, 10, 12, p.furniture);
        draw(10, 8, 2, 2, p.furnitureAccent);
        break;
      }
      case 'tree': {
        draw(5, 10, 6, 6, '#5c3c24');
        draw(2, 2, 12, 10, shadeColor(p.grass, -22));
        draw(3, 1, 10, 9, shadeColor(p.grass, -10));
        draw(4, 3, 6, 4, p.grassAccent);
        break;
      }
      case 'flowers': {
        draw(3, 4, 2, 2, '#f472b6');
        draw(10, 6, 2, 2, '#fde047');
        draw(6, 11, 2, 2, '#93c5fd');
        draw(4, 6, 1, 2, shadeColor(p.grass, -18));
        draw(11, 8, 1, 2, shadeColor(p.grass, -18));
        break;
      }
      case 'bed': {
        draw(2, 1, 12, 14, p.furniture);
        draw(3, 2, 10, 4, '#f8fafc');
        draw(3, 6, 10, 8, p.roof);
        draw(3, 6, 10, 2, p.furnitureAccent);
        break;
      }
      case 'bookshelf': {
        draw(1, 1, 14, 14, p.furniture);
        draw(2, 3, 12, 4, shadeColor(p.furniture, -22));
        draw(2, 9, 12, 4, shadeColor(p.furniture, -22));
        draw(3, 3, 2, 4, '#ef4444');
        draw(6, 3, 2, 4, '#3b82f6');
        draw(9, 3, 3, 4, '#eab308');
        draw(3, 9, 3, 4, '#10b981');
        draw(7, 9, 2, 4, '#a855f7');
        draw(10, 9, 2, 4, '#f97316');
        break;
      }
      case 'table':
      case 'counter': {
        draw(1, 2, 14, 10, p.furniture);
        draw(2, 3, 12, 8, shadeColor(p.furniture, 12));
        draw(2, 12, 2, 3, shadeColor(p.furniture, -18));
        draw(12, 12, 2, 3, shadeColor(p.furniture, -18));
        draw(5, 5, 6, 3, p.furnitureAccent);
        break;
      }
      case 'bench': {
        draw(1, 5, 14, 5, p.furniture);
        draw(2, 6, 12, 3, shadeColor(p.furniture, 10));
        draw(2, 10, 2, 4, shadeColor(p.furniture, -16));
        draw(12, 10, 2, 4, shadeColor(p.furniture, -16));
        break;
      }
      case 'fountain': {
        draw(1, 2, 14, 12, '#94a3b8');
        draw(3, 4, 10, 8, p.water);
        draw(6, 5, 4, 4, p.waterHighlight);
        draw(7, 3, 2, 4, '#e2e8f0');
        break;
      }
      case 'mailbox': {
        draw(7, 8, 2, 7, p.furniture);
        draw(3, 3, 10, 6, '#334155');
        draw(4, 4, 8, 4, '#64748b');
        draw(11, 2, 2, 4, '#ef4444');
        break;
      }
      case 'crates': {
        draw(2, 2, 12, 12, p.furniture);
        draw(3, 3, 10, 10, shadeColor(p.furniture, 10));
        draw(2, 7, 12, 2, shadeColor(p.furniture, -15));
        draw(7, 2, 2, 12, shadeColor(p.furniture, -15));
        break;
      }
      case 'lantern': {
        draw(6, 11, 4, 4, '#334155');
        draw(5, 4, 6, 7, p.glow);
        draw(6, 5, 4, 5, '#fffbeb');
        draw(4, 3, 8, 2, '#1e293b');
        break;
      }
      case 'podium': {
        draw(3, 2, 10, 12, p.furniture);
        draw(4, 3, 8, 5, p.furnitureAccent);
        draw(5, 4, 6, 3, '#f8fafc');
        break;
      }
      case 'banner': {
        draw(4, 1, 8, 13, p.uiAccent);
        draw(5, 2, 6, 10, shadeColor(p.uiAccent, -16));
        draw(7, 4, 2, 5, p.furnitureAccent);
        draw(3, 1, 10, 2, p.furnitureAccent);
        break;
      }
      case 'astrolabe': {
        draw(3, 11, 10, 4, p.furnitureAccent);
        draw(4, 3, 8, 8, p.glow);
        draw(5, 4, 6, 6, p.wallTop);
        draw(6, 5, 4, 4, p.furnitureAccent);
        draw(7, 6, 2, 2, '#ffffff');
        break;
      }
      case 'soil_untilled': {
        draw(0, 0, 16, 16, '#8b6a4b');
        draw(2, 3, 3, 2, '#73553a');
        draw(10, 9, 3, 2, '#9e7c5a');
        break;
      }
      case 'soil_tilled': {
        draw(0, 0, 16, 16, '#6e4a2d');
        draw(1, 3, 14, 2, '#57381f');
        draw(1, 8, 14, 2, '#57381f');
        draw(1, 13, 14, 2, '#57381f');
        break;
      }
      case 'crop_seed': {
        draw(0, 0, 16, 16, '#6e4a2d');
        draw(1, 3, 14, 2, '#57381f');
        draw(1, 8, 14, 2, '#57381f');
        draw(4, 4, 2, 2, '#d9f99d');
        draw(10, 9, 2, 2, '#d9f99d');
        break;
      }
      case 'crop_sprout': {
        draw(0, 0, 16, 16, '#4f3520');
        draw(3, 5, 4, 4, '#22c55e');
        draw(9, 6, 4, 4, '#4ade80');
        draw(6, 9, 4, 4, '#16a34a');
        break;
      }
      case 'crop_ripe': {
        draw(0, 0, 16, 16, '#5c3c24');
        draw(4, 2, 8, 5, '#22c55e');
        draw(4, 6, 8, 7, '#f59e0b');
        draw(6, 7, 4, 4, '#fde047');
        break;
      }
      case 'cauldron':
      case 'cauldron_idle': {
        draw(3, 5, 10, 9, '#1e293b');
        draw(4, 4, 8, 3, '#334155');
        draw(5, 5, 6, 2, '#475569');
        break;
      }
      case 'cauldron_primed': {
        draw(2, 11, 12, 3, p.glow);
        draw(3, 5, 10, 9, '#1e293b');
        draw(4, 4, 8, 3, '#38bdf8');
        draw(6, 3, 4, 2, '#bae6fd');
        break;
      }
      case 'cauldron_brewing': {
        draw(2, 11, 12, 3, p.uiAccent);
        draw(3, 5, 10, 9, '#1e293b');
        draw(4, 4, 8, 3, '#a855f7');
        draw(5, 1, 2, 2, '#f0abfc');
        draw(10, 2, 2, 2, '#c084fc');
        break;
      }
      case 'cauldron_ready': {
        draw(1, 10, 14, 4, '#fde047');
        draw(3, 5, 10, 9, '#1e293b');
        draw(4, 4, 8, 3, '#fbbf24');
        draw(6, 1, 4, 3, '#fef08a');
        break;
      }
      default: {
        draw(0, 0, 16, 16, p.floor);
      }
    }
  }

  /**
   * Returns a 4-column (frames 0..3) x 4-row (down, left, right, up) sprite sheet
   */
  public getCharacterSheet(
    charId: string,
    appearance: CharacterCard['appearance']
  ): HTMLCanvasElement | HTMLImageElement {
    const custom = this.getCustomImage(`char:${charId}`);
    if (custom) return custom;

    const cacheKey = `${charId}:${JSON.stringify(appearance)}:${this.skin.pixelScale}`;
    const cached = this.charSheetCache.get(cacheKey);
    if (cached) return cached;

    const frameW = this.skin.pixelScale;
    const frameH = Math.round(this.skin.pixelScale * 1.25);
    const canvas = document.createElement('canvas');
    canvas.width = frameW * 4;
    canvas.height = frameH * 4;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;

    const dirs: Facing[] = ['down', 'left', 'right', 'up'];
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 4; col++) {
        this.drawCharacterFrame(ctx, col * frameW, row * frameH, frameW, frameH, dirs[row], col, appearance);
      }
    }

    this.charSheetCache.set(cacheKey, canvas);
    return canvas;
  }

  private drawCharacterFrame(
    ctx: CanvasRenderingContext2D,
    ox: number,
    oy: number,
    fw: number,
    fh: number,
    facing: Facing,
    frame: number,
    app: CharacterCard['appearance']
  ) {
    const sx = fw / 16;
    const sy = fh / 20;
    const r = (x: number, y: number, w: number, h: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(
        ox + Math.round(x * sx),
        oy + Math.round(y * sy),
        Math.max(1, Math.round(w * sx)),
        Math.max(1, Math.round(h * sy))
      );
    };

    const bob = frame === 1 || frame === 3 ? -1 : 0;
    const leftLegY = frame === 1 ? 15 : 16;
    const rightLegY = frame === 3 ? 15 : 16;

    // Boots / Legs
    r(5, leftLegY, 2, 3, '#1e293b');
    r(9, rightLegY, 2, 3, '#1e293b');

    // Torso / Outfit
    r(4, 10 + bob, 8, 6, app.outfitPrimary);
    r(5, 11 + bob, 6, 4, app.outfitSecondary);

    // Arms swing
    const armShift = frame === 1 ? 1 : frame === 3 ? -1 : 0;
    r(3, 10 + bob + armShift, 1, 5, app.outfitPrimary);
    r(12, 10 + bob - armShift, 1, 5, app.outfitPrimary);

    // Cloak / Hood / Apron
    if (app.accessory === 'apron') {
      r(5, 12 + bob, 6, 4, '#f8fafc');
    } else if (app.accessory === 'cloak' || app.accessory === 'hood') {
      r(3, 10 + bob, 10, 6, shadeColor(app.outfitPrimary, -14));
      r(5, 11 + bob, 6, 4, app.outfitPrimary);
    } else if (app.accessory === 'scarf') {
      r(4, 9 + bob, 8, 2, app.outfitSecondary);
    }

    // Head
    r(4, 3 + bob, 8, 7, app.skinTone);

    // Hair
    r(4, 2 + bob, 8, 3, app.hairColor);
    if (facing === 'up') {
      r(4, 4 + bob, 8, 5, app.hairColor);
    } else {
      if (app.hairStyle === 'long') {
        r(3, 4 + bob, 2, 6, app.hairColor);
        r(11, 4 + bob, 2, 6, app.hairColor);
      } else if (app.hairStyle === 'bun') {
        r(6, 1 + bob, 4, 2, app.hairColor);
      } else if (app.hairStyle === 'spiky') {
        r(3, 1 + bob, 2, 2, app.hairColor);
        r(7, 1 + bob, 2, 2, app.hairColor);
        r(11, 1 + bob, 2, 2, app.hairColor);
      }
      // Eyes
      if (facing === 'down') {
        r(6, 6 + bob, 1, 2, '#0f172a');
        r(9, 6 + bob, 1, 2, '#0f172a');
        if (app.accessory === 'glasses') {
          r(5, 6 + bob, 3, 2, '#e2e8f0');
          r(8, 6 + bob, 3, 2, '#e2e8f0');
          r(6, 6 + bob, 1, 2, '#0f172a');
          r(9, 6 + bob, 1, 2, '#0f172a');
        }
      } else if (facing === 'left') {
        r(5, 6 + bob, 1, 2, '#0f172a');
      } else if (facing === 'right') {
        r(10, 6 + bob, 1, 2, '#0f172a');
      }
    }

    if (app.accessory === 'hat') {
      r(3, 1 + bob, 10, 2, app.outfitSecondary);
      r(5, 0 + bob, 6, 2, app.outfitPrimary);
    } else if (app.accessory === 'hood') {
      r(3, 2 + bob, 10, 3, app.outfitPrimary);
    }
  }

  public getPortraitDataUrl(char: CharacterCard): string {
    const customUrl = this.skin.customSpriteSheets?.[`portrait:${char.id}`];
    if (customUrl) return customUrl;

    const key = `${char.id}:${this.skin.id}`;
    const cached = this.portraitCache.get(key);
    if (cached) return cached;

    if (typeof document === 'undefined') return '';
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';
    ctx.imageSmoothingEnabled = false;

    // Background frame
    ctx.fillStyle = shadeColor(this.skin.palette.wallTop, 8);
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = shadeColor(char.appearance.outfitPrimary, -25);
    ctx.fillRect(4, 4, 56, 56);

    // Draw scaled portrait face/bust
    this.drawCharacterFrame(ctx, 8, 6, 48, 60, 'down', 0, char.appearance);
    const url = canvas.toDataURL('image/png');
    this.portraitCache.set(key, url);
    return url;
  }
}
