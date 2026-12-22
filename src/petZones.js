// 指が猫のどこに触れているかを調べるファイル
// 骨の位置から「頭・頬・あご・背中・しっぽの付け根・しっぽ・前足・おなか」の点を作り、
// 画面の上でいちばん近い点を選ぶ（手前にあるものを優先する）

import * as THREE from 'three';

const at = (bone) => new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);

// 猫の体の点の一覧 [{ zone, side, p }]（p は世界の位置）
export function petPoints(cat) {
  const b = cat.bones;
  const k = cat.size;
  const list = [];
  const add = (zone, p, side = 1) => list.push({ zone, side, p });
  // 顔：耳と口の位置から、上・左の向きを出す
  const earL = at(b.ear_1L);
  const earR = at(b.ear_1R);
  const top = earL.clone().lerp(earR, 0.5);
  const jaw = at(b.tongue_01);
  const left = earL.clone().sub(earR).normalize();
  const up = top.clone().sub(jaw);
  up.addScaledVector(left, -up.dot(left)).normalize();
  add('head', top);
  add('head', top.clone().lerp(at(b.neck), 0.5));
  add('cheek', earL.clone().lerp(jaw, 0.55).addScaledVector(left, 0.018 * k), 1);
  add('cheek', earR.clone().lerp(jaw, 0.55).addScaledVector(left, -0.018 * k), -1);
  add('chin', jaw.clone().addScaledVector(up, -0.035 * k));
  // 胴：背骨と、その反対側のおなか
  const across = at(b.hip_bL).sub(at(b.hip_bR)).normalize();
  const along = at(b.spine_05).sub(at(b.spine_02)).normalize();
  const back = along.clone().cross(across).normalize();
  for (const n of ['spine_03', 'spine_04', 'spine_05']) {
    add('back', at(b[n]).addScaledVector(back, 0.015 * k));
    if (n !== 'spine_05') add('belly', at(b[n]).addScaledVector(back, -0.1 * k));
  }
  add('rump', at(b.tail_01).addScaledVector(back, 0.02 * k));
  add('rump', at(b.spine_02).addScaledVector(back, 0.02 * k));
  for (const n of ['tail_03', 'tail_04', 'tail_05']) add('tail', at(b[n]));
  for (const [s, side] of [['L', 1], ['R', -1]]) add('paw', at(b[`claw_f${s}`]), side), add('paw', at(b[`foot_f${s}`]), side);
  return list;
}

// (x, y)px に触れている体の場所。どの点からも遠ければ null
export function zoneAt(cat, camera, width, height, x, y) {
  const eye = camera.position;
  const perMeter = height / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)); // 1m先の1mが何pxか
  const pts = petPoints(cat).map((q) => {
    const dist = q.p.distanceTo(eye);
    const s = q.p.clone().project(camera);
    return { ...q, dist, px: Math.hypot(((s.x + 1) / 2) * width - x, ((1 - s.y) / 2) * height - y), out: s.z > 1 };
  }).filter((q) => !q.out);
  if (!pts.length) return null;
  const near = Math.min(...pts.map((q) => q.dist));
  let best = null;
  for (const q of pts) {
    const scale = perMeter / q.dist;
    q.score = q.px / scale + (q.dist - near) * 0.35; // 奥にある点は選ばれにくい（m）
    if (!best || q.score < best.score) best = q;
  }
  const scale = perMeter / best.dist;
  return best.px < Math.max(0.085 * cat.size * scale, 22) ? { zone: best.zone, side: best.side, dist: best.dist } : null;
}
