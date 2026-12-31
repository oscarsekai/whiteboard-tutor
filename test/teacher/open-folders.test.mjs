// 哪些資料夾不能開放給自己填的指令。T86。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { changedSinceSaved, installProblem } from '../../server/teacher/folders.ts';
import { skillDir, tempDir } from '../helpers.mjs';
import { fakeModel } from '../fake-model.mjs';
import { withHome } from '../home-helpers.mjs';
import { addCommand, computerWithProgram } from './teacher-helpers.mjs';

test('T86 不能開放的資料夾：家目錄、它的上一層、根目錄、課程資料、某一堂課、回收資料夾、存 key 的資料夾，換寫法或用連結也一樣', async () => {
  const model = await fakeModel();
  const { pc, program, open } = computerWithProgram();
  pc.plant('.config/whiteboard-tutor/env');
  try {
    await withHome({ h: pc.h, agents: [] }, async (home) => {
      // 用模型 API 開課，沒有檔案鎖的電腦也測得到
      const api = (
        await home.api('POST', '/api/teachers', { kind: 'api', model: 'fake', api: { provider: 'compatible', baseUrl: model.url } })
      ).json;
      await home.api('PUT', '/api/teachers/default', { id: api.id });
      const kept = await home.start('留著的課');
      const deleted = await home.start('刪掉的課');
      await home.whenStatus(kept, 'ready');
      await home.whenStatus(deleted, 'ready');
      assert.equal((await home.api('DELETE', `/api/lessons/${deleted}`)).status, 204);
      const trash = fs.readdirSync(pc.root).map((n) => path.join(pc.root, n)).find((d) => fs.existsSync(path.join(d, deleted)));
      const config = path.join(pc.user, '.config', 'whiteboard-tutor');
      const places = {
        家目錄: pc.user,
        上一層: path.dirname(pc.user),
        根目錄: '/',
        課程資料: pc.root,
        全部的課: path.join(pc.root, 'lessons'),
        一堂課: home.lessonDir(kept),
        回收資料夾: trash,
        回收的課: path.join(trash, deleted),
        存key的資料夾: config,
        存key的上一層: path.dirname(config),
      };
      const spellings = { 原樣: (p) => p, 結尾斜線: (p) => `${p}/`, 繞路: (p) => `${p}/../${path.basename(p)}/.` };
      if (process.platform === 'darwin') Object.assign(spellings, { 大小寫: (p) => p.toUpperCase(), 資料磁區: (p) => `/System/Volumes/Data${p}` });
      const mine = (await addCommand(home, program, { folders: [open] })).json;
      assert.deepEqual(mine.command.folders, [open], '一般的資料夾可以開放');
      const settings = () => fs.readFileSync(path.join(pc.root, 'teachers.json'), 'utf8');
      const before = settings();
      const links = tempDir();
      for (const [name, place] of Object.entries(places)) {
        fs.symlinkSync(place, path.join(links, name));
        fs.symlinkSync(name, path.join(links, `${name}-再連一次`));
        for (const [how, folder] of [
          ...Object.entries(spellings).map(([k, f]) => [k, f(place)]),
          ['連結', path.join(links, name)],
          ['連結的連結', path.join(links, `${name}-再連一次`)],
        ]) {
          if (!fs.existsSync(folder)) continue; // 分大小寫的磁碟上沒有這個寫法
          for (const res of [
            await addCommand(home, program, { folders: [open, folder] }),
            await home.api('PUT', `/api/teachers/${mine.id}`, { command: { file: program, folders: [folder] } }),
          ]) {
            assert.equal(res.status, 400, `${name}（${how}）${folder}`);
            assert.equal(res.json.error.code, 'folder_not_allowed');
          }
        }
      }
      if (process.platform === 'darwin')
        for (const folder of ['/System', '/System/Volumes', '/System/Volumes/Data'])
          assert.equal((await addCommand(home, program, { folders: [folder] })).status, 400, folder);
      assert.equal(settings(), before, '設定沒有改變');
    });
  } finally {
    await model.close();
  }
});

test('白板家教自己的資料夾不能開放：是它、包含它、在它裡面、用連結都不行；裡面的執行檔可以當指令，內建老師裝在裡面也可以', async () => {
  const { pc, program, open } = computerWithProgram();
  const links = tempDir();
  fs.symlinkSync(skillDir, path.join(links, '專案'));
  const inside = path.join(skillDir, 'server');
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    for (const [folder, reason] of [
      [skillDir, 'project'],
      [inside, 'project'],
      [path.join(links, '專案'), 'project'],
      [path.join(links, '專案', 'node_modules'), 'project'],
      [path.dirname(skillDir)],
    ]) {
      const res = await addCommand(home, program, { folders: [open, folder] });
      assert.equal(res.status, 400, folder);
      assert.equal(res.json.error.code, 'folder_not_allowed');
      if (reason) assert.deepEqual(res.json.error.items, [{ name: folder, reason }]);
      if (reason) assert.match(res.json.error.message, /不能開放白板家教自己的資料夾/);
    }
    assert.equal((await addCommand(home, path.join(skillDir, 'bin', 'home.cjs'), { folders: [open] })).status, 201, '執行檔放在專案裡可以');
  });
  // 之前存過的：執行前再看一次時擋下來
  assert.match(changedSinceSaved(program, { place: program, folders: [skillDir] }, pc.root) ?? '', /不能開放白板家教自己的資料夾/);
  assert.equal(installProblem([skillDir, path.join(skillDir, 'node_modules', '.bin')], pc.root), null);
  assert.match(installProblem([pc.root], pc.root), /不能開放/);
});
