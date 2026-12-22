// 「遊ぶ」ボタン：画面をなぞって、ねこじゃらしを振るファイル
//
// ・「遊ぶ」を押すと、床に置いてあるねこじゃらしを手に持つ（ボタンは「やめる」に変わる）
// ・画面をなぞると、指の下の床のあたりで房が揺れる。なぞっている間は房が床をこすり、
//   指を離すと少し持ち上がって、房が宙でゆらゆらする
// ・猫は（起きていれば）遊びに来て、狙ったり飛びかかったりする（動きは catPlay.js）
// ・房をつかまえると、なつき度が少し上がる（1日に上がる量には上限がある）
// ・部屋を映しているカメラでだけ遊べる

import * as THREE from 'three';

const DRAG_LIFT = 0.16; // なぞっている間の棒の先の高さ（房が床をこする）
const HOVER_LIFT = 0.48; // 指を離しているときの高さ（房が床の少し上で揺れる）
const CATCH_GAIN = 0.4; // 房をつかまえたときに上がるなつき度
const CATCH_DAILY_MAX = 8;
const INVITE_EVERY = 4; // 猫がほかのことをしていたら、この秒数ごとに誘ってみる

export function setupWandPlay({ canvas, camera, rig, toys, brain, bond, toast, setPetting, onBond }) {
  const btn = document.getElementById('play-btn');
  const hintEl = document.getElementById('hint');
  const wand = toys.wand;
  let active = false;
  let dragging = false;
  let inviteTimer = 0;
  let lastGround = null;
  const caught = { day: '', amount: 0 };

  btn.addEventListener('click', () => (active ? stop() : start()));

  function start() {
    if (rig.spot.zone !== 'inside') return toast('部屋のカメラで遊べます');
    active = true;
    wand.hold(true);
    setPetting(false); // なぞる操作をねこじゃらしに使うので、撫でるのはお休み
    // まずは画面の真ん中あたりの床で持つ
    lastGround = groundAt(canvas.clientWidth / 2, canvas.clientHeight * 0.62) ?? wand.pos.clone();
    wand.aim(lastGround, HOVER_LIFT, camera);
    btn.textContent = 'やめる';
    btn.classList.add('active');
    hintEl.textContent = '画面をなぞって ねこじゃらしを振る';
    hintEl.classList.add('visible');
    setTimeout(() => hintEl.classList.remove('visible'), 3500);
    const result = brain.startWandPlay();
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
    brain.stopWandPlay();
  }

  // 画面の点 (x, y) の下にある床の点（部屋の中におさめる）。床が映っていなければ null
  const raycaster = new THREE.Raycaster();
  const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  function groundAt(x, y) {
    const ndc = new THREE.Vector2((x / canvas.clientWidth) * 2 - 1, -(y / canvas.clientHeight) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const p = raycaster.ray.intersectPlane(floor, new THREE.Vector3());
    if (!p) return null;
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
    if (active && lastGround) wand.aim(lastGround, HOVER_LIFT, camera);
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  function move(e) {
    const p = groundAt(e.clientX, e.clientY);
    if (!p) return;
    lastGround = p;
    wand.aim(p, DRAG_LIFT, camera);
  }

  // 房をつかまえた（catPlay.js から）
  brain.play.onCatch = () => {
    const today = new Date().toDateString();
    if (caught.day !== today) Object.assign(caught, { day: today, amount: 0 });
    if (caught.amount >= CATCH_DAILY_MAX) return;
    caught.amount += CATCH_GAIN;
    onBond(bond.add(CATCH_GAIN));
  };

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
      const busy = brain.state === 'play' || brain.state === 'jump' || brain.goingForTreat || brain.arrival?.play || brain.arrival?.called || brain.petting;
      if (!busy && brain.state !== 'sleep' && Math.random() < 0.5) brain.startWandPlay();
    }
  }

  return {
    update,
    get active() {
      return active;
    },
  };
}
