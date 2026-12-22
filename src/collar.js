// 首輪を作るファイル
//
// 猫の首まわりの皮膚の点を調べて、それにぴったり沿う帯を作る。
// 帯の点には、いちばん近い皮膚の点と同じ「骨への付き方」を写すので、首を曲げても一緒に動く

import * as THREE from 'three';

const SEG = 36; // 1周を何個に分けるか
export const COLLAR_COLORS = ['#d8394c', '#2f6fd0', '#2f9e63', '#e79a1f', '#8a55c4', '#ec7fa9'];

const cache = new Map(); // 体型ごとの形

function build(mesh, body) {
  const { geometry: geo, skeleton } = mesh;
  // 体の形を決めたときの、骨の位置（メッシュの座標で）
  const rest = (name) => {
    const i = skeleton.bones.findIndex((b) => b.name === name);
    return new THREE.Vector3().setFromMatrixPosition(skeleton.boneInverses[i].clone().invert());
  };
  const neck = rest('neck');
  const head = rest('head');
  const axis = head.clone().sub(neck);
  const unit = axis.length() / 0.063; // メッシュの座標での「1m」（首の骨の長さから求める）
  axis.normalize();
  // 首のまわりの向き：front … のどの側  side … 左右
  const side = rest('hip_fL').sub(rest('hip_fR')).normalize();
  const front = side.clone().cross(axis).normalize();
  if (front.dot(rest('hip_fL').sub(neck)) < 0) front.negate();
  const center = neck.clone().lerp(head, 0.35);

  const pos = geo.attributes.position;
  const p = new THREE.Vector3();
  const near = []; // 首の輪切りの近くにある点
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).sub(center);
    const h = p.dot(axis);
    if (Math.abs(h) > 0.03 * unit) continue;
    const x = p.dot(side);
    const y = p.dot(front);
    const r = Math.hypot(x, y);
    if (r < 0.1 * unit) near.push({ i, h, a: Math.atan2(x, y), r });
  }
  // 角度ごとに、皮膚までの距離を調べる
  const diff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const ring = [];
  for (let k = 0; k < SEG; k++) {
    const a = (k / SEG) * Math.PI * 2;
    let r = 0;
    for (const n of near) if (Math.abs(n.h) < 0.01 * unit && diff(n.a, a) < 0.16) r = Math.max(r, n.r);
    ring.push(r);
  }
  const filled = ring.map((r, k) => r || Math.max(ring[(k + 1) % SEG], ring[(k + SEG - 1) % SEG]));
  // でこぼこをならす
  const smooth = filled.map((_, k) => [-2, -1, 0, 1, 2].reduce((s, d) => s + filled[(k + d + SEG) % SEG], 0) / 5);

  const verts = [];
  const skinIndex = [];
  const skinWeight = [];
  const index = [];
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  const weightsNear = (a, h) => {
    let best = near[0];
    let bd = Infinity;
    for (const n of near) {
      const d = diff(n.a, a) * 0.05 * unit + Math.abs(n.h - h);
      if (d < bd) (bd = d), (best = n);
    }
    return best.i;
  };
  const add = (v, w) => {
    verts.push(v.x, v.y, v.z);
    for (const c of ['getX', 'getY', 'getZ', 'getW']) {
      skinIndex.push(si[c](w));
      skinWeight.push(sw[c](w));
    }
  };
  // 帯の断面（外側にふくらんだ形）：[首に沿った高さ, 皮膚からの距離]（m）
  const profile = [[-0.0055, -0.002], [-0.005, 0.003], [0, 0.0038], [0.005, 0.003], [0.0055, -0.002]];
  for (let k = 0; k <= SEG; k++) {
    const a = ((k % SEG) / SEG) * Math.PI * 2;
    const w = weightsNear(a, 0);
    for (const [h, out] of profile) {
      const r = smooth[k % SEG] + out * unit;
      add(center.clone().addScaledVector(side, Math.sin(a) * r).addScaledVector(front, Math.cos(a) * r).addScaledVector(axis, h * unit), w);
    }
  }
  const M = profile.length;
  for (let k = 0; k < SEG; k++) for (let j = 0; j < M - 1; j++) {
    const a = k * M + j;
    index.push(a, a + 1, a + M, a + 1, a + M + 1, a + M);
  }
  const make = () => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    g.setIndex([...index]);
    g.computeVertexNormals();
    verts.length = skinIndex.length = skinWeight.length = index.length = 0;
    return g;
  };
  const band = make();
  // 鈴：のどの真ん中に下げる
  const size = (body === 'kitten' ? 0.0075 : 0.0105) * unit;
  const at = center.clone().addScaledVector(front, smooth[0] + 0.004 * unit + size * 0.7).addScaledVector(axis, -0.008 * unit);
  const ball = new THREE.SphereGeometry(size, 16, 12);
  const w0 = weightsNear(0, 0);
  for (let i = 0; i < ball.attributes.position.count; i++) add(p.fromBufferAttribute(ball.attributes.position, i).add(at), w0);
  index.push(...ball.index.array);
  const bell = make();
  return { band, bell };
}

// model（猫の本体）に、color の首輪をつける。返した物を removeFromParent すれば外れる
export function addCollar(model, body, color) {
  let mesh = null;
  model.traverse((o) => {
    if (o.isSkinnedMesh && !o.userData.collar && (!mesh || o.geometry.attributes.position.count > mesh.geometry.attributes.position.count)) mesh = o;
  });
  if (!cache.has(body)) cache.set(body, build(mesh, body));
  const { band, bell } = cache.get(body);
  const group = new THREE.Group();
  const parts = [
    [band, new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.12 })],
    [bell, new THREE.MeshStandardMaterial({ color: '#e8c04a', roughness: 0.25, metalness: 0.75, emissive: '#6b4a00', emissiveIntensity: 0.4 })],
  ];
  for (const [geo, mat] of parts) {
    const m = new THREE.SkinnedMesh(geo, mat);
    m.userData.collar = true;
    m.bind(mesh.skeleton, mesh.bindMatrix);
    m.frustumCulled = false;
    m.castShadow = true;
    m.position.copy(mesh.position);
    m.quaternion.copy(mesh.quaternion);
    m.scale.copy(mesh.scale);
    group.add(m);
  }
  mesh.parent.add(group);
  return group;
}
