// 作答面板：講稿與卡拉 OK、選項、一行與多行輸入、教材、附上互動圖、狀態列與倒數。
// 正在寫什麼、附上哪張圖，只有這裡能改。
import { endsClass, DONT_KNOW, MATERIAL_TYPES, MESSAGE_MAX, WRITE_DEFAULT, asksToWrite, materialFileProblem, materialUrlProblem } from '../lib/shared/rules.mjs';
import { closeOnOutside, h } from './dom.js';

const LETTERS = ['A', 'B', 'C'];

/**
 * 選項開頭若是跟字母圓圈同一個字母加分隔符號（`A.`、`A、`、`(A)`、`（A）`…），顯示時拿掉，圓圈已經標了。
 * 只改顯示，送出的事件仍是完整的選項字串。
 */
function dropLetter(text, letter) {
  if (!letter) return text;
  const m = new RegExp(`^\\s*(?:[(（]${letter}[)）]|${letter}[.．、:：)）])\\s*`, 'i').exec(text);
  return m && m[0].length < text.length ? text.slice(m[0].length) : text;
}

/** 一句話開頭可有可無的字（標點與空白都拿掉之後），和句子在哪裡結束；英文的句點後面要有空白，小數和網址才不會被切開。 */
const SENTENCES = {
  'zh-Hant': { opening: /^(?:請你|換你|現在|請|先)+/u, end: /(?<=[。！？!?])/u },
  en: { opening: /^(?:nowyourturn|yourturn|now|please|first)+/u, end: /(?<=[.!?]\s)/u },
};

/**
 * 講稿裡跟「要寫什麼」重複的整句拿掉，同一件事在面板上只說一次。
 * 只差標點和句首的「請」「先」這類字才算重複：拿錯會少掉老師真的說過的話，例如「先不要寫出你算到哪裡」。
 */
function withoutRepeats(text, ask, language) {
  const { opening, end } = SENTENCES[language];
  const plain = (t) => t.replace(/[\s\p{P}]/gu, '').toLowerCase().replace(opening, '');
  return text.split(end).filter((sentence) => plain(sentence) !== plain(ask)).join('').trim();
}

/**
 * 建立作答面板。language 是課程的語言，words、frame 是白板上與外圍的字，hintLanguage 是提示用哪種語言；el 是開好的空面板，內容放進去；config 是 createPlayer 的設定；isEnded() 是下課了沒。
 * 選項出現時呼叫 onChoices(cmd)。signal 中止時停掉計時與監聽。
 */
export function createDock({ el, config, language, hintLanguage, words, frame, live, signal, isEnded, onChoices }) {
  let choicesFor = null; // 正在等學習者回答的那條 ask
  let asking = null; // 附上的互動圖（內容給的 question）
  const choicesRow = h('div', { class: 'wb-choices' });
  const dontKnow = h('button', { class: 'wb-dontknow', text: DONT_KNOW[language], onclick: () => config.onQuick?.(DONT_KNOW[language]) });
  const transcript = h('div', { class: 'wb-transcript' });
  const statusLine = h('div', { class: 'wb-status' });
  const echo = h('div', { class: 'wb-echo' }); // 等老師時，學習者剛送出的那句
  const input = h('input', { type: 'text', placeholder: words.message, autocomplete: 'off' });
  // 匯入教材：輸入框旁的「＋」，上傳檔案或貼網址；框裡打的那句話跟著一起送出
  const fileInput = h('input', { type: 'file', class: 'wb-file', accept: Object.keys(MATERIAL_TYPES).map((x) => `.${x}`).join(',') });
  const attach = h('div', { class: 'wb-attach' },
    h('div', { class: 'wb-attach-menu' },
      h('button', { type: 'button', text: words.upload, onclick: () => { attach.classList.remove('is-open'); fileInput.click(); } }),
      h('button', { type: 'button', text: words.pasteUrl, onclick: () => { attach.classList.remove('is-open'); urlForm.classList.add('is-open'); urlInput.focus(); } })),
    h('button', { type: 'button', class: 'wb-attach-btn', text: '＋', onclick: () => attach.classList.toggle('is-open') }));
  // 老師請學習者自己寫（ask 的 about 是 write）：大的輸入框放在選項上面，這時收起一行的輸入框，只留一個地方打字
  const writeLabel = h('label', { class: 'wb-write-label', for: 'wb-write' });
  const writeBox = h('textarea', { id: 'wb-write', class: 'wb-write', rows: '2', maxlength: String(MESSAGE_MAX) });
  const writeSend = h('button', { type: 'submit', class: 'wb-write-send', text: words.send });
  const writeBar = h('div', { class: 'wb-write-bar' }, writeSend);
  const writeForm = h('form', { class: 'wb-write-form' }, writeLabel, writeBox, writeBar);
  let fullTranscript = ''; // 整句講稿；請學習者寫的時候只顯示一部分
  let asked = null; // 正在請學習者寫什麼
  let field = input; // 現在在哪一個框打字
  let sentFrom = input; // 上一次送出的字是從哪一個框拿的，沒送成時放回那裡
  /** 有字，或附上了互動圖（問題可以留空）才能送。 */
  const syncSend = () => { writeSend.disabled = !writeBox.value.trim() && !asking; };
  /** 從請學習者寫的框送出的字，要說明回答的是哪一回合。 */
  const answering = (text) => (field === writeBox && text.trim() ? { forTurn: choicesFor.turn } : {});
  const takeText = () => {
    const text = field.value;
    sentFrom = field;
    field.value = '';
    syncSend();
    return text;
  };
  /** ask 是要寫什麼的說明；null 是換回一行的輸入框。 */
  function setWriting(ask) {
    if (!live) return;
    asked = ask;
    writeLabel.textContent = ask ?? '';
    renderTranscript();
    if ((ask !== null) === (field === writeBox)) return;
    const typing = document.activeElement === input;
    el.classList.toggle('is-writing', ask !== null);
    if (ask === null) {
      field = input;
      inputForm.prepend(...attachParts);
      inputForm.before(askChip);
      dontKnow.before(choicesRow);
      return;
    }
    field = writeBox;
    // 選項出現之前就開始打的字一起帶過來，接在上次沒送出的草稿後面
    writeBox.value = [writeBox.value, input.value].filter((t) => t.trim()).join('\n');
    input.value = '';
    // 退路跟「交給老師」排同一排：面板矮一點，老師這一回合寫的才看得到
    writeBar.prepend(...attachParts, choicesRow);
    writeForm.prepend(askChip);
    syncSend();
    if (typing) writeBox.focus();
  }
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const problem = materialFileProblem(file.name, file.size, hintLanguage);
    if (problem) return flashStatus(problem, 4000);
    const answer = answering(field.value);
    config.onMaterialFile?.(file, takeText(), answer);
  });
  const urlInput = h('input', { type: 'text', placeholder: words.urlHint, autocomplete: 'off' });
  const urlForm = h('form', { class: 'wb-url' }, urlInput,
    h('button', { type: 'submit', class: 'wb-url-send', text: words.send }),
    h('button', { type: 'button', class: 'wb-url-cancel', text: words.cancel, onclick: () => urlForm.classList.remove('is-open') }));
  urlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const url = urlInput.value.trim();
    const problem = materialUrlProblem(url, hintLanguage);
    if (problem) return flashStatus(problem, 4000);
    urlInput.value = '';
    urlForm.classList.remove('is-open');
    const answer = answering(field.value);
    config.onMaterialUrl?.(url, takeText(), answer);
  });
  const materialNote = h('div', { class: 'wb-material-note' });
  const attachParts = config.onMaterialFile || config.onMaterialUrl ? [attach] : [];
  const inputForm = h('form', { class: 'wb-input' }, ...attachParts, input);
  const submitText = (e) => {
    e.preventDefault();
    if (asking) return sendAsk();
    if (!field.value.trim()) return;
    const answer = answering(field.value);
    config.onChat?.(takeText(), answer);
  };
  inputForm.addEventListener('submit', submitText);
  writeForm.addEventListener('submit', submitText);
  writeBox.addEventListener('input', syncSend);
  // 算式常常不只一行：Enter 換行，加 ctrl／cmd 才送出
  writeBox.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) submitText(e);
  });
  // 互動圖的「問老師」：附著的那張圖，送出時帶上它當下的數值
  const askState = h('span');
  const askChip = h('div', { class: 'wb-ask-chip' }, askState, h('button', { type: 'button', 'aria-label': words.detach, text: '✕', onclick: () => setAsking(null) }));
  function setAsking(question) {
    asking = question;
    askState.textContent = question ? words.attached(question.current().state) : '';
    askChip.classList.toggle('is-shown', Boolean(question));
    syncSend();
  }
  function sendAsk() {
    const question = asking;
    const answer = answering(field.value);
    const typed = takeText();
    setAsking(null);
    config.onAsk?.({ text: typed.trim() ? typed : words.askState, target: question.target(), ...question.current(), ...answer }, {
      inputText: typed,
      // 那張圖已經不是互動圖、被改寫，或已經下課時不放回
      reattach: () => { if (!isEnded() && question.alive()) setAsking(question); },
    });
  }
  closeOnOutside(attach, signal);
  config.dockSlot?.classList.add('wb-dock-slot');
  el.append(...(config.dockSlot ? [config.dockSlot] : []), transcript, ...(live ? [writeForm] : []), choicesRow);
  if (live) el.append(dontKnow);
  // 收起面板看白板，剩一顆按鈕打開。老師開口、出題、在等老師、有話要說時自己打開，才不會漏看
  const foldBtn = h('button', { type: 'button', class: 'wb-fold', text: frame.fold, onclick: () => { fold(true); openBtn.focus(); } });
  const openBtn = h('button', { type: 'button', class: 'wb-unfold', onclick: () => { fold(false); foldBtn.focus(); } });
  function fold(folded) {
    openBtn.textContent = choicesFor ? frame.backToQuestion : frame.unfold;
    el.classList.toggle('is-folded', folded);
  }
  if (live) el.append(foldBtn, openBtn);
  const eta = h('div', { class: 'wb-eta' });
  el.append(echo, statusLine, eta);
  if (live) el.append(materialNote, urlForm, askChip, inputForm, fileInput);

  /** 請學習者寫的時候講稿已經唸完，只留沒跟「要寫什麼」重複的部分。 */
  function renderTranscript() {
    const text = asked === null ? fullTranscript : withoutRepeats(fullTranscript, asked, language);
    if (transcript.textContent !== text) transcript.textContent = text;
  }

  /** 講稿放不下、要捲才看得完時，鍵盤也要走得到它；放得下就不多一站。 */
  function syncTranscriptFocus() {
    if (transcript.scrollHeight > transcript.clientHeight) transcript.tabIndex = 0;
    else transcript.removeAttribute('tabindex');
  }
  const transcriptObserver = new ResizeObserver(syncTranscriptFocus);
  transcriptObserver.observe(transcript);

  // ---- 狀態列：送出失敗 ＞ 連線中斷 ＞ 一般提示 ----
  let baseStatus = '';
  let waitingUi = false;
  let busyUi = false;
  let etaTimer = null;
  let connLost = false;
  let flash = '';
  let flashTimer = null;
  const renderStatus = () => {
    statusLine.textContent = flash || (connLost ? frame.lost : baseStatus);
    // 等待的樣式只配等待的文字；上一題的問句在等待時一直收著
    el.classList.toggle('is-waiting', waitingUi);
    statusLine.classList.toggle('is-busy', busyUi && !flash && !connLost);
  };
  signal.addEventListener('abort', () => {
    clearInterval(etaTimer);
    clearTimeout(flashTimer);
    transcriptObserver.disconnect();
  });

  // ---- 對外的功能 ----
  /**
   * 換上一題的選項（請學習者寫的時候連同大的輸入框）。chosen、wrote 是複習包裡他選了哪個、寫了什麼；interactive 是能不能作答。
   */
  function showChoices(cmd, { chosen = null, wrote = null, interactive = live } = {}) {
    choicesRow.replaceChildren();
    const task = asksToWrite(cmd) ? cmd.task ?? WRITE_DEFAULT[language] : null;
    if (interactive) setWriting(task);
    else if (task !== null) choicesRow.append(h('div', { class: 'wb-wrote' }, h('b', { text: task }), ...(wrote === null ? [] : [h('p', { text: wrote })])));
    choicesRow.classList.toggle('is-readonly', !interactive);
    (cmd.options ?? []).forEach((opt, i) => {
      const btn = h('button', { type: 'button', class: 'wb-choice' }, h('span', { class: 'wb-choice-letter', text: LETTERS[i] ?? '' }), h('span', { class: 'wb-choice-text', text: dropLetter(String(opt), LETTERS[i]) }));
      if (chosen === i) btn.classList.add('is-chosen');
      if (interactive) btn.addEventListener('click', () => (cmd.about === 'next' && endsClass(String(opt), language) ? config.onEnd?.() : config.onChoice?.(cmd, i)));
      choicesRow.append(btn);
    });
    dontKnow.classList.toggle('is-shown', interactive && cmd.about === 'quiz');
    choicesFor = cmd;
    fold(false);
    onChoices(cmd);
  }
  /** 收起選項，換回一行的輸入框。 */
  function hideChoices() {
    choicesRow.replaceChildren();
    setWriting(null);
    dontKnow.classList.remove('is-shown');
    choicesFor = null;
  }
  /** 換講稿，整句一次顯示（已唸完的樣式）。 */
  function setTranscript(text) {
    fullTranscript = String(text ?? '');
    renderTranscript();
  }
  /** 換講稿並開始卡拉 OK：整句先出現；回傳 mark(p)，唸到 p（0 到 1）為止的字變成深色粗體。 */
  function karaoke(text) {
    const spans = Array.from(String(text ?? ''), (c) => h('span', { class: 'wb-kc', text: c }));
    fullTranscript = String(text ?? '');
    transcript.replaceChildren(...spans);
    fold(false);
    const weights = spans.map((s) => (/\S/.test(s.textContent) ? 1 : 0));
    const total = weights.reduce((x, y) => x + y, 0) || 1;
    let read = 0;
    let acc = 0;
    return (p) => {
      while (read < spans.length && (acc + weights[read]) / total <= p + 1e-9) {
        acc += weights[read];
        spans[read++].classList.add('is-read');
      }
    };
  }
  /** 正在等回答的那條 ask，沒有是 null；不改任何東西。 */
  const choicesShown = () => choicesFor;
  /**
   * 換狀態列的一般提示。waiting：在等老師，面板收起上一題的問句、換成會動的等待提示；said 是學習者剛送出的那句，seconds 是估計還要幾秒（倒數）。
   * busy：只要會動的提示，剛講的那句留著（同一回合的後段還沒到）。
   */
  function setStatus(text, { waiting = false, busy = waiting, said = '', seconds = 0 } = {}) {
    baseStatus = text || '';
    waitingUi = waiting;
    busyUi = busy;
    echo.textContent = waiting ? said : '';
    if (waiting) fold(false);
    clearInterval(etaTimer);
    eta.textContent = '';
    if (waiting && seconds > 0) {
      const until = Date.now() + seconds * 1000;
      const tick = () => {
        const left = Math.ceil((until - Date.now()) / 1000);
        eta.textContent = left > 0 ? words.seconds(left) : words.almost;
        if (left <= 0) clearInterval(etaTimer);
      };
      etaTimer = setInterval(tick, 250);
      tick();
    }
    renderStatus();
  }
  /** 連線斷了或恢復：斷線的提示蓋過一般提示。 */
  function setConnLost(v) { connLost = v; renderStatus(); }
  /** 狀態列提示 ms 毫秒，蓋過其他的，時間到自己換回來。 */
  function flashStatus(text, ms) {
    flash = text;
    fold(false);
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => { flash = ''; renderStatus(); }, ms);
    renderStatus();
  }
  /** 附上一張互動圖（按了「問老師」），游標放進現在打字的那個框。 */
  function attachQuestion(question) {
    fold(false);
    setAsking(question);
    field.focus();
  }
  /** 互動圖的數值變了或不再是互動圖：附著的是它才跟著換或收掉。 */
  const refreshQuestion = (question) => { if (asking === question) setAsking(question.alive() ? question : null); };
  /** 收掉「附上」，已經打的字留著。 */
  const stopAsking = () => setAsking(null);
  /** 把沒送成的字放回原本那個框；等的時候可能又打了新的字，接在後面。 */
  function restoreInput(text) {
    sentFrom.value = [text, sentFrom.value].filter((t) => t.trim()).join(sentFrom === writeBox ? '\n' : ' ');
    syncSend();
  }
  /** 匯入成功：輸入框上方顯示「已交給老師：<檔名或網址>」；傳空字串收起。 */
  const setMaterialNote = (label) => { materialNote.textContent = label ? words.given(label) : ''; };
  /** 收起「＋」的選單。 */
  const closeMenu = () => attach.classList.remove('is-open');

  return { showChoices, hideChoices, choicesShown, setTranscript, karaoke, setStatus, setConnLost, flashStatus, attachQuestion, refreshQuestion, stopAsking, restoreInput, setMaterialNote, closeMenu };
}
