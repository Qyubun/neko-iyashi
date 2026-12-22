// 家（リビングの部屋と、庭側の外壁・屋根）を組み立てるファイル
// 奥の壁には床まである大きな窓（掃き出し窓）があり、半分開いているので猫が庭へ出入りできる
//
// 座標の決まり（単位はメートル）
//   x：左(-) ← → 右(+)   y：下(0=床) ↑ 上   z：庭側(-) ← → 手前(+)
//   部屋は横 x=-2.5〜2.5（5m）、奥行き z=-2〜4（6m）。奥の壁(z=-2)の向こうが庭
//   窓に近い側がリビング、手前側（z=2〜4）がベッドのある寝室スペース（ひと続きの1部屋）

import * as THREE from 'three';
import { woodFloorTexture, wallTexture, cardboardTexture, rugTexture, sidingTexture } from './textures.js';

export const ROOM_HEIGHT = 2.5;
export const ROOM = { x0: -2.5, x1: 2.5, z0: -2, z1: 4 }; // 部屋の内側の範囲
const HALF = 2; // 奥の壁（窓のある壁）の位置 z=-HALF
const RW = ROOM.x1 - ROOM.x0; // 部屋の横幅
const RD = ROOM.z1 - ROOM.z0; // 部屋の奥行き
const CZ = (ROOM.z0 + ROOM.z1) / 2; // 奥行きの真ん中
const WALL_T = 0.15; // 壁の厚さ
const OUT_Z = -HALF - WALL_T; // 外壁の面の位置

// 掃き出し窓の位置：x0〜x1、高さ h。右半分が開いている
export const DOOR = { x0: -0.2, x1: 1.2, h: 1.95, openX0: 0.56 };
// 猫が通るときの通り道（部屋側の点と庭側の点）
export const DOOR_PATH = {
  inside: new THREE.Vector3(0.88, 0, -1.5),
  outside: new THREE.Vector3(0.88, 0, -2.6),
};

// 段ボール箱の場所（手前右、寝室スペースの壁ぎわ）。rot は箱の向き
const BOX = { x: 1.95, z: 3.35, rot: Math.PI + 0.3 };
// 箱の正面（rot の方向）へ r メートル離れた床の点
const around = (r) => new THREE.Vector3(BOX.x + Math.sin(BOX.rot) * r, 0, BOX.z + Math.cos(BOX.rot) * r);

export function createRoom() {
  const group = new THREE.Group();

  const plane = (w, h, mat, pos, rotY = 0, rotX = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(...pos);
    m.rotation.set(rotX, rotY, 0);
    m.receiveShadow = true;
    m.castShadow = true; // 壁が日差しをさえぎる（光は窓からだけ入る）
    group.add(m);
    return m;
  };
  const box = (w, h, d, mat, pos, cast = true) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(...pos);
    m.castShadow = cast;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  // ---- 床 ----
  const floorTex = woodFloorTexture();
  floorTex.repeat.set(RW / 2, RD / 2);
  const floor = plane(RW, RD, new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.55 }), [0, 0, CZ], 0, -Math.PI / 2);
  floor.castShadow = false;

  // ---- 部屋の内側の壁 ----
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.95 });
  const { x0, x1, h } = DOOR;
  // 奥の壁：窓の左・右・上の3枚
  const wallMatSide = wallMat.clone();
  wallMatSide.map = wallMat.map.clone();
  wallMatSide.map.repeat.x *= RD / 4; // 長い壁は模様を繰り返して、引き伸ばされないようにする
  wallMatSide.map.needsUpdate = true;
  plane(x0 - ROOM.x0, ROOM_HEIGHT, wallMat, [(ROOM.x0 + x0) / 2, ROOM_HEIGHT / 2, -HALF]);
  plane(ROOM.x1 - x1, ROOM_HEIGHT, wallMat, [(x1 + ROOM.x1) / 2, ROOM_HEIGHT / 2, -HALF]);
  plane(x1 - x0, ROOM_HEIGHT - h, wallMat, [(x0 + x1) / 2, (h + ROOM_HEIGHT) / 2, -HALF]);
  plane(RD, ROOM_HEIGHT, wallMatSide, [ROOM.x0, ROOM_HEIGHT / 2, CZ], Math.PI / 2); // 左
  plane(RD, ROOM_HEIGHT, wallMatSide, [ROOM.x1, ROOM_HEIGHT / 2, CZ], -Math.PI / 2); // 右
  plane(RW, ROOM_HEIGHT, wallMat, [0, ROOM_HEIGHT / 2, ROOM.z1], Math.PI); // 手前
  // 天井（照明で白飛びしないよう、明るさ固定の色）
  plane(RW, RD, new THREE.MeshBasicMaterial({ color: '#8f8a82' }), [0, ROOM_HEIGHT, CZ], 0, Math.PI / 2);

  // 幅木（壁の下の細い板）
  const baseMat = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.6 });
  box(x0 - ROOM.x0, 0.07, 0.015, baseMat, [(ROOM.x0 + x0) / 2, 0.035, -HALF + 0.008], false);
  box(ROOM.x1 - x1, 0.07, 0.015, baseMat, [(x1 + ROOM.x1) / 2, 0.035, -HALF + 0.008], false);
  box(0.015, 0.07, RD, baseMat, [ROOM.x0 + 0.008, 0.035, CZ], false);
  box(0.015, 0.07, RD, baseMat, [ROOM.x1 - 0.008, 0.035, CZ], false);
  box(RW, 0.07, 0.015, baseMat, [0, 0.035, ROOM.z1 - 0.008], false);

  // ---- 家の外壁（庭から見える面）----
  const sidingMat = new THREE.MeshStandardMaterial({ map: sidingTexture(), roughness: 0.85 });
  const W = 4.5; // 家の横幅の半分（となりの部屋のぶんまで外壁を伸ばす）
  const EH = 2.8; // 外壁の高さ
  plane(x0 + W, EH, sidingMat, [(-W + x0) / 2, EH / 2, OUT_Z], Math.PI);
  plane(W - x1, EH, sidingMat, [(x1 + W) / 2, EH / 2, OUT_Z], Math.PI);
  plane(x1 - x0, EH - h, sidingMat, [(x0 + x1) / 2, (h + EH) / 2, OUT_Z], Math.PI);
  plane(8, EH, sidingMat, [-W, EH / 2, OUT_Z + 4], -Math.PI / 2); // 家の左側面
  plane(8, EH, sidingMat, [W, EH / 2, OUT_Z + 4], Math.PI / 2); // 家の右側面
  // 基礎（外壁の下のコンクリート）
  const concrete = new THREE.MeshStandardMaterial({ color: '#a9a6a0', roughness: 1 });
  box(W * 2, 0.12, 0.04, concrete, [0, 0.06, OUT_Z - 0.02], false);

  // 窓の枠の厚み部分（壁の切り口）
  const trim = new THREE.MeshStandardMaterial({ color: '#cfccc5', roughness: 0.5, metalness: 0.3 });
  box(0.04, h, WALL_T, trim, [x0, h / 2, -HALF - WALL_T / 2]);
  box(0.04, h, WALL_T, trim, [x1, h / 2, -HALF - WALL_T / 2]);
  box(x1 - x0, 0.04, WALL_T, trim, [(x0 + x1) / 2, h, -HALF - WALL_T / 2]);
  box(x1 - x0, 0.015, WALL_T, trim, [(x0 + x1) / 2, 0.0075, -HALF - WALL_T / 2], false); // 敷居（レール）

  // ガラス戸2枚：左は閉じたまま、右の戸を左へ寄せて開けてある
  const glass = new THREE.MeshStandardMaterial({
    color: '#cfe6f2',
    transparent: true,
    opacity: 0.12,
    roughness: 0.05,
    metalness: 0.1,
    depthWrite: false,
  });
  const panelW = (x1 - x0) / 2 + 0.02;
  const makePanel = (cx, z) => {
    const g = new THREE.Group();
    g.position.set(cx, 0, z);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(panelW - 0.06, h - 0.08), glass);
    pane.position.y = h / 2;
    g.add(pane);
    const f = 0.035;
    for (const [w, hh, x, y] of [
      [panelW, f, 0, f / 2],
      [panelW, f, 0, h - f / 2],
      [f, h, -panelW / 2 + f / 2, h / 2],
      [f, h, panelW / 2 - f / 2, h / 2],
    ]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, hh, 0.03), trim);
      m.position.set(x, y, 0);
      m.castShadow = true;
      g.add(m);
    }
    group.add(g);
  };
  makePanel(x0 + panelW / 2, -HALF - 0.1); // 閉じている戸（外側のレール）
  makePanel(x0 + panelW / 2 + 0.04, -HALF - 0.05); // 開けて左へ寄せた戸（内側のレール）

  // ---- 屋根（庭側に少し張り出した軒と、奥へ上がる斜面）----
  const roofMat = new THREE.MeshStandardMaterial({ color: '#6e737b', roughness: 0.8 });
  // 軒（下から見える面は明るい色の板）
  box(W * 2 + 0.4, 0.1, 0.7, new THREE.MeshStandardMaterial({ color: '#e6e1d6', roughness: 0.9 }), [0, EH + 0.05, OUT_Z - 0.3]);
  const slope = new THREE.Mesh(new THREE.PlaneGeometry(W * 2 + 0.4, 8), roofMat);
  slope.position.set(0, EH + 0.1 + 1.6, OUT_Z + 3.0);
  slope.rotation.x = -Math.PI / 2 - 0.42; // 庭側の軒が低く、家の奥へ向かって高くなる
  slope.material.side = THREE.DoubleSide;
  slope.castShadow = true;
  slope.receiveShadow = false;
  group.add(slope);

  // ---- ラグ ----
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.4), new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }));
  rug.rotation.x = -Math.PI / 2;
  rug.rotation.z = Math.PI / 2; // 長い辺をソファに沿わせる
  rug.position.set(-0.85, 0.004, -0.05);
  rug.receiveShadow = true;
  group.add(rug);

  // ---- 段ボール箱（上が開いている） ----
  const cbox = createCardboardBox(0.7, 0.3, 0.55); // 猫がすっぽり入れる大きさ
  cbox.position.set(BOX.x, 0, BOX.z);
  cbox.rotation.y = BOX.rot;
  group.add(cbox);

  return {
    group,
    // 猫が歩ける範囲（部屋の中）
    bounds: { minX: ROOM.x0 + 0.3, maxX: ROOM.x1 - 0.3, minZ: ROOM.z0 + 0.3, maxZ: ROOM.z1 - 0.3 },
    // 猫が入れない場所（箱）
    obstacles: [{ minX: BOX.x - 0.47, maxX: BOX.x + 0.47, minZ: BOX.z - 0.46, maxZ: BOX.z + 0.46, h: 0.3 }],
    // 猫が飛び乗れる場所（書き方は furniture.js の説明を参照）
    // 段ボール箱：手前から中へ飛び込み、中で座ったり丸まって寝たりする
    perches: [
      {
        id: 'box', zone: 'inside', base: around(0.7), top: new THREE.Vector3(BOX.x, 0.01, BOX.z),
        face: BOX.rot - Math.PI, faceTop: BOX.rot + Math.PI / 2, clear: 0.6, // 中では箱の長い辺に沿って（部屋の方を）向く
        actions: { sleep: 2, sit: 3 }, down: around(0.78),
      },
    ],
  };
}

// 段ボール箱：底＋側面4枚＋少し開いたフタ
function createCardboardBox(w, h, d) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ map: cardboardTexture(), roughness: 0.9, side: THREE.DoubleSide });
  const th = 0.008; // 段ボールの厚み
  const add = (geo, x, y, z) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  add(new THREE.BoxGeometry(w, th, d), 0, th / 2, 0);
  add(new THREE.BoxGeometry(w, h, th), 0, h / 2, d / 2);
  add(new THREE.BoxGeometry(w, h, th), 0, h / 2, -d / 2);
  add(new THREE.BoxGeometry(th, h, d), w / 2, h / 2, 0);
  add(new THREE.BoxGeometry(th, h, d), -w / 2, h / 2, 0);

  // フタ：ヒンジの位置を回転の中心にするため、空のグループを挟む
  const flap = (pivotX, pivotZ, fw, fd, axis, angle, offX, offZ) => {
    const p = new THREE.Group();
    p.position.set(pivotX, h, pivotZ);
    p.rotation[axis] = angle;
    const m = new THREE.Mesh(new THREE.BoxGeometry(fw, th, fd), mat);
    m.position.set(offX, 0, offZ);
    m.castShadow = true;
    p.add(m);
    g.add(p);
  };
  flap(0, d / 2, w, d / 2, 'x', -0.45, 0, d / 4);
  flap(0, -d / 2, w, d / 2, 'x', 1.25, 0, -d / 4);
  flap(w / 2, 0, w / 2.4, d, 'z', 0.6, w / 4.8, 0);
  return g;
}
