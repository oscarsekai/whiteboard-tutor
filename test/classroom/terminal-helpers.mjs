// 在終端機開課、開白板 server：幾個測試檔共用。
import assert from 'node:assert/strict';
import path from 'node:path';
import { newLesson, sendTurn } from '../helpers.mjs';
import { startServer } from '../server-helpers.mjs';
import { plainTurn } from '../fake-teacher.mjs';

export const servers = [];
/** 在終端機開這堂課的白板 server。 */
export const serve = async (h, dir) => {
  const server = await startServer(h, dir);
  servers.push(server);
  return server;
};

export const item = (page, id) => page.locator(`[data-id="${id}"]`);
export const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
/** 在終端機開一堂課，上完第一回合。 */
export const terminalLesson = (home, title = '終端機的課') => {
  const dir = newLesson(home.h, title);
  sendTurn(home.h, dir, plainTurn(1));
  return { dir, id: path.basename(dir) };
};
export const typeIn = (home, dir, text) => assert.equal(home.h.run(['say', dir, text]).status, 0);
