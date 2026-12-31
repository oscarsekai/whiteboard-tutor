// 學習者自己填的指令：內容從標準輸入給，標準輸出就是結果，沒有事件紀錄。不能收圖片，也不知道它能不能上網查。
import type { Command } from '../source.ts';

export const command: Command = {
  name: '自己填的指令', efforts: [], maxChars: null,
  images: false, canSearch: false, canOpenUrls: false, wholeTurn: false, hasLog: false,
  program: ({ file }) => file,
  folders: ({ folders }) => folders,
  launch: ({ ownArgs, prompt }) => ({ args: ownArgs, stdin: prompt }),
  parser: () => (line) => ({ events: [{ type: 'text', text: `${line}\n` }] }),
};
