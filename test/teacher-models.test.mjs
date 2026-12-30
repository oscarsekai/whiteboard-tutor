// 各家回答的模型清單怎麼變成選單的項目。模型都是虛構的。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claudeModels } from '../server/teacher/agents/models.ts';

const answer = (...models) => `${JSON.stringify({ type: 'control_response', response: { response: { models } } })}\n`;
const names = (...models) => claudeModels(answer(...models)).map((m) => m.name);
const model = (displayName, resolvedModel) => ({ value: displayName.toLowerCase(), displayName, resolvedModel });

test('Claude Code 的名稱沒有版本號時，從完整的模型編號補上；本來就有、或編號看不出版本時不動', () => {
  assert.deepEqual(names(
    model('Big', 'claude-big-7-3'), model('Small', 'claude-small-7'), model('Tiny', 'claude-tiny-7-1-20300101'), model('Mini', 'claude-mini-7-20300101'),
    model('Old 6.2', 'claude-old-6-2'), model('Plain', 'claude-plain'), { value: 'bare', displayName: 'Bare' }, model('Alias', 'claude-big-7-3'),
  ), ['預設模型', 'Big 7.3', 'Small 7', 'Tiny 7.1', 'Mini 7', 'Old 6.2', 'Plain', 'Bare', 'Alias']);
});
