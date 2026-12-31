// 測試用的假生圖服務：照生圖 API 的回應格式回一張小 png，記下每次請求。
import http from 'node:http';

/** 1×1 的 png。 */
export const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

/**
 * opts.delay：回應前等幾毫秒；opts.hold：等這個 Promise 完成才回應；opts.status：回應的狀態碼（不是 200 時回錯誤）；
 * opts.body：改成原樣回這段文字。回傳 {url, requests, close, set}。
 */
export function fakeImageService(opts = {}) {
  const state = { delay: 0, status: 200, ...opts };
  const requests = [];
  // 閒置的連線不關：測試程式忙的時候，關線會跟剛送到的下一個請求撞上，請求就少一次
  const server = http.createServer({ keepAliveTimeout: 0 }, (req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', async () => {
      requests.push({ url: req.url, headers: req.headers, body: JSON.parse(body || 'null'), at: Date.now() });
      await new Promise((r) => setTimeout(r, state.delay));
      await state.hold;
      if (state.body !== undefined) {
        res.writeHead(state.status, { 'content-type': 'application/json' });
        res.end(state.body);
        return;
      }
      if (state.status !== 200) {
        res.writeHead(state.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: '假服務故意失敗' } }));
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '好的' }, { inlineData: { mimeType: 'image/png', data: PNG_BASE64 } }] } }],
        }),
      );
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({
    url: `http://127.0.0.1:${server.address().port}/v1beta/models/{model}:generateContent`,
    requests,
    set: (o) => Object.assign(state, o),
    close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }),
  })));
}
