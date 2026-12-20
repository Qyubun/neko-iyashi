// ゲーム内の「今の時刻」を返すファイル
// 基本は現実の時刻そのもの。
// 確認用に URL の最後に ?hour=21 のように付けると、その時刻から始めて試せる（分・秒は現実と同じく進む）

const params = new URLSearchParams(location.search);
const forcedHour = params.has('hour') ? Number(params.get('hour')) : null;

export function getNow() {
  const d = new Date();
  if (forcedHour !== null && !Number.isNaN(forcedHour)) {
    d.setHours(Math.floor(forcedHour), Math.round((forcedHour % 1) * 60) + d.getMinutes() % 60);
  }
  return d;
}

// 0〜24 の小数で今の時刻（例 13:30 → 13.5）
export function getHour(d = getNow()) {
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}
