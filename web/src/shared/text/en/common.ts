// 好幾頁共用的字。

/** 1 用單數，其他用複數。 */
export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
export const common = {
  no_entry: 'This tab is no longer signed in. Run npm start in the terminal again.',
  network: 'Can’t reach Whiteboard Tutor. Check that it is still running in the terminal.',
  broken_file: 'A saved file can’t be read and may be damaged. The terminal running npm start shows which one.',
};
export const TUTOR_DELETED = 'This teacher has been deleted.';
