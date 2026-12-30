/** 照這台電腦的日曆隔了幾天，不是滿 24 小時才算一天；to 比較早時是負的。不丟錯。副作用：無。 */
export const daysBetween = (from: Date, to: Date): number =>
  Math.round((new Date(to).setHours(0, 0, 0, 0) - new Date(from).setHours(0, 0, 0, 0)) / 86_400_000);
