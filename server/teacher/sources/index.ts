// 九種 AI 來源的對照表，一種一個資料夾；外面只透過這裡用到它們。順序就是選單的順序，沒選過時用第一個偵測到的 agent。
import type { ApiProvider } from '../../../shared/providers.ts';
import { agy } from './agy/index.ts';
import { anthropic } from './anthropic/adapter.ts';
import { claude } from './claude/index.ts';
import { codex } from './codex/index.ts';
import { command } from './command/index.ts';
import type { Api } from './common/api-adapter.ts';
import { compatible } from './compatible/index.ts';
import { google } from './google/adapter.ts';
import { openai } from './openai/adapter.ts';
import { openrouter } from './openrouter/index.ts';
import type { Agent, Command } from './source.ts';

export const AGENTS: Agent[] = [claude, codex, agy];
/** 學習者自己填的指令。 */
export const COMMAND: Command = command;
/** 名稱與思考強度在 shared/providers.ts。 */
export const APIS: Record<ApiProvider, Api> = { anthropic, openai, google, openrouter, compatible };

export const agentById = (id: string): Agent | undefined => AGENTS.find((a) => a.id === id);
