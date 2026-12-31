<div align="center">

# 白板家教

**想懂什麼就問，AI 老師在白板上邊講邊寫、邊畫給你看。**

[English](README.md) · 繁體中文

[看影片（47 秒）](https://cdn.jsdelivr.net/gh/oscarsekai/whiteboard-tutor@main/docs/media/demo-zh.mp4) · [開始使用](#開始使用) · [使用說明](docs/guide.zh-TW.md)

<a href="https://github.com/oscarsekai/whiteboard-tutor/actions/workflows/ci.yml"><img src="https://github.com/oscarsekai/whiteboard-tutor/actions/workflows/ci.yml/badge.svg?branch=main&event=push" alt="CI"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
<a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-24%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 24+"></a>
<a href="docs/guide.zh-TW.md#macos-與-linux"><img src="https://img.shields.io/badge/platform-macOS%20%7C%20Linux-lightgrey" alt="macOS | Linux"></a>

<img src="docs/media/demo-zh.gif" width="840" alt="老師畫出光在肥皂膜上怎麼反射，接著出一題選擇題。學習者回答後，自己打字問了另一個問題，老師再畫圖回答。">

<sub>真的上的一堂課：「肥皂泡為什麼有顏色？」，老師用的是 Claude Code。畫面有加速，等待的時間剪掉了。</sub>

</div>

白板家教在你自己的電腦上跑，用你已經有的 AI：Claude Code、Codex、Antigravity，或模型 API、本機模型。不用另外註冊帳號。

## 上課是什麼樣子

- **邊講邊畫**：板書、圖和算式一筆一筆出現，跟老師正在講的內容同步。
- **隨時可以打斷**：打字發問、舉手，或點白板上任何一段來問。老師回答完，再接著上。
- **會確認你懂了沒**：老師邊上課邊出題，答錯了就換個方式再講一次。
- **可以自己動手試**：有些圖有滑桿和按鈕，調到哪裡看不懂，就停在那裡問。

<div align="center">
<img src="docs/media/interactive-zh.gif" width="720" alt="拉動滑桿改變肥皂膜的厚度，反射出來的顏色跟著變。">

<sub>學習者說想要一個滑桿，老師在課堂上當場做出來的。</sub>
</div>

- **三種上課目的**：「弄懂觀念」；「準備考試」先出題找出弱點；「解一道題」一次只給一個提示，不直接給答案。
- **用自己的教材**：可以附 PDF、圖片、筆記或網址。
- **選老師**：五位老師講話方式不同，有沉穩的文老師，也有愛講八卦的小道，還可以自己寫一位。
- **課留得下來**：可以從頭重播，或下載成一個 HTML 檔，用任何瀏覽器都能打開。

## 開始使用

需要 macOS 或 Linux、[Node.js](https://nodejs.org) 24 以上，和[下面表格](#可以用哪些-ai)裡的任一種 AI。Linux 還要[裝檔案鎖工具](docs/guide.zh-TW.md#macos-與-linux)。

```sh
git clone https://github.com/oscarsekai/whiteboard-tutor.git
cd whiteboard-tutor
npm install
npm start
```

瀏覽器會自動打開首頁，打上想學的東西，按箭頭就開課。老師會先查資料、寫教案，第一塊白板通常要等一到兩分鐘。

打不開時，看[啟動與關閉](docs/guide.zh-TW.md#啟動與關閉)。

## 可以用哪些 AI

| | 要準備什麼 | 看圖 | 上網查證 |
|---|---|---|---|
| [Claude Code](https://code.claude.com/docs/en/setup) | 安裝並登入 | 可以 | 可以 |
| [Codex](https://learn.chatgpt.com/docs/codex/cli) | 安裝並登入 | 可以 | 可以 |
| [Antigravity](https://antigravity.google/docs/getting-started/?tab=cli) | 安裝並登入 | 不行 | 會搜尋，但沒辦法確認來源 |
| 模型 API：Anthropic、Google、OpenAI | API key | 看模型 | 可以 |
| OpenRouter，或相容 OpenAI 的網址（例如本機模型） | key 或網址 | 看模型 | 不行 |

上課會用到你自己的額度或 API 費用。也可以接[自己填的指令](docs/guide.zh-TW.md#老師來源)。

## 你的檔案和資料

- 課程和 API key 都存在你電腦的 `~/.whiteboard-tutor/`。你打的字和附的教材，只會送到你選的 AI；有開 [AI 插圖](docs/guide.zh-TW.md#ai-插圖選用)的話，插圖的描述會送到 Google。
- 老師會上網，可能讀到想騙它的網頁。所以從首頁開的課，在你電腦上跑的 AI 會被作業系統鎖住，打不開你自己的檔案、其他課程和模型 API key。鎖不起來的話，那個 AI 就不能用。
- 白板上會標出內容有沒有上網查證、用了哪些網頁。

[檔案鎖怎麼運作、有哪些限制](docs/guide.zh-TW.md#老師碰得到哪些檔案)

## 先知道這些

- 老師講的話用文字顯示，還沒有語音。
- AI 會講錯，重要的事請自己再查證。
- Windows 沒有測過。Linux 上自動測試都有過，但用真的 agent 上課只在 macOS 試過。
- 這是給電腦用的，首頁沒辦法用手機打開。
- 也可以[直接在 AI agent 裡開課](docs/guide.zh-TW.md#從-ai-agent-開課)，但那樣沒有檔案鎖，agent 的權限就是你平常給它的。

## 開發

```sh
npm ci
npx playwright install chromium   # Linux 要連系統函式庫一起裝：npx playwright install --with-deps chromium
npm run typecheck
npm test
```

- 程式放在哪：`bin/` 啟動，`server/` 後端，`web/` 首頁與上課頁，`player/` 白板播放器，`shared/` 兩邊共用的規則，`references/` 老師的規則，`test/` 照同樣的資料夾分。每一塊的細節在 [AGENTS.md](AGENTS.md)。
- `npm test` 用假的老師和假的生圖服務，不會用到真的 AI。需要檔案鎖的測試，在沒有檔案鎖的電腦上會略過並寫出原因。
- `npm run check-teachers` 用真的 AI 檢查電腦上的三家 agent：跑一次來源測試、寫一回合，並確認它們讀不到你的個人規則與對話紀錄。**會用到你的 AI 額度。** 只檢查其中一家：`npm run check-teachers -- claude`（或 `codex`、`agy`）。

## 安全問題

發現安全漏洞請私下回報，方式見 [SECURITY.md](SECURITY.md)。

## 授權

MIT

模型選單裡標示各家的圖示來自 [LobeHub Icons](https://github.com/lobehub/lobe-icons)，MIT 授權，說明在 `web/src/features/teachers/components/sourceIcon/LICENSE.txt`。商標屬於各家公司，這裡只用來標示是哪一家。
