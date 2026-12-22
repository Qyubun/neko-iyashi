// 猫の「心」：欲求・時間帯・記憶から、次にしたいことの強さを決めるファイル
//
// 欲求（0〜1）は時間とともに増え、それをすると減る
//   sleepy 眠い / hungry おなかがすいた / thirsty のどが渇いた / dirty 毛づくろいしたい
//   playful 遊びたい / lonely かまってほしい / claws 爪をとぎたい / curious 見て回りたい
// 同じ行動や同じ場所は、しばらく選ばれにくくなる（memory）
//
// 参考にした研究（README に出典あり）
//   ・家の猫がよく動くのは朝と夜の2回。真夜中と午後おそくは静か
//   ・1日の大半は休んでいて、毛づくろいは食後や、くつろいだときに多い
//   ・狩りのあとは「食べる → 毛づくろい → 眠る」と続きやすい

const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const rand = (a, b) => a + Math.random() * (b - a);

// 1日の活発さ（0〜1）。表のあいだの時刻は、なめらかにつなぐ
const ACTIVITY = [[0, 0.35], [2, 0.12], [4, 0.45], [5.5, 1], [7.5, 0.8], [10, 0.7], [12.5, 0.4], [15, 0.28], [17, 0.35], [19, 0.55], [21, 0.95], [23, 0.7], [24, 0.35]];
export function activity(hour) {
  for (let i = 1; i < ACTIVITY.length; i++) {
    const [h1, a1] = ACTIVITY[i];
    if (hour > h1) continue;
    const [h0, a0] = ACTIVITY[i - 1];
    return a0 + ((a1 - a0) * (hour - h0)) / (h1 - h0);
  }
  return 0.35;
}
export const isNight = (h) => h >= 21 || h < 5;
export const isDaytime = (h) => h >= 8 && h < 16;

// 1秒ごとに増える量（起きているとき）
const GROW = { sleepy: 1 / 420, hungry: 1 / 900, thirsty: 1 / 700, dirty: 1 / 300, playful: 1 / 260, lonely: 1 / 240, claws: 1 / 420, curious: 1 / 150 };
// していると1秒ごとに減る量
const EASE = {
  sleep: { sleepy: 1 / 130 }, lie: { sleepy: 1 / 500 }, heso: { sleepy: 1 / 220 }, belly: { lonely: 1 / 25 }, knead: { lonely: 1 / 60 }, rub: { lonely: 1 / 30 }, meal: { hungry: 1 / 9 }, eat: { hungry: 1 / 9 }, drink: { thirsty: 1 / 7 },
  groom: { dirty: 1 / 16 }, lick: { dirty: 1 / 18 }, play: { playful: 1 / 45, curious: 1 / 60 }, zoom: { playful: 1 / 14, curious: 1 / 20 },
  scratch: { claws: 1 / 6 }, camera: { lonely: 1 / 22 }, social: { lonely: 1 / 30, playful: 1 / 60 }, walk: { curious: 1 / 25 }, sniff: { curious: 1 / 10 },
};

export class Mind {
  // nature … 性格（catLooks.js の bold, playful, lazy, social, vocal）
  constructor(nature = {}) {
    this.nature = { bold: 0.6, playful: 0.6, lazy: 0.4, social: 0.6, vocal: 0.5, ...nature };
    this.need = {};
    for (const k of Object.keys(GROW)) this.need[k] = rand(0.15, 0.75); // はじめの気分は毎回ちがう
    this.memory = []; // 最近したこと { key, at }
    this.time = 0;
    this.followUp = null; // 続けてしたくなっていること（食後の毛づくろいなど）
  }

  // doing … 今している行動の名前
  update(dt, doing, hour) {
    this.time += dt;
    const act = activity(hour);
    const n = this.nature;
    const speed = { sleepy: 1.7 - 1.4 * act + 0.6 * n.lazy, playful: (0.3 + act) * (0.4 + 1.2 * n.playful), lonely: 0.3 + 1.2 * n.social, curious: 0.4 + act };
    for (const k in GROW) {
      const grow = doing === 'sleep' && k !== 'hungry' && k !== 'thirsty' ? 0.3 : 1; // 寝ているあいだは、ほかの欲求はゆっくり
      if (!(EASE[doing]?.[k])) this.need[k] = clamp01(this.need[k] + GROW[k] * (speed[k] ?? 1) * grow * dt);
    }
    const ease = EASE[doing];
    for (const k in ease) this.need[k] = clamp01(this.need[k] - ease[k] * dt);
  }

  // したことを覚える（key は 'sit' のような行動や、'at:sofa' のような場所）
  remember(...keys) {
    for (const key of keys) this.memory.push({ key, at: this.time });
    if (this.memory.length > 40) this.memory.splice(0, this.memory.length - 40);
  }

  // 最近したばかりなら小さくなる倍率（0.05〜1）。seconds で元に戻る
  fresh(key, seconds = 240) {
    let f = 1;
    for (const m of this.memory) {
      if (m.key !== key) continue;
      const k = clamp01((this.time - m.at) / seconds);
      f *= 0.05 + 0.95 * k * k;
    }
    return Math.max(f, 0.003);
  }

  // 欲求の強さ → 選ばれやすさ。強くなるほど急に大きくなる
  pull(k) {
    return 0.08 + 3 * this.need[k] ** 2;
  }

  // 機嫌（画面の確認用と、しっぽや鳴き方に使う）
  get mood() {
    const n = this.need;
    if (n.sleepy > 0.75) return 'ねむい';
    const top = Object.entries(n).filter(([k]) => k !== 'sleepy').sort((a, b) => b[1] - a[1])[0];
    if (top[1] < 0.45) return 'ごきげん';
    return { hungry: 'はらぺこ', thirsty: 'のどが渇いた', dirty: 'きれいにしたい', playful: '遊びたい', lonely: 'かまってほしい', claws: 'うずうず', curious: '探検したい' }[top[0]];
  }
}

// [{ w, ... }] から、重み w に応じて1つ選ぶ
export function pick(list) {
  const total = list.reduce((s, c) => s + c.w, 0);
  let r = Math.random() * total;
  for (const c of list) if ((r -= c.w) <= 0) return c;
  return list[list.length - 1];
}
