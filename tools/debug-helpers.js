// 開発中の確認用の道具（ゲーム本体には入らない）
// ブラウザで ?debug を付けて開き、開発ツールのコンソールで
//   await import('/tools/debug-helpers.js')
// とすると、下の関数が使えるようになる
//   look(x, y, z, tx, ty, tz) … カメラを好きな位置に置く
//   tryPerch('sofa')          … 猫をその場所の前に立たせて、飛び乗らせる（時間は早送り）
//   tryUp('sofaBack')         … 今乗っている所から、さらに上の段へ
//   trySpot(0)                … 部屋の中のお気に入りの場所（爪とぎ・水入れ）へ行かせる
const N = window.__neko;

window.look = (x, y, z, tx, ty, tz, fov = 60) => {
  N.camera.position.set(x, y, z);
  N.camera.lookAt(tx, ty, tz);
  N.camera.fov = fov;
  N.camera.updateProjectionMatrix();
};

// 猫を立たせて、歩き出せる状態にする
function standUp() {
  const { brain, cat } = N;
  brain.perch = null;
  brain.jumpPlan = null;
  brain.pending = null;
  brain.afterDown = null;
  cat.jumpState = null;
  brain.state = 'idle';
  brain.timer = 999;
  cat.setPose('stand');
  for (let i = 0; i < 40 && !cat.canMove; i++) N.step(0.5);
}

function waitPerch(p) {
  let t = 0;
  while (t < 25 && N.brain.perch !== p) {
    N.step(0.5);
    t += 0.5;
  }
  N.step(1);
  return `${p.id}: ${N.brain.label} ずれ=${N.cat.root.position.distanceTo(p.top).toFixed(2)}m ${t}秒`;
}

window.tryPerch = (id) => {
  const { brain, cat, world } = N;
  const p = world.perches.find((q) => q.id === id);
  standUp();
  cat.root.position.set(p.base.x - Math.sin(p.face) * 0.3, 0, p.base.z - Math.cos(p.face) * 0.3);
  cat.root.rotation.y = p.face;
  brain.state = 'walk';
  brain.arrival = { face: p.face, perch: p };
  brain.path = [p.base.clone()];
  return waitPerch(p);
};

window.tryUp = (id) => {
  const { brain, cat, world } = N;
  const p = world.perches.find((q) => q.id === id);
  brain.state = 'walk';
  brain.path = [];
  brain.arrival = { face: p.face, perch: p };
  cat.setPose('stand');
  return waitPerch(p);
};

window.trySpot = (i) => {
  const { brain, cat, world } = N;
  const s = world.inside.spots[i];
  standUp();
  cat.root.position.set(s.pos.x - Math.sin(s.face) * 0.4, 0, s.pos.z - Math.cos(s.face) * 0.4);
  cat.root.rotation.y = s.face;
  brain.state = 'walk';
  brain.arrival = { face: s.face, action: s.action };
  brain.path = [s.pos.clone()];
  N.step(6);
  return `${brain.label} ${cat.actName}`;
};

// 長い時間を早送りして、おかしな動きがないか調べる
//   minutes … 何分ぶん  hour … 何時の想定か（時刻は ?hour= で開いたときの値が使われる）
//   ときどき「呼ぶ」「おやつ」「撫でる」もする
window.runSim = (minutes = 30) => {
  const { brain, cat, world, rig } = N;
  const report = { errors: 0, nan: 0, stuckWalk: 0, inObstacle: 0, outOfBounds: 0, maxStill: 0, perches: {}, states: {} };
  let still = 0;
  let last = cat.root.position.clone();
  const steps = minutes * 60 * 2; // 0.5秒ずつ
  for (let i = 0; i < steps; i++) {
    try {
      if (Math.random() < 0.002) brain.call(rig.spot);
      if (Math.random() < 0.0008) brain.treat(rig.spot);
      if (Math.random() < 0.004 && brain.canPet) brain.setPetting(true);
      if (Math.random() < 0.01) brain.setPetting(false);
      N.step(0.5);
    } catch (e) {
      report.errors++;
      if (report.errors < 3) console.error(e);
    }
    const p = cat.root.position;
    if (!Number.isFinite(p.x + p.y + p.z)) report.nan++;
    report.states[brain.state] = (report.states[brain.state] ?? 0) + 1;
    if (brain.perch) report.perches[brain.perch.id] = (report.perches[brain.perch.id] ?? 0) + 1;
    // 歩いているのに進まない時間
    if (brain.state === 'walk' && brain.path.length && cat.canMove) {
      still = p.distanceTo(last) < 0.01 ? still + 0.5 : 0;
      report.maxStill = Math.max(report.maxStill, still);
      if (still === 10) report.stuckWalk++;
    } else still = 0;
    last.copy(p);
    // 床の上にいるのに障害物の中（家具にめり込んでいる）
    if (!brain.perch && !cat.jumping && p.y < 0.01) {
      const zone = brain.zone;
      const deep = world[zone].obstacles.some((o) => p.x > o.minX + 0.08 && p.x < o.maxX - 0.08 && p.z > o.minZ + 0.08 && p.z < o.maxZ - 0.08);
      if (deep) report.inObstacle++;
      const b = world[zone].bounds;
      if (p.x < b.minX - 0.15 || p.x > b.maxX + 0.15 || p.z < b.minZ - 0.15 || p.z > b.maxZ + 0.15) report.outOfBounds++;
    }
  }
  brain.setPetting(false);
  return JSON.stringify(report);
};
