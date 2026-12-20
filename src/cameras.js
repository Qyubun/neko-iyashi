// カメラの位置を切り替えるファイル
// 部屋のあちこちに置いたペットカメラを、ボタンで順番に切り替える
//
// pos  … カメラを置く場所
// look … 横長の画面で見る先
// tall … 縦長（スマホ縦向き）の画面で見る先。縦長だと上下が広く映るので少し下を向かせる
// hfov … 横方向に映る角度（大きいほど広く映る）

import * as THREE from 'three';

export const CAMERAS = [
  { id: '01', name: 'リビング', pos: [1.7, 2.15, 1.7], look: [-0.45, 0.1, -0.45], tall: [-0.1, -0.35, -0.1], hfov: 82 },
  { id: '02', name: '窓ぎわ', pos: [-1.85, 1.75, 1.2], look: [0.5, 0.35, -1.5], tall: [0.25, -0.1, -1.0], hfov: 76 },
  { id: '03', name: '庭', pos: [3.9, 2.45, -2.4], look: [-0.6, 0, -5.4], tall: [-0.3, -0.4, -4.6], hfov: 88 },
  { id: '04', name: '庭の奥', pos: [4.1, 2.1, -7.15], look: [-0.4, 0.5, -2.6], tall: [0.0, 0.1, -3.4], hfov: 80 },
  { id: '05', name: 'ゆか', pos: [0.5, 0.42, 1.9], look: [-0.3, 0.22, -1.0], tall: [-0.25, 0.05, -0.6], hfov: 84 },
  { id: '06', name: '天井', pos: [0.2, 2.42, 0.6], look: [0.0, 0, -0.4], tall: [0.0, 0, -0.1], hfov: 104 },
];

const STORAGE_KEY = 'neko-iyashi.camera';

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    const saved = CAMERAS.findIndex((c) => c.id === localStorage.getItem(STORAGE_KEY));
    this.index = Math.max(0, saved);
  }

  get current() {
    return CAMERAS[this.index];
  }

  next() {
    this.index = (this.index + 1) % CAMERAS.length;
    localStorage.setItem(STORAGE_KEY, this.current.id);
    this.apply();
  }

  // 位置・向き・画角を、今の画面の縦横比に合わせて設定する
  apply() {
    const cam = this.camera;
    const c = this.current;
    cam.position.set(...c.pos);
    // 横に映る角度を保つように、縦の角度を計算（縦長画面でも部屋の幅が収まる）
    const vFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(c.hfov / 2)) / cam.aspect));
    cam.fov = THREE.MathUtils.clamp(vFov, 50, 100);
    const tallness = THREE.MathUtils.clamp((1.1 - cam.aspect) / 0.6, 0, 1);
    const target = new THREE.Vector3().lerpVectors(new THREE.Vector3(...c.look), new THREE.Vector3(...c.tall), tallness);
    cam.lookAt(target);
    cam.updateProjectionMatrix();
  }
}
