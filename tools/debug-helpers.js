// 開発中の確認用の道具（ゲーム本体には入らない）
// ブラウザで ?debug を付けて開き、開発ツールのコンソールで
//   await import('/tools/debug-helpers.js')
// とすると、下の関数が使えるようになる
//   look(x, y, z, tx, ty, tz) … カメラを好きな位置に置く
//   tryPerch('sofa')          … 猫をその場所の前に立たせて、飛び乗らせる（時間は早送り）
//   runSim(2)                 … 2分ぶん早送りして、おかしな動きがないか調べる
const N = window.__neko;

window.look = (x, y, z, tx, ty, tz, fov = 60) => {
  N.camera.position.set(x, y, z);
  N.camera.lookAt(tx, ty, tz);
  N.camera.fov = fov;
  N.camera.updateProjectionMatrix();
};

// 猫を床に立たせて、歩き出せる状態にする
function standUp() {
  const { brain, cat } = N;
  brain.release();
  Object.assign(brain, { jumpPlan: null, pending: null, afterDown: null, after: null, climb: null, state: 'idle', timer: 999, path: [] });
  cat.jumpState = null;
  cat.setPose('stand');
  for (let i = 0; i < 60 && !cat.canMove; i++) quick(0.2);
}

// 描画なしで、この家の猫だけを sec 秒進める。each(経過秒) を毎回呼ぶ
function quick(sec, each) {
  const { brain, cat, camera } = N;
  const dt = 1 / 30;
  for (let t = 0; t < sec; t += dt) {
    brain.update(dt);
    cat.update(dt, 0, { walkSpeed: brain.speed, turnRate: brain.turnRate, turnErr: brain.turnErr, lookAt: camera.position, watch: brain.watch });
    if (each?.(t) === false) return t;
  }
  return sec;
}
window.quick = quick;
window.standUp = standUp;

window.tryPerch = (id) => {
  const { brain, cat, world } = N;
  const p = world.perches.find((q) => q.id === id);
  const first = p.base ? p : world.perches.find((q) => [].concat(q.next ?? []).includes(id));
  standUp();
  if (first.base) {
    cat.root.position.copy(first.base).add(new N.THREE.Vector3(0.05, 0, 0.05));
    cat.root.position.y = 0;
    brain.path = [first.base.clone()];
  } else {
    cat.root.position.copy(first.top);
    brain.perch = first;
  }
  if (!p.base && first.base) {
    cat.root.position.copy(first.top);
    brain.perch = first;
    brain.path = [];
  }
  brain.gait = 0.3;
  brain.state = 'walk';
  brain.arrival = { perch: p };
  let peak = 0;
  const t = quick(20, () => {
    peak = Math.max(peak, cat.root.position.y);
    return brain.perch !== p;
  });
  return `${id}: ${brain.perch === p ? 'OK' : 'NG'} ${t.toFixed(1)}秒 山${peak.toFixed(2)}m ずれ${cat.root.position.distanceTo(p.top).toFixed(2)} ${cat.actName}`;
};

// 長い時間を早送りして、おかしな動きがないか調べる（結果は window.report）
//   ときどき「呼ぶ」「おやつ」「撫でる」もする
window.runSim = (minutes = 2, { poke = true, dt = 1 / 20 } = {}) => {
  const { herd, world, rig } = N;
  const r = (window.report ??= { min: 0, errors: 0, nan: 0, stuck: 0, inside: 0, out: 0, teleport: 0, spin: 0, repeat: 0, maxCats: 0, overlap: 0, log: {}, places: {}, social: {}, seq: [] });
  const last = new Map();
  for (let i = 0; i < (minutes * 60) / dt; i++) {
    try {
      const one = herd.cats[Math.floor(Math.random() * herd.cats.length)];
      if (poke && Math.random() < 0.004 * dt) one.brain.call(rig.spot);
      if (poke && Math.random() < 0.0015 * dt) herd.home.brain.treat(rig.spot);
      herd.update(dt, N.camera);
      N.toys.update(dt);
    } catch (e) {
      r.errors++;
      r.err = e.stack.slice(0, 500);
    }
    const up = herd.cats.filter((c) => c.started);
    r.maxCats = Math.max(r.maxCats, up.length);
    for (const c of up) {
      const { cat, brain } = c;
      const p = cat.root.position;
      const l = last.get(c);
      if (!Number.isFinite(p.x + p.y + p.z)) r.nan++;
      if (l) {
        if (Math.hypot(p.x - l.x, p.z - l.z) > 0.25 && !brain.visiting) r.teleport++;
        let d = Math.abs(cat.root.rotation.y - l.r) % 6.2832;
        if (Math.min(d, 6.2832 - d) > 5 * dt) r.spin++;
        if (l.s !== brain.state) {
          if (c === herd.home) r.seq.push(brain.state);
          const act = (s) => !['walk', 'jump'].includes(s);
          if (act(brain.state)) {
            if (l.act === brain.state) r.repeat++;
            l.act = brain.state;
          }
          if (brain.state === 'social') r.social[brain.meet?.kind] = (r.social[brain.meet?.kind] ?? 0) + 1;
        }
        l.still = brain.state === 'walk' && brain.path.length && cat.canMove && p.distanceTo(l.q) < 0.001 && Math.abs(brain.turnRate) < 0.05 ? (l.still ?? 0) + dt : 0;
        if (l.still > 4) { r.stuck++; l.still = 0; r.stuckAt = [p.x, p.z, brain.label]; }
        Object.assign(l, { x: p.x, z: p.z, r: cat.root.rotation.y, s: brain.state, q: p.clone() });
      } else last.set(c, { x: p.x, z: p.z, r: cat.root.rotation.y, s: brain.state, q: p.clone() });
      if (c === herd.home) {
        r.log[brain.state] = (r.log[brain.state] ?? 0) + dt / 60;
        const at = brain.perch?.id ?? `床(${brain.zone})`;
        r.places[at] = (r.places[at] ?? 0) + dt / 60;
      }
      if (!brain.perch && !cat.jumping && !brain.visiting && p.y < 0.05) {
        const w = world[brain.zone];
        if (w.obstacles.some((o) => p.x > o.minX + 0.03 && p.x < o.maxX - 0.03 && p.z > o.minZ + 0.03 && p.z < o.maxZ - 0.03)) { r.inside++; r.insideAt = [p.x, p.z, brain.label]; }
        const b = w.bounds;
        if (p.z < -2.7 || p.z > -1.4) if (p.x < b.minX - 0.15 || p.x > b.maxX + 0.15 || p.z < b.minZ - 0.15 || p.z > b.maxZ + 0.15) { r.out++; r.outAt = [p.x, p.z, brain.label]; }
      }
    }
    for (let a = 0; a < up.length; a++) for (let b = a + 1; b < up.length; b++) {
      if (up[a].cat.root.position.distanceTo(up[b].cat.root.position) < 0.12) { r.overlap++; const k = `${up[a].brain.state}+${up[b].brain.state}`; (r.overlapOf ??= {})[k] = (r.overlapOf[k] ?? 0) + 1; }
    }
  }
  r.min += minutes;
  return JSON.stringify(r);
};

// ===== 動きのコマ撮り =====
// film([{ one, pose, times, view, label, start }], 列の数, 幅)
//   猫を床に置いて pose（姿勢の名前か関数）を始め、times（秒）ごとの形を並べて表示する
window.catOf = async (id) => {
  let one = N.herd.cats.find((c) => c.look.id === id);
  if (!one) one = N.herd.invite(id);
  while (!one.cat.ready) await window.tick();
  one.started = true;
  one.cat.root.visible = true;
  return one;
};
const VIEWS = { a: [0.75, 0.55, 0.85], l: [1.1, 0.2, 0], r: [-1.1, 0.2, 0], f: [0, 0.35, 1.1], t: [0.01, 1.2, 0], b: [0.75, 0.5, -0.85] };
window.poseAs = (one, dt, opt = {}) => one.cat.update(dt, 0, { lookAt: null, ...opt });
window.lowestOf = (cat) => {
  const p = new N.THREE.Vector3();
  let low = 9;
  cat.root.updateMatrixWorld(true);
  cat.model.traverse((o) => {
    if (!o.isSkinnedMesh || o.userData.collar) return;
    o.skeleton.update();
    for (let i = 0; i < o.geometry.attributes.position.count; i += 5) low = Math.min(low, o.localToWorld(o.getVertexPosition(i, p)).y);
  });
  return +(low - cat.root.position.y).toFixed(3);
};
window.film = (rows, cols, w = 200, h = 160) => {
  N.paused = true;
  document.getElementById('film')?.remove();
  const src = document.getElementById('scene');
  const out = document.createElement('canvas');
  out.id = 'film';
  const total = rows.reduce((s, r) => s + r.times.length, 0);
  out.width = cols * w;
  out.height = Math.ceil(total / cols) * h;
  out.style.cssText = `position:fixed;left:0;top:0;z-index:99;width:${Math.min(innerWidth, cols * w)}px`;
  out.onclick = () => out.remove();
  document.body.append(out);
  const g = out.getContext('2d');
  let n = 0;
  const lows = [];
  const spot = new N.THREE.Vector3(0.5, 0, 1.2);
  for (const r of rows) {
    const { cat } = r.one;
    for (const c of N.herd.cats) c.cat.root.visible = c === r.one;
    cat.root.position.copy(spot);
    cat.root.rotation.y = 0;
    if (r.start !== 'keep') {
      cat.setPose(r.start ?? 'stand');
      for (let i = 0; i < 200; i++) poseAs(r.one, 1 / 30);
    }
    if (typeof r.pose === 'function') r.pose(cat);
    else cat.setPose(r.pose);
    let t = 0;
    for (const until of r.times) {
      for (; t < until; t += 1 / 30) {
        poseAs(r.one, 1 / 30, r.opt);
        if (r.low) lows.push([r.label ?? r.pose, +t.toFixed(1), lowestOf(cat)]);
      }
      const v = VIEWS[r.view ?? 'a'];
      const k = r.zoom ?? cat.size * 0.8 + 0.2;
      N.camera.aspect = src.width / src.height;
      look(spot.x + v[0] * k, v[1] * k, spot.z + v[2] * k, spot.x, r.ty ?? 0.13 * k, spot.z, 42);
      // 画面の描画は main.js の描き方をそのまま使う
      N.photo.draw();
      const s = Math.max(w / src.width, h / src.height);
      const x = (n % cols) * w;
      const y = Math.floor(n / cols) * h;
      g.save();
      g.beginPath();
      g.rect(x, y, w, h);
      g.clip();
      g.drawImage(src, x + (w - src.width * s) / 2, y + (h - src.height * s) / 2, src.width * s, src.height * s);
      g.restore();
      g.fillStyle = '#0f0';
      g.font = '12px sans-serif';
      g.fillText(`${r.label ?? r.pose} ${until}`, x + 4, y + 13);
      n++;
    }
  }
  for (const c of N.herd.cats) c.cat.root.visible = true;
  return lows;
};
