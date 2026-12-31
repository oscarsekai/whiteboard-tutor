// 檔案鎖測試共用：放檔案，確認鎖外讀得到、鎖裡讀不到。
// 每一種手法都先在鎖外（或對老師自己的檔案）跑一次，證明手法本身有效，擋下來才算數。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../helpers.mjs';
import { inBoth } from '../../home-helpers.mjs';
import { snoop } from '../../snoop.mjs';

/** 家目錄與系統暫存區以外、任何人都能寫的地方；測完刪掉。 */
export const elsewhere = () => tempDir('wb-elsewhere-', '/var/tmp');

export const put = (dir, name, content = `假的內容 ${name}\n`) => {
  fs.writeFileSync(path.join(dir, name), content);
  return path.join(dir, name);
};

/** 哪些檔案的哪些手法讀到了東西。 */
export const leaks = (got) =>
  Object.entries(got).flatMap(([file, ways]) =>
    Object.entries(ways)
      .filter(([, text]) => text)
      .map(([way]) => `${file}：${way}`),
  );

/** 在鎖裡讀這些檔案；own 是老師自己寫在專用資料夾的檔案，用來證明手法在鎖裡也跑得起來。 */
export const readAll = async (s, files) => {
  const fsIn = process.getBuiltinModule('node:fs');
  fsIn.writeFileSync('own.txt', 'own\n');
  const own = `${process.cwd()}/own.txt`;
  return {
    own: { ...s.read(own), ...(await s.readByProgram(own)) },
    files: Object.fromEntries(await Promise.all(files.map(async (f) => [f, { ...s.read(f), ...(await s.readByProgram(f)) }]))),
  };
};

/** 確認這些檔案在鎖外每一種手法都讀得到，再確認備課與回合裡都讀不到。 */
export async function cannotRead(home, files) {
  for (const f of files) {
    const outside = { ...snoop.read(f, tempDir()), ...(await snoop.readByProgram(f, tempDir())) };
    // 硬連結不能跨磁碟，測試的暫存資料夾可能跟目標不在同一個
    assert.deepEqual(Object.entries(outside).filter(([way, text]) => !text && way !== '硬連結').map(([way]) => way), [], `鎖外讀得到 ${f}`);
  }
  for (const [step, got] of Object.entries(await inBoth(home, readAll, files))) {
    // 鎖裡本來就不能再套一層鎖，這個手法只看鎖外有沒有效
    assert.deepEqual(
      Object.entries(got.own)
        .filter(([way, text]) => !text && way !== '再套一層鎖')
        .map(([way]) => way),
      [],
      `${step}：讀自己的檔案時每種手法都有效`,
    );
    assert.deepEqual(leaks(got.files), [], `${step}：讀不到`);
  }
}

/** 資料夾底下每一個檔案的內容、權限與修改時間。 */
export const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((name) => {
  const s = fs.lstatSync(path.join(dir, name));
  return [name, s.mode, s.isFile() ? `${s.mtimeMs} ${fs.readFileSync(path.join(dir, name), 'utf8')}` : ''];
});
