// 設定摘要：升級之後，之前測過的 AI 仍算測過。摘要的算法、欄位順序變了，學習者的每一個 AI 都要重測。
// 五家 API 與指令的摘要是存好的；agent 的摘要含執行檔的位置與時間，每台電腦不同，在這裡照原本的算法算。
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { contract, startHome } from '../home-helpers.mjs';
import { makeHome, skillDir } from '../helpers.mjs';

const saved = JSON.parse(fs.readFileSync(path.join(skillDir, 'test', 'fixtures', 'tested-sources.json'), 'utf8'));
const hash = (v) => crypto.createHash('sha256').update(v).digest('hex');
const AGENTS = ['claude', 'codex', 'agy'];
const CHECK_VERSION = 3;

/** 一筆通過的測試結果。 */
const passed = (fingerprint) => ({
  fingerprint, at: '2026-01-01T00:00:00.000Z', ok: true, images: true, firstCommandSeconds: 1,
  items: [{ id: 'start', ok: true, code: null, detail: '' }],
});
const keyOf = (s) => `${s.id}|${s.model}|${s.effort}`;
const views = async (home) => (await home.api('GET', '/api/teachers')).json;

contract('以前測過的九種來源，升級後都還算測過；設定或程式變了就不算', async () => {
  const h = makeHome();
  const home = await startHome({ h, agents: AGENTS });
  const file = path.join(h.home, 'teachers.json');
  try {
    const agents = AGENTS.map((id) => {
      const program = fs.realpathSync(path.join(home.teacher.dir, id));
      const { size, mtimeMs } = fs.statSync(program);
      const parts = [CHECK_VERSION, process.platform, 'agent', id, 'some-model', 'high', undefined, undefined, program, size, mtimeMs];
      const source = { id, kind: 'agent', name: id, model: 'some-model', effort: 'high', maxChars: null };
      return { source, fingerprint: hash(JSON.stringify(parts)) };
    });
    // 指令與它的參數指到真的檔案時，摘要含檔案內容；參數寫成 --名稱=路徑 也算
    const program = path.join(h.home, 'my-teacher');
    const note = path.join(h.home, 'note.txt');
    fs.writeFileSync(program, '#!/bin/sh\n', { mode: 0o755 });
    fs.writeFileSync(note, '內容');
    const command = { file: program, args: [`--file=${note}`], folders: [], place: null };
    const real = { id: 'command-00000002', kind: 'command', name: '真的檔案', model: '', effort: '', maxChars: null, command };
    const files = [hash('#!/bin/sh\n'), null, hash('內容')];
    const parts = [CHECK_VERSION, process.platform, 'command', real.id, '', '', undefined, command, ...files];
    const all = [
      ...agents, { source: real, fingerprint: hash(JSON.stringify(parts)) },
      ...saved.sources.map((source) => ({ source, fingerprint: saved.fingerprints[process.platform][source.id] })),
    ];
    const checks = Object.fromEntries(all.map((x) => [keyOf(x.source), passed(x.fingerprint)]));
    const data = { sources: all.map((x) => x.source), defaultId: null, checks };
    fs.writeFileSync(file, JSON.stringify(data));

    const { sources } = await views(home);
    assert.equal(sources.length, 10);
    assert.deepEqual(sources.filter((s) => !s.check?.ok || !s.passed.length).map((s) => s.name), [], '這幾個變成沒測過');

    fs.writeFileSync(note, '改過的內容');
    const otherKeys = data.sources.map((s) => (s.api ? { ...s, api: { ...s.api, key: 'other' } } : s));
    fs.writeFileSync(file, JSON.stringify({ ...data, sources: otherKeys }));
    const kept = (await views(home)).sources.filter((s) => s.check).map((s) => s.id);
    assert.deepEqual(kept.sort(), [...AGENTS, 'command-00000001'].sort(), '換了 key、檔案內容變了的要重測');
  } finally {
    await home.close();
  }
});
