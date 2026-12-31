// 假的模型服務，與接上它的老師來源。
import http from 'node:http';
import { choices, say, VALID_BLUEPRINT, write } from './helpers.mjs';
import { lines, plainTurn, stepOf } from './fake-teacher.mjs';

/**
 * 假的相容 OpenAI 模型服務，照步驟好好回答。url 填進「模型 API」來源；requests、models、headers 是每次收到的內容、模型名稱、標頭。
 */
export async function fakeModel() {
  const [requests, models, headers] = [[], [], []];
  const answers = { plan: VALID_BLUEPRINT, turn: lines(plainTurn(1)), final: lines([say('今天學到這些')]) };
  const server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const sent = JSON.parse(body);
      const prompt = JSON.stringify(sent.messages);
      requests.push(prompt);
      models.push(sent.model);
      headers.push(req.headers);
      if (service.refuse) {
        res.writeHead(service.refuse.status, { 'content-type': 'text/plain' });
        res.end(service.refuse.body);
        return;
      }
      const step = stepOf(prompt);
      const text =
        answers[step] ??
        (prompt.includes('格式測試') ? lines([say('歡迎'), write('hello', '<p>1 + 1 = 2</p>', 'test', '測試'), choices()]) : '看不到');
      const chunk = (delta, reason = null) =>
        res.write(
          `data: ${JSON.stringify({
            id: 'x', object: 'chat.completion.chunk', created: 0, model: 'fake', choices: [{ index: 0, delta, finish_reason: reason }],
          })}\n\n`,
        );
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      chunk({ role: 'assistant', content: text });
      chunk({}, 'stop');
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const service = {
    /** 給 {status, body} 就一律這樣拒絕。 */
    refuse: null,
    requests,
    models,
    headers,
    url: `http://127.0.0.1:${server.address().port}/v1`,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(r);
      }),
  };
  return service;
}
/** 加一個相容 OpenAI 的來源；不能看圖也不能上網查。 */
export const addModel = async (home, service, more = {}) =>
  (
    await home.api('POST', '/api/teachers', {
      kind: 'api',
      name: '本機模型',
      model: 'local',
      api: { provider: 'compatible', baseUrl: service.url },
      ...more,
    })
  ).json;
