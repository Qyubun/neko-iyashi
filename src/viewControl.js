// カメラの向きとズームを、指やマウスで動かすファイル
//
// ・1本指でなぞる … 向きを変える（猫の上から始めたら「撫でる」、遊んでいるときは「ねこじゃらし」になる）
// ・2本指 … つまむとズーム、そのまま動かすと向きが変わる（遊んでいるときも使える）
// ・PCでは、マウスのホイールでズーム
// ・右のボタン … ＋／−でズーム、まんなかの倍率を押すと元に戻る
// 実際にカメラを動かすのは cameras.js の CameraRig

// usesFinger(x, y) … その指を、撫でる・ねこじゃらしに使うなら true
// cancelTouch() … 2本目の指が触れたとき、撫でる・ねこじゃらしを中断する
export function setupViewControl({ canvas, rig, usesFinger, cancelTouch }) {
  const fingers = new Map(); // 触れている指（id → 位置）
  let mode = null; // 'turn'＝向きを変える 'pinch'＝2本指 'other'＝撫でる・ねこじゃらし 'wait'＝指が全部離れるのを待つ

  // 画面のまんなかから見た位置
  const fromCenter = (x, y) => [x - canvas.clientWidth / 2, y - canvas.clientHeight / 2];
  // 2本の指のまんなかと、間の長さ
  function pinch() {
    const [a, b] = [...fingers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  // capture: true … ほかの操作（撫でる・ねこじゃらし）より先に受け取り、こちらで使う指は渡さない
  const on = (type, f) => canvas.addEventListener(type, f, { capture: true });

  on('pointerdown', (e) => {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      canvas.setPointerCapture(e.pointerId); // 指が画面の外へ出ても追いかける
    } catch {
      // 取れないときは気にしない
    }
    if (fingers.size === 1) mode = usesFinger(e.clientX, e.clientY) ? 'other' : 'turn';
    else {
      if (mode === 'other') cancelTouch();
      mode = fingers.size === 2 ? 'pinch' : 'wait';
    }
    if (mode !== 'other') e.stopImmediatePropagation();
  });

  on('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f || mode === 'other') return;
    e.stopImmediatePropagation();
    if (mode === 'turn') {
      rig.turn(e.clientX - f.x, e.clientY - f.y);
      f.x = e.clientX;
      f.y = e.clientY;
    } else if (mode === 'pinch') {
      const a = pinch();
      f.x = e.clientX;
      f.y = e.clientY;
      const b = pinch();
      rig.turn(b.x - a.x, b.y - a.y);
      rig.zoomBy(b.d / a.d, ...fromCenter(b.x, b.y));
    }
  });

  const release = (e) => {
    if (!fingers.delete(e.pointerId)) return;
    if (!fingers.size) mode = null;
    else if (mode === 'pinch') mode = 'wait'; // 残った1本で、急に向きが変わらないように
  };
  on('pointerup', release);
  on('pointercancel', release);

  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      rig.zoomBy(Math.exp(-e.deltaY * 0.0015), ...fromCenter(e.clientX, e.clientY));
    },
    { passive: false },
  );

  // ---- 右のボタン ----
  const resetBtn = document.getElementById('zoom-reset');
  document.getElementById('zoom-in').addEventListener('click', () => rig.zoomBy(1.4));
  document.getElementById('zoom-out').addEventListener('click', () => rig.zoomBy(1 / 1.4));
  resetBtn.addEventListener('click', () => rig.resetView());
  rig.onView = () => {
    resetBtn.textContent = `${rig.goal.zoom.toFixed(1)}×`;
    resetBtn.classList.toggle('moved', rig.moved); // 向きやズームを変えているあいだは目立たせる
  };
  rig.onView();
}
