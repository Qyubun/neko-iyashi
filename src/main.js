// 全体をつなぐファイル（ここから始まる）
// 3Dの舞台（シーン・カメラ・照明）を用意し、部屋と猫を置いて、毎フレーム動かす

import * as THREE from 'three';
import './style.css';
import { createRoom } from './room.js';
import { Cat } from './cat.js';
import { CatBrain } from './catBrain.js';
import { CameraRig } from './cameras.js';
import { createDaylight } from './daylight.js';
import { getNow, getHour } from './gameTime.js';
import { updateClock, setupFilters, updateNoise, showCamera } from './hud.js';

// ---- 描画の準備 ----
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
// スマホの高解像度画面でも重くなりすぎないよう、最大2倍までにする
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap; // 影の輪郭をやわらかく
renderer.toneMapping = THREE.ACESFilmicToneMapping; // 明るさを映像っぽく整える
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#1a1a1a');

// ---- 部屋と照明（照明の明るさは現実の時刻で変わる） ----
const room = createRoom();
scene.add(room.group);
const daylight = createDaylight(scene, room);

// ---- 猫 ----
const cat = new Cat();
cat.root.position.set(0.2, 0, 0.4);
cat.root.rotation.y = -2.4;
scene.add(cat.root);

const brain = new CatBrain(cat, room, () => getHour());
// 夜に開いたら、最初から寝ていることが多い
brain.enter(Math.random() < brain.sleepiness() ? 'sleep' : 'idle');

// ---- カメラ（ボタンで切り替え） ----
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 30);
const rig = new CameraRig(camera);
showCamera(rig.current, false);
document.getElementById('camera-btn').addEventListener('click', () => {
  rig.next();
  showCamera(rig.current);
});

// 赤外線ライト：暗視のときだけカメラの位置から部屋を照らす
// （本物のペットカメラも、暗いときは目に見えない赤外線で照らして映している）
const irLight = new THREE.PointLight('#ffffff', 0, 9, 1.2);
scene.add(irLight);

// ---- 画面の大きさに合わせる ----
function resize() {
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  rig.apply();
}
window.addEventListener('resize', resize);
resize();

// ---- 文字表示とフィルター ----
const filters = setupFilters(() => daylight.state.dark);
function everySecond() {
  updateClock();
  daylight.update(getNow());
  filters.refresh(); // オートのときに昼夜で見た目を切り替える
}
everySecond();
setInterval(everySecond, 1000);

// 開発中の確認用に、URLの最後に ?debug を付けると今の行動を表示する
if (new URLSearchParams(location.search).has('debug')) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;top:50px;left:16px;color:#0f0;font:12px monospace;z-index:9';
  document.body.appendChild(el);
  brain.onChange = () => (el.textContent = `状態: ${brain.label}`);
  brain.onChange();
  window.__neko = { cat, brain, camera, rig, daylight }; // ブラウザの開発ツールから触れるように
}

// ---- 毎フレームの処理（1秒に約60回） ----
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1); // タブを裏にしたあとの大ジャンプを防ぐ
  const t = clock.elapsedTime;
  brain.update(dt);
  cat.update(dt, t, { walkSpeed: brain.speed });
  updateNoise(dt);
  irLight.position.copy(camera.position);
  irLight.intensity = filters.look === 'night' ? 7 : 0;
  renderer.render(scene, camera);
});
