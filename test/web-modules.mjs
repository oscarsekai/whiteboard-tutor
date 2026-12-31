// 讓測試直接載入前端的純函式：把前端的 @/、@shared/ 與 @player/ 路徑對到檔案，跟 web/vite.config.ts 的設定一樣。
import { registerHooks } from 'node:module';

const at = (dir) => new URL(dir, import.meta.url);
const ROOTS = { '@/': at('../web/src/'), '@shared/': at('../shared/'), '@player/': at('../player/') };

registerHooks({
  resolve(name, context, next) {
    const prefix = Object.keys(ROOTS).find((p) => name.startsWith(p));
    return next(prefix ? new URL(name.slice(prefix.length), ROOTS[prefix]).href : name, context);
  },
});
