import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { playerModule } from '../server/page/page.mjs';

/** 播放器是一段原生 JavaScript，跟複習包用同一份原始碼，在這裡包成一個模組。 */
const player = (): Plugin => ({
  name: 'whiteboard-player',
  resolveId: (id) => (id === 'whiteboard-player' ? '\0whiteboard-player' : null),
  load: (id) => (id === '\0whiteboard-player' ? playerModule() : null),
});

export default defineConfig({
  plugins: [react(), player()],
  resolve: { alias: { '@': path.join(import.meta.dirname, 'src'), '@shared': path.join(import.meta.dirname, '..', 'shared') } },
  build: { chunkSizeWarningLimit: 1500 },
});
