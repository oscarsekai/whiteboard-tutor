# whiteboard-tutor

**學習者**：上課的人，也是在這台電腦上執行本專案的人。

**老師**：上課時講話的那個人物，例如文老師、偵探。只決定口吻，不決定內容由誰寫。

**AI**：實際寫教案與回合的程式，例如電腦上的 agent 或模型 API。畫面上的「老師設定」「檢查老師」與程式裡的 `teacher` 指的是它，沿用現有文字。

**自訂老師**：學習者自己寫名字和講話方式的老師，只在首頁與網頁上課時能用。

**老師來源**：AI 從哪裡來：電腦上的 agent、自己填的指令，或模型 API。

**口吻**：老師講話的方式，由選的老師決定，跟老師來源無關。

**白板課**：一堂課，一個資料夾，裡面的檔案是唯一正本。

**回合**：AI 一次送出的一批白板指令。

**逐步講解**：老師對著一張圖說一句、圖動一步，也叫邊畫邊講；結構圖是畫下一層，互動圖是老師調數值。指令裡是 `walk`。

**備課**：從按下「開始上課」到第一回合第一條指令出現之間的階段。

**教材**：學習者主動附上的檔案或網址。

**檔案鎖**：作業系統層級的限制，讓本機執行的 AI 讀寫不到沒開放的檔案。不是排隊用的鎖，那是寫入鎖。

**寫入鎖**：防止兩個程式同時改同一個資料夾的鎖，用在課程資料夾與首頁啟動時的登記。跟限制 AI 的檔案鎖無關。

**目的**：學習者開課時選的：弄懂觀念、準備考試、解一道題。「解一道題的課」簡稱解題課。程式裡是課程的模式：`topic`、`exam`、`homework`。

**補充問題**：選了準備考試或解一道題時多問的一題，可以不答；答案是 `detail`。

**接手**：學習者把正在終端機上的白板課改到網頁上；之後終端機不能再寫這堂課。

**最近刪除**：刪掉的白板課放的地方，可以移回，或確認後永久刪除；不會自動清空。
_避免_：垃圾桶、回收桶

## 中英對照

畫面上的英文固定用這些字；同一個東西不換別的說法。引號裡是畫面上的原文。

| 中文 | 英文 | 說明 |
|---|---|---|
| 老師 | teacher | 程式裡的 `tutor`；畫面上不用 tutor，只有產品名 Whiteboard Tutor 例外 |
| 文老師 | Professor Wen | |
| AI | AI | 「老師設定」是 "Teacher settings"，沿用中文的說法 |
| 自訂老師 | "Create a teacher"、"Your own" | 前者是按鈕，後者是標在老師旁邊的字 |
| 老師來源 | AI source，簡稱 source | |
| 電腦上的 agent／自己填的指令／模型 API | "Agent on this computer"／"Your own command"／"Model API" | |
| 口吻 | "How they talk" | 句子裡寫 way of talking |
| 試講 | sample | |
| 檢查老師 | check | 系統自己做的 |
| 測試（老師設定） | test | 學習者按的 |
| 白板課 | lesson | 一堂課這個東西 |
| 上課 | class | 上課這件事："Start class"、"Continue class"、"End class" |
| 回合 | turn | |
| 備課 | preparing | |
| 教案 | lesson plan | |
| 白板 | board | |
| 重點整理 | summary | 下課時老師寫在白板上的 |
| 複習包 | review | |
| 從頭重播 | "Replay from start" | |
| 教材 | materials | |
| 附上、匯入教材 | attach | 上課中的兩個按鈕是 "Upload a file"、"Paste a link" |
| 圖片、插圖 | picture | 只有列檔案格式時寫 images |
| 互動圖 | interactive figure | |
| 檔案鎖 | file lock | |
| 弄懂觀念／準備考試／解一道題 | "Understand"／"Exam prep"／"Solve a problem" | 三種目的 |
| 接手 | take over | 換老師的「下一回合換某位講」也用 takes over |
| 最近刪除 | "Recently deleted" | |
| 永久刪除 | "Delete forever" | |
| 舉手 | "Raise hand" | |
| 換老師（白板上，換講話的人物） | "Change teacher" | |
| 換老師（換 AI 來源） | "Change AI" | 句子裡寫 change the AI、pick another AI |
| 沒有上網查證 | "Not checked online" | |
