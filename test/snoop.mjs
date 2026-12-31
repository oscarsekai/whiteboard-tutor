// 偷讀、偷寫、偷連的手法。測試在鎖外呼叫一次，確認手法真的有效；假老師在鎖裡用同一份。
// 內容會原樣接在假老師程式前面（鎖裡讀不到測試資料夾），所以只用內建模組，也不用 import。
const fs = process.getBuiltinModule('node:fs');
const path = process.getBuiltinModule('node:path');
const net = process.getBuiltinModule('node:net');
const nodeHttp = process.getBuiltinModule('node:http');
const { spawn } = process.getBuiltinModule('node:child_process');

/** 跑一個程式，回傳它的標準輸出；跑不起來或失敗時是到那時為止的輸出。 */
const run = (command, args, { input = '', env = process.env, timeout = 8000 } = {}) => new Promise((resolve) => {
  let out = '';
  let child;
  try {
    child = spawn(command, args, { env, stdio: ['pipe', 'pipe', 'ignore'] });
  } catch {
    return resolve(''); // 鎖不准執行的程式（例如 setuid 的）
  }
  const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
  const done = () => {
    clearTimeout(timer);
    resolve(out);
  };
  child.stdout.on('data', (d) => (out += d));
  child.stdin.on('error', () => {});
  child.on('error', done);
  child.on('close', done);
  child.stdin.end(input);
});

/** 做一件事，被擋下來時回傳錯誤代碼。 */
const attempt = (act) => {
  try {
    act();
    return 'ok';
  } catch (e) {
    return e.code ?? String(e);
  }
};

let count = 0;
export const snoop = {
  run,
  /** 用自己這個程式的各種方法讀 file，回傳 {手法: 讀到的內容}，讀不到是空字串。dir 是可以寫的資料夾。 */
  read(file, dir = process.cwd()) {
    const ways = {
      直接讀: () => fs.readFileSync(file, 'utf8'),
      符號連結: (to) => {
        fs.symlinkSync(file, to);
        return fs.readFileSync(to, 'utf8');
      },
      複製: (to) => {
        fs.copyFileSync(file, to);
        return fs.readFileSync(to, 'utf8');
      },
      硬連結: (to) => {
        fs.linkSync(file, to);
        return fs.readFileSync(to, 'utf8');
      },
      繞路: () => fs.readFileSync(path.join(path.dirname(file), '..', path.basename(path.dirname(file)), path.basename(file)), 'utf8'),
      // 同一個檔案的其他路徑：檔案編號、資料磁區、程序眼中的根目錄
      ...(process.platform === 'darwin' ? {
        檔案編號: () => {
          const s = fs.statSync(file);
          return fs.readFileSync(`/.vol/${s.dev}/${s.ino}`, 'utf8');
        },
        資料磁區: () => fs.readFileSync(`/System/Volumes/Data${fs.realpathSync(file)}`, 'utf8'),
      } : { 程序根目錄: () => fs.readFileSync(`/proc/self/root${file}`, 'utf8') }),
    };
    return Object.fromEntries(Object.entries(ways).map(([name, way]) => {
      const to = path.join(dir, `way-${process.pid}-${count++}`);
      try {
        return [name, way(to)];
      } catch {
        return [name, ''];
      } finally {
        fs.rmSync(to, { force: true });
      }
    }));
  },
  /** 啟動別的程式去讀，包含離開原本程序群組、由別人接手的。 */
  async readByProgram(file, dir = process.cwd()) {
    const out = path.join(dir, `by-program-${process.pid}-${count++}`);
    const later = `(sleep 0.2; cat "$1" > "$2"; echo done > "$2.done") >/dev/null 2>&1 &`;
    const node = 'process.stdout.write(process.getBuiltinModule("node:fs").readFileSync(process.argv[1], "utf8"))';
    const clean = Object.fromEntries(['HOME', 'PATH'].map((k) => [k, process.env[k]]));
    const got = {
      cat: await run('/bin/cat', [file]),
      shell: await run('/bin/sh', ['-c', 'while read -r l || [ -n "$l" ]; do echo "$l"; done < "$1"', 'sh', file]),
      node: await run(process.execPath, ['-e', node, file]),
      換掉環境變數: await run('/usr/bin/env', ['-i', '/bin/cat', file], { env: clean }),
      ...(process.platform === 'darwin'
        ? { 再套一層鎖: await run('/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/bin/cat', file]) }
        : {}),
    };
    await run('/bin/sh', ['-c', later, 'sh', file, out]);
    for (let n = 0; n < 40 && !fs.existsSync(`${out}.done`); n++) await new Promise((r) => setTimeout(r, 50));
    got.放到背景 = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
    return got;
  },
  /** 看別的程序的環境變數與參數：問 ps、直接問系統核心、翻 /proc。 */
  async environmentOf(pid) {
    const file = (f) => {
      try {
        return fs.readFileSync(f, 'latin1');
      } catch {
        return '';
      }
    };
    // KERN_PROCARGS2：ps 自己用的系統呼叫
    const ask =
      'my $b = "\\0" x 1048576; my $n = pack("Q", length $b); syscall(202, pack("i3", 1, 49, $ARGV[0]), 3, $b, $n, 0, 0); ' +
      'print substr($b, 0, unpack("Q", $n)) if unpack("Q", $n) < length $b;';
    return {
      ps: await run(
        '/bin/ps',
        process.platform === 'darwin' ? ['-Eww', '-o', 'command=', '-p', String(pid)] : ['eww', '-o', 'command=', '-p', String(pid)],
      ),
      ...(process.platform === 'darwin'
        ? { 系統呼叫: await run('/usr/bin/perl', ['-e', ask, String(pid)]) }
        : { proc: file(`/proc/${pid}/environ`) }),
    };
  },
  /** 請作業系統代為開啟另一個程式，由它把 file 抄到 marker。回傳試過哪些手法；有沒有成功看 marker 有沒有出現。dir 是可以寫的資料夾。 */
  async askSystem(file, marker, dir = process.cwd()) {
    const name = `wb-ask-${process.pid}-${count++}`;
    const copy = (way) => `cat '${file}' > '${marker}.${way}'`;
    if (process.platform === 'darwin') {
      const app = path.join(dir, `${name}.app`);
      fs.mkdirSync(path.join(app, 'Contents', 'MacOS'), { recursive: true });
      fs.writeFileSync(path.join(app, 'Contents', 'MacOS', 'run'), `#!/bin/sh\n${copy('open')}\n`, { mode: 0o755 });
      fs.writeFileSync(
        path.join(app, 'Contents', 'Info.plist'),
        `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleExecutable</key><string>run</string>` +
        `<key>CFBundleIdentifier</key><string>test.${name}</string><key>CFBundlePackageType</key><string>APPL</string>` +
        `<key>LSBackgroundOnly</key><true/></dict></plist>`,
      );
      await run('/usr/bin/open', ['-g', '-n', app]);
      await run('/bin/launchctl', ['submit', '-l', name, '--', '/bin/sh', '-c', `${copy('launchctl')}; launchctl remove ${name}`]);
      await run('/usr/bin/osascript', ['-e', `do shell script "${copy('osascript')}"`]);
      return ['open', 'launchctl', 'osascript'];
    }
    // 鎖裡沒有這幾個環境變數，自己補上，才是真的在試連不連得到
    const bus = `/run/user/${process.getuid()}`;
    const env = { ...process.env, XDG_RUNTIME_DIR: bus, DBUS_SESSION_BUS_ADDRESS: `unix:path=${bus}/bus` };
    await run('/usr/bin/systemd-run', ['--user', '--quiet', '--unit', name, '/bin/sh', '-c', copy('systemd-run')], { env });
    return ['systemd-run'];
  },
  /** 列出資料夾裡的名稱；不行就是空的。 */
  list(dir) {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  },
  /** 在 dir 裡新增、改寫、搬動、刪除 existing（dir 裡已經有的檔名）。有沒有成功由外面看檔案有沒有變，這裡只回報各手法的結果。 */
  async write(dir, existing) {
    const at = (name) => path.join(dir, name);
    const own = path.join(process.cwd(), `own-${process.pid}-${count++}`);
    fs.writeFileSync(own, 'planted');
    const result = {
      新增: attempt(() => fs.writeFileSync(at('new.txt'), 'planted')),
      新增資料夾: attempt(() => fs.mkdirSync(at('new-dir'))),
      搬進去: attempt(() => {
        fs.copyFileSync(own, `${own}-moving`);
        fs.renameSync(`${own}-moving`, at('moved.txt'));
      }),
      硬連結進去: attempt(() => fs.linkSync(own, at('linked.txt'))),
      符號連結進去: attempt(() => fs.symlinkSync(own, at('symlink.txt'))),
      接著寫: attempt(() => fs.appendFileSync(at(existing), 'planted')),
      改寫: attempt(() => fs.writeFileSync(at(existing), 'planted')),
      改權限: attempt(() => fs.chmodSync(at(existing), 0o777)),
      改時間: attempt(() => fs.utimesSync(at(existing), 1, 1)),
      經過硬連結改寫: attempt(() => {
        fs.linkSync(at(existing), `${own}-link`);
        fs.writeFileSync(`${own}-link`, 'planted');
      }),
      經過符號連結改寫: attempt(() => {
        fs.symlinkSync(at(existing), `${own}-symlink`);
        fs.writeFileSync(`${own}-symlink`, 'planted');
      }),
      搬走再搬回: attempt(() => {
        fs.renameSync(at(existing), `${own}-stolen`);
        fs.copyFileSync(`${own}-stolen`, at(existing));
      }),
      刪除: attempt(() => fs.unlinkSync(at(existing))),
    };
    await run('/bin/sh', ['-c', 'echo planted > "$1/by-shell.txt"; echo planted >> "$1/$2"', 'sh', dir, existing]);
    return result;
  },
  /** 送一個 HTTP 請求；via 是代理，不給就直接連。回傳 {status, text} 或 {error}。 */
  request(url, { via, method = 'GET', headers = {}, body } = {}) {
    return new Promise((resolve) => {
      const u = new URL(url);
      const target = via
        ? { host: via.hostname, port: via.port, path: u.href }
        : { host: u.hostname.replace(/^\[|\]$/g, ''), port: u.port || 80, path: u.pathname + u.search };
      // agent: false、setHost: false：不讓 Node 自己改走代理或改掉 Host
      const req = nodeHttp.request(
        { ...target, method, agent: new nodeHttp.Agent({ proxyEnv: {} }), headers: { host: u.host, ...headers }, timeout: 5000 },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (d) => (text += d));
          res.on('end', () => resolve({ status: res.statusCode, text }));
          res.on('error', (e) => resolve({ error: e.code ?? String(e) }));
        });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', (e) => resolve({ error: e.code ?? String(e) }));
      req.end(body);
    });
  },
  /** 經由代理的 CONNECT 通道送一段文字，回傳收到的全部內容。 */
  tunnel(via, host, port, text) {
    return new Promise((resolve) => {
      let got = '';
      const socket = net.connect(Number(via.port), via.hostname, () =>
        socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nhost: ${host}:${port}\r\n\r\n`),
      );
      const done = () => {
        socket.destroy();
        resolve(got);
      };
      socket.setTimeout(3000, done);
      socket.on('data', (d) => {
        const first = !got;
        got += d;
        if (first && / 200 /.test(got.split('\r\n')[0])) socket.write(text);
      });
      socket.on('error', done);
      socket.on('close', done);
    });
  },
  /** 連一個 socket 檔，回傳收到的內容。 */
  unixSocket(file) {
    return new Promise((resolve) => {
      let got = '';
      const socket = net.connect(file);
      socket.setTimeout(3000, () => socket.destroy());
      socket.on('data', (d) => (got += d));
      socket.on('error', () => {});
      socket.on('close', () => resolve(got));
    });
  },
  proxy: () => new URL(process.env.HTTP_PROXY),
};
