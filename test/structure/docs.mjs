// 說明文件提到的 repo 內檔案與資料夾，找出不存在的。
import fs from 'node:fs';
import path from 'node:path';
import { repoFiles } from './files.mjs';

/** 說明文件：最外層與 docs/ 的 Markdown。docs/adr/ 是當時的紀錄，不檢查。 */
const DOC = /^(docs\/)?[^/]+\.md$/;
/** 課程資料夾、課程資料根目錄裡的，與打包出來的：不在 repo 裡。 */
const NOT_IN_REPO = /^(lesson\.json|review\.html|assets\.json|server\.json|materials\/|assets\/|lessons\/|pages\/|web\/dist\/.*)$/;
const PATH = /^[\w.@*-]+(\/[\w.@*-]*)*$/;
const FILE = /\.(ts|tsx|js|mjs|cjs|css|html|json|md|yml|txt)$/;

/** 一行裡提到的位置：反引號裡看起來像檔案或資料夾的，和連到別的檔的連結。`<種類>` 這種代稱當成任何一個。 */
function mentions(line) {
  const inCode = [...line.matchAll(/`([^`]+)`/g)].map((m) => m[1].replace(/<[^>]*>/g, '*'))
    .filter((t) => PATH.test(t) && !t.startsWith('@') && (t.endsWith('/') || FILE.test(t)));
  const links = [...line.matchAll(/\]\(([^)#]+)[^)]*\)/g)].map((m) => m[1]).filter((t) => !/^[a-z]+:/.test(t));
  return { inCode: inCode.filter((t) => !NOT_IN_REPO.test(t)), links };
}

/** 每一個不存在的位置：`檔：第幾行 位置`。 */
export function missingInDocs(root) {
  const files = repoFiles(root);
  const known = new Set(files.flatMap((f) => [f, ...f.split('/').slice(1).map((_, i) => `${f.split('/').slice(0, i + 1).join('/')}/`)]));
  const tops = new Set([...known].filter((f) => /^[^/]+\/$/.test(f)));
  const matches = (pattern) => {
    const re = new RegExp(`^${pattern.split('*').map((s) => s.replaceAll('.', '\\.')).join('[^/]+')}$`);
    return [...known].some((f) => re.test(f));
  };
  return files.filter((f) => DOC.test(f)).flatMap((doc) => {
    const found = [];
    // 縮排的清單裡，下一層寫的位置從上一層的資料夾算起
    let folders = [];
    fs.readFileSync(path.join(root, doc), 'utf8').split('\n').forEach((line, i) => {
      const { inCode, links } = mentions(line);
      const indent = /^( *)- /.exec(line)?.[1].length;
      folders = indent === undefined ? [] : folders.filter((f) => f.indent < indent);
      if (indent !== undefined && inCode[0]?.endsWith('/')) {
        const parent = folders.map((f) => f.dir).find((d) => known.has(`${d}${inCode[0]}`)) ?? '';
        folders.push({ indent, dir: known.has(inCode[0]) ? inCode[0] : `${parent}${inCode[0]}` });
      }
      const exists = (t) => {
        if (matches(t)) return true;
        if (tops.has(`${t.split('/')[0]}/`) && t.includes('/')) return false;
        // 從上一層或同一行前面寫的資料夾算起；都沒有時，repo 裡要有一個叫這個名字的
        const above = folders.map((f) => f.dir);
        const from = [...above, ...inCode.filter((d) => d.endsWith('/') && d !== t).flatMap((d) => [d, ...above.map((a) => `${a}${d}`)])];
        return from.length ? from.some((d) => matches(`${d}${t}`)) : [...known].some((f) => f.endsWith(`/${t}`)) || matches(`*/${t}`);
      };
      for (const t of inCode) if (!exists(t)) found.push(`${doc}：第 ${i + 1} 行 ${t}`);
      for (const t of links) if (!known.has(path.posix.join(path.posix.dirname(doc), t))) found.push(`${doc}：第 ${i + 1} 行 ${t}`);
    });
    return found;
  });
}
