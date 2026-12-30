# whiteboard-tutor

本機白板家教。這是公開的 repo：不寫入人名、信箱、本機路徑、對話內容或課程資料。

- `bin/`：課堂工具的執行檔。
- `lib/`：四個模組、首頁 server 與共用規則。
  - `lib/library/`：課程庫，讀寫課程資料夾。
  - `lib/classroom/`：上課流程，收事件、檢查回合、推給白板頁。
  - `lib/player/`：把播放器打包成白板頁與單檔複習包（`page.mjs` 的合併清單）；播放器本身在 `player/`。
  - `lib/teacher/`：老師，在檔案鎖裡執行 AI。
  - `lib/home/`：首頁 server：啟動、進門鑰匙、HTTP。只轉呼叫課程庫、老師、上課流程，不放上課邏輯。
  - `lib/shared/`：server 和瀏覽器共用的規則與型別；`files.ts`（讀存檔、系統錯誤碼）只給 server 與終端機用。
- `player/`：播放器，原生 JavaScript。各檔只能用單行 `import`、行首 `export`，不能改名匯入；新檔要照相依順序加進合併清單。
  - `core.js`：組裝，只有 `createPlayer`；各塊之間由它接線，外面只用它。
  - `texts.js`：播放器自己的字，中英各一份，分白板上的（課程語言）與外圍的（介面語言）。
  - `view.js`、`layout.js`：白板區，欄位、鏡頭、縮放、拖曳、跟隨；`layout.js` 是不碰畫面的排版計算。改窄視窗的排法只動這兩個和 `player.css`。
  - `ink.js`、`interactive.js`：畫上白板的內容；互動圖的隔離框。
  - `playback.js`：播放順序、暫停、跳過、還原。
  - `dock.js`、`bars.js`、`ask.js`：底部作答面板；側欄與各個按鈕；點段落發問的選單。
  - `pen.js`、`dom.js`：不記狀態的小工具。
  - `live.js`、`review.js`：白板頁與複習包各自的外掛。
- `web/`：首頁前端，React，照 feature 分資料夾。成品在 `web/dist/<版本>/`，程式一改就會重新建置。
- `SKILL.md`、`references/`：老師的規則。
- `test/`：`npm test`。瀏覽器測試用 Playwright，生圖與老師一律用假的；首頁測試的工具在 `test/home-helpers.mjs`。

改 `player/`、`lib/` 或 `web/` 後要重開 server，重新整理網頁會拿到新舊混在一起的程式。

用語以 `GLOSSARY.md` 為準；不能更動的決定與原因在 `docs/adr/`。
