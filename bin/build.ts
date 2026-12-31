// 先把網頁打包好；沒先執行的話，首頁與終端機的 serve、export 會自己做。
import path from 'node:path';
import { rootDir } from '../server/library/preferences.ts';
import { builtPages } from '../server/page/build.ts';
import { sourceVersion } from '../server/page/source.ts';

const { home } = await builtPages({ version: await sourceVersion(), dataRoot: rootDir(), logLevel: 'warn' });
process.stdout.write(`${path.dirname(home)}\n`);
