// 推送的傳送方式：一條一直開著的回應，陸續寫進一則則訊息。推什麼由兩個入口各自決定。

const PING_MS = 15_000;
/** 斷線後瀏覽器多久重連。 */
const RETRY_MS = 1000;

/** id 是斷線重連時瀏覽器會帶回來的位置。 */
export interface Message { event?: string; data: unknown; id?: number }

const textOf = ({ event, data, id }: Message): string =>
  `${event === undefined ? '' : `event: ${event}\n`}data: ${JSON.stringify(data)}\n${id === undefined ? '' : `id: ${id}\n`}\n`;

/** 開始推送；write 把文字寫進回應。連線斷了或不再推時要呼叫 close，不然會一直送保持連線的訊息。 */
export function openStream<T>(write: (text: string) => T) {
  write(`retry: ${RETRY_MS}\n\n`);
  const ping = setInterval(() => { write(': ping\n\n'); }, PING_MS);
  return {
    send: (m: Message): T => write(textOf(m)),
    close: (): void => clearInterval(ping),
  };
}
export type Stream<T = unknown> = ReturnType<typeof openStream<T>>;
