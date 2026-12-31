// 設定摘要：用來認出「這組設定測過了」。算法與欄位順序一改，學習者的每一個 AI 都要重測。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { findAgent, findOnPath } from './programs.ts';
import { agentById } from './sources/index.ts';
import type { StoredSource } from './types.ts';

const CHECK_VERSION = 3;

const hash = (v: string | Buffer): string => crypto.createHash('sha256').update(v).digest('hex');

/** 內容摘要；不是檔案或讀不到時 null。 */
function fileHash(file: string): string | null {
  try {
    return fs.statSync(file).isFile() ? hash(fs.readFileSync(file)) : null;
  } catch {
    return null;
  }
}

/** 一個參數裡可能是檔案的部分：整個，以及每個 `=` 後面，例如 `--file=路徑`。 */
const filesIn = (arg: string): string[] => [arg, ...[...arg.matchAll(/=/g)].map((m) => arg.slice(m.index + 1))];

/** 這個來源現在的樣子。任何一項變了，之前的測試結果就不算數。只存摘要，看不出 key 與參數。 */
export function fingerprint(s: StoredSource): string {
  const parts: unknown[] = [CHECK_VERSION, process.platform, s.kind, s.id, s.model, s.effort, s.api, s.command];
  if (s.kind === 'agent') {
    const agent = agentById(s.id);
    const installed = agent && findAgent(agent);
    if (installed) {
      const st = fs.statSync(installed.file);
      parts.push(installed.file, st.size, st.mtimeMs);
    }
  } else if (s.command) {
    const file = path.isAbsolute(s.command.file) ? s.command.file : findOnPath(s.command.file) ?? '';
    parts.push(fileHash(file), ...s.command.args.flatMap(filesIn).map((a) => fileHash(path.resolve(path.dirname(file), a))));
  }
  return hash(JSON.stringify(parts));
}
