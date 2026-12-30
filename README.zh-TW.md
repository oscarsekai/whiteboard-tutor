# 白板家教

[![CI](https://github.com/oscarsekai/whiteboard-tutor/actions/workflows/ci.yml/badge.svg)](https://github.com/oscarsekai/whiteboard-tutor/actions/workflows/ci.yml)

[English](README.md) | 繁體中文

在自己電腦上跑的 AI 白板家教。老師邊講邊寫板書、畫圖，你可以隨時打斷、發問、作答，或自己動手調互動圖。老師用你電腦上已經有的 AI，也可以接模型 API 或本機模型。

[![示範：問「肥皂泡為什麼有顏色？」，老師寫板書、出題，再回答插進來的問題](docs/media/demo-zh.gif)](docs/media/demo-zh.mp4)

點圖可以看清楚的[影片](docs/media/demo-zh.mp4)。這是用 Claude Code 真的上的一堂課，畫面有加速，並剪掉等 AI 寫的時間。

| 選目的、老師和 AI，打上想學的東西 | 老師寫板書、畫圖，再出題確認你懂了沒 |
|---|---|
| ![首頁](docs/media/home-zh.png) | ![上課頁](docs/media/lesson-zh.png) |

## 開始

需要：

- Node.js 24 以上（用 `node --version` 看版本）。
- macOS 或 Linux。Linux 要另外裝檔案鎖工具，見「[macOS 與 Linux](#macos-與-linux)」。Windows 沒有測過。
- 至少一種[老師來源](#老師來源)：已經登入的 Claude Code、Codex 或 Antigravity，或一把模型 API 的 key，或一個本機模型服務。

```sh
git clone https://github.com/oscarsekai/whiteboard-tutor.git
cd whiteboard-tutor
npm install
npm start
```

第一次啟動會先準備網頁，要多等一下，之後瀏覽器會自動打開首頁。選目的（弄懂觀念、準備考試、解一道題），輸入想學的東西就能開課。右上角可以切換中文和英文，老師也會跟著用那個語言上課；開過的課維持原本的語言。

- 終端機印出的網址只能用一次。要換瀏覽器，或網頁顯示「要從終端機打開」時，再執行一次 `npm start`。
- 預設用 port 4317，被占用時會換一個並印出來。要自己指定：`npm start -- --port 5000`。
- 要關掉時，在那個終端機按 Ctrl+C。課程都存著，下次打開可以接著上。
- 更新程式後，關掉再執行一次 `npm install` 和 `npm start`。

## 老師的口吻

口吻由你選的老師決定，跟內容由哪個 AI 寫無關。內建五位：

| 編號 | 老師 | 怎麼講 |
|---|---|---|
| `steady` | 文老師 | 沉穩嚴謹（預設） |
| `gossip` | 小道 | 愛講八卦 |
| `detective` | 偵探 | 找線索 |
| `chef` | 廚師 | 講備料和火候 |
| `fixer` | 修理師傅 | 拆開來看 |

首頁和上課頁也可以新增自訂老師：寫名字和講話方式，挑一個顏色，可以先試講一句。自訂的內容只影響講話方式，查證、答案和出題照原本的規則。上課中換老師，下一回合生效。

## 老師來源

老師的內容由 AI 寫，用哪一個由你選：在首頁按模型名稱，在旁邊彈出的選單裡點了就換；要設定來源，按選單裡的設定鈕打開「老師用什麼跑？」。沒測過的會先檢查（能不能啟動、檔案鎖有沒有效、工具有沒有關、格式對不對），通過才會用。上課中也可以只替那一堂課換模型。

| 來源 | 要準備什麼 | 看圖 | 上網查證 | 打開你附的網址 |
|---|---|---|---|---|
| [Claude Code](https://code.claude.com/docs/en/setup) | 安裝 `claude` 並登入 | 可以 | 可以 | 可以 |
| [Codex](https://learn.chatgpt.com/docs/codex/cli) | 安裝 `codex` 並登入 | 可以 | 可以 | 可以 |
| [Antigravity](https://antigravity.google/docs/getting-started/?tab=cli) | 安裝 `agy` 並登入 | 不行 | 會搜尋，但標示為沒有查證 | 不行 |
| 自己填的指令 | 一支從標準輸入讀、把結果印到標準輸出的程式 | 不行 | 不行 | 不行 |
| 模型 API：Anthropic、Google | API key 和模型名稱 | 看模型 | 可以 | 可以 |
| 模型 API：OpenAI | API key 和模型名稱 | 看模型 | 可以 | 不行 |
| 模型 API：OpenRouter、相容 OpenAI 的網址（含本機模型） | 網址或 key，和模型名稱 | 看模型 | 不行 | 不行 |

- **電腦上的 agent**：先在終端機裝好（安裝方式見表裡的連結）、登入，能正常對話之後，首頁就找得到。這裡不會讀也不會另存你的登入資料。Codex 要等整回合寫完才開始播，其他兩家邊寫邊播。
- **自己填的指令**：填程式的完整路徑，參數一行一個，不經過 shell。老師的規則和課堂內容從標準輸入送進去。權限見下一節。
- **模型 API**：key 只存在這台電腦、只有你的帳號讀得到，也只送到你選的那一家。本機模型選「相容 OpenAI 的網址」，例如 `http://localhost:11434/v1`，key 可以留空。

上課內容和你附的教材會送到你選的 AI。

## 老師碰得到哪些檔案

老師會上網，可能讀到想騙它的網頁，所以「碰得到哪些檔案」由程式限制，不是只在規則裡請它不要讀。

- 老師只看得到你打的字和你附上的教材，不能自己打開電腦上的檔案。
- 在你電腦上執行的老師一律跑在作業系統的**檔案鎖**裡：預設什麼都不能讀寫，只開放系統程式、它自己的程式、這一次用的暫存資料夾，和登入必要的檔案。用系統鑰匙圈登入的，鑰匙圈檔案也要開放；裡面是加密的，取用別的項目仍要過 macOS 的授權。
- 其他課程、API key、你平常給那個 agent 的個人規則和對話紀錄都讀不到。它也連不到這台電腦和區域網路上的服務。
- 檔案鎖不能用時，那個來源就不能選，沒有「仍要執行」；這時可以改用模型 API。

這些限制管的是從首頁上課的老師。[從 AI agent 開課](#從-ai-agent-開課)時，老師就是你自己的 agent，權限由你在那邊設定。

### 自己填的指令：開放的資料夾

自己填的指令預設只讀得到那一個執行檔。它需要其他檔案時（例如設定檔、裝在家目錄裡的直譯器或套件），要在「開放的資料夾」一行填一個完整路徑。

> **填進去的資料夾，那支程式讀得到、改得了、也刪得掉裡面的全部內容，還能把它傳到網路上。** 只填它真的需要的資料夾，不要填放了私人文件的地方。

- 家目錄和它的上一層、放課程或 API key 的資料夾、這個專案自己的資料夾（包含它的上一層和裡面的）都不能填，用連結指過去也不行。
- 存好之後資料夾或程式如果換了位置，會停用並請你重新填。
- 它連網要走 `HTTP_PROXY`／`HTTPS_PROXY` 環境變數，不理會這兩個設定的程式會連不到外面。它也連不到這台電腦和區域網路上的服務，要用本機模型請改走「模型 API」。

## 教材

可以附 PDF、圖片（png、jpg、webp、gif）、純文字（txt、md）和網址。單檔最多 20 MB，一堂課合計最多 15 萬字、20 張圖。

- 圖片和掃描的 PDF 要用看得懂圖的老師；網址要用打得開網頁的老師。不符合時會先說明是哪一份。
- 有密碼的 PDF 要先解除密碼。
- 附了卻沒有開課的教材，24 小時後會刪除。

## 資料放在哪裡

課程、老師設定和模型 API 的 key 都在 `~/.whiteboard-tutor/`，不會寫進這個資料夾。除了上課時送給你選的 AI 的內容（和選用的[生圖服務](#ai-插圖選用)收到的插圖描述），不會上傳到別的地方。課程在裡面的 `lessons/`，一堂課一個資料夾。要換位置時設定環境變數 `WHITEBOARD_TUTOR_HOME`。

在首頁刪除的課會放進「最近刪除」，可以移回，不會自動清空。

## 上網查證的標示

從首頁開的課，白板頁與複習包會標出有沒有上網查證：

- 「查證來源 N」：教案列的網址，真的出現在老師的上網紀錄裡。點開看得到是哪幾個。
- 「部分內容沒有上網查證」：備課時查過，但後來有回合是由不能上網的來源寫的。
- 「這堂課沒有上網查證」：沒有查，或教案列的網址都對不上紀錄。

限制：Antigravity（2026 年 12 月的 1.6.2 版實測）只記下它搜尋了什麼字，不記找到哪些網址，也沒有打開網頁的工具。所以用它備課時會標成沒有上網查證，也不能附網址給它。要查證或附網址時，請改用 Claude Code 或 Codex。

## AI 插圖（選用）

沒有設定時，老師會自己畫向量圖。想要 AI 生成的插圖，準備一把 Gemini API key，設成環境變數 `GEMINI_API_KEY`，或在 `~/.config/whiteboard-tutor/env` 寫一行：

```
GEMINI_API_KEY=你的 key
```

再重開 `npm start`。生圖會依你的帳號計費。老師碰不到這把 key；插圖沒畫成時課照上。

## macOS 與 Linux

**macOS**：檔案鎖用系統內建的 `sandbox-exec`，不用另外安裝。

**Linux**：檔案鎖用 bubblewrap（指令是 `bwrap`）。

```sh
sudo apt install bubblewrap      # Debian、Ubuntu
sudo dnf install bubblewrap      # Fedora
```

Ubuntu 24.04 預設不讓 `bwrap` 建立隔離環境，首頁會說「系統不允許 bwrap 建立隔離環境」。新增 `/etc/apparmor.d/bwrap`，內容是：

```
abi <abi/4.0>,
include <tunables/global>

profile bwrap /usr/bin/bwrap flags=(unconfined) {
  userns,
  include if exists <local/bwrap>
}
```

再執行 `sudo systemctl reload apparmor`，然後重開 `npm start`。這會讓這台電腦上所有用 `bwrap` 的程式都能建立隔離環境。不想改系統設定的話，可以只用模型 API，它不需要檔案鎖。

目前測到哪裡：檔案鎖在 macOS 與 Ubuntu 24.04 都測過；三家 agent 用真的帳號上課只在 macOS 測過。Linux 上的 Codex 不能在鎖裡更新登入，登入過期時請在終端機重新登入。

## 從 AI agent 開課

也可以不開首頁，直接在 AI agent 裡上課：先在這個資料夾執行 `npm install`，再把它放進 agent 的 skills 目錄，說「我想學 X」。以 Claude Code 為例，在這個資料夾執行：

```sh
mkdir -p ~/.claude/skills
ln -s "$PWD" ~/.claude/skills/whiteboard-tutor
```

agent 開白板頁時會印出 `http://localhost:<port>/`。這樣開的課也會出現在首頁，之後可以從網頁接著上。在 agent 裡只能用五位內建老師，要別的口吻就用一句話描述給它。

## 開發

```sh
npm ci
npx playwright install chromium   # Linux 要連系統函式庫一起裝：npx playwright install --with-deps chromium
npm run typecheck
npm test
```

- `npm test` 用假的老師和假的生圖服務，不會用到真的 AI。需要檔案鎖的測試，在沒有檔案鎖的電腦上會略過並寫出原因。
- `npm run check-teachers` 用真的 AI 檢查電腦上的三家 agent：跑一次來源測試、寫一回合，並確認它們讀不到你的個人規則與對話紀錄。**會用到你的 AI 額度。** 只檢查其中一家：`npm run check-teachers -- claude`（或 `codex`、`agy`）。

## 安全問題

發現安全漏洞請私下回報，方式見 [SECURITY.md](SECURITY.md)。

## 授權

MIT

模型選單裡標示各家的圖示來自 [LobeHub Icons](https://github.com/lobehub/lobe-icons)，MIT 授權，說明在 `web/src/features/teachers/components/sourceIcon/LICENSE.txt`。商標屬於各家公司，這裡只用來標示是哪一家。
