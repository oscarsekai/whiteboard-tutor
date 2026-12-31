// `x.ts?script`：那個檔單獨打包成一段立刻執行的程式，拿到的是文字（server/page/bundle.ts）。
declare module '*?script' {
  const text: string;
  export default text;
}
