// 說明文件提到的檔案與資料夾都要存在；搬家或改名時漏改就會失敗。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { skillDir, tempDir } from '../helpers.mjs';
import { missingInDocs } from './docs.mjs';

test('T38 README、AGENTS.md、GLOSSARY.md、SKILL.md、docs 裡提到的檔案與資料夾都存在', () => {
  assert.deepEqual(missingInDocs(skillDir), []);
});

test('文件提到不存在的檔會說是哪一行；指令、程式區塊、圖片裡的也算；家目錄、課程資料夾裡的檔與 docs/adr 不算', () => {
  const root = tempDir();
  execFileSync('git', ['init', '-q', root]);
  const files = {
    'server/home/app.ts': '', 'player/view/index.ts': '', 'player/view/frame/run.ts': '',
    'README.md': '[說明](docs/guide.md) [沒有](docs/gone.md) [網站](https://example.com/a.md) `~/.config/a.json`\n'
      + '<img src="docs/a.gif"> <a href="docs/guide.md#x"><img src="https://example.com/b.svg"></a>\n'
      + '```sh\nnode bin/gone.ts\nnode <這個資料夾>/bin/old.mjs new\nnpm test\n```\n執行 `node server/home/app.ts`、`node server/home/no.ts`',
    'AGENTS.md': [
      '- `server/`：後端。', '  - `server/home/`：`app.ts` 啟動，`old.ts` 沒了。', '- `player/`：播放器。',
      '  - `view/`：`index.ts`、`frame/` 裡的 `run.ts`；`app.ts` 不在這裡。', '`lib/a.ts`、`server/<代號>/app.ts`、' +
        '`server/<代號>/b.ts`、`server/none`、`server/home`、`lesson.json`',
    ].join('\n'),
    'docs/guide.md': '`home/app.ts`、`npm test`、`api/lessons`', 'docs/adr/1.md': '`gone.ts`',
  };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  assert.deepEqual(missingInDocs(root), [
    'AGENTS.md：第 2 行 old.ts', 'AGENTS.md：第 4 行 app.ts', 'AGENTS.md：第 5 行 lib/a.ts', 'AGENTS.md：第 5 行 server/*/b.ts',
    'AGENTS.md：第 5 行 server/none', 'README.md：第 1 行 docs/gone.md', 'README.md：第 2 行 docs/a.gif',
    'README.md：第 4 行 bin/gone.ts', 'README.md：第 5 行 bin/old.mjs', 'README.md：第 8 行 server/home/no.ts',
  ]);
});
