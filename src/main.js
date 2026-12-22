// 全体をつなぐファイル（ここから始まる）
// 3Dの舞台（シーン・カメラ・照明）を用意し、部屋と猫を置いて、毎フレーム動かす

import * as THREE from 'three';
import './style.css';
import { createRoom, DOOR_PATH } from './room.js';
import { createGarden } from './garden.js';
import { createFurniture } from './furniture.js';
import { createToys } from './toys.js';
import { Herd } from './herd.js';
import { NavGrid } from './navigate.js';
import { CameraRig } from './cameras.js';
import { createDaylight } from './daylight.js';
import { setupViewControl } from './viewControl.js';
import { getNow, getHour } from './gameTime.js';
import { updateClock, setupFilters, updateNoise, showCamera, showCatWhere } from './hud.js';
import { Bond } from './bond.js';
import { setupInteraction } from './interaction.js';
import { setupWandPlay } from './wandPlay.js';
import { SoundSystem } from './sound.js';
import { setupMap } from './map.js';
import { setupPhoto } from './photo.js';
import { setupCatList } from './catList.js';

// ---- 描画の準備 ----
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
// スマホの高解像度画面でも重くなりすぎないよう、最大2倍までにする
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap; // 影の輪郭をやわらかく
renderer.toneMapping = THREE.ACESFilmicToneMapping; // 明るさを映像っぽく整える
renderer.toneMappingExposure = 1.2;

// スマホなどで描画の接続が切れて復帰したときは、絵が真っ黒になることがあるので読み直す（くり返しは防ぐ）
canvas.addEventListener('webglcontextrestored', () => {
  const last = Number(sessionStorage.getItem('neko-iyashi.reload') ?? 0);
  if (Date.now() - last < 60000) return;
  sessionStorage.setItem('neko-iyashi.reload', Date.now());
  location.reload();
});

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
  garden: { bounds: garden.bounds, obstacles: garden.obstacles, spots: garden.spots, groundY: garden.groundY },
  door: DOOR_PATH,
  // 猫が飛び乗れる場所（箱・家具・猫グッズ・縁側・塀の上）
  perches: [...room.perches, ...furniture.perches, ...garden.perches],
};

for (const zone of [world.inside, world.garden]) zone.nav = new NavGrid(zone.bounds, zone.obstacles); // 道さがしの地図

// 床のおもちゃ（ボール・ネズミ・毛糸玉・ねこじゃらし）。壁と家具に当たると跳ね返る
const toys = createToys(world.inside.obstacles);
scene.add(toys.group);

const bond = new Bond(); // なつき度（この端末に保存）

// ---- カメラ（マップで切り替え） ----
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 30);
const rig = new CameraRig(camera, (p) => {
  const w = p.z < -2.07 ? world.garden : world.inside;
  const b = w.bounds;
  return p.x > b.minX && p.x < b.maxX && p.z > b.minZ && p.z < b.maxZ && w.nav.open(p.x, p.z, 0.14);
});
showCamera(rig.current, false);


// ---- 猫たち（この家の猫と、遊びに来る猫） ----
// 猫の準備ができるまでは砂嵐を出しておき、つながったときには、もう普段どおり過ごしている
const herd = new Herd({ scene, world, toys, getHour, bond, getCamera: () => rig.spot });
const { cat, brain } = herd.home;
setTimeout(() => document.body.classList.remove('connecting'), 15000); // 読み込めなくても部屋は見せる

// 赤外線ライト：暗視のときだけカメラの位置から部屋を照らす
// （本物のペットカメラも、暗いときは目に見えない赤外線で照らして映している）
const irLight = new THREE.PointLight('#ffffff', 0, 9, 0.7);
scene.add(irLight);
const irFill = new THREE.AmbientLight('#ffffff', 0); // 暗視のとき、影の中もうっすら見せる光
scene.add(irFill);

// 猫が今のカメラに映っているか（映っていなければ、どこにいるかを表示する）
const frustum = new THREE.Frustum();
const projScreen = new THREE.Matrix4();
const catPoint = new THREE.Vector3();
const raycaster = new THREE.Raycaster();
const wallMeshes = room.group.children.filter((m) => m.isMesh);
function isCatOnScreen(who = cat) {
  catPoint.copy(who.root.position);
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
const sound = new SoundSystem({ herd, camera, getHour });
herd.onHiss = (c) => sound.hiss(c);
herd.onClip = (one, name) => sound.onClip(one, name); // 鳴く動き・着地の動きに合わせて音を出す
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
const interaction = setupInteraction({ herd, bond, camera, rig, scene, canvas, isCatOnScreen, sound, debug });

// ---- 遊ぶ（画面をなぞって、ねこじゃらしを振る） ----
const wandPlay = setupWandPlay({
  canvas, camera, rig, toys, herd, bond,
  toast: interaction.toast,
  setPetting: interaction.setPetting,
  onBond: interaction.gain,
});

// ---- マップ・撮影・猫の一覧 ----
setupMap({
  world, herd, rig,
  onPick: (i) => {
    if (i === rig.index) return;
    rig.select(i);
    showCamera(rig.current);
  },
});
const photo = setupPhoto({
  canvas, sound,
  render: () => renderer.render(scene, camera),
  getCamera: () => `CAM ${rig.current.id} ${rig.current.name}`,
  toast: interaction.toast,
});
setupCatList({ herd, bond, getFocus: interaction.focus, setFocus: interaction.setFocus, toast: interaction.toast });
// 開いた画面は、外側か × を押すと閉じる
for (const panel of document.querySelectorAll('.panel')) {
  panel.addEventListener('click', (e) => (e.target === panel || e.target.closest('.close')) && (panel.hidden = true));
}

// ---- カメラの向きとズーム ----
setupViewControl({
  canvas, rig,
  usesFinger: (x, y) => wandPlay.active || interaction.canPetAt(x, y),
  cancelTouch: () => {
    interaction.cancel();
    wandPlay.cancel();
  },
});

// 開発中の確認用に、URLの最後に ?debug を付けると今の行動を表示する
if (debug) {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;top:50px;left:16px;color:#0f0;font:12px monospace;z-index:9';
  document.body.appendChild(el);
  el.style.whiteSpace = 'pre';
  setInterval(() => (el.textContent = herd.cats.map((c) => `${c.look.name}: ${c.brain.label}`).join('\n')), 300);
  window.__neko = { herd, cat, brain, camera, rig, daylight, world, bond, interaction, sound, scene, furniture, toys, wandPlay, photo, THREE }; // ブラウザの開発ツールから触れるように
}

// ---- 毎フレームの処理（1秒に約60回） ----
const clock = new THREE.Clock();
let connected = false;
let simTime = 0; // 確認用に時間を早送りした分も含めた経過時間
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1); // タブを裏にしたあとの大ジャンプを防ぐ
  if (window.__neko?.paused) return; // 確認用：止めて見たいとき
  frame(dt);
});

function frame(dt, draw = true) {
  simTime += dt;
  const t = simTime;
  herd.update(dt, camera);
  if (herd.ready && !connected) {
    connected = true;
    document.body.classList.remove('connecting');
  }
  rig.update(dt);
  toys.update(dt);
  interaction.update(dt);
  wandPlay.update(dt);
  furniture.update(t); // カーテンのゆれなど
  sound.update(dt);
  updateNoise(dt);
  showCatWhere(!herd.ready || herd.cats.some((c) => c.started && isCatOnScreen(c.cat)) ? null : brain.zone);
  irLight.position.copy(camera.position);
  // 暗視は強い赤外線。ふだんも、カメラの小さなライトで猫の顔をほんのり照らす
  const night = filters.look === 'night';
  irLight.intensity = night ? 1.7 : 0.9;
  irFill.intensity = night ? 0.45 : 0;
  // 猫の毛は赤外線をよく反射するので、暗視では明るく写る
  for (const { cat } of herd.cats) cat.setGlow(night ? 1.2 : 0.16);
  if (draw) renderer.render(scene, camera);
}

// 確認用（?debug のときだけ）：秒数ぶん時間を早送りする
if (debug) window.__neko.step = (sec) => {
  const n = Math.round(sec * 30);
  for (let i = 0; i < n; i++) frame(1 / 30, i === n - 1);
};
