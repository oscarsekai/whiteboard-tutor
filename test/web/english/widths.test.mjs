// 英文版 T12：390、830、1081、1440px 的首頁、老師設定、自訂老師表單、上課頁，字沒有被切、按鈕沒有疊在一起。量元素的範圍，不比對截圖。
import assert from 'node:assert/strict';
import path from 'node:path';
import { after } from 'node:test';
import { englishTeacher } from '../../english-helpers.mjs';
import { rect } from '../../browser.mjs';
import { closeBrowser, contract, withHome } from '../../home-helpers.mjs';
import { choices, question, say, write } from '../../helpers.mjs';

after(closeBrowser);
const WIDTHS = [390, 830, 1081, 1440];
const shots = process.env.WHITEBOARD_TUTOR_SHOTS; // 給人看的截圖放哪；沒給就不拍
const button = (page, name) => page.getByRole('button', { name, exact: true });

/**
 * 量 selector 裡看得到的字與能按的東西，回傳有問題的地方：字超出自己的按鈕、超出會切掉它的外框或畫面左右；兩個能按的東西疊在一起。
 * 白板上的內容不量：那是可以縮放、移動的畫布。layer 是蓋在上面的選單，裡外互相蓋到不算（選單本來就蓋在別的東西上）。
 */
const problems = (page, selector, layer) => page.evaluate(([within, over]) => {
  const root = document.querySelector(within);
  const seen = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.closest('.wb-viewport, [inert], svg');
  const found = [];
  const name = (el) =>
    `${el.localName}「${(el.getAttribute('aria-label') || el.innerText || el.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 40)}」`;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = walker.nextNode());) {
    const el = n.parentElement;
    if (!n.data.trim() || el.closest('script, style, option, select') || !seen(el)) continue;
    const range = document.createRange();
    range.selectNodeContents(n);
    const r = range.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) continue;
    if (r.left < -1 || r.right > innerWidth + 1) found.push(`超出畫面：${name(el)}`);
    for (let box = el; box && box !== document.documentElement; box = box.parentElement) {
      const style = getComputedStyle(box);
      // 只給讀螢幕的人聽的字縮成一點，不是被切掉
      if (box.clientWidth <= 1 && style.position === 'absolute') break;
      const b = box.getBoundingClientRect();
      const cut = style.overflowX !== 'visible' || box.matches('button, a');
      if (cut && (r.left < b.left - 1 || r.right > b.right + 1)) found.push(`左右被切：${name(el)}`);
      if (['hidden', 'clip'].includes(style.overflowY) || box.matches('button')) {
        if (r.top < b.top - 1 || r.bottom > b.bottom + 1) found.push(`上下被切：${name(el)}`);
      }
      if (style.position === 'fixed') break;
    }
      }
      for (const el of root.querySelectorAll('input[placeholder], textarea[placeholder]')) {
        if (!seen(el) || el.value) continue;
        if (el.localName !== 'input') continue; // 多行的框提示字會自己換行
        const style = getComputedStyle(el);
        const ruler = document.createElement('span');
        ruler.textContent = el.placeholder;
        Object.assign(ruler.style, { position: 'fixed', whiteSpace: 'nowrap', font: style.font });
        document.body.append(ruler);
        const need = ruler.getBoundingClientRect().width;
        ruler.remove();
        if (need > el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + 1)
          found.push(`提示字被切：${name(el)}`);
      }
      for (const el of root.querySelectorAll('textarea'))
        if (seen(el) && el.scrollHeight > el.clientHeight + 1) found.push(`字沒有全部露出：${name(el)}`);
      const controls = [...root.querySelectorAll('button, a[href], input, textarea, select')].filter(
        (el) => seen(el) && el.getBoundingClientRect().width > 2,
      );
      const inLayer = (el) => Boolean(over && el.closest(over));
      /** 被捲出外框的部分不算。 */
      const shown = (el) => {
        let { left, right, top, bottom } = el.getBoundingClientRect();
        for (let box = el.parentElement; box; box = box.parentElement) {
          const style = getComputedStyle(box);
          if (style.overflowY === 'visible' && style.overflowX === 'visible') continue;
          const b = box.getBoundingClientRect();
          [left, right, top, bottom] = [Math.max(left, b.left), Math.min(right, b.right), Math.max(top, b.top), Math.min(bottom, b.bottom)];
        }
        return { left, right, top, bottom };
      };
      controls.forEach((a, i) =>
        controls.slice(i + 1).forEach((b) => {
          if (a.contains(b) || b.contains(a) || inLayer(a) !== inLayer(b)) return;
          // 單選的 input 疊在自己的標籤下面，按的是標籤
          if ([a, b].some((el) => ['radio', 'checkbox', 'file'].includes(el.type))) return;
          const [p, q] = [shown(a), shown(b)];
          if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1)
            found.push(`疊在一起：${name(a)} 與 ${name(b)}`);
        }),
      );
      return [...new Set(found)];
    },
    [selector, layer],
  );

/** 每一格都量完、拍完才一次報，修的時候看得到全部。 */
function checker(page, width) {
  const all = [];
  return {
    async look(where, { within = 'body', layer } = {}) {
      // 先等兩格畫面，剛換的樣式才會開始動；再等它動完
      await page.evaluate(
        () =>
          new Promise((r) => {
            requestAnimationFrame(() => requestAnimationFrame(r));
          }),
      );
      await page.evaluate(() =>
        Promise.all(
          document
            .getAnimations()
            .filter((a) => a.effect.getTiming().iterations !== Infinity)
            .map((a) => a.finished.catch(() => {})),
        ),
      );
      if (shots) await page.screenshot({ path: path.join(shots, `w-${width}-${where}.png`) });
      all.push(...(await problems(page, within, layer)).map((p) => `${where}：${p}`));
    },
    add: (text) => all.push(text),
    done: () => assert.deepEqual(all, [], `${width}px`),
  };
}
/** 兩個方框有沒有疊到。 */
const covers = (a, b) =>
  Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0;

/** 第一回合講課，第二回合請學習者寫，第三回合考題。 */
function threeTurns() {
  let n = 0;
  return englishTeacher({ turn: (call) => {
    n += 1;
    if (n === 1)
      return call.commands([
        say('Redis keeps its data in memory, so reads are quick.'),
        write('t1', '<h3>Why it is fast</h3><p>Reading memory takes about 100 ns.</p>', 'one', 'Why Redis is fast'),
        choices(['Continue', 'Another example']),
      ]);
    if (n === 2)
      return call.commands([
        say('Now try it yourself.'),
        write('t2', '<p>10 000 reads per second</p>', 'one'),
        question('q2', '<p>How long do 10 000 reads take?</p>', 'one'),
        { do: 'ask', about: 'write', options: ['Give me a hint'] },
      ]);
    return call.commands([
      say('One question for you.'),
      write('t3', '<p>One thread</p>', 'one'),
      question('q3', '<p>Which part is slow?</p>', 'one'),
      { ...choices(['The network', 'The memory']), about: 'quiz' },
    ]);
  } });
}

for (const width of WIDTHS) {
  contract(`英文版 T12 ${width}px：首頁、選老師、自訂老師表單、老師設定`, () =>
    withHome({ teacher: englishTeacher(), agents: ['claude', 'codex'] }, async (home) => {
      await home.api('PUT', '/api/preferences', { language: 'en' });
      const first = await home.page('/', { width, locale: 'en-US' });
      await first.getByText('First time here?').waitFor();
      const { look, done } = checker(first, width);
      await look('home-first');
      const id = await home.start('How Redis works', { language: 'en' });
      await home.whenStatus(id, 'ready');
      await first.reload();
      await first.getByRole('link', { name: 'continue How Redis works' }).waitFor();
      await look('home');
      if (width < 861) {
        await button(first, 'Open your lessons').click();
        await look('home-records', { within: 'aside' });
        await button(first, 'Close your lessons').click();
        await first.getByRole('complementary', { name: 'Your lessons' }).waitFor({ state: 'hidden' });
      }
      await first.getByRole('radio', { name: 'Exam prep' }).check({ force: true });
      await look('home-exam');
      await first.getByRole('button', { name: /^Change teacher: / }).click();
      await first.getByRole('dialog', { name: 'Pick a teacher' }).waitFor();
      await look('pick-teacher', { within: 'dialog[open]' });
      await button(first, '+ Create a teacher').click();
      await button(first, 'Grandma').click();
      await look('create-teacher', { within: 'dialog[open]' });
      await first.keyboard.press('Escape');
      await first.reload();
      await first.getByTitle('Change AI model').click();
      const menu = first.getByRole('dialog', { name: 'Change AI model' });
      await menu.getByRole('group', { name: 'Models' }).getByRole('button', { name: 'Big' }).waitFor();
      await look('models', { layer: '[role=dialog]' });
      await menu.getByRole('button', { name: /^Teacher settings/ }).click();
      const settings = first.getByRole('dialog', { name: 'What does your teacher run on?' });
      for (const kind of ['Agent on this computer', 'Your own command', 'Model API']) {
        await button(settings, kind).click();
        await look(`settings-${kind.split(' ').at(-1).toLowerCase()}`, { within: 'dialog[open]' });
      }
      done();
    }));

  contract(`英文版 T12 ${width}px：上課、舉手、換老師、請學習者寫、考題；舉手選單不蓋住作答面板`, () => withHome({ teacher: threeTurns() }, async (home) => {
    await home.api('PUT', '/api/preferences', { language: 'en' });
    const id = await home.start('How Redis works', { language: 'en' });
    await home.whenStatus(id, 'ready');
    const page = await home.page(`/lessons/${id}`, { width, locale: 'en-US' });
    const { look, add, done } = checker(page, width);
    const raise = page.locator('.wb-raise-btn');
    /** 打開舉手選單看一次再收起。 */
    const lookRaised = async (where) => {
      await raise.click();
      await look(where, { layer: '.wb-quick' });
      if (covers(await rect(page, '.wb-quick'), await rect(page, '.wb-dock'))) add(`${where}：舉手選單蓋住作答面板`);
      await raise.click();
    };
    /** 看一次，另外量角落的按鈕有沒有壓到作答面板。 */
    const lookLesson = async (where) => {
      await look(where);
      for (const corner of ['.wb-raise-btn', '.wb-pause', '.wb-tutor-btn'])
        if (covers(await rect(page, corner), await rect(page, '.wb-dock'))) add(`${where}：${corner} 壓到作答面板`);
    };
    await button(page, 'Continue class').click();
    await page.locator('.wb-choice').first().waitFor();
    await lookLesson('lesson');
    await lookRaised('lesson-raise');
    await page.locator('.wb-tutor-btn').click();
    await look('lesson-tutors', { layer: '.wb-tutor-menu' });
    await page.locator('.wb-tutor-btn').click();
    if (await page.locator('.wb-more-btn').isVisible()) {
      await page.locator('.wb-more-btn').click();
      await look('lesson-more', { layer: '.wb-more-menu' });
      await page.locator('.wb-more-btn').click();
    }
    if (width === 390) {
      await page.locator('.wb-side-btn').click();
      await look('lesson-side', { within: '.wb-side' });
      await page.locator('.wb-side-btn').click();
    }
    // 「Resume」比「Pause」長
    await page.locator('.wb-pause').click();
    await lookLesson('lesson-paused');
    await page.locator('.wb-pause').click();
    await page.locator('.wb-choice').first().click();
    await page.locator('.wb-write').waitFor();
    await lookLesson('write');
    await lookRaised('write-raise');
    await page.locator('.wb-write').fill('10 000 x 100 ns = 1 ms');
    await button(page, 'Give it to the teacher').click();
    await page.locator('.wb-dontknow.is-shown').waitFor();
    await lookLesson('quiz');
    await lookRaised('quiz-raise');
    done();
  }));
}

// 舉手選單的位置兩種語言同一套：旁邊放得下就維持原本的位置，放不下才移到作答面板上面
contract('英文版 T12 中文課的舉手選單：旁邊放得下時位置不變，放不下時也不蓋住作答面板', () => withHome({}, async (home) => {
  const id = await home.start('Redis');
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`, { width: 1440 });
  await button(page, '繼續上課').click();
  await page.locator('.wb-choice').first().waitFor();
  await page.locator('.wb-raise-btn').click();
  const bad = [];
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(() => {
      const [menu, dock] = ['.wb-quick', '.wb-dock'].map((s) => document.querySelector(s).getBoundingClientRect());
      return menu.width > 0 && (menu.left >= dock.right || menu.bottom <= dock.top);
    }, null, { timeout: 2000 }).catch(() => bad.push(`${width}px 蓋住作答面板`));
    const menu = await rect(page, '.wb-quick');
    if (menu.top < 0 || menu.left < 0) bad.push(`${width}px 超出畫面`);
  }
  assert.deepEqual(bad, []);
  // 變寬之後回到按鈕正上方
  await page.waitForFunction(() => {
    const [menu, btn] = ['.wb-quick', '.wb-raise-btn'].map((s) => document.querySelector(s).getBoundingClientRect());
    return Math.round(btn.top - menu.bottom) === 8 && Math.round(menu.right - btn.right) === 0;
  }, null, { timeout: 3000 });
}));
