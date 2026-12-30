// 複習外掛：讀內嵌在檔案裡的指令，從第一回合開始播。不連任何 server。
(() => {
  // 要在程式剛開始執行時讀，之後就拿不到了
  const { nonce } = document.currentScript;
  const data = JSON.parse(document.getElementById('wb-data').textContent);
  const titles = new Map(); // 白板名稱 → 標題
  for (const c of data.commands ?? []) {
    if (c.board && (!titles.has(c.board) || c.title)) titles.set(c.board, c.title ?? c.board);
  }
  const player = createPlayer({
    mode: 'review',
    language: data.head?.language,
    frameNonce: nonce,
    boardList: [...titles].map(([board, title]) => ({ board, title })),
    chosen: data.chosen ?? {},
    wrote: data.wrote ?? {},
    assets: data.assets ?? {},
    webCheck: data.webCheck ?? null,
    loadBlueprint: async () => data.blueprint ?? null,
    onTocJump: (board) => player.fastForwardTo(board),
    // 播到結尾就是下課了：拿掉暫停鈕
    onIdle: () => player.setEnded(true),
  });
  player.enqueue(data.commands ?? []);
})();
