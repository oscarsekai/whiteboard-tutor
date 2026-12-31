// 前端的純函式：模型選單的規則、找老師；以及 feature 之間不互相引用。
import '../web-modules.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DEFAULT_TUTOR, TUTORS } from '../../shared/rules.ts';
import { skillDir } from '../helpers.mjs';

const { failedItems, isOption, levelAt, levelFor, levelName, optionsOf, samePicked, toPicked, usedFailedItems } =
  await import('../../web/src/features/teachers/domain/models/index.ts');
const { zh } = await import('../../web/src/shared/text/zh/index.ts');
const { findTutor } = await import('../../web/src/shared/utils/findTutor/index.ts');

const levels = (model, ...efforts) => efforts.map((effort) => ({ id: effort, model, effort }));
const BIG = { name: 'Big', preset: true, levels: levels('big', '', 'low', 'high') };
const SMALL = { name: 'Small', preset: false, levels: levels('small', '', 'low') };
const source = (more = {}) => ({
  id: 'claude',
  kind: 'agent',
  name: 'Claude Code',
  model: '',
  effort: '',
  efforts: ['low', 'high'],
  failed: [],
  passed: [],
  ...more,
});
const failed = (model, effort, ...items) => ({ model, effort, items: items.length ? items : ['format'] });
const picked = (model, effort = '', sourceId = 'claude') => ({ sourceId, model, effort });

test('強度的名稱；選擇轉成三個欄位；兩個選擇一不一樣', () => {
  assert.deepEqual(['', 'low', 'max', 'turbo'].map((id) => levelName(id, zh.teachers.levels)), ['不指定', '低', '最高', 'turbo']);
  assert.deepEqual(toPicked({ sourceId: 'claude' }), picked(''));
  assert.deepEqual(toPicked({ sourceId: 'claude', model: 'big', effort: 'low', name: '多的' }), picked('big', 'low'));
  assert.deepEqual([toPicked(null), toPicked(undefined)], [null, null]);
  assert.equal(samePicked(picked('big', 'low'), picked('big', 'low')), true);
  for (const other of [picked('small', 'low'), picked('big'), picked('big', 'low', 'codex'), null])
    assert.equal(samePicked(picked('big', 'low'), other), false);
  assert.equal(samePicked(null, null), false);
});

test('一個來源可以選的模型：問到的清單、問不到、自己填的指令、模型 API；清單裡沒有現在用的就補一列', () => {
  const list = [BIG, SMALL];
  assert.deepEqual(optionsOf(source(), list, null), list);
  assert.deepEqual(optionsOf(source(), list, picked('', 'low')), list, '模型留空就是標了預設的那一個');
  assert.deepEqual(optionsOf(source(), list, picked('old', 'low')), [
    ...list,
    { name: 'old', preset: false, levels: levels('old', 'low') },
  ]);
  assert.deepEqual(optionsOf(source(), list, picked('old', 'low', 'codex')), list, '別家用的不補在這一家');
  const preset = (effort) => ({ name: '預設模型', preset: true, levels: levels('', effort) });
  assert.deepEqual(optionsOf(source(), null, null), [preset('')]);
  assert.deepEqual(optionsOf(source(), null, picked('', 'high')), [preset('high')], '問不到時沿用現在的強度');
  assert.deepEqual(optionsOf(source(), null, picked('big', 'high')), [
    preset('high'),
    { name: 'big', preset: false, levels: levels('big', 'high') },
  ]);
  assert.deepEqual(optionsOf(source({ id: 'mine', kind: 'command', name: '我的老師', efforts: [] }), null, null), [
    { name: '我的老師', preset: true, levels: levels('', '') },
  ]);
  const api = source({ id: 'api', kind: 'api', name: '本機模型', model: 'local' });
  assert.deepEqual(optionsOf(api, null, picked('local', 'low', 'api')), [
    { name: 'local', preset: false, levels: levels('local', '', 'low', 'high') },
  ]);
  assert.deepEqual(optionsOf(api, null, picked('before', '', 'api')), [
    { name: 'local', preset: false, levels: levels('local', '', 'low', 'high') },
    { name: 'before', preset: false, levels: levels('before', '', 'low', 'high') },
  ]);
});

test('現在用的是哪一項、拉桿的第幾格', () => {
  assert.deepEqual([isOption(BIG, ''), isOption(SMALL, ''), isOption(SMALL, 'small'), isOption(SMALL, 'big')], [true, false, true, false]);
  assert.deepEqual([levelAt(BIG, picked('', 'high')), levelAt(BIG, picked('big', 'low')), levelAt(BIG, picked('big', 'max'))], [2, 1, 0]);
  // 強度寫在編號裡的那一家：每一格是不同的模型
  const gem = {
    name: 'Gem',
    preset: false,
    levels: [
      { id: 'low', model: 'gem-low', effort: '' },
      { id: 'high', model: 'gem-high', effort: '' },
    ],
  };
  assert.equal(levelAt(gem, picked('gem-high', '', 'agy')), 1);
});

test('哪一格測過沒通過：預設的那一項也看模型留空的紀錄；其他模型只看自己的', () => {
  const s = source({ failed: [failed('', 'high'), failed('small', 'low', 'tools', 'format')] });
  assert.deepEqual(BIG.levels.map((l) => failedItems(s, BIG, l)), [null, null, ['format']]);
  assert.deepEqual(SMALL.levels.map((l) => failedItems(s, SMALL, l)), [null, ['tools', 'format']]);
  assert.equal(failedItems(source({ failed: [failed('', '')] }), SMALL, SMALL.levels[0]), null);
  // 同一格用模型名稱測過、通過了，就不看留空的紀錄
  assert.equal(failedItems(source({ passed: [{ model: 'big', effort: 'high' }], failed: [failed('', 'high')] }), BIG, BIG.levels[2]), null);
});

test('正在用的那一個有沒有沒通過：照它自己的設定看，模型留空時不看模型名稱的紀錄', () => {
  assert.deepEqual(usedFailedItems(source({ failed: [failed('', '')] }), BIG, picked('')), ['format']);
  assert.equal(usedFailedItems(source({ failed: [failed('big', '')] }), BIG, picked('')), null);
  assert.deepEqual(usedFailedItems(source({ failed: [failed('big', 'low', 'lock')] }), BIG, picked('big', 'low')), ['lock']);
  assert.equal(usedFailedItems(source(), BIG, picked('')), null);
});

test('換到這個模型用哪一格：原本的強度，不行就不指定，再不行就第一個能用的；都沒過是 null', () => {
  const at = (s, id) => levelFor(s, BIG, id);
  const [none, low, high] = BIG.levels;
  assert.deepEqual(at(source(), 'high'), high);
  assert.deepEqual(at(source(), 'max'), none, '不支援就不指定');
  assert.deepEqual(at(source({ failed: [failed('big', 'high')] }), 'high'), none);
  assert.deepEqual(at(source({ failed: [failed('big', 'high'), failed('', '')] }), 'high'), low);
  assert.equal(at(source({ failed: [failed('big', ''), failed('big', 'low'), failed('', 'high')] }), 'high'), null);
});

test('找老師：清單裡的那一位；找不到就是文老師，清單是空的也一樣', () => {
  const mine = { id: 'own-1', name: '阿嬤', style: '自訂', line: '你看喔', mine: true };
  const writer = TUTORS.find((t) => t.id === DEFAULT_TUTOR);
  assert.deepEqual(findTutor([...TUTORS, mine], 'own-1'), mine);
  assert.deepEqual(findTutor([mine, ...TUTORS], 'deleted'), writer);
  assert.deepEqual(findTutor([], 'own-1'), TUTORS[0]);
});

test('前端的 feature 之間不互相引用：要用別人的由路由檔接上，或放進共用層', () => {
  const root = path.join(skillDir, 'web', 'src', 'features');
  const crossing = fs.readdirSync(root, { recursive: true }).filter((f) => /\.tsx?$/.test(f)).flatMap((file) => {
    // import、export … from、import()，路徑寫 @/ 或相對的都算
    const used = [...fs.readFileSync(path.join(root, file), 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map(
      (m) => m[1],
    );
    const inside = used.map((to) =>
      path.relative(
        root,
        to.startsWith('@/') ? path.join(root, '..', to.slice(2)) : to.startsWith('.') ? path.resolve(root, path.dirname(file), to) : root,
      ),
    );
    return inside
      .filter((to) => to && !to.startsWith('..') && to.split(path.sep)[0] !== file.split(path.sep)[0])
      .map((to) => `${file} → ${to}`);
  });
  assert.deepEqual(crossing, []);
});
