// 好幾頁共用的字。
import { byCheckCode } from '@shared/teacher-options.ts';

/** 數量加單位：1 用單數，其他用複數。錯誤：無。副作用：無。 */
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
/** 每一支 API 都可能遇到的錯誤碼對到的字。錯誤：無。副作用：無。 */
export const common = {
  no_entry: 'This tab is no longer signed in. Run npm start in the terminal again.',
  network: 'Can’t reach Whiteboard Tutor. Check that it is still running in the terminal.',
  broken_file: 'A saved file can’t be read and may be damaged. The terminal running npm start shows which one.',
};
const agentTrouble = {
  login: 'The program your teacher runs on isn’t signed in, or the sign-in expired. Sign in from the terminal, then try again.',
  quota: 'The account your teacher uses is out of quota.',
  model: 'The model your teacher uses isn’t available right now.',
  network: 'Your teacher can’t reach the internet.',
};
/** 老師用的程式（agent）或模型服務（api）沒登入、額度用完、型號不能用、連不上。錯誤：無。副作用：無。 */
export const teacherTrouble = {
  agent: agentTrouble,
  api: {
    ...agentTrouble,
    login: 'The API key is wrong or has no access. Enter it again in teacher settings.',
    network: 'Can’t reach this model service. Check the address, and that the service is running.',
  },
};
/** 因為上面的原因測不成看不看得懂圖，照 server 的錯誤碼。錯誤：無。副作用：無。 */
export const notChecked = byCheckCode(teacherTrouble);
/** 選的自訂老師已經不在了。錯誤：無。副作用：無。 */
export const TUTOR_DELETED = 'This teacher has been deleted.';
