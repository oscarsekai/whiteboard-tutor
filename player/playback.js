// 播放順序：還沒播的指令，講稿和書寫誰先誰後、停留、暫停、跳過、還原與進度。
// 還沒播的指令只有這裡能改。畫東西請內容做，鏡頭請白板區做，講稿與選項請作答面板做。
import { charCount } from '../lib/shared/rules.mjs';
import { isInteractive } from '../lib/shared/interactive.mjs';
import { ticker } from './dom.js';

const MIN_DWELL_MS = 1200;
// 重播時學習者寫的內容：每個字多停多久、最多多停多久
const WROTE_CHAR_MS = 80;
const WROTE_MAX_MS = 6000;
// 在白板上放東西或做記號的指令：鏡頭跟著它走
const BOARD_ACTIONS = ['note', 'show', 'mark'];

/** 帶 walk 的圖展開成「放上圖、說一句、畫那一層（或操作互動圖）、說下一句…」，講解與動作照一般的兩條線走。 */
function expandWalk(cmd) {
  if (cmd.do !== 'show' || !Array.isArray(cmd.walk) || !['sketch', 'play'].includes(cmd.as)) return [cmd];
  const { id, turn, closing } = cmd;
  const operates = isInteractive(cmd) ? id : undefined;
  return [cmd, ...cmd.walk.flatMap((s) => [
    { do: 'say', words: String(s?.words ?? ''), turn, closing, operates },
    operates ? { do: 'adjust', id, set: s?.set ?? {}, turn, closing } : { do: 'reveal', id, layer: s?.layer, turn, closing },
  ])];
}

/**
 * 建立播放順序。ink、view、dock 是內容、白板區、作答面板；cps 是講稿每秒幾個字；pace() 回傳 {speed, manual}；
 * chosen、wrote 是每回合被選的選項、學習者自己寫的內容（複習包）。signal 中止時全部停掉。回呼：
 * - onProgress(count)：學習者看到第幾條了
 * - onIdle(last)：全部播完，last 是最後一條
 * - onPaused(paused)：暫停或繼續了
 */
export function createPlayback({ ink, view, dock, live, signal, cps, pace, chosen, wrote, onProgress, onIdle, onPaused }) {
  let paused = false;
  let playingTurn = 0; // 正在播哪一回合
  // 講稿和書寫是兩條線：say 開始後，後面的板書、圖、標記跟它同時進行；
  // 下一條 say 或 ask 要等前一段講稿的停留和其間的書寫都結束才開始。
  const queue = [];
  let running = false;
  let ctx = null; // 書寫線上目前這條指令的播放狀態
  let speech = null; // 講稿線：{c, done: Promise, ms 這句講多久}
  let lastPlayed = null;
  let shown = 0; // 學習者看到第幾條
  const endings = new WeakSet(); // 一條指令展開後的最後一步：做到這裡才算看完那一條
  function markShown(cmd) {
    if (signal.aborted || !endings.has(cmd)) return;
    shown += 1;
    onProgress(shown);
  }
  let arrived = null; // 佇列空著、還在等講稿時，新指令到了用它叫醒 pump
  const pauseWaiters = new Set();
  const newCtx = () => ({ instant: false, anims: new Set(), wakers: new Set() });

  const waitUnpaused = () => (paused ? new Promise((r) => pauseWaiters.add(r)) : Promise.resolve());

  /** 停留：自動時倒數（暫停或手動時不倒數），跳下一步時立刻結束。 */
  function dwell(c, ms, { manualStops = true } = {}) {
    if (c.instant) return Promise.resolve();
    return new Promise((resolve) => {
      let left = ms;
      let last = performance.now();
      const done = () => {
        clearInterval(timer);
        c.wakers.delete(done);
        resolve();
      };
      const timer = setInterval(() => {
        const now = performance.now();
        if (!paused && !(manualStops && pace().manual)) left -= now - last;
        last = now;
        if (left <= 0) done();
      }, 15);
      c.wakers.add(done);
    });
  }

  function finishCtx(c) {
    c.instant = true;
    for (const a of c.anims) {
      try {
        a.finish();
      } catch {
        // 已經結束的動畫
      }
    }
    for (const w of [...c.wakers]) w();
  }

  function startSpeech(cmd) {
    const c = newCtx();
    const ms = Math.max(MIN_DWELL_MS, (charCount(cmd.words) / cps) * 1000) / pace().speed;
    const mark = dock.karaoke(cmd.words);
    // 卡拉 OK 跟停留時間同步；暫停時一起停
    const k = ticker(ms, mark);
    if (paused) k.pause();
    c.anims.add(k);
    // 跳過互動圖的講解時，老師的操作直接到最後位置；手動步進按鍵是看下一步，不算跳過
    if (cmd.operates) c.anims.add({ pause() {}, play() {}, finish: () => { if (!pace().manual) ink.finishWidget(cmd.operates); } });
    const done = dwell(c, ms).then(() => {
      k.finish();
      if (speech?.c === c) speech = null;
    });
    speech = { c, done, ms };
  }

  async function play(cmd, c) {
    playingTurn = cmd.turn ?? playingTurn;
    // 播到下一回合（含收尾回合）的第一條指令時收起上一回合的選項
    const open = dock.choicesShown();
    if (open && playingTurn !== open.turn) dock.hideChoices();
    if (cmd.do === 'say') {
      startSpeech(cmd);
      return;
    }
    if (cmd.do === 'rest') {
      await dwell(c, ((Number(cmd.seconds) || 0) * 1000) / pace().speed);
      return;
    }
    if (cmd.do === 'ask') {
      if (live) dock.showChoices(cmd);
      else {
        const written = wrote?.[cmd.turn] ?? null;
        dock.showChoices(cmd, { chosen: chosen?.[cmd.turn] ?? null, wrote: written, interactive: false });
        // 複習包的選項停 2 秒，學習者寫的內容照長度多停一下；只除以速度倍數，不受 ?cps= 影響
        await dwell(c, (2000 + Math.min(WROTE_MAX_MS, charCount(written ?? '') * WROTE_CHAR_MS)) / pace().speed);
      }
      return;
    }
    const rewritesNotes = isRecapRewrite(cmd);
    const r = ink.draw(cmd);
    if (!r) return;
    if (BOARD_ACTIONS.includes(cmd.do) && !rewritesNotes) view.follow(r.el, { turn: cmd.turn, marks: r.marks });
    if (r.ready) await r.ready; // 手繪版換好再進場
    // 等手繪版的時候可能被跳過，所以現在才看還有哪幾層沒講到
    const later = new Set(queue.filter((q) => q.do === 'reveal' && q.id === cmd.id).map((q) => q.layer));
    const anims = r.animate({ later, ms: speech?.ms ?? null });
    for (const a of anims) {
      c.anims.add(a);
      if (paused) a.pause();
      if (c.instant) a.finish();
    }
    await Promise.all(anims.map((a) => a.finished.catch(() => {})));
    // 手動步進：每條畫東西的指令畫完都停下等按鍵，複雜的圖才能一步步看
    if (pace().manual) await dwell(c, 1);
  }

  /** 改寫今日重點裡已存在的元素（例如打勾）：鏡頭不動，也不算新的焦點。套用之前判斷。 */
  const isRecapRewrite = (cmd) => cmd.do === 'note' && cmd.place === 'recap' && drawn(cmd.id) !== null;
  const drawn = (id) => ink.find((cmd) => cmd.id === id);

  /** 不播動畫、不顯示講稿與選項，直接套用。 */
  function applySilently(cmd) {
    if ([...BOARD_ACTIONS, 'reveal', 'adjust'].includes(cmd.do)) ink.apply(cmd);
    lastPlayed = cmd;
    markShown(cmd);
  }

  async function pump() {
    if (running) return;
    running = true;
    for (;;) {
      if (!queue.length) {
        // 佇列空了還要等最後一段講稿停留完，才算播完；等的時候新指令到了就接著播（指令是一條條串流進來的）
        if (speech) {
          await Promise.race([speech.done, new Promise((r) => (arrived = r))]);
          arrived = null;
          continue;
        }
        break;
      }
      await waitUnpaused();
      if (!queue.length) continue;
      const cmd = queue[0];
      if ((cmd.do === 'say' || cmd.do === 'ask') && speech) {
        await speech.done;
        continue;
      }
      queue.shift();
      ctx = newCtx();
      await play(cmd, ctx);
      ctx = null;
      lastPlayed = cmd;
      markShown(cmd);
    }
    running = false;
    if (!signal.aborted) onIdle(lastPlayed);
  }

  /** 正在做的這條和這段講稿立刻做完。 */
  function finishNow() {
    if (ctx) finishCtx(ctx);
    if (speech) finishCtx(speech.c);
  }
  signal.addEventListener('abort', () => {
    queue.length = 0;
    setPaused(false);
    finishNow();
  });

  // ---- 對外的功能 ----
  /** 把指令排到最後面，沒在播就開始播。 */
  function enqueue(cmds) {
    if (signal.aborted) return;
    for (const cmd of cmds) {
      const steps = expandWalk(cmd);
      endings.add(steps.at(-1));
      queue.push(...steps);
    }
    arrived?.();
    pump();
  }
  /** 暫停或繼續：停住或接著播正在跑的動畫、講稿與停留。 */
  function setPaused(v) {
    paused = v;
    onPaused(v);
    for (const c of [ctx, speech?.c]) if (c) for (const a of c.anims) (paused ? a.pause() : a.play());
    if (!paused) for (const w of pauseWaiters) w();
    pauseWaiters.clear();
  }
  /** 暫停就繼續，在播就暫停。 */
  const togglePause = () => setPaused(!paused);
  /** 下一步：先把書寫線上正在做的做完（板書直接寫完、停留跳過）；書寫線閒著時才結束這段講稿。 */
  function step() {
    if (ctx) finishCtx(ctx);
    else if (speech) finishCtx(speech.c);
  }
  /** 全部做完（打斷）：目前這條和這段講稿立刻做完，剩下的全部直接畫好，收起選項。 */
  function flush() {
    const rest = queue.splice(0);
    finishNow();
    for (const c of rest) applySilently(c);
    dock.hideChoices();
  }
  /** 還原（第一次載入）：全部直接畫好，鏡頭移到最後一條會移動鏡頭的指令所指的那一塊（改寫今日重點不算）。 */
  function restore(cmds) {
    let last = null;
    const turn = cmds.at(-1)?.turn ?? null;
    const touched = [];
    for (const c of cmds) {
      // 要在套用之前判斷：套用之後今日重點的元素一定已經存在
      const follows = BOARD_ACTIONS.includes(c.do) && !isRecapRewrite(c);
      if (follows) last = c;
      applySilently(c);
      // 最後一回合寫入、標記過的也記下來：還原後才展開的選項面板要避開它們，跟邊播邊畫時一樣
      const it = follows && c.turn === turn && drawn(c.id ?? c.on);
      if (it) touched.push(it.el);
    }
    const placed = cmds.filter((c) => c.turn === turn && (c.do === 'note' || c.do === 'show')).map((c) => drawn(c.id)?.el).filter(Boolean);
    view.restore({ turn, placed, touched, last: (last && drawn(last.id ?? last.on)?.el) ?? null });
    if (!cmds.length) return;
    playingTurn = turn;
    shown += cmds.length;
    onProgress(shown);
  }
  /** 快轉到還沒播到的那塊白板：它第一條指令之前的內容立刻畫好，從那裡繼續播。已經播到、或根本沒有那塊時回傳 false。 */
  function fastForwardTo(board) {
    if (ink.find((cmd) => cmd.board === board)) return false;
    const i = queue.findIndex((c) => c.board === board);
    if (i < 0) return false;
    finishNow();
    for (const c of queue.splice(0, i)) applySilently(c);
    view.resume();
    return true;
  }
  /** 正在播哪一回合；不改任何東西。 */
  const turn = () => playingTurn;
  /** 還有沒播完的；不改任何東西。 */
  const isBusy = () => running || queue.length > 0;

  return { enqueue, setPaused, togglePause, step, flush, restore, fastForwardTo, turn, isBusy };
}
