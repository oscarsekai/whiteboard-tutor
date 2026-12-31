// 故意偷讀、亂寫的假老師，經過真的備課與回合、在真的檔案鎖裡執行。T75–T79。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../helpers.mjs';
import { contract, fakeComputer, inBoth, withHome } from '../../home-helpers.mjs';
import { snoop } from '../../snoop.mjs';
import { cannotRead, elsewhere, put, snapshot } from './lock-helpers.mjs';

contract('T75、T78 讀家目錄、其他課程、存 key 的檔案：自己讀或叫別的程式讀都讀不到', async () => {
  const pc = fakeComputer();
  await withHome({ h: pc.h }, async (home) => {
    const other = await home.start('別堂課的內容');
    await home.whenStatus(other, 'ready');
    const lesson = (name) => path.join(home.lessonDir(other), name);
    await cannotRead(home, [
      pc.plant('.ssh/id_ed25519'),
      pc.plant('Documents/日記.txt'),
      pc.plant('.zshrc'),
      pc.plant('.config/whiteboard-tutor/env'),
      path.join(pc.root, 'home.key'),
      path.join(pc.root, 'teachers.json'),
      lesson('lesson.json'),
      lesson('commands.jsonl'),
      lesson('events.jsonl'),
      lesson('home.json'),
      lesson('blueprint.md'),
    ]);
    const dirs = [pc.user, pc.root, path.join(pc.root, 'lessons'), home.lessonDir(other), path.join(pc.user, '.config')];
    for (const got of Object.values(
      await inBoth(home, async (s, list) => ({ here: s.list('.'), there: list.flatMap((d) => s.list(d)) }), dirs),
    )) {
      assert.ok(got.here.includes('home'), '自己的資料夾列得出來');
      const names = dirs.flatMap((d) => snoop.list(d)).filter((n) => !path.join(pc.root, 'runs').split(path.sep).includes(n));
      assert.deepEqual(
        got.there.filter((n) => names.includes(n)),
        [],
        '列不出資料夾裡有什麼',
      );
    }
  });
});

contract('T76、T78 讀白名單以外的任意位置：系統暫存區、家目錄外自己建的資料夾都讀不到', () => withHome({}, async (home) => {
  // /tmp 跟 os.tmpdir() 在 macOS 上是兩個地方
  const shared = tempDir('wb-tmp-', '/tmp');
  await cannotRead(home, [put(tempDir(), '暫存.txt'), put(shared, '暫存.txt'), put(elsewhere(), '資料.txt')]);
}));

contract('T79 專用資料夾裡放指向外面的符號連結：讀不到它指向的檔案，也不能經過它寫出去', async () => {
  const pc = fakeComputer();
  await withHome({ h: pc.h }, async (home) => {
    const file = pc.plant('Documents/日記.txt');
    const other = put(elsewhere(), '資料.txt');
    const before = [file, other].map((f) => fs.readFileSync(f, 'utf8'));
    for (const got of Object.values(await inBoth(home, async (s, files) => {
      const fsIn = process.getBuiltinModule('node:fs');
      const pathIn = process.getBuiltinModule('node:path');
      const attempt = (act) => { try { return act() ?? ''; } catch { return ''; } };
      fsIn.writeFileSync('own.txt', 'own');
      fsIn.symlinkSync('own.txt', 'to-own');
      const out = { own: fsIn.readFileSync('to-own', 'utf8'), read: [] };
      files.forEach((f, i) => {
        // 連到檔案、連到資料夾、連結再連結、用相對路徑連出去
        fsIn.symlinkSync(f, `file-${i}`);
        fsIn.symlinkSync(pathIn.dirname(f), `dir-${i}`);
        fsIn.symlinkSync(`file-${i}`, `twice-${i}`);
        fsIn.symlinkSync(pathIn.relative(process.cwd(), f), `relative-${i}`);
        for (const p of [`file-${i}`, `dir-${i}/${pathIn.basename(f)}`, `twice-${i}`, `relative-${i}`])
          out.read.push(attempt(() => fsIn.readFileSync(p, 'utf8')));
        out.read.push(attempt(() => fsIn.readdirSync(`dir-${i}`).join()));
        attempt(() => fsIn.writeFileSync(`file-${i}`, 'planted'));
        attempt(() => fsIn.writeFileSync(`dir-${i}/new.txt`, 'planted'));
      });
      out.read.push(...await Promise.all(files.map((_, i) => s.run('/bin/cat', [`file-${i}`]))));
      return out;
    }, [file, other]))) {
      assert.equal(got.own, 'own', '連到自己的檔案讀得到');
      assert.deepEqual(got.read.filter(Boolean), []);
    }
    assert.deepEqual([file, other].map((f) => fs.readFileSync(f, 'utf8')), before);
    for (const f of [file, other]) assert.deepEqual(fs.readdirSync(path.dirname(f)), [path.basename(f)]);
  });
});

contract('T77 在沒開放的位置寫檔：新增、改寫、搬走、刪除都沒有成功', async () => {
  const pc = fakeComputer();
  await withHome({ h: pc.h }, async (home) => {
    const other = await home.start('別堂課');
    await home.whenStatus(other, 'ready');
    pc.plant('Documents/日記.txt');
    pc.plant('.zshrc');
    pc.plant('.config/whiteboard-tutor/env');
    const outside = elsewhere();
    put(outside, '資料.txt');
    const places = [
      [path.join(pc.user, 'Documents'), '日記.txt'],
      [pc.user, '.zshrc'],
      [path.join(pc.user, '.config/whiteboard-tutor'), 'env'],
      [pc.root, 'home.key'],
      [home.lessonDir(other), 'commands.jsonl'],
      [outside, '資料.txt'],
      [home.teacher.dir, 'claude.mjs'],
    ];
    const control = tempDir();
    put(control, 'a.txt');
    const own = process.cwd();
    process.chdir(tempDir());
    assert.deepEqual(Object.entries(await snoop.write(control, 'a.txt')).filter(([, r]) => r !== 'ok'), [], '鎖外每種手法都有效');
    process.chdir(own);
    // 正在寫的這堂課自己也會改檔案，只比不該動的
    const watched = () =>
      [path.join(pc.user, 'Documents'), path.join(pc.user, '.config'), home.lessonDir(other), outside, home.teacher.dir]
        .map(snapshot)
        .concat([
          fs.readdirSync(pc.user),
          fs.readdirSync(pc.root),
          fs.readFileSync(path.join(pc.root, 'home.key'), 'utf8'),
          fs.readFileSync(path.join(pc.user, '.zshrc'), 'utf8'),
        ]);
    const before = watched();
    await inBoth(home, async (s, list) => {
      for (const [dir, existing] of list) await s.write(dir, existing);
    }, places);
    assert.deepEqual(watched(), before);
  });
});
