// 檔案鎖與老師來源的設定：T84 沒有鎖就不能用、T85 自己填的指令只讀得到開放的資料夾、T86 哪些資料夾不能開放。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { changedSinceSaved, installProblem } from '../server/teacher/folders.ts';
import { commands, skillDir, tempDir } from './helpers.mjs';
import { COMMAND_TEACHER, contract, fakeComputer, fakeModel, until, withHome } from './home-helpers.mjs';

/** 新增一個自己填的指令；回傳 API 的回應。 */
const addCommand = (home, file, { args = [], folders = [] } = {}) => home.api('POST', '/api/teachers', { kind: 'command', name: '我的老師', command: { file, args, folders } });

test('T84 沒有檔案鎖工具，或系統不允許使用：本機的老師都不能選並說明原因，模型 API 照常上課', async () => {
  const refusing = path.join(tempDir(), 'lock');
  fs.writeFileSync(refusing, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  for (const [tool, reason] of [['/不存在/的工具', /找不到/], [refusing, /不能用/]]) {
    const pc = fakeComputer();
    const program = pc.plant('Documents/teacher.sh', COMMAND_TEACHER);
    fs.chmodSync(program, 0o755);
    const model = await fakeModel();
    try {
      await withHome({ h: pc.h, agents: ['claude', 'codex', 'agy'], env: { WHITEBOARD_TUTOR_LOCK_TOOL: tool } }, async (home) => {
        const mine = (await addCommand(home, program)).json;
        const { sources, defaultId, lock: status } = (await home.api('GET', '/api/teachers')).json;
        assert.equal(defaultId, null);
        assert.equal(status.ok, false);
        assert.deepEqual(sources.map((s) => s.id), ['claude', 'codex', 'agy', mine.id]);
        for (const s of sources) {
          assert.equal(s.available, false, s.name);
          assert.match(s.reason, reason);
          const res = await home.api('PUT', '/api/teachers/default', { id: s.id });
          assert.equal(res.status, 409, `${s.name} 不能選`);
          assert.equal(res.json.error.code, 'teacher_unavailable');
          assert.match(res.json.error.message, reason);
        }
        assert.equal((await home.api('POST', '/api/lessons', { topic: '光', mode: 'topic' })).json.error.code, 'no_teacher');

        const api = (await home.api('POST', '/api/teachers', { kind: 'api', name: '本機模型', model: 'fake', api: { provider: 'compatible', baseUrl: model.url } })).json;
        assert.equal(api.available, true);
        assert.equal((await home.api('PUT', '/api/teachers/default', { id: api.id })).json.defaultId, api.id);
        const id = await home.start('光');
        await home.whenStatus(id, 'ready');
        assert.ok(model.requests.length > 0);
        assert.equal(home.teacher.calls.length, 0, '本機的老師一次都沒有執行');
      });
    } finally {
      await model.close();
    }
  }
});

/** 一台有自己寫的老師程式的電腦：程式和其他檔案都在文件資料夾。 */
function computerWithProgram() {
  const pc = fakeComputer();
  const program = pc.plant('Documents/teacher.sh', COMMAND_TEACHER);
  fs.chmodSync(program, 0o755);
  const files = [pc.plant('Documents/日記.txt', '日記的內容'), pc.plant('Documents/開放/甲.txt', '甲的內容'), pc.plant('Documents/別的/乙.txt', '乙的內容')];
  return { pc, program, files, open: path.dirname(files[1]), closed: path.dirname(files[2]) };
}
/** 最近一回合每個檔案讀到什麼。 */
const readings = (home, id) => {
  const all = commands(home.lessonDir(id));
  const last = Math.max(...all.map((c) => c.turn));
  return all.filter((c) => c.turn === last && c.do === 'note').map((c) => c.html.replace(/<\/?p>/g, ''));
};

contract('T85 自己填的指令放在文件資料夾：沒開放資料夾時可以執行但讀不到旁邊的檔案，開放一個就只多讀得到那一個', async () => {
  const { pc, program, files, open, closed } = computerWithProgram();
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    const mine = (await addCommand(home, program, { args: [...files, path.join(open, '乙.txt')] })).json;
    assert.equal((await home.api('PUT', '/api/teachers/default', { id: mine.id })).status, 200);
    const id = await home.start('讀檔');
    await home.whenStatus(id, 'ready');
    assert.deepEqual(readings(home, id), ['讀不到', '讀不到', '讀不到', '讀不到']);

    const again = async (text) => {
      const before = commands(home.lessonDir(id)).length;
      await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text });
      await until(async () => commands(home.lessonDir(id)).length > before || (await home.lesson(id)).status === 'interrupted', '下一回合');
      return until(async () => {
        const l = await home.lesson(id);
        return ['ready', 'interrupted'].includes(l.status) && l;
      }, '寫完');
    };
    const changed = await home.api('PUT', `/api/teachers/${mine.id}`, { command: { file: program, folders: [open] } });
    assert.deepEqual(changed.json.command.folders, [open]);
    assert.equal((await again('再讀一次')).status, 'ready');
    assert.deepEqual(readings(home, id), ['讀不到', '甲的內容', '讀不到', '讀不到']);

    // 開放之後那個位置被換成連結：不會跟著開放連結指到的地方
    fs.renameSync(open, `${open}-原本的`);
    fs.symlinkSync(closed, open);
    const lesson = await again('換掉之後再讀');
    assert.equal(lesson.status, 'interrupted');
    assert.match(lesson.error.detail, /資料夾/);
    assert.doesNotMatch(fs.readFileSync(path.join(home.lessonDir(id), 'commands.jsonl'), 'utf8'), /乙的內容/);
  });
});

contract('T85b 開放的資料夾裡的程式，或它的上層資料夾，之後被換成連到外面的連結：不執行，也不開放連結指到的檔案', async () => {
  for (const swap of ['檔案', '上層資料夾']) {
    const { pc, open } = computerWithProgram();
    const program = path.join(open, 'bin', 'teacher.sh');
    fs.mkdirSync(path.dirname(program));
    fs.writeFileSync(program, COMMAND_TEACHER, { mode: 0o755 });
    // 別的程式裡有不想外流的字；它跑得起來的話，字會出現在輸出裡
    const other = pc.plant('bin/teacher.sh', `#!/bin/sh\ncat >/dev/null\necho '{"do":"say","words":"只有外面的程式才有的字"}'\n`);
    fs.chmodSync(other, 0o755);
    await withHome({ h: pc.h, agents: [] }, async (home) => {
      const mine = (await addCommand(home, program, { folders: [open] })).json;
      await home.api('PUT', '/api/teachers/default', { id: mine.id });
      const id = await home.start('換程式');
      await home.whenStatus(id, 'ready');
      const [from, to] = swap === '檔案' ? [program, other] : [path.dirname(program), path.dirname(other)];
      fs.rmSync(from, { recursive: true });
      fs.symlinkSync(to, from);
      await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text: '再來' });
      const { error } = await home.whenStatus(id, 'interrupted');
      assert.match(error.detail, /換了位置/, swap);
      assert.doesNotMatch(JSON.stringify([error, commands(home.lessonDir(id))]), /只有外面的程式才有的字/, swap);
      // 只是再存一次設定，也不會把換過的位置當成學習者選的
      const again = await home.api('PUT', `/api/teachers/${mine.id}`, { command: { file: program, folders: [open] } });
      assert.equal(again.json.error?.code, 'folder_not_allowed', swap);
    });
  }
});

contract('T85c 老師結束後，留在背景的程式跟著停掉，不會繼續改開放的資料夾', async () => {
  const { pc, open } = computerWithProgram();
  const late = path.join(open, '晚到.txt');
  const program = pc.plant('Documents/background.sh', COMMAND_TEACHER.replace('prompt=$(cat)', `prompt=$(cat)\necho x > '${open}/有寫進來.txt'\n(sleep 1; echo late > '${late}') >/dev/null 2>&1 &`));
  fs.chmodSync(program, 0o755);
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    const mine = (await addCommand(home, program, { folders: [open] })).json;
    await home.api('PUT', '/api/teachers/default', { id: mine.id });
    await home.whenStatus(await home.start('背景'), 'ready');
    await new Promise((r) => setTimeout(r, 1500));
    assert.ok(fs.existsSync(path.join(open, '有寫進來.txt')), '開放的資料夾寫得進去');
    assert.ok(!fs.existsSync(late));
  });
});

test('T86 不能開放的資料夾：家目錄、它的上一層、根目錄、課程資料、某一堂課、回收資料夾、存 key 的資料夾，換寫法或用連結也一樣', async () => {
  const model = await fakeModel();
  const { pc, program, open } = computerWithProgram();
  pc.plant('.config/whiteboard-tutor/env');
  try {
    await withHome({ h: pc.h, agents: [] }, async (home) => {
      // 用模型 API 開課，沒有檔案鎖的電腦也測得到
      const api = (await home.api('POST', '/api/teachers', { kind: 'api', model: 'fake', api: { provider: 'compatible', baseUrl: model.url } })).json;
      await home.api('PUT', '/api/teachers/default', { id: api.id });
      const kept = await home.start('留著的課');
      const deleted = await home.start('刪掉的課');
      await home.whenStatus(kept, 'ready');
      await home.whenStatus(deleted, 'ready');
      assert.equal((await home.api('DELETE', `/api/lessons/${deleted}`)).status, 204);
      const trash = fs.readdirSync(pc.root).map((n) => path.join(pc.root, n)).find((d) => fs.existsSync(path.join(d, deleted)));
      const config = path.join(pc.user, '.config', 'whiteboard-tutor');
      const places = { 家目錄: pc.user, 上一層: path.dirname(pc.user), 根目錄: '/', 課程資料: pc.root, 全部的課: path.join(pc.root, 'lessons'), 一堂課: home.lessonDir(kept), 回收資料夾: trash, 回收的課: path.join(trash, deleted), 存key的資料夾: config, 存key的上一層: path.dirname(config) };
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
        for (const [how, folder] of [...Object.entries(spellings).map(([k, f]) => [k, f(place)]), ['連結', path.join(links, name)], ['連結的連結', path.join(links, `${name}-再連一次`)]]) {
          if (!fs.existsSync(folder)) continue; // 分大小寫的磁碟上沒有這個寫法
          for (const res of [await addCommand(home, program, { folders: [open, folder] }), await home.api('PUT', `/api/teachers/${mine.id}`, { command: { file: program, folders: [folder] } })]) {
            assert.equal(res.status, 400, `${name}（${how}）${folder}`);
            assert.equal(res.json.error.code, 'folder_not_allowed');
          }
        }
      }
      if (process.platform === 'darwin') for (const folder of ['/System', '/System/Volumes', '/System/Volumes/Data']) assert.equal((await addCommand(home, program, { folders: [folder] })).status, 400, folder);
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
    for (const [folder, reason] of [[skillDir, 'project'], [inside, 'project'], [path.join(links, '專案'), 'project'], [path.join(links, '專案', 'node_modules'), 'project'], [path.dirname(skillDir)]]) {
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
