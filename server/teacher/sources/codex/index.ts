// Codex：關掉跑指令、設定檔與帳號上的外掛，只留上網查。
import fs from 'node:fs';
import path from 'node:path';
import { list, obj, parseJson, str, type Json } from '../common/json.ts';
import { mac } from '../common/platform.ts';
import type { Agent, Parsed } from '../source.ts';
import { codexModels } from './models.ts';

const regexPath = (p: string): string => p.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/"/g, '.');
const real = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p; // 還沒登入過，檔案不存在
  }
};

/** 不是工具的項目。 */
const QUIET = ['reasoning', 'todo_list', 'error'];
/** 它自己內建的「有哪些外掛資源」：只列名稱，外掛關掉時是空的。真的去讀的 read_mcp_resource 不在這裡。 */
const LISTS = ['list_mcp_resources', 'list_mcp_resource_templates'];
/**
 * 外掛接在使用者的 Codex 帳號上（信箱、雲端硬碟、遠端讀檔），在別的地方執行，檔案鎖管不到，不讀設定檔也照樣會有。
 * 用 -c 不用 --disable：不認得的名稱 --disable 會讓舊版啟動不了，-c 只會提醒。
 */
const OFF = [
  'apps', 'plugins', 'remote_plugin', 'tool_suggest', 'skill_search', 'skill_mcp_dependency_install', 'multi_agent', 'hooks', 'memories',
  'computer_use', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access', 'in_app_browser', 'image_generation', 'view_image',
];

function searched(item: Json): Parsed {
  const opened = str(obj(item.action).url);
  const urls = opened ? [opened] : list(item.results).map((r) => str(obj(r).url)).filter(Boolean);
  // 只寫了「在搜尋」、沒有查詢字也沒有結果的不算查過
  if (!opened && !str(item.query) && !urls.length) return { events: [{ type: 'activity' }], log: true };
  return { events: [{ type: 'web', action: opened ? 'open' : 'search', urls }], log: true };
}

function parse(line: string): Parsed {
  const o = parseJson(line);
  if (!o || !str(o.type)) return { events: [] };
  const item = obj(o.item);
  const quiet: Parsed = { events: [{ type: 'activity' }], log: true };
  if (o.type === 'turn.failed') return { events: [], error: str(obj(o.error).message) || 'turn failed', log: true };
  if (o.type === 'error') return { events: [], error: str(o.message), log: true };
  if (item.type === 'mcp_tool_call') {
    if (item.server === 'codex' && LISTS.includes(str(item.tool))) return quiet;
    // 外掛在別的地方執行，等它做完才知道就來不及了：一開始叫就算
    const name = [str(item.server), str(item.tool)].filter(Boolean).join('.') || 'mcp_tool_call';
    return { events: [{ type: 'forbidden_tool', name }], log: true };
  }
  if (o.type !== 'item.completed') return quiet;
  if (item.type === 'agent_message') return { events: [{ type: 'text', text: `${str(item.text)}\n` }], log: true };
  if (item.type === 'web_search') return searched(item);
  if (QUIET.includes(str(item.type))) return quiet;
  // 其他都是工具，包括這版還沒看過的。有結束碼就是真的跑過，失敗的指令一樣讀得到東西
  const ran = item.status === 'completed' || typeof item.exit_code === 'number';
  return ran ? { events: [{ type: 'forbidden_tool', name: str(item.type) }], log: true } : quiet;
}

export const codex: Agent = {
  id: 'codex', name: 'Codex', command: 'codex', efforts: ['low', 'medium', 'high', 'xhigh'], maxChars: 180_000,
  images: true, canSearch: true, canOpenUrls: true, wholeTurn: true, hasLog: true, listens: false,
  personalFiles: ['.codex/AGENTS.md', '.codex/config.toml', '.codex/history.jsonl'],
  models: { args: ['debug', 'models'], read: codexModels },
  installRoot: (file) => /^(.*\/packages\/standalone\/(?:releases\/)?[^/]+)\//.exec(file)?.[1] ?? null,
  login(home) {
    const file = real(path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'auth.json'));
    return {
      readWrite: [file], links: [{ at: '.codex/auth.json', to: file }],
      // 更新登入時先在旁邊建鎖檔與暫存檔，再改名換上；存不回去的話，舊的登入已經作廢
      writePatterns: [`^${regexPath(path.dirname(file))}/(auth\\.json\\.lock|\\.auth-[A-Za-z0-9]+)$`],
      // Linux 的鎖裡沒辦法改名換上，乾脆不讓它更新，使用者真正的登入才不會作廢
      ...(mac ? {} : { blockedHosts: ['auth.openai.com'] }),
    };
  },
  launch({ model, effort, prompt, images, workDir }) {
    const files = images.map((i, n) => ({ name: `image-${n + 1}.${i.mimeType.split('/')[1] ?? 'png'}`, data: i.data }));
    return {
      args: ['exec', '--json', '--sandbox', 'read-only', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--ephemeral',
        '-c', 'web_search="live"', '--disable', 'shell_tool', '--disable', 'unified_exec',
        ...OFF.flatMap((f) => ['-c', `features.${f}=false`]),
        ...(model ? ['--model', model] : []), ...(effort ? ['-c', `model_reasoning_effort=${JSON.stringify(effort)}`] : []),
        ...files.map((f) => `--image=${path.join(workDir, f.name)}`), '-'],
      stdin: prompt,
      files,
    };
  },
  parser: () => parse,
};
