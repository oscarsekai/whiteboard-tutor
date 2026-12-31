// 好幾頁共用的字。

/** 數量加單位：1 用單數，其他用複數。錯誤：無。副作用：無。 */
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
/** 每一支 API 都可能遇到的錯誤碼對到的字。錯誤：無。副作用：無。 */
export const common = {
  no_entry: 'This tab is no longer signed in. Run npm start in the terminal again.',
  network: 'Can’t reach Whiteboard Tutor. Check that it is still running in the terminal.',
  broken_file: 'A saved file can’t be read and may be damaged. The terminal running npm start shows which one.',
};
/** 選的自訂老師已經不在了。錯誤：無。副作用：無。 */
export const TUTOR_DELETED = 'This teacher has been deleted.';
