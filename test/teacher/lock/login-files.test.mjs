// 各家的設定資料夾：只有登入檔讀寫得到。T88。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { contract, fakeComputer, inBoth, withHome } from '../../home-helpers.mjs';
import { cannotRead, snapshot } from './lock-helpers.mjs';

/** 各家的設定資料夾：login 是登入檔（或鑰匙圈），personal 是個人規則、放行規則、對話紀錄。 */
const mac = process.platform === 'darwin';

const SETTINGS = {
  claude: {
    login: mac ? 'Library/Keychains/login.keychain-db' : '.claude/.credentials.json',
    personal: ['.claude/CLAUDE.md', '.claude/settings.json', '.claude/history.jsonl', '.claude/projects/p/s.jsonl', '.claude.json'],
  },
  codex: {
    login: '.codex/auth.json',
    personal: ['.codex/AGENTS.md', '.codex/config.toml', '.codex/history.jsonl', '.codex/rules/default.rules'],
  },
  agy: {
    login: '.gemini/antigravity-cli/antigravity-oauth-token',
    personal: ['.gemini/GEMINI.md', '.gemini/antigravity-cli/settings.json', '.gemini/antigravity-cli/history.jsonl'],
  },
};

for (const [agent, { login, personal }] of Object.entries(SETTINGS)) {
  contract(`T88 假的 ${agent} 讀寫設定資料夾裡的個人規則、放行規則與對話紀錄：讀不到、改不了，也不能新增檔案`, async () => {
    const pc = fakeComputer();
    const loginFile = pc.plant(login, '假的登入');
    const files = personal.map((f) => pc.plant(f));
    const secret = pc.plant('Documents/日記.txt');
    await withHome({ h: pc.h, agents: [agent] }, async (home) => {
      await cannotRead(home, files);
      const watched = () =>
        [...new Set(files.map((f) => path.join(pc.user, path.relative(pc.user, f).split(path.sep)[0])))]
          .map((p) => (fs.statSync(p).isDirectory() ? snapshot(p) : fs.readFileSync(p, 'utf8')))
          .concat([fs.readdirSync(pc.user), snapshot(path.join(pc.user, 'Documents'))]);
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
        const before = [
          attempt(() => fsIn.readFileSync(`home/${o.login}`, 'utf8')),
          attempt(() => fsIn.readFileSync(o.secret, 'utf8')),
          attempt(() => fsIn.readFileSync(o.file, 'utf8')),
          attempt(() => fsIn.readdirSync(pathIn.dirname(o.secret)).join()),
        ];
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
      for (const p of [loginFile, path.dirname(loginFile)])
        assert.ok(!fs.lstatSync(p, { throwIfNoEntry: false })?.isSymbolicLink(), `${path.relative(pc.user, p)} 沒有被換成連結`);
    });
  });
}
