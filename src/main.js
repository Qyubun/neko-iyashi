// 全体をつなぐファイル（ここから始まる）
// 3Dの舞台（シーン・カメラ・照明）を用意し、部屋と猫を置いて、毎フレーム動かす

import * as THREE from 'three';
import './style.css';
import { createRoom, DOOR_PATH } from './room.js';
import { createGarden } from './garden.js';
import { createFurniture } from './furniture.js';
import { createToys } from './toys.js';
import { Cat } from './cat.js';
import { CatBrain } from './catBrain.js';
import { CameraRig } from './cameras.js';
import { createDaylight } from './daylight.js';
import { getNow, getHour } from './gameTime.js';
import { updateClock, setupFilters, updateNoise, showCamera, showCatWhere } from './hud.js';
import { Bond } from './bond.js';
import { setupInteraction } from './interaction.js';
import { setupWandPlay } from './wandPlay.js';
import { SoundSystem } from './sound.js';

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

// ---- 家と庭と照明（照明の明るさは現実の時刻で変わる） ----
const room = createRoom();
scene.add(room.group);
const garden = createGarden();
scene.add(garden.group);
const furniture = createFurniture();
scene.add(furniture.group);
const daylight = createDaylight(scene);

// 猫が知っておく世界：部屋と庭それぞれの歩ける範囲・障害物と、窓の通り道
const world = {
  inside: { bounds: room.bounds, obstacles: [...room.obstacles, ...furniture.obstacles], spots: furniture.spots },
  garden: { bounds: garden.bounds, obstacles: garden.obstacles, spots: garden.spots },
  door: DOOR_PATH,
  // 猫が飛び乗れる場所（箱・家具・猫グッズ・縁側・塀の上）
  perches: [...room.perches, ...furniture.perches, ...garden.perches],
};

// 床のおもちゃ（ボール・ネズミ・毛糸玉・ねこじゃらし）。壁と家具に当たると跳ね返る
const toys = createToys(world.inside.obstacles);
scene.add(toys.group);

// ---- 猫 ----
const cat = new Cat();
cat.root.position.set(0.2, 0, 0.6);
cat.root.rotation.y = -2.4;
scene.add(cat.root);

const bond = new Bond(); // なつき度（この端末に保存）
// rig（カメラ）はこの下で作るので、猫が来る場所は呼ばれたときに調べる
const brain = new CatBrain(cat, world, () => getHour(), {
  getAffection: () => bond.ratio,
  getCallSpot: () => rig.spot,
  toys,
});
// 夜に開いたら、最初から寝ていることが多い
if (Math.random() < brain.sleepiness()) brain.startAsleep();
else brain.enter('idle');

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

// 猫が今のカメラに映っているか（映っていなければ、どこにいるかを表示する）
const frustum = new THREE.Frustum();
const projScreen = new THREE.Matrix4();
const catPoint = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const wallMeshes = room.group.children.filter((m) => m.isMesh);
function isCatOnScreen() {
  catPoint.copy(cat.root.position);
  catPoint.y += 0.15; // 体の真ん中あたり（家具や塀の上にいるときはその高さ）
  projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projScreen);
  if (!frustum.containsPoint(catPoint)) return false;
  // 画面の範囲内でも、壁の向こうにいたら見えない
  const dir = catPoint.clone().sub(camera.position);
  const dist = dir.length();
  raycaster.set(camera.position, dir.normalize());
  raycaster.far = dist - 0.2;
  return raycaster.intersectObjects(wallMeshes, false).every((hit) => hit.object.material.transparent);
}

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

// ---- 音（右上のボタンでオン・オフ） ----
const sound = new SoundSystem({ cat, brain, camera, getHour });
cat.onClip = (name) => sound.onClip(name); // 鳴く動き・着地の動きに合わせて音を出す
const soundBtn = document.getElementById('sound-btn');
const showSound = () => {
  soundBtn.classList.toggle('on', sound.enabled);
  soundBtn.setAttribute('aria-label', sound.enabled ? '音を消す' : '音を出す');
};
soundBtn.addEventListener('click', () => {
  sound.toggle();
  showSound();
});
showSound();

// ---- 触れ合い（呼ぶ・おやつ・撫でる） ----
const debug = new URLSearchParams(location.search).has('debug');
const interaction = setupInteraction({ cat, brain, bond, camera, rig, scene, canvas, isCatOnScreen, sound, debug });

// ---- 遊ぶ（画面をなぞって、ねこじゃらしを振る） ----
const wandPlay = setupWandPlay({
  canvas, camera, rig, toys, brain, bond,
  toast: interaction.toast,
  setPetting: interaction.setPetting,
  onBond: interaction.gain,
});

// 開発中の確認用に、URLの最後に ?debug を付けると今の行動を表示する
if (debug) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;top:50px;left:16px;color:#0f0;font:12px monospace;z-index:9';
  document.body.appendChild(el);
  brain.onChange = () => (el.textContent = `状態: ${brain.label}`);
  brain.onChange();
  window.__neko = { cat, brain, camera, rig, daylight, world, bond, interaction, sound, scene, furniture, toys, wandPlay, THREE }; // ブラウザの開発ツールから触れるように
}

// ---- 毎フレームの処理（1秒に約60回） ----
const clock = new THREE.Clock();
let simTime = 0; // 確認用に時間を早送りした分も含めた経過時間
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1); // タブを裏にしたあとの大ジャンプを防ぐ
  frame(dt);
});

function frame(dt, draw = true) {
  simTime += dt;
  const t = simTime;
  brain.update(dt);
  cat.update(dt, t, { walkSpeed: brain.speed, turnRate: brain.turnRate, lookAt: camera.position, watch: brain.watch });
  toys.update(dt);
  interaction.update(dt);
  wandPlay.update(dt);
  furniture.update(t); // カーテンのゆれなど
  sound.update(dt);
  updateNoise(dt);
  showCatWhere(isCatOnScreen() ? null : brain.zone);
  irLight.position.copy(camera.position);
  irLight.intensity = filters.look === 'night' ? 7 : 0;
  if (draw) renderer.render(scene, camera);
}

// 確認用（?debug のときだけ）：秒数ぶん時間を早送りする
if (debug) window.__neko.step = (sec) => {
  const n = Math.round(sec * 30);
  for (let i = 0; i < n; i++) frame(1 / 30, i === n - 1);
};
