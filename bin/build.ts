// 先把前端建置好；沒先執行的話，npm start 會自己做。
import { builtWeb, sourceVersion } from '../lib/home/source.ts';

process.stdout.write(`${await builtWeb(sourceVersion())}\n`);
