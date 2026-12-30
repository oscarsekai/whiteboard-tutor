import type { ApiProvider } from '@lib/shared/lesson.ts';

/** 可以選的模型 API；相容 OpenAI 的沒有品牌名，照介面的語言說明。 */
export const PROVIDERS: { id: ApiProvider; name: string | null }[] = [
  { id: 'anthropic', name: 'Anthropic' }, { id: 'openai', name: 'OpenAI' }, { id: 'google', name: 'Google' }, { id: 'openrouter', name: 'OpenRouter' }, { id: 'compatible', name: null },
];
