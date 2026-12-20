// 部屋を組み立てるファイル
// 床・壁2面・窓・ラグ・段ボール箱を置き、猫が歩ける範囲もここで決める
//
// 座標の決まり（単位はメートル）
//   x：左(-) ← → 右(+)   y：下(0=床) ↑ 上   z：奥(-) ← → 手前(+)
//   部屋は x と z が -2〜2 の 4m 四方。奥の壁は z=-2、左の壁は x=-2

import * as THREE from 'three';
import {
  woodFloorTexture,
  wallTexture,
  cardboardTexture,
  rugTexture,
  windowViewTexture,
} from './textures.js';

export const ROOM_SIZE = 4;
export const ROOM_HEIGHT = 2.5;
const HALF = ROOM_SIZE / 2;

export function createRoom() {
  const group = new THREE.Group();

  // ---- 床 ----
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE),
    new THREE.MeshStandardMaterial({ map: woodFloorTexture(), roughness: 0.55 }),
  );
  floor.rotation.x = -Math.PI / 2; // 立っている板を寝かせて床にする
  floor.receiveShadow = true;
  group.add(floor);

  // ---- 壁（奥と左） ----
  const wallMat = new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.95 });

  // 奥の壁は窓の穴をあけたいので、窓の周りを4枚の板で作る
  const win = { x: 0.3, y: 0.75, w: 1.3, h: 1.05 }; // 窓の中心x・下端y・幅・高さ
  const backWall = new THREE.Group();
  const addWallPiece = (cx, cy, w, h) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
    m.position.set(cx, cy, -HALF);
    m.receiveShadow = true;
    backWall.add(m);
  };
  const winL = win.x - win.w / 2;
  const winR = win.x + win.w / 2;
  const winT = win.y + win.h;
  addWallPiece((-HALF + winL) / 2, ROOM_HEIGHT / 2, winL + HALF, ROOM_HEIGHT); // 窓の左
  addWallPiece((winR + HALF) / 2, ROOM_HEIGHT / 2, HALF - winR, ROOM_HEIGHT); // 窓の右
  addWallPiece(win.x, win.y / 2, win.w, win.y); // 窓の下
  addWallPiece(win.x, (winT + ROOM_HEIGHT) / 2, win.w, ROOM_HEIGHT - winT); // 窓の上
  group.add(backWall);

  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_SIZE, ROOM_HEIGHT), wallMat);
  leftWall.rotation.y = Math.PI / 2;
  leftWall.position.set(-HALF, ROOM_HEIGHT / 2, 0);
  leftWall.receiveShadow = true;
  group.add(leftWall);

  // カメラ側の壁（右と手前）と天井。カメラの横に少し映り込むので、黒く抜けないように置く
  const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_SIZE, ROOM_HEIGHT), wallMat);
  rightWall.rotation.y = -Math.PI / 2;
  rightWall.position.set(HALF, ROOM_HEIGHT / 2, 0);
  group.add(rightWall);
  const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_SIZE, ROOM_HEIGHT), wallMat);
  frontWall.rotation.y = Math.PI;
  frontWall.position.set(0, ROOM_HEIGHT / 2, HALF);
  group.add(frontWall);
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM_SIZE, ROOM_SIZE),
    new THREE.MeshBasicMaterial({ color: '#8f8a82' }), // 天井は照明で白飛びしないよう、明るさ固定
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM_HEIGHT;
  group.add(ceiling);

  // 幅木（壁の下の細い板）
  const baseMat = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.6 });
  const baseBack = new THREE.Mesh(new THREE.BoxGeometry(ROOM_SIZE, 0.07, 0.015), baseMat);
  baseBack.position.set(0, 0.035, -HALF + 0.008);
  group.add(baseBack);
  const baseLeft = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.07, ROOM_SIZE), baseMat);
  baseLeft.position.set(-HALF + 0.008, 0.035, 0);
  group.add(baseLeft);

  // ---- 窓 ----
  const view = new THREE.Mesh(
    new THREE.PlaneGeometry(win.w, win.h),
    new THREE.MeshBasicMaterial({ map: windowViewTexture() }), // 外の景色は照明の影響を受けない明るさ
  );
  view.position.set(win.x, win.y + win.h / 2, -HALF - 0.05);
  group.add(view);
  view.userData.isWindowView = true;

  const frameMat = new THREE.MeshStandardMaterial({ color: '#d9d6cf', roughness: 0.4, metalness: 0.2 });
  const t = 0.05; // 枠の太さ
  const frames = [
    [win.x, win.y + win.h, win.w + t, t, 0.08], // 上
    [win.x, win.y, win.w + t, t, 0.08], // 下
    [winL, win.y + win.h / 2, t, win.h, 0.08], // 左
    [winR, win.y + win.h / 2, t, win.h, 0.08], // 右
    [win.x, win.y + win.h / 2, t * 0.6, win.h, 0.05], // 真ん中の桟
  ];
  for (const [x, y, w, h, d] of frames) {
    const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat);
    f.position.set(x, y, -HALF);
    f.castShadow = true;
    group.add(f);
  }
  // 窓台（あとで猫が乗れるように少し出っ張らせる）
  const sill = new THREE.Mesh(new THREE.BoxGeometry(win.w + 0.2, 0.04, 0.2), frameMat);
  sill.position.set(win.x, win.y - 0.02, -HALF + 0.1);
  sill.castShadow = sill.receiveShadow = true;
  group.add(sill);

  // ---- ラグ ----
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 1.15),
    new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 1 }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0.3, 0.004, 0.3);
  rug.receiveShadow = true;
  group.add(rug);

  // ---- 段ボール箱（上が開いている） ----
  const box = createCardboardBox(0.55, 0.32, 0.42);
  box.position.set(-1.35, 0, -1.3);
  box.rotation.y = 0.25;
  group.add(box);

  // 猫が歩いてよい範囲（壁から少し内側）
  const bounds = { minX: -HALF + 0.3, maxX: HALF - 0.3, minZ: -HALF + 0.3, maxZ: HALF - 0.3 };

  // 猫が入れない場所（箱）。回転は無視して少し大きめの四角で表す
  const obstacles = [{ minX: -1.75, maxX: -0.95, minZ: -1.7, maxZ: -0.9 }];

  // 窓の外を見るときに猫が座る場所
  const windowSpot = new THREE.Vector3(win.x, 0, -HALF + 0.45);

  return { group, bounds, obstacles, windowSpot, windowView: view };
}

// 段ボール箱：底＋側面4枚＋少し開いたフタ
function createCardboardBox(w, h, d) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    map: cardboardTexture(),
    roughness: 0.9,
    side: THREE.DoubleSide, // 内側も見えるように
  });
  const th = 0.008; // 段ボールの厚み
  const add = (geo, x, y, z, rx = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    m.rotation.z = rz;
    m.castShadow = m.receiveShadow = true;
    g.add(m);
    return m;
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
  flap(0, d / 2, w, d / 2, 'x', -0.45, 0, d / 4); // 手前のフタ（外向きに少し持ち上がる）
  flap(0, -d / 2, w, d / 2, 'x', 1.25, 0, -d / 4); // 奥のフタ（ほぼ立っている）
  flap(w / 2, 0, w / 2.4, d, 'z', 0.6, w / 4.8, 0); // 右のフタ
  return g;
}
