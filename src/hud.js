// 画面に重ねる文字（REC・時刻・カメラ名）と、フィルター切り替えを担当するファイル

import { getNow } from './gameTime.js';

// ---- 時刻表示 ----
const clockEl = document.getElementById('clock');
const pad = (n) => String(n).padStart(2, '0');

export function updateClock() {
  const d = getNow();
  clockEl.textContent =
    `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// ---- カメラ名と、切り替えたときの砂嵐 ----
const camLabel = document.getElementById('cam-label');

export function showCamera(cam, withStatic = true) {
  camLabel.textContent = `CAM ${cam.id} ・ ${cam.name}`;
  if (!withStatic) return;
  // 一瞬だけ砂嵐を強く出して、映像が切り替わった感じを出す
  document.body.classList.add('switching');
  setTimeout(() => document.body.classList.remove('switching'), 280);
}

// ---- 猫が画面に映っていないときの案内 ----
const whereEl = document.getElementById('cat-where');
let whereShown;
export function showCatWhere(zone) {
  if (zone === whereShown) return;
  whereShown = zone;
  whereEl.textContent = zone ? `猫は${zone === 'garden' ? '庭' : '部屋'}にいます` : '';
  whereEl.classList.toggle('visible', !!zone);
}

// ---- フィルター ----
// name はCSSのクラス名（style.css の body.filter-○○）と対応している
// オート：昼や照明が点いているときはペットカメラ、暗いときは暗視に自動で切り替える
const FILTERS = [
  { name: 'auto', label: 'オート' },
  { name: 'petcam', label: 'ペットカメラ' },
  { name: 'natural', label: 'ナチュラル' },
  { name: 'night', label: '暗視' },
  { name: 'mono', label: 'モノクロ' },
];
const STORAGE_KEY = 'neko-iyashi.filter';
const LOOKS = ['petcam', 'natural', 'night', 'mono'];

export function setupFilters(isDark) {
  const btn = document.getElementById('filter-btn');
  // 前回選んだフィルターをブラウザに覚えておく
  let index = Math.max(0, FILTERS.findIndex((f) => f.name === localStorage.getItem(STORAGE_KEY)));
  let shown = null;

  // 実際に画面にかける見た目を決める（オートのときは暗さで判断）
  const refresh = () => {
    const f = FILTERS[index];
    let look = f.name;
    let label = f.label;
    if (f.name === 'auto') {
      look = isDark() ? 'night' : 'petcam';
      label = look === 'night' ? 'オート・暗視' : 'オート';
    }
    if (look !== shown) {
      for (const l of LOOKS) document.body.classList.remove(`filter-${l}`);
      document.body.classList.add(`filter-${look}`);
      shown = look;
    }
    btn.textContent = `フィルター：${label}`;
  };

  btn.addEventListener('click', () => {
    index = (index + 1) % FILTERS.length;
    localStorage.setItem(STORAGE_KEY, FILTERS[index].name);
    refresh();
  });
  refresh();
  return {
    refresh,
    get look() {
      return shown; // 今かかっている見た目（'night' なら暗視）
    },
  };
}

// ---- ノイズ（砂嵐のざらつき） ----
// 小さな画像に毎回ランダムな点を描き、画面いっぱいに引き伸ばして重ねる
// 画面の約1/3の大きさで作ると、粒が細かく、かつ軽い
const noiseCanvas = document.getElementById('noise');
const nctx = noiseCanvas.getContext('2d');
let noiseImg;
function sizeNoise() {
  noiseCanvas.width = Math.ceil(window.innerWidth / 3);
  noiseCanvas.height = Math.ceil(window.innerHeight / 3);
  noiseImg = nctx.createImageData(noiseCanvas.width, noiseCanvas.height);
}
sizeNoise();
window.addEventListener('resize', sizeNoise);
let noiseWait = 0;

export function updateNoise(dt) {
  // 毎フレーム描くと重いので、1秒に約20回だけ描き直す
  noiseWait -= dt;
  if (noiseWait > 0) return;
  noiseWait = 0.05;
  const data = noiseImg.data;
  for (let i = 0; i < data.length; i += 4) {
    const v = Math.random() * 255;
    data[i] = data[i + 1] = data[i + 2] = v;
    data[i + 3] = 255;
  }
  nctx.putImageData(noiseImg, 0, 0);
}
