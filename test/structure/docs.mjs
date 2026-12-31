// 說明文件提到的 repo 內檔案與資料夾，找出不存在的。
import fs from 'node:fs';
import path from 'node:path';
import { repoFiles } from './files.mjs';

/** 說明文件：最外層與 docs/ 的 Markdown。docs/adr/ 是當時的紀錄，不檢查。 */
const DOC = /^(docs\/)?[^/]+\.md$/;
/** 課程資料夾、課程資料根目錄裡的，與打包出來的：不在 repo 裡。 */
const NOT_IN_REPO = /^(lesson\.json|review\.html|assets\.json|server\.json|materials\/|assets\/|lessons\/|pages\/|web\/dist\/.*)$/;
const PATH = /^[\w.*-]+(\/[\w.*-]*)*$/;
const FILE = /\.(ts|tsx|js|mjs|cjs|css|html|json|md|yml|txt|sh|svg|gif|png)$/;

/** repo 有哪些檔與資料夾；資料夾結尾有斜線。 */
function repoPaths(root) {
  const files = repoFiles(root);
  const known = new Set(files);
  for (const file of files) for (let at = file.indexOf('/'); at > 0; at = file.indexOf('/', at + 1)) known.add(file.slice(0, at + 1));
  const isTop = (name) => known.has(`${name}/`);
  /** 位置裡的 * 是任何一個名字；資料夾不寫結尾的斜線也算。 */
  const has = (place) => {
    if (!place.includes('*')) return known.has(place) || known.has(`${place}/`);
    const shape = new RegExp(`^${place.split('*').map((s) => s.replaceAll('.', '\\.')).join('[^/]+')}/?$`);
    return [...known].some((k) => shape.test(k));
  };
  return { files, isTop, has };
}

/** 一段程式碼（反引號裡的或程式區塊的一行）提到的位置；指令裡的每個字分開看。`<種類>` 這種代稱當成任何一個。 */
function placesInCode(code, isTop) {
  const words = code.replace(/<[^>]*>/g, '*').split(/[\s"']+/).map((w) => w.replace(/^\*\/(?=bin\/)/, ''));
  return words.filter((w) => PATH.test(w) && !NOT_IN_REPO.test(w))
    .filter((w) => w.endsWith('/') || FILE.test(w) || (w.includes('/') && isTop(w.split('/')[0])));
}

/** 一行裡的連結與圖片，Markdown 和 HTML 都算；別的網站與同一頁的不算。 */
const linksIn = (line) => [...line.matchAll(/\]\(([^)\s]+)\)|\b(?:src|href)="([^"]+)"/g)].map((m) => (m[1] ?? m[2]).split('#')[0])
  .filter((link) => link && !/^[a-z]+:/.test(link));

/**
 * 一份文件裡，縮排的清單從上一層寫的資料夾算起。
 * enter(縮排, 位置) 進到這一行，回傳這一行可以從哪些資料夾算起。
 */
function listFolders(has) {
  let above = [];
  return (indent, places) => {
    if (indent === undefined) above = [];
    else {
      above = above.filter((f) => f.indent < indent);
      const [own] = places;
      if (own?.endsWith('/')) {
        const parent = has(own) ? '' : above.map((f) => f.dir).find((d) => has(d + own)) ?? '';
        above.push({ indent, dir: parent + own });
      }
    }
    const dirs = above.map((f) => f.dir);
    const beside = places.filter((p) => p.endsWith('/'));
    return [...dirs, ...beside.flatMap((p) => [p, ...dirs.map((d) => d + p)])];
  };
}

/** 每一個不存在的位置：`檔：第幾行 位置`。 */
export function missingInDocs(root) {
  const { files, isTop, has } = repoPaths(root);
  const exists = (place, folders) => {
    if (has(place)) return true;
    if (place.includes('/') && isTop(place.split('/')[0])) return false; // 從最外層寫起的，要完全一樣
    const from = folders.filter((d) => d !== place);
    if (from.length) return from.some((d) => has(d + place));
    return files.some((f) => `/${f}`.includes(`/${place}`)); // 沒說在哪的，repo 裡要有一個叫這個名字
  };
  return files.filter((f) => DOC.test(f)).flatMap((doc) => {
    const enter = listFolders(has);
    let inBlock = false;
    return fs.readFileSync(path.join(root, doc), 'utf8').split('\n').flatMap((line, i) => {
      if (/^\s*```/.test(line)) {
        inBlock = !inBlock;
        return [];
      }
      const code = inBlock ? [line] : [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      const places = code.flatMap((c) => placesInCode(c, isTop));
      const folders = enter(inBlock ? undefined : /^( *)- /.exec(line)?.[1].length, places);
      const missing = [
        ...places.filter((p) => !exists(p, folders)),
        ...linksIn(line).filter((link) => !has(path.posix.join(path.posix.dirname(doc), link))),
      ];
      return missing.map((p) => `${doc}：第 ${i + 1} 行 ${p}`);
    });
  });
}
