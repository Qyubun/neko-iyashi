// 触れ合い（呼ぶ・おやつ・撫でる）と、なつき度の表示を担当するファイル
//
// ・「呼ぶ」…… 今見ているカメラの前へ呼ぶ（来るかどうかは猫の気分となつき度しだい）
// ・「おやつ」… カメラの前にお皿を置くと食べに来る。一度あげたら数時間あけないとあげられない
// ・撫でる …… 猫がカメラの近くにいるとき、画面の猫を指やマウスでなぞる
// 猫が何をするかは catBrain.js が決める。ここは画面の操作と表示だけを受け持つ

import * as THREE from 'three';
import { zoneAt } from './petZones.js';

const TREAT_WAIT = 2 * 60 * 60 * 1000; // おやつをあげたあと、次にあげられるまでの時間（2時間）
export const PET_REACH = 2.7; // 撫でられる距離（m）。カメラからこれより遠い猫には手が届かない（ズームしても変わらない）
const ZONE_HOLD = 0.25; // 指が別の場所へ移ってから、反応を変えるまでの秒数（境目でばたつかないように）
const TAP_PX = 10; // これより動かさずに離したら「タップ」
const STROKE_PX = 140; // 猫の上をこれだけ(px)なぞると「1回撫でた」
const STROKE_HOLD = 0.5; // なぞる手を止めてから、撫でるのをやめたと判断するまでの秒数

export function setupInteraction({ herd, bond, camera, rig, scene, canvas, isCatOnScreen, sound, debug = false }) {
  // 今の相手：最後に触れた猫（いなくなったら、この家の猫）。「呼ぶ」「おやつ」はこの猫が相手
  let focused = herd.home;
  const focus = () => (herd.cats.includes(focused) && !focused.leaving && focused.started ? focused : herd.home);
  let eater = herd.home; // おやつを食べている猫
  let petted = null; // 今撫でている猫
  const callBtn = document.getElementById('call-btn');
  const treatBtn = document.getElementById('treat-btn');
  const toastEl = document.getElementById('toast');
  const hintEl = document.getElementById('hint');
  const bondFill = document.getElementById('bond-fill');
  const bondName = document.getElementById('bond-name');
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
  let shown = '';
  function showBond() {
    const { id, name } = focus().look;
    const width = `${(bond.hearts(id) / 5) * 100}%`;
    if (shown === id + width) return;
    shown = id + width;
    bondName.textContent = name;
    bondFill.style.width = width;
  }
  function gain(one, leveledUp) {
    showBond();
    if (leveledUp) toast(`${one.look.name}が もっとなついた ♥`);
  }
  function setFocus(one) {
    focused = one;
    showBond();
  }
  showBond();

  // ---- 呼ぶ ----
  callBtn.addEventListener('click', () => {
    const main = focus();
    let result = main.brain.call(rig.spot);
    if (result === 'come') {
      sound.meow(main, 'mew', 0.4); // 「にゃ」と返事をしてから来る
      rig.resetView(); // 来る場所が映る向きに戻す
    }
    // 遊びに来ている人なつこい猫も、つられて来ることがある（少しずれた場所に座る）
    let side = 1;
    for (const one of herd.cats) {
      if (one === main || !one.started || Math.random() > 0.2 + 0.6 * one.look.social) continue;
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
    const one = focus();
    if (one.brain.visiting || one.brain.treat(spot) === 'busy') return toast('おやつに夢中みたい');
    // 猫は spot で face の方を向いて止まるので、口の先（体の正面 0.26m）にお皿を置く
    bowl.position.set(spot.pos.x + Math.sin(spot.face) * 0.26, 0, spot.pos.z + Math.cos(spot.face) * 0.26);
    bowl.userData.treats.forEach((t) => (t.visible = true));
    bowl.visible = true;
    bowlTimer = 120; // 2分たっても食べに来なければ片づける
    eatTime = 0;
    eater = one;
    gain(one, bond.treated(one.look.id));
    sound.meow(one, 'meow', 0.6); // おやつに気づいて鳴く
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
  let lickTimer = 0;
  herd.onEvent = (one, name) => {
    const { id } = one.look;
    if (name === 'arrived') {
      gain(one, bond.add(id, 1));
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
      gain(one, bond.stroke(id));
      if (Math.random() < 0.35) floatHeartOver(one.cat);
    } else if (name === 'lick') {
      // カメラをなめた：レンズがしばらくくもる
      gain(one, bond.stroke(id));
      sound.lick(one);
      document.body.classList.add('licked');
      clearTimeout(lickTimer);
      lickTimer = setTimeout(() => document.body.classList.remove('licked'), 3500);
      floatHeartOver(one.cat);
    } else if (name === 'belly') {
      toast(`${one.look.name}が おなかを見せてくれた`);
      floatHeartOver(one.cat);
    } else if (name.startsWith('no-')) {
      toast({ tail: 'しっぽは苦手みたい', paw: '前足は苦手みたい', belly: 'おなかは まだだめみたい' }[name.slice(3)]);
    }
  };
  herd.onVisit = (look, what) => toast(what === 'come' ? `${look.name}が遊びに来た` : `${look.name}が帰っていった`);

  // ---- 撫でる（猫の上をなぞる） ----
  // 「遊ぶ」でねこじゃらしを持っているあいだは、なぞる操作をそちらに使うので撫でられない
  let petEnabled = true;
  const ptr = { down: false, x: 0, y: 0, dist: 0, lastStroke: -99, zone: 'head', side: 1, want: '', since: 0 };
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
    const hit = catUnder(e.clientX, e.clientY);
    if (!hit || (petted && petted !== hit.one)) return;
    const { one } = hit;
    if (!petted) Object.assign(ptr, { zone: hit.zone, side: hit.side });
    // 撫でている場所：少しのあいだ同じ所にいたら切り替える
    if (ptr.want !== hit.zone + hit.side) Object.assign(ptr, { want: hit.zone + hit.side, since: now });
    else if (now - ptr.since > ZONE_HOLD) Object.assign(ptr, { zone: hit.zone, side: hit.side });
    petted = one;
    setFocus(one);
    ptr.lastStroke = now;
    ptr.dist += moved;
    if (ptr.dist >= STROKE_PX && petted.brain.petting) {
      ptr.dist = 0;
      if (!(one.brain.annoyed > 0.3)) {
        floatHeart(e.clientX, e.clientY);
        gain(one, bond.stroke(one.look.id));
      }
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

  // 猫に手が届くか（カメラから猫の頭か胴までの、実際の距離で決める）
  function inReach(cat) {
    if (!cat.ready) return false;
    const eye = camera.position;
    return Math.min(cat.bones.head.getWorldPosition(tmp).distanceTo(eye), cat.bones.spine_03.getWorldPosition(tmp).distanceTo(eye)) < PET_REACH;
  }

  // その点に映っている猫と、触れている体の場所 { one, zone, side, dist }（重なっていたら手前の猫）
  function catUnder(x, y, far = false) {
    let best = null;
    for (const one of herd.cats) {
      if (!one.started || !one.cat.ready || (!far && !inReach(one.cat)) || !isCatOnScreen(one.cat)) continue;
      const hit = zoneAt(one.cat, camera, canvas.clientWidth, canvas.clientHeight, x, y);
      if (hit && (!best || hit.dist < best.dist)) best = { one, ...hit };
    }
    return best;
  }

  // 猫をタップ：その猫を相手に選ぶ。遠ければ、手が届かないことを知らせる
  const tap = { x: 0, y: 0, ok: false };
  canvas.addEventListener('pointerdown', (e) => Object.assign(tap, { x: e.clientX, y: e.clientY, ok: e.isPrimary }), { capture: true });
  canvas.addEventListener('pointerup', (e) => {
    if (!tap.ok || !e.isPrimary || !petEnabled || Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > TAP_PX) return;
    const hit = catUnder(e.clientX, e.clientY, true);
    if (!hit) return;
    setFocus(hit.one);
    if (!inReach(hit.one.cat)) toast('遠くて手が届かない。呼んでみよう');
  }, { capture: true });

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
      if (stroking) petted.brain.setPetting(true, ptr.zone, ptr.side);
      if (!stroking) {
        petted.brain.setPetting(false);
        petted = null;
      }
    }

    // 撫でられそうなときだけ、やり方を小さく表示する
    if (petEnabled) hintEl.classList.toggle('visible', !petted && herd.cats.some((c) => c.started && c.brain.canPet && inReach(c.cat) && isCatOnScreen(c.cat)));
    showBond();

    // おやつ：食べている間、粒が1つずつ減っていく
    if (bowl.visible) {
      const { brain } = eater;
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
    focus,
    setFocus,
    // その点に、今撫でられる猫がいるか（いなければ、なぞる操作はカメラの向きに使う）
    canPetAt(x, y) {
      const one = petEnabled && catUnder(x, y)?.one;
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
