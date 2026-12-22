// 「遊ぶ」ボタン：画面をなぞって、ねこじゃらしを振るファイル
//
// ・「遊ぶ」を押すと、床に置いてあるねこじゃらしを手に持つ（ボタンは「やめる」に変わる）
// ・画面をなぞると、房がついてくる。ゆっくりなぞると床の近くを、速くなぞると宙を飛び回る
//   指を離すと、宙でゆらゆら揺れる（棒の長さはいつも同じで、伸びない）
// ・動かせるのはカメラの近くだけ。遠くをなぞっても、手前で止まる
// ・猫は（起きていれば）遊びに来て、狙ったり飛びかかったりする（動きは catPlay.js）
// ・房をつかまえると、なつき度が少し上がる（1日に上がる量には上限がある）
// ・部屋を映しているカメラでだけ遊べる

import * as THREE from 'three';

// 棒の先の高さ。房は、ここから糸の長さ（30cm）だけ下にぶら下がる
const LIFT_SLOW = 0.42; // ゆっくりなぞると、房が床の近くをはう
const LIFT_FAST = 0.92; // 速くなぞると、宙を飛び回る
const LIFT_HOVER = 0.84; // 指を離していると、宙でゆらゆらする
const REACH = 1.2; // 画面に映るいちばん手前の床から、これだけ先（m）まで届く
const CATCH_GAIN = 0.4; // 房をつかまえたときに上がるなつき度
const CATCH_DAILY_MAX = 8;
const INVITE_EVERY = 4; // 猫がほかのことをしていたら、この秒数ごとに誘ってみる

export function setupWandPlay({ canvas, camera, rig, toys, herd, bond, toast, setPetting, onBond }) {
  const btn = document.getElementById('play-btn');
  const hintEl = document.getElementById('hint');
  const wand = toys.wand;
  let active = false;
  let dragging = false;
  let inviteTimer = 0;
  let lastGround = null;
  let lastMove = 0;
  let quick = 0; // なぞる速さ（0〜1）
  const caught = {}; // 猫ごとの { day, amount }

  btn.addEventListener('click', () => (active ? stop() : start()));

  function start() {
    if (rig.spot.zone !== 'inside') return toast('部屋のカメラで遊べます');
    active = true;
    rig.resetView(); // 手元が映る向きに戻す
    wand.hold(true);
    setPetting(false); // なぞる操作をねこじゃらしに使うので、撫でるのはお休み
    // まずは画面の真ん中あたりの床で持つ
    lastGround = groundAt(canvas.clientWidth / 2, canvas.clientHeight * 0.62) ?? wand.pos.clone();
    wand.aim(lastGround, LIFT_HOVER, camera, 1);
    btn.textContent = 'やめる';
    btn.classList.add('active');
    hintEl.textContent = '画面をなぞって ねこじゃらしを振る';
    hintEl.classList.add('visible');
    setTimeout(() => hintEl.classList.remove('visible'), 3500);
    const brain = herd.home.brain;
    const result = brain.startWandPlay();
    invite(0.7); // ほかの猫も誘う
    toast(
      {
        come: 'ねこじゃらしに気づいたみたい',
        sleeping: 'ぐっすり寝ていて気づかないみたい',
        busy: 'おやつに夢中みたい',
      }[result],
    );
    inviteTimer = INVITE_EVERY;
  }

  function stop() {
    active = false;
    dragging = false;
    wand.hold(false);
    setPetting(true);
    btn.textContent = '遊ぶ';
    btn.classList.remove('active');
    hintEl.textContent = '猫をなぞってなでる';
    for (const { brain } of herd.cats) brain.stopWandPlay();
  }

  // 画面の点 (x, y) の下にある床の点（手の届く近さと、部屋の中におさめる）
  const raycaster = new THREE.Raycaster();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function groundAt(x, y) {
    const ndc = new THREE.Vector2((x / canvas.clientWidth) * 2 - 1, -(y / canvas.clientHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const { eye, near } = rig.spot;
    const reach = Math.hypot(near.x - eye.x, near.z - eye.z) + REACH;
    const p = raycaster.ray.intersectPlane(floor, new THREE.Vector3());
    // 遠くの床や、床より上（壁や天井）を指したら、その方向の手の届く所にする
    const away = p ? Math.hypot(p.x - eye.x, p.z - eye.z) : Infinity;
    if (away > reach) {
      const d = raycaster.ray.direction;
      const flat = Math.hypot(d.x, d.z);
      if (flat < 1e-4) return null;
      return inRoom(new THREE.Vector3(eye.x + (d.x / flat) * reach, 0, eye.z + (d.z / flat) * reach));
    }
    return inRoom(p);
  }
  function inRoom(p) {
    // 部屋の外（壁の向こう）を指したら、部屋の内側に引き戻す
    p.x = THREE.MathUtils.clamp(p.x, -2.35, 2.35);
    p.z = THREE.MathUtils.clamp(p.z, -1.85, 3.85);
    return p;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (!active) return;
    dragging = true;
    move(e);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (active && dragging) move(e);
  });
  const release = () => {
    dragging = false;
    if (active && lastGround) wand.aim(lastGround, LIFT_HOVER, camera, 1);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  function move(e) {
    const p = groundAt(e.clientX, e.clientY);
    if (!p) return;
    // なぞる速さ（m/秒）をならして、房の高さを決める
    const now = performance.now();
    const v = lastGround ? p.distanceTo(lastGround) / Math.max(0.008, (now - lastMove) / 1000) : 0;
    lastMove = now;
    quick += (Math.min(1, v / 2.2) - quick) * 0.12;
    lastGround = p;
    wand.aim(p, LIFT_SLOW + (LIFT_FAST - LIFT_SLOW) * quick, camera);
  }

  // 房をつかまえた（catPlay.js から）
  herd.onCatch = (one) => {
    const today = new Date().toDateString();
    const c = (caught[one.look.id] ??= { day: today, amount: 0 });
    if (c.day !== today) Object.assign(c, { day: today, amount: 0 });
    if (c.amount >= CATCH_DAILY_MAX) return;
    c.amount += CATCH_GAIN;
    onBond(one, bond.add(one.look.id, CATCH_GAIN));
  };

  // ほかのことをしている猫を、遊びに誘う
  function invite(chance) {
    for (const { brain } of herd.cats) {
      const a = brain.arrival;
      const busy = ['play', 'jump', 'sleep', 'heso', 'social', 'eat'].includes(brain.state) || brain.goingForTreat || a?.playWand || a?.called || brain.petting || brain.visiting;
      if (!busy && Math.random() < chance * (0.5 + brain.mind.nature.playful)) brain.startWandPlay();
    }
  }

  function update(dt) {
    if (!active) return;
    // 庭のカメラに切り替えたら、ねこじゃらしを置く
    if (rig.spot.zone !== 'inside') {
      stop();
      return;
    }
    // 猫がほかのこと（呼ばれた・おやつなど）を終えたら、また誘う
    inviteTimer -= dt;
    if (inviteTimer <= 0) {
      inviteTimer = INVITE_EVERY;
      invite(0.4);
    }
  }

  return {
    update,
    cancel: () => dragging && release(),
    get active() {
      return active;
    },
  };
}
