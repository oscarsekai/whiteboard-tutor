// 自己填的指令：參數、讀得到哪裡、程式被換掉、留在背景的程式。T44、T45、T85、T85b、T85c。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { commands, until } from '../helpers.mjs';
import { COMMAND_TEACHER, recordingTeacher } from '../fake-teacher.mjs';
import { contract, fakeComputer, withHome } from '../home-helpers.mjs';
import { addCommand, check, computerWithProgram, passed } from './teacher-helpers.mjs';

/** 有一支會記下參數的老師程式的電腦；got 是最近一次收到的參數。 */
function computerWithRecorder() {
  const pc = fakeComputer();
  const dir = path.dirname(pc.plant('開放/readme.txt'));
  const file = pc.plant('bin/teacher.sh', recordingTeacher(path.join(dir, 'args.txt')));
  fs.chmodSync(file, 0o755);
  return { pc, dir, file, got: () => fs.readFileSync(path.join(dir, 'args.txt'), 'utf8') };
}

contract('T44、T45 自己填的指令：測試通過後上完一回合再接下一回合；參數原樣傳給程式，不經過 shell', async () => {
  const { pc, dir, file, got } = computerWithRecorder();
  const args = ['有 空白', '單\'引號', '雙"引號', '; touch pwned', `$(touch '${dir}/pwned')`, '`id`', '*', '', '--key=a b'];
  await withHome({ h: pc.h, agents: [] }, async (home) => {
    const mine = (await home.api('POST', '/api/teachers', { kind: 'command', name: '我的老師', command: { file, args, folders: [dir] } })).json;
    const record = await check(home, mine.id);
    assert.deepEqual(passed(record), { start: true, lock: true, format: true, vision: false }, '沒有工具要關，不測那一項');
    assert.equal(record.ok, true);
    assert.equal(got(), args.map((a) => `[${a}]\n`).join(''));
    assert.deepEqual(fs.readdirSync(dir).sort(), ['args.txt', 'readme.txt']);
    assert.equal((await home.api('PUT', '/api/teachers/default', { id: mine.id })).status, 200);

    const id = await home.start('用自己的老師');
    await home.whenStatus(id, 'ready');
    await home.api('POST', `/api/lessons/${id}/events`, { kind: 'answer', turn: 1, optionIndex: 0 });
    await until(() => commands(home.lessonDir(id)).some((c) => c.turn === 2), '第二回合');
    await home.whenStatus(id, 'ready');

    // 只改別的欄位：程式、參數、資料夾都沿用；給空陣列才清除
    await home.api('PUT', `/api/teachers/${mine.id}`, { name: '改名' });
    await home.api('PUT', `/api/teachers/${mine.id}`, { command: {} });
    await check(home, mine.id);
    assert.equal(got(), args.map((a) => `[${a}]\n`).join(''));
    assert.equal((await home.api('PUT', `/api/teachers/${mine.id}`, { command: { args: [] } })).json.command.hasArgs, false);
    await check(home, mine.id);
    assert.equal(got(), '');
  });
});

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
  const program = pc.plant(
    'Documents/background.sh',
    COMMAND_TEACHER.replace(
      'prompt=$(cat)',
      `prompt=$(cat)\necho x > '${open}/有寫進來.txt'\n(sleep 1; echo late > '${late}') >/dev/null 2>&1 &`,
    ),
  );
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
