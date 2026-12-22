// 開発中の確認用（viewer.html で使う）：猫のポーズをコマ撮りにして並べる
//   await import('/tools/pose-sheet.js')
//   at('Idle_8', 1.2)                     … クリップの1.2秒めの形にする
//   sheet([[見出し, [カメラx,y,z,見る点x,y,z], 準備の関数], ...], 列の数, 幅, 高さ)
const v = window.__v;
v.renderer.setAnimationLoop(null);

window.at = (name, t) => {
  v.mixer.stopAllAction();
  const a = v.mixer.clipAction(v.gltf.animations.find((c) => c.name === name));
  a.play();
  a.time = t;
  v.mixer.update(0);
  v.gltf.scene.updateMatrixWorld(true);
};
window.dur = (name) => v.gltf.animations.find((c) => c.name === name).duration;

window.sheet = (list, cols, w, h) => {
  document.getElementById('ov')?.remove();
  const o = document.createElement('canvas');
  o.id = 'ov';
  o.width = cols * w;
  o.height = Math.ceil(list.length / cols) * h;
  o.style.cssText = `position:fixed;left:0;top:0;z-index:99;background:#222;width:${innerWidth}px`;
  document.body.appendChild(o);
  const g = o.getContext('2d');
  v.renderer.setPixelRatio(1);
  v.renderer.setSize(w, h);
  v.cam.aspect = w / h;
  v.cam.updateProjectionMatrix();
  list.forEach(([label, cam, f], i) => {
    f?.();
    v.cam.position.set(cam[0], cam[1], cam[2]);
    v.cam.lookAt(cam[3] ?? 0, cam[4] ?? 0.12, cam[5] ?? 0);
    v.renderer.render(v.scene, v.cam);
    const x = (i % cols) * w;
    const y = Math.floor(i / cols) * h;
    g.drawImage(v.renderer.domElement, x, y);
    g.fillStyle = '#0f0';
    g.font = '13px sans-serif';
    g.fillText(label, x + 4, y + 14);
  });
};

// 新しい動き（src/catMoves.js）を重ねる。毎回読み直すので、直してすぐ確かめられる
v.map = {};
v.gltf.scene.traverse((o) => o.isBone && (v.map[o.name] = o));
window.moves = async () => (window.M = await import(`/src/catMoves.js?${Date.now()}`));
window.pose = (clip, t, p, w = 1) => {
  if (!v.gltf.scene.userData.rest) at('Idle_8', 0), M.learnRest(v.gltf.scene, v.map);
  at(clip, t);
  M.applyPose(v.gltf.scene, v.map, p, w);
  v.gltf.scene.updateMatrixWorld(true);
};
// 皮膚のいちばん低い点の高さ（床にめり込んでいないか、浮いていないか）
window.lowest = () => {
  const p = new v.THREE.Vector3();
  let low = 9;
  v.gltf.scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    for (let i = 0; i < o.geometry.attributes.position.count; i += 3) low = Math.min(low, o.localToWorld(o.getVertexPosition(i, p)).y);
  });
  return low;
};
window.V = { a: [0.42, 0.4, 0.5, 0, 0.1, 0], l: [0.75, 0.2, 0, 0, 0.14, 0], f: [0, 0.3, 0.75, 0, 0.14, 0], t: [0, 0.8, 0.01, 0, 0, 0], r: [-0.6, 0.35, 0.35, 0, 0.1, 0], b: [0.45, 0.35, -0.55, 0, 0.12, 0], face: [0.16, 0.4, 0.62, 0, 0.32, 0.2] };
window.feet = () => Object.fromEntries(['claw_fL', 'claw_fR', 'claw_bL', 'claw_bR'].map((n) => [n.slice(5), v.map[n].getWorldPosition(new v.THREE.Vector3()).toArray().map((x) => +x.toFixed(3))]));

// 部位ごとの、いちばん低い点の高さ（どの骨に付いた皮膚か、で分ける）
window.lowBy = () => {
  const p = new v.THREE.Vector3();
  const low = {};
  v.gltf.scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    o.skeleton.update();
    const { skinIndex: si, skinWeight: sw, position } = o.geometry.attributes;
    for (let i = 0; i < position.count; i += 3) {
      let k = 0;
      for (let n = 1; n < 4; n++) if (sw.getComponent(i, n) > sw.getComponent(i, k)) k = n;
      const bone = o.skeleton.bones[si.getComponent(i, k)].name;
      const y = o.localToWorld(o.getVertexPosition(i, p)).y;
      if (!(low[bone] < y)) low[bone] = +y.toFixed(3);
    }
  });
  return Object.entries(low).sort((a, b) => a[1] - b[1]).slice(0, 12).map((e) => e.join(' ')).join(', ');
};
