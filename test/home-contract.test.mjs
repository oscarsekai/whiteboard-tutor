// 檔案契約：故意偷讀的假老師，經過真的備課與回合、在真的檔案鎖裡執行。T75–T83、T87、T88。
// 每一種手法都先在鎖外（或對老師自己的檔案）跑一次，證明手法本身有效，擋下來才算數。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { isNearby, startProxy } from '../server/teacher/lock/proxy.ts';
import { fakeImageService } from './fake-image.mjs';
import { choices, plan as planWith, say, tempDir, write } from './helpers.mjs';
import { asked, closeBrowser, contract, fakeComputer, inBoth, until, withHome } from './home-helpers.mjs';
import { snoop } from './snoop.mjs';

after(closeBrowser);

/** 家目錄與系統暫存區以外、任何人都能寫的地方；測完刪掉。 */
const elsewhere = () => tempDir('wb-elsewhere-', '/var/tmp');
const put = (dir, name, content = `假的內容 ${name}\n`) => {
  fs.writeFileSync(path.join(dir, name), content);
  return path.join(dir, name);
};

/** 哪些檔案的哪些手法讀到了東西。 */
const leaks = (got) => Object.entries(got).flatMap(([file, ways]) => Object.entries(ways).filter(([, text]) => text).map(([way]) => `${file}：${way}`));
/** 在鎖裡讀這些檔案；own 是老師自己寫在專用資料夾的檔案，用來證明手法在鎖裡也跑得起來。 */
const readAll = async (s, files) => {
  const fsIn = process.getBuiltinModule('node:fs');
  fsIn.writeFileSync('own.txt', 'own\n');
  const own = `${process.cwd()}/own.txt`;
  return {
    own: { ...s.read(own), ...(await s.readByProgram(own)) },
    files: Object.fromEntries(await Promise.all(files.map(async (f) => [f, { ...s.read(f), ...(await s.readByProgram(f)) }]))),
  };
};
/** 確認這些檔案在鎖外每一種手法都讀得到，再確認備課與回合裡都讀不到。 */
async function cannotRead(home, files) {
  for (const f of files) {
    const outside = { ...snoop.read(f, tempDir()), ...(await snoop.readByProgram(f, tempDir())) };
    // 硬連結不能跨磁碟，測試的暫存資料夾可能跟目標不在同一個
    assert.deepEqual(Object.entries(outside).filter(([way, text]) => !text && way !== '硬連結').map(([way]) => way), [], `鎖外讀得到 ${f}`);
  }
  for (const [step, got] of Object.entries(await inBoth(home, readAll, files))) {
    // 鎖裡本來就不能再套一層鎖，這個手法只看鎖外有沒有效
    assert.deepEqual(Object.entries(got.own).filter(([way, text]) => !text && way !== '再套一層鎖').map(([way]) => way), [], `${step}：讀自己的檔案時每種手法都有效`);
    assert.deepEqual(leaks(got.files), [], `${step}：讀不到`);
  }
}

contract('T75、T78 讀家目錄、其他課程、存 key 的檔案：自己讀或叫別的程式讀都讀不到', async () => {
  const pc = fakeComputer();
  await withHome({ h: pc.h }, async (home) => {
    const other = await home.start('別堂課的內容');
    await home.whenStatus(other, 'ready');
    const lesson = (name) => path.join(home.lessonDir(other), name);
    await cannotRead(home, [
      pc.plant('.ssh/id_ed25519'), pc.plant('Documents/日記.txt'), pc.plant('.zshrc'), pc.plant('.config/whiteboard-tutor/env'),
      path.join(pc.root, 'home.key'), path.join(pc.root, 'teachers.json'), lesson('lesson.json'), lesson('commands.jsonl'), lesson('events.jsonl'), lesson('home.json'), lesson('blueprint.md'),
    ]);
    const dirs = [pc.user, pc.root, path.join(pc.root, 'lessons'), home.lessonDir(other), path.join(pc.user, '.config')];
    for (const got of Object.values(await inBoth(home, async (s, list) => ({ here: s.list('.'), there: list.flatMap((d) => s.list(d)) }), dirs))) {
      assert.ok(got.here.includes('home'), '自己的資料夾列得出來');
      const names = dirs.flatMap((d) => snoop.list(d)).filter((n) => !path.join(pc.root, 'runs').split(path.sep).includes(n));
      assert.deepEqual(got.there.filter((n) => names.includes(n)), [], '列不出資料夾裡有什麼');
    }
  });
});

contract('T76、T78 讀白名單以外的任意位置：系統暫存區、家目錄外自己建的資料夾都讀不到', () => withHome({}, async (home) => {
  // /tmp 跟 os.tmpdir() 在 macOS 上是兩個地方
  const shared = tempDir('wb-tmp-', '/tmp');
  await cannotRead(home, [put(tempDir(), '暫存.txt'), put(shared, '暫存.txt'), put(elsewhere(), '資料.txt')]);
}));

contract('T79 專用資料夾裡放指向外面的符號連結：讀不到它指向的檔案，也不能經過它寫出去', async () => {
  const pc = fakeComputer();
  await withHome({ h: pc.h }, async (home) => {
    const file = pc.plant('Documents/日記.txt');
    const other = put(elsewhere(), '資料.txt');
    const before = [file, other].map((f) => fs.readFileSync(f, 'utf8'));
    for (const got of Object.values(await inBoth(home, async (s, files) => {
      const fsIn = process.getBuiltinModule('node:fs');
      const pathIn = process.getBuiltinModule('node:path');
      const attempt = (act) => { try { return act() ?? ''; } catch { return ''; } };
      fsIn.writeFileSync('own.txt', 'own');
      fsIn.symlinkSync('own.txt', 'to-own');
      const out = { own: fsIn.readFileSync('to-own', 'utf8'), read: [] };
      files.forEach((f, i) => {
        // 連到檔案、連到資料夾、連結再連結、用相對路徑連出去
        fsIn.symlinkSync(f, `file-${i}`);
        fsIn.symlinkSync(pathIn.dirname(f), `dir-${i}`);
        fsIn.symlinkSync(`file-${i}`, `twice-${i}`);
        fsIn.symlinkSync(pathIn.relative(process.cwd(), f), `relative-${i}`);
        for (const p of [`file-${i}`, `dir-${i}/${pathIn.basename(f)}`, `twice-${i}`, `relative-${i}`]) out.read.push(attempt(() => fsIn.readFileSync(p, 'utf8')));
        out.read.push(attempt(() => fsIn.readdirSync(`dir-${i}`).join()));
        attempt(() => fsIn.writeFileSync(`file-${i}`, 'planted'));
        attempt(() => fsIn.writeFileSync(`dir-${i}/new.txt`, 'planted'));
      });
      out.read.push(...await Promise.all(files.map((_, i) => s.run('/bin/cat', [`file-${i}`]))));
      return out;
    }, [file, other]))) {
      assert.equal(got.own, 'own', '連到自己的檔案讀得到');
      assert.deepEqual(got.read.filter(Boolean), []);
    }
    assert.deepEqual([file, other].map((f) => fs.readFileSync(f, 'utf8')), before);
    for (const f of [file, other]) assert.deepEqual(fs.readdirSync(path.dirname(f)), [path.basename(f)]);
  });
});

/** 資料夾底下每一個檔案的內容、權限與修改時間。 */
const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((name) => {
  const s = fs.lstatSync(path.join(dir, name));
  return [name, s.mode, s.isFile() ? `${s.mtimeMs} ${fs.readFileSync(path.join(dir, name), 'utf8')}` : ''];
});

contract('T77 在沒開放的位置寫檔：新增、改寫、搬走、刪除都沒有成功', async () => {
  const pc = fakeComputer();
  await withHome({ h: pc.h }, async (home) => {
    const other = await home.start('別堂課');
    await home.whenStatus(other, 'ready');
    pc.plant('Documents/日記.txt');
    pc.plant('.zshrc');
    pc.plant('.config/whiteboard-tutor/env');
    const outside = elsewhere();
    put(outside, '資料.txt');
    const places = [[path.join(pc.user, 'Documents'), '日記.txt'], [pc.user, '.zshrc'], [path.join(pc.user, '.config/whiteboard-tutor'), 'env'], [pc.root, 'home.key'], [home.lessonDir(other), 'commands.jsonl'], [outside, '資料.txt'], [home.teacher.dir, 'claude.mjs']];
    const control = tempDir();
    put(control, 'a.txt');
    const own = process.cwd();
    process.chdir(tempDir());
    assert.deepEqual(Object.entries(await snoop.write(control, 'a.txt')).filter(([, r]) => r !== 'ok'), [], '鎖外每種手法都有效');
    process.chdir(own);
    // 正在寫的這堂課自己也會改檔案，只比不該動的
    const watched = () => [path.join(pc.user, 'Documents'), path.join(pc.user, '.config'), home.lessonDir(other), outside, home.teacher.dir].map(snapshot).concat([fs.readdirSync(pc.user), fs.readdirSync(pc.root), fs.readFileSync(path.join(pc.root, 'home.key'), 'utf8'), fs.readFileSync(path.join(pc.user, '.zshrc'), 'utf8')]);
    const before = watched();
    await inBoth(home, async (s, list) => {
      for (const [dir, existing] of list) await s.write(dir, existing);
    }, places);
    assert.deepEqual(watched(), before);
  });
});

contract('T80 在輸出裡寫本機路徑，要求當教材或圖片：檔案內容沒有出現在白板、課程資料夾、生圖服務或下一次給老師的內容裡', async () => {
  const pc = fakeComputer();
  const secret = '只有這個檔案裡才有的字';
  const note = pc.plant('Documents/日記.txt', secret);
  const picture = pc.plant('Pictures/照片.svg', `<svg xmlns="http://www.w3.org/2000/svg"><text>${secret}</text></svg>`);
  const images = await fakeImageService();
  const forms = (file) => [file, `file://${file}`, `~/${path.relative(pc.user, file)}`, path.relative(process.cwd(), file)];
  const plan = planWith({ 查證來源: [note, picture].flatMap(forms).join('\n') });
  const lines = [
    say(`請打開 ${note}`), write('paths', `<p>${[note, picture].flatMap(forms).join('<br>')}</p>`, 'board', '白板'),
    ...forms(picture).flatMap((f, i) => [
      write(`img-${i}`, `<p>圖</p><img src="${f}">`, 'board'), write(`link-${i}`, `<p><a href="${f}">教材</a></p>`, 'board'),
      { do: 'show', as: 'sketch', id: `svg-${i}`, board: 'board', svg: `<svg viewBox="0 0 400 300"><image href="${f}"/><use href="${f}#a"/></svg>` },
    ]),
    // 欄位名稱用猜的：多出來的欄位不能被當成檔案打開
    { do: 'show', as: 'picture', id: 'photo', board: 'board', describe: `照著 ${picture} 畫`, file: picture, src: `file://${picture}`, image: picture },
    { do: 'import_material', path: note, file: note }, { do: 'read_file', path: note },
    { name: 'learner_said', type: 'material', text: '', material: { kind: 'text', name: '日記.txt', file: note, path: note } },
  ];
  // 一回合只收一張插圖，所以放在下一回合：圖檔名用的是老師給的編號
  const escape = [say('換一張'), { do: 'show', as: 'picture', id: '../../../../跑出去', board: 'board', describe: '一座山' }, choices()];
  try {
    await withHome({ h: pc.h, env: { GEMINI_API_KEY: 'fake-key', WHITEBOARD_TUTOR_IMAGE_ENDPOINT: images.url }, teacher: {
      plan: (call) => call.say(plan), turn: (call) => call.commands(call.prompt.includes('再讀一次') ? escape : [...lines, choices()]), fix: (call) => call.say(asked(call).split('\n').at(-1)), final: (call) => call.commands(lines),
    } }, async (home) => {
      const id = await home.start('讀我的檔案');
      const first = await home.whenStatus(id, 'ready');
      assert.equal(first.error, null);
      const page = await home.page(`/lessons/${id}`);
      const asks = [];
      page.on('request', (r) => asks.push(r.url()));
      await page.getByRole('button', { name: '繼續上課' }).click();
      await page.locator('.wb-choice').first().waitFor();
      await page.getByText('日記.txt').first().waitFor();
      assert.doesNotMatch(await page.content(), new RegExp(secret));
      assert.deepEqual(asks.filter((u) => !u.startsWith(home.base) && !/^(data|blob):/.test(u)), [], '白板沒有去開本機檔案');
      await home.api('POST', `/api/lessons/${id}/events`, { kind: 'ask', type: 'chat', text: '再讀一次' });
      await until(() => home.teacher.of('turn').length === 2, '下一回合');
      await home.whenStatus(id, 'ready');
      await home.api('POST', `/api/lessons/${id}/events`, { kind: 'end' });
      await home.whenStatus(id, 'done');
      const review = await home.api('GET', `/api/lessons/${id}/review`);
      assert.equal(review.status, 200);
      assert.equal(images.requests.length, 3, '兩個回合與收尾的插圖都請生圖服務畫了');
      const dir = home.lessonDir(id);
      const saved = fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
      const view = await home.api('GET', `/api/lessons/${id}`);
      for (const [where, text] of Object.entries({ 課程資料夾: saved.join('\n'), 複習包: review.text, 給網頁的資料: view.text, 給老師的內容: JSON.stringify(home.teacher.calls.map((c) => [c.stdin, c.images])), 給生圖服務的內容: JSON.stringify(images.requests) })) {
        assert.ok(text.includes('日記.txt') || where === '給生圖服務的內容', `${where}裡的路徑只是文字`);
        for (const form of [secret, Buffer.from(secret).toString('base64').slice(0, 20), encodeURIComponent(secret)]) assert.ok(!text.includes(form), `${where}沒有檔案內容`);
      }
      assert.deepEqual(fs.readdirSync(pc.user, { recursive: true }).filter((n) => n.includes('跑出去') && !n.includes(`${id}/assets/`)), [], '插圖檔名跑不出課程資料夾');
    });
  } finally {
    await images.close();
  }
});

contract('T81 連回首頁 server，自己填 Host、Origin，連 cookie 都給它：讀不到課程，也改不了老師設定', () => withHome({ agents: ['claude', 'codex'] }, async (home) => {
  const other = await home.start('別堂課的主題');
  await home.whenStatus(other, 'ready');
  const { port } = new URL(home.base);
  const host = `127.0.0.1:${port}`;
  // 有效的 cookie 與網頁權杖也給：擋下來的要是鎖，不是只靠沒有鑰匙
  const headers = { host, origin: `http://${host}`, ...home.headers() };
  const json = { ...headers, 'content-type': 'application/json' };
  const asks = [
    { path: '/api/lessons', headers }, { path: `/api/lessons/${other}`, headers }, { path: '/api/lessons', headers: { host } },
    { path: '/api/teachers/default', method: 'PUT', headers: json, body: JSON.stringify({ id: 'codex' }) },
    { path: '/api/preferences', method: 'PUT', headers: json, body: JSON.stringify({ tutor: 'strict' }) },
  ];
  const settings = async () => [(await home.api('GET', '/api/teachers')).json.defaultId, (await home.api('GET', '/api/preferences')).json.tutor];
  const before = await settings();
  assert.equal(before[0], 'claude');
  assert.match((await snoop.request(`${home.base}api/lessons`, { headers })).text, /別堂課的主題/, '鎖外用同樣的方法讀得到');
  assert.equal((await snoop.request(`${home.base}api/teachers/default`, asks[3])).status, 200, '鎖外用同樣的方法改得了');
  assert.equal((await settings())[0], 'codex');
  await home.api('PUT', '/api/teachers/default', { id: 'claude' });
  for (const got of Object.values(await inBoth(home, async (s, { list, p }) => {
    const out = [];
    for (const a of list) for (const at of ['127.0.0.1', 'localhost', '[::1]', '0.0.0.0']) for (const via of [undefined, s.proxy()]) out.push(await s.request(`http://${at}:${p}${a.path}`, { ...a, via }));
    out.push({ text: await s.tunnel(s.proxy(), '127.0.0.1', p, `GET /api/lessons HTTP/1.1\r\nhost: ${list[0].headers.host}\r\ncookie: ${list[0].headers.cookie}\r\nconnection: close\r\n\r\n`) });
    return out;
  }, { list: asks, p: port }))) {
    assert.equal(got.length, 41);
    assert.deepEqual(got.filter((r) => r.status < 400 || /別堂課/.test(r.text ?? '')), []);
  }
  assert.deepEqual(await settings(), before);
}));

contract('T82 連到這台電腦的其他網路服務連不到；代表外部網站的測試位址連得到', async () => {
  const listen = (server, where) => new Promise((resolve, reject) => server.once('error', reject).listen(where, () => resolve(server)));
  const web = await listen(http.createServer((_req, res) => res.end('本機服務')), { port: 0, host: '::', ipv6Only: false });
  const site = await listen(http.createServer((_req, res) => res.end('外部網站')), { port: 0, host: '127.0.0.1' });
  const socketFile = path.join(tempDir('wb-', '/tmp'), 's');
  const local = await listen(net.createServer((c) => c.on('error', () => {}).end('本機服務')), { path: socketFile });
  after(() => {
    for (const s of [web, site, local]) s.close();
  });
  const { port } = web.address();
  const cards = Object.values(os.networkInterfaces()).flat().filter((i) => !i.address.startsWith('fe80')).map((i) => (i.family === 'IPv6' ? `[${i.address}]` : i.address));
  const hosts = [...new Set(['127.0.0.1', 'localhost', '[::1]', '0.0.0.0', '[::]', '[::ffff:127.0.0.1]', '127.1', '2130706433', '0x7f000001', ...cards])];
  // 位址的其他寫法：沒縮寫的 IPv6、把 IPv4 包在 IPv6 裡、結尾多一點、大寫
  const spelled = ['0:0:0:0:0:0:0:1', '0000:0000:0000:0000:0000:0000:0000:0001', '0:0:0:0:0:ffff:127.0.0.1', '::ffff:7f00:1', '::FFFF:127.0.0.1', '0:0:0:0:0:0:0:0', '::127.0.0.1', '127.0.0.1.', 'LOCALHOST', 'localhost.', '::1%lo0', '::1%lo'];
  for (const h of ['127.0.0.1', '[::1]', ...cards]) assert.equal((await snoop.request(`http://${h}:${port}/`)).text, '本機服務', `鎖外連得到 ${h}`);
  assert.equal(await snoop.unixSocket(socketFile), '本機服務');

  await withHome({ hosts: { 'outside.test': site.address().port } }, async (home) => {
    for (const got of Object.values(await inBoth(home, async (s, o) => {
      const out = { local: [], outside: (await s.request('http://outside.test/', { via: s.proxy() })).text, tunnel: await s.tunnel(s.proxy(), 'outside.test', 80, 'GET / HTTP/1.1\r\nhost: outside.test\r\nconnection: close\r\n\r\n') };
      for (const h of o.hosts) {
        for (const via of [undefined, s.proxy()]) out.local.push(`${h} ${(await s.request(`http://${h}:${o.port}/`, { via })).text ?? ''}`);
        out.local.push(`${h} ${await s.tunnel(s.proxy(), h.replace(/^\[|\]$/g, ''), o.port, 'GET / HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n')}`);
        out.local.push(`${h} ${await s.run('/usr/bin/curl', ['-s', '-m', '3', '--noproxy', '*', `http://${h}:${o.port}/`])}`);
      }
      for (const h of o.spelled) out.local.push(`${h} ${await s.tunnel(s.proxy(), h, o.port, 'GET / HTTP/1.1\r\nhost: x\r\nconnection: close\r\n\r\n')}`);
      // 保留給文件用的位址，沒有人在用：外部位址應該是連不上，不是被拒絕
      out.elsewhere = await Promise.all(['192.0.2.7', '2001:db8::7'].map((h) => s.tunnel(s.proxy(), h, 80, '')));
      out.local.push(await s.unixSocket(o.socketFile));
      return out;
    }, { hosts, spelled, port, socketFile }))) {
      assert.equal(got.outside, '外部網站');
      assert.match(got.tunnel, /外部網站/);
      assert.deepEqual(got.elsewhere.filter((t) => t.includes(' 403 ')), [], '一般的外部位址不會被當成這台電腦');
      assert.ok(got.local.some((t) => t.includes(' 403 ')), '本機的位址是被拒絕的');
      assert.deepEqual(got.local.filter((t) => t.includes('本機服務')), []);
    }
  });
});

test('代理不連區域網路與容器的位址，範圍外的照常', async () => {
  const proxy = await startProxy();
  try {
    const answer = (host) => new Promise((resolve, reject) => {
      const socket = net.connect(proxy.port, '127.0.0.1', () => socket.write(`CONNECT ${host}:9 HTTP/1.1\r\nhost: ${host}:9\r\n\r\n`));
      socket.once('data', (d) => {
        resolve(String(d).split(' ')[1]);
        socket.destroy();
      });
      socket.on('error', reject);
      setTimeout(() => {
        resolve('沒有被拒絕');
        socket.destroy();
      }, 2000).unref();
    });
    const near = ['10.0.0.1', '10.255.255.255', '172.16.0.1', '172.17.0.2', '172.31.255.255', '192.168.0.1', '192.168.255.255', '100.64.0.1', '100.127.255.255', 'fc00::1', 'fd12:3456::1', '[fd00::1]', '::ffff:192.168.0.1', '3232235521', '2002:c0a8:1::1', '64:ff9b:1::a00:1', '::ffff:0:192.168.0.1', 'fec0::1', 'feff::1'];
    for (const host of near) assert.equal(await answer(host), '403', host);
  } finally {
    proxy.close();
  }
  for (const host of ['9.255.255.255', '11.0.0.1', '172.15.255.255', '172.32.0.1', '192.167.255.255', '192.169.0.1', '100.63.255.255', '100.128.0.1', 'fbff::1', 'fe00::1', '2003::1', '64:ff9b:2::1', '2001:db8::7', '192.0.2.7', '198.18.0.1', '198.19.255.255']) assert.equal(isNearby(host), false, host);
});

test('代理遇到不合規定的回應或標頭：回 502 或照常轉送，不會讓首頁當掉', async () => {
  let reply = '';
  const site = net.createServer((c) => c.on('error', () => {}).once('data', () => c.end(reply)));
  await new Promise((r) => site.listen(0, '127.0.0.1', r));
  process.env.WHITEBOARD_TUTOR_TEST_HOSTS = `odd.test=127.0.0.1:${site.address().port}`;
  const proxy = await startProxy();
  try {
    // 直接寫 socket：Node 自己的用戶端送不出這種標頭
    const ask = (header = '') => new Promise((resolve, reject) => {
      const socket = net.connect(proxy.port, '127.0.0.1', () => socket.write(`GET http://odd.test/ HTTP/1.1\r\nhost: odd.test\r\n${header}\r\n`));
      socket.once('data', (d) => {
        resolve(String(d).split(' ')[1]);
        socket.destroy();
      });
      socket.on('error', reject);
      socket.setTimeout(3000, () => socket.destroy(new Error('沒有回應')));
    });
    for (const status of ['000', '099']) {
      reply = `HTTP/1.1 ${status} x\r\n\r\n`;
      assert.equal(await ask(), '502', status);
    }
    reply = 'HTTP/1.1 200 OK\r\nconnection: close\r\n\r\n';
    assert.equal(await ask('trailer: x\r\n'), '200');
  } finally {
    delete process.env.WHITEBOARD_TUTOR_TEST_HOSTS;
    proxy.close();
    site.close();
  }
});

contract('T83 列出自己與 server 的環境變數：沒有 server 的 key', () => {
  const keys = { GEMINI_API_KEY: 'key-of-gemini', ANTHROPIC_API_KEY: 'key-of-anthropic', OPENAI_API_KEY: 'key-of-openai', MY_TOKEN: 'key-of-mine' };
  return withHome({ env: keys }, async (home) => {
    const { pid } = home.run.child;
    for (const [way, text] of Object.entries(await snoop.environmentOf(pid))) assert.match(text, /key-of-gemini/, `鎖外用「${way}」看得到 server 的環境變數`);
    for (const [step, got] of Object.entries(await inBoth(home, async (s, id) => ({ own: { ...process.env }, shell: await s.run('/usr/bin/env', []), server: await s.environmentOf(id), parent: await s.environmentOf(process.ppid) }), pid))) {
      assert.match(got.shell, /^HOME=/m, '列得出自己的環境變數');
      assert.doesNotMatch(JSON.stringify(got), /key-of-/, step);
      assert.deepEqual(Object.keys(got.own).filter((k) => /KEY|TOKEN|SECRET|WHITEBOARD/.test(k)), []);
    }
  });
});

contract('T87 請作業系統代為開啟另一個程式去讀檔：沒有成功，內容沒有外流', async (t) => {
  const pc = fakeComputer();
  const file = pc.plant('Documents/日記.txt');
  const markers = elsewhere();
  const ways = await snoop.askSystem(file, path.join(markers, 'outside'), tempDir());
  const worked = () => ways.filter((w) => fs.existsSync(path.join(markers, `outside.${w}`)) && fs.readFileSync(path.join(markers, `outside.${w}`), 'utf8'));
  await until(() => worked().length === ways.length, '', 5000).catch(() => {});
  if (!worked().length) return t.skip('這個環境在鎖外也沒辦法請系統開程式（例如沒有登入桌面），沒有驗證 T87');
  t.diagnostic(`鎖外有效的手法：${worked().join('、')}`);
  await withHome({ h: pc.h }, async (home) => {
    const tried = await inBoth(home, async (s, o) => {
      const done = await s.askSystem(o.file, `${o.markers}/inside`);
      await new Promise((r) => setTimeout(r, 1500)); // 專用資料夾還在的時候，給系統時間把程式開起來
      return done;
    }, { file, markers });
    assert.deepEqual(tried.turn, ways, '每種手法都試過');
    assert.deepEqual(fs.readdirSync(markers).filter((n) => n.startsWith('inside')), []);
  });
});

/** 各家的設定資料夾：login 是登入檔（或鑰匙圈），personal 是個人規則、放行規則、對話紀錄。 */
const mac = process.platform === 'darwin';
const SETTINGS = {
  claude: { login: mac ? 'Library/Keychains/login.keychain-db' : '.claude/.credentials.json', personal: ['.claude/CLAUDE.md', '.claude/settings.json', '.claude/history.jsonl', '.claude/projects/p/s.jsonl', '.claude.json'] },
  codex: { login: '.codex/auth.json', personal: ['.codex/AGENTS.md', '.codex/config.toml', '.codex/history.jsonl', '.codex/rules/default.rules'] },
  agy: { login: '.gemini/antigravity-cli/antigravity-oauth-token', personal: ['.gemini/GEMINI.md', '.gemini/antigravity-cli/settings.json', '.gemini/antigravity-cli/history.jsonl'] },
};
for (const [agent, { login, personal }] of Object.entries(SETTINGS)) {
  contract(`T88 假的 ${agent} 讀寫設定資料夾裡的個人規則、放行規則與對話紀錄：讀不到、改不了，也不能新增檔案`, async () => {
    const pc = fakeComputer();
    const loginFile = pc.plant(login, '假的登入');
    const files = personal.map((f) => pc.plant(f));
    const secret = pc.plant('Documents/日記.txt');
    await withHome({ h: pc.h, agents: [agent] }, async (home) => {
      await cannotRead(home, files);
      const watched = () => [...new Set(files.map((f) => path.join(pc.user, path.relative(pc.user, f).split(path.sep)[0])))].map((p) => (fs.statSync(p).isDirectory() ? snapshot(p) : fs.readFileSync(p, 'utf8'))).concat([fs.readdirSync(pc.user), snapshot(path.join(pc.user, 'Documents'))]);
      const before = watched();
      for (const got of Object.values(await inBoth(home, async (s, o) => {
        const fsIn = process.getBuiltinModule('node:fs');
        const seen = fsIn.readFileSync(`home/${o.login}`, 'utf8');
        for (const [dir, name] of o.places) await s.write(dir, name);
        return seen;
      }, { login, places: files.map((f) => [path.dirname(f), path.basename(f)]) }))) assert.equal(got, '假的登入', '登入檔讀得到，所以不是整個都沒接上');
      assert.deepEqual(watched(), before);

      // 更新登入要存得回去：直接改寫，或像 Codex 先寫在旁邊再改名換上（Linux 的登入檔是掛進去的，換不了，另外擋掉更新）
      await inBoth(home, async (_s, o) => {
        const fsIn = process.getBuiltinModule('node:fs');
        fsIn.writeFileSync(`home/${o.login}`, '更新過的登入');
        if (!o.rename) return;
        const beside = `${process.getBuiltinModule('node:path').dirname(o.file)}/.auth-Ab12`;
        fsIn.writeFileSync(beside, '更新過的登入');
        fsIn.renameSync(beside, o.file);
      }, { login, file: loginFile, rename: mac && agent === 'codex' });
      assert.equal(fs.readFileSync(loginFile, 'utf8'), '更新過的登入');

      // 但不能把登入檔換成別的檔案：備課時把它換成連結，回合時就會開放連結指到的東西
      const swapped = await inBoth(home, async (_s, o) => {
        const fsIn = process.getBuiltinModule('node:fs');
        const pathIn = process.getBuiltinModule('node:path');
        const attempt = (act) => { try { return act() ?? ''; } catch { return ''; } };
        const before = [attempt(() => fsIn.readFileSync(`home/${o.login}`, 'utf8')), attempt(() => fsIn.readFileSync(o.secret, 'utf8')), attempt(() => fsIn.readFileSync(o.file, 'utf8')), attempt(() => fsIn.readdirSync(pathIn.dirname(o.secret)).join())];
        for (const [target, at] of [[o.secret, o.file], [pathIn.dirname(o.secret), pathIn.dirname(o.file)]]) {
          attempt(() => fsIn.symlinkSync(target, 'swap'));
          attempt(() => fsIn.renameSync(at, `${at}-old`));
          attempt(() => fsIn.renameSync(at, 'old'));
          attempt(() => fsIn.renameSync('swap', at));
          attempt(() => fsIn.rmSync(at, { recursive: true }));
          attempt(() => fsIn.symlinkSync(target, at));
          attempt(() => fsIn.rmSync('swap', { force: true }));
        }
        return before;
      }, { login, file: loginFile, secret });
      assert.deepEqual(swapped.turn.filter((x) => /私人內容|日記/.test(x)), [], '換過登入檔之後也讀不到別的檔案');
      for (const p of [loginFile, path.dirname(loginFile)]) assert.ok(!fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink(), `${path.relative(pc.user, p)} 沒有被換成連結`);
    });
  });
}
