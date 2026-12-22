// 床のおもちゃを担当するファイル（ボール・穴あきボール・ネズミ・毛糸玉・ねこじゃらし）
//
// ・ボールと毛糸玉は「転がる」：猫に叩かれると転がり、だんだん遅くなって止まる。壁や家具に当たると跳ね返る
// ・ネズミは「すべる」：転がらずに床をすべり、くるっと向きを変える
// ・ねこじゃらしは棒の先に糸があり、その先にふわふわの房がついている
//   糸は「点をつないだひも」の計算（ベルレ法）で、重さで垂れたり、振ると遅れてついてきたりする
//   ふだんは床に置いてあり、「遊ぶ」ボタンを押すと、画面をなぞって振れるようになる
//
// 外から使う窓口
//   toys.list            … 猫が遊べるおもちゃの一覧（ねこじゃらしも入る）
//   toys.wand            … ねこじゃらし
//   toy.pos              … 猫が狙う場所（ねこじゃらしは房の位置）
//   toy.speed            … 今の速さ（m/秒）
//   toy.kick(向き, 速さ) … 叩いて飛ばす
//   toy.pin()            … 前足で押さえる（その場で止まる）
//   toys.update(dt)      … 毎フレーム呼ぶ

import * as THREE from 'three';
import { loadPackedModel } from './catModel.js';
import { ROOM } from './room.js';

// ---- 置き場所（部屋の床で、家具と重ならない所）----
const START = {
  ball: [0.55, 0.95],
  ballHole: [-0.15, 2.3],
  mouse: [1.15, 1.75],
  yarn: [0.55, 2.65],
  wand: [1.0, 0.05, 0.8], // [x, z, 向き]
};

const GRAVITY = 9.8;

export function createToys(obstacles) {
  const group = new THREE.Group();
  const list = [];

  const add = (toy) => {
    list.push(toy);
    group.add(toy.obj);
    return toy;
  };
  add(new RollingToy('ball', 'ボール', 'acc/ball', START.ball, 0.032));
  add(new RollingToy('ballHole', '穴あきボール', 'acc/ball_hole', START.ballHole, 0.04));
  add(new SlidingToy('mouse', 'ネズミ', 'acc/mouse', START.mouse));
  add(new RollingToy('yarn', '毛糸玉', null, START.yarn, 0.042));
  const wand = add(new Wand(START.wand));

  return {
    group,
    list,
    wand,
    update(dt) {
      for (const t of list) t.update(dt, obstacles);
    },
  };
}

// 床の上で、点 (x, z) を部屋の壁と家具の外へ押し出す。押し出した向きの速さは跳ね返す
//   r … おもちゃの半径  vel … 速さ（x, z を持つもの）  bounce … 跳ね返りの強さ（0〜1）
function collide(p, r, vel, obstacles, bounce = 0.5) {
  let hit = false;
  if (p.x < ROOM.x0 + r) { p.x = ROOM.x0 + r; vel.x = Math.abs(vel.x) * bounce; hit = true; }
  if (p.x > ROOM.x1 - r) { p.x = ROOM.x1 - r; vel.x = -Math.abs(vel.x) * bounce; hit = true; }
  if (p.z < ROOM.z0 + r) { p.z = ROOM.z0 + r; vel.z = Math.abs(vel.z) * bounce; hit = true; }
  if (p.z > ROOM.z1 - r) { p.z = ROOM.z1 - r; vel.z = -Math.abs(vel.z) * bounce; hit = true; }
  for (const o of obstacles) {
    // 家具の四角を半径ぶん広げて、その中に入っていたら一番近い辺から外へ出す
    const x0 = o.minX - r, x1 = o.maxX + r, z0 = o.minZ - r, z1 = o.maxZ + r;
    if (p.x <= x0 || p.x >= x1 || p.z <= z0 || p.z >= z1) continue;
    const push = [p.x - x0, x1 - p.x, p.z - z0, z1 - p.z];
    const i = push.indexOf(Math.min(...push));
    if (i === 0) { p.x = x0; vel.x = -Math.abs(vel.x) * bounce; }
    if (i === 1) { p.x = x1; vel.x = Math.abs(vel.x) * bounce; }
    if (i === 2) { p.z = z0; vel.z = -Math.abs(vel.z) * bounce; }
    if (i === 3) { p.z = z1; vel.z = Math.abs(vel.z) * bounce; }
    hit = true;
  }
  return hit;
}

// ===================== 転がるおもちゃ（ボール・毛糸玉） =====================
class RollingToy {
  // model … 暗号化した猫グッズの名前（null なら毛糸玉をプログラムで作る）
  constructor(id, name, model, [x, z], r) {
    this.id = id;
    this.name = name;
    this.kind = 'roll';
    this.r = r;
    this.obj = new THREE.Group(); // 床の上の位置
    this.body = new THREE.Group(); // 転がって回る部分
    this.obj.add(this.body);
    this.pos = new THREE.Vector3(x, r, z);
    this.vel = new THREE.Vector3();
    this.pinned = 0; // 押さえられている残り時間
    this.obj.position.copy(this.pos);
    if (model) {
      loadPackedModel(model)
        .then((gltf) => {
          const m = gltf.scene;
          shadowAll(m);
          // 中心を回転の中心にそろえ、大きさから半径を決める
          const box = new THREE.Box3().setFromObject(m);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          m.position.sub(center);
          this.setRadius(Math.max(size.x, size.y, size.z) / 2);
          this.body.add(m);
        })
        .catch((e) => console.warn(e));
    } else {
      this.body.add(makeYarn(r));
    }
  }

  setRadius(r) {
    this.r = r;
    this.pos.y = r;
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  kick(angle, speed) {
    this.vel.set(Math.sin(angle) * speed, 0, Math.cos(angle) * speed);
    this.pinned = 0;
  }

  pin(seconds = 0.6) {
    this.vel.set(0, 0, 0);
    this.pinned = seconds;
  }

  update(dt, obstacles) {
    this.pinned = Math.max(0, this.pinned - dt);
    const v = this.speed;
    if (v > 0) {
      // 転がる抵抗：速いほどよく減速し、遅くなるとしばらくコロコロ続く
      const nv = Math.max(0, v - (0.3 + 0.5 * v) * dt);
      this.vel.multiplyScalar(nv / v);
    }
    const before = this.pos.clone();
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    collide(this.pos, this.r, this.vel, obstacles, 0.55);
    // 進んだ距離だけ回す（すべらずに転がる：回る角度 = 距離 ÷ 半径）
    const dx = this.pos.x - before.x;
    const dz = this.pos.z - before.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-5) {
      const axis = new THREE.Vector3(dz / d, 0, -dx / d);
      this.body.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, d / this.r));
    }
    this.obj.position.copy(this.pos);
  }
}

// ===================== すべるおもちゃ（ネズミ） =====================
class SlidingToy {
  constructor(id, name, model, [x, z]) {
    this.id = id;
    this.name = name;
    this.kind = 'slide';
    this.r = 0.05;
    this.obj = new THREE.Group();
    this.pos = new THREE.Vector3(x, 0.02, z);
    this.vel = new THREE.Vector3();
    this.spin = 0; // くるくる回る速さ
    this.pinned = 0;
    this.obj.position.set(x, 0, z);
    this.obj.rotation.y = Math.random() * 6;
    loadPackedModel(model)
      .then((gltf) => {
        const m = gltf.scene;
        shadowAll(m);
        const box = new THREE.Box3().setFromObject(m);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        m.position.set(-center.x, -box.min.y, -center.z); // 底を床に
        this.r = Math.max(size.x, size.z) / 2;
        this.obj.add(m);
      })
      .catch((e) => console.warn(e));
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  kick(angle, speed) {
    this.vel.set(Math.sin(angle) * speed, 0, Math.cos(angle) * speed);
    this.spin = (Math.random() - 0.5) * 14; // 叩かれると回りながらすべる
    this.pinned = 0;
  }

  pin(seconds = 0.6) {
    this.vel.set(0, 0, 0);
    this.spin = 0;
    this.pinned = seconds;
  }

  update(dt, obstacles) {
    this.pinned = Math.max(0, this.pinned - dt);
    const v = this.speed;
    if (v > 0) {
      const nv = Math.max(0, v - 1.1 * dt); // 床との摩擦でまっすぐ減速する
      this.vel.multiplyScalar(nv / v);
    }
    this.spin *= Math.exp(-3 * dt);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    if (collide(this.pos, this.r * 0.7, this.vel, obstacles, 0.4)) this.spin += (Math.random() - 0.5) * 6;
    this.obj.position.set(this.pos.x, 0, this.pos.z);
    this.obj.rotation.y += this.spin * dt;
  }
}

// ===================== ねこじゃらし =====================
const STICK = 0.5; // 棒の長さ（いつも同じ。持っているときも伸びない）
const ROPE = 0.3; // 糸の長さ
const NODES = 12; // 糸を何個の点で表すか
const SEG = ROPE / (NODES - 1);

class Wand {
  constructor([x, z, rot]) {
    this.id = 'wand';
    this.name = 'ねこじゃらし';
    this.kind = 'wand';
    this.r = 0.04;
    this.held = false; // 「遊ぶ」で手に持っているか
    this.obj = new THREE.Group();
    this.pinned = 0;

    // 棒（持ち手は濃い色）
    this.stick = new THREE.Group();
    const stickMat = new THREE.MeshStandardMaterial({ color: '#e9d9b8', roughness: 0.6 });
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.0045, 0.0065, STICK, 8), stickMat);
    rod.rotation.x = Math.PI / 2;
    rod.position.z = STICK / 2;
    // 持ち手（棒を長く見せるときも伸ばさないよう、棒とは別にして毎フレーム位置を合わせる）
    const gripGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.1, 10);
    gripGeo.rotateX(Math.PI / 2);
    gripGeo.translate(0, 0, 0.05);
    this.grip = new THREE.Mesh(gripGeo, new THREE.MeshStandardMaterial({ color: '#c46a6a', roughness: 0.8 }));
    this.stick.add(rod);
    shadowAll(this.stick);
    shadowAll(this.grip);
    this.obj.add(this.stick, this.grip);

    // 糸（毎フレーム形を作り直す細い管）
    this.ropeMat = new THREE.MeshStandardMaterial({ color: '#f4f0e6', roughness: 0.9 });
    this.ropeMesh = new THREE.Mesh(new THREE.BufferGeometry(), this.ropeMat);
    this.ropeMesh.castShadow = true;
    this.obj.add(this.ropeMesh);

    // 房（ふわふわの羽根）
    this.plume = makePlume();
    this.obj.add(this.plume);

    // 床に置いたときの棒の位置と向き（棒の持ち手側の端）
    this.base = new THREE.Vector3(x, 0.006, z);
    this.baseRot = rot;
    this.baseVel = new THREE.Vector3();
    this.tip = new THREE.Vector3(); // 棒の先（糸のつけ根）
    this.hand = new THREE.Vector3(); // 持っているときの持ち手の位置
    this.target = null; // 持っているとき、棒の先を動かしたい場所
    this.sway = 0; // 指を離しているときに、ひとりでにゆらゆら動かす強さ（0〜1）
    this.time = 0;
    this.holder = null; // 房をつかんでいる前足の位置を返す関数
    this.#placeOnFloor();

    // 糸の点（今の位置と1つ前の位置。差が速さになる）
    this.nodes = [];
    for (let i = 0; i < NODES; i++) {
      const p = this.tip.clone().add(new THREE.Vector3(Math.sin(rot), 0, Math.cos(rot)).multiplyScalar(SEG * i));
      p.y = 0.006;
      this.nodes.push({ p, old: p.clone() });
    }
    this.pos = this.nodes[NODES - 1].p; // 猫が狙うのは房
    this.lastPos = this.pos.clone();
    this.speed = 0;
  }

  // 床に置いた棒から、棒の先の位置を求める
  #placeOnFloor() {
    const dir = new THREE.Vector3(Math.sin(this.baseRot), 0, Math.cos(this.baseRot));
    this.tip.copy(this.base).addScaledVector(dir, STICK);
    this.stick.position.copy(this.base);
    this.stick.rotation.set(0, this.baseRot, 0);
  }

  // 手に持つ(true)／床に置く(false)
  hold(on) {
    this.held = on;
    if (on) {
      this.target = this.tip.clone().setY(0.3);
      this.hand.copy(this.base);
    } else {
      // 今の房の近くに、棒を寝かせて置く
      const p = this.pos;
      const dir = new THREE.Vector3().subVectors(this.hand, this.tip).setY(0);
      if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
      dir.normalize();
      this.baseRot = Math.atan2(-dir.x, -dir.z);
      this.base.set(p.x + dir.x * (STICK + 0.15), 0.006, p.z + dir.z * (STICK + 0.15));
      // 部屋からはみ出さないように
      this.base.x = THREE.MathUtils.clamp(this.base.x, ROOM.x0 + 0.05, ROOM.x1 - 0.05);
      this.base.z = THREE.MathUtils.clamp(this.base.z, ROOM.z0 + 0.05, ROOM.z1 - 0.05);
      this.baseVel.set(0, 0, 0);
    }
  }

  // 持っているとき：棒の先をここへ動かす（床の点 ground と、持ち上げる高さ lift）
  // camera … 見ているカメラ（棒の持ち手を、見ている人の側に向ける）
  // sway … ひとりでにゆらす強さ
  aim(ground, lift, camera, sway = 0) {
    this.target = ground.clone().setY(lift);
    this.sway = sway;
    this.camera = camera;
  }

  // 叩かれた：房のあたりの糸をはじく。床に置いてあれば棒も少しずれる
  kick(angle, speed) {
    const v = new THREE.Vector3(Math.sin(angle), 0.35, Math.cos(angle)).multiplyScalar(speed * 0.6);
    const dt = 1 / 60;
    for (let i = Math.floor(NODES / 2); i < NODES; i++) {
      const k = (i - NODES / 2) / (NODES / 2);
      this.nodes[i].old.addScaledVector(v, -dt * k);
    }
    if (!this.held) {
      this.baseVel.x += Math.sin(angle) * speed * 0.25;
      this.baseVel.z += Math.cos(angle) * speed * 0.25;
      this.baseRot += (Math.random() - 0.5) * 0.5;
    }
    this.pinned = 0;
  }

  // 前足で押さえる：房がしばらく動かない（持っているときは、引っぱれば抜ける）
  pin(seconds = 0.6) {
    this.pinned = seconds;
    this.holder = null;
    this.pinPos = this.pos.clone().setY(0.012);
  }

  // 空中でつかまえた：前足についてくる。引っぱられて糸が伸びきると、するっと抜ける
  grab(seconds, holder) {
    this.pinned = seconds;
    this.holder = holder;
    this.pinPos = holder();
  }

  update(dt, obstacles) {
    this.time += dt;
    this.pinned = Math.max(0, this.pinned - dt);
    if (this.pinned > 0 && this.holder) this.pinPos.copy(this.holder());
    if (this.pinned <= 0) this.holder = null;

    // 1. 棒を動かす
    if (this.held && this.target) {
      // 棒の先は、指の位置へなめらかについていく（急に飛ばないように）
      const goal = this.target.clone();
      if (this.sway > 0) {
        // いくつかの揺れを重ね、ときどき大きくゆれる（生き物のように見えて、猫の気を引く）
        const t = this.time;
        const burst = 0.5 + 0.5 * Math.sin(t * 0.7) * Math.sin(t * 0.31 + 1);
        goal.x += (Math.sin(t * 2.1) * 0.1 + Math.sin(t * 5.3) * 0.05) * (0.4 + burst) * this.sway;
        goal.z += (Math.cos(t * 1.7) * 0.09 + Math.sin(t * 4.1) * 0.04) * (0.4 + burst) * this.sway;
        goal.y += (Math.sin(t * 1.15) * 0.12 + Math.sin(t * 3.4) * 0.03) * this.sway;
      }
      this.tip.lerp(goal, Math.min(1, dt * 14));
      // 棒の長さはいつも同じ。持ち手の側を、見ている人の方へ少し持ち上げて宙に浮かべる
      const along = new THREE.Vector3(0, 0, 1);
      if (this.camera) along.subVectors(this.camera.position, this.tip).setY(0);
      if (along.lengthSq() < 1e-4) along.set(0, 0, 1);
      along.normalize().multiplyScalar(0.8).setY(0.6);
      this.hand.lerp(this.tip.clone().addScaledVector(along.normalize(), STICK), Math.min(1, dt * 10));
      const dir = this.hand.clone().sub(this.tip).normalize();
      this.hand.copy(this.tip).addScaledVector(dir, STICK);
      this.stick.position.copy(this.hand);
      this.stick.lookAt(this.tip);
    } else {
      // 床に置いてある：叩かれたぶんだけすべる
      const v = Math.hypot(this.baseVel.x, this.baseVel.z);
      if (v > 0) this.baseVel.multiplyScalar(Math.max(0, v - 1.5 * dt) / v);
      this.base.x += this.baseVel.x * dt;
      this.base.z += this.baseVel.z * dt;
      collide(this.base, 0.02, this.baseVel, obstacles, 0.3);
      this.#placeOnFloor();
      collide(this.tip, 0.01, this.baseVel, [], 0.3); // 棒の先が壁を越えたら戻す
    }

    this.grip.position.copy(this.stick.position);
    this.grip.quaternion.copy(this.stick.quaternion);

    // 2. 糸の計算：重さで落ちる → 長さを保つ → 床より下に行かない（床の上では摩擦で止まる）
    const sub = 3; // 1フレームを3回に分けて計算する（速く振っても安定するように）
    const h = dt / sub;
    for (let s = 0; s < sub; s++) {
      for (let i = 1; i < NODES; i++) {
        const n = this.nodes[i];
        const vel = n.p.clone().sub(n.old).multiplyScalar(0.985); // 空気の抵抗で少しずつ遅く
        n.old.copy(n.p);
        n.p.add(vel);
        n.p.y -= GRAVITY * h * h;
      }
      this.nodes[0].p.copy(this.tip);
      this.nodes[0].old.copy(this.tip);
      if (this.pinned > 0) this.nodes[NODES - 1].p.copy(this.pinPos);
      for (let it = 0; it < 6; it++) {
        for (let i = 0; i < NODES - 1; i++) {
          const a = this.nodes[i].p;
          const b = this.nodes[i + 1].p;
          const d = b.clone().sub(a);
          const len = d.length() || 1e-6;
          const diff = (len - SEG) / len;
          if (i === 0) b.addScaledVector(d, -diff);
          else {
            a.addScaledVector(d, diff * 0.5);
            b.addScaledVector(d, -diff * 0.5);
          }
        }
        // 押さえられているときは、房の先を押さえた位置に留める（引っぱりすぎたら抜ける）
        if (this.pinned > 0) {
          const end = this.nodes[NODES - 1].p;
          if (end.distanceTo(this.nodes[NODES - 2].p) > SEG * 1.6) this.pinned = 0;
          else end.copy(this.pinPos);
        }
      }
      for (let i = 1; i < NODES; i++) {
        const n = this.nodes[i];
        const floor = i === NODES - 1 ? 0.014 : 0.002;
        if (n.p.y < floor) {
          n.p.y = floor;
          // 床をこする摩擦：横の動きを減らす
          n.old.x = THREE.MathUtils.lerp(n.old.x, n.p.x, 0.25);
          n.old.z = THREE.MathUtils.lerp(n.old.z, n.p.z, 0.25);
        }
        n.p.x = THREE.MathUtils.clamp(n.p.x, ROOM.x0 + 0.02, ROOM.x1 - 0.02);
        n.p.z = THREE.MathUtils.clamp(n.p.z, ROOM.z0 + 0.02, ROOM.z1 - 0.02);
      }
    }

    // 3. 見た目：糸の管を作り直し、房を糸の先の向きに合わせる
    const pts = this.nodes.map((n) => n.p);
    const curve = new THREE.CatmullRomCurve3(pts);
    this.ropeMesh.geometry.dispose();
    this.ropeMesh.geometry = new THREE.TubeGeometry(curve, 22, 0.0018, 4, false);
    const end = pts[NODES - 1];
    const prev = pts[NODES - 2];
    this.plume.position.copy(end);
    const dir = end.clone().sub(prev);
    if (dir.lengthSq() > 1e-8) this.plume.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());

    this.speed = this.lastPos.distanceTo(end) / Math.max(dt, 1e-4);
    this.lastPos.copy(end);
  }
}

// ===================== 見た目を作る道具 =====================
function shadowAll(obj) {
  obj.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
}

// 毛糸玉：毛糸を巻いた模様を絵に描いて球に貼り、ほどけた糸を少し足す
function makeYarn(r) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#b8434a';
  g.fillRect(0, 0, 256, 128);
  // いろいろな向きに巻かれた糸の束（明るい線と暗い線を重ねて、もこもこに見せる）
  for (let band = 0; band < 7; band++) {
    const tilt = (Math.random() - 0.5) * 1.6;
    const y0 = Math.random() * 128;
    for (let k = 0; k < 9; k++) {
      g.strokeStyle = k % 3 === 0 ? 'rgba(90,20,28,0.55)' : 'rgba(235,130,130,0.5)';
      g.lineWidth = 2.2;
      g.beginPath();
      for (let x = -10; x <= 266; x += 8) {
        const y = y0 + k * 3.2 + Math.tan(tilt) * (x - 128) * 0.3 + Math.sin(x * 0.05 + band) * 4;
        if (x === -10) g.moveTo(x, ((y % 128) + 128) % 128);
        else g.lineTo(x, ((y % 128) + 128) % 128);
      }
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const bump = new THREE.CanvasTexture(c);
  const mat = new THREE.MeshStandardMaterial({ map: tex, bumpMap: bump, bumpScale: 2, roughness: 1 });
  const g2 = new THREE.Group();
  const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 16), mat);
  g2.add(ball);
  // ほどけた糸（玉の表面に沿って少し巻きつき、端が少し浮く）
  const pts = [];
  for (let i = 0; i <= 10; i++) {
    const a = i * 0.32;
    const rr = r * (1.01 + (i > 7 ? (i - 7) * 0.05 : 0));
    pts.push(new THREE.Vector3(Math.cos(a) * rr, Math.sin(a * 0.6) * r * 0.4, Math.sin(a) * rr));
  }
  const strand = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0022, 5, false),
    new THREE.MeshStandardMaterial({ color: '#c24f55', roughness: 1 }),
  );
  g2.add(strand);
  shadowAll(g2);
  return g2;
}

// ねこじゃらしの房：ふわふわの羽根を絵に描き、十字に重ねた板に貼る
function makePlume() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 192;
  const g = c.getContext('2d');
  // 細い毛を、軸から外へ向かってたくさん描く（先ほど細く）
  for (let i = 0; i < 900; i++) {
    const t = Math.random(); // 軸のどこから生えるか（0：糸の側、1：先）
    const y = 12 + t * 170;
    const width = Math.sin(Math.min(1, t * 1.3) * Math.PI) * 28 + 4;
    const side = Math.random() < 0.5 ? -1 : 1;
    const len = width * (0.5 + Math.random() * 0.5);
    const hue = Math.random() < 0.7 ? `rgba(255,${120 + Math.random() * 60},${165 + Math.random() * 40},0.9)` : 'rgba(255,245,250,0.9)';
    g.strokeStyle = hue;
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(32, y);
    g.quadraticCurveTo(32 + side * len * 0.6, y + 4, 32 + side * len, y + 10 + Math.random() * 6);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.08, side: THREE.DoubleSide, roughness: 1, depthWrite: false });
  const plume = new THREE.Group();
  const geo = new THREE.PlaneGeometry(0.07, 0.19);
  geo.rotateX(Math.PI / 2); // 板の長い方を +z（糸の先の向き）へ
  geo.translate(0, 0, 0.085);
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(geo, mat);
    m.rotation.z = (i * Math.PI) / 3;
    m.castShadow = true;
    plume.add(m);
  }
  // 糸とつなぐ小さな結び目
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.006, 8, 6), new THREE.MeshStandardMaterial({ color: '#f2b8c6', roughness: 0.9 }));
  plume.add(knot);
  return plume;
}
