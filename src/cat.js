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
//   cat.update(dt, t, { walkSpeed, turnRate, lookAt }) … 毎フレーム呼んで体を動かす
//       walkSpeed：進む速さ  turnRate：回る速さ（プラスで左回り）  lookAt：カメラの位置
//   cat.canMove         … 今すぐ歩き出せるか（座っているときは立ち上がるまで false）
//   cat.jump(着地点, { up, clear }) … その点へジャンプする（cat.jumping が false に戻ったら着地済み）
//   cat.setCaress(true/false) … 撫でられている／撫でるのをやめた（撫でられたときの動きに切り替える）
//   cat.attend(秒)      … しばらくカメラ（＝見ている人）の方をじっと見る
//   cat.fondness        … なつき度（0〜1）。大きいほどよくこちらを見て、ゆっくりまばたきをする
//   cat.say(秒)         … その秒数だけ口を開ける（鳴き声に合わせる）
//   cat.onClip          … クリップが切り替わるたびに名前を知らせる先（音を鳴らすのに使う）
//   cat.strike(名前, 姿勢) … 遊びの動き（飛びかかる・前足で叩く）を今すぐ流す。終わったら「姿勢」に戻る
//   cat.clipName / cat.clipTime … 今流しているクリップの名前と、始まってからの秒数
//
// 猫の正面は +z 方向。単位はメートル

import * as THREE from 'three';
import { loadCatModel } from './catModel.js';

const SCALE = 0.95; // モデルの大きさ（1でおよそ体長45cm・しっぽ込み78cm）
// 足の動きを等速で再生したときに進む速さ(m/秒)。前足が床についている間の動きから測った値
const NATURAL_SPEED = {
  Walk_F_IP: 0.36 * SCALE,
  Trot_F_IP: 0.93 * SCALE, // 小走り
  Run_F_IP: 1.9 * SCALE, // 走る
  Crouch_F_IP: 0.2 * SCALE, // 身を低くして忍び寄る
};
const FADE = 0.35; // クリップを切り替えるときに混ぜる時間（秒）

// 姿勢ごとの「プログラム」
//   enter：その姿勢になるときに1回ずつ流すクリップ
//   loop ：その姿勢のあいだ、重みつきで選んでくり返すクリップ
//   exit ：その姿勢をやめるときに流すクリップ（立った姿勢に戻る）
// 寝る姿勢は2種類（横向きに丸まる／香箱座り）からランダムに選ぶ
const PROGRAMS = {
  stand: {
    // Idle_3は鳴く、Idle_4は伸び、Scratchingは後ろ足で耳をかく
    loop: { Idle_8: 5, Idle_1: 3, Idle_3: 1.5, Idle_2: 2, Idle_4: 0.6, Scratching: 0.4 },
  },
  sit: {
    enter: ['Sit_start'],
    // 1:じっと座る 2:あたりを見回す 3:胸の毛づくろい 4:前足をなめる
    loop: { Sit_loop_1: 4, Sit_loop_2: 2, Sit_loop_3: 1, Sit_loop_4: 1 },
    exit: ['Sit_end'],
  },
  sleep: [
    {
      enter: ['Lie_side_start', 'Lie_side_sleep_start'],
      loop: { Lie_side_sleep: 1 },
      exit: ['Lie_side_sleep_end', 'Lie_side_end', 'Idle_4'], // 起きたら伸びをする
    },
    {
      enter: ['Lie_belly_start', 'Lie_belly_sleep_start'],
      loop: { Lie_belly_sleep: 1 },
      exit: ['Lie_belly_sleep_end', 'Lie_belly_end', 'Idle_4'],
    },
  ],
  groom: { loop: { Lick: 3, Scratching: 1 } }, // 座って足をなめる／後ろ足で耳をかく
  sniff: { loop: { Idle_5: 3, Idle_7: 2, Idle_6: 1 } }, // 地面のにおいを嗅ぐ
  eat: { enter: ['EatDrink_start'], loop: { Eating: 1 }, exit: ['EatDrink_end'] }, // かがんで食べる
  drink: { enter: ['EatDrink_start'], loop: { Drinking: 1 }, exit: ['EatDrink_end'] }, // かがんで水を飲む
  scratch: { loop: { SharpenClaws_Vert: 1 } }, // 立ち上がって柱で爪をとぐ
  // 遊んでいるとき：立ってじっと獲物（おもちゃ）を見る
  alert: { loop: { Idle_8: 2, Idle_1: 1 } },
  // 身を低くして狙う（お尻を振る動きも入っている）
  crouch: { enter: ['CrouchIdle_start'], loop: { CrouchIdle_loop_1: 2, CrouchIdle_loop_2: 1 }, exit: ['CrouchIdle_end'] },
};

// 途中で打ち切ってよいクリップ（同じ姿勢のままくり返す動き）
// これ以外（座り始め・毛づくろいなど）は、最後まで流してから次へ進む
const INTERRUPTIBLE = new Set([
  'Idle_8', 'Idle_1', 'Idle_3', 'Idle_2', 'Walk_F_IP', 'Turn_L_IP', 'Turn_R_IP',
  'Sit_loop_1', 'Sit_loop_2', 'Sit_loop_3', 'Sit_loop_4',
  'Lie_side_sleep', 'Lie_belly_sleep',
  'Caress_idle', 'Caress_sit', 'Caress_lie',
  'Trot_F_IP', 'Run_F_IP', 'Crouch_F_IP', 'CrouchTurn_L_IP', 'CrouchTurn_R_IP', 'CrouchIdle_loop_1', 'CrouchIdle_loop_2',
]);

// 「カメラの方を見る」をしてよいクリップ（頭を大きく動かす動きでは見ない）
const CAN_LOOK = new Set(['Idle_8', 'Idle_1', 'Sit_loop_1']);

// 歩く・その場で向きを変える動き（体の移動に合わせて、こちらで速さを調整するもの）
const LOCOMOTION = new Set(['Walk_F_IP', 'Trot_F_IP', 'Run_F_IP', 'Turn_L_IP', 'Turn_R_IP', 'Crouch_F_IP', 'CrouchTurn_L_IP', 'CrouchTurn_R_IP']);

// 遊んでいるとき、おもちゃを目で追ってよいクリップ
const CAN_WATCH = new Set(['Idle_8', 'Idle_1', 'CrouchIdle_loop_1', 'CrouchIdle_loop_2', 'Crouch_F_IP', 'CrouchTurn_L_IP', 'CrouchTurn_R_IP', 'Walk_F_IP', 'Trot_F_IP', 'Turn_L_IP', 'Turn_R_IP', 'Sit_loop_1']);

// 歩ける姿勢（立っている・遊んでいる・身を低くしている）
const MOVABLE = new Set(['stand', 'alert', 'crouch']);

// 曲がるときにしならせる骨と、その割合（頭に近いほど大きく曲げ、頭が先に曲がる方を向く）
const BEND_BONES = [['spine_02', 0.08], ['spine_03', 0.12], ['spine_04', 0.15], ['spine_05', 0.17], ['neck', 0.2], ['head', 0.28]];
// しっぽは少し遅れて、反対側へ流れるようについてくる
const TAIL_BONES = [['tail_01', 0.15], ['tail_02', 0.2], ['tail_03', 0.22], ['tail_04', 0.22], ['tail_05', 0.21]];

const LID_CLOSED = -0.3; // まぶたの骨を閉じたときの角度（モデルを調べて決めた値）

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
  constructor() {
    this.root = new THREE.Group(); // 床の上の位置と向き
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
      const gltf = await loadCatModel();
      this.model = gltf.scene;
      this.model.scale.setScalar(SCALE);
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
          o.material.color.setScalar(1.4);
        }
      });
      this.root.add(this.model);
      this.bones = {};
      for (const name of ['neck', 'head', 'mouth', 'eyelidL', 'eyelidR', ...BEND_BONES.map((b) => b[0]), ...TAIL_BONES.map((b) => b[0])]) {
        this.bones[name] = this.model.getObjectByName(name);
      }
      this.mixer = new THREE.AnimationMixer(this.model);
      this.clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c]));
      this.ready = true;
      this.#playNext();
    } catch (e) {
      console.error(e);
    }
  }

  // 今すぐ歩き出せるか
  get canMove() {
    return this.ready && !this.jumpState && MOVABLE.has(this.poseName) && this.queue.length === 0 && INTERRUPTIBLE.has(this.actName);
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
    this.#play(name, { fade: 0.18 });
  }

  // ジャンプ中か（着地の動きに入ったら false）
  get jumping() {
    return this.jumpState !== null;
  }

  // 外から呼ぶ：今いる場所から to へジャンプする
  //   up    … 飛び上がる(true)か、飛び降りる(false)か
  //   clear … 飛ぶ道すじの山の高さ（箱のふちなどを越えるため）
  // モデルのジャンプの動きはその場で跳ねるだけなので、体の移動（放物線）はここで計算する
  jump(to, { up = true, clear = 0.12 } = {}) {
    const from = this.root.position.clone();
    const dh = Math.abs(to.y - from.y);
    const dist = Math.hypot(to.x - from.x, to.z - from.z);
    // 空中にいる時間：高く・遠くへ飛ぶほど長い（実際の猫は1mでおよそ0.4〜0.5秒）
    const flight = up ? 0.28 + 0.16 * dh + 0.2 * dist : 0.22 + Math.sqrt((2 * dh) / 9.8) + 0.15 * dist;
    this.jumpState = { phase: 'crouch', from, to: to.clone(), up, clear, t: 0, flight };
    this.queue = [];
    this.#play(up ? 'JumpStart_F_IP' : 'JumpStart_Down_IP', { fade: 0.2 });
  }

  // 外から呼ぶ：撫でられ始めた(true)／撫でるのをやめた(false)
  // 立っている・座っている・香箱座りで寝ているときは、撫でられたときの動きに切り替える
  // （横向きに丸まってぐっすり寝ているときは、起きずにそのまま寝ている。そのときは false を返す）
  setCaress(on) {
    if (!this.ready) return false;
    if (on) {
      if (this.caressClip) return true;
      const clip = this.#caressFor();
      if (!clip) return false;
      this.caressClip = clip;
      if (clip === 'Caress_lie') this.queue.push('Lie_belly_sleep_end'); // 寝ていたら、まず目を覚ます
    } else {
      if (!this.caressClip) return false;
      if (this.caressClip === 'Caress_lie') this.queue.push('Lie_belly_sleep_start'); // また眠りに戻る
      this.caressClip = null;
    }
    if (INTERRUPTIBLE.has(this.actName)) this.#playNext();
    return true;
  }

  // 今の姿勢に合う「撫でられたときの動き」
  #caressFor() {
    if (this.queue.length || this.jumpState) return null; // 座りかけなど、姿勢が変わる途中は待つ
    if (this.poseName === 'stand') return 'Caress_idle';
    if (this.poseName === 'sit') return 'Caress_sit';
    if (this.poseName === 'sleep' && this.program.loop.Lie_belly_sleep) return 'Caress_lie';
    return null;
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
  setPose(name) {
    if (!PROGRAMS[name] || name === this.poseName) return;
    // 撫でられている途中なら、それをやめてから
    // （香箱座りで撫でられていたときは目が覚めているので、「目を覚ます」動きは飛ばす）
    const wasAwakeLie = this.caressClip === 'Caress_lie';
    this.caressClip = null;
    const next = Array.isArray(PROGRAMS[name])
      ? PROGRAMS[name][Math.floor(Math.random() * PROGRAMS[name].length)]
      : PROGRAMS[name];
    // 今の姿勢の「やめる動き」→ 新しい姿勢の「始める動き」の順に並べる
    // （まだ始める動きの途中なら、それを流し終えてからやめる）
    let exit = this.program.exit ?? [];
    if (wasAwakeLie) exit = exit.filter((n) => n !== 'Lie_belly_sleep_end');
    this.queue = [...this.queue, ...exit, ...(next.enter ?? [])];
    this.poseName = name;
    this.program = next;
    if (this.ready && INTERRUPTIBLE.has(this.actName)) this.#playNext();
  }

  // ===================== クリップの切り替え =====================

  // 順番待ちの先頭、なければ今の姿勢の loop から1つ選んで流す
  #playNext() {
    const name = this.queue.length ? this.queue.shift() : this.caressClip ?? this.#pickLoop();
    this.#play(name);
  }

  // 今の姿勢の loop から1つ選ぶ。こちらを見ている最中は、頭を大きく動かさない静かな動きを選ぶ
  #pickLoop() {
    const loop = this.program.loop;
    if (this.attention > 0) {
      const calm = Object.keys(loop).find((n) => CAN_LOOK.has(n));
      if (calm) return calm;
    }
    return pickWeighted(loop);
  }

  #play(name, { loop = false, timeScale = 1, fade = FADE } = {}) {
    const clip = this.clips[name];
    if (!clip) return;
    if (name === this.actName && this.act) {
      // 同じクリップをもう一度：頭から流し直す
      this.act.reset().play();
      return;
    }
    const act = this.mixer.clipAction(clip);
    act.reset();
    act.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    act.clampWhenFinished = true; // 最後の形で止める（次へ混ぜるあいだ形を保つ）
    act.timeScale = timeScale;
    act.play();
    if (this.act) act.crossFadeFrom(this.act, fade, false);
    this.act = act;
    this.actName = name;
    this.onClip?.(name);
  }

  // ===================== 毎フレームの動き =====================

  // watch：遊んでいるとき目で追うもの（おもちゃの位置）。あればカメラよりそちらを見る
  update(dt, time, { walkSpeed = 0, turnRate = 0, lookAt = null, watch = null } = {}) {
    if (!this.ready) return;

    // 0. ジャンプ中なら、その動きだけを進める
    if (this.jumpState) this.#updateJump(dt);

    // 1. 歩く／その場で向きを変える／止まる（立っているときだけ）
    if (!this.jumpState && (this.canMove || LOCOMOTION.has(this.actName))) this.#locomotion(walkSpeed, turnRate);

    // 2. 今のクリップが終わりに近づいたら、次のクリップへ
    if (!LOCOMOTION.has(this.actName) && !this.jumpState) {
      const a = this.act;
      if (a && a.time >= a.getClip().duration - FADE) this.#playNext();
    }

    this.mixer.update(dt);

    // 3. プログラムで上乗せ：体のしなり・カメラの方を見る・まばたき
    this.root.updateMatrixWorld(true);
    this.#bendBody(dt, walkSpeed, turnRate);
    this.#look(dt, lookAt, watch);
    this.#blinkEyes(dt);
    this.#moveMouth(dt);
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
  #locomotion(walkSpeed, turnRate) {
    const free = MOVABLE.has(this.poseName) && this.queue.length === 0;
    const crouching = this.poseName === 'crouch';
    const walking = free && walkSpeed > 0.03;
    // 回り始めは 0.35、止めるのは 0.15 を境にする（境目でクリップが行ったり来たりしないように）
    const turningNow = /Turn_[LR]_IP/.test(this.actName);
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
      want = crouching ? (left ? 'CrouchTurn_L_IP' : 'CrouchTurn_R_IP') : left ? 'Turn_L_IP' : 'Turn_R_IP';
    }

    if (want && this.actName !== want) this.#play(want, { loop: true, fade: 0.25 });
    if (!want && LOCOMOTION.has(this.actName)) this.#playNext();

    if (NATURAL_SPEED[want]) {
      // 進む速さに合わせて足の動きの速さを変える（足が床を滑らないように）
      this.act.timeScale = THREE.MathUtils.clamp(walkSpeed / NATURAL_SPEED[want], 0.35, 1.6);
    } else if (want) {
      // 回る速さに合わせて足の踏み替えの速さを変える
      this.act.timeScale = THREE.MathUtils.clamp(Math.abs(turnRate) / 1.4, 0.55, 1.6);
    }
  }

  // 曲がるときに背骨をしならせる：頭が先に曲がる方を向き、胴があとに続き、しっぽは遅れて流れる
  #bendBody(dt, walkSpeed, turnRate) {
    const free = !this.jumpState && LOCOMOTION.has(this.actName);
    // 歩いて曲がるときは大きく、その場で回るときは（クリップ自体が曲がっているので）控えめに
    const k = walkSpeed > 0.03 ? 0.32 : 0.12;
    const target = free ? THREE.MathUtils.clamp(turnRate * k, -0.55, 0.55) : 0;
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

  // ジャンプ：しゃがむ → 空中（放物線で移動）→ 着地
  #updateJump(dt) {
    const j = this.jumpState;
    if (j.phase === 'crouch') {
      // 踏み切りの動きが終わる直前に空中へ
      if (this.act.time >= this.act.getClip().duration - 0.1) {
        j.phase = 'air';
        // 空中の姿勢：上りは前へ伸び上がる形、下りは高さに応じて飛び込む形
        const dh = j.from.y - j.to.y;
        this.#play(j.up ? 'JumpAir_up_F' : dh > 0.8 ? 'JumpAir_high_F' : 'JumpAir_low_F', { loop: true, fade: 0.12 });
      }
      return;
    }
    // 空中：横はまっすぐ、高さは「上り下り＋山なり」で動かす
    j.t += dt;
    const s = Math.min(1, j.t / j.flight);
    const p = this.root.position;
    p.x = THREE.MathUtils.lerp(j.from.x, j.to.x, s);
    p.z = THREE.MathUtils.lerp(j.from.z, j.to.z, s);
    const rise = j.up ? Math.sin((s * Math.PI) / 2) : s * s; // 上りは早めに高さを稼ぐ、下りは落ちるように
    p.y = THREE.MathUtils.lerp(j.from.y, j.to.y, rise) + j.clear * Math.sin(s * Math.PI);
    if (s >= 1) {
      p.copy(j.to);
      this.jumpState = null;
      // 着地の動き（最後まで流してから次の動きへ）
      this.#play(j.up ? 'JumpUp1_end_IP' : 'JumpLand_F_IP', { fade: 0.12 });
    }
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
    const allowed = lookAt && (watch ? CAN_WATCH.has(this.actName) : CAN_LOOK.has(this.actName));
    const want = allowed && (watch || this.lookWant) ? 1 : 0;
    this.lookAmount += (want - this.lookAmount) * Math.min(1, dt * 2.5);
    if (this.lookAmount < 0.01) return;

    // カメラの方向を「猫の体から見た向き」に直し、左右(yaw)・上下(pitch)の角度にする
    const head = this.bones.head;
    const headPos = head.getWorldPosition(new THREE.Vector3());
    const local = this.root.worldToLocal(lookAt.clone()).sub(this.root.worldToLocal(headPos.clone()));
    let yaw = Math.atan2(local.x, local.z);
    let pitch = Math.atan2(local.y, Math.hypot(local.x, local.z));
    // 真後ろなど無理な向きは見ない
    const reach = Math.abs(yaw) < 2.2 ? 1 : 0;
    yaw = THREE.MathUtils.clamp(yaw, -1.0, 1.0) * this.lookAmount * reach;
    pitch = THREE.MathUtils.clamp(pitch, watch ? -0.6 : -0.35, 0.5) * this.lookAmount * reach;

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
    if (this.caressClip && this.actName.startsWith('Caress')) close = Math.max(close, 0.55);
    if (close <= 0) return;
    for (const lid of [this.bones.eyelidL, this.bones.eyelidR]) {
      lid.rotation.x = THREE.MathUtils.lerp(lid.rotation.x, LID_CLOSED, close);
    }
  }
}
