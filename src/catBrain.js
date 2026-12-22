// 猫が「何をするか」「どこへ行くか」を決めるファイル
//
// 流れ：
//   #choose … 欲求・時間・性格・最近の記憶（catMind.js）から、次の行動と場所を選ぶ
//   #travel … そこまでの道を探して歩く（navigate.js）。高い所へはジャンプで乗る
//   #act    … 着いた場所で、選んだ行動をする
// 呼ばれたら（気分となつき度しだいで）カメラの前へ来る。おやつを置くと食べに来る
// おもちゃ遊びは catPlay.js、猫どうしの関わりは social.js が受け持つ
// 見た目の動かし方は cat.js に任せる

import * as THREE from 'three';
import { CatPlay } from './catPlay.js';
import { Mind, activity, isNight, isDaytime, pick, rand } from './catMind.js';

// 各行動の長さ（秒）：[最短, 最長]
const DURATION = {
  idle: [3, 8], sit: [8, 24], lie: [18, 45], sleep: [60, 150], groom: [7, 15], lick: [8, 18], sniff: [4, 9], rub: [5, 8],
  heso: [25, 60], belly: [12, 24], knead: [10, 20],
  eat: [9, 12], meal: [8, 14], scratch: [5, 9], drink: [6, 10], hiss: [2, 4],
};
const POSE = {
  idle: 'stand', walk: 'stand', sit: 'sit', lie: 'lie', sleep: 'sleep', groom: 'groom', lick: 'lick', sniff: 'sniff', rub: 'rub', heso: 'heso', belly: 'belly', knead: 'knead',
  eat: 'eat', meal: 'eat', scratch: 'scratch', drink: 'drink', play: 'alert', hiss: 'hiss', camera: 'alert',
};
const LABEL = {
  idle: '待機', walk: '歩く', sit: '座る', lie: 'くつろぐ', sleep: '寝る', groom: '毛づくろい', lick: '毛づくろい', sniff: 'においを嗅ぐ', rub: 'すりすり', heso: 'へそ天', belly: 'おなかを見せる', knead: 'ふみふみ',
  jump: 'ジャンプ', eat: 'おやつ', meal: 'ごはん', scratch: '爪とぎ', drink: '水を飲む', play: '遊ぶ', zoom: '運動会', camera: 'カメラをのぞく', social: 'ほかの猫と', hiss: '威嚇',
};
const PERCH_NAME = {
  box: '箱', sofa: 'ソファ', sofaBack: 'ソファの背', table: 'テーブル', bed: 'ベッド', cushion: 'クッション', basket: 'かご',
  catSofa: '猫用ソファ', catBed: '猫用ベッド', engawa: '縁側', fenceBack: '塀', fenceRight: '塀',
  tower1: 'タワーの中段', tower2: 'タワーのてっぺん', towerBox: 'タワーの箱の中', houseIn: '猫ハウスの中',
  house1: '猫ハウス', house2: '猫ハウス', house3: '猫ハウス', carrier: 'キャリーの中',
};

// 広くてやわらかい所：へそ天やふみふみをする
const WIDE = ['bed', 'bed2', 'sofa', 'sofa2', 'engawa', 'engawa2'];
const SOFT = ['bed', 'bed2', 'sofa', 'sofa2', 'cushion', 'catBed', 'basket', 'catSofa'];

const WALK_SPEED = 0.34; // 歩く速さ（m/秒）
const GRAVITY = 9.8;
const DOOR_Z = -2.07; // 部屋と庭の境目

export class CatBrain {
  // world：部屋と庭の歩ける範囲・障害物・窓の通り道・道さがし(nav)
  // getHour：今の時刻(0〜24)  getAffection：なつき度(0〜1)
  // getCamera：今見ているカメラ { zone, pos, face, near, perch } を返す関数（cameras.js の rig.spot）
  // toys：床のおもちゃ  nature：性格（catLooks.js）
  constructor(cat, world, getHour = () => 12, { getAffection = () => 0.2, getCamera = null, toys = null, nature = {} } = {}) {
    this.cat = cat;
    this.world = world;
    this.getHour = getHour;
    this.getAffection = getAffection;
    this.getCamera = getCamera;
    this.mind = new Mind(nature);
    this.onEvent = null; // 'arrived' 'ate' 'enough' 'poke' を知らせる先
    this.onChange = null; // 状態が変わったときに知らせる先（画面表示用）
    this.petting = false; // 撫でられている最中か
    this.petTime = 0; // 続けて撫でられた時間（秒）。長すぎると満足して離れる
    this.goingForTreat = false; // おやつへ向かっている／食べている
    this.pending = null; // ジャンプ中に頼まれたこと（着地してから行う）
    this.afterDown = null; // 高い所から降りたあとに行うこと
    this.state = 'idle';
    this.timer = 1;
    this.path = []; // これから通る点の列（最後が目的地）
    this.arrival = null; // 目的地に着いたらすること
    this.speed = 0;
    this.turnRate = 0; // 今の回る速さ（ラジアン/秒、プラスで左回り）
    this.turnErr = 0; // 向きたい方向まであと何ラジアンか
    this.fallSpeed = 0;
    this.gait = WALK_SPEED; // 今の移動の速さ
    this.perch = null; // 今乗っている場所（床や地面にいるときは null）
    this.reserved = null; // これから乗る場所（ほかの猫が来ないように取っておく）
    this.jumpPlan = null;
    this.stay = 0; // 高い所で続けてした行動の数
    this.visiting = false; // 塀の外から来る／帰る途中（ほかのことに気を取られない）
    this.stuck = 0;
    this.play = toys ? new CatPlay(this, toys) : null;
    this.watch = null; // 目で追っているもの
    this.meet = null; // 猫どうしの関わり（social.js が使う）
    this.resident = false; // この家に住んでいるか（この家の猫と、首輪をつけた猫）
    this.friendNear = () => null; // その場所の近くで寝ている仲よしの猫（herd.js が入れる）
  }

  get zone() {
    return this.cat.root.position.z < DOOR_Z ? 'garden' : 'inside';
  }

  get label() {
    const name = this.perch && (this.perch.name ?? PERCH_NAME[this.perch.id] ?? '');
    const on = this.perch ? `${name}${name.endsWith('中') ? '' : 'の上'}・` : '';
    const what = this.state === 'play' && this.play?.active ? this.play.label : this.state === 'social' ? this.meet?.label ?? LABEL.social : this.state === 'sleep' && this.cat.style === 'curl' ? 'アンモニャイトで寝る' : LABEL[this.state];
    return `${this.zone === 'garden' ? '庭' : '部屋'}・${on}${what}${this.petting ? '・なでられ中' : ''}（${this.mind.mood}）`;
  }

  #set(state) {
    this.state = state;
    this.petting = false; // 行動が変わるときは撫でられるのも終わり（cat.setPose が後始末をする）
    this.onChange?.(state);
  }

  // ===================== 次にすることを選ぶ =====================

  // その場でその行動を始める
  enter(action, extra = 0) {
    if (!DURATION[action]) action = 'idle';
    this.#stopPlay();
    // あくび：起きたときや、眠くなってきたとき
    const sleepy = this.mind.need.sleepy;
    if (['idle', 'sit', 'lie'].includes(action) && Math.random() < (this.state === 'sleep' ? 0.75 : Math.max(0, sleepy - 0.35) * 0.7)) this.cat.yawn();
    if (action === 'rub') this.#leanOn();
    const [a, b] = DURATION[action];
    this.timer = Math.max(1, rand(a, b) + extra);
    if (action === 'sleep') this.timer *= 0.7 + this.mind.need.sleepy + (1 - activity(this.getHour())); // 静かな時間帯はぐっすり
    this.mind.remember(action);
    this.#set(action);
    this.cat.setPose(POSE[action]);
  }

  // 次の行動を選んで始める
  #choose() {
    const mind = this.mind;
    // 続けてしたくなっていることがあれば、それをする
    const follow = mind.followUp;
    mind.followUp = null;
    if (follow === 'sleep' && this.perch && this.state === 'knead') return this.enter('sleep');
    if (follow && (!this.perch || ['groom', 'lick', 'sleep', 'lie', 'sit', 'heso'].includes(follow))) {
      if (follow === 'sleep' && !this.perch) return this.#goSleep();
      if (follow === 'scratch') return this.#goSpot('爪とぎ');
      return this.enter(follow);
    }
    const c = pick(this.perch ? this.#perchOptions() : this.#floorOptions());
    if (c.keys) mind.remember(...c.keys);
    c.run();
  }

  // 高い所や寝床の上にいるとき
  #perchOptions() {
    const { mind, perch } = this;
    const act = activity(this.getHour());
    const list = [];
    this.stay++;
    const add = (w, run, ...keys) => list.push({ w, run, keys });
    const here = (action, k) => {
      if (this.state !== action) add(k * mind.fresh(action, 160), () => this.enter(action));
    };
    const likes = perch.actions;
    const roomy = !['fenceBack', 'fenceRight', 'sofaBack'].includes(perch.id); // 細い所では寝転ばない
    here('sit', 1);
    if (roomy) {
      here('groom', 1.2 * mind.pull('dirty'));
      here('lick', 1.0 * mind.pull('dirty'));
      here('lie', 1.0 + mind.nature.lazy);
      here('sleep', (likes.sleep ?? 0.15) * 0.8 * mind.pull('sleepy') * (1.3 - act));
    }
    // ふみふみ（子猫のころの、お母さんに甘えるしぐさ。やわらかい所でする）
    if (SOFT.includes(perch.id)) here('knead', 0.9 * (0.4 + mind.need.sleepy + mind.need.lonely) * mind.fresh('knead', 420));
    // へそ天（安心しきっているときだけ。なついているほど多い）
    if (WIDE.includes(perch.id)) here('heso', 0.7 * mind.pull('sleepy') * (0.15 + this.getAffection()) * mind.fresh('heso', 400));
    if (this.#lens()) add(3 * mind.pull('lonely') * mind.fresh('camera', 90) * (0.3 + this.getAffection()), () => this.#peek(), 'camera');
    // さらに上の段へ
    for (const id of [].concat(perch.next ?? [])) {
      const next = this.#perchById(id);
      if (!this.#available(next)) continue;
      const toCam = this.getCamera?.()?.perch === id;
      const w = 1.2 * mind.pull('curious') * (0.4 + act) * mind.fresh(`at:${id}`, 400) + (toCam ? 4 * this.#cameraWish() : 0);
      add(w, () => this.#hop(next), `at:${id}`);
    }
    add(0.35 * this.stay * (0.4 + act), () => this.#leavePerch());
    return list;
  }

  // 床や地面にいるとき
  #floorOptions() {
    const { mind, zone } = this;
    const hour = this.getHour();
    const act = activity(hour);
    const n = mind.nature;
    const night = isNight(hour);
    const list = [];
    const add = (w, run, ...keys) => w > 0 && list.push({ w, run, keys });
    const here = (action, k, sec = 200) => {
      if (this.state !== action) add(k * mind.fresh(action, sec), () => this.enter(action));
    };
    here('idle', 0.5);
    here('sit', 0.9);
    here('lie', 0.35 + 0.5 * n.lazy);
    here('groom', 0.8 * mind.pull('dirty'));
    here('lick', 0.7 * mind.pull('dirty'));
    here('sniff', zone === 'garden' ? 1.1 : 0.2);
    if (zone === 'inside' && !this.crowded?.(this.cat.root.position)) here('heso', 0.35 * mind.pull('sleepy') * (0.1 + this.getAffection()) * mind.fresh('heso', 400));
    // 見ている人の前で、ごろんとおなかを見せる（なついている猫だけ）
    if (this.#seen()) here('belly', 1.6 * mind.pull('lonely') * Math.max(0, this.getAffection() - 0.35) * mind.fresh('belly', 260));
    // ぶらぶら歩く
    add(0.7 * mind.pull('curious') * (0.3 + act) * mind.fresh('stroll', 90), () => this.#travel({ zone, action: Math.random() < 0.5 ? 'idle' : 'sit' }), 'stroll');
    // 寝床へ行って寝る
    const sleepy = mind.pull('sleepy') * (1.35 - act);
    add(1.4 * sleepy * mind.fresh('sleep', 260), () => this.#goSleep());
    // 飛び乗れる場所
    for (const p of this.#groundPerches(zone)) {
      const high = p.top.y > 0.7;
      const w = 0.22 * mind.pull('curious') * (0.3 + act) * (high ? 0.4 + n.bold : 1) * mind.fresh(`at:${p.id}`, 500);
      add(w, () => this.#goPerch(p), `at:${p.id}`);
    }
    if (zone === 'inside') {
      // 窓ぎわで庭を眺める（明るい時間によくする）
      add((night ? 0.15 : 0.7) * mind.fresh('window', 420), () => this.#travel({ zone, pos: new THREE.Vector3(0.9, 0, -1.55), face: Math.PI, action: 'sit', extra: 10 }), 'window');
      add(0.8 * mind.pull('claws') * mind.fresh('scratch', 200), () => this.#goSpot('爪とぎ'));
      add(0.8 * mind.pull('thirsty') * mind.fresh('drink', 260), () => this.#goSpot('水入れ'));
      add(0.9 * mind.pull('hungry') * mind.fresh('meal', 320), () => this.#goSpot('ごはん皿'));
      for (const s of this.world.inside.spots) {
        if (s.action === 'rub') add(0.25 * (0.3 + act) * mind.fresh(`at:${s.name}`, 400), () => this.#goSpot(s.name), `at:${s.name}`);
      }
      if (this.play) add(1.1 * mind.pull('playful') * (0.15 + act) * (0.3 + n.playful) * mind.fresh('play', 200), () => this.#beginPlay(), 'play');
      // 庭へ出る（夜は家にいたがる）
      add((night ? 0.12 : 0.8) * mind.pull('curious') * (0.3 + act) * mind.fresh('door', 260), () => this.#travel({ zone: 'garden', action: 'sniff' }), 'door');
    } else {
      for (const s of this.world.garden.spots) {
        if (s.dayOnly && !isDaytime(hour)) continue;
        const w = s.action === 'sleep' ? 0.5 * sleepy : 0.45 * mind.pull('curious') * (0.3 + act);
        add(w * mind.fresh(`at:${s.name}`, 400), () => this.#travel({ zone, pos: s.pos.clone(), face: s.face, action: s.action }), `at:${s.name}`);
      }
      // 家に入る（はじめての家に入るのは、大胆な猫ほど早い）
      add((night ? 3 : 0.7) * (0.2 + n.bold) * (0.6 + mind.need.sleepy + mind.need.hungry) * mind.fresh('door', 200), () => this.#travel({ zone: 'inside', action: 'idle' }), 'door');
    }
    // 突然の運動会：活発な時間帯に、部屋や庭を走り回る
    add(0.5 * mind.pull('playful') * act * act * n.playful * mind.fresh('zoom', 500), () => this.#zoom(), 'zoom');
    // カメラのそばへ行く（なついているほど、よく来る）
    const cam = this.getCamera?.();
    if (cam && cam.zone === zone) add(3.2 * this.#cameraWish(), () => this.#goCamera(cam), 'camera');
    return list;
  }

  // カメラのそばへ行きたい気持ち。なつき度が高いほど大きい
  #cameraWish() {
    const a = this.getAffection();
    return this.mind.pull('lonely') * (0.12 + 1.5 * a) * this.mind.fresh('camera', 330 - 230 * a);
  }

  // ===================== それぞれの行き先 =====================

  #goSpot(name) {
    const s = this.world.inside.spots.find((x) => x.name === name);
    if (!s || this.zone !== 'inside') return this.enter('idle');
    // 前の猫がまだいたら、近くで順番を待つ
    if (this.crowded?.(s.pos)) return this.enter('sit');
    this.#travel({ zone: 'inside', pos: s.pos.clone(), face: s.face, action: s.action });
  }

  // 寝る場所を選ぶ：寝心地・日なた・仲よしの猫のとなり・最近使っていない所
  #goSleep() {
    const day = isDaytime(this.getHour());
    const list = this.#groundPerches(this.zone)
      .filter((p) => (p.actions.sleep ?? 0) >= 2)
      .map((p) => ({
        p,
        w: p.actions.sleep * this.mind.fresh(`at:${p.id}`, 900) * (day && ['cushion', 'engawa', 'engawa2'].includes(p.id) ? 2.5 : 1)
          * (p.top.y > 0.7 ? 0.3 + this.mind.nature.bold : 1) * (this.friendNear(p) ? 6 : 1),
      }));
    list.push({ p: null, w: 1.2 }); // その場でごろん
    const { p } = pick(list);
    if (!p) return this.enter('sleep');
    this.mind.remember(`at:${p.id}`);
    this.#goPerch(p, 'sleep');
  }

  // 床の場所へ歩いていく
  #travel({ zone = this.zone, pos = null, face, action = 'idle', extra = 0, speed = null, ...rest }) {
    this.#stopPlay();
    this.arrival = { face, action, extra, ...rest };
    this.gait = speed ?? WALK_SPEED * rand(0.88, 1.2) * (1.12 - 0.3 * this.mind.nature.lazy) * (0.6 + 0.4 * this.cat.size);
    this.#buildPath(zone, pos);
    this.#set('walk');
    this.cat.setPose('stand');
  }

  // 高い所へ：飛びやすい場所まで歩いてから、ジャンプ
  #goPerch(perch, then = null) {
    this.#reserve(perch);
    // 踏み切る場所は毎回少しずつ変える（そこから着地点までを計算して飛ぶ）
    const side = new THREE.Vector3(Math.cos(perch.face), 0, -Math.sin(perch.face));
    let base = perch.base.clone().addScaledVector(side, rand(-0.12, 0.12));
    if (!this.world[perch.zone].nav.open(base.x, base.z)) base = perch.base.clone();
    this.#travel({ zone: perch.zone, pos: base, perch, then });
  }

  // となりの段へ直接飛び移る
  #hop(perch) {
    this.#reserve(perch);
    this.path = [];
    this.arrival = { perch };
    this.#set('walk');
    this.cat.setPose('stand');
  }

  // 運動会：何か所かを走り回る
  #zoom() {
    this.#travel({ speed: rand(1.4, 1.9), zone: this.zone, action: 'idle', zoom: 2 + Math.floor(Math.random() * 3) });
  }

  // ===================== カメラ（見ている人）のそば =====================

  // いま見ているカメラが、レンズに手が届く近さか
  #lens() {
    const cam = this.getCamera?.();
    if (!cam) return null;
    const d = Math.hypot(cam.eye.x - this.cat.root.position.x, cam.eye.z - this.cat.root.position.z);
    return d < 0.75 && Math.abs(cam.eye.y - this.cat.root.position.y) < 0.8 ? cam : null;
  }

  // カメラの前に先客がいたら、横にずれた空いている所を選ぶ
  #beside(pos, cam) {
    const side = new THREE.Vector3(cam.eye.z - pos.z, 0, pos.x - cam.eye.x).normalize();
    for (const d of [0, 0.5, -0.5, 1, -1]) {
      const p = pos.clone().addScaledVector(side, d);
      if (!this.crowded?.(p) && (d === 0 || this.isFree(p, cam.zone))) return p;
    }
    return pos;
  }

  // 今のカメラの前（撫でられるくらいの近さ）にいるか
  #seen() {
    const cam = this.getCamera?.();
    const p = this.cat.root.position;
    return !!cam && cam.zone === this.zone && Math.hypot(cam.near.x - p.x, cam.near.z - p.z) < 0.8;
  }

  #goCamera(cam) {
    const a = this.getAffection();
    this.mind.remember('camera');
    const top = cam.perch && this.#perchById(cam.perch);
    // カメラの前に棚があれば、登ってのぞきに行くこともある
    if (top && Math.random() < 0.35 + 0.5 * a) {
      const first = top.base ? top : this.#climbStart(top);
      if (first && this.#available(top) && this.#available(first)) {
        this.climb = top.id;
        return this.#goPerch(first);
      }
    }
    // なついていないうちは少し離れて座り、なつくほど近くまで来る
    const pos = this.#beside(cam.pos.clone().lerp(cam.near, THREE.MathUtils.clamp(a * 1.3 + rand(-0.2, 0.3), 0, 1)), cam);
    const face = Math.atan2(cam.eye.x - pos.x, cam.eye.z - pos.z);
    this.#travel({ zone: cam.zone, pos, face, action: cam.touch ? 'camera' : Math.random() < 0.6 ? 'sit' : 'lie', extra: 4 + 14 * a, attend: 8 + 10 * a });
  }

  // 棚の一番下の段をさがす
  #climbStart(top) {
    let id = top.id;
    for (let i = 0; i < 4; i++) {
      const below = this.world.perches.find((p) => [].concat(p.next ?? []).includes(id));
      if (!below || below.base) return below ?? null;
      id = below.id;
    }
    return null;
  }

  // カメラをのぞきこむ：じっと見る → においを嗅ぐ → つつく → すりすり
  #peek() {
    const a = this.getAffection();
    this.mind.remember('camera');
    this.#set('camera');
    this.cat.setPose('alert');
    this.cat.attend(6);
    const steps = ['look'];
    if (Math.random() < 0.6) steps.push('sniff');
    const pokes = Math.random() < 0.25 + 0.7 * a ? 1 + Math.floor(Math.random() * (1 + 2.5 * a)) : 0;
    for (let i = 0; i < pokes; i++) steps.push('poke');
    if (Math.random() < 0.2 + 0.7 * a) steps.push('rub');
    // なついた猫は、カメラをぺろぺろなめる
    if (Math.random() < 1.1 * (a - 0.25)) steps.push('lick');
    steps.push('look');
    this.peek = { steps, wait: 1.5 };
  }

  #updatePeek(dt) {
    const k = this.peek;
    const cam = this.#lens();
    if (!cam) return this.enter('sit'); // カメラが切り替わった
    const p = this.cat.root.position;
    const err = this.faceTo(dt, Math.atan2(cam.eye.x - p.x, cam.eye.z - p.z));
    this.watch = cam.eye;
    k.wait -= dt;
    // 前足がレンズに当たる瞬間
    if (k.hit && this.cat.clipName === k.clip && this.cat.clipTime >= k.hit) {
      k.hit = 0;
      this.onEvent?.('poke');
    }
    // 舌がレンズに触れた
    if (k.licks > 0 && (k.licks -= dt) <= 0) this.onEvent?.('lick');
    if (k.wait > 0 || err > 0.25 || !this.cat.canMove) return;
    const step = k.steps.shift();
    if (!step) {
      this.watch = null;
      this.enter(Math.random() < 0.7 ? 'sit' : 'idle');
      this.cat.attend(8);
      return;
    }
    if (step === 'look') k.wait = rand(1.5, 4);
    if (step === 'sniff') this.cat.strike(Math.random() < 0.5 ? 'Idle_5' : 'Idle_7', 'alert');
    if (step === 'rub') {
      k.wait = 4;
      this.cat.rubLean(3.6, Math.random() < 0.5 ? 1 : -1);
    }
    if (step === 'lick') {
      k.wait = 3.6;
      k.licks = 0.7;
      this.cat.lickLens(3.2);
    }
    if (step === 'poke') {
      k.clip = ['Attack_F', 'Attack_L', 'Attack_R'][Math.floor(Math.random() * 3)];
      k.hit = k.clip === 'Attack_F' ? 0.6 : 0.5;
      k.wait = 1;
      this.cat.strike(k.clip, 'alert');
    }
  }

  // ===================== 触れ合い =====================

  // 「呼ぶ」ボタン：気分となつき度しだいで、カメラの前まで来る
  // 戻り値：'come'（来る）'ignore'（ちらっと見るだけ）'sleeping'（寝ていて気づかない）'busy'（おやつに夢中）
  call(cam) {
    if (this.goingForTreat || this.visiting) return 'busy';
    const a = this.getAffection();
    const asleep = this.state === 'sleep';
    const chance = asleep ? 0.15 + 0.45 * a : 0.45 + 0.5 * a + 0.2 * (this.mind.need.lonely - 0.5);
    if (Math.random() > chance) {
      if (!asleep && this.state !== 'jump') this.cat.attend(1.5); // ちらっとこちらを見るだけ
      return asleep ? 'sleeping' : 'ignore';
    }
    const pos = this.#beside(cam.pos.clone().lerp(cam.near, 0.75 + 0.25 * a), cam); // 手が届くくらいの所まで
    const face = Math.atan2(cam.eye.x - pos.x, cam.eye.z - pos.z);
    this.#approach({ zone: cam.zone, pos, face, action: cam.touch && Math.random() < 0.3 + a ? 'camera' : 'sit', extra: 4 + 8 * a, attend: 8, called: true, speed: 0.34 + 0.45 * a });
    return 'come';
  }

  // 「おやつ」ボタン：置いた場所へ食べに来る（寝ていても起きてくる）
  treat(spot) {
    if (this.goingForTreat) return 'busy';
    this.goingForTreat = true;
    this.#approach({ zone: spot.zone, pos: spot.pos.clone(), face: spot.face, action: 'eat', speed: 0.75 });
    return 'come';
  }

  // 今撫でられる状態か（歩いている・ジャンプしている・食べているときは撫でられない）
  get canPet() {
    return ['idle', 'sit', 'lie', 'lick', 'sleep', 'heso', 'belly', 'knead'].includes(this.state) && this.cat.ready && !this.cat.jumping;
  }

  // zone … 撫でられている場所（cat.js の petAt）  side … 体の左(1)か右(-1)か
  setPetting(on, zone = 'head', side = 1) {
    if (on && this.petting) {
      this.petZone = zone;
      this.cat.petAt(zone, side);
      return true;
    }
    if (on === this.petting) return this.petting;
    if (on && !this.canPet) return false;
    this.petting = on;
    this.petZone = on ? zone : null;
    if (on) this.cat.petAt(zone, side); // 丸まって寝ているときは、起きずに寝たまま撫でられる
    else this.cat.setCaress(false);
    this.onChange?.(this.state);
    return on;
  }

  // 撫でられているあいだの気持ち。場所の好ききらいで、喜んだりいやがったりする
  //   好き：あご・頬・頭・背中・しっぽの付け根  苦手：しっぽ・前足・（なついていないうちは）おなか
  #feel(dt) {
    const a = this.getAffection();
    const rolled = this.state === 'belly' || this.state === 'heso';
    const like = { chin: 1.3, cheek: 1.2, head: 1, rump: 0.9, back: 0.7, belly: rolled ? 1 : (a - 0.45) * 2, paw: rolled ? 0.5 : -0.7, tail: -1 }[this.petZone] ?? 0.5;
    if (this.state === 'sleep' && this.cat.style !== '') return; // ぐっすり
    if (like < 0) {
      this.annoyed = (this.annoyed ?? 0) - like * dt;
      if (this.annoyed > 1 + 3 * a) {
        this.annoyed = 0;
        this.bliss = 0;
        this.onEvent?.(`no-${this.petZone}`);
        if (this.perch) this.#leavePerch();
        else this.#travel({ action: 'sit' });
      }
      return;
    }
    this.annoyed = Math.max(0, (this.annoyed ?? 0) - dt * 0.5);
    this.bliss = (this.bliss ?? 0) + like * dt;
    if (this.bliss < 6 || rolled || !['idle', 'sit', 'lie'].includes(this.state)) return;
    // うっとりしてくると、ごろんと転がっておなかを見せたり、ふみふみしたりする
    this.bliss = -4;
    const soft = !this.perch || SOFT.includes(this.perch.id);
    const wide = !this.perch || WIDE.includes(this.perch.id);
    if (wide && a > 0.35 && Math.random() < 0.3 + 0.6 * a) {
      this.enter('belly');
      this.onEvent?.('belly');
    } else if (soft && Math.random() < 0.3 + 0.5 * a) this.enter('knead');
  }

  // どこかへ向かう。ジャンプ中なら着地してから、高い所にいたら降りてから
  #approach(trip) {
    this.climb = null;
    this.#stopPlay();
    this.meet?.cancel();
    if (this.state === 'jump' && this.jumpPlan) {
      this.pending = () => this.#approach(trip);
      return;
    }
    if (this.perch) {
      this.afterDown = () => this.#approach(trip);
      this.#leavePerch();
      return;
    }
    this.#travel(trip);
  }

  // すりすり：いちばん近い家具に、体の横を寄せる
  #leanOn() {
    const p = this.cat.root.position;
    this.lean = null;
    let best = 0.35;
    for (const o of this.world[this.zone].obstacles) {
      if (o.h < 0.2) continue;
      const nx = THREE.MathUtils.clamp(p.x, o.minX, o.maxX);
      const nz = THREE.MathUtils.clamp(p.z, o.minZ, o.maxZ);
      const d = Math.hypot(p.x - nx, p.z - nz);
      if (d < 0.02 || d > best) continue;
      best = d;
      // 家具の面に沿った向き（今の向きに近い方）
      const out = Math.atan2(p.x - nx, p.z - nz);
      const r = this.cat.root.rotation.y;
      const along = Math.abs(angleDiff(r, out + Math.PI / 2)) < Math.PI / 2 ? out + Math.PI / 2 : out - Math.PI / 2;
      const gap = 0.04 + 0.025 * this.cat.size;
      this.lean = { face: along, pos: new THREE.Vector3(nx + Math.sin(out) * gap, p.y, nz + Math.cos(out) * gap) };
      // 家具が体の左にあれば 1、右にあれば -1
      this.cat.rubSide = Math.sin(out + Math.PI - along) > 0 ? 1 : -1;
    }
  }

  #updateLean(dt) {
    const p = this.cat.root.position;
    const d = this.lean.pos.clone().sub(p).setY(0);
    const step = Math.min(d.length(), 0.12 * dt);
    if (step > 0.0005) p.add(d.setLength(step));
  }

  // ===================== おもちゃ遊び =====================

  #beginPlay() {
    if (this.perch || this.zone !== 'inside' || !this.play?.start()) return this.enter('idle');
    this.#set('play');
  }

  // 「遊ぶ」ボタン：ねこじゃらしで遊びに来る
  startWandPlay() {
    if (!this.play || this.goingForTreat || this.visiting) return 'busy';
    if (this.state === 'play' && this.play.wandMode) return 'come';
    if (this.state === 'sleep' && Math.random() > 0.25 + 0.4 * this.getAffection()) return 'sleeping';
    this.meet?.cancel();
    if (this.state === 'jump' && this.jumpPlan) {
      this.pending = () => this.startWandPlay();
      return 'come';
    }
    if (this.perch || this.zone !== 'inside') {
      // 高い所や庭にいたら、まず部屋の床のねこじゃらしの近くまで来る
      this.#approach({ zone: 'inside', pos: this.#nearFree(this.play.toys.wand.pos), playWand: true, speed: 0.8 });
      return 'come';
    }
    this.#beginWand();
    return 'come';
  }

  #beginWand() {
    this.#stopPlay();
    this.play.startWand();
    this.#set('play');
  }

  stopWandPlay() {
    if (this.state === 'play' && this.play.wandMode) this.endPlay();
    else if (this.arrival?.playWand) this.enter('sit');
  }

  // 遊び終えた：ひと息ついて、毛づくろいやごはんへ
  endPlay() {
    this.play.stop();
    this.state = 'idle';
    const r = Math.random();
    this.mind.followUp = r < 0.55 ? (Math.random() < 0.5 ? 'groom' : 'lick') : null;
    this.enter(r < 0.8 ? 'sit' : 'lie', -4);
  }

  #stopPlay() {
    if (this.state === 'play' && this.play?.active) this.play.stop();
    this.watch = null;
  }

  // ===================== 場所と道 =====================

  // 部屋の床のその点に、猫が立てるか
  isFree(p, zone = 'inside') {
    const { bounds: b, nav } = this.world[zone];
    return p.x >= b.minX && p.x <= b.maxX && p.z >= b.minZ && p.z <= b.maxZ && nav.open(p.x, p.z, 0.05);
  }

  #nearFree(p) {
    for (let r = 0.3; r < 1.5; r += 0.2) for (let a = 0; a < 6.28; a += 0.8) {
      const q = new THREE.Vector3(p.x + Math.sin(a) * r, 0, p.z + Math.cos(a) * r);
      if (this.isFree(q)) return q;
    }
    return new THREE.Vector3(0, 0, 0.5);
  }

  #randomSpot(zone, from) {
    const { bounds: b, nav } = this.world[zone];
    for (let i = 0; i < 60; i++) {
      const p = new THREE.Vector3(rand(b.minX, b.maxX), 0, rand(b.minZ, b.maxZ));
      const d = p.distanceTo(from);
      if (nav.open(p.x, p.z, 0.2) && d > 0.9 && (d < 3.2 || i > 30)) return p;
    }
    return zone === 'garden' ? new THREE.Vector3(0, 0, -4.5) : new THREE.Vector3(0, 0, 0.5);
  }

  #buildPath(dest, target) {
    const from = this.zone;
    const { door } = this.world;
    const pos = this.cat.root.position.clone();
    if (dest !== from) {
      const near = from === 'inside' ? door.inside : door.outside;
      const far = from === 'inside' ? door.outside : door.inside;
      target ??= this.#randomSpot(dest, far);
      this.path = [...this.world[from].nav.path(pos, near), far.clone(), ...this.world[dest].nav.path(far, target)];
    } else {
      target ??= this.#randomSpot(dest, pos);
      this.path = this.world[dest].nav.path(pos, target);
    }
    this.goal = { zone: dest, pos: target };
    this.stuck = 0;
    this.tries = 0;
  }

  // 床や地面から直接飛び乗れて、空いている場所
  #groundPerches(zone) {
    const night = isNight(this.getHour());
    const heavy = this.cat.look.body === 'fat' ? 0.75 : this.cat.look.body === 'kitten' ? 0.65 : 9; // 太った猫と子猫は、高い所へは飛べない
    return this.world.perches.filter((p) => p.zone === zone && p.base && !p.outside && p.top.y < heavy && this.#available(p) && !(night && p.id.startsWith('fence')));
  }

  #perchById(id) {
    return this.world.perches.find((p) => p.id === id);
  }

  #available(p) {
    return !!p && (!p.by || p.by === this);
  }

  #reserve(p) {
    if (this.reserved && this.reserved !== p && this.reserved !== this.perch) this.reserved.by = null;
    this.reserved = p;
    if (p) p.by = this;
  }

  // 乗っている場所と、取っておいた場所を手放す
  release() {
    if (this.perch) this.perch.by = null;
    if (this.reserved) this.reserved.by = null;
    this.perch = null;
    this.reserved = null;
  }

  // ===================== ジャンプ =====================

  // 今いる場所から to へ飛ぶ（立ち上がってから踏み切る）
  jumpTo(to, opts, done) {
    this.#stopPlay();
    this.speed = 0;
    this.jumpPlan = { to, opts: { hits: this.#hits, ...opts }, done, started: false };
    this.#set('jump');
    this.cat.setPose('stand');
  }

  // 飛んでいる途中の点 p（足の高さ）が、家具にめり込んでいるか
  #hits = (p, from, to) => {
    const inside = (o, q, m = 0) => q.x > o.minX + m && q.x < o.maxX - m && q.z > o.minZ + m && q.z < o.maxZ - m;
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dz) || 1;
    const nose = { x: p.x + (dx / d) * 0.1, z: p.z + (dz / d) * 0.1 }; // 体の前の方も調べる
    for (const zone of [this.world.inside, this.world.garden]) {
      for (const o of zone.obstacles) {
        // 着地点や出発点がその家具の「中」や「下の段」なら、中に入れる家具なので調べない
        if ((inside(o, to) && to.y < o.h - 0.03) || (inside(o, from) && from.y < o.h - 0.03)) continue;
        if (p.y < o.h - 0.02 && (inside(o, p, 0.04) || inside(o, nose, 0.04))) return true;
      }
    }
    return false;
  };

  // 飛び乗ったところ
  #onPerch(perch, { leaving = false, then = null } = {}) {
    if (this.perch && this.perch !== perch) this.perch.by = null;
    this.perch = perch;
    this.reserved = perch;
    perch.by = this;
    this.stay = 0;
    this.path = [];
    this.#set('walk'); // 向き直りは「その場で歩く」処理を使う
    // カメラの前の棚へ登っている途中なら、次の段へ
    if (this.climb && !leaving) {
      if (perch.id === this.climb) {
        this.climb = null;
        this.arrival = { face: perch.faceTop, action: 'camera' };
        return;
      }
      const next = [].concat(perch.next ?? []).map((id) => this.#perchById(id)).find((p) => p && (p.id === this.climb || [].concat(p.next ?? []).includes(this.climb)));
      if (next && this.#available(next)) return this.#hop(next);
      this.climb = null;
    }
    const wobble = rand(-0.25, 0.25); // 座る向きも毎回少し変える
    if (leaving) this.arrival = { action: 'idle', extra: -3, leave: true };
    else this.arrival = { face: perch.faceTop + wobble, action: then ?? this.#firstAction(perch) };
  }

  #firstAction(perch) {
    const m = this.mind;
    const like = { sleep: m.pull('sleepy'), groom: m.pull('dirty'), sit: 1, idle: 0.5, lie: 1, camera: 2 };
    return pick(Object.entries(perch.actions).map(([a, w]) => ({ a, w: w * like[a] * m.fresh(a, 160) }))).a;
  }

  // 降りる：降りる先を決めて、そちらへ向いてから飛ぶ
  #leavePerch() {
    const p = this.perch;
    const lower = p.downTo && this.#perchById(p.downTo);
    if (lower && !this.#available(lower) && (this.waited = (this.waited ?? 0) + 1) < 4) return this.enter('sit'); // 下の段にほかの猫がいるので待つ
    this.waited = 0;
    const to = p.down.clone();
    if (!lower) {
      const nav = this.world[p.zone].nav;
      const q = to.clone().add(new THREE.Vector3(rand(-0.15, 0.15), 0, rand(-0.15, 0.15)));
      if (nav.open(q.x, q.z)) to.copy(q);
      to.y = this.#ground(to.x, to.z);
    }
    this.path = [];
    this.arrival = { jumpDown: p, to };
    this.#set('walk');
    this.cat.setPose('stand'); // 座っていたり寝ていたりしたら、まず立ち上がる
  }

  // ===================== 塀の外から来る・帰る（herd.js から） =====================

  // 塀の外の点 from に立ち、塀に飛び乗って、庭へ降りる
  arriveOver(gate) {
    this.visiting = true;
    const root = this.cat.root;
    root.position.copy(gate.out);
    root.rotation.y = Math.atan2(gate.top.x - gate.out.x, gate.top.z - gate.out.z);
    this.jumpTo(gate.top.clone(), { clear: 0.08 }, () => {
      this.path = [];
      this.arrival = { face: gate.inward, call: () => {
        // 塀の上で庭の様子をうかがってから降りる
        this.enter('sit', -3);
        this.after = () => this.#turnAndJump(gate.in.clone(), () => {
          this.visiting = false;
          this.enter(Math.random() < 0.6 ? 'sniff' : 'idle');
        });
      } };
      this.#set('walk');
    });
  }

  // 塀の下の抜け穴から入ってくる（塀をこえられない子猫など）
  arriveThrough(gate) {
    this.visiting = true;
    const root = this.cat.root;
    root.position.copy(gate.out);
    root.rotation.y = gate.inward;
    this.gait = 0.26;
    this.path = [gate.in.clone()];
    this.goal = null;
    this.arrival = { call: () => {
      this.visiting = false;
      this.enter('sniff');
    } };
    this.#set('walk');
  }

  leaveThrough(gate, done) {
    this.visiting = true;
    this.#approach({ zone: 'garden', pos: gate.in.clone(), face: gate.inward + Math.PI, call: () => {
      this.path = [gate.out.clone()];
      this.arrival = { call: done };
      this.#set('walk');
    } });
  }

  // 庭から塀をこえて帰る。いなくなったら done を呼ぶ
  leaveOver(gate, done) {
    this.visiting = true;
    this.#approach({ zone: 'garden', pos: gate.in.clone(), call: () => {
      this.#turnAndJump(gate.top.clone(), () => {
        this.enter('idle', -3);
        this.after = () => this.#turnAndJump(gate.out.clone(), done);
      });
    } });
  }

  // to の方を向いてから飛ぶ
  #turnAndJump(to, done) {
    this.path = [];
    this.arrival = { jumpTo: to, done };
    this.#set('walk');
    this.cat.setPose('stand');
  }

  // ===================== 毎フレーム =====================
  update(dt) {
    this.turnErr = 0;
    if (!this.cat.ready) return;
    this.mind.update(dt, this.state === 'walk' && this.arrival?.zoom !== undefined ? 'zoom' : this.state, this.getHour());

    if (this.state === 'jump') return this.#updateJump();
    this.#fall(dt);
    if (this.state === 'play') return this.play.update(dt);
    if (this.state === 'social') return; // social.js が動かす
    if (this.state === 'camera') return this.#updatePeek(dt);
    if (this.state === 'walk') {
      if (!this.cat.canMove) {
        // 座っている・寝ているところから立ち上がる途中は、まだ動かない
        this.speed = 0;
        this.turnRate = 0;
      } else if (!this.path.length) this.#arrive(dt);
      else {
        this.#follow(dt, this.gait);
        this.#unstick();
      }
      return;
    }
    this.halt(dt);
    if (this.state === 'rub' && this.lean) this.#updateLean(dt);

    // 撫でられているあいだは、その場にとどまる
    // ただし続けて撫でられすぎると満足して離れていく（なついているほど長く撫でさせてくれる）
    if (this.petting) {
      this.petTime += dt;
      this.#feel(dt);
      if (!this.petting) return;
      if (this.petTime > 20 + 50 * this.getAffection()) {
        this.petTime = 0;
        this.onEvent?.('enough');
        if (this.perch) this.#leavePerch();
        else this.#travel({ action: 'sit' });
      }
      return;
    }
    this.bliss = Math.max(0, (this.bliss ?? 0) - dt * 0.4);
    this.petTime = Math.max(0, this.petTime - dt * 0.5); // 撫でていないと、だんだん落ち着く

    this.timer -= dt;
    if (this.timer <= 0) this.#finish();
  }

  // 今の行動が終わった
  #finish() {
    const done = this.state;
    const m = this.mind;
    if (done === 'eat') {
      this.goingForTreat = false;
      this.onEvent?.('ate');
    }
    if (this.after) {
      const f = this.after;
      this.after = null;
      return f();
    }
    if (this.leaving && this.perch) {
      this.leaving = false;
      return this.#leavePerch();
    }
    // 自然な続き：食べたら毛づくろい、毛づくろいのあとは眠くなる、起きたら爪とぎ
    const r = Math.random();
    if ((done === 'eat' || done === 'meal') && r < 0.75) m.followUp = r < 0.4 ? 'lick' : 'groom';
    else if ((done === 'groom' || done === 'lick') && m.need.sleepy > 0.5 && r < 0.4) m.followUp = 'sleep';
    else if (done === 'knead') m.followUp = r < 0.6 ? 'sleep' : 'lie';
    else if (done === 'belly' && r < 0.4) m.followUp = 'heso';
    else if (done === 'lie' && m.need.sleepy > 0.55 && r < 0.6) m.followUp = 'sleep';
    else if (done === 'sleep') {
      m.need.sleepy *= 0.5;
      if (r < 0.3 && !this.perch && this.zone === 'inside') m.followUp = 'scratch';
      else if (r < 0.55) m.followUp = 'groom';
    }
    this.#choose();
  }

  #updateJump() {
    this.turnRate = 0;
    const j = this.jumpPlan;
    if (!j.started) {
      if (this.cat.canMove) {
        this.cat.jump(j.to, j.opts);
        j.started = true;
      }
      return;
    }
    if (this.cat.jumping) return;
    this.jumpPlan = null;
    j.done();
    if (this.pending) {
      // ジャンプ中に呼ばれていたら、着地してから向かう
      const f = this.pending;
      this.pending = null;
      f();
    }
  }

  // その場所の床の高さ（デッキの上など）
  #ground(x, z) {
    return z < DOOR_Z ? this.world.garden.groundY?.(x, z) ?? 0 : 0;
  }

  // 重力：足元に何もなければ落ちる。小さな段差は、足の運びに合わせてなめらかに上がる
  #fall(dt) {
    if (this.cat.jumping || this.perch || (this.visiting && this.cat.root.position.y > 0.5)) return;
    const p = this.cat.root.position;
    const y = this.#ground(p.x, p.z);
    if (p.y > y + 0.04) {
      this.fallSpeed += GRAVITY * dt;
      p.y = Math.max(y, p.y - this.fallSpeed * dt);
    } else {
      this.fallSpeed = 0;
      p.y += (y - p.y) * Math.min(1, dt * 10);
    }
  }

  // path の点を順にたどって進む。着いたら true
  #follow(dt, speed) {
    const root = this.cat.root;
    // 通り過ぎてよい途中の点は、少し手前で次へ向かう（角を丸く曲がる）
    const near = (p, r) => Math.hypot(p.x - root.position.x, p.z - root.position.z) < r;
    while (this.path.length > 1 && near(this.path[0], 0.16)) this.path.shift();
    const next = this.path[0];
    const dx = next.x - root.position.x;
    const dz = next.z - root.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.05) {
      this.path.shift();
      return !this.path.length;
    }
    const fast = speed > 0.6;
    const err = this.steer(dt, Math.atan2(dx, dz), this.speed > 0.1 ? (fast ? 3.6 : 2.0) : 3.0);
    // 目的地とのずれが小さければ、歩きながら弧を描いて曲がる
    // 横や後ろなら、立ち止まってそちらへ向き直ってから歩き出す
    let want = err < 0.45 ? speed : err < 1.1 ? speed * 0.5 : fast && this.speed > 0.5 ? speed * 0.3 : 0;
    if (this.path.length === 1) want = Math.min(want, 0.14 + dist * (fast ? 2.4 : 1.6)); // 手前でゆるめる
    if (this.speed < 0.06 && err > 0.6) want = 0;
    this.speed += (want - this.speed) * Math.min(1, dt * (fast ? 4.5 : 3.5));
    const step = Math.min(dist, this.speed * dt);
    // すぐそばの点は向きがずれていても通り過ぎないよう、点の方へ寄せる
    const pull = dist < 0.15 ? 1 - dist / 0.15 : 0;
    root.position.x += (Math.sin(root.rotation.y) * (1 - pull) + (dx / dist) * pull) * step;
    root.position.z += (Math.cos(root.rotation.y) * (1 - pull) + (dz / dist) * pull) * step;
    this.squeeze = Math.max(0, (this.squeeze ?? 0) - dt);
    this.#pushOut();

    // 0.8秒ごとに「進めているか」を調べる（家具やほかの猫に引っかかっていないか）
    const c = (this.probe ??= { t: 0, x: 0, z: 0, r: 0 });
    c.t += dt;
    if (c.t > 0.8) {
      const moved = Math.hypot(root.position.x - c.x, root.position.z - c.z) + Math.abs(root.rotation.y - c.r) * 0.2;
      this.stuck = moved < 0.05 ? this.stuck + c.t : 0;
      if (this.stuck > 0) this.squeeze = 1.2;
      this.probe = { t: 0, x: root.position.x, z: root.position.z, r: root.rotation.y };
    }
    return false;
  }

  // 体（胸と腰の2つの円）が家具に当たっていたら、外へ押し出す
  #pushOut() {
    const { obstacles } = this.world[this.zone];
    const root = this.cat.root;
    const p = root.position;
    if (p.y > 0.1) return;
    const r = 0.07;
    // 狭い所で進めなくなったら、少しのあいだ体の中心だけで判定して、すり抜ける
    for (const off of this.squeeze > 0 ? [0] : [0.12, -0.12]) {
      const x = p.x + Math.sin(root.rotation.y) * off * this.cat.size;
      const z = p.z + Math.cos(root.rotation.y) * off * this.cat.size;
      for (const o of obstacles) {
        // 家具のいちばん近い点から離れる向きに押す（角が丸くなるので、角に沿ってするりと曲がれる）
        const nx = THREE.MathUtils.clamp(x, o.minX, o.maxX);
        const nz = THREE.MathUtils.clamp(z, o.minZ, o.maxZ);
        const gap = Math.hypot(x - nx, z - nz);
        if (gap >= r) continue;
        if (gap > 0.001) {
          const d = Math.min(r - gap, 0.03); // 一度に大きく動かさない（飛んだように見えるため）
          p.x += ((x - nx) / gap) * d;
          p.z += ((z - nz) / gap) * d;
          continue;
        }
        // 中に入ってしまっていたら、いちばん近い面から出す
        const push = [x - o.minX, o.maxX - x, z - o.minZ, o.maxZ - z];
        const k = push.indexOf(Math.min(...push));
        if (k === 0) p.x -= 0.03;
        if (k === 1) p.x += 0.03;
        if (k === 2) p.z -= 0.03;
        if (k === 3) p.z += 0.03;
      }
    }
  }

  // ----- catPlay.js と social.js も使う、体の動かし方 -----

  // target へ向かって進む（家具はよける）。着いたら true
  moveTo(dt, target, speed) {
    if (!this.cat.canMove) {
      this.halt(dt, true);
      return false;
    }
    this.replan = (this.replan ?? 0) - dt;
    if (this.replan <= 0 || !this.path.length) {
      this.path = this.world[this.zone].nav.path(this.cat.root.position, target);
      this.replan = 0.4;
    }
    return this.#follow(dt, speed);
  }

  // その場で angle の方へ向く。戻り値：残りのずれ
  faceTo(dt, angle) {
    this.speed += (0 - this.speed) * Math.min(1, dt * 8);
    if (!this.cat.canMove) {
      this.turnRate = 0;
      return Math.abs(angleDiff(this.cat.root.rotation.y, angle));
    }
    return this.steer(dt, angle, 3.0);
  }

  // 止まる
  halt(dt, now = false) {
    this.speed = now ? 0 : this.speed * Math.max(0, 1 - dt * 7);
    this.turnRate = now ? 0 : this.turnRate * Math.max(0, 1 - dt * 9);
  }

  // want の方へ向きを変える。戻り値：まだ残っている向きのずれ（ラジアン）
  //   「あとどれだけで止まれるか」から速さを決めるので、行き過ぎて戻ることがない
  //   （ブレーキの距離の式 v² = 2 × 加速度 × 残り）
  steer(dt, want, maxRate) {
    const root = this.cat.root;
    let err = angleDiff(root.rotation.y, want);
    // 真後ろ近くでは左右どちらの回りもほぼ同じ。回り始めた向きを変えない
    if (Math.abs(err) > 2.4 && this.turnRate * err < 0 && Math.abs(this.turnRate) > 0.2) err -= Math.sign(err) * 2 * Math.PI;
    this.turnErr = err;
    const acc = 9;
    const target = Math.sign(err) * Math.min(maxRate, Math.sqrt(2 * acc * 0.6 * Math.abs(err)));
    this.turnRate += THREE.MathUtils.clamp(target - this.turnRate, -acc * dt * 1.6, acc * dt * 1.6);
    const step = this.turnRate * dt;
    if (Math.abs(err) < 0.015 || (step * err > 0 && Math.abs(step) >= Math.abs(err))) {
      root.rotation.y += err;
      this.turnRate = 0;
      return 0;
    }
    root.rotation.y += step;
    return Math.abs(err);
  }

  // 目的地に着いたとき
  #arrive(dt) {
    const root = this.cat.root;
    const a = this.arrival ?? {};
    // 飛ぶときは、着地点の方を向く（そのとき立っている場所から計算する）
    const to = a.perch ? (a.jump ??= this.#landing(a.perch)) : a.jumpDown ? a.to : a.jumpTo ?? null;
    const face = to ? Math.atan2(to.x - root.position.x, to.z - root.position.z) : a.face;
    if (face !== undefined) {
      if (this.faceTo(dt, face) > (to ? 0.12 : 0.06)) return;
    } else this.halt(dt);
    if (this.speed > 0.05) return;
    this.speed = 0;
    this.turnRate = 0;
    if (a.perch) return this.jumpTo(to, { clear: a.perch.clear }, () => this.#onPerch(a.perch, { then: a.then }));
    if (a.jumpDown) return this.#jumpDown(a.jumpDown, to);
    if (a.jumpTo) return this.jumpTo(to, { clear: 0.06 }, a.done);
    if (a.call) return a.call();
    if (a.playWand) return this.#beginWand();
    // すりすりする前に、家具に沿って向き直る
    if (a.action === 'rub' && !a.aligned) {
      this.#leanOn();
      if (this.lean) return void (this.arrival = { ...a, face: this.lean.face, aligned: true });
    }
    if (a.zoom > 0) return this.#travel({ speed: rand(1.4, 1.9), zone: this.zone, action: 'idle', zoom: a.zoom - 1 });
    if (a.called) this.onEvent?.('arrived');
    if (a.action === 'camera') return this.#lens() ? this.#peek() : this.enter('sit');
    this.enter(a.action ?? 'idle', a.extra);
    this.leaving = !!a.leave;
    if (a.attend) this.cat.attend(a.attend); // カメラの前に来たら、こちらをじっと見る
  }

  // 着地点：広い場所なら毎回少しずつ変える
  #landing(p) {
    const s = p.spread ?? 0;
    return p.top.clone().add(new THREE.Vector3(rand(-s, s), 0, rand(-s, s)));
  }

  // 飛び降りる（降りた先が下の段なら、そこで少し止まってからまた降りる）
  #jumpDown(p, to) {
    this.jumpTo(to, { clear: 0.04 }, () => {
      const lower = p.downTo && this.#perchById(p.downTo);
      if (lower) return this.#onPerch(lower, { leaving: true });
      this.release();
      const f = this.afterDown;
      this.afterDown = null;
      if (f) f(); // 呼ばれて降りてきたので、そのまま向かう
      else this.enter('idle', -2);
    });
  }

  // 歩いている途中で進めなくなったときの後始末
  #unstick() {
    if (!this.path.length || this.stuck < 1.6) return;
    this.stuck = 0;
    this.tries = (this.tries ?? 0) + 1;
    if (this.tries < 3 && this.goal) {
      const t = this.tries;
      this.#buildPath(this.goal.zone, this.goal.pos);
      this.tries = t;
      return;
    }
    // あきらめる
    const last = this.path[this.path.length - 1];
    if (last.distanceTo(this.cat.root.position) < 0.25 || this.visiting) return (this.path = []);
    this.#reserve(null);
    this.climb = null;
    if (this.arrival?.action === 'eat') this.goingForTreat = false;
    this.enter('idle');
  }

  // アプリを開いたとき：時間帯に合った場所と行動の「途中」から始める
  // （このあと herd.js が、しばらくぶん時間を早送りする）
  startSomewhere() {
    const m = this.mind;
    const root = this.cat.root;
    const act = activity(this.getHour());
    m.need.sleepy = THREE.MathUtils.clamp(1 - act + rand(-0.25, 0.25), 0.05, 1);
    const night = isNight(this.getHour());
    const zone = this.resident || Math.random() < 0.6 ? (Math.random() < (night ? 0.03 : 0.2) ? 'garden' : 'inside') : 'garden';
    const beds = this.#groundPerches(zone);
    if (beds.length && Math.random() < 0.75 - 0.35 * act) {
      const perch = pick(beds.map((p) => ({ p, w: 0.5 + (p.actions.sleep ?? 0) }))).p;
      root.position.copy(this.#landing(perch));
      root.rotation.y = perch.faceTop + rand(-0.3, 0.3);
      this.perch = this.reserved = perch;
      perch.by = this;
      this.stay = 0;
      this.enter(Math.random() < m.need.sleepy ? 'sleep' : this.#firstAction(perch));
    } else {
      root.position.copy(this.#randomSpot(zone, new THREE.Vector3(9, 0, 9)));
      root.position.y = this.#ground(root.position.x, root.position.z);
      root.rotation.y = rand(-Math.PI, Math.PI);
      this.#choose();
    }
  }

  // social.js から：猫どうしの関わりを始める／終える
  beginSocial(meet) {
    this.#stopPlay();
    this.meet = meet;
    this.path = [];
    this.#set('social');
  }

  endSocial(next = 'sit', extra = -4) {
    this.meet = null;
    this.watch = null;
    if (this.state !== 'social') return;
    if (next === 'flee') return this.#travel({ speed: 1.3, action: 'sit', zone: this.zone });
    if (next === 'away') return this.#travel({ action: 'sit', zone: this.zone });
    this.enter(next, extra);
  }
}

// 角度の差を -π〜π にそろえる（359°と1°の差を2°と考えるため）
export function angleDiff(a, b) {
  return Math.atan2(Math.sin(b - a), Math.cos(b - a));
}
