// 画像ファイルを使わずに、プログラムで模様（テクスチャ）を描く道具箱
// 木の床・段ボール・猫の縞模様などをここで作る

import * as THREE from 'three';

// 0〜1 の疑似乱数（同じ seed なら毎回同じ模様になる）
function makeRandom(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function toTexture(canvas, repeatX = 1, repeatY = 1) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

// フローリング（板が並んだ木の床）
export function woodFloorTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const rand = makeRandom(7);
  const plankH = 64;
  for (let row = 0; row < 512 / plankH; row++) {
    let x = -rand() * 200;
    while (x < 512) {
      const w = 180 + rand() * 160;
      const tone = 0.85 + rand() * 0.2;
      g.fillStyle = `rgb(${Math.round(168 * tone)},${Math.round(122 * tone)},${Math.round(82 * tone)})`;
      g.fillRect(x, row * plankH, w, plankH);
      // 木目の細い線
      for (let i = 0; i < 9; i++) {
        g.strokeStyle = `rgba(90,55,30,${0.08 + rand() * 0.12})`;
        g.lineWidth = 1 + rand() * 1.5;
        const y = row * plankH + rand() * plankH;
        g.beginPath();
        g.moveTo(x, y);
        g.bezierCurveTo(x + w * 0.3, y + rand() * 6 - 3, x + w * 0.6, y + rand() * 6 - 3, x + w, y);
        g.stroke();
      }
      // 板と板のすき間
      g.fillStyle = 'rgba(50,30,15,0.55)';
      g.fillRect(x, row * plankH, 2, plankH);
      x += w;
    }
    g.fillStyle = 'rgba(50,30,15,0.5)';
    g.fillRect(0, row * plankH, 512, 2);
  }
  return toTexture(c, 2, 2);
}

// 壁紙（ほんのりざらついた白）
export function wallTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#e9e4da';
  g.fillRect(0, 0, 256, 256);
  const rand = makeRandom(3);
  for (let i = 0; i < 4000; i++) {
    const v = rand() < 0.5 ? 0 : 255;
    g.fillStyle = `rgba(${v},${v},${v},0.035)`;
    g.fillRect(rand() * 256, rand() * 256, 1.5, 1.5);
  }
  return toTexture(c, 4, 3);
}

// 段ボール（茶色に細かい筋）
export function cardboardTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#b98d5a';
  g.fillRect(0, 0, 256, 256);
  const rand = makeRandom(11);
  for (let x = 0; x < 256; x += 4) {
    g.fillStyle = `rgba(120,80,40,${0.05 + rand() * 0.06})`;
    g.fillRect(x, 0, 2, 256);
  }
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = `rgba(90,60,30,${rand() * 0.08})`;
    g.fillRect(rand() * 256, rand() * 256, 2, 2);
  }
  return toTexture(c);
}

// ラグ（毛足のある敷物）
export function rugTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8c9a8a';
  g.fillRect(0, 0, 256, 256);
  const rand = makeRandom(21);
  for (let i = 0; i < 9000; i++) {
    const t = rand();
    g.fillStyle = `rgba(${t < 0.5 ? '60,70,60' : '200,210,195'},0.12)`;
    g.fillRect(rand() * 256, rand() * 256, 1, 2);
  }
  g.strokeStyle = 'rgba(235,228,210,0.8)';
  g.lineWidth = 8;
  g.strokeRect(14, 14, 228, 228);
  return toTexture(c);
}

// 猫の毛並み（茶トラの縞模様）
// 横方向(u)が体の周り、縦方向(v)が頭→しっぽ方向になるように球に貼る想定
export function tabbyFurTexture({ base = '#c98a4b', stripe = '#8a5228', belly = '#efd9bd' } = {}) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 256);
  const rand = makeRandom(5);
  g.filter = 'blur(3px)'; // 縞の境目をぼかして毛の柔らかさを出す

  // 縞：上下（v方向）に走る波打った帯
  for (let i = 0; i < 18; i++) {
    const x0 = (i / 18) * 512 + rand() * 10;
    const w = 9 + rand() * 9;
    g.fillStyle = stripe;
    g.globalAlpha = 0.32 + rand() * 0.18;
    g.beginPath();
    for (let y = 0; y <= 256; y += 8) {
      const x = x0 + Math.sin(y * 0.05 + i) * 6;
      g.lineTo(x, y);
    }
    for (let y = 256; y >= 0; y -= 8) {
      const x = x0 + w + Math.sin(y * 0.05 + i + 0.6) * 6;
      g.lineTo(x, y);
    }
    g.closePath();
    g.fill();
  }
  g.globalAlpha = 1;
  g.filter = 'none';

  // おなか側（球の下側＝画像の下端付近）を明るく
  const grad = g.createLinearGradient(0, 150, 0, 256);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, belly);
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 256);

  // 毛の一本一本の細かい筋
  for (let i = 0; i < 14000; i++) {
    const light = rand() < 0.5;
    g.strokeStyle = light ? 'rgba(255,235,200,0.10)' : 'rgba(60,30,10,0.10)';
    g.lineWidth = 1;
    const x = rand() * 512;
    const y = rand() * 256;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + rand() * 2 - 1, y + 3 + rand() * 4);
    g.stroke();
  }
  return toTexture(c);
}

// 毛の凹凸感（バンプマップ）：細かいノイズで光の当たり方をざらつかせる
export function furBumpTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 256, 256);
  const rand = makeRandom(9);
  for (let i = 0; i < 12000; i++) {
    const v = Math.round(rand() * 255);
    g.strokeStyle = `rgba(${v},${v},${v},0.5)`;
    const x = rand() * 256;
    const y = rand() * 256;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y + 2 + rand() * 3);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  return tex;
}

// 窓の外（空と遠くの建物のシルエット）
export function windowViewTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, '#9cc8ec');
  sky.addColorStop(1, '#e8f2f7');
  g.fillStyle = sky;
  g.fillRect(0, 0, 256, 256);
  const rand = makeRandom(13);
  g.fillStyle = '#b8c4cc';
  let x = 0;
  while (x < 256) {
    const w = 20 + rand() * 40;
    const h = 30 + rand() * 70;
    g.fillRect(x, 256 - h, w - 3, h);
    x += w;
  }
  // 手前の木の葉
  g.fillStyle = 'rgba(90,130,80,0.85)';
  for (let i = 0; i < 40; i++) {
    g.beginPath();
    g.arc(200 + rand() * 70, 150 + rand() * 110, 10 + rand() * 14, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 胴専用の毛並み
// 胴は球を横倒しにして作っているので、画像の「横線」が体を輪のように巻く縞になる。
// 画像の横75%あたりがおなか側、25%あたりが背中側にくる
export function torsoFurTexture({ base = '#c98a4b', stripe = '#8a5228', belly = '#efd9bd' } = {}) {
  const W = 512;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = base;
  g.fillRect(0, 0, W, H);
  const rand = makeRandom(17);

  // 背中の中心の濃い筋
  g.filter = 'blur(6px)';
  g.fillStyle = stripe;
  g.globalAlpha = 0.45;
  g.fillRect(W * 0.25 - 18, 0, 36, H);

  // 体を巻く縞（波打つ横帯）
  g.filter = 'blur(3px)';
  for (let i = 0; i < 16; i++) {
    const y0 = 40 + (i / 16) * (H - 80) + rand() * 8;
    const th = 8 + rand() * 9;
    g.globalAlpha = 0.32 + rand() * 0.18;
    g.beginPath();
    for (let x = 0; x <= W; x += 8) g.lineTo(x, y0 + Math.sin(x * 0.03 + i) * 5);
    for (let x = W; x >= 0; x -= 8) g.lineTo(x, y0 + th + Math.sin(x * 0.03 + i + 0.7) * 5);
    g.closePath();
    g.fill();
  }
  g.globalAlpha = 1;
  g.filter = 'none';

  // おなか（横75%を中心に明るく）
  const grad = g.createLinearGradient(W * 0.5, 0, W, 0);
  grad.addColorStop(0, 'rgba(239,217,189,0)');
  grad.addColorStop(0.35, belly);
  grad.addColorStop(0.65, belly);
  grad.addColorStop(1, 'rgba(239,217,189,0)');
  g.fillStyle = grad;
  g.fillRect(W * 0.5, 0, W * 0.5, H);

  // 毛の細かい筋
  for (let i = 0; i < 22000; i++) {
    g.strokeStyle = rand() < 0.5 ? 'rgba(255,235,200,0.10)' : 'rgba(60,30,10,0.10)';
    const x = rand() * W;
    const y = rand() * H;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 3 + rand() * 4, y + rand() * 2 - 1);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 家の外壁（横張りの板＝サイディング）
export function sidingTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#d8d2c4';
  g.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 32) {
    const grad = g.createLinearGradient(0, y, 0, y + 32);
    grad.addColorStop(0, 'rgba(255,255,255,0.15)');
    grad.addColorStop(1, 'rgba(0,0,0,0.12)');
    g.fillStyle = grad;
    g.fillRect(0, y, 256, 32);
    g.fillStyle = 'rgba(60,55,45,0.35)';
    g.fillRect(0, y + 30, 256, 2);
  }
  return toTexture(c, 4, 2);
}

// 芝生
export function grassTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#5f8a3e';
  g.fillRect(0, 0, 512, 512);
  const rand = makeRandom(31);
  // ところどころ色むら
  for (let i = 0; i < 60; i++) {
    g.fillStyle = rand() < 0.5 ? 'rgba(120,150,60,0.18)' : 'rgba(40,70,30,0.18)';
    g.beginPath();
    g.arc(rand() * 512, rand() * 512, 20 + rand() * 50, 0, Math.PI * 2);
    g.fill();
  }
  // 草の葉
  for (let i = 0; i < 30000; i++) {
    const t = rand();
    g.strokeStyle = t < 0.4 ? 'rgba(150,190,90,0.35)' : t < 0.8 ? 'rgba(45,80,30,0.35)' : 'rgba(190,200,120,0.3)';
    const x = rand() * 512;
    const y = rand() * 512;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + rand() * 3 - 1.5, y - 3 - rand() * 4);
    g.stroke();
  }
  return toTexture(c, 6, 3);
}

// 木の塀（縦板。すき間は透明にして向こうが少し見える）
export function fenceTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  const rand = makeRandom(41);
  for (let x = 0; x < 256; x += 32) {
    const tone = 0.85 + rand() * 0.2;
    g.fillStyle = `rgb(${Math.round(140 * tone)},${Math.round(100 * tone)},${Math.round(68 * tone)})`;
    g.fillRect(x, 0, 28, 128); // 4px のすき間を残す
    for (let i = 0; i < 6; i++) {
      g.fillStyle = `rgba(70,45,25,${0.1 + rand() * 0.15})`;
      g.fillRect(x + rand() * 26, 0, 1, 128);
    }
  }
  return toTexture(c, 8, 1);
}

// ウッドデッキ（横長の板）
export function deckTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  const rand = makeRandom(51);
  for (let y = 0; y < 256; y += 32) {
    const tone = 0.85 + rand() * 0.2;
    g.fillStyle = `rgb(${Math.round(150 * tone)},${Math.round(110 * tone)},${Math.round(78 * tone)})`;
    g.fillRect(0, y, 256, 29);
    for (let i = 0; i < 6; i++) {
      g.fillStyle = `rgba(80,50,30,${0.08 + rand() * 0.12})`;
      g.fillRect(0, y + rand() * 28, 256, 1);
    }
    g.fillStyle = 'rgba(30,20,10,0.8)';
    g.fillRect(0, y + 29, 256, 3);
  }
  return toTexture(c, 3, 1);
}

// 葉っぱのかたまり（明るい葉と暗いすき間がまだらに混ざる）
export function leafTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#3d5f2c';
  g.fillRect(0, 0, 256, 256);
  const rand = makeRandom(61);
  for (let i = 0; i < 2600; i++) {
    const t = rand();
    g.fillStyle = t < 0.45 ? 'rgba(120,165,80,0.55)' : t < 0.8 ? 'rgba(80,120,55,0.55)' : 'rgba(25,40,20,0.6)';
    g.beginPath();
    g.ellipse(rand() * 256, rand() * 256, 2 + rand() * 4, 1 + rand() * 2, rand() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  return toTexture(c, 2, 2);
}
