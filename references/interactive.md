# 互動圖（`show` 的 `as: "play"`）

你當場寫的一小段網頁程式，放在圖欄，學習者可以拖、可以按。你先邊講邊操作給他看，他一碰就換他玩；調到看不懂的地方按「問老師」，目前的數值會跟著問題一起送來。

什麼時候用：「選哪一種圖」的表（whiteboard-dsl.md）第一列。

## 欄位

| 欄位 | 規則 |
|---|---|
| `do`、`id`、`board`、`title` | `do` 是 `show`，其餘跟別的圖一樣 |
| `as` | `play` |
| `html` | 必填。互動圖的內容：標籤、`<style>`、`<script>`，最多 20,000 個字元 |
| `height` | 必填。框的高度，240 到 480 的整數；寬度固定 480。內容比較高時在框內捲動 |
| `svg` | 必填。靜態圖，互動圖不能用時顯示它；規則跟 `sketch` 的 `svg` 一樣 |
| `caption` | 必填。一句話說這張圖在調什麼 |
| `walk` | 選填，1 到 4 項的 `{"set": {…}, "words": "…"}`：你的操作。`words` 最多 120 字（空白不算） |

**數量**：每回合最多 1 個互動圖，每堂課最多 3 個（放過就算，之後改寫成別種圖也不退回）。改寫這 3 個不受每堂課的限制，但算進那一回合。

不合格就不收：

- `html` 裡不可以出現 `iframe`、`object`、`embed`、`link`、`meta`、`base`、`form` 標籤，寫在程式的字串或註解裡也不行。
- `<script>` 不帶任何屬性，每一段都要通過語法檢查。
- 要用到 `board.report` 和 `board.onSet`。

互動圖在隔離框裡執行，不能連網、不能用外部函式庫或外部圖片，也不能用 `localStorage`。圖片只能寫成 `data:`，或直接畫 SVG、canvas。

## 兩個函式

框裡已經有一個 `board` 物件和基本樣式（手寫字型、按鈕與滑桿的樣子，顏色用 `var(--ink)`、`var(--red)`、`var(--blue)`、`var(--green)`、`var(--graphite)`、`var(--line)`）。

- `board.onSet(fn)`：有人要設定數值時呼叫 `fn(values)`，`values` 只有要改的那幾項。老師操作時會連續呼叫很多次，數字是帶小數的中間值。
- `board.report(values, state)`：回報**目前全部**的數值和一句給人看的狀態。先呼叫 `onSet` 再回報；**載入後馬上回報一次**，之後每次改變都回報。
  - `values`：至少一項的平面物件，值只能是數字、字串或布林值，轉成 JSON 最多 2,000 個字元。`walk` 的 `set` 也是這套規則，名稱要跟回報的一樣。
  - `state`：1 到 200 個字元，例如「門檻 100 萬；開首頁現場查 16 位」。學習者按「問老師」時看到的就是這一句。

放進頁面 3 秒內沒有合格的回報、第一次回報之前程式出錯，或自己跳到別的網頁，都會換成靜態圖，`walk` 的 `words` 照講。

## 你的操作（`walk`）

每一句開始時，`set` 裡的數字在這句的前六成時間內平滑移過去，字串和布林值直接設定；講完才換下一句。學習者一碰就停，後面各句只講不動。每一步的 `set` 會依序累加，只寫這一步要改的就好。

## 分兩段送（`turn --part`）

終端機上新放互動圖的回合一律分兩段送：前段（`turn --part`）送講稿、板書和占位，學習者先有東西看。
占位長這樣：`{"do":"show","id":"threshold","board":"celebrity","title":"名人問題","as":"play","soon":true,"caption":"名人門檻訂在哪裡"}`。
占位（`soon`）讓白板在圖的位置顯示「正在做互動圖…」。後段用**同一個 `id`** 送完整的互動圖；做不出來就改送 `sketch`。
占位（`soon`）沒在後段換上時只退後段，前段留著，改好後段再送一次。
占位（`soon`）只能放在前段、只能用沒出現過的 `id`，除了上面這幾個欄位不能帶別的；白板已經出現過時不用帶 `title`。
改寫已經有的互動圖也用 `turn --part` 分兩段送，但前段不帶占位：舊的會留到新的送到才換掉。

## 怎麼做一張好的

- 最多 3 個可以調的東西。
- 字至少 16px。
- 結果要在畫面上直接看到（長度、數量、位置、顏色），不能只是數字變。
- 圖裡的數字和公式先在教案的「完整解答」算好；教學用的假設要在圖上寫明是假設。
- 動畫用 `requestAnimationFrame`，不寫可能停不下來的迴圈：寫壞的無限迴圈會讓整頁白板卡住。
- `walk` 挑兩三個對比最明顯的位置，最後停在最適合學習者接手的地方。

## 收到 `interactive` 訊息時

```json
{"name":"learner_said","type":"interactive","text":"為什麼這裡要等這麼久？","target":{"board":"celebrity","id":"threshold","excerpt":"名人門檻訂在哪裡"},"values":{"power":7.5},"state":"門檻 3200 萬；開首頁現場查 2 位；發一則約 28 秒"}
```

先說出學習者調到的狀態，再針對那個狀態回答。學習者沒打字時，`text` 是「解釋一下現在這個狀態」。平常怎麼操作都不會送訊息給你。

## 完整範例：名人門檻

`html`：

```html
<style>
.top{display:flex;justify-content:space-between;align-items:baseline}
.top b{font-size:28px;color:var(--blue)}
.scale{display:flex;justify-content:space-between;font-size:16px;color:var(--graphite)}
.dots{display:grid;grid-template-columns:repeat(40,1fr);gap:2px;margin:6px 0}
.dots i{aspect-ratio:1;border-radius:50%;background:#3b7d4f55}
.dots i.r{background:var(--red)}
.red{color:var(--red)}
.row{display:flex;gap:12px;align-items:center;margin-top:6px}
.bar{flex:1;height:22px;border:2px solid var(--ink);border-radius:8px;overflow:hidden}
.bar i{display:block;height:100%;width:0;background:var(--red)}
</style>
<div class="top"><span>超過幾個追蹤者算名人？</span><b id="t"></b></div>
<input id="r" type="range" min="3" max="8" step="0.05" value="6" aria-label="名人門檻">
<div class="scale"><span>1 千</span><span>1 萬</span><span>10 萬</span><span>100 萬</span><span>1000 萬</span><span>1 億</span></div>
<div style="margin-top:10px">打開首頁：現場查 <b class="red" id="m"></b> 位名人</div>
<div class="dots" id="d"></div>
<small>一點是一個你追蹤的人，共 200 人</small>
<div style="margin-top:10px">剛好在門檻上的帳號發一則：寫 <b class="red" id="w"></b> 份</div>
<div class="row"><button id="go">發一則</button><div class="bar"><i id="b"></i></div><span id="s"></span></div>
<small>動畫快轉 10 倍。追蹤分布是教學用的假設</small>
<script>
// 全站每秒能寫 114 萬份（5,700 則 × 200 人）；above[k]：你追蹤的人裡，追蹤者超過 10^k 的比例（假設）
const RATE = 1140000, above = { 3: .55, 4: .35, 5: .2, 6: .08, 7: .02, 8: 0 };
const $ = (id) => document.getElementById(id);
let raf = 0;
for (let i = 0; i < 200; i++) $('d').append(document.createElement('i'));
const fmt = (n) => n >= 1e8 ? (n / 1e8).toFixed(1).replace('.0', '') + ' 億' : n >= 1e4 ? Math.round(n / 1e4) + ' 萬' : Math.round(n).toLocaleString();
const sec = (s) => s < 1 ? '不到 1 秒' : '約 ' + Math.round(s) + ' 秒';
function calc() {
  const x = +$('r').value, k = Math.min(7, Math.floor(x)), f = x - k, p = 10 ** Math.floor(x + 1e-9);
  const count = Math.round(10 ** x / p * 10) / 10 * p;
  return { count, merge: Math.round(200 * (above[k] * (1 - f) + above[k + 1] * f)), secs: count / RATE };
}
function show() {
  cancelAnimationFrame(raf);
  const c = calc();
  $('t').textContent = fmt(c.count);
  $('m').textContent = c.merge;
  $('w').textContent = fmt(c.count);
  [...$('d').children].forEach((e, i) => { e.className = i < c.merge ? 'r' : ''; });
  $('b').style.width = 0;
  $('s').textContent = sec(c.secs);
  board.report({ power: +$('r').value }, '門檻 ' + fmt(c.count) + '；開首頁現場查 ' + c.merge + ' 位；發一則' + sec(c.secs));
}
$('r').oninput = show;
$('go').onclick = () => {
  cancelAnimationFrame(raf);
  const c = calc(), ms = Math.max(80, c.secs * 100), t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, Math.max(0, (t - t0) / ms));
    $('b').style.width = p * 100 + '%';
    $('s').textContent = p < 1 ? Math.floor(p * c.secs) + ' 秒…' : '送完，' + sec(c.secs);
    if (p < 1) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
};
board.onSet((v) => { if ('power' in v) { $('r').value = v.power; show(); } });
show();
</script>
```

`svg`：

```svg
<svg viewBox="0 0 480 270"><text x="28" y="46" font-size="22" fill="#2A3140">門檻低：開首頁要查很多人</text><rect x="28" y="60" width="330" height="36" rx="6" fill="#FEF2F2" stroke="#B4472A" stroke-width="3"/><text x="28" y="164" font-size="22" fill="#2A3140">門檻高：大帳號發一則要寫很久</text><rect x="28" y="178" width="420" height="36" rx="6" fill="#FEF2F2" stroke="#B4472A" stroke-width="3"/></svg>
```

完整的指令（`html` 和 `svg` 填上面兩段，換行與引號照 JSON 規則跳脫，整條寫成一行）：

```json
{"do":"show","id":"threshold","board":"celebrity","title":"名人問題","as":"play","height":390,"caption":"名人門檻訂在哪裡","html":"…","svg":"…","walk":[{"set":{"power":4},"words":"門檻壓到一萬，紅點變多了：一打開首頁，要現場查好幾十個人。"},{"set":{"power":7.5},"words":"往右拉到三千萬，紅點快沒了，可是大帳號發一則要寫快半分鐘。"},{"set":{"power":6},"words":"換你拖拖看，找一個兩邊都受得了的位置。"}]}
```
