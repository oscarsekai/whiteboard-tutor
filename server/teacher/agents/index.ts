// 內建三家 agent：怎麼找到、怎麼啟動（關掉讀檔、寫檔、跑指令與外掛，只留上網查）、怎麼讀事件紀錄。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ModelOption } from '../../../shared/lesson.ts';
import type { Link } from '../lock/index.ts';
import type { AgentId, TeacherEvent, TeacherImage } from '../types.ts';
import { urlsIn } from '../../../shared/urls.ts';
import { agyModels, claudeModels, codexModels } from './models.ts';

/** 登入必要的檔案，逐項寫死。設定資料夾的其他東西（個人規則、放行規則、對話紀錄）都不開放。 */
export interface Login {
  readWrite: string[];
  /** at 相對於鎖裡的家目錄。 */
  links: Link[];
  writePatterns?: string[];
  blockedHosts?: string[];
}

export interface Launch {
  args: string[];
  stdin: string;
  /** 要先寫進專用資料夾的檔案。 */
  files?: { name: string; data: Buffer }[];
}

/** 讀一行事件紀錄；events 是這行發生的事，error 是這行回報的錯誤。log：認得出是這一家的事件，不是隨便一行 JSON。 */
export type Parsed = { events: TeacherEvent[]; error?: string; log?: boolean };

/** 怎麼問它有哪些模型。給了 stdin 的不會自己結束，讀得懂回答就停。read 看不懂或還沒回答完時回傳 null。 */
export interface AskModels { args: string[]; stdin?: string; read(output: string): ModelOption[] | null }

export interface Agent {
  id: AgentId;
  name: string;
  command: string;
  efforts: string[];
  /** 能收的長度（字）。中文一個字大約 1–1.5 個 token，取保守值。 */
  maxChars: number;
  images: boolean;
  /** 有沒有打開指定網頁的工具；只能搜尋的不算。 */
  opensUrls: boolean;
  /** 整回合寫完才一次送出。 */
  wholeTurn: boolean;
  listens: boolean;
  login(home: string): Login;
  launch(o: { model: string; effort: string; prompt: string; images: TeacherImage[]; workDir: string }): Launch;
  parser(): (line: string) => Parsed;
  models: AskModels;
}

const mac = process.platform === 'darwin';
const regexPath = (p: string): string => p.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&').replace(/"/g, '.');
const keychains = (home: string): Login => {
  const dir = path.join(home, 'Library', 'Keychains');
  return { readWrite: [dir], links: [{ at: 'Library/Keychains', to: dir }] };
};
const real = (p: string): string => {
  try {
    return fs.realpathSync(p);
  } catch {
    return p; // 還沒登入過，檔案不存在
  }
};

type Json = Record<string, unknown>;
const isJson = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Json => (isJson(v) ? v : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
/** 不是 JSON 的行（例如提醒）略過。 */
const json = (line: string): Json | null => {
  try {
    const v: unknown = JSON.parse(line);
    return isJson(v) ? v : null;
  } catch {
    return null;
  }
};

const claude: Agent = {
  id: 'claude', name: 'Claude Code', command: 'claude', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], maxChars: 180_000, images: true, opensUrls: true, wholeTurn: false, listens: false,
  models: {
    args: ['-p', '--restricted', '--strict-mcp-config', '--disable-slash-commands', '--permission-mode', 'dontAsk', '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'],
    stdin: `${JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } })}\n`,
    read: claudeModels,
  },
  login(home) {
    if (mac) return keychains(home);
    const file = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), '.credentials.json');
    return { readWrite: [file], links: [{ at: '.claude/.credentials.json', to: file }] };
  },
  launch({ model, effort, prompt, images }) {
    const content = [{ type: 'text', text: prompt }, ...images.map((i) => ({ type: 'image', source: { type: 'base64', media_type: i.mimeType, data: i.data.toString('base64') } }))];
    return {
      args: ['-p', '--restricted', '--strict-mcp-config', '--disable-slash-commands', '--permission-mode', 'dontAsk', '--tools', 'WebSearch,WebFetch', '--allowedTools', 'WebSearch,WebFetch',
        '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
        ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])],
      stdin: `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`,
    };
  },
  parser() {
    const tools = new Map<string, { name: string; input: Json }>();
    return (line) => {
      const o = json(line);
      if (!o || !str(o.type)) return { events: [] };
      const events: TeacherEvent[] = [];
      if (o.type === 'stream_event') {
        const e = obj(o.event);
        const delta = obj(e.delta);
        if (delta.type === 'text_delta') events.push({ type: 'text', text: str(delta.text) });
        else if (e.type === 'content_block_start') {
          // 查完資料後的新一段文字，不能接在前一段的同一行
          if (obj(e.content_block).type === 'text') events.push({ type: 'text', text: '\n' });
          else events.push({ type: 'activity' });
        } else events.push({ type: 'activity' });
      } else if (o.type === 'assistant' || o.type === 'user') {
        for (const block of list(obj(o.message).content).map(obj)) {
          if (block.type === 'tool_use') tools.set(str(block.id), { name: str(block.name), input: obj(block.input) });
          if (block.type !== 'tool_result') continue;
          const tool = tools.get(str(block.tool_use_id));
          if (block.is_error === true) events.push({ type: 'activity' });
          else if (!tool) events.push({ type: 'forbidden_tool', name: '不明的工具' });
          else if (tool.name === 'WebSearch') events.push({ type: 'web', action: 'search', urls: urlsIn(block.content) });
          else if (tool.name === 'WebFetch') events.push({ type: 'web', action: 'open', urls: [str(tool.input.url)] });
          else events.push({ type: 'forbidden_tool', name: tool.name });
        }
      } else if (o.type === 'result' && (o.is_error === true || str(o.subtype).startsWith('error'))) {
        return { events, error: str(o.result) || list(o.errors).map(str).join('\n') || str(o.subtype), log: true };
      }
      return { events, log: true };
    };
  },
};

/** 不是工具的項目。 */
const CODEX_QUIET = ['reasoning', 'todo_list', 'error'];
/** Codex 自己內建的「有哪些外掛資源」：只列名稱，外掛關掉時是空的。真的去讀的 read_mcp_resource 不在這裡。 */
const CODEX_LISTS = ['list_mcp_resources', 'list_mcp_resource_templates'];
/**
 * 外掛接在使用者的 Codex 帳號上（信箱、雲端硬碟、遠端讀檔），在別的地方執行，檔案鎖管不到，不讀設定檔也照樣會有。
 * 用 -c 不用 --disable：不認得的名稱 --disable 會讓舊版啟動不了，-c 只會提醒。
 */
const CODEX_OFF = ['apps', 'plugins', 'remote_plugin', 'tool_suggest', 'skill_search', 'skill_mcp_dependency_install', 'multi_agent', 'hooks', 'memories', 'computer_use', 'browser_use', 'browser_use_external', 'browser_use_full_cdp_access', 'in_app_browser', 'image_generation', 'view_image'];

const codex: Agent = {
  id: 'codex', name: 'Codex', command: 'codex', efforts: ['low', 'medium', 'high', 'xhigh'], maxChars: 180_000, images: true, opensUrls: true, wholeTurn: true, listens: false,
  models: { args: ['debug', 'models'], read: codexModels },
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
      args: ['exec', '--json', '--sandbox', 'read-only', '--ignore-user-config', '--ignore-rules', '--skip-git-repo-check', '--ephemeral', '-c', 'web_search="live"',
        '--disable', 'shell_tool', '--disable', 'unified_exec', ...CODEX_OFF.flatMap((f) => ['-c', `features.${f}=false`]), ...(model ? ['--model', model] : []), ...(effort ? ['-c', `model_reasoning_effort=${JSON.stringify(effort)}`] : []),
        ...files.map((f) => `--image=${path.join(workDir, f.name)}`), '-'],
      stdin: prompt,
      files,
    };
  },
  parser() {
    return (line) => {
      const o = json(line);
      if (!o || !str(o.type)) return { events: [] };
      const item = obj(o.item);
      if (o.type === 'turn.failed') return { events: [], error: str(obj(o.error).message) || 'turn failed', log: true };
      if (o.type === 'error') return { events: [], error: str(o.message), log: true };
      // 外掛在別的地方執行，等它做完才知道就來不及了：一開始叫就算
      if (item.type === 'mcp_tool_call' && item.server === 'codex' && CODEX_LISTS.includes(str(item.tool))) return { events: [{ type: 'activity' }], log: true };
      if (item.type === 'mcp_tool_call') return { events: [{ type: 'forbidden_tool', name: [str(item.server), str(item.tool)].filter(Boolean).join('.') || 'mcp_tool_call' }], log: true };
      if (o.type !== 'item.completed') return { events: [{ type: 'activity' }], log: true };
      if (item.type === 'agent_message') return { events: [{ type: 'text', text: `${str(item.text)}\n` }], log: true };
      if (item.type === 'web_search') {
        const action = obj(item.action);
        const opened = str(action.url);
        const urls = opened ? [opened] : list(item.results).map((r) => str(obj(r).url)).filter(Boolean);
        // 只寫了「在搜尋」、沒有查詢字也沒有結果的不算查過
        if (!opened && !str(item.query) && !urls.length) return { events: [{ type: 'activity' }], log: true };
        return { events: [{ type: 'web', action: opened ? 'open' : 'search', urls }], log: true };
      }
      if (CODEX_QUIET.includes(str(item.type))) return { events: [{ type: 'activity' }], log: true };
      // 其他都是工具，包括這版還沒看過的。有結束碼就是真的跑過，失敗的指令一樣讀得到東西
      const ran = item.status === 'completed' || typeof item.exit_code === 'number';
      return { events: [ran ? { type: 'forbidden_tool', name: str(item.type) } : { type: 'activity' }], log: true };
    };
  },
};

/** 1.6.2 的搜尋只記搜尋字、不記結果的網址，也沒有提供打開網頁的工具；之後的版本記了就讀得到。 */
const AGY_WEB: Record<string, 'search' | 'open'> = { search_web: 'search', read_url_content: 'open' };

const agy: Agent = {
  id: 'agy', name: 'Antigravity', command: 'agy', efforts: ['low', 'medium', 'high'], maxChars: 400_000, images: false, opensUrls: false, wholeTurn: false, listens: true,
  models: { args: ['models'], read: agyModels },
  login(home) {
    const file = path.join(home, '.gemini', 'antigravity-cli', 'antigravity-oauth-token');
    const base = mac ? keychains(home) : { readWrite: [], links: [] };
    return { readWrite: [file, ...base.readWrite], links: [{ at: '.gemini/antigravity-cli/antigravity-oauth-token', to: file }, ...base.links] };
  },
  launch({ model, effort, prompt }) {
    const settings = { permissions: { deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'mcp(*)'] } };
    return {
      args: ['--sandbox', '--no-server', '--disable-slash-commands', '--settings', JSON.stringify(settings), '--input-format', 'stream-json', '--output-format', 'stream-json',
        ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : []), '-p', ''],
      stdin: `${JSON.stringify({ event: 'user', message: { role: 'user', content: [{ type: 'text', text: prompt }] } })}\n`,
    };
  },
  parser() {
    return (line) => {
      const o = json(line);
      if (!o || !(str(o.event) || isJson(o.step_update))) return { events: [] };
      if (o.event === 'result') {
        const r = obj(o.result);
        return r.status === 'ERROR' ? { events: [], error: str(r.error) || 'error', log: true } : { events: [], log: true };
      }
      const step = obj(o.step_update);
      const type = str(step.step_type);
      if (type === 'agent_response') return { events: [{ type: 'text', text: str(step.text_delta) }], log: true };
      if (step.state !== 'DONE' || type === 'user_input' || !type) return { events: [{ type: 'activity' }], log: true };
      const tool = str(step.tool_name) || type;
      if (step.error) return { events: [{ type: 'activity' }], log: true };
      const web = AGY_WEB[tool];
      if (web) return { events: [{ type: 'web', action: web, urls: urlsIn(step) }], log: true };
      return { events: [{ type: 'forbidden_tool', name: tool }], log: true };
    };
  },
};

export const AGENTS: Agent[] = [claude, codex, agy];
export const agentById = (id: string): Agent | undefined => AGENTS.find((a) => a.id === id);

/** 執行檔與它的安裝位置：開放哪些唯讀、實際要執行什麼。 */
export interface Installed { file: string; run: string[]; readOnly: string[] }

/** WHITEBOARD_TUTOR_PROGRAM_DIRS：測試用，只在這些資料夾找程式，才不會用到這台電腦真的 AI。 */
const searchDirs = (): string[] => process.env.WHITEBOARD_TUTOR_PROGRAM_DIRS?.split(path.delimiter) ?? [
  ...(process.env.PATH ?? '').split(path.delimiter).filter(Boolean),
  path.join(os.homedir(), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin',
];

export function findOnPath(name: string): string | null {
  for (const dir of searchDirs()) {
    const file = path.join(dir, name);
    try {
      fs.accessSync(file, fs.constants.X_OK);
      if (fs.statSync(file).isFile()) return file;
    } catch {
      // 這個資料夾沒有，往下找
    }
  }
  return null;
}

/** `#!` 開頭的程式要用哪個直譯器跑；不是腳本時 null。 */
function interpreter(file: string): string[] | null {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(256);
  const n = fs.readSync(fd, buf, 0, 256, 0);
  fs.closeSync(fd);
  const m = /^#!\s*(\S+)[ \t]*([^\n]*)/.exec(buf.toString('utf8', 0, n));
  if (!m) return null;
  const args = m[2].trim().split(/\s+/).filter(Boolean);
  if (path.basename(m[1]) !== 'env') return [m[1], ...args];
  const rest = args[0] === '-S' ? args.slice(1) : args;
  const found = rest[0] ? findOnPath(rest[0]) : null;
  return found ? [fs.realpathSync(found), ...rest.slice(1)] : null;
}

/** 套件管理工具裝的開放那個套件的資料夾；單一執行檔只開放那個檔。 */
function installRoot(id: AgentId, file: string): string {
  const parts = file.split(path.sep);
  const at = parts.lastIndexOf('node_modules');
  if (at >= 0) return parts.slice(0, at + (parts[at + 1]?.startsWith('@') ? 3 : 2)).join(path.sep);
  const standalone = /^(.*\/packages\/standalone\/(?:releases\/)?[^/]+)\//.exec(file);
  if (id === 'codex' && standalone) return standalone[1];
  return file;
}

export function findAgent(agent: Agent): Installed | null {
  const found = findOnPath(agent.command);
  if (!found) return null;
  const file = fs.realpathSync(found);
  const script = interpreter(file);
  return { file, run: script ? [...script, file] : [file], readOnly: [installRoot(agent.id, file), ...(script ? [script[0]] : [])] };
}
