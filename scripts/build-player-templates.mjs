import fs from 'fs';
import path from 'path';
import { build } from 'vite';

const root = process.cwd();
const studioTemplatesDir = path.resolve(root, 'packages/studio/public/runtime-templates');
const rootPublicTemplatesDir = path.resolve(root, 'public/runtime-templates');

async function run() {
  fs.mkdirSync(studioTemplatesDir, { recursive: true });

  console.log('[AIRP] Building single-file Player Runtime template...');
  await build({
    configFile: path.resolve(root, 'packages/player/vite.config.singlefile.ts'),
    logLevel: 'warn',
  });

  const singleDistHtml = path.join(studioTemplatesDir, 'singlefile-dist/index.html');
  const singleTarget = path.join(studioTemplatesDir, 'player-singlefile.html');
  fs.copyFileSync(singleDistHtml, singleTarget);
  fs.rmSync(path.join(studioTemplatesDir, 'singlefile-dist'), { recursive: true, force: true });

  console.log('[AIRP] Building relative-path Web+PWA Player Runtime template...');
  await build({
    configFile: path.resolve(root, 'packages/player/vite.config.web.ts'),
    logLevel: 'warn',
  });

  const webDir = path.join(studioTemplatesDir, 'player-web');

  // Record manifest of built web assets so browser-side JSZip exporter knows exact relative files to bundle
  const webFiles = [];
  function walk(dir, relBase = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, rel);
      else webFiles.push(rel);
    }
  }
  walk(webDir);

  // Add default PWA sw.js & manifest.json templates to player-web/
  const swTemplate = `const CACHE_NAME = 'airp-game-cache-v1';
const CORE_ASSETS = ['./', './index.html', './manifest.json', './bundle/world.json', './bundle/skin.json', './bundle/publish.json'];
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request).then((resp) => {
      const copy = resp.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
      return resp;
    }).catch(() => caches.match('./index.html')))
  );
});
`;
  fs.writeFileSync(path.join(webDir, 'sw.js'), swTemplate, 'utf8');

  fs.writeFileSync(
    path.join(studioTemplatesDir, 'manifest.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), webFiles }, null, 2),
    'utf8'
  );

  // Mirror to /public/runtime-templates so root Studio Vite dev/build serves them at /runtime-templates/*
  fs.rmSync(rootPublicTemplatesDir, { recursive: true, force: true });
  fs.cpSync(studioTemplatesDir, rootPublicTemplatesDir, { recursive: true, force: true });
  console.log('[AIRP] Runtime templates ready:', {
    singleFileBytes: fs.statSync(singleTarget).size,
    webFiles,
  });
}

run().catch((err) => {
  console.error('[AIRP] Failed to build player templates:', err);
  process.exit(1);
});
