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
//   cat.update(dt, t, { walkSpeed, lookAt }) … 毎フレーム呼んで体を動かす
//   cat.canMove         … 今すぐ歩き出せるか（座っているときは立ち上がるまで false）
//
// 猫の正面は +z 方向。単位はメートル

import * as THREE from 'three';
import { loadCatModel } from './catModel.js';

const SCALE = 0.95; // モデルの大きさ（1でおよそ体長45cm・しっぽ込み78cm）
const WALK_NATURAL_SPEED = 0.4 * SCALE; // 歩きクリップを等速で再生したときの歩く速さ(m/秒)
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
};

// 途中で打ち切ってよいクリップ（同じ姿勢のままくり返す動き）
// これ以外（座り始め・毛づくろいなど）は、最後まで流してから次へ進む
const INTERRUPTIBLE = new Set([
  'Idle_8', 'Idle_1', 'Idle_3', 'Idle_2', 'Walk_F_IP',
  'Sit_loop_1', 'Sit_loop_2', 'Sit_loop_3', 'Sit_loop_4',
  'Lie_side_sleep', 'Lie_belly_sleep',
]);

// 「カメラの方を見る」をしてよいクリップ（頭を大きく動かす動きでは見ない）
const CAN_LOOK = new Set(['Idle_8', 'Idle_1', 'Sit_loop_1']);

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
      for (const name of ['neck', 'head', 'eyelidL', 'eyelidR']) {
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
    return this.ready && this.poseName === 'stand' && this.queue.length === 0 && INTERRUPTIBLE.has(this.actName);
  }

  // 外から呼ぶ：姿勢を切り替える
  setPose(name) {
    if (!PROGRAMS[name] || name === this.poseName) return;
    const next = Array.isArray(PROGRAMS[name])
      ? PROGRAMS[name][Math.floor(Math.random() * PROGRAMS[name].length)]
      : PROGRAMS[name];
    // 今の姿勢の「やめる動き」→ 新しい姿勢の「始める動き」の順に並べる
    // （まだ始める動きの途中なら、それを流し終えてからやめる）
    this.queue = [...this.queue, ...(this.program.exit ?? []), ...(next.enter ?? [])];
    this.poseName = name;
    this.program = next;
    if (this.ready && INTERRUPTIBLE.has(this.actName)) this.#playNext();
  }

  // ===================== クリップの切り替え =====================

  // 順番待ちの先頭、なければ今の姿勢の loop から1つ選んで流す
  #playNext() {
    const name = this.queue.length ? this.queue.shift() : pickWeighted(this.program.loop);
    this.#play(name);
  }

  #play(name, { loop = false, timeScale = 1 } = {}) {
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
    if (this.act) act.crossFadeFrom(this.act, FADE, false);
    this.act = act;
    this.actName = name;
  }

  // ===================== 毎フレームの動き =====================

  update(dt, time, { walkSpeed = 0, lookAt = null } = {}) {
    if (!this.ready) return;

    // 1. 歩く／止まる（立っているときだけ）
    if (this.canMove || this.actName === 'Walk_F_IP') {
      const walking = walkSpeed > 0.03 && this.poseName === 'stand' && this.queue.length === 0;
      if (walking && this.actName !== 'Walk_F_IP') this.#play('Walk_F_IP', { loop: true });
      if (!walking && this.actName === 'Walk_F_IP') this.#playNext();
      if (walking) {
        // 進む速さに合わせて足の動きの速さを変える（足が床を滑らないように）
        this.act.timeScale = THREE.MathUtils.clamp(walkSpeed / WALK_NATURAL_SPEED, 0.35, 1.6);
      }
    }

    // 2. 今のクリップが終わりに近づいたら、次のクリップへ
    if (this.actName !== 'Walk_F_IP') {
      const a = this.act;
      if (a && a.time >= a.getClip().duration - FADE) this.#playNext();
    }

    this.mixer.update(dt);

    // 3. プログラムで上乗せ：カメラの方を見る・まばたき
    this.root.updateMatrixWorld(true);
    this.#look(dt, lookAt);
    this.#blinkEyes(dt);
  }

  // ときどきカメラ（＝見ている人）の方へ顔を向ける
  #look(dt, lookAt) {
    this.lookTimer -= dt;
    if (this.lookTimer <= 0) {
      this.lookWant = !this.lookWant && Math.random() < 0.5;
      this.lookTimer = this.lookWant ? 2 + Math.random() * 3 : 3 + Math.random() * 6;
      // カメラを見ているときに、ときどき「ゆっくりまばたき」をする（猫の「好きだよ」の合図）
      if (this.lookWant && Math.random() < 0.35) this.slowBlink = 0.001;
    }
    const allowed = lookAt && CAN_LOOK.has(this.actName);
    const want = allowed && this.lookWant ? 1 : 0;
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
    pitch = THREE.MathUtils.clamp(pitch, -0.35, 0.5) * this.lookAmount * reach;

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
    if (close <= 0) return;
    for (const lid of [this.bones.eyelidL, this.bones.eyelidR]) {
      lid.rotation.x = THREE.MathUtils.lerp(lid.rotation.x, LID_CLOSED, close);
    }
  }
}
