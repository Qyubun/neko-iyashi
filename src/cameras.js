// カメラの位置を切り替えるファイル
// 部屋のあちこちに置いたペットカメラを、ボタンで順番に切り替える
//
// pos  … カメラを置く場所
// look … 横長の画面で見る先
// tall … 縦長（スマホ縦向き）の画面で見る先。縦長だと上下が広く映るので少し下を向かせる
// hfov … 横方向に映る角度（大きいほど広く映る）
// perch … カメラのすぐ前の、猫が登ってこられる場所（furniture.js の perches の id）
// touch … 床から前足が届くほど低いカメラか
// spot … 呼んだとき・おやつを置いたときに猫が来る床の場所 [x, z]（画面の真ん中より少し下に映る所）

import * as THREE from 'three';

export const CAMERAS = [
  { id: '01', name: 'リビング', pos: [0.5, 2.18, 3.94], look: [-0.2, 0.1, -1.2], tall: [-0.2, -0.2, -1.2], hfov: 84, spot: [0.07, 0.77], perch: 'camShelf1' },
  { id: '02', name: '窓ぎわ', pos: [-2.3, 1.85, 1.75], look: [0.6, 0.35, -1.5], tall: [0.6, 0.2, -1.5], hfov: 80, spot: [-0.23, -0.71], perch: 'camShelf2' },
  { id: '03', name: '庭', pos: [3.9, 2.45, -2.4], look: [-0.6, 0, -5.4], tall: [-0.3, -0.4, -4.6], hfov: 88, spot: [1.7, -3.86] },
  { id: '04', name: '庭の奥', pos: [4.1, 2.1, -7.15], look: [-0.4, 0.5, -2.6], tall: [0.0, 0.1, -3.4], hfov: 80, spot: [1.6, -4.63] },
  { id: '05', name: 'ゆか', pos: [0.7, 0.42, 2.6], look: [-0.4, 0.22, -0.9], tall: [-0.4, 0.07, -0.9], hfov: 84, spot: [0.25, 1.18], touch: true },
  { id: '06', name: 'ベッド', pos: [1.6, 2.2, 0.2], look: [-1.3, 0.2, 3.0], tall: [-1.3, -0.05, 3.0], hfov: 84, spot: [-0.33, 2.07] },
  { id: '07', name: '天井', pos: [0.0, 2.42, 1.0], look: [0.0, 0, 0.2], tall: [0.0, -1.45, 0.2], hfov: 110, spot: [0.0, 1.0] },
  { id: '08', name: 'テーブル', pos: [-0.62, 0.58, 0.44], look: [-0.45, 0.42, -2.4], tall: [-0.45, 0.34, -2.4], hfov: 80, spot: [-0.35, -1.05], perch: 'table' },
];

const MAX_ZOOM = 4;
const TURN = { yaw: 1.1, pitch: 0.7 }; // もとの向きから、左右・上下に動かせる角度（ラジアン。1.1で約63°）
const UP = 0.6; // これより上は向けない
const DOWN = -1.5; // 真下のすぐ手前まで

const STORAGE_KEY = 'neko-iyashi.camera';

export class CameraRig {
  // isOpen … その床の点に猫が立てるかを答える関数
  constructor(camera, isOpen = () => true) {
    this.camera = camera;
    this.isOpen = isOpen;
    const saved = CAMERAS.findIndex((c) => c.id === localStorage.getItem(STORAGE_KEY));
    this.index = Math.max(0, saved);
    // 見ている人が動かした向きとズーム（goal へなめらかに近づける）
    this.view = { yaw: 0, pitch: 0, zoom: 1 };
    this.goal = { yaw: 0, pitch: 0, zoom: 1 };
  }

  get current() {
    return CAMERAS[this.index];
  }

  // 今のカメラの前で、猫が来る場所
  //   zone … 'inside'（部屋）か 'garden'（庭）  pos … いつもの場所  face … カメラの方を向く角度
  //   near … なついた猫が来る、もっと近くの場所  eye … レンズの位置
  get spot() {
    const c = this.current;
    const pos = new THREE.Vector3(c.spot[0], 0, c.spot[1]);
    const face = Math.atan2(c.pos[0] - pos.x, c.pos[2] - pos.z);
    const eye = new THREE.Vector3(...c.pos);
    return { zone: pos.z < -2.07 ? 'garden' : 'inside', pos, face, eye, near: this.near ?? pos, perch: c.perch, touch: c.touch };
  }

  // 画面の下の方に映る、カメラにいちばん近い床の点を探す
  #findNear() {
    const c = this.current;
    const eye = new THREE.Vector3(...c.pos);
    const fwd = this.camera.getWorldDirection(new THREE.Vector3());
    const flat = fwd.clone().setY(0);
    const far = new THREE.Vector3(c.spot[0], 0, c.spot[1]);
    if (flat.length() < 0.2) return (this.near = far); // 真下を向いたカメラ
    const down = Math.asin(-fwd.y) + THREE.MathUtils.degToRad(this.camera.fov / 2) * 0.72;
    let d = c.touch ? 0.46 : eye.y / Math.tan(Math.min(1.4, down));
    flat.normalize();
    this.near = far;
    const limit = Math.hypot(far.x - eye.x, far.z - eye.z);
    for (d = Math.max(d, 0.4); d < limit; d += 0.1) {
      const p = new THREE.Vector3(eye.x + flat.x * d, 0, eye.z + flat.z * d);
      if (this.isOpen(p)) {
        this.near = p;
        return;
      }
    }
  }

  // 猫がつついた：カメラが少しゆれる
  bump() {
    this.shake = 1;
  }

  // ----- 向きとズーム（viewControl.js から） -----

  // 向きやズームを変えているか
  get moved() {
    const g = this.goal;
    return g.zoom > 1.01 || Math.abs(g.yaw) > 0.01 || Math.abs(g.pitch) > 0.01;
  }

  // 画面の1pxが、およそ何ラジアンか（ズームするほど細かく動く）
  #radPerPx(zoom) {
    return (2 * Math.tan(THREE.MathUtils.degToRad(this.baseFov / 2))) / zoom / window.innerHeight;
  }

  // 画面を (dx, dy)px 引きずったぶん向きを変える（景色が指についてくる）
  turn(dx, dy) {
    const k = this.#radPerPx(this.goal.zoom);
    this.#setGoal(this.goal.yaw + dx * k, this.goal.pitch + dy * k, this.goal.zoom);
  }

  // k 倍にズームする。(x, y) は画面のまんなかから見た位置で、そこを中心に大きくなる
  zoomBy(k, x = 0, y = 0) {
    const g = this.goal;
    const zoom = THREE.MathUtils.clamp(g.zoom * k, 1, MAX_ZOOM);
    const d = this.#radPerPx(g.zoom) - this.#radPerPx(zoom);
    this.#setGoal(g.yaw - x * d, g.pitch - y * d, zoom);
  }

  resetView() {
    this.#setGoal(0, 0, 1);
  }

  #setGoal(yaw, pitch, zoom) {
    const { clamp } = THREE.MathUtils;
    const p = this.baseAngle.x;
    pitch = clamp(pitch, -TURN.pitch, TURN.pitch);
    if (!this.steep) pitch = clamp(p + pitch, Math.min(p, DOWN), Math.max(p, UP)) - p;
    this.goal = { yaw: clamp(yaw, -TURN.yaw, TURN.yaw), pitch, zoom };
    this.onView?.();
  }

  // もとの向きに、動かしたぶんを足してカメラに反映する
  #applyView() {
    const cam = this.camera;
    const { yaw, pitch, zoom } = this.view;
    const e = this.baseAngle;
    if (this.steep) {
      // 真下を見るカメラは、左右に回すと景色がぐるぐる回ってしまうので、首をかしげるように動かす
      cam.quaternion.copy(this.base).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')));
    } else cam.quaternion.setFromEuler(new THREE.Euler(e.x + pitch, e.y + yaw, 0, 'YXZ'));
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(this.baseFov / 2)) / zoom));
    cam.updateProjectionMatrix();
  }

  update(dt) {
    const ease = Math.min(1, dt * 14);
    let far = 0;
    for (const key of ['yaw', 'pitch', 'zoom']) {
      const d = this.goal[key] - this.view[key];
      far = Math.max(far, Math.abs(d));
      this.view[key] = Math.abs(d) < 0.0005 ? this.goal[key] : this.view[key] + d * ease;
    }
    if (far > 0 || this.shake > 0) this.#applyView();

    if (!(this.shake > 0)) return;
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.time = (this.time ?? 0) + dt;
    const k = this.shake ** 2 * 0.035;
    this.camera.rotateZ(Math.sin(this.time * 38) * k);
    this.camera.rotateX(Math.sin(this.time * 31 + 1) * k * 0.7);
  }

  next() {
    this.index = (this.index + 1) % CAMERAS.length;
    localStorage.setItem(STORAGE_KEY, this.current.id);
    this.view = { yaw: 0, pitch: 0, zoom: 1 };
    this.goal = { yaw: 0, pitch: 0, zoom: 1 };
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
    this.base = cam.quaternion.clone();
    this.baseFov = cam.fov;
    this.baseAngle = new THREE.Euler().setFromQuaternion(this.base, 'YXZ');
    this.steep = this.baseAngle.x < -1.1;
    this.shake = 0;
    this.#findNear(); // 猫が来る場所は、もとの向きで決める
    this.#applyView();
    this.onView?.();
  }
}
