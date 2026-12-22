// なつき度と首輪を担当するファイル
//
// なつき度は猫ごとに別々で、0〜100 の数をブラウザ（この端末）に保存しておく。ハート5個ぶん（1個 = 20）
//   撫でる：少しずつ上がる（撫でて上がるのは1匹につき1日12まで）
//   おやつ：+4  呼んで来てくれた：+1
// 人なつこい猫ほど早くなつき、警戒心の強い猫はゆっくりなつく
// なつき度が高いほど、呼ぶと来やすい・よくこちらを見る・長く撫でさせてくれる
//
// 首輪をつけた猫は、この家で暮らすようになる（帰らない）

import { HOME_CAT, VISITORS } from './catLooks.js';

const KEY = 'neko-iyashi.bond';
const STROKE_GAIN = 0.25; // 1回撫でたぶん
const STROKE_DAILY_MAX = 12;
export const MAX_COLLARS = 3; // 外から来た猫のうち、首輪をつけられる数

const today = () => new Date().toDateString();
const lookOf = (id) => (id === 'home' ? HOME_CAT : VISITORS.find((v) => v.id === id));

export class Bond {
  constructor() {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? {};
    } catch {
      // 壊れていたら、はじめから
    }
    this.cats = saved.cats ?? {}; // 猫の id → { value, day, stroke }
    // 前の版（1匹ぶんだけ保存していた）から引き継ぐ
    if (!saved.cats && saved.value !== undefined) this.cats.home = { value: saved.value, day: saved.day, stroke: saved.strokeToday };
    this.lastTreat = saved.lastTreat ?? 0; // 最後におやつをあげた時刻（ミリ秒）
    this.collars = saved.collars ?? {}; // 猫の id → 首輪の色
  }

  #of(id) {
    // はじめは、うちの猫がハート1個。外の猫は、人なつこさしだいで 0.2〜0.8個
    return (this.cats[id] ??= { value: id === 'home' ? 20 : Math.round(3 + 13 * (lookOf(id)?.social ?? 0.5)), day: today(), stroke: 0 });
  }

  // 0〜1 に直した値（猫の気分の計算に使う）
  ratio(id) {
    return this.#of(id).value / 100;
  }

  // ハートの数（小数つき、0〜5）
  hearts(id) {
    return this.#of(id).value / 20;
  }

  // n だけ増やす。ハートが1個増えたら true を返す
  add(id, n) {
    const c = this.#of(id);
    const before = Math.floor(c.value / 20);
    c.value = Math.min(100, c.value + n * (id === 'home' ? 1 : 0.6 + 0.8 * (lookOf(id)?.social ?? 0.5)));
    this.#save();
    return Math.floor(c.value / 20) > before;
  }

  // 撫でた（1日の上限まで）
  stroke(id) {
    const c = this.#of(id);
    if (c.day !== today()) Object.assign(c, { day: today(), stroke: 0 });
    if (c.stroke >= STROKE_DAILY_MAX) return false;
    c.stroke += STROKE_GAIN;
    return this.add(id, STROKE_GAIN);
  }

  treated(id) {
    this.lastTreat = Date.now();
    return this.add(id, 4);
  }

  // ---- 首輪 ----
  // この家で暮らしている、外から来た猫の id
  get residents() {
    return Object.keys(this.collars).filter((id) => id !== 'home' && lookOf(id));
  }

  // 首輪をつける（color が null なら外す）。もうつけられないときは false
  setCollar(id, color) {
    if (color && !this.collars[id] && id !== 'home' && this.residents.length >= MAX_COLLARS) return false;
    if (color) this.collars[id] = color;
    else delete this.collars[id];
    this.#save();
    return true;
  }

  #save() {
    localStorage.setItem(KEY, JSON.stringify({ cats: this.cats, lastTreat: this.lastTreat, collars: this.collars }));
  }
}
