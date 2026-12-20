// 猫の見た目と体の動きを担当するファイル
//
// ・今は球やカプセルを組み合わせて猫の形を作っている（仮のモデル）
// ・あとで本物の3Dモデル(.glb)に差し替えるときは、このファイルだけを
//   書き換えればよいように、外から使う窓口を3つに絞っている
//     cat.root            … 部屋に置く本体（位置と向きはここを動かす）
//     cat.setPose(名前)   … 'stand' 'sit' 'sleep' 'groom' のどれかの姿勢へ移る
//     cat.update(dt, t, { walkSpeed }) … 毎フレーム呼んで体を動かす
//
// 猫の正面は +z 方向。単位はメートル（体長およそ45cm）

import * as THREE from 'three';
import { tabbyFurTexture, torsoFurTexture, furBumpTexture } from './textures.js';

// ---- 姿勢ごとの体の角度など（ここの数字を変えるとポーズが変わる） ----
// bodyY:胴の高さ  bodyPitch:胴の前後の傾き(マイナスで前が上がる)  bodyZ:胴の前後位置
// headPitch:首の上下(プラスでうつむく)  headYaw:首の左右
// front/rear Angle:脚の角度  front/rear Len:脚の長さの倍率
// tailBase:しっぽの付け根の上げ具合  tailBend:しっぽの反り  tailCurl:しっぽの巻き具合
// eyeOpen:目の開き(1で全開、0で閉じる)  breath:呼吸の大きさ
const POSES = {
  stand: {
    bodyY: 0.255, bodyPitch: 0, bodyZ: 0, bodyRoll: 0,
    headPitch: 0.08, headYaw: 0,
    frontAngle: 0, frontLen: 1, rearAngle: 0, rearLen: 1, pawRaise: 0,
    tailBase: 0.5, tailBend: -0.09, tailCurl: 0, tailSway: 0.18,
    eyeOpen: 1, breath: 0.006,
  },
  sit: {
    bodyY: 0.19, bodyPitch: -0.7, bodyZ: -0.05, bodyRoll: 0,
    headPitch: 0.62, headYaw: 0,
    frontAngle: 0.7, frontLen: 1.22, rearAngle: -0.85, rearLen: 0.62, pawRaise: 0,
    tailBase: 0.62, tailBend: 0.0, tailCurl: 0.17, tailSway: 0.06,
    eyeOpen: 0.95, breath: 0.006,
  },
  sleep: {
    bodyY: 0.09, bodyPitch: 0.02, bodyZ: 0, bodyRoll: 0,
    headPitch: 1.15, headYaw: 0.55,
    frontAngle: -1.5, frontLen: 0.55, rearAngle: -1.45, rearLen: 0.5, pawRaise: 0,
    tailBase: -0.25, tailBend: 0.02, tailCurl: 0.22, tailSway: 0.0,
    eyeOpen: 0, breath: 0.016,
  },
  // においを嗅ぐ：立ったまま頭を下げる
  sniff: {
    bodyY: 0.235, bodyPitch: 0.12, bodyZ: 0, bodyRoll: 0,
    headPitch: 1.05, headYaw: 0,
    frontAngle: -0.12, frontLen: 0.98, rearAngle: -0.05, rearLen: 1.05, pawRaise: 0,
    tailBase: 0.75, tailBend: -0.07, tailCurl: 0, tailSway: 0.3,
    eyeOpen: 0.85, breath: 0.008,
  },
  groom: {
    bodyY: 0.19, bodyPitch: -0.7, bodyZ: -0.05, bodyRoll: 0,
    headPitch: 1.05, headYaw: -0.25,
    frontAngle: 0.7, frontLen: 1.22, rearAngle: -0.85, rearLen: 0.62, pawRaise: 1,
    tailBase: 0.62, tailBend: 0.0, tailCurl: 0.17, tailSway: 0.03,
    eyeOpen: 0.25, breath: 0.006,
  },
};

// 胴の形：球を前後に引き伸ばし、胸・腰を太く、おなかの真ん中を少しくびれさせる
// 複数の球をつなぐより、1つの形にしたほうがでこぼこしない
function torsoGeometry() {
  const geo = new THREE.SphereGeometry(1, 48, 32);
  const pos = geo.attributes.position;
  const bump = (z, c, w) => Math.exp(-((z - c) ** 2) / w);
  for (let i = 0; i < pos.count; i++) {
    // 球の上下の軸(y)を体の前後(z)に回してから形を変える
    const x = pos.getX(i);
    const y = pos.getZ(i);
    const z = -pos.getY(i); // 向きを反転させないよう符号を逆にする（裏返り防止）
    const ry = 0.078 + 0.014 * bump(z, 0.55, 0.12) + 0.012 * bump(z, -0.55, 0.12);
    const sag = -0.008 * bump(z, -0.1, 0.25) * (y < 0 ? 1 : 0); // おなかが少し垂れる
    pos.setXYZ(i, x * ry * 0.92, y * ry + sag, z * 0.215);
  }
  geo.computeVertexNormals();
  return geo;
}

const TAIL_JOINTS = 12;
const TAIL_SEG = 0.026;

function rotatedTexture(tex) {
  tex.center.set(0.5, 0.5);
  tex.rotation = Math.PI / 2;
  tex.repeat.set(1, 0.5);
  return tex;
}

export class Cat {
  constructor() {
    this.root = new THREE.Group(); // 床の上の位置と向き
    this.poseName = 'stand';
    this.p = { ...POSES.stand }; // 今の体の状態（目標に向かって少しずつ近づく）
    this.target = POSES.stand;
    this.walkPhase = 0;
    this.lookYaw = 0; // きょろきょろ用
    this.lookTimer = 0;
    this.blinkTimer = 2;
    this.blink = 0;

    this.#buildMaterials();
    this.#buildBody();
  }

  // 外から呼ぶ：姿勢を切り替える（すぐには変わらず、なめらかに移る）
  setPose(name) {
    if (!POSES[name]) return;
    this.poseName = name;
    this.target = POSES[name];
  }

  // ===================== 見た目づくり =====================

  #buildMaterials() {
    const bump = furBumpTexture();
    // sheen（シーン）：布や毛のように、縁がふんわり光る質感
    const furLike = (opts) =>
      new THREE.MeshPhysicalMaterial({
        roughness: 0.85,
        bumpMap: bump,
        bumpScale: 0.6,
        sheen: 1,
        sheenRoughness: 0.45,
        sheenColor: new THREE.Color('#ffe2b8'),
        ...opts,
      });
    this.mat = {
      fur: furLike({ map: tabbyFurTexture() }),
      torsoFur: furLike({ map: torsoFurTexture() }),
      // 脚・しっぽ用：縞が輪のように巻くよう、模様を90度回したもの
      ringFur: furLike({ map: rotatedTexture(tabbyFurTexture()) }),
      cream: furLike({ color: '#f1dcc0' }),
      lid: furLike({ color: '#b97a40' }),
      earInner: new THREE.MeshStandardMaterial({ color: '#e7a9a0', roughness: 0.7 }),
      nose: new THREE.MeshPhysicalMaterial({ color: '#d98c88', roughness: 0.35, clearcoat: 0.6 }),
      iris: new THREE.MeshPhysicalMaterial({
        color: '#b9c43a',
        roughness: 0.15,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
      }),
      pupil: new THREE.MeshPhysicalMaterial({ color: '#050505', roughness: 0.1, clearcoat: 1 }),
      whisker: new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55 }),
    };
  }

  #mesh(geo, mat, parent, pos = [0, 0, 0], scale = [1, 1, 1]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.scale.set(...scale);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  #buildBody() {
    const S = (r) => new THREE.SphereGeometry(r, 32, 24);
    const { fur, cream } = this.mat;

    // 胴の中心（ここを上下・傾けることで、座る・寝るを表現する）
    this.body = new THREE.Group();
    this.root.add(this.body);

    // 胴：前（胸）・まんなか・後ろ（腰）の3つの楕円球をつなげる
    this.torso = new THREE.Group();
    this.body.add(this.torso);
    this.#mesh(torsoGeometry(), this.mat.torsoFur, this.torso);
    // 胸元の明るい毛
    this.#mesh(S(1), cream, this.torso, [0, -0.015, 0.14], [0.068, 0.08, 0.07]);

    // ---- 脚 ----
    // 肩・腰の位置に「関節」を置き、そこを回すと脚全体が動く
    this.legs = {
      fl: this.#buildLeg([0.05, -0.04, 0.13], 0.018, 0.215, false),
      fr: this.#buildLeg([-0.05, -0.04, 0.13], 0.018, 0.215, false),
      rl: this.#buildLeg([0.055, -0.04, -0.14], 0.02, 0.215, true),
      rr: this.#buildLeg([-0.055, -0.04, -0.14], 0.02, 0.215, true),
    };

    // ---- 頭 ----
    this.neck = new THREE.Group(); // 首の付け根（ここを回すとうなずく・振り向く）
    this.neck.position.set(0, 0.06, 0.18);
    this.body.add(this.neck);
    this.head = new THREE.Group();
    this.head.position.set(0, 0.035, 0.045);
    this.neck.add(this.head);
    // 首まわりの毛
    this.#mesh(S(1), fur, this.neck, [0, -0.005, 0.0], [0.062, 0.07, 0.07]);

    this.#mesh(S(1), fur, this.head, [0, 0, 0], [0.076, 0.068, 0.07]); // 頭
    this.#mesh(S(1), fur, this.head, [0.035, -0.022, 0.022], [0.042, 0.036, 0.04]); // 頬
    this.#mesh(S(1), fur, this.head, [-0.035, -0.022, 0.022], [0.042, 0.036, 0.04]);
    this.#mesh(S(1), cream, this.head, [0.014, -0.03, 0.055], [0.022, 0.018, 0.02]); // マズル（口元のふくらみ）
    this.#mesh(S(1), cream, this.head, [-0.014, -0.03, 0.055], [0.022, 0.018, 0.02]);
    this.#mesh(S(1), cream, this.head, [0, -0.042, 0.048], [0.016, 0.01, 0.014]); // あご
    this.#mesh(S(1), this.mat.nose, this.head, [0, -0.015, 0.068], [0.009, 0.006, 0.006]); // 鼻

    // 耳：三角錐を薄くつぶしたもの＋内側のピンク
    for (const side of [1, -1]) {
      const ear = new THREE.Group();
      ear.position.set(0.038 * side, 0.045, -0.008);
      ear.rotation.set(-0.15, 0.35 * side, -0.32 * side);
      this.head.add(ear);
      this.#mesh(new THREE.ConeGeometry(0.03, 0.055, 24), fur, ear, [0, 0.022, 0], [1, 1, 0.42]);
      this.#mesh(new THREE.ConeGeometry(0.021, 0.042, 24), this.mat.earInner, ear, [0, 0.019, 0.006], [1, 1, 0.3]);
    }

    // 目：黒目（縦長の瞳孔）＋虹彩＋まぶた
    this.lids = [];
    for (const side of [1, -1]) {
      const eye = new THREE.Group();
      eye.position.set(0.027 * side, 0.006, 0.05);
      eye.rotation.y = 0.32 * side; // 少し外を向く
      this.head.add(eye);
      const r = 0.0135;
      this.#mesh(S(r), this.mat.iris, eye);
      this.#mesh(S(r), this.mat.pupil, eye, [0, 0, r * 0.62], [0.22, 0.85, 0.45]);
      // まぶた：上半分の半球。前に回すと目が閉じる
      const lidPivot = new THREE.Group();
      eye.add(lidPivot);
      this.#mesh(
        new THREE.SphereGeometry(r * 1.15, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
        this.mat.lid,
        lidPivot,
      );
      this.lids.push(lidPivot);
    }

    // ヒゲ：口元から左右に3本ずつの線
    const pts = [];
    for (const side of [1, -1]) {
      for (let i = 0; i < 3; i++) {
        const sx = 0.022 * side;
        const sy = -0.03 + i * 0.005;
        pts.push(sx, sy, 0.062);
        pts.push(sx + 0.075 * side, sy + 0.012 - i * 0.014, 0.05 + i * 0.004);
      }
    }
    const wGeo = new THREE.BufferGeometry();
    wGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.head.add(new THREE.LineSegments(wGeo, this.mat.whisker));

    // ---- しっぽ：短い節を12個つなげる（節ごとに少しずつ曲げると、しなやかに曲がる） ----
    this.tail = [];
    let parent = this.body;
    for (let i = 0; i < TAIL_JOINTS; i++) {
      const j = new THREE.Group();
      j.position.set(0, i === 0 ? 0.04 : 0, i === 0 ? -0.22 : -TAIL_SEG);
      parent.add(j);
      const radius = 0.017 - i * 0.0006;
      const seg = this.#mesh(new THREE.CapsuleGeometry(radius, TAIL_SEG, 6, 12), this.mat.ringFur, j, [0, 0, -TAIL_SEG / 2]);
      seg.rotation.x = Math.PI / 2; // カプセルを横向き（しっぽ方向）にする
      this.tail.push(j);
      parent = j;
    }
  }

  // 脚1本：関節(pivot) → 脚の棒 → 足先
  #buildLeg(pos, radius, length, isRear) {
    const pivot = new THREE.Group();
    pivot.position.set(...pos);
    this.body.add(pivot);
    const { fur, cream } = this.mat;
    if (isRear) {
      // 後ろ脚は太もものふくらみを付ける
      this.#mesh(new THREE.SphereGeometry(1, 24, 16), fur, pivot, [0, 0.0, 0.005], [0.045, 0.085, 0.07]);
    }
    const shaft = this.#mesh(new THREE.CapsuleGeometry(radius, length - radius * 2, 6, 16), this.mat.ringFur, pivot);
    const paw = this.#mesh(new THREE.SphereGeometry(1, 20, 14), cream, pivot, [0, 0, 0.01], [0.027, 0.017, 0.035]);
    return { pivot, shaft, paw, length };
  }

  #setLeg(leg, angle, lenScale) {
    const L = leg.length * lenScale;
    leg.pivot.rotation.x = angle;
    leg.shaft.scale.y = lenScale;
    leg.shaft.position.y = -L / 2;
    leg.paw.position.y = -L + 0.012;
  }

  // ===================== 毎フレームの動き =====================

  update(dt, time, { walkSpeed = 0 } = {}) {
    // 1. 今の体の状態を、目標の姿勢へなめらかに近づける
    const k = 1 - Math.exp(-3.5 * dt);
    for (const key in this.target) {
      this.p[key] += (this.target[key] - this.p[key]) * k;
    }
    const p = this.p;

    // 2. 歩きの周期（足を出すリズム）
    const walking = Math.min(1, walkSpeed / 0.3);
    this.walkPhase += dt * walkSpeed * 22;
    const ph = this.walkPhase;
    const swing = 0.45 * walking;

    // 3. 胴：高さ・傾き・呼吸・歩くときの上下
    const bob = Math.abs(Math.sin(ph)) * 0.008 * walking;
    this.body.position.set(0, p.bodyY + bob, p.bodyZ);
    this.body.rotation.set(p.bodyPitch, 0, p.bodyRoll + Math.sin(ph) * 0.02 * walking);
    const breath = 1 + Math.sin(time * (p.breath > 0.01 ? 1.6 : 2.6)) * p.breath;
    this.torso.scale.set(breath, breath, 1);

    // 4. 脚（歩くときは対角の脚が交互に前に出る）
    const raise = p.pawRaise;
    this.#setLeg(this.legs.fl, p.frontAngle - Math.sin(ph) * swing, p.frontLen);
    this.#setLeg(
      this.legs.fr,
      p.frontAngle * (1 - raise) - 1.45 * raise + Math.sin(ph) * swing,
      p.frontLen * (1 - 0.45 * raise),
    );
    this.#setLeg(this.legs.rl, p.rearAngle + Math.sin(ph) * swing, p.rearLen);
    this.#setLeg(this.legs.rr, p.rearAngle - Math.sin(ph) * swing, p.rearLen);

    // 5. 頭：ときどき左右を見る（起きているときだけ）
    this.lookTimer -= dt;
    if (this.lookTimer <= 0) {
      this.lookTimer = 1.5 + Math.random() * 3;
      this.lookYaw = Math.random() < 0.4 ? 0 : (Math.random() - 0.5) * 1.1;
    }
    const awake = this.poseName === 'stand' || this.poseName === 'sit';
    this.curLook = (this.curLook ?? 0) + ((awake ? this.lookYaw : 0) - (this.curLook ?? 0)) * k;
    let lick = this.poseName === 'groom' ? Math.sin(time * 9) * 0.08 : 0; // 毛づくろいでなめる動き
    if (this.poseName === 'sniff') lick = Math.sin(time * 5) * 0.05 + Math.sin(time * 1.3) * 0.08; // くんくん
    this.neck.rotation.set(p.headPitch * 0.4, (p.headYaw + this.curLook) * 0.5, 0);
    this.head.rotation.set(p.headPitch * 0.6 + lick, (p.headYaw + this.curLook) * 0.5, 0);
    if (this.poseName === 'groom') this.legs.fr.pivot.rotation.x += Math.sin(time * 9) * 0.06;

    // 6. しっぽ：付け根を上げ、節ごとに反らせて巻き、先の方ほど揺らす
    for (let i = 0; i < TAIL_JOINTS; i++) {
      const j = this.tail[i];
      const wave = Math.sin(time * 2.2 - i * 0.45) * p.tailSway * (i / TAIL_JOINTS);
      j.rotation.x = i === 0 ? p.tailBase : p.tailBend;
      j.rotation.y = (i === 0 ? 0 : p.tailCurl) + wave;
    }

    // 7. まばたき（起きているとき数秒に一度）
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkTimer = 2 + Math.random() * 4;
      this.blink = 0.18;
    }
    this.blink = Math.max(0, this.blink - dt);
    const open = this.blink > 0 ? 0 : p.eyeOpen;
    const lidAngle = THREE.MathUtils.lerp(1.3, -0.45, open);
    for (const lid of this.lids) lid.rotation.x = lidAngle;
  }
}
