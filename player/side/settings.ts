// 自動／手動與速度：學習者選了什麼，記在瀏覽器裡。
import { h } from '../dom.ts';
import type { LessonWords } from '../texts.ts';

const KEY = 'whiteboard-tutor:settings';
const SPEEDS = [1, 1.5, 2];

export interface Pace {
  /** 幾倍速。 */
  speed: number;
  /** 每一步都等學習者按鍵。 */
  manual: boolean;
}

function load(): Pace {
  try {
    const s: { manual?: unknown; speed?: unknown } = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { manual: s.manual === true, speed: SPEEDS.find((v) => v === s.speed) ?? 1 };
  } catch {
    return { manual: false, speed: 1 };
  }
}

export function createSettings(words: LessonWords) {
  let pace = load();
  function choose(change: Partial<Pace>): void {
    pace = { ...pace, ...change };
    try {
      localStorage.setItem(KEY, JSON.stringify({ manual: pace.manual, speed: pace.speed }));
    } catch {
      // 瀏覽器不讓存時，設定只在這次開啟有效
    }
    render();
  }
  const auto = h('button', { 'data-mode': 'auto', text: words.auto, onclick: () => choose({ manual: false }) });
  const manual = h('button', { 'data-mode': 'manual', text: words.manual, onclick: () => choose({ manual: true }) });
  const speeds = SPEEDS.map((speed) => ({
    speed, button: h('button', { 'data-speed': String(speed), text: `${speed}x`, onclick: () => choose({ speed }) }),
  }));
  function render(): void {
    auto.classList.toggle('is-on', !pace.manual);
    manual.classList.toggle('is-on', pace.manual);
    for (const { speed, button } of speeds) button.classList.toggle('is-on', speed === pace.speed);
  }
  render();
  return {
    els: [
      h('div', { class: 'wb-pill wb-mode' }, auto, manual),
      h('div', { class: 'wb-pill wb-speed' }, ...speeds.map(({ button }) => button)),
    ],
    pace: (): Pace => pace,
  };
}
