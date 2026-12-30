#!/usr/bin/env node
// 課堂工具：node bin/whiteboard.mjs <子命令> <白板課資料夾> [選項]；子命令在 commands.ts。
// 失敗時錯誤只寫 stderr、stdout 不印東西、非 0 結束。
// 子命令用到套件，所以檢查過 Node 的版本才載入；還沒裝套件時說要先裝。
const NEEDED = 24;

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
}

async function loadCommands() {
  try {
    return await import('./commands.ts');
  } catch (e) {
    const missing = e.code === 'ERR_MODULE_NOT_FOUND' && /^Cannot find package /.test(e.message);
    if (!missing) throw e;
    fail('找不到需要的套件，請先在這個資料夾執行 npm install。');
    return null;
  }
}

async function start() {
  const { node } = process.versions;
  if (Number(node.split('.')[0]) < NEEDED) return fail(`需要 Node.js ${NEEDED} 以上，現在是 ${node}`);
  const commands = await loadCommands();
  if (!commands) return;
  try {
    const code = await commands.run(process.argv.slice(2));
    if (code !== null) process.exitCode = code;
  } catch (e) {
    fail(commands.reasonOf(e));
  }
}

await start();
