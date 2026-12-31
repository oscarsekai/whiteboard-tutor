// 上過、改過存檔、在終端機開的課：幾個測試檔共用。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

export const ANSWER = '100000 × 0.01ms = 1s';
export const post = (home, id, event) => home.api('POST', `/api/lessons/${id}/events`, event);
export const homeFile = (home, id) => path.join(home.lessonDir(id), 'home.json');
export const edit = (file, change) => fs.writeFileSync(file, JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8')))));
export const makeDefault = async (home, id) => assert.equal((await home.api('PUT', '/api/teachers/default', { id })).status, 200);
export { terminalLesson } from './terminal-helpers.mjs';
