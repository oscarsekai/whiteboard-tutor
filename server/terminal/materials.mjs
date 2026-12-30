// 匯入的教材：白板頁上傳的檔案存進課程資料夾的 materials/，貼的網址原樣記下；
// 各寫一筆 type: "material" 的學習者訊息，叫醒 wait。server 不去抓網址，由老師自己讀。
import fs from 'node:fs';
import path from 'node:path';
import { FILES, LessonError, withTerminalLock, readCommands, readEvents, appendEventLocked } from '../library/store.mjs';
import { hasEnded } from '../../shared/board/history.ts';
import { answerTo } from '../classroom/events.mjs';
import { MATERIAL_TYPES, fileExt, baseName, materialFileProblem, materialUrlProblem, nonEmpty } from '../../shared/rules.ts';

const NAME_MAX = 80;

/** 存檔用的檔名：只留原檔名最後一段，路徑符號與特殊字元換成 -，不以點開頭。 */
function cleanFileName(name) {
  const base = baseName(name).normalize('NFC');
  const ext = fileExt(base);
  let stem = (ext ? base.slice(0, -(ext.length + 1)) : base).replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/-+/g, '-').replace(/^-+|-+$/g, '');
  stem = Array.from(stem).slice(0, NAME_MAX).join('') || 'file';
  return ext ? `${stem}.${ext}` : stem;
}

/** 寫入一筆 material 事件；順序跟 POST /event 一樣：鎖 → 已下課（409）→ 格式（400，problem 不是 null 時）。 */
function appendMaterial(dir, problem, write) {
  return withTerminalLock(dir, () => {
    if (hasEnded(readEvents(dir))) throw new LessonError('已經下課', { status: 409 });
    if (problem) throw new LessonError(problem, { status: 400 });
    return write();
  });
}

const textOf = (text) => (typeof text === 'string' ? text : '');
/** 跟教材一起交的字，可能就是老師請他寫的內容。 */
const messageFields = (dir, { text, forTurn, clientId }) => ({
  name: 'learner_said', type: 'material', text: textOf(text),
  ...(nonEmpty(text) ? answerTo(forTurn, readCommands(dir), readEvents(dir)) : {}), ...(typeof clientId === 'string' ? { clientId } : {}),
});

/** 上傳檔案：存成 materials/<流水號>-<清理過的檔名>，不會跳出 materials/。 */
export function addMaterialFile(dir, { name, data, ...message }) {
  return appendMaterial(dir, materialFileProblem(name, data.length), () => {
    const folder = path.join(dir, FILES.materialsDir);
    fs.mkdirSync(folder, { recursive: true });
    const clean = cleanFileName(name);
    const taken = fs.readdirSync(folder).map((f) => Number(/^(\d+)-/.exec(f)?.[1] ?? 0));
    let file;
    // 流水號接在現有最大的後面；同時有人寫入時 wx 失敗就往下一號
    for (let n = Math.max(0, ...taken) + 1; ; n++) {
      file = path.join(folder, `${String(n).padStart(3, '0')}-${clean}`);
      if (path.dirname(file) !== folder) throw new LessonError('檔名不合法', { status: 400 });
      try {
        fs.writeFileSync(file, data, { flag: 'wx' });
        break;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
    }
    const material = { kind: 'file', path: file, name: String(name), mimeType: MATERIAL_TYPES[fileExt(name)], size: data.length };
    return appendEventLocked(dir, { ...messageFields(dir, message), material });
  });
}

/** 貼網址：只記下網址，不去抓。 */
export function addMaterialUrl(dir, { url, ...message }) {
  return appendMaterial(dir, materialUrlProblem(url), () => appendEventLocked(dir, { ...messageFields(dir, message), material: { kind: 'url', url: url.trim() } }));
}
