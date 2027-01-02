// 好幾頁共用的字。
import { byCheckCode } from '@shared/teacher-options.ts';

/** 每一支 API 都可能遇到的錯誤碼對到的字。錯誤：無。副作用：無。 */
export const common = {
  no_entry: '這個分頁的通行證失效了，請在終端機再執行一次 npm start。',
  network: '連不到白板家教，請確認終端機裡的程式還在跑。',
  broken_file: '存檔讀不出來，可能壞了。執行 npm start 的終端機裡寫了是哪一個檔。',
};
const agentTrouble = {
  login: '老師用的程式還沒登入，或登入過期了。請在終端機登入後再試一次。',
  quota: '老師用的帳號額度用完了。',
  model: '老師用的模型現在不能用。',
  network: '老師連不到網路。',
};
/** 老師用的程式（agent）或模型服務（api）沒登入、額度用完、型號不能用、連不上。錯誤：無。副作用：無。 */
export const teacherTrouble = {
  agent: agentTrouble,
  api: {
    ...agentTrouble,
    login: 'API key 不對，或沒有權限。請到老師設定重新填。',
    network: '連不到這個模型服務，請確認網址，以及服務有沒有在跑。',
  },
};
/** 因為上面的原因測不成看不看得懂圖，照 server 的錯誤碼。錯誤：無。副作用：無。 */
export const notChecked = byCheckCode(teacherTrouble);
/** 選的自訂老師已經不在了。錯誤：無。副作用：無。 */
export const TUTOR_DELETED = '這位老師已經刪掉了。';
