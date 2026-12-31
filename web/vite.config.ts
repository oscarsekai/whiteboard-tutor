// 首頁、終端機白板頁、複習包共用的設定；三個入口各自的輸出與打包由 server/page/bundle.ts 決定。
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const at = (dir: string): string => path.join(import.meta.dirname, dir);

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { '@': at('src'), '@shared': at('../shared'), '@player': at('../player') } },
  build: { chunkSizeWarningLimit: 1500 },
});
