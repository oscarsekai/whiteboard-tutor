// 打包測試共用：從一份專案的副本執行終端機的課堂工具與首頁。
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { choices, makeHome, newLesson, say, sendTurn, write } from '../helpers.mjs';
import { launch } from '../home-helpers.mjs';

/** 專案裡放成品的資料夾。 */
export const distOf = (project) => path.join(project, 'web', 'dist');
/** 成品資料夾裡有哪些，含打包到一半的。 */
export const inside = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
/** 專案不能寫的時候，成品放在課程資料的這裡。 */
export const spareOf = (h) => path.join(h.home, 'pages');

/** 跟 makeHome 一樣的工具，但是執行 project 這一份程式。 */
export function using(project, h = makeHome()) {
  const program = path.join(project, 'bin', 'whiteboard.mjs');
  return {
    ...h, readyMs: 60_000,
    run(args, { input = '' } = {}) {
      const { status, stdout, stderr } = spawnSync(process.execPath, [program, ...args], { encoding: 'utf8', env: h.env, input });
      return { status, stdout, stderr };
    },
    start: (args) => spawn(process.execPath, [program, ...args], { env: h.env, stdio: ['ignore', 'pipe', 'pipe'] }),
    home: h.home,
    launch: (args = []) => launch(h, { program: path.join(project, 'bin', 'home.cjs'), args }),
  };
}

/** 一堂寫了一回合的課。 */
export function lessonIn(h, title = '季風') {
  const dir = newLesson(h, title);
  sendTurn(h, dir, [say('開始'), write('a', '<p>板書</p>', 'board', '白板'), choices()]);
  return dir;
}

/** 讓這幾個資料夾不能寫，做完再改回來。 */
export async function readOnly(dirs, fn) {
  for (const dir of dirs) fs.chmodSync(dir, 0o500);
  try {
    return await fn();
  } finally {
    for (const dir of dirs) fs.chmodSync(dir, 0o700);
  }
}
