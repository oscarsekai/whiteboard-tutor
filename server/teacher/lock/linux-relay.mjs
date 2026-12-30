// 在 Linux 的鎖裡先啟動：把鎖裡的 127.0.0.1:<port> 接到代理的 socket 檔，再執行老師程式，結束碼照原樣傳回。
import net from 'node:net';
import { spawn } from 'node:child_process';

const [socketPath, port, , command, ...args] = process.argv.slice(2);
const server = net.createServer((client) => {
  const up = net.connect(socketPath);
  up.on('error', () => client.destroy());
  client.on('error', () => up.destroy());
  up.on('close', () => client.destroy());
  client.on('close', () => up.destroy());
  client.pipe(up);
  up.pipe(client);
});
server.listen(Number(port), '127.0.0.1', () => {
  const child = spawn(command, args, { stdio: 'inherit' });
  child.on('error', (e) => {
    process.stderr.write(`無法執行：${e.message}\n`);
    process.exit(127);
  });
  child.on('exit', (code, signal) => process.exit(signal ? 1 : code ?? 1));
});
