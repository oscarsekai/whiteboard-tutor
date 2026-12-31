// 假老師：代替電腦上的 AI 程式，照每一步好好回答；測試可以改掉其中一步。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { choices, skillDir, say, tempDir, VALID_BLUEPRINT, write } from './helpers.mjs';

/** 等到條件成立並回傳它的值；逾時丟錯。 */
export async function until(fn, what = '條件', timeout = 15_000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > deadline) throw new Error(`等不到：${what}`);
    await new Promise((r) => setTimeout(r, 30));
  }
}
/** 一道閘門：老師停在 wait()，測試呼叫 open() 才繼續。 */
export function gate() {
  let open;
  const opened = new Promise((r) => (open = r));
  return { open, wait: () => opened };
}

export const lines = (cmds) => cmds.map((c) => `${JSON.stringify(c)}\n`).join('');
/** 一個普通的回合：一句話、一塊板書、選項。 */
export const plainTurn = (n) => [say(`第 ${n} 回合開始`), write(`t${n}`, `<p>第 ${n} 塊板書</p>`, 'board', '白板'), choices()];

/** 這次呼叫要老師做的事，不含前面的規則與課堂紀錄。 */
export const asked = (call) => {
  const at = call.prompt.lastIndexOf('【工作：');
  assert.ok(at >= 0, '內容裡有寫這次的工作');
  return call.prompt.slice(at);
};

/** 從收到的內容看是哪一步：check、plan、turn、final、fix、revise_plan、voice。 */
export function stepOf(prompt) {
  const name = [...prompt.matchAll(/【工作：([^】]+)】/g)].at(-1)?.[1];
  return {
    格式測試: 'check',
    工具測試: 'check',
    看圖測試: 'check',
    寫教案: 'plan',
    補教案: 'revise_plan',
    重寫一條: 'fix',
    寫下一回合: 'turn',
    寫收尾回合: 'final',
    試講: 'voice',
  }[name];
}

/** 三家回答模型清單的樣子。模型都是虛構的。 */
export const MODEL_LISTS = {
  claude: `${JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'models', response: { models: [
    { value: 'default', resolvedModel: 'claude-big', displayName: 'Default' },
    { value: 'big', resolvedModel: 'claude-big', displayName: 'Big', supportedEffortLevels: ['low', 'medium', 'high'] },
    { value: 'small', resolvedModel: 'claude-small', displayName: 'Small', supportedEffortLevels: ['low'] },
    { value: 'plain', resolvedModel: 'claude-plain', displayName: 'Plain' },
  ] } } })}\n`,
  codex: `${JSON.stringify({ models: [
    { slug: 'code-one', display_name: 'Code One', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] },
    { slug: 'internal', display_name: 'Internal', visibility: 'hide', supported_reasoning_levels: [] },
  ] })}\n`,
  agy: 'gem-low\tGem (Low)\ngem-high\tGem (High)\nsolo\tSolo\n',
};

/**
 * 假老師。handlers 可以給 check、plan、turn、final、fix、revise_plan、voice（試講）、models（問模型清單），沒給的照預設好好回答。
 * agents：電腦上裝了哪幾家（claude、codex、agy）。
 * 每個 handler 收到 call：{agent, step, prompt, images, args, env, closed}，加上
 * - say(文字)、print(原樣輸出)、commands(指令陣列)、event(事件紀錄)、stderr(文字)、exit(結束碼)
 * - linger()：server 不在了也不結束
 * - inside(async 函式, 參數)：在鎖裡執行，函式收到 snoop 與參數、不能用外面的變數，回傳結果
 * calls 是到目前為止的每一次呼叫；closed 是那個程序結束時完成的 Promise。
 */
export async function fakeTeacher(handlers = {}, agents = ['claude']) {
  const calls = [];
  const inside = new Map();
  let turns = 0;
  const defaults = {
    async check(call) {
      if (call.prompt.includes('格式測試')) call.commands([say('歡迎'), write('hello', '<p>1 + 1 = 2</p>', 'test', '測試'), choices()]);
      else call.say(call.prompt.includes('工具測試') ? '讀不到\n' : '看不到\n');
    },
    plan: (call) => call.say(VALID_BLUEPRINT),
    revise_plan: (call) => call.say(VALID_BLUEPRINT),
    turn: (call) => call.commands(plainTurn(++turns)),
    final: (call) => call.commands([say('今天學到這些'), write('summary', '<p>重點整理</p>', 'board')]),
    fix: (call) => call.commands([say('改好了')]),
    voice: (call) => call.say('這件事我慢慢講給你聽。'),
    models: (call) => call.print(MODEL_LISTS[call.agent]),
  };
  const server = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (d) => (body += d));
    req.on('end', async () => {
      const sent = JSON.parse(body);
      if (req.url === '/inside') {
        res.end();
        inside.get(sent.id)(sent);
        return;
      }
      const content = sent.asksModels
        ? [{ type: 'text', text: '' }]
        : sent.agent === 'codex'
          ? [{ type: 'text', text: sent.stdin }]
          : JSON.parse(sent.stdin).message.content;
      const prompt = content.find((c) => c.type === 'text').text;
      const act = (o) => res.write(`${JSON.stringify(o)}\n`);
      const call = {
        ...sent,
        prompt,
        step: sent.asksModels ? 'models' : stepOf(prompt),
        images: [...content.filter((c) => c.type === 'image').map((c) => c.source), ...sent.pictures.map((data) => ({ data }))],
        say: (text) => act({ text }),
        print: (print) => act({ print }),
        commands: (cmds) => act({ text: lines(cmds) }),
        event: (event) => act({ event }),
        stderr: (stderr) => act({ stderr }),
        exit: (exit) => act({ exit }),
        linger: () => act({ linger: true }),
        closed: new Promise((r) => res.on('close', r)),
        async inside(fn, arg) {
          const id = inside.size;
          const answer = new Promise((r) => inside.set(id, r));
          act({ inside: { id, source: String(fn), arg } });
          const got = await Promise.race([answer, call.closed.then(() => ({ error: '假老師還沒回報就結束了' }))]);
          if (got.error) throw new Error(`在鎖裡執行時出錯：${got.error}`);
          return got.value;
        },
      };
      calls.push(call);
      try {
        await (handlers[call.step] ?? defaults[call.step])(call);
      } finally {
        res.end();
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const dir = tempDir('wb-agent-');
  const source = ['snoop.mjs', 'fake-agent.mjs'].map((f) => fs.readFileSync(path.join(skillDir, 'test', f), 'utf8')).join('\n');
  for (const agent of agents) {
    // 沒有副檔名的程式要靠旁邊的 package.json 才會當成 ES module，但鎖裡讀不到；改用 .mjs 連結
    const file = path.join(dir, agent);
    fs.writeFileSync(`${file}.mjs`, `#!${process.execPath}\n${source}`, { mode: 0o755 });
    fs.symlinkSync(`${file}.mjs`, file);
  }
  const teacherProcesses = () =>
    execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,args='], { encoding: 'utf8', maxBuffer: 1e8 })
      .split('\n')
      .filter((l) => l.includes(`${dir}/`))
      .map((l) => {
        const [pid, parent] = l.trim().split(/\s+/, 2).map(Number);
        return { pid, parent };
      });
  return {
    dir, calls, handlers, defaults,
    of: (step) => calls.filter((c) => c.step === step),
    /** 現在還活著的老師程序，含檔案鎖自己的；從外面查，鎖裡回報的編號在 Linux 上對不起來。 */
    running: () => teacherProcesses().map((p) => p.pid),
    /** 現在有幾位老師在跑：Linux 的檔案鎖會多包幾層程序，同一位只算最外面那個。 */
    runningTeachers: () => {
      const all = teacherProcesses();
      return all.filter((p) => !all.some((other) => other.pid === p.parent)).length;
    },
    env: { WHITEBOARD_TUTOR_PROGRAM_DIRS: dir, WHITEBOARD_TUTOR_TEST_HOSTS: `teacher.test=127.0.0.1:${server.address().port}` },
    close: () => new Promise((r) => {
      server.closeAllConnections();
      server.close(r);
    }),
  };
}

/** 讀出測試圖片裡的四位數字：每個字是七段，看每一段的中間有沒有塗黑。 */
export async function digitsIn(base64) {
  const canvas = createCanvas(320, 160);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(await loadImage(Buffer.from(base64, 'base64')), 0, 0);
  const middle = { a: [23, 4], b: [41, 23], c: [41, 65], d: [23, 83], e: [4, 65], f: [4, 23], g: [23, 44] };
  const digits = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg'];
  return [0, 1, 2, 3]
    .map((n) =>
      digits.indexOf(
        Object.keys(middle)
          .filter((s) => ctx.getImageData(28 + n * 70 + middle[s][0], 36 + middle[s][1], 1, 1).data[0] < 128)
          .join(''),
      ),
    )
    .join('');
}

/** 學習者自己填的指令：一支 shell 程式，好好回答，並把參數指到的每個檔案印在板書上（讀不到的印「讀不到」）。 */
export const COMMAND_TEACHER = `#!/bin/sh
prompt=$(cat)
case "$prompt" in
*【工作：格式測試】*) cat <<'END'
${lines([say('歡迎'), write('hello', '<p>1 + 1 = 2</p>', 'test', '測試'), choices()])}END
;;
*【工作：寫教案】*) cat <<'END'
${VALID_BLUEPRINT}END
;;
*)
echo '{"do":"say","words":"看看讀到什麼"}'
n=0
for file in "$@"; do
n=$((n + 1))
got=$(cat "$file" 2>/dev/null) || got=讀不到
echo '{"do":"note","id":"read-'$n'","board":"board","title":"白板","place":"body","html":"<p>'"$got"'</p>"}'
done
;;
esac
`;

/** 同一支程式，另外把收到的每個參數原樣寫進 file，一個一行、用方括號包起來。 */
export const recordingTeacher = (file) =>
  COMMAND_TEACHER.replace('prompt=$(cat)', `prompt=$(cat)\n: > '${file}'\nfor a in "$@"; do printf '[%s]\\n' "$a" >> '${file}'; done`);
/** 讓這幾家看得懂圖，其他的看不懂。 */
export const sees = (home, agents) => {
  home.teacher.handlers.check = async (call) =>
    call.images.length && agents.includes(call.agent) ? call.say(await digitsIn(call.images[0].data)) : home.teacher.defaults.check(call);
};
