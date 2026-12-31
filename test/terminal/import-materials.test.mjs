// 終端機上課時匯入教材：T80、T81。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { choices, say, events, sleep, waitInBackground } from '../helpers.mjs';
import { closeBrowser, liveSession } from '../browser.mjs';
import { request } from '../server-helpers.mjs';

after(closeBrowser);

const w = (id, html) => ({ do: 'note', id, html, board: 'sd', place: 'body', title: '系統設計' });
// 一頁的小 PDF（內容只要是 PDF 的位元組，server 不解析）
const PDF = Buffer.from([
  '%PDF-1.4', '1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj', '2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj',
  'trailer<</Root 1 0 R>>', '%%EOF', '',
].join('\n'));
const materials = (dir) => (fs.existsSync(path.join(dir, 'materials')) ? fs.readdirSync(path.join(dir, 'materials')) : []);
const materialEvents = (dir) => events(dir).filter((e) => e.type === 'material');
const flash = (page) => page.locator('.wb-status').innerText();

async function openMenu(page, item) {
  await page.getByRole('button', { name: '＋' }).click();
  await page.getByRole('button', { name: item }).click();
}
async function upload(page, files) {
  const chooser = page.waitForEvent('filechooser');
  await openMenu(page, '上傳檔案');
  await (await chooser).setFiles(files);
}
async function until(fn, timeout = 3000) {
  const t0 = Date.now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('等不到');
    await sleep(30);
  }
}

test('T80 上傳檔案：存進 materials/、叫醒 wait、頁面顯示「已交給老師」；檔名含 ../ 仍在 materials/；太大或 .exe 顯示原因、沒有事件', async () => {
  const s = await liveSession();
  try {
    s.turn([w('a', '<p>開場</p>'), say('有講義可以丟給我'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    const cursor = events(s.dir).at(-1).seq;
    const { done } = waitInBackground(s.h, [s.dir, '--after', String(cursor)]);

    await s.page.locator('.wb-input input').fill('照這份講義教');
    await upload(s.page, { name: '訂單系統講義.pdf', mimeType: 'application/pdf', buffer: PDF });
    await s.page.waitForFunction(() => document.querySelector('.wb-material-note')?.textContent === '已交給老師：訂單系統講義.pdf');
    const woke = await done;
    assert.equal(woke.status, 0, 'wait 被叫醒');
    const ev = woke.events.find((e) => e.type === 'material');
    assert.equal(ev.name, 'learner_said');
    assert.equal(ev.text, '照這份講義教');
    assert.equal(ev.material.kind, 'file');
    assert.equal(ev.material.name, '訂單系統講義.pdf');
    assert.equal(ev.material.mimeType, 'application/pdf');
    assert.equal(ev.material.size, PDF.length);
    assert.ok(path.isAbsolute(ev.material.path));
    assert.equal(path.dirname(ev.material.path), path.join(s.dir, 'materials'));
    assert.deepEqual(fs.readFileSync(ev.material.path), PDF, '內容跟原檔一樣');
    assert.equal(await s.page.locator('.wb-input input').inputValue(), '', '那句話跟著送出');

    // 檔名含 ../：存檔路徑仍在 materials/ 底下（瀏覽器的檔名不會帶路徑，直接打 server 的上傳入口）
    const r = await request(new URL(`material/file?name=${encodeURIComponent('../../偷跑.pdf')}`, s.s.url), { method: 'POST', raw: PDF });
    assert.equal(r.status, 200, r.text);
    const sneaky = materialEvents(s.dir).at(-1);
    assert.equal(path.dirname(sneaky.material.path), path.join(s.dir, 'materials'));
    assert.ok(fs.existsSync(sneaky.material.path));
    assert.equal(fs.readdirSync(path.join(s.dir)).filter((f) => f.endsWith('.pdf')).length, 0, '沒有跳出 materials/');

    // 太大、.exe：頁面顯示原因，沒有新事件
    const before = events(s.dir).length;
    const files = materials(s.dir).length;
    await upload(s.page, { name: '太大.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(20 * 1024 * 1024 + 1, 1) });
    await s.page.waitForFunction(() => /20 MB/.test(document.querySelector('.wb-status').textContent));
    await upload(s.page, { name: 'setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') });
    await s.page.waitForFunction(() => /只接受/.test(document.querySelector('.wb-status').textContent));
    assert.match(await flash(s.page), /setup\.exe/);
    // server 也擋：繞過頁面直接送
    const exe = await request(new URL('material/file?name=setup.exe', s.s.url), { method: 'POST', raw: Buffer.from('MZ') });
    assert.equal(exe.status, 400);
    const big = await request(
      new URL('material/file?name=big.pdf', s.s.url), { method: 'POST', raw: Buffer.alloc(20 * 1024 * 1024 + 1, 1) },
    );
    assert.equal(big.status, 413);
    assert.match(big.json.error, /20 MB/);
    await sleep(300);
    assert.equal(events(s.dir).length, before, '沒有新事件');
    assert.equal(materials(s.dir).length, files, '沒有新檔案');
  } finally {
    await s.close();
  }
});

test('T81 貼網址：事件 material.kind 是 url、url 原樣；javascript: 與 ftp:// 顯示原因、沒有事件；server 不請求那個網址', async () => {
  const hits = [];
  const target = http.createServer((req, res) => {
    hits.push(req.url);
    res.end('hi');
  });
  await new Promise((r) => target.listen(0, '127.0.0.1', r));
  const local = `http://127.0.0.1:${target.address().port}/notes`;
  const s = await liveSession();
  try {
    s.turn([w('a', '<p>開場</p>'), choices()]);
    await s.page.waitForSelector('.wb-choice');
    const paste = async (url) => {
      await openMenu(s.page, '貼網址');
      await s.page.locator('.wb-url input').fill(url);
      await s.page.getByRole('button', { name: '交給老師' }).click();
    };
    await paste('https://example.com/a');
    await s.page.waitForFunction(() => document.querySelector('.wb-material-note')?.textContent === '已交給老師：https://example.com/a');
    const ev = await until(() => materialEvents(s.dir)[0]);
    assert.deepEqual(ev.material, { kind: 'url', url: 'https://example.com/a' });
    assert.equal(ev.text, '');

    const before = events(s.dir).length;
    for (const bad of ['javascript:alert(1)', 'ftp://x']) {
      await paste(bad);
      await s.page.waitForFunction(() => /http:\/\/ 或 https:\/\//.test(document.querySelector('.wb-status').textContent));
      await s.page.locator('.wb-url input').fill('');
    }
    const direct = await request(new URL('material/url', s.s.url), { method: 'POST', body: { url: 'javascript:alert(1)' } });
    assert.equal(direct.status, 400);
    assert.equal(events(s.dir).length, before, '不合法的網址沒有事件');

    await paste(local);
    await until(() => materialEvents(s.dir).length === 2);
    await sleep(500);
    assert.deepEqual(hits, [], 'server 沒有去抓網址');
  } finally {
    await s.close();
    await new Promise((r) => target.close(r));
  }
});
