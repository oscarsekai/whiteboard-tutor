# whiteboard-tutor

本機白板家教。這是公開的 repo：不寫入人名、信箱、本機路徑、對話內容或課程資料。

- `bin/`：課堂工具的執行檔。
- `server/`：後端。
  - `server/files/`：不分哪一種檔的工具：讀自己的存檔、原子寫入、寫入鎖、程序還在不在與什麼時候開始的。
  - `server/library/`：課程庫，只有它能碰課程資料夾；教材、插圖檔、自訂老師、偏好設定、終端機白板 server 的登記也在這裡。
  - `server/classroom/`：上課流程；`index.ts` 只把下面幾塊接起來。
    - `queue.ts`：排隊，同時最多兩堂在寫、同一堂課一次只做一件事。
    - `run/`：執行一次，把一堂課往前寫一步。逾時、檢查 AI、補教案、重寫只看這裡，對外只給進度與一個結果。
    - `push.ts`、`snapshot.ts`：推送，開著的網頁看到的課程狀態、新指令、插圖。
    - `actions/`：課程動作（開課、發問、附教材、換 AI、接手…）。課程狀態怎麼變在這裡決定；例外是終端機那邊寫的課，讀出來時由 `server/library/catch-up.ts` 補上進度。
    - `readable.ts`：AI 能不能帶這些教材的判斷表；`slow-check.ts`：要等幾分鐘的看圖測試。
    - 其他是終端機的事件與回合、生圖。
  - `server/teacher/`：老師，在檔案鎖裡執行 AI。
    - `sources/`：九種老師來源，一種一個資料夾，`index.ts` 是對照表；agent 與指令要寫哪些東西看 `source.ts`，模型 API 看 `common/api-adapter.ts`。只宣告，不能自己啟動程式或碰檔案鎖；SDK 只能在檔名含 `adapter` 的檔用。
    - `traits.ts` 查一個來源能做什麼；`programs.ts` 找程式、`folders.ts` 檢查位置、`local.ts` 在鎖裡執行（啟動與停掉程序在 `locked-process.ts`）、`api-adapter.ts` 呼叫模型 API、`lock/` 是檔案鎖。
    - `saved-sources.ts` 是設定檔，`draft.ts` 檢查學習者填的，`fingerprint.ts` 是設定摘要：算法與欄位順序不能改，改了每個人測過的 AI 都要重測。
    - `check.ts` 測一個來源，`check-result.ts` 看懂測試的結果，`prompt.ts` 組送給 AI 的文字。
  - `server/page/`：用 Vite 把首頁、終端機白板頁、複習包一次打包好（`bundle.ts`），決定成品放哪裡、留幾版（`build.ts`），組成網頁（`page.ts`）；字型、內容安全限制也在這裡。播放器本身在 `player/`。
  - `server/review/`：單檔複習包。
  - `server/http/`：首頁與終端機共用的來源檢查、推送的傳送方式、送檔案。
  - `server/home/`：首頁 server：啟動、進門鑰匙、HTTP（`app.ts` 照順序接起來）。只轉呼叫課程庫、老師、上課流程，不放上課邏輯。
  - `server/terminal/`：終端機上課的白板 server。
- `shared/`：server 和瀏覽器共用的規則與型別，不能用 Node 的功能。
  - `shared/board/`：白板指令與教案的規則，都是純函式；檢查程式語法要用 Node，由 `server/classroom/syntax.ts` 傳進去。函數圖的算式與座標在 `shared/board/plot/`。
    - `shared/board/figures/`：四種圖的檢查，一種一個資料夾，`index.ts` 是對照表；要寫哪些東西看 `figure.ts`。每種圖都一樣的檢查在 `show.ts`。
  - `shared/schemas/`：外面進來的資料的格式（Zod），型別從這裡產生。`web/`、`player/` 只能拿型別。
- `player/`：播放器，不用 React。外面只用 `core.ts` 的 `createPlayer`，參數與回傳寫在 `types.ts`。
  - `core.ts`：組裝，各塊之間由它接線；`keys.ts` 是按鍵。
  - `texts.ts`：播放器自己的字，中英各一份，分白板上的（課程語言）與外圍的（介面語言）。
  - `view/`：白板區，欄位、鏡頭、縮放、拖曳、跟隨、點段落發問；`layout.ts` 是不碰畫面的排版計算。改窄視窗的白板排法只動 `layout.ts`、`sheets.ts` 和 `board.css`；手機寬度的按鈕與面板在 `small.css`、`side/`。
    - `svg.ts` 清理老師寫的 SVG、`frame/` 是互動圖的隔離框：每一種圖都要經過這兩個，不能自己放。`frame/runtime.ts` 在框裡執行，用 `?script` 單獨打包成一段文字。
  - `ink/`：畫上白板的內容，板書、標記、白板筆；畫過什麼記在 `index.ts`，圖由 `figures.ts` 照對照表交給那一種。
  - `figures/`：四種圖的畫法與樣式，一種一個資料夾，`index.ts` 是對照表；要寫哪些東西看 `figure.ts`，放 SVG 只能用 `tools.ts`。
  - `playback/`：播放順序、暫停、跳過、還原。
  - `dock/`：底部作答面板。
  - `side/`：側欄、縮放與速度等按鈕、教案、舉手、換老師。
  - `dom.ts`：不記狀態的小工具。
  - 樣式跟著各資料夾放，順序就是誰蓋過誰：網頁最先引用 `styles.ts`，它依序放 `player.css`、每種圖自己的樣式、`after-figures.css`。
- `web/`：首頁前端，React。成品在 `web/dist/<版本>/`（專案不能寫時在課程資料的 `pages/`），程式一改就會重新打包。
  - `src/features/`：一個功能一個資料夾，彼此不引用，由 `src/routes.tsx` 接上：`home/` 首頁、`classroom/` 上課頁、`teachers/` 老師設定與換模型、`tutors/` 自訂老師。
  - `src/shared/`：幾個功能共用的元件與規則；畫面上的字在 `text/`，中英各一個資料夾，一頁一個檔。
  - `src/boards/`：終端機白板頁與複習包的入口，不用 React。
- `SKILL.md`、`references/`：老師的規則。
- `test/`：`npm test`。照受測的資料夾放，檔名說測什麼；最外層只放共用的工具。瀏覽器測試用 Playwright，生圖與老師一律用假的。
  - 開首頁、送請求、開網頁用 `home-helpers.mjs`，假老師是 `fake-teacher.mjs`，假的模型服務是 `fake-model.mjs`，終端機的子命令與等待用 `helpers.mjs`、白板頁用 `browser.mjs`。
  - 「執行一次」用記憶體裡的假 AI 測（`classroom/run-once.test.mjs`）。

改 `player/`、`server/`、`shared/` 或 `web/` 後要重開 server：開著的 server 一直用啟動時那一版的成品，重新整理網頁看到的還是舊的。

## 加一種圖

1. `shared/board/figures/<種類>/index.ts` 寫檢查，`player/figures/<種類>/index.ts` 寫畫法；自己的樣式由畫法 `import`。
2. 兩張對照表 `figures/index.ts` 各補一項，順序要一樣。
3. 在 `references/whiteboard-dsl.md` 替老師補一段規則。

其他檔不用改；`test/player/figures/add-a-figure.test.mjs` 照這樣加了一種，可以當範例。圖上要顯示自己的字時，中英文寫在 `player/texts.ts`。

## 加一種老師來源

相容 OpenAI 的 API：

1. `shared/providers.ts` 補一行名稱與思考強度。
2. `server/teacher/sources/<代號>/index.ts` 寫官方網址，連線用 `server/teacher/sources/common/compatible-adapter.ts`，照 `openrouter/` 寫。
3. 對照表 `sources/index.ts` 補一項。

電腦上的 agent：

1. `server/teacher/sources/<代號>/index.ts` 寫怎麼啟動、輸出怎麼讀、登入要開放哪些檔。讀檔、寫檔、跑指令、帳號上的外掛都要在啟動參數關掉。
2. 對照表 `sources/index.ts` 補一項；順序決定沒選過時用哪一家。
3. 要圖示、安裝說明的話在 `web/src/features/teachers/` 補；不補就顯示名稱的第一個字。

`test/teacher/add-a-source.test.mjs` 照這樣各加了一種，可以當範例。

## 容易踩到的地方

- 首頁的 cookie 只能看課程；改資料和 `/api/teachers*` 還要帶網頁權杖（標頭 `x-whiteboard-page`，每次啟動換新）。寫腳本直接打 API 時要兩個都帶。
- 送給學習者的教案一律經過 `learnerBlueprint`，停下來的原因經過 `withoutAnswer`；繞過去會讓學習者在下課前看到答案。
- 會停掉或重新叫老師的動作要包在 `queue.ts` 的 `inOrder` 裡。要等幾分鐘的檢查不能放進去，會擋住發問和結束；上課中一律走 `slow-check.ts` 的 `during`：排隊內先查、排隊外等、回到排隊內再查一次才寫入。唯一的例外是附教材等到一半換了另一位 AI，用 `againInOrder` 在排隊內再測一次。
- 改課程的教案、指令、事件、課程資料只有兩種方式：網頁用課程庫的 `write`，終端機用 `server/library/writes.ts` 的 `terminalWrite`（子命令用 `terminalWriteSync`）。要先查什麼、怎麼拿寫入鎖都包在裡面，拿到的 `LessonWriter` 才能改檔案。`writeAnyway` 不查終端機，只給它的說明列的那幾件事用。網頁上課的狀態（`library.update`）與插圖不拿鎖，各只有一個程序會寫。
- 讀自己的存檔用 `server/files/index.ts` 的 `readSaved`，格式在 `shared/schemas/`；檢查過仍用原本那份資料，不認得的欄位要留著。
  例外是偏好設定、還沒開課的教材與三種程序登記（首頁、白板 server、老師程序）：它們自己讀，壞掉就當成沒有，不讓一個小檔擋住整個首頁。
- agent 帳號上接的外掛在別的地方執行，檔案鎖管不到，要在啟動參數關掉（`server/teacher/sources/codex/index.ts`）。換新版 agent 或加新的一家時，用 `npm run check-teachers` 跑真的，並請它列出手上所有工具名稱核對。
- 播放器角落的選單或按鈕要避開底部作答面板時，用 `view/index.ts` 的 `clearDock`，不要另外算位置。
- README 的影片連到 jsDelivr，因為 GitHub 的檔案頁播不了；換影片後，那邊的快取要過一陣子才會更新。

誰能引用誰、每檔最多 300 行、每行最多 140 字元、`server`／`shared`／`player`／`bin` 只放 TypeScript（例外列在 `test/structure/rules.mjs`）而且不用 `any`，還有這些文件提到的檔案要存在，都由 `test/structure/` 擋。

寫測試或改測試前先看 `docs/testing.md`。

用語以 `GLOSSARY.md` 為準；不能更動的決定與原因在 `docs/adr/`。
