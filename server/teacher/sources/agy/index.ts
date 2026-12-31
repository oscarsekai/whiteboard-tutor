// Antigravity：關掉讀檔、寫檔、跑指令與外掛，只留搜尋。
import path from 'node:path';
import { urlsIn } from '../../../../shared/urls.ts';
import { isJson, obj, parseJson, str } from '../common/json.ts';
import { keychains } from '../common/keychains.ts';
import { mac } from '../common/platform.ts';
import type { Agent, Parsed } from '../source.ts';
import { agyModels } from './models.ts';

/** 1.6.2 的搜尋只記搜尋字、不記結果的網址，也沒有提供打開網頁的工具；之後的版本記了就讀得到。 */
const WEB: Record<string, 'search' | 'open'> = { search_web: 'search', read_url_content: 'open' };
const TOKEN = '.gemini/antigravity-cli/antigravity-oauth-token';
const STREAM = ['--input-format', 'stream-json', '--output-format', 'stream-json'];

function parse(line: string): Parsed {
  const o = parseJson(line);
  if (!o || !(str(o.event) || isJson(o.step_update))) return { events: [] };
  if (o.event === 'result') {
    const r = obj(o.result);
    return r.status === 'ERROR' ? { events: [], error: str(r.error) || 'error', log: true } : { events: [], log: true };
  }
  const step = obj(o.step_update);
  const type = str(step.step_type);
  if (type === 'agent_response') return { events: [{ type: 'text', text: str(step.text_delta) }], log: true };
  if (step.state !== 'DONE' || type === 'user_input' || !type || step.error) return { events: [{ type: 'activity' }], log: true };
  const tool = str(step.tool_name) || type;
  const web = WEB[tool];
  if (web) return { events: [{ type: 'web', action: web, urls: urlsIn(step) }], log: true };
  return { events: [{ type: 'forbidden_tool', name: tool }], log: true };
}

export const agy: Agent = {
  id: 'agy', name: 'Antigravity', command: 'agy', efforts: ['low', 'medium', 'high'], maxChars: 400_000,
  images: false, canSearch: true, canOpenUrls: false, wholeTurn: false, hasLog: true, listens: true,
  personalFiles: ['.gemini/GEMINI.md', '.gemini/antigravity-cli/settings.json', '.gemini/antigravity-cli/history.jsonl'],
  models: { args: ['models'], read: agyModels },
  login(home) {
    const file = path.join(home, TOKEN);
    const base = mac ? keychains(home) : { readWrite: [], links: [] };
    return { readWrite: [file, ...base.readWrite], links: [{ at: TOKEN, to: file }, ...base.links] };
  },
  launch({ model, effort, prompt }) {
    const settings = { permissions: { deny: ['read_file(*)', 'write_file(*)', 'command(*)', 'mcp(*)'] } };
    const message = { role: 'user', content: [{ type: 'text', text: prompt }] };
    return {
      args: ['--sandbox', '--no-server', '--disable-slash-commands', '--settings', JSON.stringify(settings), ...STREAM,
        ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : []), '-p', ''],
      stdin: `${JSON.stringify({ event: 'user', message })}\n`,
    };
  },
  parser: () => parse,
};
