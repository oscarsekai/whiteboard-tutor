// 假的內建 agent：在真的檔案鎖裡被啟動，把收到的內容交給測試程式，再照測試程式說的輸出。
// 鎖裡讀不到測試檔也連不到本機，所以走 server 的對外代理（Node 照 HTTP_PROXY 自己走）；teacher.test 由 WHITEBOARD_TUTOR_TEST_HOSTS 指到測試程式。
// 測試程式回的每一行是一件事：{text}、{print}（原樣輸出）、{event}（原樣輸出成一行事件紀錄）、{stderr}、{exit}、{linger}（跟測試程式斷線、輸出沒人收也不結束）、
// {inside}（在鎖裡執行測試給的函式，結果另外送回去；snoop 來自接在前面的 snoop.mjs）。
// 檔名決定它假裝成哪一家，輸入與事件紀錄的格式跟著那一家。
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const agent = basename(process.argv[1], '.mjs');
const FORMATS = {
  claude: {
    start: { type: 'system', subtype: 'init' },
    text: (text) => ({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } }),
    end: { type: 'result', subtype: 'success', is_error: false, result: '' },
  },
  codex: {
    start: { type: 'thread.started' },
    text: (text) => ({ type: 'item.completed', item: { type: 'agent_message', text } }),
    end: { type: 'turn.completed' },
  },
  agy: {
    start: { event: 'init' },
    text: (text) => ({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: text } }),
    end: { event: 'result', result: { status: 'SUCCESS' } },
  },
};
const format = FORMATS[agent];

let stdin = '';
for await (const d of process.stdin) {
  stdin += d;
  if (stdin.includes('"control_request"')) break; // 問模型清單的不會關掉輸入
}
const asksModels =
  stdin.includes('"control_request"') ||
  (agent === 'codex' && process.argv.includes('debug')) ||
  (agent === 'agy' && process.argv.includes('models'));
// codex 用參數給圖片檔，鎖外讀不到
const pictures = process.argv.flatMap((a) => (a.startsWith('--image=') ? [readFileSync(a.slice(8)).toString('base64')] : []));
const body = JSON.stringify({
  agent,
  args: process.argv.slice(2),
  pictures,
  stdin,
  env: process.env,
  cwd: process.cwd(),
  pid: process.pid,
  asksModels,
});
const out = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
if (!asksModels) out(format.start);
/** 送回在鎖裡執行的結果。 */
const report = (result) => new Promise((resolve, reject) => {
  const sent = JSON.stringify(result);
  http
    .request('http://teacher.test/inside', { method: 'POST', headers: { 'content-length': Buffer.byteLength(sent) } }, (r) =>
      r.resume().on('end', resolve),
    )
    .on('error', reject)
    .end(sent);
});
const req = http.request(
  'http://teacher.test/',
  { method: 'POST', headers: { 'content-length': Buffer.byteLength(body) } },
  async (res) => {
    let buffer = '';
    res.setEncoding('utf8');
    for await (const d of res) {
      buffer += d;
      const lines = buffer.split('\n');
      buffer = lines.pop();
      for (const line of lines) {
        const act = JSON.parse(line);
        if (act.text !== undefined) out(format.text(act.text));
        if (act.event) out(act.event);
        if (act.print !== undefined) process.stdout.write(act.print);
        if (act.stderr) process.stderr.write(act.stderr);
        if (act.inside) {
          const { id, source, arg } = act.inside;
          await report(
            await (0, eval)(`(${source})`)(snoop, arg).then(
              (value) => ({ id, value }),
              (e) => ({ id, error: e.stack ?? String(e) }),
            ),
          );
        }
        if (act.linger) {
          process.on('uncaughtException', () => {});
          process.stdout.on('error', () => {});
          setTimeout(() => process.exit(1), 60_000); // 測試沒停掉它時自己結束，不留在電腦上
        }
        if (act.exit !== undefined) process.exit(act.exit);
        }
      }
    if (!asksModels) out(format.end);
  },
);
req.on('error', (e) => {
  process.stderr.write(`fake agent: ${e.message}\n`);
  process.exit(1);
});
req.end(body);
