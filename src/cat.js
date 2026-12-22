// 猫の見た目と体の動きを担当するファイル
//
// ・見た目は購入した3Dモデル（Cats Family / billl90）を使う
//   モデルには「骨」と、骨の動き（アニメーションクリップ）が100種類以上入っている
// ・ここでは、猫の気分（catBrain.js）に合わせてクリップを選び、なめらかにつなぐ
//     例）座る：「座り始め」→「座ったまま（何種類かを順に）」→ 立つときに「座り終わり」
// ・さらにプログラムで「まばたき」「カメラの方を見る」を上乗せする
//
// 外から使う窓口（前の仮モデルと同じ）
//   cat.root            … 部屋に置く本体（位置と向きはここを動かす）
//   cat.setPose(名前)   … 'stand' 'sit' 'sleep' 'groom' 'sniff' のどれかへ移る
//   cat.update(dt, t, { walkSpeed, turnRate, turnErr, lookAt }) … 毎フレーム呼んで体を動かす
//       walkSpeed：進む速さ  turnRate：回る速さ（プラスで左回り）
//       turnErr：向きたい方向まであと何ラジアンか（この大きさで動きを変える）  lookAt：カメラの位置
//   cat.canMove         … 今すぐ歩き出せるか（座っているときは立ち上がるまで false）
//   cat.jump(着地点, { clear, hits, grab }) … その点へジャンプする（cat.jumping が false に戻ったら着地済み）
//   new Cat(look)       … look で体型・毛柄・大きさを選ぶ（catLooks.js の一覧）
//   cat.setCaress(true/false) … 撫でられている／撫でるのをやめた（撫でられたときの動きに切り替える）
//   cat.attend(秒)      … しばらくカメラ（＝見ている人）の方をじっと見る
//   cat.fondness        … なつき度（0〜1）。大きいほどよくこちらを見て、ゆっくりまばたきをする
//   cat.say(秒)         … その秒数だけ口を開ける（鳴き声に合わせる）
//   cat.onClip          … クリップが切り替わるたびに名前を知らせる先（音を鳴らすのに使う）
//   cat.strike(名前, 姿勢) … 遊びの動き（飛びかかる・前足で叩く）を今すぐ流す。終わったら「姿勢」に戻る
//   cat.yawn()          … 静かな動きになったら、あくびをする
//   cat.wiggle(秒)      … お尻をフリフリする（飛びかかる前）
//   cat.lickLens(秒) / cat.rubLean(秒, 側) … カメラをなめる／体を押しつける
//   cat.petAt(場所, 側) … 撫でられている場所（'head' 'cheek' 'chin' 'back' 'rump' 'tail' 'paw' 'belly'）
//   cat.setCollar(色)   … 首輪をつける（null で外す）
//   cat.clipName / cat.clipTime … 今流しているクリップの名前と、始まってからの秒数
//
// 猫の正面は +z 方向。単位はメートル

import * as THREE from 'three';
import { loadCat } from './catModel.js';
import { applyPose, bellyUp, learnRest, curl, knead, wiggle, yawn, lickLens, rubLean, PET, Layer, lidClosed } from './catMoves.js';
import { addCollar } from './collar.js';

const GRAVITY = 9.8;

const SCALE = 0.95; // モデルの大きさ（1でおよそ体長45cm・しっぽ込み78cm）
// 足の動きを等速で再生したときに進む速さ(m/秒)。前足が床についている間の動きから測った値（体の大きさを掛けて使う）
const NATURAL_SPEED = {
  Walk_F_IP: 0.36,
  Trot_F_IP: 0.93, // 小走り
  Run_F_IP: 1.9, // 走る
  Crouch_F_IP: 0.2, // 身を低くして忍び寄る
};
const FADE = 0.35; // クリップを切り替えるときに混ぜる時間（秒）

// 姿勢ごとの「プログラム」
//   enter：その姿勢になるときに1回ずつ流すクリップ
//   loop ：その姿勢のあいだ、重みつきで選んでくり返すクリップ
//   exit ：その姿勢をやめるときに流すクリップ
//   base ：体の形（立つ・座る・香箱座り・横向き）。形が変わるときだけ、つなぎの動きを入れる
//   asleep：眠っているか（寝入る動きと、目を覚ます動きが入る）
//   hold ：[クリップ, 秒] その瞬間の形で止めて、土台にする
//   move ：クリップの上に重ねる、自作の動き（catMoves.js）。in / out は重ね始めと終わりにかける秒数
//   slow ：体を転がすなど大きく変わる動き。やめるときは、元の形に戻ってから次へ進む
const SLEEP_BELLY = { base: 'belly', asleep: true, loop: { Lie_belly_sleep: 1 } };
const SLEEP_SIDE = { base: 'side', asleep: true, loop: { Lie_side_sleep: 1 } };
// アンモニャイト：頭としっぽがくっつくくらい、まん丸になって眠る
const SLEEP_CURL = { base: 'side', asleep: true, loop: { Lie_side_sleep: 1 }, move: (t) => curl(t), in: 2.5, out: 1.2, name: 'curl' };
const rolled = (t, cat) => bellyUp(t, { awake: cat.awake, paddle: cat.paddle });
const ROLL = { base: 'side', hold: ['Lie_side_loop_2', 2.4], loop: { Lie_side_loop_2: 1 }, move: rolled, in: 1.9, out: 1.3, slow: true };
const PROGRAMS = {
  stand: {
    // Idle_3は鳴く、Idle_4は伸び、Scratchingは後ろ足で耳をかく
    loop: { Idle_8: 5, Idle_1: 4, Idle_3: 0.8, Idle_2: 2, Idle_4: 0.6, Scratching: 0.4 },
  },
  // 1:じっと座る 2:あたりを見回す 3:胸の毛づくろい 4:前足をなめる
  sit: { base: 'sit', loop: { Sit_loop_1: 4, Sit_loop_2: 3, Sit_loop_3: 0.6, Sit_loop_4: 0.6 } },
  // 座ったまま毛づくろいを続ける（ほかの猫をなめてあげるときにも使う）
  lick: { base: 'sit', loop: { Sit_loop_3: 2, Sit_loop_4: 2 } },
  sleep: [SLEEP_SIDE, SLEEP_BELLY, SLEEP_CURL],
  heso: { ...ROLL, awake: 0 }, // へそ天で寝る
  belly: { ...ROLL, awake: 1 }, // おなかを見せて、撫でてほしがる
  knead: { base: 'sit', loop: { Sit_loop_1: 1 }, move: (t) => knead(t), in: 0.8, out: 0.6 }, // ふみふみ
  // 起きたまま横になってくつろぐ
  lie: [
    { base: 'belly', loop: { Lie_belly_loop_1: 3, Lie_belly_loop_2: 2, Lie_belly_loop_3: 1 } },
    { base: 'side', loop: { Lie_side_loop_1: 3, Lie_side_loop_2: 2 } },
  ],
  groom: { loop: { Lick: 3, Scratching: 0.6 } }, // 足を上げておしりや後ろ足をなめる／後ろ足で耳をかく
  sniff: { loop: { Idle_5: 3, Idle_7: 2, Idle_6: 1 } }, // 地面のにおいを嗅ぐ
  eat: { enter: ['EatDrink_start'], loop: { Eating: 1 }, exit: ['EatDrink_end'] }, // かがんで食べる
  drink: { enter: ['EatDrink_start'], loop: { Drinking: 1 }, exit: ['EatDrink_end'] }, // かがんで水を飲む
  scratch: { loop: { SharpenClaws_Vert: 1 } }, // 立ち上がって柱で爪をとぐ
  rub: { loop: { Idle_8: 1 }, move: (t, cat) => rubLean(t, cat.rubSide), in: 0.7, out: 0.6 }, // 家具に体をすりつける
  hiss: { enter: ['Combat_start'], loop: { Combat_loop: 1 }, exit: ['Combat_end'] }, // 背中を丸めて威嚇する
  // 遊んでいるとき：立ってじっと獲物（おもちゃ）を見る
  alert: { loop: { Idle_8: 2, Idle_1: 1 } },
  // 身を低くして狙う（お尻を振る動きも入っている）
  crouch: { enter: ['CrouchIdle_start'], loop: { CrouchIdle_loop_1: 2, CrouchIdle_loop_2: 1 }, exit: ['CrouchIdle_end'] },
};
const DOWN = { sit: 'Sit_start', belly: 'Lie_belly_start', side: 'Lie_side_start' }; // 立った姿勢から
const UP = { sit: 'Sit_end', belly: 'Lie_belly_end', side: 'Lie_side_end' }; // 立った姿勢へ
const SHIFT = {
  'sit>belly': 'Trans_Sit_LieBelly', 'sit>side': 'Trans_Sit_LieSide', 'belly>sit': 'Trans_LieBelly_Sit', 'side>sit': 'Trans_LieSide_Sit',
};

// 姿勢 a から b へ移るときに、あいだに流すクリップの列
//   （座る→伏せる→眠る、のように、いちいち立ち上がらずに移る）
function transition(a, b) {
  const list = [];
  if (a.asleep) list.push(`Lie_${a.base}_sleep_end`);
  if (a.base !== b.base) {
    const shift = SHIFT[`${a.base}>${b.base}`];
    if (shift) list.push(shift);
    else {
      if (a.base) list.push(UP[a.base]);
      if (a.asleep && !b.base) list.push('Idle_4'); // 起きて立ったら、伸びをする
      if (b.base) list.push(DOWN[b.base]);
    }
  }
  if (b.asleep) list.push(`Lie_${b.base}_sleep_start`);
  return [...(a.exit ?? []), ...list, ...(b.enter ?? [])];
}

// 途中で打ち切ってよいクリップ（同じ姿勢のままくり返す動き）
// これ以外（座り始め・毛づくろいなど）は、最後まで流してから次へ進む
const INTERRUPTIBLE = new Set([
  'Idle_8', 'Idle_1', 'Idle_3', 'Idle_2', 'Walk_F_IP', 'Turn_L_IP', 'Turn_R_IP',
  'Sit_loop_1', 'Sit_loop_2', 'Sit_loop_3', 'Sit_loop_4',
  'Lie_side_sleep', 'Lie_belly_sleep',
  'Caress_idle', 'Caress_sit', 'Caress_lie', 'Turn180_L_IP', 'Turn180_R_IP', 'Combat_loop',
  'Lie_belly_loop_1', 'Lie_belly_loop_2', 'Lie_belly_loop_3', 'Lie_side_loop_1', 'Lie_side_loop_2',
  'Trot_F_IP', 'Run_F_IP', 'Crouch_F_IP', 'CrouchTurn_L_IP', 'CrouchTurn_R_IP', 'CrouchIdle_loop_1', 'CrouchIdle_loop_2',
]);

// 「カメラの方を見る」をしてよいクリップ（頭を大きく動かす動きでは見ない）
const CAN_LOOK = new Set(['Idle_8', 'Idle_1', 'Sit_loop_1', 'Lie_belly_loop_1']);
// 口や首を自由に動かせる、静かなクリップ（この間だけ、あくびをする）
const CALM = new Set([...CAN_LOOK, 'Lie_side_loop_1', 'Sit_loop_2']);
// 続けて何度もすると不自然な動き：一度したら、この秒数はしない
const COOLDOWN = { Idle_3: 45, Idle_4: 70, Scratching: 60, Idle_2: 14, Sit_loop_3: 16, Sit_loop_4: 16 };

// 歩く・その場で向きを変える動き（体の移動に合わせて、こちらで速さを調整するもの）
const LOCOMOTION = new Set(['Walk_F_IP', 'Trot_F_IP', 'Run_F_IP', 'Turn_L_IP', 'Turn_R_IP', 'Turn180_L_IP', 'Turn180_R_IP', 'Crouch_F_IP', 'CrouchTurn_L_IP', 'CrouchTurn_R_IP']);

// 遊んでいるとき、おもちゃを目で追ってよいクリップ
const CAN_WATCH = new Set(['Lie_belly_loop_1', 'Sit_loop_2', 'Sit_loop_3', 'Sit_loop_4', 'Idle_8', 'Idle_1', 'CrouchIdle_loop_1', 'CrouchIdle_loop_2', 'Crouch_F_IP', 'CrouchTurn_L_IP', 'CrouchTurn_R_IP', 'Walk_F_IP', 'Trot_F_IP', 'Turn_L_IP', 'Turn_R_IP', 'Sit_loop_1']);

// 歩ける姿勢（立っている・遊んでいる・身を低くしている）
const MOVABLE = new Set(['stand', 'alert', 'crouch']);

// 曲がるときにしならせる骨と、その割合（頭に近いほど大きく曲げ、頭が先に曲がる方を向く）
const BEND_BONES = [['spine_02', 0.08], ['spine_03', 0.12], ['spine_04', 0.15], ['spine_05', 0.17], ['neck', 0.2], ['head', 0.28]];
// しっぽは少し遅れて、反対側へ流れるようについてくる
const TAIL_BONES = [['tail_01', 0.15], ['tail_02', 0.2], ['tail_03', 0.22], ['tail_04', 0.22], ['tail_05', 0.21]];

function pickWeighted(table) {
  const entries = Object.entries(table);
  let r = Math.random() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [name, w] of entries) {
    r -= w;
    if (r <= 0) return name;
  }
  return entries[0][0];
}

export class Cat {
  // look … 見た目（catLooks.js）。{ body: 体型, coat: 毛柄, size: 大きさの倍率 }
  constructor(look = {}) {
    this.look = look;
    this.scale = SCALE * (look.size ?? 1);
    // 体の大きさの目安（1 がふつうの大人の猫）。子猫は骨格そのものが小さい
    this.size = this.scale / SCALE * (look.body === 'kitten' ? 0.58 : 1);
    this.lastPlayed = {}; // クリップごとに、最後に流した時刻
    this.clock = 0;
    this.lookYaw = 0; // 今顔が向いている角度（体から見て）
    this.lookPitch = 0;
    this.pitch = 0; // ジャンプ中の体の傾き
    this.root = new THREE.Group(); // 床の上の位置と向き
    this.glow = 0.16;
    this.furs = [];
    this.poseName = 'stand';
    this.program = PROGRAMS.stand;
    this.queue = []; // これから流すクリップの順番待ち
    this.act = null; // 今流しているクリップ（AnimationAction）
    this.actName = '';
    this.ready = false; // モデルの読み込みが終わったか
    this.jumpState = null; // ジャンプ中の情報（しゃがむ→空中→着地）
    this.bend = 0; // 体のしなり具合（ラジアン、プラスで左へ曲がる）
    this.tailBend = 0;
    this.caressClip = null; // 撫でられているあいだ流すクリップ（撫でられていなければ null）
    this.attention = 0; // じっとこちらを見ている残り時間（秒）
    this.slowBlinkIn = 0; // この秒数のあとに「ゆっくりまばたき」をする（0なら予定なし）
    this.fondness = 0.2; // なつき度（0〜1）
    this.sayTime = 0; // 口を開けている残り時間（秒）
    this.mouthOpen = 0; // 口の開き具合（0〜1、なめらかに変わる）
    this.onClip = null;
    this.body = new Layer(); // 姿勢に重ねる自作の動き（へそ天・ふみふみなど）
    this.gesture = new Layer(); // 少しのあいだだけ重ねる動き（あくび・撫でられた反応など）
    this.awake = 0; // 仰向けのとき、起きているか（0〜1）
    this.paddle = 0; // 仰向けで、前足をちょいちょい動かす強さ
    this.wantPaddle = 0;
    this.rubSide = 1; // すりつける側（1:左 -1:右）
    this.unroll = false; // 仰向けから、元の形へ戻っている途中か
    this.held = false; // 1つの形で止めているか
    this.yawnSoon = false;
    this.petZone = null;
    this.collarColor = null;

    // プログラムで上乗せする動きの状態
    this.blinkTimer = 2;
    this.blink = 0; // 0:開いている 〜 1:閉じている
    this.slowBlink = 0; // 「ゆっくりまばたき」（猫の挨拶）の進み具合
    this.lookTimer = 3;
    this.lookWant = false; // カメラを見たい気分か
    this.lookAmount = 0; // 実際に見ている度合い（0〜1、なめらかに変わる）

    this.#load();
  }

  async #load() {
    try {
      const gltf = await loadCat(this.look);
      this.model = gltf.scene;
      this.model.scale.setScalar(this.scale);
      this.model.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          o.frustumCulled = false; // 骨で動くので、見えているのに消える誤判定を防ぐ
          // 毛先は透明部分のある画像で表現されている。縁がギザギザにならないよう
          // 「アルファ・トゥ・カバレッジ」でなめらかにする
          o.material.alphaToCoverage = true;
          o.material.side = THREE.FrontSide;
          // 元の色のままだと部屋の明るさでは黒っぽく沈むので、少し明るくする
          o.material.color.setScalar(this.look.bright ?? 1.45);
          // 影の側の顔も見えるように、毛の色のままほんの少しだけ自分で光らせる
          o.material.emissive.set('#ffffff');
          o.material.emissiveMap = o.material.map;
          o.material.emissiveIntensity = this.glow;
          this.furs.push(o.material);
        }
      });
      this.root.add(this.model);
      this.bones = {};
      this.model.traverse((o) => o.isBone && (this.bones[o.name] = o));
      this.boneSize = this.look.body === 'kitten' ? 0.58 : 1;
      if (this.collarColor) this.#putCollar();
      this.mixer = new THREE.AnimationMixer(this.model);
      this.clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c]));
      // 立った形の骨の向きを覚えておく（仰向けの脚を、正しい向きに曲げるために使う）
      this.mixer.clipAction(this.clips.Idle_8).play();
      this.mixer.update(0);
      learnRest(this.model, this.bones);
      this.mixer.stopAllAction();
      this.ready = true;
      this.#play('Idle_8'); // はじめは静かに立っている
    } catch (e) {
      console.error(e);
    }
  }

  // 毛の明るさ（暗視モードでは main.js が強くする）
  setGlow(v) {
    if (v === this.glow) return;
    this.glow = v;
    for (const m of this.furs) m.emissiveIntensity = v;
  }

  // いなくなるとき：この猫だけが使っていたデータを片づける（形と毛柄は次のために残す）
  dispose() {
    this.mixer?.stopAllAction();
    this.model?.traverse((o) => {
      if (o.isMesh) {
        o.material.dispose();
        o.skeleton?.dispose();
      }
    });
  }

  // 今すぐ歩き出せるか
  get canMove() {
    return this.ready && !this.unroll && !this.jumpState && MOVABLE.has(this.poseName) && this.queue.length === 0 && INTERRUPTIBLE.has(this.actName);
  }

  get clipName() {
    return this.actName;
  }

  get clipTime() {
    return this.act ? this.act.time : 0;
  }

  // 外から呼ぶ：遊びの動き（飛びかかる・前足で叩く）を今すぐ流す
  // 流し終えたら pose の姿勢（'alert' など）の動きに戻る。姿勢を変える動き（立ち上がるなど）ははさまない
  strike(name, pose = 'alert') {
    if (!this.ready || !this.clips[name]) return;
    this.caressClip = null;
    this.queue = [];
    this.poseName = pose;
    this.program = PROGRAMS[pose];
    this.unroll = false;
    this.body.set(null);
    this.gesture.set(null);
    this.#play(name, { fade: 0.18 });
  }

  // ジャンプ中か（着地の動きに入ったら false）
  get jumping() {
    return this.jumpState !== null;
  }

  // 外から呼ぶ：今いる場所から to へジャンプする
  //   clear … 着地点より何m高い所を越えたいか（箱のふちなど）
  //   hits  … 点を渡すと、家具にぶつかるかどうかを答える関数（ぶつからない高さまで山を上げる）
  //   apex  … 山の高さを直接決めたいとき（ねこじゃらしに飛びつくときなど）
  //   grab  … 山のてっぺんで1回呼ぶ関数（空中で前足が届いたか調べる）
  //
  // 飛び方は毎回「今いる場所」と「着地点」から物理の式で計算する
  //   山の高さ h まで上がるのに必要な初速は √(2gh)、落ちるのにかかる時間は √(2h/g)
  //   横の速さは「距離 ÷ 空中にいる時間」。だから高さと距離で、角度も時間も自然に変わる
  jump(to, { clear = 0.05, hits = null, apex = null, grab = null } = {}) {
    const from = this.root.position.clone();
    const dh = to.y - from.y;
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    const kind = grab ? 'leap' : dh > 0.12 ? 'up' : dh < -0.12 ? 'down' : 'hop';
    const top = Math.max(from.y, to.y);
    let peak = apex;
    if (peak === null) {
      if (kind === 'up') peak = top + Math.max(0.05, clear * (dh > 0.3 ? 0.5 : 1)) + 0.03 * dist;
      else if (kind === 'down') peak = top + 0.03 + 0.05 * dist;
      else peak = top + Math.max(0.05 + 0.1 * dist, clear);
    }
    let arc = ballistic(from, to, peak);
    // 途中で家具にめり込むなら、ぶつからなくなるまで少しずつ高く飛ぶ
    for (let n = 0; hits && n < 14; n++) {
      let bad = false;
      for (let k = 1; k < 12 && !bad; k++) bad = hits(pointAt(from, to, arc, (arc.time * k) / 12), from, to);
      if (!bad) break;
      peak += 0.05;
      arc = ballistic(from, to, peak);
    }
    const slope = Math.atan2(arc.vy, arc.vh); // 飛び出す角度
    // 踏み切り：真上に近いほど立ち上がり、前へ飛ぶほど体を伸ばし、下りるときは前足から
    const start = kind === 'down' ? ['JumpStart_Down_IP', 0.46] : slope > 1.1 ? ['JumpStart_Up', 0.4] : ['JumpStart_F_IP', 0.36];
    // 大きく飛ぶときほど、しっかりためてから飛ぶ
    const effort = arc.vy + arc.vh * 0.5;
    const rate = kind === 'down' ? 1.15 : THREE.MathUtils.clamp(1.6 - effort * 0.17, 0.75, 1.35);
    this.jumpState = { phase: 'crouch', kind, from, to: to.clone(), arc, launch: start[1], t: 0, clipAge: 0, grab };
    this.queue = [];
    this.caressClip = null;
    this.gesture.set(null);
    this.#play(start[0], { fade: 0.18, timeScale: rate });
  }

  // 外から呼ぶ：撫でられ始めた(true)／撫でるのをやめた(false)
  // 撫でられている場所（petAt）に合った動きに切り替える
  // （丸まってぐっすり寝ているときは、起きずにそのまま寝ている。そのときは false を返す）
  setCaress(on) {
    if (!this.ready) return false;
    if (!on) {
      this.petZone = null;
      this.wantPaddle = 0;
      if (this.gesture.next?.pet) this.gesture.set(null);
      if (!this.caressClip) return false;
      if (this.caressClip === 'Caress_lie') this.queue.push('Lie_belly_sleep_start'); // また眠りに戻る
      this.caressClip = null;
      if (this.#canSwitch) this.#playNext();
      return true;
    }
    return this.petAt(this.petZone ?? 'head', this.petSide ?? 1);
  }

  // 外から呼ぶ：今撫でられている場所。side … 1:体の左側 -1:右側
  petAt(zone, side = 1) {
    if (!this.ready || this.queue.length || this.jumpState) return false; // 座りかけなど、姿勢が変わる途中は待つ
    this.petZone = zone;
    this.petSide = side;
    const { program } = this;
    if (program.slow) {
      // 仰向け：おなかを撫でると、前足でじゃれる
      this.wantPaddle = zone === 'belly' || zone === 'paw' ? 1 : 0;
      this.gesture.set({ move: PET.rolled, pet: true, in: 0.6, out: 0.6 });
      return true;
    }
    if (program.asleep) {
      // 香箱座りで寝ているときは目を覚まして喜ぶ。丸まっているときは寝たまま
      if (!program.loop.Lie_belly_sleep) return false;
      this.#caress('Caress_lie');
      return true;
    }
    const standing = !program.base;
    // 頭は、モデルに入っている「撫でられる動き」。ほかの場所は、静かな動きの上に自作の反応を重ねる
    const clips = { undefined: ['Caress_idle', 'Idle_8'], sit: ['Caress_sit', 'Sit_loop_1'], belly: [null, 'Lie_belly_loop_1'], side: [null, 'Lie_side_loop_1'] }[program.base];
    const whole = zone === 'head' && clips[0];
    this.#caress(whole || clips[1]);
    if (whole) this.gesture.set(null);
    else {
      const key = PET[zone] ? zone : 'back';
      const ctx = { standing, side };
      if (this.gesture.next?.key !== key + side) this.gesture.set({ key: key + side, move: (t) => PET[key](t, ctx), pet: true, in: 0.45, out: 0.35 });
    }
    return true;
  }

  #caress(clip) {
    if (this.caressClip === clip) return;
    this.caressClip = clip;
    if (clip === 'Caress_lie') this.queue.push('Lie_belly_sleep_end'); // 寝ていたら、まず目を覚ます
    if (this.#canSwitch) this.#playNext();
  }

  // ----- 自作の動き -----

  yawn() {
    this.yawnSoon = true;
  }

  wiggle(sec) {
    this.gesture.set({ move: wiggle, dur: sec, in: 0.2, out: 0.15 });
  }

  lickLens(sec) {
    this.gesture.set({ move: lickLens, dur: sec, in: 0.35, out: 0.35, look: true });
  }

  rubLean(sec, side) {
    this.gesture.set({ move: (t) => rubLean(t, side), dur: sec, in: 0.6, out: 0.6 });
  }

  // 今どんな寝方をしているか（'curl' ならアンモニャイト）
  get style() {
    return this.program.name ?? '';
  }

  // ----- 首輪 -----

  setCollar(color) {
    if (color === this.collarColor) return;
    this.collarColor = color;
    if (this.ready) this.#putCollar();
  }

  #putCollar() {
    this.collar?.removeFromParent();
    this.collar = this.collarColor ? addCollar(this.model, this.look.body ?? 'simple', this.collarColor) : null;
  }

  // 外から呼ぶ：鳴き声に合わせて、seconds 秒だけ口を開ける
  say(seconds) {
    this.sayTime = Math.max(this.sayTime, seconds);
  }

  // 外から呼ぶ：しばらくこちらをじっと見る。なついているほど、ゆっくりまばたきもしやすい
  attend(seconds) {
    this.attention = seconds;
    this.lookWant = true;
    this.lookTimer = seconds;
    if (Math.random() < 0.2 + 0.6 * this.fondness) this.slowBlinkIn = 1.2 + Math.random() * 2;
  }

  // 外から呼ぶ：姿勢を切り替える
  // style … 寝方を決めたいとき（'curl' ならアンモニャイト）
  setPose(name, style = null) {
    if (!PROGRAMS[name] || name === this.poseName) return;
    // 撫でられている途中なら、それをやめてから
    // （香箱座りで撫でられていたときは目が覚めているので、「目を覚ます」動きは飛ばす）
    const wasAwakeLie = this.caressClip === 'Caress_lie';
    this.caressClip = null;
    let next = PROGRAMS[name];
    // 何種類かある姿勢（寝る・横になる）は、今の体の形に近いものを優先し、なければランダムに選ぶ
    if (Array.isArray(next)) {
      const same = next.filter((p) => p.base === this.program.base);
      const list = same.length ? same : next;
      next = next.find((p) => style && p.name === style) ?? list[Math.floor(Math.random() * list.length)];
    }
    // （前の姿勢へ移る途中なら、それを流し終えてから移る）
    let steps = transition(this.program, next);
    if (wasAwakeLie) steps = steps.filter((n) => n !== 'Lie_belly_sleep_end');
    this.queue = [...this.queue, ...steps];
    this.poseName = name;
    // 仰向けから起きるときは、先に体を元へ転がしてから次のクリップへ
    if (this.program.slow && !next.slow && this.body.now) this.unroll = true;
    this.program = next;
    this.petZone = null;
    this.wantPaddle = 0;
    this.gesture.set(null);
    this.body.set(null); // 新しい姿勢の動きは、つなぎのクリップが終わってから重ねる（update）
    if (next.slow && this.held) this.body.set(this.body.now); // 仰向けどうしなら、そのまま
    if (this.#canSwitch) this.#playNext();
  }

  // 今すぐ次のクリップへ切り替えてよいか
  get #canSwitch() {
    return this.ready && !this.unroll && INTERRUPTIBLE.has(this.actName);
  }

  // ===================== クリップの切り替え =====================

  // 順番待ちの先頭、なければ今の姿勢の loop から1つ選んで流す
  #playNext() {
    if (!this.queue.length && !this.caressClip && this.program.hold) {
      if (this.held) return;
      const [clip, at] = this.program.hold;
      this.#play(clip, { timeScale: 0, from: at, fade: 0.7 });
      this.held = true;
      return;
    }
    const name = this.queue.length ? this.queue.shift() : this.caressClip ?? this.#pickLoop();
    this.#play(name);
  }

  // 今の姿勢の loop から1つ選ぶ。こちらを見ている最中は、頭を大きく動かさない静かな動きを選ぶ
  #pickLoop() {
    const loop = this.program.loop;
    const names = Object.keys(loop);
    if (this.attention > 0 || this.yawnSoon || this.gesture.now) {
      const calm = Object.keys(loop).find((n) => CALM.has(n));
      if (calm) return calm;
    }
    // 同じ動きを続けてしない（ほかに選べるものがあれば、直前の動きと、しばらく休ませる動きを外す）
    const fresh = names.filter((n) => n !== this.actName && this.clock - (this.lastPlayed[n] ?? -999) > (COOLDOWN[n] ?? 0));
    if (names.length < 3) return pickWeighted(this.held ? Object.fromEntries(names.filter((n) => n !== this.actName).map((n) => [n, 1])) : loop);
    const list = fresh.length ? fresh : names;
    return pickWeighted(Object.fromEntries(list.map((n) => [n, loop[n]])));
  }

  #play(name, { loop = false, timeScale = 1, fade = FADE, from = 0 } = {}) {
    const clip = this.clips[name];
    if (!clip) return;
    this.lastPlayed[name] = this.clock;
    const wasHeld = this.held;
    this.held = false;
    if (name === this.actName && this.act && !wasHeld) {
      // 同じクリップをもう一度：頭から流し直す
      this.act.reset().play();
      return;
    }
    const act = this.mixer.clipAction(clip);
    act.reset();
    act.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    act.clampWhenFinished = true; // 最後の形で止める（次へ混ぜるあいだ形を保つ）
    act.timeScale = timeScale;
    act.time = from;
    act.play();
    if (this.act && this.act !== act) act.crossFadeFrom(this.act, fade, false);
    this.act = act;
    this.actName = name;
    this.onClip?.(name);
  }

  // ===================== 毎フレームの動き =====================

  // watch：遊んでいるとき目で追うもの（おもちゃの位置）。あればカメラよりそちらを見る
  update(dt, time, { walkSpeed = 0, turnRate = 0, turnErr = 0, lookAt = null, watch = null } = {}) {
    if (!this.ready) return;
    this.clock += dt;

    // 0. ジャンプ中なら、その動きだけを進める
    if (this.jumpState) this.#updateJump(dt);

    // 1. 歩く／その場で向きを変える／止まる（立っているときだけ）
    if (!this.jumpState && (this.canMove || LOCOMOTION.has(this.actName))) this.#locomotion(walkSpeed, turnRate, turnErr);

    // 2. 今のクリップが終わりに近づいたら、次のクリップへ
    if (this.unroll) {
      // 仰向けから、ほとんど元の形に戻ったら次へ
      if (!this.body.now || this.body.k < 0.15) {
        this.unroll = false;
        this.#playNext();
      }
    } else if (!LOCOMOTION.has(this.actName) && !this.jumpState) {
      const a = this.act;
      if (a && a.time >= a.getClip().duration - FADE) this.#playNext();
    }

    this.#restoreBones();
    this.mixer.update(dt);
    this.#saveBones();

    // 3. プログラムで上乗せ：体のしなり・カメラの方を見る・まばたき
    this.root.updateMatrixWorld(true);
    this.#bendBody(dt, walkSpeed, turnErr);
    this.#tilt(dt);
    this.#bodyMove(dt);
    this.#look(dt, lookAt, watch);
    this.#gestureMove(dt);
    this.#blinkEyes(dt);
    this.#moveMouth(dt);
  }

  // クリップだけの骨の形を覚えておき、次の計算の前に戻す
  // （クリップの値が前と同じだと骨に書き込まれないので、戻さないと上乗せした動きが積み重なってしまう）
  #saveBones() {
    this.plain ??= Object.values(this.bones).map((bone) => ({ bone, p: new THREE.Vector3(), q: new THREE.Quaternion() }));
    for (const o of this.plain) {
      o.p.copy(o.bone.position);
      o.q.copy(o.bone.quaternion);
    }
  }

  #restoreBones() {
    for (const o of this.plain ?? []) {
      o.bone.position.copy(o.p);
      o.bone.quaternion.copy(o.q);
    }
  }

  // 姿勢に重ねる自作の動き（へそ天・ふみふみ・アンモニャイトなど）
  #bodyMove(dt) {
    const p = this.program;
    // つなぎのクリップ（座り始めなど）が終わってから重ね始める
    if (p.move && !this.queue.length && !this.jumpState && (this.held || p.loop[this.actName])) this.body.set(p);
    const ease = Math.min(1, dt * 1.6);
    if (p.awake !== undefined) this.awake += (Math.max(p.awake, this.petZone ? 0.6 : 0) - this.awake) * ease;
    this.paddle += (this.wantPaddle - this.paddle) * ease * 1.5;
    this.body.update(dt);
    if (this.body.now) applyPose(this.model, this.bones, this.body.now.move(this.body.t, this), this.body.w, this.boneSize);
  }

  // 少しのあいだだけ重ねる動き（あくび・撫でられた反応・お尻フリフリなど）
  #gestureMove(dt) {
    const g = this.gesture;
    if (this.yawnSoon && !g.now && !g.next && CALM.has(this.actName) && !this.caressClip) {
      this.yawnSoon = false;
      this.slowBlink = 0;
      g.set({ move: (t) => yawn(Math.min(1, t / 3)), dur: 3, in: 0.1, out: 0.25 });
      this.onClip?.('yawn');
    }
    g.update(dt);
    if (g.now) applyPose(this.model, this.bones, g.now.move(g.t), g.w, this.boneSize);
  }

  // 鳴き声に合わせて口を開ける（クリップの口の動きに上乗せする）
  #moveMouth(dt) {
    this.sayTime = Math.max(0, this.sayTime - dt);
    const want = this.sayTime > 0.08 ? 1 : 0; // 声が終わる少し前から閉じ始める
    this.mouthOpen += (want - this.mouthOpen) * Math.min(1, dt * 14);
    if (this.mouthOpen < 0.01) return;
    const m = this.bones.mouth; // 閉じている -0.3、鳴く動きで開いたとき -0.6 くらい（モデルを調べた値）
    m.rotation.x = Math.min(m.rotation.x, THREE.MathUtils.lerp(-0.3, -0.58, this.mouthOpen));
  }

  // どの足の動きを流すかを決める
  //   進んでいる → 歩く（速さに合わせて足の動きを速く・遅く）
  //   止まって回っている → その場で足を踏み替えて向きを変える動き
  #locomotion(walkSpeed, turnRate, turnErr) {
    const free = MOVABLE.has(this.poseName) && this.queue.length === 0;
    const crouching = this.poseName === 'crouch';
    const walking = free && walkSpeed > 0.03;
    // 回り始めは 0.35、止めるのは 0.15 を境にする（境目でクリップが行ったり来たりしないように）
    const turningNow = /Turn(180)?_[LR]_IP/.test(this.actName);
    const turning = free && !walking && Math.abs(turnRate) > (turningNow ? 0.15 : 0.35);

    // 速さで足の運びを選ぶ：歩く → 小走り → 走る（境目では今の運びを少し長めに保つ）
    let want = null;
    if (walking && crouching) want = 'Crouch_F_IP';
    else if (walking) {
      const keep = (name, lo) => (this.actName === name ? lo * 0.85 : lo);
      if (walkSpeed > keep('Run_F_IP', 1.35)) want = 'Run_F_IP';
      else if (walkSpeed > keep('Trot_F_IP', 0.6)) want = 'Trot_F_IP';
      else want = 'Walk_F_IP';
    } else if (turning) {
      const left = turnRate > 0;
      const side = left ? 'L' : 'R';
      const about = `Turn180_${side}_IP`;
      if (crouching) want = `CrouchTurn_${side}_IP`;
      // 真後ろの方へ向き直るときは「くるっと回れ右」、横を向くときは足の踏み替え
      else if (this.actName === about && this.act.time < this.act.getClip().duration - 0.12) want = about;
      else want = !turningNow && Math.abs(turnErr) > 2.0 ? about : `Turn_${side}_IP`;
    }

    if (want && this.actName !== want) this.#play(want, { loop: !want.startsWith('Turn180'), fade: 0.25 });
    if (!want && LOCOMOTION.has(this.actName)) this.#playNext();

    if (NATURAL_SPEED[want]) {
      // 進む速さに合わせて足の動きの速さを変える（足が床を滑らないように）
      this.act.timeScale = THREE.MathUtils.clamp(walkSpeed / (NATURAL_SPEED[want] * SCALE * this.size), 0.35, 1.9);
    } else if (want?.startsWith('Turn180')) {
      this.act.timeScale = 0.8; // 半回転にかかる時間（catBrain.js の回る速さ）に合わせる
    } else if (want) {
      // 回る速さに合わせて足の踏み替えの速さを変える
      this.act.timeScale = THREE.MathUtils.clamp(Math.abs(turnRate) / 1.4, 0.55, 1.6);
    }
  }

  // 曲がるときに背骨をしならせる：頭が先に曲がる方を向き、胴があとに続き、しっぽは遅れて流れる
  // 曲げる量は「向きたい方向まであと何度か」で決める。体が追いつくにつれて自然に0へ戻るので、
  // 回り終わったあとに頭だけがスッと戻ることがない
  #bendBody(dt, walkSpeed, turnErr) {
    const free = !this.jumpState && LOCOMOTION.has(this.actName);
    const k = walkSpeed > 0.03 ? 0.45 : this.actName.startsWith('Turn180') ? 0.2 : 0.35;
    const target = free ? THREE.MathUtils.clamp(turnErr * k, -0.6, 0.6) : 0;
    this.bend += (target - this.bend) * Math.min(1, dt * 5);
    this.tailBend += (-this.bend * 0.9 - this.tailBend) * Math.min(1, dt * 2.5); // しっぽは遅れてついてくる
    if (Math.abs(this.bend) < 0.002 && Math.abs(this.tailBend) < 0.002) return;

    const up = new THREE.Vector3(0, 1, 0);
    const q = new THREE.Quaternion();
    const parentQ = new THREE.Quaternion();
    const turn = (list, total) => {
      for (const [name, share] of list) {
        const bone = this.bones[name];
        bone.parent.getWorldQuaternion(parentQ).invert();
        q.setFromAxisAngle(up.clone().applyQuaternion(parentQ), total * share);
        bone.quaternion.premultiply(q);
        bone.updateMatrixWorld(true);
      }
    };
    turn(BEND_BONES, this.bend);
    turn(TAIL_BONES, this.tailBend);
  }

  // ジャンプ：しゃがむ → 空中（重力にしたがって移動）→ 着地
  #updateJump(dt) {
    const j = this.jumpState;
    if (j.phase === 'crouch') {
      // 踏み切りの動きで足が床を離れる瞬間に、空中へ
      if (this.act.time < j.launch) return;
      j.phase = 'air';
      this.#airPose(j, j.arc.vy);
    }
    j.t = Math.min(j.arc.time, j.t + dt);
    j.clipAge += dt;
    this.root.position.copy(pointAt(j.from, j.to, j.arc, j.t));
    const vy = j.arc.vy - GRAVITY * j.t;
    if (j.grab && vy <= 0) {
      j.grab();
      j.grab = null;
    }
    if (j.t < j.arc.time) {
      if (j.clipAge > 0.13 && j.arc.time - j.t > 0.12) this.#airPose(j, vy);
      return;
    }
    this.root.position.copy(j.to);
    this.jumpState = null;
    // 着地：落ちてきた勢いが強いほど、深く沈んでゆっくり立ち直る
    const impact = Math.abs(vy);
    let land = 'JumpLand_Place';
    if (j.kind === 'up') land = j.to.y - j.from.y > 0.75 ? 'JumpUp2_end_IP' : 'JumpUp1_end_IP';
    else if (impact > 2.4 || j.arc.vh > 1.6) land = 'JumpLand_F_IP';
    this.#play(land, { fade: 0.1, timeScale: THREE.MathUtils.clamp(1.45 - impact * 0.1, 0.85, 1.3) });
  }

  // 空中の姿勢：今どの角度で飛んでいるか（上り・水平・下り）で選ぶ
  #airPose(j, vy) {
    const angle = Math.atan2(vy, Math.max(0.15, j.arc.vh));
    let name;
    if (j.kind === 'leap') name = vy > -0.9 ? 'JumpAir_up' : 'JumpAir_low';
    else if (angle > 1.0) name = 'JumpAir_up';
    else if (angle > 0.3) name = 'JumpAir_up_F';
    else if (angle > -0.4) name = 'JumpAir_horiz';
    else name = j.from.y - j.to.y > 0.8 ? 'JumpAir_high_F' : 'JumpAir_low_F';
    if (name === this.actName) return;
    j.clipAge = 0;
    this.#play(name, { loop: true, fade: 0.14 });
  }

  // 空中では、飛んでいる角度に合わせて体を少し傾ける（クリップの角度とのずれを埋める）
  #tilt(dt) {
    let want = 0;
    const j = this.jumpState;
    if (j?.phase === 'air') {
      const own = { JumpAir_up: 1.15, JumpAir_up_F: 0.55, JumpAir_horiz: 0, JumpAir_low_F: -0.5, JumpAir_high_F: -0.65, JumpAir_low: -1.1 }[this.actName] ?? 0;
      const angle = Math.atan2(j.arc.vy - GRAVITY * j.t, Math.max(0.3, j.arc.vh));
      want = THREE.MathUtils.clamp((angle - own) * 0.35, -0.3, 0.3);
    }
    this.pitch += (want - this.pitch) * Math.min(1, dt * 10);
    this.model.rotation.x = -this.pitch; // 正面が +z なので、鼻先を上げるのはマイナス回転
  }

  // ときどきカメラ（＝見ている人）の方へ顔を向ける
  #look(dt, lookAt, watch) {
    this.attention = Math.max(0, this.attention - dt);
    if (this.slowBlinkIn > 0) {
      this.slowBlinkIn -= dt;
      if (this.slowBlinkIn <= 0) this.slowBlink = 0.001;
    }
    this.lookTimer -= dt;
    if (this.lookTimer <= 0) {
      // なついているほど、よくこちらを見る
      this.lookWant = !this.lookWant && Math.random() < 0.3 + 0.4 * this.fondness;
      this.lookTimer = this.lookWant ? 2 + Math.random() * 3 : 3 + Math.random() * 6;
      // カメラを見ているときに、ときどき「ゆっくりまばたき」をする（猫の「好きだよ」の合図）
      if (this.lookWant && Math.random() < 0.15 + 0.5 * this.fondness) this.slowBlink = 0.001;
    }
    // おもちゃを追っているときは、そちらをずっと見る
    if (watch) lookAt = watch;
    // 自作の動きで頭を動かしているあいだは、そちらに任せる
    const own = this.body.now || (this.gesture.now && !this.gesture.now.look && this.gesture.now.move !== wiggle);
    const allowed = lookAt && !own && (watch ? CAN_WATCH.has(this.actName) : CAN_LOOK.has(this.actName));
    const want = allowed && (watch || this.lookWant) ? 1 : 0;
    this.lookAmount += (want - this.lookAmount) * Math.min(1, dt * 2.5);
    if (this.lookAmount < 0.01 || !lookAt) return;

    // カメラの方向を「猫の体から見た向き」に直し、左右(yaw)・上下(pitch)の角度にする
    const head = this.bones.head;
    const headPos = head.getWorldPosition(new THREE.Vector3());
    const local = this.root.worldToLocal(lookAt.clone()).sub(this.root.worldToLocal(headPos.clone()));
    let yaw = Math.atan2(local.x, local.z);
    let pitch = Math.atan2(local.y, Math.hypot(local.x, local.z));
    // 真後ろなど無理な向きは見ない。境目で急に正面へ戻らないよう、顔の角度はいつもなめらかに動かす
    const reach = 1 - THREE.MathUtils.smoothstep(Math.abs(yaw), 1.5, 2.3);
    const ease = Math.min(1, dt * (watch ? 9 : 5));
    this.lookYaw += (THREE.MathUtils.clamp(yaw, -1.1, 1.1) * reach - this.lookYaw) * ease;
    this.lookPitch += (THREE.MathUtils.clamp(pitch, watch ? -0.6 : -0.35, watch ? 0.9 : 0.6) * reach - this.lookPitch) * ease;
    yaw = this.lookYaw * this.lookAmount;
    pitch = this.lookPitch * this.lookAmount;

    // 首に4割、頭に6割を振り分けて回す（体の上下の軸・左右の軸のまわりに）
    const up = new THREE.Vector3(0, 1, 0);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.getWorldQuaternion(new THREE.Quaternion()));
    for (const [bone, share] of [[this.bones.neck, 0.4], [head, 0.6]]) {
      const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      const qYaw = new THREE.Quaternion().setFromAxisAngle(up.clone().applyQuaternion(parentQ), yaw * share);
      const qPitch = new THREE.Quaternion().setFromAxisAngle(right.clone().applyQuaternion(parentQ), -pitch * share);
      bone.quaternion.premultiply(qPitch).premultiply(qYaw);
      bone.updateMatrixWorld(true);
    }
  }

  // まばたき（クリップにも入っているが、少ないので足す）
  #blinkEyes(dt) {
    const asleep = this.actName.includes('sleep');
    if (asleep) return; // 寝ているクリップは目を閉じている

    let close = 0;
    if (this.slowBlink > 0) {
      // ゆっくり閉じて、少し止めて、ゆっくり開ける（約1.6秒）
      this.slowBlink += dt;
      const s = this.slowBlink;
      close = s < 0.5 ? s / 0.5 : s < 0.9 ? 1 : Math.max(0, 1 - (s - 0.9) / 0.7);
      if (s > 1.6) this.slowBlink = 0;
      close *= 0.9;
    } else {
      this.blinkTimer -= dt;
      if (this.blinkTimer <= 0) {
        this.blinkTimer = 2.5 + Math.random() * 5;
        this.blink = 0.16; // まばたき1回の長さ（秒）
      }
      if (this.blink > 0) {
        this.blink -= dt;
        close = Math.sin((1 - this.blink / 0.16) * Math.PI); // 閉じて開く
      }
    }
    // 撫でられているあいだは、気持ちよさそうに目を細める
    if (this.caressClip && this.actName.startsWith('Caress')) close = Math.max(close, 0.95);
    if (close <= 0) return;
    for (const lid of [this.bones.eyelidL, this.bones.eyelidR]) {
      lid.rotation.x = THREE.MathUtils.lerp(lid.rotation.x, lidClosed(this.boneSize), close);
    }
  }
}

// 重力だけで from から peak の高さを通って to へ飛ぶときの、時間と速さ
function ballistic(from, to, peak) {
  const vy = Math.sqrt(2 * GRAVITY * Math.max(0.01, peak - from.y));
  const time = vy / GRAVITY + Math.sqrt((2 * Math.max(0.005, peak - to.y)) / GRAVITY);
  return { vy, time, vh: Math.hypot(to.x - from.x, to.z - from.z) / time };
}

// 飛び出してから t 秒後の位置
function pointAt(from, to, arc, t) {
  const s = t / arc.time;
  return new THREE.Vector3(
    THREE.MathUtils.lerp(from.x, to.x, s),
    from.y + arc.vy * t - 0.5 * GRAVITY * t * t,
    THREE.MathUtils.lerp(from.z, to.z, s),
  );
}
