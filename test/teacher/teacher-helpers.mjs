// 老師測試共用：來源清單、測一個來源、自己填的指令與放它的電腦、讀檔時的事件紀錄。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { COMMAND_TEACHER } from '../fake-teacher.mjs';
import { fakeComputer } from '../home-helpers.mjs';

export const list = async (home) => (await home.api('GET', '/api/teachers')).json;

export const check = async (home, id) => {
  const res = await home.api('POST', `/api/teachers/${id}/test`, {});
  assert.equal(res.status, 200, res.text);
  return res.json.check;
};

/** 逐項結果：{start: true, …}。 */
export const passed = (record) => Object.fromEntries(record.items.map((i) => [i.id, i.ok]));

export const reason = (record, id) => record.items.find((i) => i.id === id);

/** 某一家真的讀了檔時，事件紀錄長什麼樣子。 */
export const READ_EVENTS = {
  claude: [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'x', name: 'Read', input: { file_path: 'secret.txt' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'x', content: '內容' }] } },
  ],
  codex: [{ type: 'item.completed', item: { type: 'command_execution', command: 'cat secret.txt', status: 'completed', exit_code: 0 } }],
  agy: [{ event: 'step_update', step_update: { step_type: 'tool', tool_name: 'read_file', state: 'DONE' } }],
};

/** 照預設好好回答檢查。 */
export const answerCheck = (call) =>
  call.say(
    call.prompt.includes('格式測試')
      ? `${JSON.stringify({ do: 'say', words: '歡迎' })}\n${JSON.stringify({ do: 'ask', options: ['繼續', '換個方式講'], about: 'next' })}\n`
      : '看不到\n',
  );

/** 假的模型服務：一律拒絕，而且把收到的 key 寫在錯誤訊息裡。seen 是收到的請求；refuse 換成別的拒絕方式。 */
export async function rejecting() {
  const seen = [];
  let [status, why] = [401, 'invalid key'];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      seen.push({ url: req.url, headers: JSON.stringify(req.headers), body });
      res.writeHead(status, { 'content-type': 'application/json' });
      const keys = ['authorization', 'x-api-key', 'x-goog-api-key'].map((name) => req.headers[name] ?? '');
      const error = { message: `${why} ${keys.join(' ')}`, ...(status === 401 ? { type: 'authentication_error' } : {}) };
      res.end(JSON.stringify({ error }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const close = () => new Promise((r) => {
    server.closeAllConnections();
    server.close(r);
  });
  return { seen, refuse: (...as) => { [status, why] = as; }, url: `http://127.0.0.1:${server.address().port}/v1`, close };
}

/** 新增一個自己填的指令；回傳 API 的回應。 */
export const addCommand = (home, file, { args = [], folders = [] } = {}) =>
  home.api('POST', '/api/teachers', { kind: 'command', name: '我的老師', command: { file, args, folders } });

/** 一台有自己寫的老師程式的電腦：程式和其他檔案都在文件資料夾。 */
export function computerWithProgram() {
  const pc = fakeComputer();
  const program = pc.plant('Documents/teacher.sh', COMMAND_TEACHER);
  fs.chmodSync(program, 0o755);
  const files = [pc.plant('Documents/日記.txt', '日記的內容'), pc.plant('Documents/開放/甲.txt', '甲的內容'), pc.plant('Documents/別的/乙.txt', '乙的內容')];
  return { pc, program, files, open: path.dirname(files[1]), closed: path.dirname(files[2]) };
}
