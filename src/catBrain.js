// 猫の「気分」を決めるファイル（行動の切り替え＝状態マシン）
//
// 猫はいつも次のどれか1つの状態にいる
//   idle(待機) / walk(歩く) / sit(座る) / sleep(寝る) / groom(毛づくろい) / sniff(においを嗅ぐ)
// 状態ごとに「続く時間」があり、時間が来たら確率表から次の状態を選ぶ
// 歩くときは、部屋の中と庭のどちらへ行くかも決める（開いた窓を通って出入りする）
// ときどき箱・家具・塀の上などへジャンプで乗り（perches）、上でくつろいでから飛び降りる
// 呼ばれたら（気分となつき度しだいで）カメラの前へ来る。おやつを置くと食べに来る
// 撫でられているあいだはその場にとどまるが、長く撫でられすぎると満足して離れていく
// ときどき床のおもちゃで遊ぶ（遊び方は catPlay.js）。「遊ぶ」ボタンのねこじゃらしにも反応する
// 見た目の動かし方は cat.js に任せ、ここでは「何をするか」「どこへ行くか」だけを決める

import * as THREE from 'three';
import { CatPlay } from './catPlay.js';

// 各状態の長さ（秒）：[最短, 最長]
const DURATION = {
  idle: [3, 7],
  sit: [6, 14],
  sleep: [20, 45],
  groom: [6, 12],
  sniff: [4, 9],
  eat: [9, 12],
  scratch: [5, 9],
  drink: [6, 10],
};

// 次の行動の確率（重み）。数字が大きいほど選ばれやすい
const NEXT = {
  idle: { walk: 5, sit: 2, groom: 2, sleep: 1, sniff: 1, play: 2.6 },
  walk: { idle: 3, sit: 4, groom: 1, sleep: 2, sniff: 2, play: 2.2 },
  sit: { idle: 2, walk: 3, groom: 3, sleep: 2, play: 0.9 },
  sleep: { idle: 3, groom: 2, walk: 1 },
  groom: { idle: 2, sit: 2, walk: 2, sleep: 2 },
  sniff: { walk: 4, idle: 2, sit: 1 },
  eat: { groom: 4, sit: 2, idle: 2 }, // 食べたあとは毛づくろいすることが多い
  scratch: { idle: 2, walk: 3, groom: 1 },
  drink: { groom: 3, sit: 2, walk: 2 },
  play: { groom: 3, sit: 2, idle: 2, walk: 1, sleep: 1 }, // 遊んだあとは毛づくろいして落ち着く
};

const LABEL = { idle: '待機', walk: '歩く', sit: '座る', sleep: '寝る', groom: '毛づくろい', sniff: 'においを嗅ぐ', jump: 'ジャンプ', eat: 'おやつ', scratch: '爪とぎ', drink: '水を飲む', play: '遊ぶ' };
const PERCH_CHANCE = { inside: 0.45, garden: 0.3 }; // 歩いて行く先を「飛び乗れる場所」にする確率（部屋は家具が多いので高め）
const POSE = { idle: 'stand', walk: 'stand', sit: 'sit', sleep: 'sleep', groom: 'groom', sniff: 'sniff', eat: 'eat', scratch: 'scratch', drink: 'drink', play: 'alert' };

const WALK_SPEED = 0.32; // 歩く速さ（m/秒）
// 向きを変える速さの上限（ラジアン/秒）。歩きながらは弧を描いて、止まっているときはその場で回る
const TURN_WALKING = 1.9;
const TURN_IN_PLACE = 2.1;

const isNight = (h) => h >= 21 || h < 5;
const isDaytime = (h) => h >= 8 && h < 16;

// 時間帯と場所ごとの「やりたさ」の倍率
// 猫は明け方と夕方に活発になり、昼と夜はよく寝る。夜の庭からは家に帰りたがる
function timeMultiplier(hour, zone) {
  let m = {};
  if (hour >= 23 || hour < 5) m = { sleep: 4, walk: 0.4, idle: 0.6, groom: 0.7, sit: 0.8, play: 0.3 }; // 深夜
  else if (hour < 8) m = { walk: 2, sleep: 0.5, idle: 1.2, play: 2.5 }; // 明け方：運動会
  else if (hour >= 11 && hour < 15) m = { sleep: 2.2, sit: 1.3, walk: 0.7, play: 0.6 }; // 昼：昼寝・日向ぼっこ
  else if (hour >= 17 && hour < 20) m = { walk: 1.8, sleep: 0.6, groom: 1.3, play: 2 }; // 夕方：活発
  if (zone === 'inside') m.sniff = (m.sniff ?? 1) * 0.2; // 部屋の中ではあまり嗅がない
  if (zone === 'garden') {
    m.play = 0; // おもちゃは部屋にしかない
    m.sniff = (m.sniff ?? 1) * 2.5;
    if (isNight(hour)) Object.assign(m, { walk: 3, sleep: 0.2 }); // 夜の庭は落ち着かない
  }
  return m;
}

// ラベル表示用の名前
const PERCH_NAME = {
  box: '箱', sofa: 'ソファ', sofaBack: 'ソファの背', table: 'テーブル', bed: 'ベッド', cushion: 'クッション', basket: 'かご',
  catSofa: '猫用ソファ', catBed: '猫用ベッド', engawa: '縁側', fenceBack: '塀', fenceRight: '塀',
  tower1: 'タワーの中段', tower2: 'タワーのてっぺん', towerBox: 'タワーの箱の中', houseIn: '猫ハウスの中',
  house1: '猫ハウス', house2: '猫ハウス', house3: '猫ハウス', carrier: 'キャリーの中',
};

function pickWeighted(table, mult = {}) {
  const entries = Object.entries(table).map(([name, w]) => [name, w * (mult[name] ?? 1)]);
  let r = Math.random() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [name, w] of entries) {
    r -= w;
    if (r <= 0) return name;
  }
  return entries[0][0];
}

export class CatBrain {
  // world：部屋と庭の歩ける範囲・障害物・窓の通り道
  // getHour：今の時刻(0〜24)を返す関数
  // getAffection：なつき度(0〜1)を返す関数
  // getCallSpot：今見ているカメラの前の場所 { zone, pos, face } を返す関数
  // toys：床のおもちゃ（toys.js）
  constructor(cat, world, getHour = () => 12, { getAffection = () => 0.2, getCallSpot = null, toys = null } = {}) {
    this.cat = cat;
    this.world = world;
    this.getHour = getHour;
    this.getAffection = getAffection;
    this.getCallSpot = getCallSpot;
    this.onEvent = null; // 'arrived'（呼ばれて来た）'ate'（食べ終えた）'enough'（撫でられて満足した）を知らせる先
    this.petting = false; // 撫でられている最中か
    this.petTime = 0; // 続けて撫でられた時間（秒）。長すぎると満足して離れる
    this.goingForTreat = false; // おやつへ向かっている／食べている
    this.pending = null; // ジャンプ中に頼まれたこと（着地してから行う）
    this.afterDown = null; // 高い所から降りたあとに行うこと
    this.state = 'idle';
    this.timer = 3;
    this.path = []; // これから通る点の列（最後が目的地）
    this.arrival = null; // 目的地に着いたら { face: 向き, action: 次の行動, extra: 延長秒 }
    this.speed = 0;
    this.turnRate = 0; // 今の回る速さ（ラジアン/秒、プラスで左回り）。体のしなりにも使う
    this.onChange = null; // 状態が変わったときに知らせる先（画面表示用）
    this.perch = null; // 今乗っている場所（床や地面にいるときは null）
    this.jumpPlan = null; // これから飛ぶジャンプ
    this.play = toys ? new CatPlay(this, toys) : null; // おもちゃ遊び
    this.watch = null; // 目で追っているもの（遊んでいるときのおもちゃ）
  }

  // 今いる場所：'inside'（部屋） か 'garden'（庭）
  get zone() {
    return this.cat.root.position.z < -2.07 ? 'garden' : 'inside';
  }

  get label() {
    const on = this.perch ? `${PERCH_NAME[this.perch.id] ?? ''}の上・` : '';
    const what = this.state === 'play' && this.play?.active ? this.play.label : LABEL[this.state];
    return `${this.zone === 'garden' ? '庭' : '部屋'}・${on}${what}${this.petting ? '・なでられ中' : ''}`;
  }

  // 今の時刻での眠たさ（0〜1）。アプリを開いたとき寝ているかどうかに使う
  sleepiness() {
    const h = this.getHour();
    if (h >= 23 || h < 5) return 0.85;
    if (h >= 11 && h < 15) return 0.5;
    return 0.2;
  }

  #pickNext(from) {
    return pickWeighted(NEXT[from], timeMultiplier(this.getHour(), this.zone));
  }

  // 次の状態へ移る
  enter(state) {
    this.#stopPlay();
    // 遊ぶ：部屋の床にいて、遊べるおもちゃがあるときだけ（なければ、ぼんやりする）
    if (state === 'play') {
      if (!this.perch && this.zone === 'inside' && this.play?.start()) {
        this.state = 'play';
        this.petting = false;
        this.onChange?.('play');
        return;
      }
      state = 'idle';
    }
    // 部屋の床で眠くなったら、たいていはお気に入りの寝床（ベッド・かご・猫ハウスなど）へ行って寝る
    if (state === 'sleep' && !this.perch && this.zone === 'inside' && Math.random() < 0.75) {
      const beds = this.#groundPerches('inside').filter((p) => (p.actions.sleep ?? 0) >= 3);
      if (beds.length) {
        const bed = beds[Math.floor(Math.random() * beds.length)];
        this.state = 'walk';
        this.petting = false;
        this.arrival = { face: bed.face, perch: bed, then: 'sleep' };
        this.#buildPath('inside', bed.base.clone());
        this.cat.setPose('stand');
        this.onChange?.('walk');
        return;
      }
    }
    this.state = state;
    this.petting = false; // 姿勢が変わるときは撫でられるのも終わり（cat.setPose が後始末をする）
    if (state === 'walk') {
      this.#planTrip();
    } else {
      const [a, b] = DURATION[state];
      this.timer = a + Math.random() * (b - a);
      if (state === 'sleep') this.timer *= 1 + this.sleepiness() * 2; // 夜はぐっすり長く寝る
    }
    this.cat.setPose(POSE[state]);
    this.onChange?.(state);
  }

  // アプリを開いたときに、もう寝床で寝ているところから始める
  startAsleep() {
    const beds = this.#groundPerches('inside').filter((p) => (p.actions.sleep ?? 0) >= 3);
    if (beds.length && Math.random() < 0.8) {
      const bed = beds[Math.floor(Math.random() * beds.length)];
      this.cat.root.position.copy(bed.top);
      this.cat.root.rotation.y = bed.faceTop ?? bed.face;
      this.perch = bed;
    }
    this.enter('sleep');
  }

  // ===== 触れ合い =====

  // 「呼ぶ」ボタン：気分となつき度しだいで、カメラの前まで来る
  // 戻り値：'come'（来る）'ignore'（ちらっと見るだけ）'sleeping'（寝ていて気づかない）'busy'（おやつに夢中）
  call(spot) {
    if (this.goingForTreat) return 'busy';
    const a = this.getAffection();
    const asleep = this.state === 'sleep';
    const chance = asleep ? 0.15 + 0.45 * a : 0.45 + 0.5 * a;
    if (Math.random() > chance) {
      if (!asleep && this.state !== 'jump') this.cat.attend(1.5); // ちらっとこちらを見るだけ
      return asleep ? 'sleeping' : 'ignore';
    }
    this.#approach(spot, { face: spot.face, action: 'sit', extra: 4 + 8 * a, attend: 8, called: true });
    return 'come';
  }

  // 「おやつ」ボタン：置いた場所へ食べに来る（寝ていても起きてくる）
  treat(spot) {
    if (this.goingForTreat) return 'busy';
    this.goingForTreat = true;
    this.#approach(spot, { face: spot.face, action: 'eat' });
    return 'come';
  }

  // 今撫でられる状態か（歩いている・ジャンプしている・食べているときは撫でられない）
  get canPet() {
    return ['idle', 'sit', 'sleep'].includes(this.state) && this.cat.ready && !this.cat.jumping;
  }

  // 撫で始めた(true)／やめた(false)
  setPetting(on) {
    if (on === this.petting) return this.petting;
    if (on && !this.canPet) return false;
    this.petting = on;
    this.cat.setCaress(on); // 横向きに丸まって寝ているときは、起きずに寝たまま撫でられる
    this.onChange?.(this.state);
    return on;
  }

  // spot へ向かう。ジャンプ中なら着地してから、高い所にいたら降りてから
  #approach(spot, arrival) {
    this.#stopPlay();
    // （着地した直後の処理の中では jumpPlan が空になっているので、そのまま向かってよい）
    if (this.state === 'jump' && this.jumpPlan) {
      this.pending = () => this.#approach(spot, arrival);
      return;
    }
    if (this.perch) {
      this.afterDown = () => this.#approach(spot, arrival);
      this.#leavePerch();
      return;
    }
    this.state = 'walk';
    this.petting = false;
    this.arrival = arrival;
    this.#buildPath(spot.zone, spot.pos.clone());
    this.cat.setPose('stand');
    this.onChange?.('walk');
  }

  // ===== おもちゃ遊び =====

  // 「遊ぶ」ボタン：ねこじゃらしで遊びに来る
  // 戻り値：'come'（来る）'sleeping'（寝ていて気づかない）'busy'（おやつに夢中）
  startWandPlay() {
    if (!this.play) return 'busy';
    if (this.goingForTreat) return 'busy';
    if (this.state === 'play' && this.play.wandMode) return 'come';
    if (this.state === 'sleep' && Math.random() > 0.25 + 0.4 * this.getAffection()) return 'sleeping';
    const wand = this.play.toys.wand;
    if (this.state === 'jump' && this.jumpPlan) {
      this.pending = () => this.startWandPlay();
      return 'come';
    }
    if (this.perch || this.zone !== 'inside') {
      // 高い所や庭にいたら、まず部屋の床のねこじゃらしの近くまで来る
      this.#approach({ zone: 'inside', pos: this.#nearFree(wand.pos) }, { play: 'wand' });
      return 'come';
    }
    this.#beginWand();
    return 'come';
  }

  #beginWand() {
    this.#stopPlay();
    this.state = 'play';
    this.petting = false;
    this.play.startWand();
    this.onChange?.('play');
  }

  // 「遊ぶ」をやめた：ねこじゃらしで遊んでいたら、ほかのことへ
  stopWandPlay() {
    if (this.state === 'play' && this.play.wandMode) this.endPlay();
    else if (this.arrival?.play) this.enter('sit'); // 遊びに向かっている途中なら、その場で座る
  }

  // 遊び終えた（catPlay.js から呼ばれる）
  endPlay() {
    this.play.stop();
    this.state = 'idle'; // #stopPlay がもう一度止めないように
    this.enter(this.#pickNext('play'));
  }

  #stopPlay() {
    if (this.state === 'play' && this.play?.active) this.play.stop();
    this.watch = null;
  }

  // p の近くで、猫が立てる場所
  #nearFree(p) {
    for (let r = 0.3; r < 1.5; r += 0.2) {
      for (let a = 0; a < 6.28; a += 0.8) {
        const q = new THREE.Vector3(p.x + Math.sin(a) * r, 0, p.z + Math.cos(a) * r);
        if (this.isFree(q)) return q;
      }
    }
    return new THREE.Vector3(0, 0, 0.5);
  }

  // 部屋の床のその点に、猫が立てるか（歩ける範囲の中で、家具と重ならない）
  isFree(p, zone = 'inside') {
    const { bounds, obstacles } = this.world[zone];
    if (p.x < bounds.minX || p.x > bounds.maxX || p.z < bounds.minZ || p.z > bounds.maxZ) return false;
    return !obstacles.some((o) => p.x > o.minX - 0.05 && p.x < o.maxX + 0.05 && p.z > o.minZ - 0.05 && p.z < o.maxZ + 0.05);
  }

  // catPlay.js が使う道順と向き変え
  route(a, b, zone) {
    return this.#route(a, b, zone);
  }

  steer(dt, want, maxRate) {
    return this.#steer(dt, want, maxRate);
  }

  // ===== どこへ行くかを決める =====
  #planTrip() {
    const hour = this.getHour();
    const from = this.zone;
    // 部屋 → 庭へ出る確率、庭 → 部屋へ戻る確率（夜は家にいたがる）
    const goOut = from === 'inside' && Math.random() < (isNight(hour) ? 0.08 : 0.35);
    const goIn = from === 'garden' && Math.random() < (isNight(hour) ? 0.8 : 0.3);
    const dest = goOut ? 'garden' : goIn ? 'inside' : from;

    // 行き先の場所と、着いたらやること
    let target;
    this.arrival = null;
    const visit = this.getCallSpot?.();
    if (visit && visit.zone === dest && Math.random() < 0.15 * this.getAffection()) {
      // なついていると、呼ばなくても自分からカメラの前へ来てこちらを見る
      target = visit.pos.clone();
      this.arrival = { face: visit.face, action: 'sit', extra: 4, attend: 6 };
    } else if (dest === 'inside' && Math.random() < 0.2) {
      // 窓ぎわに座って庭を眺める
      target = new THREE.Vector3(0.88, 0, -1.55);
      this.arrival = { face: Math.PI, action: 'sit', extra: 8 };
    } else if (dest === 'inside' && this.world.inside.spots?.length && Math.random() < 0.25) {
      // 爪とぎ・水飲みなど、部屋の中のお気に入りの場所
      const spots = this.world.inside.spots;
      const spot = spots[Math.floor(Math.random() * spots.length)];
      target = spot.pos.clone();
      this.arrival = { face: spot.face, action: spot.action };
    } else if (Math.random() < PERCH_CHANCE[dest] && this.#groundPerches(dest).length) {
      // 飛び乗れる場所へ行く（着いたらジャンプ）
      const list = this.#groundPerches(dest);
      const perch = list[Math.floor(Math.random() * list.length)];
      target = perch.base.clone();
      this.arrival = { face: perch.face, perch };
    } else if (dest === 'garden' && Math.random() < 0.55) {
      const spots = this.world.garden.spots.filter((s) => !s.dayOnly || isDaytime(hour));
      const spot = spots[Math.floor(Math.random() * spots.length)];
      target = spot.pos.clone();
      this.arrival = { face: spot.face, action: spot.action, extra: spot.action === 'sleep' ? 15 : 0 };
    }

    this.#buildPath(dest, target);
  }

  // 今いる所から dest（'inside'／'garden'）の target までの通り道を組み立てる
  // 違う場所へ行くときは窓を通る。target が無ければ、ほどよい場所を選ぶ
  #buildPath(dest, target) {
    const from = this.zone;
    const door = this.world.door;
    const pos = this.cat.root.position.clone();
    if (dest !== from) {
      const near = from === 'inside' ? door.inside : door.outside;
      const far = from === 'inside' ? door.outside : door.inside;
      target ??= this.#randomSpot(dest, far);
      this.path = [...this.#route(pos, near, from), far.clone(), ...this.#route(far, target, dest)];
    } else {
      target ??= this.#randomSpot(dest, pos);
      this.path = this.#route(pos, target, dest);
    }
  }

  // 床や地面から直接飛び乗れる場所（夜の塀の上は行かない）
  #groundPerches(zone) {
    const night = isNight(this.getHour());
    return this.world.perches.filter((p) => p.zone === zone && p.base && !(night && zone === 'garden'));
  }

  #perchById(id) {
    return this.world.perches.find((p) => p.id === id);
  }

  // ===== ジャンプ =====
  // 立ち上がってから to へ飛ぶ。着地したら done を呼ぶ
  #startJump(to, opts, done) {
    this.#stopPlay();
    this.state = 'jump';
    this.speed = 0;
    this.jumpPlan = { to, opts, done, started: false };
    this.cat.setPose('stand');
    this.onChange?.('jump');
  }

  // 飛び乗った場所で：向き直ってから、くつろぐ（または、さらに上の段へ）
  #onPerch(perch, { leaving = false, then = null } = {}) {
    this.perch = perch;
    this.state = 'walk'; // 向き直りは「その場で歩く」処理を使う
    this.path = [];
    // next はひとつの id か、id の配列（配列ならどれかを選ぶ）
    const ids = [].concat(perch.next ?? []);
    const next = ids.length && !leaving && Math.random() < 0.6 ? this.#perchById(ids[Math.floor(Math.random() * ids.length)]) : null;
    if (then) {
      this.arrival = { face: perch.faceTop, action: then }; // 寝るために来たので、そのまま寝る
    } else if (next) {
      this.arrival = { face: next.face, perch: next };
    } else if (leaving) {
      this.arrival = { face: perch.faceTop, action: 'idle', extra: -3 }; // 少しだけ止まって、また降りる
    } else {
      this.arrival = { face: perch.faceTop, action: pickWeighted(perch.actions) };
    }
  }

  // 乗っている場所から降りる：降りる先の方を向いてから飛ぶ
  #leavePerch() {
    const p = this.perch;
    const to = p.down;
    const pos = this.cat.root.position;
    this.state = 'walk';
    this.petting = false;
    this.path = [];
    this.arrival = { face: Math.atan2(to.x - pos.x, to.z - pos.z), jumpDown: p };
    this.cat.setPose('stand'); // 座っていたり寝ていたりしたら、まず立ち上がる
    this.onChange?.('walk');
  }

  // 線分 a→b が障害物にぶつからないか（10か所を調べる）
  #clear(a, b, zone) {
    const obs = this.world[zone].obstacles;
    for (let s = 1; s <= 10; s++) {
      const x = THREE.MathUtils.lerp(a.x, b.x, s / 10);
      const z = THREE.MathUtils.lerp(a.z, b.z, s / 10);
      if (obs.some((o) => x > o.minX && x < o.maxX && z > o.minZ && z < o.maxZ)) return false;
    }
    return true;
  }

  // a から b への道順。まっすぐ行けないときは、両方から見通せる中継点を1つはさむ
  #route(a, b, zone) {
    if (this.#clear(a, b, zone)) return [b.clone()];
    for (let i = 0; i < 40; i++) {
      const via = this.#randomPoint(zone);
      if (this.#clear(a, via, zone) && this.#clear(via, b, zone)) return [via, b.clone()];
    }
    return [b.clone()];
  }

  #randomPoint(zone) {
    const { bounds } = this.world[zone];
    return new THREE.Vector3(
      THREE.MathUtils.lerp(bounds.minX, bounds.maxX, Math.random()),
      0,
      THREE.MathUtils.lerp(bounds.minZ, bounds.maxZ, Math.random()),
    );
  }

  // 場所の中で、障害物と重ならず、from から少し離れたランダムな地点
  #randomSpot(zone, from) {
    const obs = this.world[zone].obstacles;
    for (let tries = 0; tries < 40; tries++) {
      const p = this.#randomPoint(zone);
      const inside = obs.some((o) => p.x > o.minX - 0.1 && p.x < o.maxX + 0.1 && p.z > o.minZ - 0.1 && p.z < o.maxZ + 0.1);
      if (!inside && p.distanceTo(from) > 0.8) return p;
    }
    return zone === 'garden' ? new THREE.Vector3(0, 0, -4.5) : new THREE.Vector3(0, 0, 0.5);
  }

  // ===== 毎フレーム =====
  update(dt) {
    const root = this.cat.root;

    if (this.state === 'jump') {
      this.turnRate = 0;
      const j = this.jumpPlan;
      if (!j.started) {
        // 立った姿勢になってから踏み切る
        if (this.cat.canMove) {
          this.cat.jump(j.to, j.opts);
          j.started = true;
        }
      } else if (!this.cat.jumping) {
        this.jumpPlan = null;
        j.done();
        // ジャンプ中に呼ばれていたら、着地してから向かう
        if (this.pending) {
          const f = this.pending;
          this.pending = null;
          f();
        }
      }
      return;
    }

    if (this.state === 'play') {
      this.play.update(dt);
      return;
    }

    if (this.state === 'walk') {
      // 座っている・寝ているところから立ち上がる途中は、まだ動かない
      if (!this.cat.canMove) {
        this.speed = 0;
        this.turnRate = 0;
        return;
      }
      const next = this.path[0];
      if (!next) return this.#arrive(dt);
      const to = new THREE.Vector3().subVectors(next, root.position);
      to.y = 0;
      const dist = to.length();
      // 目的地の方へ向きを変える（正面は +z なので atan2(x, z)）
      const want = Math.atan2(to.x, to.z);
      const moving = this.speed > 0.1;
      const facingError = this.#steer(dt, want, moving ? TURN_WALKING : TURN_IN_PLACE);
      // ずれが小さければ歩きながら弧を描いて曲がる（少し速度を落とす）
      // 真後ろのように大きくずれていたら、立ち止まって足を踏み替えながら向きを変える
      const targetSpeed = facingError < 0.5 ? WALK_SPEED : facingError < 1.5 ? WALK_SPEED * 0.55 : 0;
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 3);
      const step = Math.min(dist, this.speed * dt);
      root.position.x += Math.sin(root.rotation.y) * step;
      root.position.z += Math.cos(root.rotation.y) * step;
      if (dist < 0.07) this.path.shift(); // この点に着いたので次の点へ
      return;
    }

    this.speed += (0 - this.speed) * Math.min(1, dt * 6);
    this.turnRate += (0 - this.turnRate) * Math.min(1, dt * 6);

    // 撫でられているあいだは、その場にとどまる
    // ただし続けて撫でられすぎると満足して離れていく（なついているほど長く撫でさせてくれる）
    if (this.petting) {
      this.petTime += dt;
      if (this.petTime > 20 + 50 * this.getAffection()) {
        this.petTime = 0;
        this.onEvent?.('enough');
        if (this.perch) this.#leavePerch();
        else this.enter('walk');
      }
      return;
    }
    this.petTime = Math.max(0, this.petTime - dt * 0.5); // 撫でていないと、だんだん落ち着く

    this.timer -= dt;
    if (this.timer <= 0) {
      if (this.state === 'eat') {
        this.goingForTreat = false;
        this.onEvent?.('ate');
      }
      if (this.perch) this.#leavePerch(); // 高い所にいるときは、まず降りる
      else this.enter(this.#pickNext(this.state));
    }
  }

  // want の方へ向きを変える。回る速さは急に変えず、だんだん上げてだんだん緩める
  // （急に回り始めたり止まったりすると、機械のように見えるため）
  // 戻り値：まだ残っている向きのずれ（ラジアン）
  #steer(dt, want, maxRate) {
    const root = this.cat.root;
    const err = angleDiff(root.rotation.y, want);
    const target = THREE.MathUtils.clamp(err * 2.8, -maxRate, maxRate);
    this.turnRate += (target - this.turnRate) * Math.min(1, dt * 4);
    root.rotation.y += this.turnRate * dt;
    return Math.abs(err);
  }

  // 目的地に着いたとき：向きを合わせてから、決めておいた行動へ
  #arrive(dt) {
    const root = this.cat.root;
    this.speed += (0 - this.speed) * Math.min(1, dt * 6);
    const a = this.arrival;
    if (a?.face !== undefined && (Math.abs(angleDiff(root.rotation.y, a.face)) > 0.08 || Math.abs(this.turnRate) > 0.15)) {
      this.#steer(dt, a.face, TURN_IN_PLACE); // その場で足を踏み替えながら向きを変える
      return;
    }
    this.speed = 0;
    this.turnRate = 0;
    if (a?.perch) {
      // 飛び乗る
      const perch = a.perch;
      this.#startJump(perch.top, { up: true, clear: perch.clear }, () => this.#onPerch(perch, { then: a.then }));
    } else if (a?.jumpDown) {
      // 飛び降りる（降りた先が下の段なら、そこで少し止まってからまた降りる）
      const p = a.jumpDown;
      this.#startJump(p.down, { up: false, clear: 0.05 }, () => {
        if (p.downTo) {
          this.#onPerch(this.#perchById(p.downTo), { leaving: true });
        } else if (this.afterDown) {
          // 呼ばれて降りてきたので、そのまま向かう
          this.perch = null;
          const f = this.afterDown;
          this.afterDown = null;
          f();
        } else {
          this.perch = null;
          this.enter(this.#pickNext('walk'));
        }
      });
    } else if (a?.play) {
      this.#beginWand(); // ねこじゃらしの近くまで来たので、遊び始める
    } else if (a?.action) {
      this.enter(a.action);
      this.timer += a.extra ?? 0;
      if (a.attend) this.cat.attend(a.attend); // カメラの前に来たら、こちらをじっと見る
      if (a.called) this.onEvent?.('arrived');
    } else {
      this.enter(this.#pickNext('walk'));
    }
  }
}

// 角度の差を -π〜π にそろえる（359°と1°の差を2°と考えるため）
function angleDiff(a, b) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}
