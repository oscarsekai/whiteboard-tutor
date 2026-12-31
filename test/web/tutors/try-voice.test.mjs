// 自訂老師的試講：設計 T26–T29。
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { sleep, say } from '../../helpers.mjs';
import { addModel } from '../../fake-model.mjs';
import { closeBrowser, contract, withHome, withModel } from '../../home-helpers.mjs';
import { gate, until } from '../../fake-teacher.mjs';
import { alert, button, chosen, fill, form, gone, GRANNY, howBox, list, nameBox, openNew, prefs, save } from './tutor-helpers.mjs';

after(closeBrowser);
const trial = (page) => form(page).getByRole('button', { name: /試講/ });

contract('設計 T28 試講失敗、檢查沒過、講太久：畫面寫出這一次的原因，打的字還在，仍然可以存', () => withHome({ times: 'voice=4000' }, async (home) => {
  const page = await home.page();
  await openNew(page);
  await fill(page, GRANNY);
  const fails = async (...reasons) => {
    await trial(page).click();
    for (const r of reasons) await alert(form(page), r).waitFor();
  };
  home.teacher.handlers.check = (call) => call.say('不照格式\n');
  await fails('檢查 AI 時沒有通過', '沒通過「寫得出白板的格式」：只收到 0 條白板指令');
  delete home.teacher.handlers.check;
  home.teacher.handlers.voice = (call) => { call.stderr('something odd happened'); call.exit(1); };
  await fails('something odd happened');
  home.teacher.handlers.voice = (call) => { call.stderr('usage limit reached'); call.exit(1); };
  await fails('這個帳號的額度用完了');
  assert.doesNotMatch(await alert(form(page), '額度用完').innerText(), /再試一次|usage limit/, '再試也一樣，不叫學習者再試');
  home.teacher.handlers.voice = () => {};
  await fails('它沒有回答');
  home.teacher.handlers.voice = (call) => call.closed;
  await fails('講太久了');
  assert.deepEqual([await nameBox(page).inputValue(), await howBox(page).inputValue()], [GRANNY.name, GRANNY.how]);
  await save(page).click();
  await button(page, '換老師：阿嬤').waitFor();
}));

contract('設計 T26、T27 試講：先檢查老師再講，存好後選老師看得到那句；改了講法就不算數，講到一半改的不出現；只改名字顏色會留著', () => withHome({}, async (home) => {
  const checking = gate();
  home.teacher.handlers.check = async (call) => { await checking.wait(); await home.teacher.defaults.check(call); };
  const page = await home.page();
  await openNew(page);
  await fill(page, GRANNY);
  await trial(page).click();
  await form(page).getByText('檢查老師…').waitFor();
  checking.open();
  const quote = form(page).getByText('「這件事我慢慢講給你聽。」');
  await quote.waitFor();
  await save(page).click();
  await button(page, '換老師：阿嬤').waitFor();
  await chosen(page).click();
  await list(page).getByText('「這件事我慢慢講給你聽。」').waitFor();

  await button(list(page), '修改 阿嬤').click();
  await quote.waitFor();
  await nameBox(page).fill('阿公');
  await form(page).getByRole('radio', { name: '綠' }).check();
  await save(page).click();
  await gone(form(page));
  await list(page).locator('button', { hasText: '阿公' }).getByText('「這件事我慢慢講給你聽。」').waitFor();

  await button(list(page), '修改 阿公').click();
  await howBox(page).fill('講得很快。');
  await gone(quote);
  const talking = gate();
  home.teacher.handlers.voice = async (call) => { await Promise.race([talking.wait(), call.closed]); call.say('舊講法的句子'); };
  await trial(page).click();
  await until(() => home.teacher.of('voice').length === 2, '開始講');
  await howBox(page).fill('講得更快。');
  await home.teacher.of('voice')[1].closed;
  talking.open();
  await sleep(300);
  assert.equal(await form(page).getByText('舊講法的句子').count(), 0);
  assert.equal(await form(page).getByRole('alert').count(), 0, '自己改的不用說明');
  await save(page).click();
  await gone(form(page));
  assert.equal((await prefs(home)).tutors.at(-1).line, '講得更快。', '沒有示範句');
}));

contract('設計 T29 試講途中關掉表單就停掉；被另一個分頁的試講取代時說明，同一張再按一次不說明', () => withHome({}, async (home) => {
  const [a, b] = [await home.page(), await home.page()];
  for (const page of [a, b]) {
    await openNew(page);
    await fill(page, GRANNY);
  }
  home.teacher.handlers.voice = (call) => call.closed;
  const voices = (n) => until(() => home.teacher.of('voice').length === n, `第 ${n} 次試講`);
  await trial(a).click();
  await voices(1);
  await trial(b).click();
  await alert(form(a), '換成別的試講了').waitFor();
  await voices(2);
  assert.equal(await form(b).getByRole('alert').count(), 0);
  await button(form(b), '關閉').click();
  await until(() => home.teacher.running().length === 0, 'AI 停掉');
  // 同一張講到一半再按一次：停掉前一次重來，不用說明
  await trial(a).click();
  await voices(3);
  delete home.teacher.handlers.voice;
  await trial(a).click();
  await home.teacher.of('voice')[2].closed;
  await form(a).getByText('「這件事我慢慢講給你聽。」').waitFor();
  assert.equal(await form(a).getByRole('alert').count(), 0);
}));

test('設計 T28 模型 API 試講失敗：說 API key 不對，不叫學習者去終端機登入', () => withModel({ agents: [] }, async (home, service) => {
  await home.api('PUT', '/api/teachers/default', { id: (await addModel(home, service)).id });
  const page = await home.page();
  await openNew(page);
  await fill(page, GRANNY);
  await trial(page).click();
  await form(page).getByText('「看不到」').waitFor(); // 檢查通過，假服務的回答
  service.refuse = { status: 401, body: 'bad key' };
  await trial(page).click();
  await alert(form(page), 'API key 不對').waitFor();
}));
