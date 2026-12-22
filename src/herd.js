// 家にいる猫ぜんぶをまとめるファイル
//
// ・この家の猫（いつも1匹）と、外から遊びに来る猫（0〜5匹）を受け持つ
// ・首輪をつけた猫は、この家で暮らすようになり、いつもいる
// ・何匹いるかは COUNT の確率で決める（たいてい1匹。多いほどめったにない）
// ・遊びに来る猫は、塀をこえるか、塀の抜け穴をくぐって庭に入り、また帰っていく
// ・猫どうしの体の当たり判定もここで行う

import * as THREE from 'three';
import { Cat } from './cat.js';
import { CatBrain } from './catBrain.js';
import { Social } from './social.js';
import { HOME_CAT, VISITORS } from './catLooks.js';
import { rand } from './catMind.js';

const COUNT = [0.68, 0.18, 0.075, 0.035, 0.02, 0.01]; // 1匹, 2匹, … 6匹 の確率
const RETHINK = [100, 260]; // この秒数ごとに、いまの匹数を決め直す

// 庭への出入り口。out：塀の外  top：塀の上  in：庭の中  inward：庭の方を向く角度
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const FENCE = [
  { out: V(1.2, 0, -8.2), top: V(-0.2, 1.4, -7.5), in: V(-0.4, 0, -6.8), inward: 0 },
  { out: V(5.2, 0, -4.4), top: V(4.5, 1.4, -4.3), in: V(3.8, 0, -4.4), inward: -Math.PI / 2 },
  { out: V(-5.2, 0, -4.4), top: V(-4.5, 1.4, -4.4), in: V(-3.8, 0, -4.5), inward: Math.PI / 2 },
];
FENCE[0].out.x = -0.2;
const HOLE = { out: V(-5.3, 0, -5.4), in: V(-3.9, 0, -5.4), inward: Math.PI / 2 }; // garden.js の抜け穴の位置

export class Herd {
  constructor({ scene, world, toys, getHour, bond, getCamera }) {
    Object.assign(this, { scene, world, toys, getHour, bond, getCamera });
    this.cats = [];
    this.onCatch = null; // ねこじゃらしの房をつかまえた
    this.onEvent = null; // (猫, 名前) 猫からの知らせ
    this.onClip = null; // (猫, クリップ名) 音を鳴らすため
    this.onVisit = null; // (見た目, 'come'|'leave') 遊びに来た・帰った
    this.social = new Social({ getHour, onHiss: (cat) => this.onHiss?.(cat) });
    this.home = this.#add(HOME_CAT);
    // 開いたときに、もう遊びに来ている猫もいる
    for (const id of this.bond.residents) this.#add(VISITORS.find((v) => v.id === id));
    this.want = this.#draw();
    while (this.cats.length < this.want) this.#add(this.#someone());
    this.timer = rand(...RETHINK);
  }

  // 何匹いるようにするか：暮らしている猫 ＋ 遊びに来る猫
  #draw() {
    return Math.min(6, this.bond.residents.length + drawCount());
  }

  // いつもこの家にいる猫か
  #lives(look) {
    return look.id === 'home' || !!this.bond.collars[look.id];
  }

  // 首輪をつける・外す（color が null なら外す）。つけられなければ false
  setCollar(one, color) {
    if (one.leaving || !this.bond.setCollar(one.look.id, color)) return false;
    one.cat.setCollar(color);
    one.brain.resident = this.#lives(one.look);
    this.want = Math.max(this.want, this.bond.residents.length + 1);
    return true;
  }

  // 今いない猫から1匹選ぶ
  #someone() {
    const away = VISITORS.filter((v) => !this.cats.some((c) => c.look.id === v.id));
    return away[Math.floor(Math.random() * away.length)];
  }

  // 猫を1匹増やす。gate があれば、そこから入ってくる
  #add(look, gate = null) {
    const cat = new Cat(look);
    const brain = new CatBrain(cat, this.world, this.getHour, {
      getAffection: () => this.bond.ratio(look.id),
      getCamera: this.getCamera,
      toys: this.toys,
      nature: look,
    });
    const one = { cat, brain, look, gate, started: false };
    brain.resident = this.#lives(look);
    if (this.bond.collars[look.id]) cat.setCollar(this.bond.collars[look.id]);
    brain.friendNear = (p) => this.#friendNear(one, p);
    // その場所にほかの猫がいるか、もう向かっているか
    brain.crowded = (pos) => this.cats.some((c) => c !== one && (c.cat.root.position.distanceTo(pos) < 0.45 || (c.brain.state === 'walk' && !c.brain.arrival?.perch && c.brain.goal?.pos.distanceTo(pos) < 0.4)));
    brain.toyTaken = (toy) => this.cats.some((c) => c !== one && c.brain.play?.active && c.brain.play.toy === toy && toy.kind !== 'wand');
    brain.play.onCatch = () => this.onCatch?.(one);
    cat.root.visible = false;
    this.scene.add(cat.root);
    this.cats.push(one);
    return one;
  }

  // モデルが読み込めた猫を、動き始めさせる
  #start(one) {
    const { cat, brain, gate } = one;
    one.started = true;
    if (gate) {
      if (gate === HOLE) brain.arriveThrough(gate);
      else brain.arriveOver(gate);
      this.onVisit?.(one.look, 'come');
    } else {
      // ずっと前からここで過ごしていたように、20〜70秒ぶん先に進めておく
      brain.startSomewhere();
      const n = Math.round(rand(200, 700));
      for (let i = 0; i < n; i++) this.#move(one, 0.1);
    }
    cat.root.visible = true;
    cat.onClip = (name) => this.onClip?.(one, name);
    brain.onEvent = (name) => this.onEvent?.(one, name);
  }

  #move({ cat, brain }, dt, lookAt = null) {
    brain.update(dt);
    cat.update(dt, 0, { walkSpeed: brain.speed, turnRate: brain.turnRate, turnErr: brain.turnErr, lookAt, watch: brain.watch });
  }

  // その寝床のとなりで、仲のよい猫が寝ているか
  #friendNear(one, p) {
    const beside = this.world.perches.find((q) => q.id === p.buddy || q.buddy === p.id);
    const friend = beside?.by;
    return !!friend && friend !== one.brain && this.social.pair(one.brain, friend).affinity > 0.5;
  }

  get ready() {
    return this.home.started;
  }

  update(dt, camera) {
    this.elapsed = (this.elapsed ?? 0) + dt;
    for (const one of this.cats) {
      if (!one.started) {
        if (one.cat.ready) this.#start(one);
        continue;
      }
      one.cat.fondness = one.brain.getAffection();
      this.#move(one, dt, camera.position);
    }
    const up = this.cats.filter((c) => c.started);
    this.#separate(up);
    this.social.update(dt, up.map((c) => c.brain));
    this.#visits(dt);
  }

  // 匹数の見直し：足りなければ1匹来る、多ければ1匹帰る
  #visits(dt) {
    this.timer -= dt;
    if (this.timer > 0) return;
    this.timer = rand(...RETHINK);
    this.want = this.#draw();
    const here = this.cats.filter((c) => !c.leaving);
    if (here.length < this.want && this.cats.length < 6) {
      this.invite();
      if (here.length + 1 < this.want) this.timer = rand(15, 50); // 続けて来る
    } else if (here.length > this.want) {
      const guests = here.filter((c) => !this.#lives(c.look));
      if (guests.length) this.#sendHome(guests[Math.floor(Math.random() * guests.length)]);
      if (here.length - 1 > this.want) this.timer = rand(15, 50);
    }
  }

  // 1匹遊びに来る（id を渡すとその猫。確認用）
  invite(id = null) {
    if (this.cats.length >= 6) return null;
    const look = id ? VISITORS.find((v) => v.id === id) : this.#someone();
    if (!look || this.cats.some((c) => c.look.id === look.id)) return null;
    const gate = look.body === 'kitten' || Math.random() < 0.25 ? HOLE : FENCE[Math.floor(Math.random() * FENCE.length)];
    return this.#add(look, gate);
  }

  #sendHome(one) {
    const b = one.brain;
    // 寝ている・関わっている最中なら、また今度
    if (!one.started || b.visiting || ['sleep', 'heso', 'belly', 'social', 'play', 'eat', 'jump'].includes(b.state) || b.petting) return void (this.timer = rand(20, 40));
    one.leaving = true;
    const gone = () => this.#remove(one);
    if (one.look.body === 'kitten') b.leaveThrough(HOLE, gone);
    else b.leaveOver(FENCE[Math.floor(Math.random() * FENCE.length)], gone);
  }

  #remove(one) {
    one.brain.release();
    this.scene.remove(one.cat.root);
    one.cat.dispose();
    this.cats = this.cats.filter((c) => c !== one);
    this.onVisit?.(one.look, 'leave');
  }

  // 猫どうしがめり込まないように、体（胸と腰の2つの円）を押し合う
  #separate(cats) {
    for (let i = 0; i < cats.length; i++) for (let j = i + 1; j < cats.length; j++) {
      const a = cats[i];
      const b = cats[j];
      const pa = a.cat.root.position;
      const pb = b.cat.root.position;
      if (Math.abs(pa.y - pb.y) > 0.2 || Math.hypot(pa.x - pb.x, pa.z - pb.z) > 0.7) continue;
      const canA = movable(a);
      const canB = movable(b);
      if (!canA && !canB) continue;
      // 歩いている方がよける（両方歩いていれば半分ずつ）
      const goA = a.brain.speed > 0.05;
      const goB = b.brain.speed > 0.05;
      const ka = !canA ? 0 : !canB ? 1 : goA === goB ? 0.5 : goA ? 1 : 0;
      for (const [xa, za] of discs(a)) for (const [xb, zb] of discs(b)) {
        const dx = xa - xb;
        const dz = za - zb;
        const d = Math.hypot(dx, dz) || 0.001;
        const over = 0.085 * (a.cat.size + b.cat.size) - d;
        if (over <= 0) continue;
        const m = Math.min(over, 0.02);
        // まっすぐ押し合うと止まってしまうので、少し横へもずらして回り込ませる
        const ux = (dx - dz * 0.5) / d;
        const uz = (dz + dx * 0.5) / d;
        pa.x += ux * m * ka;
        pa.z += uz * m * ka;
        pb.x -= ux * m * (1 - ka);
        pb.z -= uz * m * (1 - ka);
      }
    }
  }
}

// 体の当たり判定の円の中心（胸と腰）
function discs({ cat }) {
  const { x, z } = cat.root.position;
  const s = Math.sin(cat.root.rotation.y) * 0.12 * cat.size;
  const c = Math.cos(cat.root.rotation.y) * 0.12 * cat.size;
  return [[x + s, z + c], [x - s, z - c]];
}
const movable = ({ cat, brain }) => !brain.perch && !cat.jumping && !brain.visiting && !['sleep', 'lie', 'heso', 'belly', 'knead', 'eat', 'meal', 'drink', 'scratch'].includes(brain.state);

function drawCount() {
  let r = Math.random();
  for (let i = 0; i < COUNT.length; i++) if ((r -= COUNT[i]) <= 0) return i + 1;
  return 1;
}
