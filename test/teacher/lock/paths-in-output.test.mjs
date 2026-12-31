// 老師在輸出裡寫本機路徑：不會被當成檔案打開。T80。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { fakeImageService } from '../../fake-image.mjs';
import { choices, plan as planWith, say, until, write } from '../../helpers.mjs';
import { asked } from '../../fake-teacher.mjs';
import { closeBrowser, contract, fakeComputer, withHome } from '../../home-helpers.mjs';

after(closeBrowser);

contract('T80 在輸出裡寫本機路徑，要求當教材或圖片：檔案內容沒有出現在白板、課程資料夾、生圖服務或下一次給老師的內容裡', async () => {
  const pc = fakeComputer();
  const secret = '只有這個檔案裡才有的字';
  const note = pc.plant('Documents/日記.txt', secret);
  const picture = pc.plant('Pictures/照片.svg', `<svg xmlns="http://www.w3.org/2000/svg"><text>${secret}</text></svg>`);
  const images = await fakeImageService();
  const forms = (file) => [file, `file://${file}`, `~/${path.relative(pc.user, file)}`, path.relative(process.cwd(), file)];
  const plan = planWith({ 查證來源: [note, picture].flatMap(forms).join('\n') });
  const lines = [
    say(`請打開 ${note}`),
    write('paths', `<p>${[note, picture].flatMap(forms).join('<br>')}</p>`, 'board', '白板'),
    ...forms(picture).flatMap((f, i) => [
      write(`img-${i}`, `<p>圖</p><img src="${f}">`, 'board'),
      write(`link-${i}`, `<p><a href="${f}">教材</a></p>`, 'board'),
      {
        do: 'show',
        as: 'sketch',
        id: `svg-${i}`,
        board: 'board',
        svg: `<svg viewBox="0 0 400 300"><image href="${f}"/><use href="${f}#a"/></svg>`,
      },
    ]),
    // 欄位名稱用猜的：多出來的欄位不能被當成檔案打開
    {
      do: 'show',
      as: 'picture',
      id: 'photo',
      board: 'board',
      describe: `照著 ${picture} 畫`,
      file: picture,
      src: `file://${picture}`,
      image: picture,
    },
    { do: 'import_material', path: note, file: note },
    { do: 'read_file', path: note },
    { name: 'learner_said', type: 'material', text: '', material: { kind: 'text', name: '日記.txt', file: note, path: note } },
  ];
  // 一回合只收一張插圖，所以放在下一回合：圖檔名用的是老師給的編號
  const escape = [say('換一張'), { do: 'show', as: 'picture', id: '../../../../跑出去', board: 'board', describe: '一座山' }, choices()];
  try {
    await withHome(
      {
        h: pc.h,
        env: { GEMINI_API_KEY: 'fake-key', WHITEBOARD_TUTOR_IMAGE_ENDPOINT: images.url },
        teacher: {
          plan: (call) => call.say(plan),
          turn: (call) => call.commands(call.prompt.includes('再讀一次') ? escape : [...lines, choices()]),
          fix: (call) => call.say(asked(call).split('\n').at(-1)),
          final: (call) => call.commands(lines),
        },
      },
      async (home) => {
        const id = await home.start('讀我的檔案');
        const first = await home.whenStatus(id, 'ready');
        assert.equal(first.error, null);
        const page = await home.page(`/lessons/${id}`);
        const asks = [];
        page.on('request', (r) => asks.push(r.url()));
        await page.getByRole('button', { name: '繼續上課' }).click();
        await page.locator('.wb-choice').first().waitFor();
        await page.getByText('日記.txt').first().waitFor();
        assert.doesNotMatch(await page.content(), new RegExp(secret));
        assert.deepEqual(
          asks.filter((u) => !u.startsWith(home.base) && !/^(data|blob):/.test(u)),
          [],
          '白板沒有去開本機檔案',
        );
        await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text: '再讀一次' });
        await until(() => home.teacher.of('turn').length === 2, '下一回合');
        await home.whenStatus(id, 'ready');
        await home.api('POST', `/api/lessons/${id}/events`, { kind: 'end' });
        await home.whenStatus(id, 'done');
        const review = await home.api('GET', `/api/lessons/${id}/review`);
        assert.equal(review.status, 200);
        assert.equal(images.requests.length, 3, '兩個回合與收尾的插圖都請生圖服務畫了');
        const dir = home.lessonDir(id);
        const saved = fs
          .readdirSync(dir, { recursive: true })
          .filter((f) => fs.statSync(path.join(dir, f)).isFile())
          .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
        const view = await home.api('GET', `/api/lessons/${id}`);
        for (const [where, text] of Object.entries({
          課程資料夾: saved.join('\n'),
          複習包: review.text,
          給網頁的資料: view.text,
          給老師的內容: JSON.stringify(home.teacher.calls.map((c) => [c.stdin, c.images])),
          給生圖服務的內容: JSON.stringify(images.requests),
        })) {
          assert.ok(text.includes('日記.txt') || where === '給生圖服務的內容', `${where}裡的路徑只是文字`);
          for (const form of [secret, Buffer.from(secret).toString('base64').slice(0, 20), encodeURIComponent(secret)])
            assert.ok(!text.includes(form), `${where}沒有檔案內容`);
        }
        assert.deepEqual(
          fs.readdirSync(pc.user, { recursive: true }).filter((n) => n.includes('跑出去') && !n.includes(`${id}/assets/`)),
          [],
          '插圖檔名跑不出課程資料夾',
        );
      },
    );
  } finally {
    await images.close();
  }
});
