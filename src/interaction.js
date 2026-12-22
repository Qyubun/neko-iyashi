// 触れ合い（呼ぶ・おやつ・撫でる）と、なつき度の表示を担当するファイル
//
// ・「呼ぶ」…… 今見ているカメラの前へ呼ぶ（来るかどうかは猫の気分となつき度しだい）
// ・「おやつ」… カメラの前にお皿を置くと食べに来る。一度あげたら数時間あけないとあげられない
// ・撫でる …… 猫がカメラの近くにいるとき、画面の猫を指やマウスでなぞる
// 猫が何をするかは catBrain.js が決める。ここは画面の操作と表示だけを受け持つ

import * as THREE from 'three';

const TREAT_WAIT = 2 * 60 * 60 * 1000; // おやつをあげたあと、次にあげられるまでの時間（2時間）
// 猫の体（半径15cmとする）が、画面の短い辺のこの割合より大きく映っていると撫でられる
// （呼んでカメラの前に来たくらいの近さ。カメラごとに画角や高さが違うので、映る大きさで決める）
const NEAR_SIZE = 0.028;
const STROKE_PX = 140; // 猫の上をこれだけ(px)なぞると「1回撫でた」
const STROKE_HOLD = 0.5; // なぞる手を止めてから、撫でるのをやめたと判断するまでの秒数

export function setupInteraction({ herd, bond, camera, rig, scene, canvas, isCatOnScreen, sound, debug = false }) {
  const { cat, brain } = herd.home; // この家の猫（おやつを食べるのはこの猫）
  let petted = null; // 今撫でている猫
  const callBtn = document.getElementById('call-btn');
  const treatBtn = document.getElementById('treat-btn');
  const toastEl = document.getElementById('toast');
  const hintEl = document.getElementById('hint');
  const bondFill = document.getElementById('bond-fill');
  const treatWait = debug ? 15 * 1000 : TREAT_WAIT; // 確認用（?debug）のときは15秒

  // ---- 画面下のひとこと ----
  let toastTimer = 0;
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('visible'), 2600);
  }

  // ---- なつき度のハート ----
  function showBond() {
    bondFill.style.width = `${(bond.hearts / 5) * 100}%`;
  }
  function gain(leveledUp) {
    showBond();
    if (leveledUp) toast('なつき度が上がった ♥');
  }
  showBond();

  // ---- 呼ぶ ----
  callBtn.addEventListener('click', () => {
    let result = brain.call(rig.spot);
    if (result === 'come') {
      sound.meow(herd.home, 'mew', 0.4); // 「にゃ」と返事をしてから来る
      rig.resetView(); // 来る場所が映る向きに戻す
    }
    // 遊びに来ている人なつこい猫も、つられて来ることがある（少しずれた場所に座る）
    let side = 1;
    for (const one of herd.cats) {
      if (one === herd.home || !one.started || Math.random() > 0.2 + 0.6 * one.look.social) continue;
      const spot = rig.spot;
      const shift = new THREE.Vector3(Math.cos(spot.face), 0, -Math.sin(spot.face)).multiplyScalar(0.5 * side);
      spot.pos = spot.pos.clone().add(shift);
      spot.near = spot.near.clone().add(shift);
      spot.touch = false;
      side = side > 0 ? -side : -side + 1;
      if (rig.isOpen(spot.pos) && one.brain.call(spot) === 'come') result = 'come';
    }
    toast(
      {
        come: 'こっちに来るみたい',
        ignore: 'ちらっと見ただけ…',
        sleeping: 'ぐっすり寝ていて気づかないみたい',
        busy: 'おやつに夢中みたい',
      }[result],
    );
  });

  // ---- おやつ ----
  const bowl = createTreatBowl();
  bowl.visible = false;
  scene.add(bowl);
  let bowlTimer = 0; // お皿を片づけるまでの時間（食べ終わってから・来なかったとき）
  let eatTime = 0; // 食べ始めてからの時間

  treatBtn.addEventListener('click', () => {
    const left = bond.lastTreat + treatWait - Date.now();
    if (left > 0) return toast(`おやつは あと${formatWait(left)}あげられません`);
    if (bowl.visible) return toast('おやつに夢中みたい');
    // 真正面を向いて食べると顔が隠れるので、カメラから斜め横（約55°）を向いて食べさせる
    const spot = { ...rig.spot };
    spot.face += 0.95;
    if (brain.treat(spot) === 'busy') return toast('おやつに夢中みたい');
    // 猫は spot で face の方を向いて止まるので、口の先（体の正面 0.26m）にお皿を置く
    bowl.position.set(spot.pos.x + Math.sin(spot.face) * 0.26, 0, spot.pos.z + Math.cos(spot.face) * 0.26);
    bowl.userData.treats.forEach((t) => (t.visible = true));
    bowl.visible = true;
    bowlTimer = 120; // 2分たっても食べに来なければ片づける
    eatTime = 0;
    gain(bond.treated());
    sound.meow(herd.home, 'meow', 0.6); // おやつに気づいて鳴く
    refreshTreatBtn();
    toast('おやつを置いた');
    rig.resetView(); // お皿が映る向きに戻す
  });

  function refreshTreatBtn() {
    const left = bond.lastTreat + treatWait - Date.now();
    treatBtn.textContent = left > 0 ? `おやつ（あと${formatWait(left)}）` : 'おやつ';
    treatBtn.classList.toggle('waiting', left > 0);
  }
  refreshTreatBtn();
  setInterval(refreshTreatBtn, 1000);

  // ---- 猫からの知らせ ----
  herd.onEvent = (one, name) => {
    const own = one === herd.home;
    if (name === 'arrived') {
      if (own) gain(bond.add(1));
      if (Math.random() < 0.6) sound.meow(one, 'mew', 0.3); // 着いたら「にゃ」とあいさつ
      floatHeartOver(one.cat);
    } else if (name === 'ate') {
      bowlTimer = 3; // 空のお皿は少ししてから片づける
      floatHeartOver(one.cat);
      toast('おいしかったみたい');
    } else if (name === 'enough') {
      toast('もう満足したみたい');
    } else if (name === 'poke') {
      // カメラをつついた
      rig.bump();
      sound.tap();
      if (own) gain(bond.stroke());
      if (Math.random() < 0.35) floatHeartOver(one.cat);
    }
  };
  herd.onVisit = (look, what) => toast(what === 'come' ? `${look.name}が遊びに来た` : `${look.name}が帰っていった`);

  // ---- 撫でる（猫の上をなぞる） ----
  // 「遊ぶ」でねこじゃらしを持っているあいだは、なぞる操作をそちらに使うので撫でられない
  let petEnabled = true;
  const ptr = { down: false, x: 0, y: 0, dist: 0, lastStroke: -99 };
  let now = 0;
  canvas.addEventListener('pointerdown', (e) => {
    ptr.down = true;
    ptr.x = e.clientX;
    ptr.y = e.clientY;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!ptr.down || !petEnabled) return;
    const moved = Math.hypot(e.clientX - ptr.x, e.clientY - ptr.y);
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    const one = catUnder(e.clientX, e.clientY);
    if (!one) return;
    petted = one;
    ptr.lastStroke = now;
    ptr.dist += moved;
    if (ptr.dist >= STROKE_PX && petted.brain.petting) {
      ptr.dist = 0;
      floatHeart(e.clientX, e.clientY);
      gain(bond.stroke());
    }
  });
  const release = () => (ptr.down = false);
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  // 猫の頭としっぽの付け根を画面上の位置に直す
  const tmp = new THREE.Vector3();
  function toScreen(obj) {
    obj.getWorldPosition(tmp).project(camera);
    return { x: ((tmp.x + 1) / 2) * canvas.clientWidth, y: ((1 - tmp.y) / 2) * canvas.clientHeight };
  }

  // 猫の体（半径15cm）が画面で何pxに映るか
  function bodyPx(cat) {
    const dist = cat.bones.head.getWorldPosition(tmp).distanceTo(camera.position);
    const pxPerMeter = canvas.clientHeight / 2 / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / dist;
    return 0.15 * pxPerMeter;
  }

  // 猫がカメラの近くにいて、画面に映っているか
  function catIsNear(cat) {
    if (!cat.ready) return false;
    return bodyPx(cat) >= NEAR_SIZE * Math.min(canvas.clientWidth, canvas.clientHeight) && isCatOnScreen(cat);
  }

  // その点に映っている、撫でられるほど近い猫（重なっていたら手前の猫）
  function catUnder(x, y) {
    return herd.cats
      .filter((c) => c.started && catIsNear(c.cat) && hitCat(c.cat, x, y))
      .sort((a, b) => a.cat.root.position.distanceTo(camera.position) - b.cat.root.position.distanceTo(camera.position))[0];
  }

  // 画面上のその点が猫の体の上か（頭からしっぽの付け根までの線の近く）
  function hitCat(cat, x, y) {
    const a = toScreen(cat.bones.head);
    const b = toScreen(cat.bones.tail_01);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const t = THREE.MathUtils.clamp(((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (len * len || 1), 0, 1);
    const d = Math.hypot(x - (a.x + (b.x - a.x) * t), y - (a.y + (b.y - a.y) * t));
    // こちらを向いていると頭としっぽが重なって線が短くなるので、体の大きさでも判定する
    return d < Math.max(len * 0.35, bodyPx(cat) * 1.3, 24);
  }

  // ---- ハートがふわっと浮かぶ ----
  function floatHeart(x, y) {
    const el = document.createElement('div');
    el.className = 'heart';
    el.textContent = '♥';
    el.style.left = `${x + (Math.random() - 0.5) * 30}px`;
    el.style.top = `${y - 10}px`;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 1300);
  }
  function floatHeartOver(cat) {
    if (!cat.ready || !isCatOnScreen(cat)) return;
    const p = toScreen(cat.bones.head);
    floatHeart(p.x, p.y - 20);
  }

  // ---- 毎フレーム ----
  function update(dt) {
    now += dt;

    // なぞっている間は「撫でられている」、手を止めたら終わり
    const stroking = ptr.down && now - ptr.lastStroke < STROKE_HOLD;
    if (petted) {
      if (stroking && !petted.brain.petting) petted.brain.setPetting(true);
      if (!stroking) {
        petted.brain.setPetting(false);
        petted = null;
      }
    }

    // 撫でられそうなときだけ、やり方を小さく表示する
    if (petEnabled) hintEl.classList.toggle('visible', !petted && herd.cats.some((c) => c.started && c.brain.canPet && catIsNear(c.cat)));

    // おやつ：食べている間、粒が1つずつ減っていく
    if (bowl.visible) {
      if (brain.state === 'eat') {
        eatTime += dt;
        const treats = bowl.userData.treats;
        const left = Math.ceil(treats.length * (1 - eatTime / 9));
        treats.forEach((t, i) => (t.visible = i < left));
      }
      bowlTimer -= dt;
      const forgotten = brain.state !== 'eat' && !brain.goingForTreat; // 食べに来なかった／食べ終えた
      if (bowlTimer <= 0 && (forgotten || bowlTimer < -120)) {
        bowl.visible = false;
        brain.goingForTreat = false;
      }
    }
  }

  return {
    update,
    toast,
    gain,
    // その点に、今撫でられる猫がいるか（いなければ、なぞる操作はカメラの向きに使う）
    canPetAt(x, y) {
      const one = petEnabled && catUnder(x, y);
      return !!one && (one.brain.canPet || one.brain.petting);
    },
    cancel: release,
    setPetting(on) {
      petEnabled = on;
      if (!on) ptr.down = false;
    },
  };
}

// 「1時間20分」「15分」のような表示
function formatWait(ms) {
  const min = Math.ceil(ms / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}時間${m ? `${m}分` : ''}` : `${m}分`;
}

// おやつのお皿（白い小皿に、茶色い粒をいくつか）
function createTreatBowl() {
  const g = new THREE.Group();
  // 断面の形を回して作る（外側 → ふち → 内側）
  const profile = [
    [0, 0.002], [0.05, 0.002], [0.065, 0.012], [0.072, 0.03], [0.066, 0.03], [0.058, 0.014], [0, 0.012],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const dish = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 28),
    new THREE.MeshStandardMaterial({ color: '#f1ede4', roughness: 0.35 }),
  );
  dish.castShadow = true;
  dish.receiveShadow = true;
  g.add(dish);

  const treatMat = new THREE.MeshStandardMaterial({ color: '#7a4a24', roughness: 0.8 });
  const treatGeo = new THREE.SphereGeometry(0.011, 8, 6);
  g.userData.treats = [];
  for (let i = 0; i < 7; i++) {
    const t = new THREE.Mesh(treatGeo, treatMat);
    const a = i * 2.4;
    const r = i === 0 ? 0 : 0.022 + (i % 2) * 0.01;
    t.position.set(Math.cos(a) * r, 0.02 + (i % 3) * 0.004, Math.sin(a) * r);
    t.scale.set(1, 0.7, 1);
    t.castShadow = true;
    g.add(t);
    g.userData.treats.push(t);
  }
  return g;
}
