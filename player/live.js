// 即時外掛：連 server 收白板指令、送事件。
(() => {
  const STATUS = {
    planning: '老師正在備課…',
    preparing: '老師正在準備…',
    continuing: '老師繼續寫…',
    closing: '老師正在收尾…',
    over: '已下課',
    failed: '送出失敗，請再試一次',
  };
  const clientId = `c-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
  const received = new Set(); // 已收到（含還沒播）的指令：turn:n
  let initialized = false;
  const replayBuffer = [];
  let latestTurn = 0;
  let ended = false;
  let finalArrived = false; // 收尾回合的指令已經收到（還沒播完也算）
  let waiting = false; // 正在等下一回合（顯示準備中／收尾中）
  let turnOpen = false; // 最新回合只到了前段（turn --part），選項還沒來

  // 老師大約多久會回：最近 5 次實際秒數的中位數；還沒有紀錄時先估 20 秒
  const REPLY_KEY = 'whiteboard-tutor:reply-seconds';
  let sentAt = null;
  const replySeconds = () => {
    try {
      const list = JSON.parse(localStorage.getItem(REPLY_KEY));
      return Array.isArray(list) ? list.filter((n) => Number.isFinite(n) && n > 0) : [];
    } catch {
      return [];
    }
  };
  const estimate = () => {
    const list = replySeconds().sort((a, b) => a - b);
    return Math.round(list[Math.floor(list.length / 2)] ?? 20);
  };
  function recordReply() {
    if (sentAt === null) return;
    const sec = Math.max(1, Math.round((Date.now() - sentAt) / 1000));
    sentAt = null;
    if (sec > 180) return; // 老師那邊停住過，不拿來估
    try {
      localStorage.setItem(REPLY_KEY, JSON.stringify([...replySeconds(), sec].slice(-5)));
    } catch {
      // 存不了就用預設估計
    }
  }

  const player = createPlayer({
    mode: 'live',
    // 課程的語言由 server 寫在 <html lang>。終端機自己的訊息只有中文，外圍跟著它
    language: document.documentElement.lang,
    frameLanguage: DEFAULT_LANGUAGE,
    loadBlueprint: async () => {
      const res = await fetch('lesson', { cache: 'no-store' });
      if (!res.ok) throw new Error(`GET /lesson ${res.status}`);
      return (await res.json()).blueprint;
    },
    onChoice: (cmd, i) => send({ name: 'learner_said', type: 'choice', text: String(cmd.options[i]), about: cmd.about, forTurn: cmd.turn, optionIndex: i }),
    onQuick: (text) => send({ name: 'learner_said', type: 'quick', text }),
    onChat: (text, answer) => send({ name: 'learner_said', type: 'chat', text, ...answer }, { inputText: text }),
    onItem: (target, text) => send({ name: 'learner_said', type: 'item', text, target }),
    onAsk: (question, undo) => send({ name: 'learner_said', type: 'interactive', ...question }, undo),
    onTutor: changeTutor,
    onEnd: () => send({ name: 'lesson_ended' }),
    onMaterialFile: (file, text, answer) => sendMaterial(
      `material/file?${new URLSearchParams({ name: file.name, text, ...answer, clientId })}`,
      { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file }, file.name, text),
    onMaterialUrl: (url, text, answer) => sendMaterial('material/url',
      { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url, text, ...answer, clientId }) }, url, text),
    onIdle: (last) => {
      if (turnOpen && !waiting && !ended) player.setStatus(STATUS.continuing, { busy: true });
      if (last && last.closing && ended && !waiting) {
        player.setStatus(STATUS.over);
      }
    },
  });

  /** 換老師：頭像先換，不打斷正在播的、也不收起選項；送不出去就換回來。 */
  async function changeTutor(id) {
    const prev = player.tutor();
    if (ended || id === prev) return;
    player.setTutor(id);
    const status = await post('tutor', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tutor: id, clientId }) });
    if (status === 200) return player.flashStatus(`下一回合換${TUTORS.find((t) => t.id === id).name}講`, 3000);
    player.setTutor(prev);
    if (status === 409) enterEnded();
    else player.flashStatus(STATUS.failed, 3000);
  }
  /** 第一次載入與重連時對一次目前是哪位老師。 */
  async function loadTutor() {
    try {
      const { head } = await (await fetch('lesson', { cache: 'no-store' })).json();
      player.setTutor(head.tutor);
    } catch {
      // 拿不到就維持目前顯示的
    }
  }

  /** 學習者打斷：補完這一回合、收起選項，顯示等待提示。 */
  function interrupt(status, said = '', { timed = false } = {}) {
    player.flush();
    waiting = true;
    sentAt = timed ? Date.now() : null;
    player.setStatus(status, { waiting: true, said, seconds: timed ? estimate() : 0 });
  }

  /** 面板上回顯的那句：點區塊提問時帶上問的是哪一段，互動圖帶上調到的狀態。 */
  const saidOf = ({ type, text, target, state }) => {
    if (type === 'interactive') return `${text}（${state}）`;
    return type === 'item' && target?.excerpt ? `${text}：「${target.excerpt.replace(/\s+/g, ' ')}」` : text;
  };

  function enterEnded() {
    if (ended) return;
    ended = true;
    player.setEnded(true);
    interrupt(STATUS.closing);
  }

  /** 送出請求，回傳狀態碼；連不上時是 0。 */
  async function post(url, init) {
    try {
      return (await fetch(url, init)).status;
    } catch {
      return 0;
    }
  }

  /** 送出失敗：收起等待提示、放回輸入的文字與選項，已經補完的板書維持原樣。 */
  function undoSend({ prevChoices, prevWaiting, inputText, reattach }) {
    waiting = prevWaiting;
    sentAt = null;
    player.setStatus('');
    if (prevChoices) player.showChoices(prevChoices);
    if (inputText) player.restoreInput(inputText);
    reattach?.();
    player.flashStatus(STATUS.failed, 3000);
  }

  /** reattach：互動圖的「問老師」才有，送出失敗時放回「附上」。 */
  async function send(body, { inputText = null, reattach } = {}) {
    if (ended) return;
    player.stopAsking();
    const before = { prevChoices: player.choicesShown(), prevWaiting: waiting, inputText, reattach };
    const isEnd = body.name === 'lesson_ended';
    if (isEnd) enterEnded();
    else interrupt(STATUS.preparing, saidOf(body), { timed: true });
    const status = await post('event', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, clientId }) });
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
  async function sendMaterial(url, init, label, text) {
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
  function onCommand(cmd, { reconnect = false } = {}) {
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
      recordReply();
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

  /** 第一次載入（含重新整理）：依 replay_done 帶來的狀態決定面板顯示什麼：已下課、正在收尾、備課中、等老師回答，或這一回合的選項。 */
  function restore(cmds, st) {
    for (const c of cmds) received.add(`${c.turn}:${c.n}`);
    finalArrived = st.finalDone;
    latestTurn = st.latestTurn;
    player.restore(cmds);
    // 這回合最後一句講解：say，或邊畫邊講的圖的最後一步
    const lastSaid = (turn) => cmds.filter((c) => c.turn === turn).map((c) => (c.do === 'say' ? c.words : c.walk?.at?.(-1)?.words)).filter(Boolean).at(-1) ?? '';
    if (st.ended) {
      ended = true;
      player.setEnded(true);
    }
    if (st.finalDone) {
      player.setTranscript(lastSaid(st.latestTurn));
      player.setStatus(STATUS.over);
    } else if (st.ended) {
      waiting = true;
      player.setStatus(STATUS.closing, { waiting: true });
    } else if (st.latestTurn === 0) {
      waiting = true;
      player.setStatus(STATUS.planning, { waiting: true });
    } else if (st.answered) {
      waiting = true;
      player.setStatus(STATUS.preparing, { waiting: true });
    } else {
      player.setTranscript(lastSaid(st.latestTurn));
      const offer = cmds.find((c) => c.turn === st.latestTurn && c.do === 'ask');
      if (offer) player.showChoices(offer);
      else {
        turnOpen = true;
        player.setStatus(STATUS.continuing, { busy: true });
      }
    }
  }

  const stream = new EventSource('stream');
  stream.addEventListener('replay', (e) => {
    const cmd = JSON.parse(e.data);
    if (initialized) onCommand(cmd, { reconnect: true });
    else replayBuffer.push(cmd);
  });
  stream.addEventListener('replay_done', (e) => {
    const st = JSON.parse(e.data);
    player.setConnLost(false);
    loadTutor();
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
    const a = JSON.parse(e.data);
    player.setAsset(a.key, { status: a.status, src: a.status === 'ready' && a.file ? `assets/${encodeURIComponent(a.file)}` : null });
  });
  stream.addEventListener('student', (e) => {
    const ev = JSON.parse(e.data);
    if (ev.clientId === clientId || ended) return;
    interrupt(STATUS.preparing, saidOf(ev));
  });
  stream.addEventListener('tutor', (e) => {
    const ev = JSON.parse(e.data);
    if (ev.clientId !== clientId) player.setTutor(ev.tutor);
  });
  stream.addEventListener('ended', () => enterEnded());
  stream.addEventListener('open', () => player.setConnLost(false));
  stream.addEventListener('error', () => {
    // 已下課、收尾回合也到了：server 停掉是正常收尾，不再重連
    if (ended && finalArrived) stream.close();
    else if (!ended) player.setConnLost(true);
  });
})();
