// 写真を撮って、この端末に保存するファイル
//
// 画面のフィルター（CSS）は、3Dの絵そのものには入っていない。
// そこで写真では、同じ計算を1点ずつ行って色を変え、ノイズや周辺の暗さも描き足す
//
// 保存のしかた
//   ・iPhone / iPad … 共有の画面を開く（「画像を保存」で写真アプリに入る）
//   ・それ以外 …… ダウンロードとして保存する

import { getNow } from './gameTime.js';

const pad = (n) => String(n).padStart(2, '0');
const isApple = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

// ---- CSSのフィルターと同じ計算 ----
// それぞれ「新しい赤・緑・青 = 元の赤・緑・青 × 9個の数 ＋ ずれ」の形にする
function matrixOf(name, v) {
  const L = [0.2126, 0.7152, 0.0722];
  const scale = (k, o = 0) => ({ m: [k, 0, 0, 0, k, 0, 0, 0, k], o });
  // s=1 で元のまま、s=0 で白黒
  const saturate = (s) => ({ m: [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => L[c] * (1 - s) + (r === c ? s : 0))), o: 0 });
  if (name === 'brightness') return scale(v);
  if (name === 'contrast') return scale(v, 127.5 * (1 - v));
  if (name === 'saturate') return saturate(v);
  if (name === 'grayscale') return saturate(1 - v);
  if (name === 'sepia') {
    const S = [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131];
    return { m: S.map((x, i) => x * v + (i % 4 === 0 ? 1 - v : 0)), o: 0 };
  }
  if (name === 'hue-rotate') {
    const c = Math.cos(v);
    const s = Math.sin(v);
    const A = [0.213, 0.715, 0.072];
    const C = [0.787, -0.715, -0.072, -0.213, 0.285, -0.072, -0.213, -0.715, 0.928];
    const D = [-0.213, -0.715, 0.928, 0.143, 0.14, -0.283, -0.787, 0.715, 0.072];
    return { m: C.map((x, i) => A[i % 3] + x * c + D[i] * s), o: 0 };
  }
  return null;
}

function applyFilter(ctx, w, h, css) {
  const steps = [...css.matchAll(/([a-z-]+)\(([-\d.]+)(deg|rad|%)?\)/g)]
    .map(([, name, v, unit]) => matrixOf(name, unit === 'deg' ? (v * Math.PI) / 180 : unit === '%' ? v / 100 : Number(v)))
    .filter(Boolean);
  if (!steps.length) return;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const lim = (x) => (x < 0 ? 0 : x > 255 ? 255 : x);
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];
    for (const { m, o } of steps) {
      const x = lim(m[0] * r + m[1] * g + m[2] * b + o);
      const y = lim(m[3] * r + m[4] * g + m[5] * b + o);
      b = lim(m[6] * r + m[7] * g + m[8] * b + o);
      r = x;
      g = y;
    }
    d[i] = r;
    d[i + 1] = g;
    d[i + 2] = b;
  }
  ctx.putImageData(img, 0, 0);
}

// render … 今の場面を canvas に描く関数  getCamera … 今のカメラの名前
export function setupPhoto({ canvas, render, getCamera, sound, toast }) {
  const card = document.getElementById('photo-card');
  const img = document.getElementById('photo-img');
  const saveBtn = document.getElementById('photo-save');
  const flash = document.getElementById('flash');
  let file = null;
  let url = '';
  let hideTimer = 0;

  // 今の画面を1枚の絵にする
  function shoot() {
    render(); // 描いた直後でないと、絵が消えていることがある
    const w = canvas.width;
    const h = canvas.height;
    const k = w / canvas.clientWidth; // 画面の1pxが、写真の何pxか
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const g = out.getContext('2d', { willReadFrequently: true });
    g.drawImage(canvas, 0, 0);
    applyFilter(g, w, h, getComputedStyle(canvas).filter);

    // 重ね合わせ（ざらつき・走査線・周辺の暗さ）
    const strength = (id) => Number(getComputedStyle(document.getElementById(id)).opacity);
    g.globalAlpha = strength('noise');
    g.globalCompositeOperation = 'overlay';
    g.drawImage(document.getElementById('noise'), 0, 0, w, h);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = strength('scanlines');
    g.fillStyle = 'rgba(0,0,0,0.18)';
    if (g.globalAlpha > 0) for (let y = 0; y < h; y += 3 * k) g.fillRect(0, Math.round(y), w, Math.max(1, Math.round(k)));
    g.globalAlpha = strength('vignette');
    g.save();
    g.translate(w / 2, h / 2);
    g.scale(w / 2, h / 2);
    const v = g.createRadialGradient(0, 0, 0, 0, 0, Math.SQRT2);
    v.addColorStop(0.55, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.65)');
    g.fillStyle = v;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
    g.globalAlpha = 1;

    // 日付とカメラの名前を小さく入れる
    const d = getNow();
    g.font = `${Math.round(13 * k)}px 'Courier New', Menlo, monospace`;
    g.fillStyle = '#fff';
    g.shadowColor = '#000';
    g.shadowBlur = 3 * k;
    g.textBaseline = 'bottom';
    g.globalAlpha = 0.85;
    g.fillText(getCamera(), 14 * k, h - 12 * k);
    g.textAlign = 'right';
    g.fillText(`${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`, w - 14 * k, h - 12 * k);
    const name = `neko_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.jpg`;
    return { out, name };
  }

  async function take() {
    const { out, name } = shoot();
    sound.shutter();
    flash.classList.remove('on');
    void flash.offsetWidth; // 続けて撮っても、毎回光るように
    flash.classList.add('on');
    const blob = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.93));
    if (!blob) return toast('写真を作れませんでした');
    file = new File([blob], name, { type: 'image/jpeg' });
    URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    img.src = url;
    card.hidden = false;
    clearTimeout(hideTimer);
    if (isApple) {
      saveBtn.textContent = '写真に保存';
      return; // 共有の画面は、ボタンを押したときにしか開けない
    }
    download();
    saveBtn.textContent = 'もう一度保存';
    toast('写真を保存しました');
    hideTimer = setTimeout(close, 5000);
  }

  function download() {
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.append(a);
    a.click();
    a.remove();
  }

  async function save() {
    clearTimeout(hideTimer);
    if (isApple && navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        close();
      } catch (e) {
        if (e.name !== 'AbortError') download(); // 自分で閉じたときは何もしない
      }
      return;
    }
    download();
    toast('写真を保存しました');
  }
  function close() {
    clearTimeout(hideTimer);
    card.hidden = true;
  }

  document.getElementById('photo-btn').addEventListener('click', take);
  saveBtn.addEventListener('click', save);
  document.getElementById('photo-close').addEventListener('click', close);
  return { shoot, take, draw: render };
}
