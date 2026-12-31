import JSZip from 'jszip';
import { BundledProject, PublishConfig, SkinPack, WorldPack } from '@airp/schema';

function sanitizeFilename(name: string): string {
  return (name || 'airp-game').replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 48);
}

function escapeJsonForInlineScript(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function dataUrlToUint8Array(dataUrl: string): { bytes: Uint8Array; ext: string } | null {
  const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return null;
  const ext = match[1] === 'jpeg' ? 'jpg' : match[1].replace('+xml', '');
  const binStr = atob(match[2]);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  return { bytes, ext };
}

async function fetchTemplateText(path: string): Promise<string> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`模板文件缺失或加载失败：${path} (${res.status})`);
  return await res.text();
}

async function fetchTemplateBuffer(path: string): Promise<ArrayBuffer> {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`静态资产缺失：${path} (${res.status})`);
  return await res.arrayBuffer();
}

function buildExportManifest(publishConfig: PublishConfig): Record<string, unknown> {
  return {
    id: './',
    name: publishConfig.gameTitle,
    short_name: publishConfig.shortName.slice(0, 12),
    description: publishConfig.introText || publishConfig.gameTitle,
    start_url: './index.html',
    scope: './',
    display: 'standalone',
    theme_color: publishConfig.themeColor || '#0f172a',
    background_color: '#020617',
    icons: [
      { src: './pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: './pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
}

function buildCleanBundledProject(
  worldPack: WorldPack,
  skinPack: SkinPack,
  publishConfig: PublishConfig
): BundledProject {
  // Deep clone to ensure zero live creator state / zero API keys leak into export
  return {
    publishConfig: JSON.parse(JSON.stringify(publishConfig)),
    worldPack: JSON.parse(JSON.stringify(worldPack)),
    skinPack: JSON.parse(JSON.stringify(skinPack)),
    exportedAt: new Date().toISOString(),
  };
}

/**
 * Format 2: Portable Single-File Self-Contained HTML Game (.html)
 * Double-click offline file:// playable on Desktop/Mobile/Tablet.
 */
export async function exportSingleFileHtml(
  worldPack: WorldPack,
  skinPack: SkinPack,
  publishConfig: PublishConfig
): Promise<{ filename: string; bytes: number }> {
  const templateHtml = await fetchTemplateText('/runtime-templates/player-singlefile.html');
  const bundled = buildCleanBundledProject(worldPack, skinPack, publishConfig);
  const inlineScript = `<script>window.__AIRP_BUNDLED_PROJECT__=${escapeJsonForInlineScript(bundled)};</script>`;

  let html = templateHtml.replace(
    /<title>[\s\S]*?<\/title>/i,
    `<title>${publishConfig.gameTitle.replace(/[<>&]/g, '')}</title>`
  );
  if (html.includes('<!--AIRP_BUNDLE_INJECT-->')) {
    html = html.replace('<!--AIRP_BUNDLE_INJECT-->', inlineScript);
  } else {
    html = html.replace('</head>', `${inlineScript}\n</head>`);
  }

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const filename = `${sanitizeFilename(publishConfig.gameTitle)}_v${publishConfig.version}_portable.html`;
  triggerDownload(blob, filename);
  return { filename, bytes: blob.size };
}

async function populateStaticWebZip(
  targetFolder: JSZip,
  worldPack: WorldPack,
  skinPack: SkinPack,
  publishConfig: PublishConfig
) {
  const manifestText = await fetchTemplateText('/runtime-templates/manifest.json');
  const manifest = JSON.parse(manifestText) as { webFiles: string[] };

  for (const relFile of manifest.webFiles) {
    if (relFile === 'index.html') {
      let html = await fetchTemplateText(`/runtime-templates/player-web/${relFile}`);
      html = html.replace(
        /<title>[\s\S]*?<\/title>/i,
        `<title>${publishConfig.gameTitle.replace(/[<>&]/g, '')}</title>`
      );
      targetFolder.file('index.html', html);
    } else {
      const buf = await fetchTemplateBuffer(`/runtime-templates/player-web/${relFile}`);
      targetFolder.file(relFile, buf);
    }
  }

  // PWA Service Worker & Manifest & PNG Icons
  const swText = await fetchTemplateText('/runtime-templates/player-web/sw.js');
  targetFolder.file('sw.js', swText);
  targetFolder.file('manifest.json', JSON.stringify(buildExportManifest(publishConfig), null, 2));

  for (const iconFile of ['pwa-192x192.png', 'pwa-512x512.png', 'apple-touch-icon.png']) {
    try {
      const buf = await fetchTemplateBuffer(`/${iconFile}`);
      targetFolder.file(iconFile, buf);
    } catch {
      // optional icon fallback
    }
  }

  // Extract inline Data URLs from customSpriteSheets into ./bundle/assets/ for lazy loading
  const cleanSkin: SkinPack = JSON.parse(JSON.stringify(skinPack));
  const assetsFolder = targetFolder.folder('bundle/assets')!;
  for (const [assetKey, val] of Object.entries(cleanSkin.customSpriteSheets || {})) {
    const decoded = dataUrlToUint8Array(val);
    if (decoded) {
      const fileSafe = `${assetKey.replace(/[^a-zA-Z0-9_-]/g, '_')}.${decoded.ext}`;
      assetsFolder.file(fileSafe, decoded.bytes);
      cleanSkin.customSpriteSheets[assetKey] = `./bundle/assets/${fileSafe}`;
    }
  }

  targetFolder.file('bundle/world.json', JSON.stringify(worldPack, null, 2));
  targetFolder.file('bundle/skin.json', JSON.stringify(cleanSkin, null, 2));
  targetFolder.file('bundle/publish.json', JSON.stringify(publishConfig, null, 2));
}

/**
 * Format 1: Standard Static Web + PWA Game Bundle (.zip)
 */
export async function exportStaticWebPwaZip(
  worldPack: WorldPack,
  skinPack: SkinPack,
  publishConfig: PublishConfig
): Promise<{ filename: string; bytes: number }> {
  const zip = new JSZip();
  await populateStaticWebZip(zip, worldPack, skinPack, publishConfig);

  zip.file(
    'README.txt',
    `《${publishConfig.gameTitle}》Web + PWA 独立发行包\n\n部署方式：\n1. 将本压缩包解压至任意静态托管服务（GitHub Pages / Vercel / Cloudflare Pages / Nginx 子目录）。\n2. 全部资源采用纯相对路径（./），兼容任意子路径访问并支持 PWA 离线安装。\n3. 玩家存档与本机 BYOK 模型密钥均保存在终端浏览器的独立 IndexedDB（airp_game_${worldPack.id}）中。\n`
  );

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const filename = `${sanitizeFilename(publishConfig.gameTitle)}_v${publishConfig.version}_web_pwa.zip`;
  triggerDownload(blob, filename);
  return { filename, bytes: blob.size };
}

/**
 * Format 3: Native Cross-Platform Wrapper Template (Tauri 2 + Capacitor .zip)
 */
export async function exportNativeWrapperZip(
  worldPack: WorldPack,
  skinPack: SkinPack,
  publishConfig: PublishConfig
): Promise<{ filename: string; bytes: number }> {
  const zip = new JSZip();
  const safeId = worldPack.id.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'airpgame';
  const appIdentifier = `com.airp.${safeId}`;

  // Populate compiled static web game into dist/
  const distFolder = zip.folder('dist')!;
  await populateStaticWebZip(distFolder, worldPack, skinPack, publishConfig);

  // Root package.json with Tauri 2 & Capacitor scripts
  zip.file(
    'package.json',
    JSON.stringify(
      {
        name: safeId,
        version: publishConfig.version,
        private: true,
        scripts: {
          'tauri:dev': 'tauri dev',
          'tauri:build': 'tauri build',
          'cap:sync': 'cap sync',
          'cap:android': 'cap open android',
          'cap:ios': 'cap open ios',
        },
        devDependencies: {
          '@tauri-apps/cli': '^2.0.0',
          '@capacitor/cli': '^6.0.0',
          '@capacitor/core': '^6.0.0',
        },
      },
      null,
      2
    )
  );

  // Capacitor 6 config
  zip.file(
    'capacitor.config.ts',
    `import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: '${appIdentifier}',
  appName: '${publishConfig.gameTitle.replace(/'/g, "\\'")}',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
`
  );

  // Tauri 2 scaffold
  const tauriDir = zip.folder('src-tauri')!;
  tauriDir.file(
    'tauri.conf.json',
    JSON.stringify(
      {
        $schema: 'https://schema.tauri.app/config/2',
        productName: publishConfig.gameTitle,
        version: publishConfig.version,
        identifier: appIdentifier,
        build: {
          frontendDist: '../dist',
        },
        app: {
          windows: [
            {
              title: publishConfig.gameTitle,
              width: 1280,
              height: 800,
              resizable: true,
            },
          ],
        },
      },
      null,
      2
    )
  );
  tauriDir.file(
    'Cargo.toml',
    `[package]
name = "${safeId}"
version = "${publishConfig.version}"
edition = "2021"

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
tauri = { version = "2", features = [] }
serde = { version = "1", features = ["derive"] }
serde_json = "1"
`
  );
  tauriDir.file(
    'src/main.rs',
    `#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
`
  );

  zip.file(
    'README.md',
    `# ${publishConfig.gameTitle} — 跨平台原生封装工程模板 (Tauri 2 + Capacitor)

已自动将编译完成的独立纯客户端游戏资产写入 \`dist/\` 目录。

## 桌面端打包（Windows / macOS / Linux · Tauri 2）
\`\`\`bash
npm install
npm run tauri:build
\`\`\`

## 移动端打包（Android / iOS · Capacitor）
\`\`\`bash
npm install
npx cap add android   # 或 npx cap add ios
npm run cap:sync
npm run cap:android
\`\`\`
`
  );

  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  const filename = `${sanitizeFilename(publishConfig.gameTitle)}_v${publishConfig.version}_native_tauri_capacitor.zip`;
  triggerDownload(blob, filename);
  return { filename, bytes: blob.size };
}
