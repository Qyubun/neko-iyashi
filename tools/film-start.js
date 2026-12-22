// 開発中の確認用：コマ撮りの準備（読み込みを待って、時間を止める）
// （画面が隠れているとタイマーが遅くなるので、待つのは MessageChannel で行う）
window.tick = () => new Promise((r) => {
  const c = new MessageChannel();
  c.port1.onmessage = r;
  c.port2.postMessage(0);
});
while (!window.__neko?.herd.cats.every((c) => c.cat.ready)) await window.tick();
window.__neko.step(0.1);
window.__neko.paused = true;
document.body.classList.remove('connecting');
await import('/tools/debug-helpers.js');
window.lowSummary = (lows, step = 4) => {
  const m = {};
  for (const [l, , y] of lows) (m[l] ??= []).push(y);
  return Object.entries(m).map(([k, y]) => `${k} 最低${Math.min(...y)} : ${y.filter((_, i) => i % step === 0).join(' ')}`).join('\n');
};
window.H = __neko.herd.home;
H.cat.setCollar('#d8394c');
// 撫でる場所の判定を色分けして見る（今の画面の猫 one について）
window.zoneMap = async (one) => {
  const { zoneAt } = await import('/src/petZones.js');
  const N = window.__neko;
  document.getElementById('zm')?.remove();
  const c = document.createElement('canvas');
  c.id = 'zm';
  c.width = innerWidth;
  c.height = innerHeight;
  c.style.cssText = 'position:fixed;left:0;top:0;z-index:97;pointer-events:none';
  document.body.append(c);
  const g = c.getContext('2d');
  const COLOR = { head: '#f44', cheek: '#fa0', chin: '#ff0', back: '#4af', rump: '#a4f', tail: '#f4f', paw: '#4f4', belly: '#fff' };
  const count = {};
  for (let y = 0; y < innerHeight; y += 6) for (let x = 0; x < innerWidth; x += 6) {
    const z = zoneAt(one.cat, N.camera, innerWidth, innerHeight, x, y);
    if (!z) continue;
    count[z.zone] = (count[z.zone] ?? 0) + 1;
    g.fillStyle = COLOR[z.zone];
    g.fillRect(x - 1.5, y - 1.5, 3, 3);
  }
  return JSON.stringify(count);
};
// 早送り検査を、ブラウザが固まらないように少しずつ進める。終わると window.simDone が true になる
window.longSim = async (minutes, chunk = 0.25) => {
  window.simDone = false;
  window.report = null;
  let r = '';
  for (let m = 0; m < minutes; m += chunk) {
    r = runSim(chunk);
    await window.tick();
  }
  r = JSON.parse(r);
  r.seq = r.seq.length;
  window.simResult = JSON.stringify(r);
  window.simDone = true;
};
