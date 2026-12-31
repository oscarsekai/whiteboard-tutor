// 題目自成一段：排在哪裡、多寬、鏡頭什麼時候回到題目。設計 T5–T7。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { choices, question, sleep, say, write } from '../../helpers.mjs';
import { assertQuestion, closeBrowser, liveSession, rect } from '../../browser.mjs';
import { intro, recap, sketch, stage, settled, assertNoSideScroll, openReview } from '../board-helpers.mjs';

after(closeBrowser);

test('T5、T7 以考題結尾：題目在這回合的板書和圖下面，上面有虛線，跟兩欄一樣寬；沒有圖、只有題目的回合也一樣；複習包的排法相同', async () => {
  const s = await liveSession({ width: 1440 });
  try {
    const { page } = s;
    s.turn([intro('a', '<p>一行</p>'), sketch('d1'), question('q1', '<p>哪一個比較快？</p>'), recap('r', '<h3>今日重點</h3>'),
      choices(['甲', '乙'], 'quiz')]);
    await page.waitForSelector('[data-id="q1"]');
    s.turn([write('b', '<p>第二回合</p><p>第二行</p>'), question('q2', '<p>再一題</p>'), choices(['丙', '丁'], 'quiz')]);
    await page.waitForSelector('[data-id="q2"]');
    s.turn([say('不寫別的'), question('q3', '<p>寫下你的想法</p>'), choices(['先給我提示'], 'write')]);
    await page.waitForSelector('[data-id="q3"]');
    s.turn([write('c', '<p>下一回合</p>'), sketch('d2'), choices()]);
    await page.waitForSelector('[data-id="d2"]');
    await settled(page);
    const check = async (p, label) => {
      await assertQuestion(p, 'q1', ['a', 'd1'], `${label}有圖`);
      await assertQuestion(p, 'q2', ['b', 'q1'], `${label}沒有圖`);
      await assertQuestion(p, 'q3', ['q2'], `${label}只有題目`);
      const [q3, c, d2] = [await rect(p, '[data-id="q3"]'), await rect(p, '[data-id="c"]'), await rect(p, '[data-id="d2"]')];
      assert.ok(c.top >= q3.bottom && d2.top >= q3.bottom, `${label}下一回合排在題目下面`);
      assert.ok(Math.abs(await p.locator('.wb-notes').first().evaluate((el) => el.offsetWidth) - 360) <= 1, `${label}今日重點欄寬 360`);
    };
    await check(page, '白板頁：');
    s.h.run(['end', s.dir]);
    await openReview(s, async (review) => {
      await review.getByRole('button', { name: '全部顯示' }).click();
      await review.waitForSelector('[data-id="d2"]');
      await sleep(1250);
      await check(review, '複習包：');
    });
  } finally {
    await s.close();
  }
});

test('T6 手機寬度出題：題目跟畫面同寬、選項不超出畫面，沒有左右捲動；複習包也一樣', async () => {
  const s = await liveSession({ width: 390, height: 844 });
  try {
    const { page } = s;
    s.turn([intro(), sketch(), question('q', '<p>短網址服務每秒要處理一萬次讀取，資料放在哪裡比較合適？</p>'),
      choices(['全部放在記憶體，資料庫只留一份備份', '每次都去資料庫讀，確定拿到最新的'], 'quiz')]);
    await settled(page);
    const check = async (p, label) => {
      for (const sel of ['[data-id="q"]', '.wb-dock', '.wb-choice >> nth=0', '.wb-choice >> nth=1']) {
        const r = await rect(p, sel);
        assert.ok(r.left >= 0 && r.right <= 390, `${label} ${sel}：${JSON.stringify(r)}`);
      }
      const q = await rect(p, '[data-id="q"]');
      assert.ok(q.width >= 390 - 2 * 14, `${label}：題目跟畫面同寬 ${q.width}`);
      const [top, bottom] = [(await rect(p, '.wb-top-right')).bottom, (await rect(p, '.wb-dock')).top];
      assert.ok(q.top >= top && q.bottom <= bottom, `${label}：題目看得到 ${JSON.stringify({ q, top, bottom })}`);
      await assertNoSideScroll(p);
    };
    await check(page, '白板頁');
    await openReview(s, async (review) => {
      await settled(review);
      await check(review, '複習包');
    }, { width: 390, height: 844 });
  } finally {
    await s.close();
  }
});

test('T6b 題目後面才第一次寫今日重點：重點寫的時候看得到，選項出現後鏡頭回到題目；重新整理、複習包也一樣；學習者自己移開的不拉回來', async () => {
  const turn = [intro(), sketch(), question('q', '<p>資料放在哪裡比較合適？</p>'), recap('r', '<h3>今日重點</h3><ol><li>放記憶體</li></ol>'),
    choices(['記憶體', '資料庫'], 'quiz')];
  for (const [width, height] of [[1440, 900], [1280, 800], [390, 844]]) {
    const s = await liveSession({ width, height });
    try {
      const { page } = s;
      const visible = async (p, label) => {
        await settled(p);
        const [area, q, top, bottom] = [await stage(p), await rect(p, '[data-id="q"]'), (await rect(p, '.wb-top-right')).bottom,
          (await rect(p, '.wb-dock')).top];
        assert.ok(q.left >= area.left && q.right <= area.right && q.top >= top && q.bottom <= bottom,
          `${width} ${label}：${JSON.stringify({ area, q, top, bottom })}`);
      };
      s.turn(turn);
      await visible(page, '白板頁');
      await page.reload();
      await visible(page, '重新整理');
      await openReview(s, (review) => visible(review, '複習包'), { width, height });
    } finally {
      await s.close();
    }
  }
  const s = await liveSession({ width: 1440, query: '?cps=2&wcps=1000' });
  try {
    const { page } = s;
    s.turn([...turn.slice(0, -1), say('先看完重點再回答喔'), turn.at(-1)]);
    await page.waitForSelector('[data-id="r"]');
    await sleep(1250);
    const [area, r] = [await stage(page), await rect(page, '[data-id="r"]')];
    assert.ok(r.left >= area.left && r.right <= area.right, '重點寫的時候看得到');
    await page.mouse.move(700, 300);
    await page.mouse.wheel(0, 40);
    const camera = () => page.locator('.wb-world').evaluate((el) => el.style.transform);
    const mine = await camera();
    await settled(page);
    assert.equal(await camera(), mine, '自己移開的不拉回來');
  } finally {
    await s.close();
  }
});
