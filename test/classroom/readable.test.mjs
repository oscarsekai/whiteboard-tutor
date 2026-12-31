// 這位 AI 能不能帶這些教材：判斷表逐格測。表在 server/classroom/readable.ts。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canTake, withoutWaiting } from '../../server/classroom/readable.ts';

const material = (kind, name) => ({ id: `id-${name}`, name, kind, chars: 0, images: kind === 'images' ? 1 : 0, at: '' });
const TEXT = material('text', '筆記.txt');
const IMAGE = material('images', '照片.png');
const URL = material('url', 'https://example.com/a');
/** 有讀不到的時候，六種時機各自的答案。 */
const WHEN = { start: 'no', attach: 'no', adopted: 'ask', adopted_unplanned: 'yes', change: 'ask', change_unplanned: 'no' };
const names = (verdict) => verdict.items.map((i) => [i.name, i.reason]);

const CASES = [
  { given: [], image: [], url: [] },
  { given: [TEXT], image: [], url: [] },
  { given: [IMAGE], image: [['照片.png', 'image']], url: [] },
  { given: [URL], image: [], url: [['https://example.com/a', 'url']] },
  { given: [TEXT, IMAGE, URL], image: [['照片.png', 'image']], url: [['https://example.com/a', 'url']] },
];

for (const [when, answer] of Object.entries(WHEN)) {
  test(`T28 ${when}：教材 × 看不看得懂圖 × 能不能開網址，每一格都跟表上一樣`, () => {
    for (const { given, image, url } of CASES) {
      for (const images of [true, false, null]) {
        for (const canOpenUrls of [true, false]) {
          const verdict = canTake({ images, canOpenUrls }, given, when);
          const cannot = [...(images ? [] : image), ...(canOpenUrls ? [] : url)];
          const expected = images === null && image.length ? 'check_first' : cannot.length ? answer : 'yes';
          const cell = `${given.map((m) => m.kind)} images=${images} urls=${canOpenUrls}`;
          assert.equal(verdict.can, expected, cell);
          assert.deepEqual(names(verdict), cannot, cell);
        }
      }
    }
  });
}

test('T28 不再等測試時，沒測過的當成看不懂圖：照表回答，不說要先測', () => {
  for (const [when, answer] of Object.entries(WHEN)) {
    const verdict = canTake(withoutWaiting({ images: null, canOpenUrls: true }), [TEXT, IMAGE], when);
    assert.deepEqual([verdict.can, names(verdict)], [answer, [['照片.png', 'image']]], when);
  }
});
