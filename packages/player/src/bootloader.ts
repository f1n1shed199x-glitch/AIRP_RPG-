import { BundledProject, PublishConfig, SkinPack, WorldPack } from '@airp/schema';
import { OAKBROOK_PUBLISH_CONFIG, OAKBROOK_SKIN, OAKBROOK_WORLD } from '@airp/engine';

declare global {
  interface Window {
    __AIRP_BUNDLED_PROJECT__?: BundledProject;
  }
}

export interface BootstrappedProject {
  source: 'singlefile_inline' | 'static_web_bundle' | 'fallback_sample';
  worldPack: WorldPack;
  skinPack: SkinPack;
  publishConfig: PublishConfig;
}

/**
 * 3-tier Player Runtime Bootloader:
 * 1. window.__AIRP_BUNDLED_PROJECT__ (single-file offline .html mode)
 * 2. ./bundle/world.json + ./bundle/skin.json (static Web+PWA relative path mode)
 * 3. Fallback built-in sample (when opened standalone in dev)
 */
export async function bootStandaloneProject(): Promise<BootstrappedProject> {
  // Tier 1: Single-file injected project
  if (typeof window !== 'undefined' && window.__AIRP_BUNDLED_PROJECT__) {
    const bundled = window.__AIRP_BUNDLED_PROJECT__;
    return {
      source: 'singlefile_inline',
      worldPack: bundled.worldPack,
      skinPack: bundled.skinPack,
      publishConfig: bundled.publishConfig,
    };
  }

  // Tier 2: Relative-path static Web+PWA bundle
  try {
    const [worldRes, skinRes] = await Promise.all([
      fetch('./bundle/world.json'),
      fetch('./bundle/skin.json'),
    ]);
    if (worldRes.ok && skinRes.ok) {
      const worldPack = (await worldRes.json()) as WorldPack;
      const skinPack = (await skinRes.json()) as SkinPack;
      let publishConfig: PublishConfig = {
        gameTitle: worldPack.name,
        shortName: worldPack.name.slice(0, 12),
        version: '1.0.0',
        introText: worldPack.tagline || '',
        lockChronicleToPlayerView: true,
        themeColor: '#0f172a',
        enableTouchControlsAuto: true,
      };
      try {
        const pubRes = await fetch('./bundle/publish.json');
        if (pubRes.ok) publishConfig = (await pubRes.json()) as PublishConfig;
      } catch {
        // optional publish.json
      }
      return {
        source: 'static_web_bundle',
        worldPack,
        skinPack,
        publishConfig,
      };
    }
  } catch {
    // ignore fetch error when running outside bundled directory
  }

  // Tier 3: Fallback
  return {
    source: 'fallback_sample',
    worldPack: OAKBROOK_WORLD,
    skinPack: OAKBROOK_SKIN,
    publishConfig: OAKBROOK_PUBLISH_CONFIG,
  };
}
