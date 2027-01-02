// 播放器自己的字，中英各一份；白板頁、首頁的上課頁、複習包共用。老師寫的內容與共用規則裡的字不在這裡。
// lesson 是白板上的字，跟著課程的語言；frame 是外圍的側欄與提示，跟著介面的語言。
import type { Language } from '../shared/rules.ts';

const zh = {
  lesson: {
    zoomOut: '縮小', zoomIn: '放大', auto: '自動', manual: '手動', plan: '教案', planMissing: '教案還沒寫好', close: '關閉',
    showAll: '全部顯示', end: '結束課程', pause: '暫停', resume: '繼續', raise: '舉手', follow: '跟我來',
    tutor: '換老師', tutorHint: '上課中隨時能換，下一回合生效', edit: '修改', addTutor: '＋ 自訂老師',
    ask: '提問', itemAsks: ['解釋一下', '再簡單一點', '舉個例子'], thisNote: '這一塊', thisFigure: '這張圖',
    makingWidget: '正在做互動圖…', widgetFailed: (caption: string) => `${caption}（互動圖沒做成，先看靜態圖）`,
    askTeacher: '問老師', widgetHint: '調到哪裡看不懂，就停在那裡問', askState: '解釋一下現在這個狀態',
    drawing: '正在為你畫圖…', pictureFailed: '插圖沒畫成', roughFailed: '手繪版沒畫成，先看原圖',
    message: '輸入訊息', upload: '上傳檔案', pasteUrl: '貼網址', urlHint: '貼上網址（http:// 或 https://）', send: '交給老師', cancel: '取消',
    attached: (state: string) => `附上：${state}`, detach: '不附上',
    seconds: (n: number) => `約 ${n} 秒`, almost: '快好了', given: (name: string) => `已交給老師：${name}`,
  },
  frame: {
    fold: '收起', unfold: '打開對話框', backToQuestion: '回到題目',
    side: '側欄', openSide: '打開側欄', closeSide: '收起側欄', withWarning: (label: string, warning: string) => `${label}：${warning}`,
    boards: '這堂課的白板', lesson: '這堂課',
    notChecked: '這堂課沒有上網查證', partlyChecked: '部分內容沒有上網查證', sources: (n: number) => `查證來源 ${n}`,
    lost: '連線中斷，重新連線中…', failed: '送出失敗，請再試一次',
  },
};
type Texts = typeof zh;

const en: Texts = {
  lesson: {
    zoomOut: 'Zoom out', zoomIn: 'Zoom in', auto: 'Auto', manual: 'Manual', plan: 'Lesson plan',
    planMissing: 'The lesson plan isn’t ready yet', close: 'Close', showAll: 'Show all', end: 'End class',
    pause: 'Pause', resume: 'Resume', raise: 'Raise hand', follow: 'Follow the teacher',
    tutor: 'Change teacher', tutorHint: 'Change any time; it takes effect next turn', edit: 'Edit', addTutor: '+ Create a teacher',
    ask: 'Ask', itemAsks: ['Explain this', 'Make it simpler', 'Give an example'], thisNote: 'this part', thisFigure: 'this picture',
    makingWidget: 'Making an interactive figure…',
    widgetFailed: (caption) => `${caption} (the interactive version didn’t work; here is a still picture)`,
    askTeacher: 'Ask the teacher', widgetHint: 'Lost? Stop right there and ask', askState: 'Explain what is happening here',
    drawing: 'Drawing a picture for you…', pictureFailed: 'The picture couldn’t be drawn',
    roughFailed: 'The hand-drawn version didn’t work; here is the original',
    message: 'Type a message', upload: 'Upload a file', pasteUrl: 'Paste a link', urlHint: 'Paste a link (http:// or https://)',
    send: 'Give it to the teacher', cancel: 'Cancel', attached: (state) => `Attached: ${state}`, detach: 'Don’t attach',
    seconds: (n) => `About ${n} ${n === 1 ? 'second' : 'seconds'}`, almost: 'Almost there',
    given: (name) => `Given to the teacher: ${name}`,
  },
  frame: {
    fold: 'Hide', unfold: 'Open the message box', backToQuestion: 'Back to the question',
    side: 'Sidebar', openSide: 'Open sidebar', closeSide: 'Close sidebar', withWarning: (label, warning) => `${label}: ${warning}`,
    boards: 'Boards in this lesson', lesson: 'This lesson',
    notChecked: 'Not checked online', partlyChecked: 'Partly checked online', sources: (n) => `Sources: ${n}`,
    lost: 'Connection lost. Reconnecting…', failed: 'That didn’t send. Please try again.',
  },
};
const TEXTS: Record<Language, Texts> = { 'zh-Hant': zh, en };

export type LessonWords = Texts['lesson'];
export type FrameWords = Texts['frame'];
/** 白板上的字。 */
export const lessonWords = (language: Language): LessonWords => TEXTS[language].lesson;
/** 外圍的側欄與提示的字。 */
export const frameWords = (language: Language): FrameWords => TEXTS[language].frame;
