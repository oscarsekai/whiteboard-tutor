// 互動圖：放進隔離框（view/frame）、「問老師」、照老師的 walk 操作、還沒好時的占位、壞掉時換成靜態圖。
import { isPlaceholder } from '../../../shared/board/interactive.ts';
import { h } from '../../dom.ts';
import type { Drawn, Item, Question } from '../../ink/item.ts';
import { createWidget, type Widget } from '../../view/frame/index.ts';
import type { MakeFigure } from '../figure.ts';
import { addCaption, fadeIn, putDiagram } from '../tools.ts';
import './play.css';

// 老師操作一步，在這句講解的前六成內移到，留一點給訊息來回
const OPERATE_PART = 0.55;

export const play: MakeFigure = (stage) => {
  const { words, live, speed } = stage;
  /** 現在是互動圖的那幾塊；占位、換成靜態圖的不在裡面。 */
  const running = new WeakMap<Item, { widget: Widget; question: Question }>();

  function markInteractive(it: Item): void {
    it.el.classList.add('is-interactive');
    stage.onWidget();
  }
  function drawPlaceholder(it: Item): Drawn {
    markInteractive(it);
    it.el.append(h('div', { class: 'wb-widget-pending' }, h('div', { class: 'wb-drawing-badge', text: words.makingWidget })));
    addCaption(it, it.cmd.caption);
    return { el: it.el, animate: () => [fadeIn(it, speed())] };
  }
  /** 這張圖不再是互動圖（換成靜態圖、被改寫）：不再收它的訊息，附著的也收掉。 */
  function clear(it: Item): void {
    const now = running.get(it);
    running.delete(it);
    it.el.classList.remove('is-interactive');
    if (!now) return;
    stage.onQuestionChange(now.question);
    now.widget.dispose();
  }
  function drawWidget(it: Item): Drawn {
    const { el, cmd } = it;
    const widget = createWidget(cmd, {
      language: stage.language, nonce: stage.frameNonce,
      onReport() {
        askBtn.disabled = false;
        stage.onQuestionChange(question);
      },
      onTouch: stage.onWidgetTouch,
      onWheel: (e) => stage.onWidgetWheel(widget.frame, e),
      onFail() {
        clear(it);
        el.replaceChildren();
        void putDiagram(it, cmd.svg, words.roughFailed);
        addCaption(it, words.widgetFailed(String(cmd.caption ?? '')));
      },
    });
    const question: Question = {
      target: () => stage.targetOf(cmd),
      // 有回報之後才按得到「問老師」，所以送出時一定有數值
      current: () => widget.current() ?? { values: {}, state: '' },
      alive: () => running.get(it)?.widget === widget,
    };
    const askBtn = h('button', { class: 'wb-widget-ask', text: words.askTeacher, disabled: '', onclick: () => {
      widget.touch();
      stage.onQuestion(question);
    } });
    widget.frame.addEventListener('pointerenter', stage.onWidgetEnter);
    running.set(it, { widget, question });
    markInteractive(it);
    const card = h('div', { class: 'wb-widget' }, widget.frame);
    if (live) card.append(h('div', { class: 'wb-widget-foot' }, h('span', { text: words.widgetHint }), askBtn));
    el.append(card);
    addCaption(it, cmd.caption);
    return { el, animate: () => [fadeIn(it, speed()), widget.untilReady()] };
  }

  return {
    clear,
    draw: (it) => (isPlaceholder(it.cmd) ? drawPlaceholder(it) : drawWidget(it)),
    /** 老師操作這一步。 */
    step(it, { set }, silent) {
      const widget = running.get(it)?.widget;
      if (!widget) return null;
      if (silent) widget.finish();
      return { el: it.el, animate: ({ ms }) => [widget.operate({ ...Object(set) }, (ms ?? 0) * OPERATE_PART)] };
    },
    finish: (it) => running.get(it)?.widget.finish(),
  };
};
