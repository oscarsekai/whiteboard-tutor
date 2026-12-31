// 模型選單的測試共用的操作。
import assert from 'node:assert/strict';
import { modelButton } from '../model-menu.mjs';
import { until } from '../fake-teacher.mjs';

export const ALL = ['claude', 'codex', 'agy'];
export const button = (scope, name) => scope.getByRole('button', { name, exact: true });
export const shows = (page, name) => modelButton(page).filter({ hasText: name }).waitFor();
export const focused = (locator) => locator.evaluate((e) => e === document.activeElement);
export const gone = (locator) => locator.waitFor({ state: 'detached' });
/** 首頁現在用的來源、模型、強度。 */
export const saved = async (home) => {
  const { sources, defaultId } = (await home.api('GET', '/api/teachers')).json;
  const s = sources.find((x) => x.id === defaultId);
  return [s.id, s.model, s.effort];
};
export const lessonModel = async (home, id) => {
  const { sourceId, model, effort } = (await home.lesson(id)).teacher;
  return [sourceId, model, effort];
};
export const savedAs = (read, want) => until(async () => (await read()).join() === want.join(), `存成 ${want}`);
/** Claude 的 Big 用這種強度時檢查不過；ok() 之後就過。 */
export const failing = (home, model, ...efforts) => {
  let bad = true;
  const effortOf = (args) => (args.includes('--effort') ? args[args.indexOf('--effort') + 1] : '');
  home.teacher.handlers.check = (call) =>
    bad && call.args.includes(model) && efforts.includes(effortOf(call.args)) && call.prompt.includes('格式測試')
      ? call.say('不照格式\n')
      : home.teacher.defaults.check(call);
  return { ok: () => { bad = false; } };
};
/** 換成這個模型與強度再叫它一次，讓「沒通過」留下紀錄。 */
export const recordFailure = async (home, lesson, model, effort) => {
  assert.equal((await home.api('PATCH', `/api/lessons/${lesson}`, { teacher: { sourceId: 'claude', model, effort } })).status, 200);
  const running = (await home.lesson(lesson)).status === 'interrupted';
  await home.api('POST', `/api/lessons/${lesson}/events`, running ? { kind: 'retry' } : { kind: 'ask', type: 'chat', text: '繼續' });
  await until(
    async () => (await home.api('GET', '/api/teachers')).json.sources[0].failed.some((f) => f.model === model && f.effort === effort),
    '留下紀錄',
  );
  await home.whenStatus(lesson, 'interrupted');
};

/** 打開一堂寫好第一回合的課，播到可以作答。 */
export async function inClass(home, topic = '季風', more) {
  const id = await home.start(topic, more);
  await home.whenStatus(id, 'ready');
  const page = await home.page(`/lessons/${id}`);
  await button(page, '繼續上課').click();
  await page.locator('.wb-choice').first().waitFor();
  return { id, page };
}
