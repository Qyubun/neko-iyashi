// 庭を組み立てるファイル
// ウッドデッキ・芝生・木の塀・木・植え込み・花壇・飛び石、塀の向こうの隣の家
// 庭は家の外壁(z=-2.15)から塀(z=-7.5)まで、横は x=-4.5〜4.5

import * as THREE from 'three';
import { grassTexture, fenceTexture, deckTexture, leafTexture } from './textures.js';

const FENCE_Z = -7.5;
const FENCE_X = 4.5;
const HOUSE_Z = -2.15;

export function createGarden() {
  const group = new THREE.Group();
  const obstacles = [];

  const mesh = (geo, mat, pos, { cast = true, receive = true } = {}) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...pos);
    m.castShadow = cast;
    m.receiveShadow = receive;
    group.add(m);
    return m;
  };
  // 丸い障害物（木や植え込み）を、猫が避ける四角として登録する
  const blockCircle = (x, z, r, h = r * 1.5) => obstacles.push({ minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r, h });

  // ---- 地面 ----
  const lawnW = FENCE_X * 2;
  const lawnD = HOUSE_Z - FENCE_Z;
  const lawn = mesh(new THREE.PlaneGeometry(lawnW, lawnD), new THREE.MeshStandardMaterial({ map: grassTexture(), roughness: 1 }), [0, 0, (HOUSE_Z + FENCE_Z) / 2], { cast: false });
  lawn.rotation.x = -Math.PI / 2;
  // 塀の外の地面（遠くまで）
  const outside = mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: '#6d7160', roughness: 1 }), [0, -0.01, -10], { cast: false });
  outside.rotation.x = -Math.PI / 2;

  // ---- ウッドデッキ（窓の前） ----
  const deckMat = new THREE.MeshStandardMaterial({ map: deckTexture(), roughness: 0.8 });
  const deck = { x0: -0.45, x1: 2.6, z0: HOUSE_Z, z1: HOUSE_Z - 1.0 };
  mesh(new THREE.BoxGeometry(deck.x1 - deck.x0, 0.05, deck.z0 - deck.z1), deckMat, [(deck.x0 + deck.x1) / 2, 0.0, (deck.z0 + deck.z1) / 2]);

  // ---- 縁側（窓の左、家の外壁に沿った一段高い板の間。猫がひなたぼっこする）----
  const ENGAWA = { x0: -3.7, x1: -0.5, z0: HOUSE_Z, z1: HOUSE_Z - 0.85, h: 0.42 };
  {
    const { x0, x1, z0, z1, h } = ENGAWA;
    const boardMat = new THREE.MeshStandardMaterial({ map: deckTexture(), color: '#d8c3a5', roughness: 0.75 });
    boardMat.map = boardMat.map.clone();
    boardMat.map.repeat.set(1, 3);
    boardMat.map.rotation = Math.PI / 2; // 板を縁側の長い方向にそろえる
    boardMat.map.needsUpdate = true;
    mesh(new THREE.BoxGeometry(x1 - x0, 0.04, z0 - z1), boardMat, [(x0 + x1) / 2, h - 0.02, (z0 + z1) / 2]); // 板
    const frameMat = new THREE.MeshStandardMaterial({ color: '#6d5240', roughness: 0.85 });
    mesh(new THREE.BoxGeometry(x1 - x0, 0.08, 0.05), frameMat, [(x0 + x1) / 2, h - 0.08, z1 + 0.025]); // 前の縁
    for (let x = x0 + 0.08; x <= x1 - 0.07; x += (x1 - x0 - 0.15) / 3) {
      mesh(new THREE.BoxGeometry(0.07, h - 0.04, 0.07), frameMat, [x, (h - 0.04) / 2, z1 + 0.06]); // 柱（束）
    }
    // 下の暗い影の部分（床下）
    mesh(new THREE.BoxGeometry(x1 - x0 - 0.1, 0.01, z0 - z1 - 0.1), new THREE.MeshStandardMaterial({ color: '#3b342c', roughness: 1 }), [(x0 + x1) / 2, 0.005, (z0 + z1) / 2], { cast: false });
    // 踏み石
    mesh(new THREE.BoxGeometry(0.5, 0.16, 0.32), new THREE.MeshStandardMaterial({ color: '#8f8b83', roughness: 0.95 }), [-1.45, 0.08, z1 - 0.2]);
    obstacles.push({ minX: x0 - 0.05, maxX: x1 + 0.05, minZ: z1 - 0.38, maxZ: z0 });
  }

  // ---- 飛び石 ----
  const stoneMat = new THREE.MeshStandardMaterial({ color: '#9a978f', roughness: 0.95 });
  [
    [0.95, -3.55],
    [1.25, -4.15],
    [1.0, -4.75],
    [1.35, -5.3],
  ].forEach(([x, z], i) => {
    const s = mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.04, 9), stoneMat, [x, 0.01, z]);
    s.rotation.y = i;
    s.scale.set(1, 1, 0.8);
  });

  // ---- 木の塀（奥・左・右） ----
  const fenceMat = new THREE.MeshStandardMaterial({ map: fenceTexture(), roughness: 0.9, alphaTest: 0.5, side: THREE.DoubleSide });
  const fenceH = 1.4;
  const addFence = (len, pos, rotY, repeat) => {
    const mat = fenceMat.clone();
    mat.map = fenceMat.map.clone();
    mat.map.repeat.set(repeat, 1);
    const f = mesh(new THREE.PlaneGeometry(len, fenceH), mat, pos);
    f.rotation.y = rotY;
  };
  addFence(lawnW, [0, fenceH / 2, FENCE_Z], 0, 18);
  addFence(lawnD, [-FENCE_X, fenceH / 2, (HOUSE_Z + FENCE_Z) / 2], Math.PI / 2, 10);
  addFence(lawnD, [FENCE_X, fenceH / 2, (HOUSE_Z + FENCE_Z) / 2], Math.PI / 2, 10);
  // 塀の下の抜け穴（子猫などがくぐって入ってくる。位置は herd.js の HOLE と合わせる）
  {
    const shape = new THREE.Shape();
    shape.moveTo(-0.15, 0);
    shape.lineTo(-0.13, 0.2);
    shape.quadraticCurveTo(0, 0.36, 0.14, 0.19);
    shape.lineTo(0.15, 0);
    const hole = mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: '#17130f', side: THREE.DoubleSide }), [-FENCE_X + 0.006, 0, -5.4], { cast: false, receive: false });
    hole.rotation.y = Math.PI / 2;
  }
  // 柱
  const postMat = new THREE.MeshStandardMaterial({ color: '#6b4c33', roughness: 0.9 });
  for (let x = -FENCE_X; x <= FENCE_X + 0.01; x += 1.5) mesh(new THREE.BoxGeometry(0.08, fenceH + 0.1, 0.08), postMat, [x, (fenceH + 0.1) / 2, FENCE_Z + 0.05]);

  // ---- 木（左奥） ----
  const tree = { x: -2.9, z: -6.0 };
  const barkMat = new THREE.MeshStandardMaterial({ color: '#5a4331', roughness: 1 });
  mesh(new THREE.CylinderGeometry(0.08, 0.14, 2.0, 10), barkMat, [tree.x, 1.0, tree.z]);
  const leafMat = new THREE.MeshStandardMaterial({ color: '#7fa860', map: leafTexture(), roughness: 0.95 });
  [
    [0, 2.3, 0, 0.75],
    [0.45, 2.0, 0.2, 0.55],
    [-0.4, 2.1, -0.1, 0.6],
    [0.1, 2.7, -0.3, 0.5],
    [-0.2, 1.9, 0.4, 0.5],
    [0.3, 2.5, 0.45, 0.45],
  ].forEach(([x, y, z, r]) => mesh(bumpySphere(r, 7), leafMat, [tree.x + x, y, tree.z + z]));
  blockCircle(tree.x, tree.z, 0.2, 2);

  // ---- 植え込み ----
  const shrubMat = new THREE.MeshStandardMaterial({ color: '#6a9550', map: leafTexture(), roughness: 0.95 });
  const shrubs = [
    [3.75, -3.2, 0.5],
    [-3.8, -3.3, 0.55],
    [3.7, -6.7, 0.5],
  ];
  shrubs.forEach(([x, z, r], i) => {
    const s = mesh(bumpySphere(r, 11 + i), shrubMat, [x, r * 0.7, z]);
    s.scale.y = 0.85;
    blockCircle(x, z, r + 0.05);
  });

  // ---- 花壇（奥の塀ぎわ） ----
  const bed = { x: 1.6, z: -6.85, w: 2.4, d: 0.7 };
  const brickMat = new THREE.MeshStandardMaterial({ color: '#9c5a43', roughness: 0.9 });
  const soilMat = new THREE.MeshStandardMaterial({ color: '#4a3526', roughness: 1 });
  mesh(new THREE.BoxGeometry(bed.w, 0.16, bed.d), brickMat, [bed.x, 0.08, bed.z]);
  mesh(new THREE.BoxGeometry(bed.w - 0.1, 0.02, bed.d - 0.1), soilMat, [bed.x, 0.165, bed.z]);
  const stemMat = new THREE.MeshStandardMaterial({ color: '#4c7a32' });
  const petalColors = ['#f2a0b8', '#f7d54a', '#ffffff', '#b58ad8', '#f27b6b'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 }));
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 46; i++) {
    const x = bed.x + (rnd() - 0.5) * (bed.w - 0.2);
    const z = bed.z + (rnd() - 0.5) * (bed.d - 0.2);
    const h = 0.18 + rnd() * 0.2;
    mesh(new THREE.CylinderGeometry(0.005, 0.006, h, 4), stemMat, [x, 0.17 + h / 2, z], { cast: false });
    mesh(new THREE.SphereGeometry(0.03 + rnd() * 0.015, 8, 6), petalColors[i % petalColors.length], [x, 0.17 + h, z]);
  }
  obstacles.push({ minX: bed.x - bed.w / 2 - 0.1, maxX: bed.x + bed.w / 2 + 0.1, minZ: bed.z - bed.d / 2 - 0.1, maxZ: bed.z + bed.d / 2 + 0.1, h: 0.4 });

  // ---- 植木鉢（デッキの端） ----
  const potMat = new THREE.MeshStandardMaterial({ color: '#b56a45', roughness: 0.85 });
  mesh(new THREE.CylinderGeometry(0.16, 0.12, 0.3, 14), potMat, [2.35, 0.17, -2.45]);
  mesh(bumpySphere(0.22, 5), shrubMat, [2.35, 0.45, -2.45]);
  blockCircle(2.35, -2.45, 0.22);

  // ---- 塀の向こうの家（遠景） ----
  const farMat = new THREE.MeshStandardMaterial({ color: '#c9c3b8', roughness: 1 });
  const farRoof = new THREE.MeshStandardMaterial({ color: '#5b5f66', roughness: 1 });
  [
    [-6, -12, 6, 4.5],
    [1.5, -13, 5, 5.5],
    [8, -11.5, 6, 4],
  ].forEach(([x, z, w, h]) => {
    mesh(new THREE.BoxGeometry(w, h, 5), farMat, [x, h / 2, z], { cast: false });
    const roof = mesh(new THREE.ConeGeometry(w * 0.75, 1.6, 4), farRoof, [x, h + 0.8, z], { cast: false });
    roof.rotation.y = Math.PI / 4;
    roof.scale.z = 0.8;
  });

  return {
    group,
    obstacles,
    // 床の高さ（デッキの上は少し高い）
    groundY: (x, z) => (x > deck.x0 && x < deck.x1 && z < deck.z0 && z > deck.z1 ? 0.025 : 0),
    // 猫が庭で歩ける範囲
    bounds: { minX: -FENCE_X + 0.35, maxX: FENCE_X - 0.35, minZ: FENCE_Z + 0.4, maxZ: HOUSE_Z - 0.3 },
    // 猫が飛び乗れる場所：塀の上（書き方は furniture.js の説明を参照）
    // 塀に向かって飛び乗り、上で庭の方へ向き直って座る
    perches: [
      {
        // 縁側：踏み石の前から飛び乗り、板の上でひなたぼっこ
        id: 'engawa', zone: 'garden', base: new THREE.Vector3(-1.4, 0, HOUSE_Z - 1.45), top: new THREE.Vector3(-1.5, ENGAWA.h, HOUSE_Z - 0.45),
        face: 0, faceTop: -Math.PI / 2 - 0.3, clear: 0.1,
        actions: { sleep: 4, sit: 2, groom: 2 }, down: new THREE.Vector3(-1.35, 0, HOUSE_Z - 1.5),
      },
      {
        id: 'engawa2', name: '縁側', zone: 'garden', base: new THREE.Vector3(-2.7, 0, HOUSE_Z - 1.4), top: new THREE.Vector3(-2.6, ENGAWA.h, HOUSE_Z - 0.45),
        face: 0, faceTop: Math.PI / 2 + 0.6, clear: 0.1, buddy: 'engawa',
        actions: { sleep: 3, sit: 3, lie: 2 }, down: new THREE.Vector3(-2.65, 0, HOUSE_Z - 1.45),
      },
      {
        id: 'fenceBack', zone: 'garden', base: new THREE.Vector3(-1.0, 0, -6.95), top: new THREE.Vector3(-1.0, fenceH, -7.5),
        face: Math.PI, faceTop: 0, clear: 0.12,
        actions: { sit: 3, idle: 1, groom: 1 }, down: new THREE.Vector3(-1.0, 0, -6.85),
      },
      {
        id: 'fenceRight', zone: 'garden', base: new THREE.Vector3(3.95, 0, -5.0), top: new THREE.Vector3(FENCE_X, fenceH, -5.0),
        face: Math.PI / 2, faceTop: -Math.PI / 2, clear: 0.12,
        actions: { sit: 3, idle: 1, groom: 1 }, down: new THREE.Vector3(3.85, 0, -5.0),
      },
    ],
    // 猫が好んで行く場所と、そこでやること
    spots: [
      { name: 'デッキでひなたぼっこ', pos: new THREE.Vector3(1.9, 0, -2.75), face: 0.6, action: 'sleep', dayOnly: true },
      { name: '花のにおい', pos: new THREE.Vector3(1.4, 0, -6.15), face: Math.PI, action: 'sniff' },
      { name: '木の下', pos: new THREE.Vector3(-2.3, 0, -5.35), face: -2.4, action: 'sit' },
      { name: '植え込み', pos: new THREE.Vector3(3.05, 0, -3.45), face: 1.3, action: 'sniff' },
      { name: '植え込み', pos: new THREE.Vector3(-3.1, 0, -3.55), face: -1.4, action: 'sniff' },
    ],
  };
}

// 表面を少しでこぼこさせた球（葉のかたまりに見せる）
function bumpySphere(r, seed) {
  const geo = new THREE.IcosahedronGeometry(r, 4);
  const pos = geo.attributes.position;
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const v = new THREE.Vector3();
  const offsets = new Map(); // 同じ位置の頂点は同じだけ動かして、すき間ができないようにする
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
    if (!offsets.has(key)) offsets.set(key, 0.9 + rnd() * 0.16);
    v.multiplyScalar(offsets.get(key));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}
