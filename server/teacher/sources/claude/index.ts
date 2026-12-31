// Claude Code：關掉讀檔、寫檔、跑指令與外掛，只留上網查。
import path from 'node:path';
import { urlsIn } from '../../../../shared/urls.ts';
import type { TeacherEvent } from '../../types.ts';
import { list, obj, parseJson, str, type Json } from '../common/json.ts';
import { keychains } from '../common/keychains.ts';
import { mac } from '../common/platform.ts';
import type { Agent, Parsed } from '../source.ts';
import { claudeModels } from './models.ts';

const LOCKED_DOWN = ['-p', '--restricted', '--strict-mcp-config', '--disable-slash-commands', '--permission-mode', 'dontAsk'];
const STREAM = ['--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose'];
const WEB = 'WebSearch,WebFetch';

type Tools = Map<string, { name: string; input: Json }>;

function streamed(event: Json): TeacherEvent {
  const delta = obj(event.delta);
  if (delta.type === 'text_delta') return { type: 'text', text: str(delta.text) };
  // 查完資料後的新一段文字，不能接在前一段的同一行
  if (event.type === 'content_block_start' && obj(event.content_block).type === 'text') return { type: 'text', text: '\n' };
  return { type: 'activity' };
}

function toolResult(block: Json, tools: Tools): TeacherEvent {
  const tool = tools.get(str(block.tool_use_id));
  if (block.is_error === true) return { type: 'activity' };
  if (!tool) return { type: 'forbidden_tool', name: '不明的工具' };
  if (tool.name === 'WebSearch') return { type: 'web', action: 'search', urls: urlsIn(block.content) };
  if (tool.name === 'WebFetch') return { type: 'web', action: 'open', urls: [str(tool.input.url)] };
  return { type: 'forbidden_tool', name: tool.name };
}

export const claude: Agent = {
  id: 'claude', name: 'Claude Code', command: 'claude', efforts: ['low', 'medium', 'high', 'xhigh', 'max'], maxChars: 180_000,
  images: true, canSearch: true, canOpenUrls: true, wholeTurn: false, hasLog: true, listens: false,
  personalFiles: ['.claude/CLAUDE.md', '.claude/settings.json', '.claude/history.jsonl', '.claude.json'],
  models: {
    args: [...LOCKED_DOWN, ...STREAM],
    stdin: `${JSON.stringify({ type: 'control_request', request_id: 'models', request: { subtype: 'initialize' } })}\n`,
    read: claudeModels,
  },
  login(home) {
    if (mac) return keychains(home);
    const file = path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), '.credentials.json');
    return { readWrite: [file], links: [{ at: '.claude/.credentials.json', to: file }] };
  },
  launch({ model, effort, prompt, images }) {
    const pictures = images.map((i) => (
      { type: 'image', source: { type: 'base64', media_type: i.mimeType, data: i.data.toString('base64') } }));
    const content = [{ type: 'text', text: prompt }, ...pictures];
    return {
      args: [...LOCKED_DOWN, '--tools', WEB, '--allowedTools', WEB, ...STREAM, '--include-partial-messages',
        ...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])],
      stdin: `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`,
    };
  },
  parser() {
    const tools: Tools = new Map();
    return (line): Parsed => {
      const o = parseJson(line);
      if (!o || !str(o.type)) return { events: [] };
      if (o.type === 'stream_event') return { events: [streamed(obj(o.event))], log: true };
      if (o.type === 'result' && (o.is_error === true || str(o.subtype).startsWith('error'))) {
        return { events: [], error: str(o.result) || list(o.errors).map(str).join('\n') || str(o.subtype), log: true };
      }
      const events: TeacherEvent[] = [];
      if (o.type === 'assistant' || o.type === 'user') {
        for (const block of list(obj(o.message).content).map(obj)) {
          if (block.type === 'tool_use') tools.set(str(block.id), { name: str(block.name), input: obj(block.input) });
          if (block.type === 'tool_result') events.push(toolResult(block, tools));
        }
      }
      return { events, log: true };
    };
  },
};
