// 盯著一堂課的檔案，把新寫進去的指令與事件讀出來。檔案是唯一正本，寫的是別的程序。
import fs from 'node:fs';
import path from 'node:path';
import type { z } from 'zod';
import { savedCommand, savedEvent, type BoardCommand, type LessonEvent } from '../../shared/schemas/records.ts';
import { BrokenFile, isErrno } from '../files/index.ts';
import { FILES } from './names.ts';
import { parseRecords } from './store.ts';

/** 從上次讀到的位置往後讀完整的行。 */
function tailer<T>(file: string, schema: z.ZodType<T>): () => T[] {
  let offset = 0;
  return () => {
    let fd: number;
    try {
      fd = fs.openSync(file, 'r');
    } catch (e) {
      if (isErrno(e, 'ENOENT')) return [];
      throw e;
    }
    try {
      const size = fs.fstatSync(fd).size;
      if (size <= offset) return [];
      const buf = Buffer.alloc(size - offset);
      fs.readSync(fd, buf, 0, buf.length, offset);
      const end = buf.lastIndexOf(0x0a);
      if (end < 0) return [];
      offset += end + 1;
      return parseRecords(schema, buf.subarray(0, end).toString('utf8'));
    } catch (e) {
      throw new BrokenFile(file, e);
    } finally {
      fs.closeSync(fd);
    }
  };
}

/** 每呼叫一次，拿到上次之後新寫的；第一次是全部。有一筆讀不懂就丟 BrokenFile。 */
export const followLesson = (dir: string): { newEvents(): LessonEvent[]; newCommands(): BoardCommand[] } => ({
  newEvents: tailer(path.join(dir, FILES.events), savedEvent),
  newCommands: tailer(path.join(dir, FILES.commands), savedCommand),
});
