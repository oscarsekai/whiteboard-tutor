import { TUTOR_LIMITS } from '@shared/rules.ts';
import { common, TUTOR_DELETED } from './common.ts';

const TUTORS_BROKEN = '自訂老師的清單檔讀不出來，現在不能新增、修改、刪除。';
const saveTutor = {
  invalid: '有欄位填得不對，請檢查名字、怎麼講話和顏色。',
  name_taken: '這個名字用過了，換一個。',
  tutor_limit: `自訂老師滿 ${TUTOR_LIMITS.count} 位了，先刪掉一位再新增。`,
  not_found: TUTOR_DELETED,
  tutors_broken: TUTORS_BROKEN,
  not_saved: '沒存成，原本的清單沒有變。請再試一次。',
  ...common,
};

/** 自訂老師的中文字。錯誤：無。副作用：無。 */
export const tutors = {
  newTitle: '自訂老師', editTitle: (name: string) => `修改${name}`, someone: '老師', thisOne: '這位老師', broken: TUTORS_BROKEN,
  name: '名字',
  nameExample: '例如：阿嬤',
  color: '頭像顏色',
  colors: { '#f3c9c0': '珊瑚', '#f6dc9a': '黃', '#cfe3b4': '綠', '#bfe0e6': '水藍', '#cbd3f0': '藍', '#e2cdea': '紫' },
  how: '怎麼講話', howHint: '用你自己的話寫，像誰、用什麼舉例、講快還是講慢', stuck: '不知道怎麼寫？',
  /** 不知道怎麼寫時，按了就填進表單的範例。 */
  examples: [
    { name: '阿嬤', how: '像阿嬤在跟孫子聊天，用買菜、煮飯舉例，講慢一點，常常問我聽懂了沒' },
    { name: '球評', how: '像棒球球評，把每一步講成一個打席，關鍵的地方要有緊張感' },
    { name: '學長', how: '像大我兩屆的學長，直接講重點，順便說他當年哪裡搞錯過' },
  ],
  topic: '題目固定是「為什麼名人一發文，社群網站就塞住」。', trying: '正在想怎麼講…通常要等幾秒到二十幾秒。',
  tryStart: '試講一句', tryAgain: '再試講一次', tryRestart: '重新試講', costs: '會用一次你選的 AI', costsLesson: '會用一次這堂課的 AI', saveAnyway: '先存也可以。',
  note: '只會改講話方式。查證、答案對錯、考題什麼時候公開，都跟其他老師一樣。', saveNew: '存起來，用這位', save: '存起來', remove: '刪除這位老師',
  confirm: (name: string) => `要刪掉${name}嗎？上過的課都還在，之後換文老師講。`, removeYes: '刪掉', removeNo: '留著',
  saveProblem: saveTutor, saveDefault: '沒存成，請再試一次。', deletedForm: `${TUTOR_DELETED}要再加一位的話，再按一次存。`,
  removeProblem: { ...saveTutor, not_saved: '沒刪成，請再試一次。' }, removeDefault: '沒刪成，請再試一次。',
  trialProblem: {
    replaced: '換成別的試講了。',
    no_teacher: '現在沒辦法試講。',
    check_failed: '檢查 AI 時沒有通過，沒辦法試講。到老師設定測試，看是哪一步沒過。',
    timeout: '講太久了，已經停掉。',
    failed: 'AI 沒有講完。',
    not_found: '找不到這堂課，沒辦法試講。', invalid: '怎麼講話或名字太長、或是空白的。', ...common,
  },
  trialDefault: '沒講成，請再試一次。',
};
