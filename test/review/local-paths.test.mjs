// 複習包裡沒有本機路徑。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { newLesson, plan as planWith, sendTurn } from '../helpers.mjs';
import { closeBrowser, withHome } from '../home-helpers.mjs';
import { plainTurn } from '../fake-teacher.mjs';

after(closeBrowser);

// ---- X8 ----
test('X8 複習包沒有本機路徑：開課時的教材路徑不放，教案「查證來源」的路徑只留檔名，網址照舊；首頁下載與終端機匯出都是', () => withHome({}, async (home) => {
  const folder = path.join(home.h.home, '私人 資料夾');
  fs.mkdirSync(folder);
  const note = path.join(folder, '筆記.txt');
  fs.writeFileSync(note, '內容');
  const { dir } = JSON.parse(home.h.run(['new', '--title', '帶教材的課', '--source', note]).stdout);
  const plan = planWith({ 查證來源: [
    'https://redis.io/docs/', note, `https://a.test/x_(1)/y.html、${note} 第 3 頁`,
    '~/someone/講義.pdf', 'file:///home/someone/c.pdf', 'C:\\Users\\someone\\d.pdf',
  ].join('\n') });
  assert.equal(home.h.run(['plan', dir, '-'], { input: plan }).status, 0);
  sendTurn(home.h, dir, plainTurn(1));
  home.h.run(['end', dir]);
  sendTurn(home.h, dir, plainTurn(2).slice(0, 2), { final: true });
  const exported = fs.readFileSync(home.h.run(['export', dir]).stdout.trim(), 'utf8');
  const downloaded = (await home.api('GET', `/api/lessons/${path.basename(dir)}/review`)).text;
  for (const review of [exported, downloaded]) {
    const data = JSON.parse(/id="wb-data">(.*?)<\/script>/s.exec(review)[1]);
    assert.ok(!review.includes(home.h.home) && !review.includes('私人') && !review.includes('someone'));
    assert.deepEqual(/## 查證來源\n([^#]*)/.exec(data.blueprint)[1].trim().split('\n'),
      ['https://redis.io/docs/', '筆記.txt', 'https://a.test/x_(1)/y.html、筆記.txt 第 3 頁', '講義.pdf', 'c.pdf', 'd.pdf']);
    assert.match(review, /<title>[^<]*帶教材的課/);
  }
  assert.ok(fs.readFileSync(path.join(dir, 'blueprint.md'), 'utf8').includes(note), '課程資料夾裡的教案不變');
}));

test('X8b 複習包：路徑緊接在文字後、相對路徑後面有字、在括號裡、接在網址後，都只留檔名；分數與網址不變', () => withHome({}, async (home) => {
  const cases = [
    ['本機檔案/Users/someone/私人 夾/筆記.txt 第 3 頁', '本機檔案筆記.txt 第 3 頁'],
    ['someone/docs/a.txt 第 3 頁', 'a.txt 第 3 頁'],
    ['1. /opt/someone/b.txt', '1. b.txt'],
    ['- 重點（來源：/Users/someone/c.txt）', '- 重點（來源：c.txt）'],
    ['/srv/someone/d.txt', 'd.txt'],
    ['https://a.test/x(/Users/someone/e.txt)', 'https://a.test/x(e.txt)'],
    ['https://a.test/home/x.html 第 1/2 頁', 'https://a.test/home/x.html 第 1/2 頁'],
  ];
  const outline = '- 設定檔在 /etc/hosts，速度 1/2 km/h'; // 別的段落是課程內容，不動
  const dir = newLesson(home.h, '路徑', { plan: false });
  const plan = planWith({ 講解順序和配圖: outline, 查證來源: cases.map(([from]) => from).join('\n') });
  assert.equal(home.h.run(['plan', dir, '-'], { input: plan }).status, 0);
  const review = fs.readFileSync(home.h.run(['export', dir]).stdout.trim(), 'utf8');
  assert.ok(!review.includes('someone'));
  const shown = JSON.parse(/id="wb-data">(.*?)<\/script>/s.exec(review)[1]).blueprint;
  assert.equal(shown, planWith({ 講解順序和配圖: outline, 查證來源: cases.map(([, to]) => to).join('\n') }));
}));
