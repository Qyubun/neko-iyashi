// なつき度を担当するファイル
// 0〜100 の数で、ブラウザ（この端末）に保存しておく。ハート5個ぶん（1個 = 20）
//   撫でる：少しずつ上がる（撫でて上がるのは1日に12まで）
//   おやつ：+4  呼んで来てくれた：+1
// なつき度が高いほど、呼ぶと来やすい・よくこちらを見る・長く撫でさせてくれる

const KEY = 'neko-iyashi.bond';
const STROKE_GAIN = 0.25; // 1回撫でたぶん
const STROKE_DAILY_MAX = 12;

const today = () => new Date().toDateString();

export class Bond {
  constructor() {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {};
    this.value = saved.value ?? 20; // はじめはハート1個
    this.lastTreat = saved.lastTreat ?? 0; // 最後におやつをあげた時刻（ミリ秒）
    this.day = saved.day ?? today();
    this.strokeToday = saved.strokeToday ?? 0;
  }

  // 0〜1 に直した値（猫の気分の計算に使う）
  get ratio() {
    return this.value / 100;
  }

  // ハートの数（小数つき、0〜5）
  get hearts() {
    return this.value / 20;
  }

  // n だけ増やす。ハートが1個増えたら true を返す
  add(n) {
    const before = Math.floor(this.hearts);
    this.value = Math.min(100, this.value + n);
    this.#save();
    return Math.floor(this.hearts) > before;
  }

  // 撫でた（1日の上限まで）
  stroke() {
    if (this.day !== today()) {
      this.day = today();
      this.strokeToday = 0;
    }
    if (this.strokeToday >= STROKE_DAILY_MAX) return false;
    this.strokeToday += STROKE_GAIN;
    return this.add(STROKE_GAIN);
  }

  treated() {
    this.lastTreat = Date.now();
    return this.add(4);
  }

  #save() {
    localStorage.setItem(
      KEY,
      JSON.stringify({ value: this.value, lastTreat: this.lastTreat, day: this.day, strokeToday: this.strokeToday }),
    );
  }
}
