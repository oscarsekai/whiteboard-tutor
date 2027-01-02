// 終端機上課的白板頁：連 server 收白板指令、送事件。
import '@player/styles.ts';
import '../page.css';
import { createPlayer } from '@player/core.ts';
import type { BoardCommand } from '@shared/lesson.ts';
import { DEFAULT_LANGUAGE, lessonLanguage, TUTORS } from '@shared/rules.ts';
import { openReplyTime } from './replyTime.ts';
import { nextTutor, saidOf, STATUS, type Said } from './texts.ts';

const clientId = `c-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
const received = new Set<string>(); // 已收到（含還沒播）的指令：turn:n
let initialized = false;
const replayBuffer: BoardCommand[] = [];
let latestTurn = 0;
let ended = false;
let finalArrived = false; // 收尾回合的指令已經收到（還沒播完也算）
let waiting = false; // 正在等下一回合（顯示準備中／收尾中）
let turnOpen = false; // 最新回合只到了前段（turn --part），選項還沒來
const replyTime = openReplyTime();

const asJson = (body: object): RequestInit =>
  ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, clientId }) });

const player = createPlayer({
  mode: 'live',
  // 課程的語言由 server 寫在 <html lang>。終端機自己的訊息只有中文，外圍跟著它
  language: lessonLanguage({ language: document.documentElement.lang }),
  frameLanguage: DEFAULT_LANGUAGE,
  loadBlueprint: async () => {
    const res = await fetch('lesson', { cache: 'no-store' });
    if (!res.ok) throw new Error(`GET /lesson ${res.status}`);
    return (await res.json()).blueprint;
  },
  onChoice: (cmd, i) => void send({
    name: 'learner_said', type: 'choice', text: String(Array.isArray(cmd.options) ? cmd.options[i] : ''),
    about: cmd.about, forTurn: cmd.turn, optionIndex: i,
  }),
  onQuick: (text) => void send({ name: 'learner_said', type: 'quick', text }),
  onChat: (text, answer) => void send({ name: 'learner_said', type: 'chat', text, ...answer }, { inputText: text }),
  onItem: (target, text) => void send({ name: 'learner_said', type: 'item', text, target }),
  onAsk: (question, undo) => void send({ name: 'learner_said', type: 'interactive', ...question }, undo),
  onTutor: (id) => void changeTutor(id),
  onEnd: () => void send({ name: 'lesson_ended' }),
  onMaterialFile(file, text, { forTurn }) {
    const about = new URLSearchParams({ name: file.name, text, ...(forTurn === undefined ? {} : { forTurn: String(forTurn) }), clientId });
    const init = { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file };
    void sendMaterial(`material/file?${about}`, init, file.name, text);
  },
  onMaterialUrl: (url, text, answer) => void sendMaterial('material/url', asJson({ url, text, ...answer }), url, text),
  onIdle(last) {
    if (turnOpen && !waiting && !ended) player.setStatus(STATUS.continuing, { busy: true });
    if (last?.closing && ended && !waiting) player.setStatus(STATUS.over);
  },
});

/** server 記的是哪一位；畫面上的可能是剛點、還沒存好的。 */
let savedTutor = player.tutor();
/** 收到過幾次新的；比這更早問的，回來晚了就不算。 */
let heard = 0;
const hear = (id: string): void => {
  savedTutor = id;
  heard += 1;
};
/** 正在換成哪一位；只有最後點的算。 */
let picking: object | null = null;
/** 問 server 現在是哪一位，記進 savedTutor；回傳有沒有問到。 */
async function refreshTutor(): Promise<boolean> {
  const before = heard;
  try {
    const { head } = await (await fetch('lesson', { cache: 'no-store' })).json();
    if (heard === before) hear(head.tutor);
    return true;
  } catch {
    return false;
  }
}
/** 換老師：頭像先換，不打斷正在播的、也不收起選項。沒收到「存好了」時再問一次 server，畫面照它記的那位。 */
async function changeTutor(id: string): Promise<void> {
  if (ended || id === player.tutor()) return;
  const mine = {};
  const before = heard;
  picking = mine;
  player.setTutor(id);
  const status = await post('tutor', asJson({ tutor: id }));
  if (status === 200) {
    if (heard === before) hear(id); // 推送先到的話，推送的才是最新的
  } else {
    if (status === 409) enterEnded();
    await refreshTutor();
  }
  if (picking !== mine) return; // 又點了別位，由那一次決定
  picking = null;
  player.setTutor(savedTutor);
  if (status !== 409) player.flashStatus(savedTutor === id ? nextTutor(TUTORS.find((t) => t.id === id)?.name ?? '') : STATUS.failed, 3000);
}
/** 第一次載入與重連時對一次目前是哪位老師；正在換的時候由那一次決定。 */
async function loadTutor(): Promise<void> {
  const found = await refreshTutor();
  if (picking) return;
  player.setTutor(savedTutor);
  if (!found) player.flashStatus(STATUS.tutorUnread, 3000);
}

/** 學習者打斷：補完這一回合、收起選項，顯示等待提示。 */
function interrupt(status: string, said = '', { timed = false } = {}): void {
  player.flush();
  waiting = true;
  replyTime.sent(timed);
  player.setStatus(status, { waiting: true, said, seconds: timed ? replyTime.estimate() : 0 });
}

function enterEnded(): void {
  if (ended) return;
  ended = true;
  player.setEnded(true);
  interrupt(STATUS.closing);
}

/** 送出請求，回傳狀態碼；連不上時是 0。 */
async function post(url: string, init: RequestInit): Promise<number> {
  try {
    return (await fetch(url, init)).status;
  } catch {
    return 0;
  }
}

/** 沒送成時要放回去的。reattach：互動圖的「問老師」才有，放回「附上」。 */
interface Undo { inputText?: string; reattach?(): void }
interface Before extends Undo { prevChoices: BoardCommand | null; prevWaiting: boolean }
/** 送出失敗：收起等待提示、放回輸入的文字與選項，已經補完的板書維持原樣。 */
function undoSend({ prevChoices, prevWaiting, inputText, reattach }: Before): void {
  waiting = prevWaiting;
  replyTime.cancel();
  player.setStatus('');
  if (prevChoices) player.showChoices(prevChoices);
  if (inputText) player.restoreInput(inputText);
  reattach?.();
  player.flashStatus(STATUS.failed, 3000);
}

async function send(body: Said & { name: string; [field: string]: unknown }, { inputText, reattach }: Undo = {}): Promise<void> {
  if (ended) return;
  player.stopAsking();
  const before = { prevChoices: player.choicesShown(), prevWaiting: waiting, inputText, reattach };
  const isEnd = body.name === 'lesson_ended';
  if (isEnd) enterEnded();
  else interrupt(STATUS.preparing, saidOf(body), { timed: true });
  const status = await post('event', asJson(body));
  if (status === 200) return;
  if (status === 409) {
    enterEnded();
    if (body.type === 'interactive' && inputText) player.restoreInput(inputText);
    return;
  }
  if (isEnd) {
    ended = false;
    player.setEnded(false);
  }
  undoSend(before);
}

/**
 * 匯入教材：跟其他學習者訊息一樣先顯示準備中。格式、大小、網址在頁面上已經照共用規則擋過，
 * server 仍拒收時照送出失敗處理（不顯示 server 回的原文）。
 */
async function sendMaterial(url: string, init: RequestInit, label: string, text: string): Promise<void> {
  if (ended) return;
  player.stopAsking();
  const before = { prevChoices: player.choicesShown(), prevWaiting: waiting, inputText: text };
  interrupt(STATUS.preparing, [label, text].filter(Boolean).join(' '));
  const status = await post(url, init);
  if (status === 200) return player.setMaterialNote(label);
  if (status === 409) return enterEnded();
  undoSend(before);
}

/** reconnect：斷線重連時重播到的新指令照順序排進佇列，不補完前一回合。 */
function onCommand(cmd: BoardCommand, { reconnect = false } = {}): void {
  const key = `${cmd.turn}:${cmd.n}`;
  if (received.has(key)) return;
  received.add(key);
  if (cmd.closing) finalArrived = true;
  if (cmd.turn === latestTurn) {
    // 前段播出後學習者已經送了訊息：後段照樣補上白板，但選項過期了，不再跳出來
    if (cmd.do === 'ask') {
      turnOpen = false;
      if (waiting) return;
    }
    if (!waiting) player.setStatus('');
  } else if (cmd.turn > latestTurn) {
    turnOpen = cmd.do !== 'ask' && !cmd.closing;
    replyTime.answered();
    // 新回合到達：前一回合還沒播完的部分直接補完，等待提示消失
    if (!reconnect && player.isBusy()) player.flush();
    latestTurn = cmd.turn;
    // 老師回應了：「已交給老師」那行收起
    player.setMaterialNote('');
    if (waiting) {
      waiting = false;
      player.setStatus('');
    }
  }
  player.enqueue([cmd]);
}

/** 重播完時 server 說的課程狀態。 */
interface Replayed { finalDone: boolean; latestTurn: number; ended: boolean; answered: boolean }

/** 這一回合最後一句講解：say，或邊畫邊講的圖的最後一步。 */
function lastSaid(cmds: BoardCommand[], turn: number): string {
  const words = cmds.filter((c) => c.turn === turn).map((c) => {
    const step: { words?: unknown } | undefined = c.do === 'say' ? c : Array.isArray(c.walk) ? c.walk.at(-1) : undefined;
    return step?.words;
  });
  return String(words.filter(Boolean).at(-1) ?? '');
}

/** 第一次載入（含重新整理）：依 replay_done 帶來的狀態決定面板顯示什麼：已下課、正在收尾、備課中、等老師回答，或這一回合的選項。 */
function restore(cmds: BoardCommand[], st: Replayed): void {
  for (const c of cmds) received.add(`${c.turn}:${c.n}`);
  finalArrived = st.finalDone;
  latestTurn = st.latestTurn;
  player.restore(cmds);
  if (st.ended) {
    ended = true;
    player.setEnded(true);
  }
  const wait = (status: string): void => {
    waiting = true;
    player.setStatus(status, { waiting: true });
  };
  if (st.finalDone) {
    player.setTranscript(lastSaid(cmds, st.latestTurn));
    player.setStatus(STATUS.over);
  } else if (st.ended) wait(STATUS.closing);
  else if (st.latestTurn === 0) wait(STATUS.planning);
  else if (st.answered) wait(STATUS.preparing);
  else {
    player.setTranscript(lastSaid(cmds, st.latestTurn));
    const offer = cmds.find((c) => c.turn === st.latestTurn && c.do === 'ask');
    if (offer) return player.showChoices(offer);
    turnOpen = true;
    player.setStatus(STATUS.continuing, { busy: true });
  }
}

const stream = new EventSource('stream');
stream.addEventListener('replay', (e) => {
  const cmd: BoardCommand = JSON.parse(e.data);
  if (initialized) onCommand(cmd, { reconnect: true });
  else replayBuffer.push(cmd);
});
stream.addEventListener('replay_done', (e) => {
  const st: Replayed = JSON.parse(e.data);
  player.setConnLost(false);
  void loadTutor();
  if (!initialized) {
    initialized = true;
    restore(replayBuffer.splice(0), st);
  } else if (st.ended && !ended) {
    // 斷線期間下課了：照收到 ended 處理，不重設面板與鏡頭
    enterEnded();
  }
});
stream.addEventListener('command', (e) => onCommand(JSON.parse(e.data)));
// 插圖狀態：連線時先送一次全部，之後狀態改變再推；圖由 server 的 /assets/ 提供
stream.addEventListener('asset', (e) => {
  const a: { key: string; status: string; file?: string } = JSON.parse(e.data);
  player.setAsset(a.key, { status: a.status, src: a.status === 'ready' && a.file ? `assets/${encodeURIComponent(a.file)}` : null });
});
stream.addEventListener('student', (e) => {
  const ev: Said & { clientId?: string } = JSON.parse(e.data);
  if (ev.clientId === clientId || ended) return;
  interrupt(STATUS.preparing, saidOf(ev));
});
stream.addEventListener('tutor', (e) => {
  const ev: { clientId?: string; tutor: string } = JSON.parse(e.data);
  hear(ev.tutor);
  if (!picking) player.setTutor(ev.tutor);
});
stream.addEventListener('ended', () => enterEnded());
stream.addEventListener('open', () => player.setConnLost(false));
stream.addEventListener('error', () => {
  // 已下課、收尾回合也到了：server 停掉是正常收尾，不再重連
  if (ended && finalArrived) stream.close();
  else if (!ended) player.setConnLost(true);
});
