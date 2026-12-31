import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

const workspaceRoot = path.resolve(__dirname, '../..');

export default defineConfig({
  root: __dirname,
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': workspaceRoot,
      '@airp/schema': path.resolve(workspaceRoot, 'packages/schema/src/index.ts'),
      '@airp/engine': path.resolve(workspaceRoot, 'packages/engine/src/index.ts'),
      '@airp/player': path.resolve(workspaceRoot, 'packages/player/src/index.ts'),
    },
  },
  build: {
    outDir: path.resolve(workspaceRoot, 'packages/studio/public/runtime-templates/player-web'),
    emptyOutDir: true,
  },
});
