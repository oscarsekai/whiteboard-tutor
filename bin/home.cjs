// npm start 的入口。用最舊的語法寫：太舊的 Node 也要能跑到這裡，才說得出需要哪一版。
'use strict';

/** 中文一行、英文一行。 */
function complain(chinese, english) {
  process.stderr.write(chinese + '\n' + english + '\n');
}

var NEEDED = 24;
if (Number(process.versions.node.split('.')[0]) < NEEDED) {
  complain('白板家教需要 Node.js ' + NEEDED + ' 以上，現在是 ' + process.versions.node + '。請更新 Node.js 後再執行一次。',
    'Whiteboard Tutor needs Node.js ' + NEEDED + ' or later. This is ' + process.versions.node + '. Update Node.js, then try again.');
  process.exit(1);
}

var args = process.argv.slice(2);
var at = args.indexOf('--port');
var port = at < 0 ? undefined : Number(args[at + 1]);
if (port !== undefined && !(Number.isInteger(port) && port >= 1 && port <= 65535)) {
  complain('--port 要是 1–65535 的整數', '--port must be a whole number from 1 to 65535');
  process.exit(1);
}

import('../server/home/start.ts').then(function (home) {
  return home.startHome({ port: port });
}).catch(function (e) {
  var reason = String(e && e.message ? e.message : e);
  var english = e && e.english ? e.english : reason;
  if (e && e.code === 'ERR_MODULE_NOT_FOUND' && /^Cannot find package /.test(reason)) {
    reason = '找不到需要的套件，請先在這個資料夾執行 npm install。';
    english = 'some packages are missing. Run npm install in this folder first.';
  }
  complain('沒辦法啟動：' + reason, 'Can’t start: ' + english);
  process.exit(1);
});
