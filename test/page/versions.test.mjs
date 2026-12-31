// 程式更新之後：T16、T49。
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { sourceVersion } from '../../server/page/source.ts';
import { freshCopy, sendTurn } from '../helpers.mjs';
import { enter, freePort, raw } from '../home-helpers.mjs';
import { request, startServer } from '../server-helpers.mjs';
import { distOf, inside, lessonIn, readOnly, spareOf, using } from './project-helpers.mjs';

/** 專案副本現在是哪一版。 */
function versionOf(project) {
  const code = "import { sourceVersion } from './server/page/source.ts'; process.stdout.write(await sourceVersion());";
  return spawnSync(process.execPath, ['--input-type=module', '-e', code], { cwd: project, encoding: 'utf8' }).stdout;
}

test('T16 每一處的程式、老師規則、套件清單改了一個檔，都算新的一版；成品不算', async () => {
  const project = freshCopy();
  const seen = [versionOf(project)];
  assert.equal(seen[0], await sourceVersion(), '內容一樣就是同一版');
  const touched = ['bin/args.ts', 'server/home/app.ts', 'shared/rules.ts', 'player/dom.ts', 'web/src/main.tsx', 'references/tutors.md',
    'SKILL.md', 'package.json', 'package-lock.json'];
  for (const file of touched) {
    fs.appendFileSync(path.join(project, file), '\n');
    const now = versionOf(project);
    assert.ok(!seen.includes(now), file);
    seen.push(now);
  }
  fs.mkdirSync(path.join(distOf(project), 'x'), { recursive: true });
  assert.equal(versionOf(project), seen.at(-1));
});

test('T16 改了畫面程式：從首頁啟動、從終端機 serve 都重新打包，頁面用新的', async () => {
  const project = freshCopy();
  const h = using(project);
  const dir = lessonIn(h);
  const css = path.join(project, 'player', 'player.css');
  const pageAfter = async (mark) => {
    fs.appendFileSync(css, `\n.${mark} { color: red; }\n`);
    const server = await startServer(h, dir);
    const { text } = await request(server.url);
    await server.stop();
    return text.includes(mark);
  };
  assert.equal(await pageAfter('mark-one'), true);
  assert.equal(await pageAfter('mark-two'), true);
  assert.equal(inside(distOf(project)).length, 2);

  fs.appendFileSync(css, '\n.mark-home { color: red; }\n');
  const run = h.launch(['--port', String(await freePort())]);
  const url = await run.printed();
  const headers = { cookie: await enter(url) };
  const { text } = await raw(url, '/', { headers });
  const style = await raw(url, /href="(\/assets\/[^"]+\.css)"/.exec(text)[1], { headers });
  assert.match(style.text, /mark-home/);
  await run.stop();
  assert.equal(inside(distOf(project)).length, 3);
});

/** 程式更新並打包 n 次。 */
function update(project, h, n) {
  for (let i = 0; i < n; i++) {
    fs.appendFileSync(path.join(project, 'SKILL.md'), '\n');
    const { status, stderr } = spawnSync(process.execPath, [path.join(project, 'bin', 'build.ts')], { encoding: 'utf8', env: h.env });
    assert.equal(status, 0, stderr);
  }
}

test('T49 開著的時候程式更新了四次：白板頁重新整理照樣打得開，下課照樣有複習包，舊版只留三個', async () => {
  for (const place of ['project', 'spare']) {
    const project = freshCopy();
    const h = using(project);
    const check = async () => {
      const dir = lessonIn(h);
      const server = await startServer(h, dir);
      const dist = place === 'spare' ? spareOf(h) : distOf(project);
      const [first] = inside(dist);
      const run = h.launch(['--port', String(await freePort())]);
      const url = await run.printed();
      const headers = { cookie: await enter(url) };
      update(project, h, 4);
      assert.equal(inside(dist).length, 4, '這一版加三個舊的');
      assert.ok(!inside(dist).includes(first), '開著的那一版已經清掉');

      assert.match((await request(server.url)).text, /wb-dock/);
      assert.equal((await request(new URL('frame', server.url))).status, 200);
      h.run(['end', dir]);
      sendTurn(h, dir, [{ do: 'say', words: '學到這些' }, { do: 'note', id: 'z', board: 'board', place: 'body', html: '<p>重點</p>' }],
        { final: true });
      assert.deepEqual(await server.stop(), { code: 0, signal: null });
      const review = path.join(dir, 'review.html');
      assert.match(fs.readFileSync(review, 'utf8'), /wb-dock/);

      fs.rmSync(review);
      const made = await raw(url, `/api/lessons/${encodeURIComponent(path.basename(dir))}/review`, { headers });
      assert.equal(made.status, 200, made.text.slice(0, 200));
      assert.match(made.text, /wb-dock/);
      assert.ok(fs.existsSync(review), '首頁重做的');
      await run.stop();
    };
    if (place === 'spare') await readOnly([path.join(project, 'web')], check);
    else await check();
  }
});
