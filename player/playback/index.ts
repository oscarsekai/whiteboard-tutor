// 播放順序：還沒播的指令，講稿和書寫誰先誰後、停留、暫停、跳過、還原與進度。
// 還沒播的指令只有這裡能改。畫東西請內容做，鏡頭請白板區做，講稿與選項請作答面板做。
import type { BoardCommand } from '../../shared/lesson.ts';
import { charCount } from '../../shared/rules.ts';
import type { Dock } from '../dock/index.ts';
import { ticker } from '../dom.ts';
import type { Ink } from '../ink/index.ts';
import type { Pace } from '../side/settings.ts';
import type { View } from '../view/index.ts';
import { dwell, finishRun, newRun, type Run } from './run.ts';
import { changesBoard, expandWalk, onBoard } from './steps.ts';

const MIN_DWELL_MS = 1200;
// 複習包的選項停多久；學習者寫的內容每個字多停多久、最多多停多久
const CHOICES_MS = 2000;
const WROTE_CHAR_MS = 80;
const WROTE_MAX_MS = 6000;

export interface PlaybackOptions {
  ink: Ink; view: View; dock: Dock;
  /** 上課中；複習包是 false。 */
  live: boolean;
  /** 中止時全部停掉。 */
  signal: AbortSignal;
  /** 講稿每秒幾個字。 */
  cps: number;
  /** 學習者選的速度、是不是手動。 */
  pace(): Pace;
  /** 每回合被選的選項、學習者自己寫的內容（複習包）。 */
  chosen?: Record<number, number>;
  wrote?: Record<number, string>;
  /** 學習者看到第幾條了。 */
  onProgress(count: number): void;
  /** 全部播完，last 是最後一條。 */
  onIdle(last: BoardCommand | null): void;
  onPaused(paused: boolean): void;
}

/** 建立播放順序。 */
export function createPlayback({ ink, view, dock, live, signal, cps, pace, chosen, wrote, ...hooks }: PlaybackOptions) {
  let paused = false;
  let playingTurn = 0; // 正在播哪一回合
  // 講稿和書寫是兩條線：say 開始後，後面的板書、圖、標記跟它同時進行；
  // 下一條 say 或 ask 要等前一段講稿的停留和其間的書寫都結束才開始。
  const queue: BoardCommand[] = [];
  let running = false;
  let writing: Run | null = null; // 書寫線上目前這條指令
  let speech: { run: Run; done: Promise<void>; ms: number } | null = null; // 講稿線：這句講多久
  let lastPlayed: BoardCommand | null = null;
  let shown = 0; // 學習者看到第幾條
  const endings = new WeakSet<BoardCommand>(); // 一條指令展開後的最後一步：做到這裡才算看完那一條
  function markShown(cmd: BoardCommand): void {
    if (signal.aborted || !endings.has(cmd)) return;
    shown += 1;
    hooks.onProgress(shown);
  }
  let arrived: (() => void) | null = null; // 佇列空著、還在等講稿時，新指令到了用它叫醒 pump
  const pauseWaiters = new Set<() => void>();
  const waitUnpaused = (): Promise<void> => (paused ? new Promise((r) => { pauseWaiters.add(r); }) : Promise.resolve());
  /** 停留：暫停或手動時不倒數，跳下一步時立刻結束。 */
  const stay = (run: Run, ms: number): Promise<void> => dwell(run, ms, () => paused || pace().manual);

  function startSpeech(cmd: BoardCommand): void {
    const run = newRun();
    const ms = Math.max(MIN_DWELL_MS, (charCount(cmd.words) / cps) * 1000) / pace().speed;
    // 卡拉 OK 跟停留時間同步；暫停時一起停
    const karaoke = ticker(ms, dock.karaoke(String(cmd.words ?? '')));
    if (paused) karaoke.pause();
    run.motions.add(karaoke);
    // 跳過逐步講解時，圖直接到最後一步的樣子（互動圖是老師的最後位置）；手動步進按鍵是看下一步，不算跳過
    if (cmd.explains) {
      const finish = (): void => { if (!pace().manual) ink.finishWalk(cmd.explains); };
      run.motions.add({ finished: Promise.resolve(), pause() {}, play() {}, finish });
    }
    const done = stay(run, ms).then(() => {
      karaoke.finish();
      if (speech?.run === run) speech = null;
    });
    speech = { run, done, ms };
  }
  async function playAsk(cmd: BoardCommand, run: Run): Promise<void> {
    if (live) return dock.showChoices(cmd);
    const written = wrote?.[cmd.turn] ?? null;
    dock.showChoices(cmd, { chosen: chosen?.[cmd.turn] ?? null, wrote: written, interactive: false });
    // 學習者寫的內容照長度多停一下；只除以速度倍數，不受 ?cps= 影響
    await stay(run, (CHOICES_MS + Math.min(WROTE_MAX_MS, charCount(written ?? '') * WROTE_CHAR_MS)) / pace().speed);
  }
  async function playDrawing(cmd: BoardCommand, run: Run): Promise<void> {
    const rewritesNotes = isRecapRewrite(cmd);
    const drawn = ink.draw(cmd);
    if (!drawn) return;
    if (onBoard(cmd) && !rewritesNotes) view.follow(drawn.el, { turn: cmd.turn, marks: drawn.marks });
    if (drawn.ready) await drawn.ready; // 手繪版換好再進場
    // 等手繪版的時候可能被跳過，所以現在才看還有哪幾步沒講到
    const later = queue.filter((q) => q.do === 'step' && q.id === cmd.id).map((q) => ({ ...Object(q.step) }));
    const motions = drawn.animate({ later, ms: speech?.ms ?? null });
    for (const m of motions) {
      run.motions.add(m);
      if (paused) m.pause();
      if (run.instant) m.finish();
    }
    await Promise.all(motions.map((m) => m.finished.catch(() => {})));
    // 手動步進：每條畫東西的指令畫完都停下等按鍵，複雜的圖才能一步步看
    if (pace().manual) await stay(run, 1);
  }
  async function play(cmd: BoardCommand, run: Run): Promise<void> {
    playingTurn = cmd.turn;
    // 播到下一回合（含收尾回合）的第一條指令時收起上一回合的選項
    const open = dock.choicesShown();
    if (open && playingTurn !== open.turn) dock.hideChoices();
    if (cmd.do === 'say') startSpeech(cmd);
    else if (cmd.do === 'rest') await stay(run, ((Number(cmd.seconds) || 0) * 1000) / pace().speed);
    else if (cmd.do === 'ask') await playAsk(cmd, run);
    else await playDrawing(cmd, run);
  }

  const drawnAs = (id: unknown) => ink.find((cmd) => cmd.id === id);
  /** 改寫今日重點裡已存在的元素（例如打勾）：鏡頭不動，也不算新的焦點。套用之前判斷。 */
  const isRecapRewrite = (cmd: BoardCommand): boolean => cmd.do === 'note' && cmd.place === 'recap' && drawnAs(cmd.id) !== null;
  /** 不播動畫、不顯示講稿與選項，直接套用。 */
  function applySilently(cmd: BoardCommand): void {
    if (changesBoard(cmd)) ink.apply(cmd);
    lastPlayed = cmd;
    markShown(cmd);
  }

  async function pump(): Promise<void> {
    if (running) return;
    running = true;
    for (;;) {
      if (!queue.length) {
        // 佇列空了還要等最後一段講稿停留完，才算播完；等的時候新指令到了就接著播（指令是一條條串流進來的）
        if (!speech) break;
        await Promise.race([speech.done, new Promise<void>((r) => { arrived = r; })]);
        arrived = null;
        continue;
      }
      await waitUnpaused();
      const cmd = queue.at(0);
      if (!cmd) continue;
      if ((cmd.do === 'say' || cmd.do === 'ask') && speech) {
        await speech.done;
        continue;
      }
      queue.shift();
      writing = newRun();
      await play(cmd, writing);
      writing = null;
      lastPlayed = cmd;
      markShown(cmd);
    }
    running = false;
    if (!signal.aborted) hooks.onIdle(lastPlayed);
  }

  /** 正在做的這條和這段講稿立刻做完。 */
  function finishNow(): void {
    if (writing) finishRun(writing);
    if (speech) finishRun(speech.run);
  }
  /** 暫停或繼續：停住或接著播正在跑的動畫、講稿與停留。 */
  function setPaused(v: boolean): void {
    paused = v;
    hooks.onPaused(v);
    for (const m of [writing, speech?.run].flatMap((run) => [...run?.motions ?? []])) {
      if (paused) m.pause();
      else m.play();
    }
    if (!paused) for (const wake of pauseWaiters) wake();
    pauseWaiters.clear();
  }
  signal.addEventListener('abort', () => {
    queue.length = 0;
    setPaused(false);
    finishNow();
  });

  // ---- 對外的功能 ----
  return {
    setPaused,
    /** 把指令排到最後面，沒在播就開始播。 */
    enqueue(cmds: BoardCommand[]): void {
      if (signal.aborted) return;
      for (const cmd of cmds) {
        const steps = expandWalk(cmd, ink.canWalk);
        endings.add(steps[steps.length - 1]);
        queue.push(...steps);
      }
      arrived?.();
      void pump();
    },
    /** 暫停就繼續，在播就暫停。 */
    togglePause: (): void => setPaused(!paused),
    /** 下一步：先把書寫線上正在做的做完（板書直接寫完、停留跳過）；書寫線閒著時才結束這段講稿。 */
    step(): void {
      if (writing) finishRun(writing);
      else if (speech) finishRun(speech.run);
    },
    /** 全部做完（打斷）：目前這條和這段講稿立刻做完，剩下的全部直接畫好，收起選項。 */
    flush(): void {
      const rest = queue.splice(0);
      finishNow();
      for (const c of rest) applySilently(c);
      dock.hideChoices();
    },
    /** 還原（第一次載入）：全部直接畫好，鏡頭移到最後一條會移動鏡頭的指令所指的那一塊（改寫今日重點不算）。 */
    restore(cmds: BoardCommand[]): void {
      const turn = cmds.at(-1)?.turn ?? null;
      const elOf = (c: BoardCommand | null): HTMLElement | null => (c && drawnAs(c.id ?? c.on)?.el) ?? null;
      let last: BoardCommand | null = null;
      const touched: (HTMLElement | null)[] = [];
      for (const c of cmds) {
        // 要在套用之前判斷：套用之後今日重點的元素一定已經存在
        const follows = onBoard(c) && !isRecapRewrite(c);
        if (follows) last = c;
        applySilently(c);
        // 存檔裡只有整張圖：講過的每一步也要套上去，圖才是講完的樣子
        for (const step of expandWalk(c, ink.canWalk)) if (step !== c && changesBoard(step)) ink.apply(step);
        // 最後一回合寫入、標記過的也記下來：還原後才展開的選項面板要避開它們，跟邊播邊畫時一樣
        if (follows && c.turn === turn) touched.push(elOf(c));
      }
      const placed = cmds.filter((c) => c.turn === turn && (c.do === 'note' || c.do === 'show')).map(elOf);
      const there = (els: (HTMLElement | null)[]): HTMLElement[] => els.filter((el) => el !== null);
      view.restore({ turn, placed: there(placed), touched: there(touched), last: elOf(last) });
      if (turn === null) return;
      playingTurn = turn;
      shown += cmds.length;
      hooks.onProgress(shown);
    },
    /** 快轉到還沒播到的那塊白板：它第一條指令之前的內容立刻畫好，從那裡繼續播。已經播到、或根本沒有那塊時回傳 false。 */
    fastForwardTo(board: string): boolean {
      if (ink.find((cmd) => cmd.board === board)) return false;
      const i = queue.findIndex((c) => c.board === board);
      if (i < 0) return false;
      finishNow();
      for (const c of queue.splice(0, i)) applySilently(c);
      view.resume();
      return true;
    },
    /** 正在播哪一回合。 */
    turn: (): number => playingTurn,
    /** 還有沒播完的。 */
    isBusy: (): boolean => running || queue.length > 0,
  };
}
