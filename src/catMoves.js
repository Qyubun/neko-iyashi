// 購入したモデルに入っていない動きを、骨を1本ずつ動かして作るファイル
//
// 土台になるクリップ（cat.js が流している動き）の上に、ここで計算した形を「重ねる」
//   roll … 体ごと背骨のまわりに転がす（ラジアン。-1.57 で横向きから仰向けになる）
//   lift … 体を上げ下げする（m）
//   turn … [骨, x, y, z]  その骨から先を回す（x:うなずく y:左右を向く z:かしげる）
//   legs … { fL: [上の骨, 下の骨, 足先], ... }  脚の3本の骨が指す方向を決める（仰向けの脚に使う）
//          方向だけだと骨がねじれるので、ひざ・ひじの「曲がる軸」も立った形（learnRest）に合わせる
//   head … { nose: [x, y, z], crown: [x, y, z], neck: [x, y, z] }  鼻先・頭のてっぺん・首が向く方向を決める
//          legs があるときは「先に脚をたたむ → それから体が転がる」の順に動く
//   feet … { fL: [x, y, z], ... }  足先を、もとの位置からこれだけ動かした所に置く（関節は計算で曲げる＝IK）
//          体を動かしても足が床からずれないよう、[0,0,0] なら「そこに踏んばったまま」になる
//   face … { mouth, tongue, lids, ears } 口を開ける・舌を出す・目を閉じる・耳を倒す（0〜1）
// 軸は猫の体が基準：+x 左 / +y 上 / +z 前
//
// w（0〜1）は重ねる強さ。0→1へなめらかに変えると、自然にその形へ移る

import * as THREE from 'three';

const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const modelQ = new THREE.Quaternion();
const parentQ = new THREE.Quaternion();
const q = new THREE.Quaternion();
const a = new THREE.Vector3();
const b = new THREE.Vector3();

// 骨を、世界の向きで q だけ回す
function rotateBone(bone, world) {
  bone.parent.getWorldQuaternion(parentQ);
  // 世界での回転を、親の骨から見た回転に直す
  bone.quaternion.premultiply(parentQ.clone().invert().multiply(world).multiply(parentQ));
  bone.updateMatrixWorld(true);
}

// 2つの関節（ひざ・ひじ）を曲げて、足首 C を target へ届かせる。足の裏の向きは変えない
function reach(upper, lower, foot, target) {
  const A = new THREE.Vector3().setFromMatrixPosition(upper.matrixWorld);
  const B = new THREE.Vector3().setFromMatrixPosition(lower.matrixWorld);
  const C = new THREE.Vector3().setFromMatrixPosition(foot.matrixWorld);
  const keep = foot.getWorldQuaternion(new THREE.Quaternion());
  const la = A.distanceTo(B);
  const lb = B.distanceTo(C);
  const d = THREE.MathUtils.clamp(A.distanceTo(target), Math.abs(la - lb) + 0.001, (la + lb) * 0.998);
  // 1. ひざの角度を、足首までの距離がちょうど d になるように曲げる（余弦定理）
  const ba = A.clone().sub(B).normalize();
  const bc = C.clone().sub(B).normalize();
  const now = Math.acos(THREE.MathUtils.clamp(ba.dot(bc), -1, 1));
  const want = Math.acos(THREE.MathUtils.clamp((la * la + lb * lb - d * d) / (2 * la * lb), -1, 1));
  const hinge = ba.clone().cross(bc);
  if (hinge.lengthSq() < 1e-8) return;
  rotateBone(lower, new THREE.Quaternion().setFromAxisAngle(hinge.normalize(), want - now));
  // 2. 脚全体を target の方へ向ける
  C.setFromMatrixPosition(foot.matrixWorld);
  rotateBone(upper, new THREE.Quaternion().setFromUnitVectors(C.sub(A).normalize(), target.clone().sub(A).normalize()));
  // 3. 足の裏の向きを元に戻す
  const turned = foot.getWorldQuaternion(new THREE.Quaternion());
  rotateBone(foot, keep.multiply(turned.invert()));
}

// 顔：クリップの形から、決めた形へ寄せる（数字はモデルのあくびや毛づくろいの動きを調べた値）
export const lidClosed = (size) => (size < 0.9 ? -0.54 : -0.32); // まぶたを閉じたときの角度（子猫は骨のつくりが違う）
function moveFace(bones, f, w, size) {
  const mix = (bone, axis, to, k) => (bone.rotation[axis] = THREE.MathUtils.lerp(bone.rotation[axis], to, k));
  const { mouth = 0, tongue = 0, lids = 0, ears = 0, taste = 0 } = f;
  if (mouth) bones.mouth.rotation.x = Math.min(bones.mouth.rotation.x, -0.3 - 0.5 * mouth * w);
  if (tongue) {
    bones.tongue_01.position.y *= 1 + 0.8 * tongue * w; // 舌を前へ出す
    bones.tongue_02.position.y *= 1 + 0.6 * tongue * w;
    bones.tongue_03.position.y *= 1 + 0.35 * tongue * w;
    mix(bones.tongue_03, 'x', -0.9 * taste, tongue * w); // 舌先を丸める
  }
  if (lids) for (const n of ['eyelidL', 'eyelidR']) mix(bones[n], 'x', lidClosed(size), lids * w);
  if (ears) {
    mix(bones.ear_1L, 'y', 1.1, ears * w);
    mix(bones.ear_1L, 'z', 0.8, ears * w);
    mix(bones.ear_1R, 'y', -1.1, ears * w);
    mix(bones.ear_1R, 'z', -0.8, ears * w);
  }
}

const LEGS = { fL: ['hip_fL', 'leg_fL', 'foot_fL'], fR: ['hip_fR', 'leg_fR', 'foot_fR'], bL: ['hip_bL', 'leg_bL', 'foot_bL'], bR: ['hip_bR', 'leg_bR', 'foot_bR'] };

// ----- 骨の向きを、立った形をもとに決める -----

const CHAIN = (k) => [`hip_${k}`, `leg_${k}`, `foot_${k}`, `claw_${k}`];

// 骨の方向 dir と、関節の曲がる軸 hinge から、向きを表す行列を作る
function frame(dir, hinge) {
  const y = dir.clone().normalize();
  const x = hinge.clone().addScaledVector(y, -hinge.dot(y)).normalize();
  return new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y));
}

// 立った形（Idle_8 の最初）を覚える。猫を読み込んだときに1回だけ呼ぶ
export function learnRest(model, bones) {
  model.updateMatrixWorld(true);
  model.getWorldQuaternion(modelQ);
  const inv = modelQ.clone().invert();
  const own = (bone) => inv.clone().multiply(bone.getWorldQuaternion(new THREE.Quaternion()));
  const rest = { head: own(bones.head) };
  for (const k in LEGS) {
    const p = CHAIN(k).map((n) => new THREE.Vector3().setFromMatrixPosition(bones[n].matrixWorld));
    const dirs = [0, 1, 2].map((i) => p[i + 1].clone().sub(p[i]).applyQuaternion(inv).normalize());
    const hinge = dirs[0].clone().cross(dirs[1]);
    // 「骨の方向と軸」から「骨そのものの向き」への差
    rest[k] = dirs.map((d, i) => new THREE.Quaternion().setFromRotationMatrix(frame(d, hinge)).invert().multiply(own(bones[CHAIN(k)[i]])));
  }
  model.userData.rest = rest;
}

// 骨の、猫の体から見た向きを to に近づける（k=1 でぴったり）
function setBone(bone, to, k) {
  const now = bone.getWorldQuaternion(new THREE.Quaternion());
  const want = now.clone().slerp(modelQ.clone().multiply(to), k);
  rotateBone(bone, want.multiply(now.invert()));
}

// back … 体があとどれだけ転がり残しているか。上になっている脚は、その分だけ体と一緒に戻しておく
function bendLeg(model, bones, k, dirs, w, back) {
  const d = dirs.map((v) => new THREE.Vector3(...v).normalize());
  if (dirs[0][0] > 0) for (const v of d) v.applyAxisAngle(AXES[2], back);
  const hinge = d[0].clone().cross(d[1]);
  model.userData.rest[k].forEach((diff, i) => setBone(bones[CHAIN(k)[i]], new THREE.Quaternion().setFromRotationMatrix(frame(d[i], hinge)).multiply(diff), w));
}

// 首と頭で半分ずつ回して、顔を決めた方へ向ける
function turnHead(model, bones, { nose, crown, neck }, w) {
  const z = new THREE.Vector3(...nose).normalize();
  const y = new THREE.Vector3(...crown);
  y.addScaledVector(z, -y.dot(z)).normalize();
  const to = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)).multiply(model.userData.rest.head);
  const now = bones.head.getWorldQuaternion(new THREE.Quaternion());
  const delta = modelQ.clone().multiply(to).multiply(now.invert());
  if (delta.w < 0) delta.set(-delta.x, -delta.y, -delta.z, -delta.w);
  rotateBone(bones.neck, new THREE.Quaternion().slerp(delta, 0.45 * w));
  a.setFromMatrixPosition(bones.head.matrixWorld).sub(b.setFromMatrixPosition(bones.neck.matrixWorld)).normalize();
  b.set(...neck).normalize().applyQuaternion(modelQ);
  rotateBone(bones.neck, new THREE.Quaternion().slerp(q.setFromUnitVectors(a, b), w));
  setBone(bones.head, to, w);
}

// size … 骨格の大きさ（大人の猫が1、子猫は0.58）。動かす距離に掛ける
export function applyPose(model, bones, pose, w = 1, size = 1) {
  if (w <= 0.001) return;
  model.updateMatrixWorld(true);
  const plant = {}; // 体を動かす前の足の位置
  for (const k in pose.feet) plant[k] = new THREE.Vector3().setFromMatrixPosition(bones[LEGS[k][2]].matrixWorld);
  model.getWorldQuaternion(modelQ);
  const base = bones.Spine_base;
  const spin = (bone, axis, angle) => {
    if (angle) rotateBone(bone, q.setFromAxisAngle(a.copy(AXES[axis]).applyQuaternion(modelQ), angle));
  };
  if (pose.lift || pose.shift) {
    // 体ごと動かす（猫の体の向きに合わせる）
    const s = pose.shift ?? [0, 0];
    a.set(s[0], pose.lift ?? 0, s[1]).multiplyScalar(w * size);
    base.position.add(a.applyQuaternion(base.parent.getWorldQuaternion(parentQ).invert().multiply(modelQ)));
    base.updateMatrixWorld(true);
  }
  const turned = pose.legs ? THREE.MathUtils.smoothstep(w, 0.12, 1) : w; // 体がどこまで転がったか
  if (pose.roll) spin(base, 2, pose.roll * turned);
  if (pose.pitch) spin(base, 0, pose.pitch * w);
  if (pose.yaw) spin(base, 1, pose.yaw * w);
  for (const [name, x = 0, y = 0, z = 0] of pose.turn ?? []) {
    const bone = bones[name];
    spin(bone, 0, x * w);
    spin(bone, 1, y * w);
    spin(bone, 2, z * w);
  }
  if (pose.head) turnHead(model, bones, pose.head, w);
  for (const k in pose.legs) bendLeg(model, bones, k, pose.legs[k], THREE.MathUtils.smoothstep(w, 0, 0.6), -pose.roll * (1 - turned));
  const unit = size * model.getWorldScale(a).x;
  for (const k in pose.feet) {
    const [x, y, z] = pose.feet[k];
    b.set(x, y, z).multiplyScalar(w * unit).applyQuaternion(modelQ);
    reach(...LEGS[k].map((n) => bones[n]), plant[k].add(b));
  }
  if (pose.face) moveFace(bones, pose.face, w, size);
}

const sin = Math.sin;
const smooth = (x) => THREE.MathUtils.smoothstep(x, 0, 1);

// ===== 寝転がる形 =====

// 仰向け。本物の猫の写真をもとにした形：
//   ・後ろ足は、ひざと足首をしっかり曲げて、カエルのように外へ倒す（ピンと伸ばさない）
//   ・前足は手首がくたっと折れる。左右で形がちがう
//   ・頭は横を下にして床につけ、体は少し「く」の字に曲がる
// 仰向けでは体の左右が入れ替わり、左の脚が -x の側に来ることに注意
//   awake  … 0:眠っている 〜 1:起きてこちらを見ている  paddle … 前足をちょいちょい動かす強さ（0〜1）
export function bellyUp(t, { awake = 0, paddle = 0 } = {}) {
  const mix = (asleep, up) => asleep + (up - asleep) * awake;
  const mix3 = (p, q) => p.map((v, i) => mix(v, q[i]));
  const breath = sin(t * 1.7) * 0.012;
  // 起きているときは、ときどき体をくねらせる（ずっと同じ調子では動かさない）
  const mood = awake * smooth(sin(t * 0.55) * 1.4 + 0.2);
  const sway = mood * sin(t * 1.5);
  const reach = mood * smooth(sin(t * 0.75) * 1.5); // 片方の前足を、のびーっと伸ばす
  const p = (k) => paddle * sin(t * 6 + k); // 前足をちょいちょい動かす
  const tw = sin(t * 0.6) * 0.04;
  return {
    roll: mix(-1.5, -1.3) + sway * 0.2,
    lift: 0.006,
    turn: [
      ['spine_02', 0, mix(0.04, 0.08) + sway * 0.07, 0],
      ['spine_03', breath, mix(0.04, 0.08) + sway * 0.09, mix(0.05, 0.1)],
      ['spine_04', 0, mix(0.05, 0.09) + sway * 0.09, mix(0.06, 0.12)],
      ['spine_05', 0, mix(0.05, 0.09), mix(0.06, 0.12)],
      ['tail_03', 0, sway * 0.15, 0], ['tail_05', 0, sin(t * 1.1) * 0.12 * (0.3 + awake), 0],
    ],
    head: {
      nose: mix3([0.25, 0.3, 0.9], [0.1 + sway * 0.25, 0.12, 0.98]),
      crown: mix3([0.6, -0.8, 0.2], [0.9, -0.4 + sway * 0.12, 0]),
      neck: mix3([0, 0.35, 1], [0.12, 0.3, 1]),
    },
    legs: {
      fL: [[-0.5, 0.4, -0.75], [0.12, 0.85 + p(0) * 0.12, 0.5 + p(0) * 0.35 - sway * 0.3], [0.15, 0.3 + p(0.6) * 0.35, -0.9]],
      fR: [[0.62, 0.35 + reach * 0.25, -0.7 + reach * 0.45], [0.2, 0.75 + p(2.6) * 0.12, 0.6 + p(2.6) * 0.35], [0.05, 0.35 + p(3.2) * 0.35, -0.85 + reach * 0.9]],
      bL: [[-0.8, 0.3 + tw, 0.55], [0.3, 0.42, -0.8], [-0.12, 0.75, 0.6 + sway * 0.25]],
      bR: [[0.88, 0.2 - tw, 0.5], [-0.12, 0.42, -0.85 - sway * 0.2], [0.25, 0.75, 0.6]],
    },
    face: { lids: mix(1, 0.15), ears: 0.15 },
  };
}

// アンモニャイト：丸まって寝る形を、頭としっぽがくっつくまでさらに丸める
export function curl(t) {
  const breath = sin(t * 1.5) * 0.012;
  return {
    turn: [
      ['spine_02', 0, -0.06, 0], ['spine_03', breath, -0.08, 0], ['spine_04', 0, -0.08, 0], ['spine_05', 0, -0.08, 0],
      ['neck', 0, -0.12, 0], ['head', 0, -0.15, -0.1],
      ['tail_01', 0, 0.1, 0], ['tail_02', 0, 0.12, 0], ['tail_03', 0, 0.12, 0], ['tail_04', 0.05, 0.15, 0], ['tail_05', 0.1, 0.15, 0],
    ],
  };
}

// ===== ふみふみ =====
// 左右の前足を交互に、前へ押しつけては引き上げる（座った形に重ねる）
export function knead(t) {
  const s = sin(t * 4.4);
  const foot = (k) => [0, 0.032 * smooth(k * 1.6), 0.05 - 0.022 * k]; // k>0：引き上げている  k<0：押している
  return {
    lift: 0.004 * Math.abs(s),
    turn: [
      ['spine_03', 0.05, 0, 0], ['spine_04', 0.08, 0, s * 0.05], ['spine_05', 0.08, 0, s * 0.06],
      ['neck', 0.16, 0, -s * 0.05], ['head', 0.12, 0, -s * 0.05],
    ],
    feet: { fL: foot(s), fR: foot(-s) },
    face: { lids: 1 },
  };
}

// ===== お尻フリフリ：獲物に飛びかかる前、後ろ足を踏みかえながら腰を振る（身を低くした形に重ねる） =====
export function wiggle(t) {
  const s = sin(t * 17);
  return {
    lift: -0.004,
    yaw: s * 0.07,
    roll: s * 0.05,
    pitch: 0.05,
    shift: [s * 0.012, 0],
    turn: [
      ['spine_03', 0, -s * 0.03, -s * 0.02], ['spine_04', 0, -s * 0.03, -s * 0.02], ['spine_05', 0, -s * 0.02, -s * 0.01],
      ['tail_01', 0.05, s * 0.05, 0], ['tail_03', 0, sin(t * 6) * 0.2, 0], ['tail_05', 0, sin(t * 6 - 0.8) * 0.35, 0],
    ],
    feet: { fL: [0, 0, 0], fR: [0, 0, 0], bL: [0, Math.max(0, s) * 0.012, 0], bR: [0, Math.max(0, -s) * 0.012, 0] },
  };
}

// ===== あくび：k は進み具合（0〜1）。口を大きく開け、頭をそらし、目を閉じて耳を倒す =====
export function yawn(k) {
  const open = THREE.MathUtils.smootherstep(k, 0.12, 0.5) * (1 - THREE.MathUtils.smootherstep(k, 0.68, 0.9));
  const squint = THREE.MathUtils.smoothstep(k, 0.05, 0.35) * (1 - THREE.MathUtils.smoothstep(k, 0.82, 1));
  return {
    turn: [['spine_05', -0.05 * open, 0, 0], ['neck', -0.12 * open, 0, 0], ['head', -0.3 * open, 0, 0.05 * open]],
    face: { mouth: open * 1.05, tongue: open * 0.35, taste: 1.2, lids: squint, ears: open * 0.9 },
  };
}

// ===== カメラをなめる =====
export function lickLens(t) {
  const c = (t * 1.7) % 1; // 1秒に約1.7回
  const out = sin(Math.min(1, c / 0.75) * Math.PI);
  return {
    turn: [['neck', -0.05 - 0.05 * out, 0, 0], ['head', 0.12 - 0.3 * smooth(c / 0.75) * (c < 0.75 ? 1 : 4 - 4 * c), 0, 0]],
    face: { mouth: 0.15 + 0.35 * out, tongue: out, taste: 0.5 + 0.7 * (1 - out), lids: 0.3 },
  };
}

// ===== すりすり：頬 → 首 → 脇腹の順に押しつけて、体重をかける =====
// side … 押しつける側（1:左 -1:右）
export function rubLean(t, side = 1) {
  const s = sin(t * 1.9);
  const push = 0.55 + 0.45 * s;
  return {
    shift: [side * 0.035 * push, 0.02 * sin(t * 1.9 - 1)],
    roll: -side * 0.1 * push,
    turn: [
      ['spine_04', 0, side * 0.06 * push, 0], ['spine_05', 0, side * 0.08 * push, 0],
      ['neck', 0.1, side * 0.22 * push, -side * 0.15 * push],
      ['head', 0.12 * sin(t * 1.9 + 1), side * 0.2 * s, -side * 0.42 * push],
      ...tailUp(0.8, t),
    ],
    feet: { fL: [0, 0, 0], fR: [0, 0, 0], bL: [0, 0, 0], bR: [0, 0, 0] },
    face: { lids: 1, ears: 0.15 },
  };
}

// しっぽをピンと立てる（うれしいとき）
function tailUp(k, t) {
  return [['tail_01', 0.75 * k, 0, 0], ['tail_02', 0.4 * k, 0, 0], ['tail_03', 0.15 * k, sin(t * 2) * 0.08, 0], ['tail_04', -0.1 * k, sin(t * 2 - 0.6) * 0.12, 0], ['tail_05', -0.35 * k, sin(t * 2 - 1.2) * 0.15, 0]];
}
const PLANT = { fL: [0, 0, 0], fR: [0, 0, 0], bL: [0, 0, 0], bR: [0, 0, 0] };

// ===== 撫でた場所ごとの反応 =====
// standing … 立っているか（座っている・寝ているときは、足や腰は動かさない）
export const PET = {
  // 頭：手に頭を押しつけてくる
  head: (t, { standing }) => ({
    lift: standing ? 0.008 * (1 + sin(t * 2.4)) : 0,
    turn: [['spine_05', -0.05, 0, 0], ['neck', -0.1 - 0.08 * sin(t * 2.4), 0, 0.06 * sin(t * 1.3)], ['head', 0.16 + 0.12 * sin(t * 2.4), 0.1 * sin(t * 1.3), 0.12 * sin(t * 1.3)], ...(standing ? tailUp(0.6, t) : [])],
    ...(standing ? { feet: PLANT } : {}),
    face: { lids: 1, ears: 0.35 },
  }),
  // 頬：撫でた側へ顔をかしげて、すりつける
  cheek: (t, { side }) => ({
    turn: [['neck', 0, side * 0.16, -side * 0.14], ['head', 0.05 * sin(t * 2.2), side * (0.1 + 0.12 * sin(t * 2.2)), -side * (0.34 + 0.1 * sin(t * 2.2))]],
    face: { lids: 1, ears: 0.2 },
  }),
  // あご：上を向いて、のどを見せる
  chin: (t) => ({
    turn: [['neck', -0.2, 0, 0.04 * sin(t * 1.4)], ['head', -0.5 - 0.06 * sin(t * 2), 0, 0.1 * sin(t * 1.4)]],
    face: { lids: 1, ears: 0.1 },
  }),
  // 背中：手の下で背中がうねる
  back: (t, { standing }) => {
    const s = sin(t * 2.2);
    return {
      lift: standing ? 0.006 * s : 0,
      turn: [['spine_02', -0.05 * s, 0, 0], ['spine_03', -0.06 * s, 0, 0], ['spine_04', 0.05 * s, 0, 0], ['spine_05', 0.06 * s, 0, 0], ['head', -0.08, 0, 0], ...(standing ? tailUp(0.8, t) : [])],
      ...(standing ? { feet: PLANT } : {}),
      face: { lids: 0.95 },
    };
  },
  // しっぽの付け根：お尻が持ち上がる
  rump: (t, { standing }) =>
    standing
      ? {
          lift: 0.022,
          pitch: 0.17 + 0.02 * sin(t * 2.5),
          turn: [['spine_04', -0.04, 0, 0], ['neck', -0.06, 0, 0], ['head', -0.05, 0, 0], ...tailUp(1, t), ['tail_04', 0, sin(t * 22) * 0.03, 0], ['tail_05', 0, sin(t * 22 - 1) * 0.05, 0]],
          feet: PLANT,
          face: { lids: 0.95 },
        }
      : { turn: [['spine_03', -0.05 + 0.04 * sin(t * 2.5), 0, 0], ['head', -0.12, 0, 0]], face: { lids: 0.95 } },
  // しっぽ：いやがって、パタパタ振る
  tail: (t) => ({
    turn: [['tail_01', 0, 0.12 * sin(t * 6), 0], ['tail_02', 0, 0.22 * sin(t * 6 - 0.5), 0], ['tail_03', 0, 0.3 * sin(t * 6 - 1), 0], ['tail_04', 0, 0.34 * sin(t * 6 - 1.5), 0], ['tail_05', 0, 0.36 * sin(t * 6 - 2), 0], ['neck', 0, 0.25, 0], ['head', 0.05, 0.4, 0]],
    face: { ears: 0.75 },
  }),
  // 前足：さっと引っこめる
  paw: (t, { side, standing }) => {
    const up = Math.max(0, sin(THREE.MathUtils.clamp((t - 0.35) % 2.2, 0, 0.9) / 0.9 * Math.PI));
    return {
      turn: [['neck', 0.08 * up, 0.08 * side, 0], ['head', 0.2 * up, 0.12 * side, 0]],
      feet: standing === null ? {} : { [side > 0 ? 'fL' : 'fR']: [0, 0.07 * up, 0.015 * up] },
      face: { ears: 0.3 * up },
    };
  },
};

// 仰向けのとき：どこを撫でられても、頭をくねらせて喜ぶ
PET.rolled = (t) => ({
  turn: [['neck', 0.05 * sin(t * 1.9), 0.08 * sin(t * 1.3), 0], ['head', 0.08 * sin(t * 1.9), 0.12 * sin(t * 1.3), 0]],
  face: { lids: 0.95 },
});

// ===== 動きを重ねる強さを、なめらかに出し入れする道具 =====
export class Layer {
  constructor() {
    this.now = null; // 今重ねている動き { move, in, out, dur, ... }
    this.next = null; // 次に重ねる動き
    this.k = 0;
    this.t = 0;
  }

  set(next) {
    if (next?.move === (this.next ?? {}).move) return;
    this.next = next;
  }

  get w() {
    return THREE.MathUtils.smootherstep(this.k, 0, 1);
  }

  update(dt) {
    if (this.now && this.now === this.next && this.now.dur && this.t >= this.now.dur) this.next = null; // 時間が来たら終わり
    if (this.now !== this.next) {
      this.k = this.now ? this.k - dt / (this.now.out ?? 0.3) : 0;
      if (this.k <= 0) {
        this.k = 0;
        this.t = 0;
        this.now = this.next;
      }
    } else if (this.now) this.k = Math.min(1, this.k + dt / (this.now.in ?? 0.3));
    this.t += dt;
  }
}
